import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getProviderQuotas } from "@/lib/quota";
import { ensureSeededOnce } from "@/lib/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/test-tools/state — admin only. Everything the testing panel displays. */
export async function GET() {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureSeededOnce();
    const [quotas, pendingEnquiries, failedNotifications, events, payments] = await Promise.all([
      getProviderQuotas(),
      prisma.enquiry.findMany({
        where: { status: "PENDING_ALLOCATION" },
        orderBy: { createdAt: "asc" },
        take: 100,
        include: { service: true },
      }),
      prisma.notification.findMany({
        where: { status: "FAILED" },
        orderBy: { id: "desc" },
        take: 100,
        include: { provider: true, assignment: { include: { enquiry: true } } },
      }),
      prisma.paymentEvent.findMany({ orderBy: { receivedAt: "desc" }, take: 20 }),
      prisma.payment.findMany({
        orderBy: { updatedAt: "desc" },
        take: 12,
        include: { provider: true },
      }),
    ]);

    return NextResponse.json({
      ok: true,
      fetchedAt: new Date().toISOString(),
      quotas,
      pendingAllocations: pendingEnquiries.map((e) => ({
        id: e.id,
        customerName: e.customerName,
        mobile: e.mobile,
        city: e.city,
        serviceName: e.service.name,
        description: e.description,
        pendingReason: e.pendingReason,
        createdAt: e.createdAt.toISOString(),
      })),
      failedNotifications: failedNotifications.map((n) => ({
        id: n.id,
        providerName: n.provider.name,
        providerEmail: n.provider.email,
        customerName: n.assignment.enquiry.customerName,
        serviceName: n.assignment.enquiry.serviceId,
        attempts: n.attempts,
        lastError: n.lastError,
        assignmentId: n.assignmentId,
      })),
      recentEvents: events.map((ev) => ({
        id: ev.id,
        eventId: ev.eventId,
        outcome: ev.outcome,
        signatureValid: ev.signatureValid,
        processed: ev.processed,
        providerId: ev.providerId,
        receivedAt: ev.receivedAt.toISOString(),
      })),
      payments: payments.map((p) => ({
        id: p.id,
        eventId: p.eventId,
        providerName: p.provider.name,
        providerId: p.providerId,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        updatedAt: p.updatedAt.toISOString(),
      })),
    });
  } catch (e) {
    console.error("GET /api/test-tools/state failed", e);
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
