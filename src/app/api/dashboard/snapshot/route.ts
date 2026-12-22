import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureSeededOnce } from "@/lib/seed";
import { quotaPeriodStart } from "@/lib/seed-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Full dashboard snapshot. The dashboard polls this endpoint every 2 seconds so
 * provider sections, lead lists and quota counters update without a refresh.
 */
export async function GET() {
  try {
    await ensureSeededOnce();
    const providers = await prisma.provider.findMany({
      orderBy: { id: "asc" },
      include: {
        services: { include: { service: true }, orderBy: { serviceId: "asc" } },
        subscription: true,
        assignments: {
          orderBy: { assignedAt: "desc" },
          include: {
            enquiry: { include: { service: true } },
            notification: true,
          },
        },
      },
    });

    const now = new Date();
    const data = providers.map((p) => {
      const since = quotaPeriodStart(p.quotaResetAt, now);
      const used = p.assignments.filter((a) => a.assignedAt >= since).length;
      const leads = p.assignments.map((a) => ({
        assignmentId: a.id,
        enquiryId: a.enquiryId,
        customerName: a.enquiry.customerName,
        mobile: a.enquiry.mobile,
        city: a.enquiry.city,
        serviceId: a.enquiry.serviceId,
        serviceName: a.enquiry.service.name,
        description: a.enquiry.description,
        assignedAt: a.assignedAt.toISOString(),
        notificationStatus: a.notification?.status ?? "PENDING",
      }));
      return {
        id: p.id,
        name: p.name,
        active: p.active,
        monthlyQuota: p.monthlyQuota,
        used,
        remaining: Math.max(0, p.monthlyQuota - used),
        quotaResetsAt: p.quotaResetAt.toISOString(),
        services: p.services.map((s) => s.service.name),
        subscriptionStatus: p.subscription?.status ?? "INACTIVE",
        totalLeadsReceived: leads.length,
        leads,
      };
    });

    const [pendingCount, failedNotifications] = await Promise.all([
      prisma.enquiry.count({ where: { status: "PENDING_ALLOCATION" } }),
      prisma.notification.count({ where: { status: "FAILED" } }),
    ]);

    return NextResponse.json(
      {
        ok: true,
        generatedAt: now.toISOString(),
        pendingAllocations: pendingCount,
        failedNotifications,
        providers: data,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    console.error("GET /api/dashboard/snapshot failed", e);
    return NextResponse.json({ ok: false, error: "Internal server error" }, { status: 500 });
  }
}
