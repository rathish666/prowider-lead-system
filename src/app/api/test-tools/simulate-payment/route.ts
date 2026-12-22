import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminRequest } from "@/lib/auth";
import { getProviderQuotas } from "@/lib/quota";
import { ensureSeededOnce } from "@/lib/seed";
import {
  createPendingPayment,
  getWebhookSecret,
  processPaymentWebhook,
  signWebhookPayload,
} from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  providerId: z.coerce.number().int().min(1).max(8),
  mode: z.enum(["success", "failed", "duplicate", "invalid-signature"]),
});

/**
 * POST /api/test-tools/simulate-payment — admin only.
 * Creates a pending payment for the provider and runs the real webhook
 * processor with a properly signed (or deliberately mis-signed) payload,
 * exactly as an external gateway would call it.
 */
export async function POST(req: Request) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid providerId or mode" }, { status: 400 });
  }
  const { providerId, mode } = parsed.data;

  await ensureSeededOnce();
  const payment = await createPendingPayment(providerId);

  const payload = {
    eventId: payment.eventId,
    providerId,
    paymentId: payment.id,
    status: mode === "failed" ? "failed" : "success",
    amount: payment.amount,
    currency: payment.currency,
  };
  const raw = JSON.stringify(payload);
  const correctSignature = signWebhookPayload(raw);
  const sentSignature =
    mode === "invalid-signature"
      ? signWebhookPayload(raw, `${getWebhookSecret()}-tampered`)
      : correctSignature;

  const steps: { label: string; httpStatus: number; body: Record<string, unknown> }[] = [];

  const first = await processPaymentWebhook(raw, sentSignature);
  steps.push({
    label:
      mode === "invalid-signature"
        ? "Webhook signed with WRONG secret"
        : mode === "failed"
          ? "Webhook: payment failed"
          : "Webhook: payment success",
    httpStatus: first.httpStatus,
    body: first.body,
  });

  if (mode === "duplicate") {
    const second = await processPaymentWebhook(raw, correctSignature);
    steps.push({
      label: "Duplicate webhook (retry #1, same eventId)",
      httpStatus: second.httpStatus,
      body: second.body,
    });
    const third = await processPaymentWebhook(raw, correctSignature);
    steps.push({
      label: "Duplicate webhook (retry #2, same eventId)",
      httpStatus: third.httpStatus,
      body: third.body,
    });
  }

  const quotas = await getProviderQuotas();
  const provider = quotas.find((q) => q.id === providerId) ?? null;
  const paymentAfter = await prismaPaymentStatus(payment.id);

  return NextResponse.json({
    ok: true,
    mode,
    providerId,
    paymentId: payment.id,
    eventId: payment.eventId,
    steps,
    paymentStatus: paymentAfter,
    providerQuota: provider,
  });
}

async function prismaPaymentStatus(id: number): Promise<string | null> {
  const { prisma } = await import("@/lib/prisma");
  const p = await prisma.payment.findUnique({ where: { id }, select: { status: true } });
  return p?.status ?? null;
}
