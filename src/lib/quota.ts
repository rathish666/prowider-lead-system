import { prisma } from "./prisma";
import { ensureSeededOnce } from "./seed";

export type ProviderQuotaRow = {
  id: number;
  name: string;
  active: boolean;
  monthlyQuota: number;
  used: number;
  remaining: number;
  quotaResetAt: string;
  subscriptionStatus: string;
  pendingNotifications: number;
  failedNotifications: number;
};

/** Live quota view for all providers (used by /test-tools). */
export async function getProviderQuotas(): Promise<ProviderQuotaRow[]> {
  await ensureSeededOnce();
  const [providers, usage] = await Promise.all([
    prisma.provider.findMany({
      orderBy: { id: "asc" },
      include: { subscription: true, notifications: { select: { status: true } } },
    }),
    prisma.$queryRaw<{ id: number; used: number }[]>`
      SELECT p.id, COALESCE(c.used, 0)::int AS used
      FROM "Provider" p
      LEFT JOIN (
        SELECT la."providerId" AS id, COUNT(*)::int AS used
        FROM "LeadAssignment" la
        JOIN "Provider" pp ON pp.id = la."providerId"
        WHERE la."assignedAt" >= GREATEST(
          pp."quotaResetAt",
          date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        )
        GROUP BY la."providerId"
      ) c ON c.id = p.id
      ORDER BY p.id
    `,
  ]);
  const usedById = new Map(usage.map((u) => [u.id, Number(u.used)]));
  return providers.map((p) => {
    const used = usedById.get(p.id) ?? 0;
    return {
      id: p.id,
      name: p.name,
      active: p.active,
      monthlyQuota: p.monthlyQuota,
      used,
      remaining: Math.max(0, p.monthlyQuota - used),
      quotaResetAt: p.quotaResetAt.toISOString(),
      subscriptionStatus: p.subscription?.status ?? "INACTIVE",
      pendingNotifications: p.notifications.filter((n) => n.status === "PENDING").length,
      failedNotifications: p.notifications.filter((n) => n.status === "FAILED").length,
    };
  });
}
