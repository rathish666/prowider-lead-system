import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./prisma";

export function getWebhookSecret(): string {
  return process.env.WEBHOOK_SECRET || "dev-webhook-secret";
}

/** HMAC-SHA256 hex digest of the exact raw request body. */
export function signWebhookPayload(rawBody: string, secret: string = getWebhookSecret()): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/** Timing-safe signature verification. */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string = getWebhookSecret()
): boolean {
  if (!signature) return false;
  const expected = Buffer.from(signWebhookPayload(rawBody, secret), "utf8");
  const provided = Buffer.from(signature.trim().toLowerCase(), "utf8");
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}

export const webhookPayloadSchema = z.object({
  eventId: z.string().min(3).max(120),
  providerId: z.number().int().positive(),
  status: z.enum(["success", "failed"]),
  paymentId: z.number().int().positive().optional(),
  amount: z.number().int().positive().optional(),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

export type WebhookResult = {
  httpStatus: number;
  body: Record<string, unknown>;
};

function isUniqueViolation(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError
      ? e.code === "P2002"
      : typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002"
  );
}

async function logEvent(data: {
  eventId: string;
  providerId?: number | null;
  paymentId?: number | null;
  payload: unknown;
  signatureValid: boolean;
  processed: boolean;
  outcome: string;
  processedKey?: string | null;
  received?: string;
}) {
  try {
    await prisma.paymentEvent.create({
      data: {
        eventId: data.eventId,
        processedKey: data.processedKey ?? null,
        providerId: data.providerId ?? null,
        paymentId: data.paymentId ?? null,
        payload: (data.payload ?? {}) as Prisma.InputJsonValue,
        signatureValid: data.signatureValid,
        processed: data.processed,
        outcome: data.outcome,
      },
    });
  } catch {
    // Logging must never break webhook handling.
  }
}

/**
 * Processes a payment webhook callback.
 *
 * Security / idempotency:
 *  1. Signature is verified against the raw body with the shared secret (HMAC-SHA256).
 *  2. Every delivery is logged in PaymentEvent.
 *  3. Valid events reserve `processedKey = eventId` (UNIQUE). Under concurrent
 *     duplicate deliveries only ONE transaction can insert it; the rest get P2002
 *     and are answered as duplicates with no side effects.
 *  4. A payment that is no longer PENDING is never applied again, so quota can
 *     only be reset once per payment even with different event ids.
 */
export async function processPaymentWebhook(
  rawBody: string,
  signature: string | null
): Promise<WebhookResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { httpStatus: 400, body: { ok: false, error: "Invalid JSON body" } };
  }

  const sigValid = verifyWebhookSignature(rawBody, signature);
  const loose = (parsed ?? {}) as Record<string, unknown>;
  const looseEventId = typeof loose.eventId === "string" ? loose.eventId : "unknown";
  const looseProviderId = typeof loose.providerId === "number" ? loose.providerId : null;

  if (!sigValid) {
    await logEvent({
      eventId: looseEventId,
      providerId: looseProviderId,
      payload: parsed,
      signatureValid: false,
      processed: false,
      outcome: "invalid_signature",
    });
    return {
      httpStatus: 401,
      body: { ok: false, error: "Invalid webhook signature", outcome: "invalid_signature" },
    };
  }

  const check = webhookPayloadSchema.safeParse(parsed);
  if (!check.success) {
    await logEvent({
      eventId: looseEventId,
      providerId: looseProviderId,
      payload: parsed,
      signatureValid: true,
      processed: false,
      outcome: "invalid_payload",
    });
    return {
      httpStatus: 400,
      body: {
        ok: false,
        error: "Invalid webhook payload",
        issues: check.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
    };
  }
  const payload = check.data;

  const payment = await prisma.payment.findUnique({ where: { eventId: payload.eventId } });
  if (!payment) {
    await logEvent({
      eventId: payload.eventId,
      providerId: payload.providerId,
      paymentId: payload.paymentId ?? null,
      payload,
      signatureValid: true,
      processed: false,
      outcome: "unknown_payment",
    });
    return {
      httpStatus: 404,
      body: { ok: false, error: "No pending payment matches this eventId", outcome: "unknown_payment" },
    };
  }
  if (payment.providerId !== payload.providerId || (payload.paymentId && payload.paymentId !== payment.id)) {
    await logEvent({
      eventId: payload.eventId,
      providerId: payload.providerId,
      paymentId: payment.id,
      payload,
      signatureValid: true,
      processed: false,
      outcome: "payment_mismatch",
    });
    return {
      httpStatus: 400,
      body: { ok: false, error: "providerId/paymentId does not match the payment", outcome: "payment_mismatch" },
    };
  }

  type Outcome =
    | { outcome: "subscription_activated"; quotaResetAt: string }
    | { outcome: "payment_failed" }
    | { outcome: "ignored_payment_already_processed" };

  let outcome: Outcome;
  try {
    outcome = await prisma.$transaction(
      async (tx): Promise<Outcome> => {
        // Lock provider first (same order as lead allocation), then the payment.
        await tx.$queryRaw`SELECT id FROM "Provider" WHERE id = ${payment.providerId} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;
        const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });

        // Claim this event. UNIQUE(processedKey) is the idempotency guard.
        const ev = await tx.paymentEvent.create({
          data: {
            eventId: payload.eventId,
            processedKey: payload.eventId,
            paymentId: payment.id,
            providerId: payment.providerId,
            payload: payload as unknown as Prisma.InputJsonValue,
            signatureValid: true,
            processed: false,
            outcome: "processing",
          },
        });

        if (fresh.status !== "PENDING") {
          await tx.paymentEvent.update({
            where: { id: ev.id },
            data: { processed: true, outcome: "ignored_payment_already_processed" },
          });
          return { outcome: "ignored_payment_already_processed" };
        }

        if (payload.status === "failed") {
          await tx.payment.update({ where: { id: fresh.id }, data: { status: "FAILED" } });
          await tx.paymentEvent.update({
            where: { id: ev.id },
            data: { processed: true, outcome: "payment_failed" },
          });
          return { outcome: "payment_failed" };
        }

        const now = new Date();
        await tx.payment.update({ where: { id: fresh.id }, data: { status: "SUCCESS" } });
        await tx.subscription.upsert({
          where: { providerId: payment.providerId },
          update: { status: "ACTIVE", plan: "monthly", activatedAt: now },
          create: { providerId: payment.providerId, status: "ACTIVE", plan: "monthly", activatedAt: now },
        });
        // Resetting quotaResetAt to now makes lead usage since that instant 0 => quota 10.
        await tx.provider.update({
          where: { id: payment.providerId },
          data: { quotaResetAt: now },
        });
        await tx.paymentEvent.update({
          where: { id: ev.id },
          data: { processed: true, outcome: "subscription_activated" },
        });
        return { outcome: "subscription_activated", quotaResetAt: now.toISOString() };
      },
      { maxWait: 30000, timeout: 30000 }
    );
  } catch (e) {
    if (isUniqueViolation(e)) {
      await logEvent({
        eventId: payload.eventId,
        providerId: payment.providerId,
        paymentId: payment.id,
        payload,
        signatureValid: true,
        processed: false,
        outcome: "duplicate_event",
      });
      return {
        httpStatus: 200,
        body: {
          ok: true,
          duplicate: true,
          outcome: "duplicate_event",
          message: "This webhook event was already processed. No changes were applied.",
        },
      };
    }
    throw e;
  }

  if (outcome.outcome === "subscription_activated") {
    return {
      httpStatus: 200,
      body: {
        ok: true,
        duplicate: false,
        outcome: outcome.outcome,
        message: "Payment confirmed. Subscription activated and monthly quota reset to 10.",
        providerId: payment.providerId,
        paymentId: payment.id,
        quotaResetAt: outcome.quotaResetAt,
      },
    };
  }
  if (outcome.outcome === "payment_failed") {
    return {
      httpStatus: 200,
      body: {
        ok: true,
        duplicate: false,
        outcome: outcome.outcome,
        message: "Payment marked as failed. Subscription was NOT activated and quota was NOT reset.",
        providerId: payment.providerId,
        paymentId: payment.id,
      },
    };
  }
  return {
    httpStatus: 200,
    body: {
      ok: true,
      duplicate: true,
      outcome: outcome.outcome,
      message: "Payment is already final. No changes were applied.",
    },
  };
}

export class PaymentRequestError extends Error {
  httpStatus: number;
  constructor(message: string, httpStatus: number) {
    super(message);
    this.httpStatus = httpStatus;
  }
}

/** Creates a PENDING payment record and returns it with its gateway eventId. */
export async function createPendingPayment(providerId: number) {
  const provider = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!provider) throw new PaymentRequestError(`Provider ${providerId} not found`, 404);

  await prisma.subscription.upsert({
    where: { providerId },
    update: {},
    create: { providerId, status: "INACTIVE" },
  });

  const eventId = `evt_${randomUUID().replace(/-/g, "")}`;
  return prisma.payment.create({
    data: { providerId, eventId, amount: 999, currency: "INR", status: "PENDING" },
  });
}
