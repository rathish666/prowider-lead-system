import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureSeededOnce } from "@/lib/seed";
import { PaymentRequestError, createPendingPayment } from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ providerId: z.coerce.number().int().min(1).max(8) });

/**
 * POST /api/subscribe
 * Body: { "providerId": 1 }
 * Creates a PENDING payment record and returns the gateway eventId. The
 * subscription is NOT activated here — only a signed webhook can activate it.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "providerId must be between 1 and 8" }, { status: 400 });
  }

  try {
    await ensureSeededOnce();
    const payment = await createPendingPayment(parsed.data.providerId);
    return NextResponse.json(
      {
        ok: true,
        message:
          "Subscription requested. Payment is PENDING; it will activate only after a signed payment-success webhook.",
        payment: {
          id: payment.id,
          providerId: payment.providerId,
          eventId: payment.eventId,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          createdAt: payment.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (e) {
    if (e instanceof PaymentRequestError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: e.httpStatus });
    }
    console.error("POST /api/subscribe failed", e);
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
