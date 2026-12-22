import { NextResponse } from "next/server";
import { processPaymentWebhook } from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/webhook/payment-success
 * Simulates a payment gateway callback.
 *
 * Headers: x-webhook-signature: hex HMAC-SHA256(rawBody, WEBHOOK_SECRET)
 * Body:    { eventId, providerId, status: "success" | "failed", paymentId?, amount? }
 */
export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-webhook-signature");
    const result = await processPaymentWebhook(rawBody, signature);
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (e) {
    console.error("POST /api/webhook/payment-success failed", e);
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
