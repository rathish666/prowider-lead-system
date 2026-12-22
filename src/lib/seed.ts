import { prisma } from "./prisma";
import { MONTHLY_QUOTA, PROVIDERS, RULES, SERVICES } from "./seed-data";

/**
 * Idempotent, race-safe seed using ON CONFLICT DO NOTHING. Safe to call on every
 * request / cold start: existing rows (quota state, rotation cursors, leads) are
 * never overwritten, so data survives restarts.
 */
export async function ensureSeeded(): Promise<void> {
  const [serviceCount, providerCount, ruleCount] = await Promise.all([
    prisma.service.count(),
    prisma.provider.count(),
    prisma.allocationRule.count(),
  ]);
  if (
    serviceCount >= SERVICES.length &&
    providerCount >= PROVIDERS.length &&
    ruleCount >= SERVICES.length
  ) {
    return;
  }

  await prisma.service.createMany({
    data: SERVICES.map((s) => ({ id: s.id, name: s.name, description: s.description })),
    skipDuplicates: true,
  });

  const now = new Date();
  await prisma.provider.createMany({
    data: PROVIDERS.map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      active: true,
      monthlyQuota: MONTHLY_QUOTA,
      quotaResetAt: now,
    })),
    skipDuplicates: true,
  });

  await prisma.providerService.createMany({
    data: PROVIDERS.flatMap((p) => p.serviceIds.map((serviceId) => ({ providerId: p.id, serviceId }))),
    skipDuplicates: true,
  });

  await prisma.subscription.createMany({
    data: PROVIDERS.map((p) => ({ providerId: p.id, status: "INACTIVE" as const })),
    skipDuplicates: true,
  });

  await prisma.allocationRule.createMany({
    data: SERVICES.map((s) => {
      const r = RULES[s.id];
      return {
        serviceId: s.id,
        mandatoryProviderIds: r.mandatory,
        poolProviderIds: r.pool,
        slotsFromPool: r.slotsFromPool,
        description: r.description,
        cursor: 0,
      };
    }),
    skipDuplicates: true,
  });
}

let seedPromise: Promise<void> | null = null;

/** Per-process cached seed so hot requests do not re-check every time. */
export function ensureSeededOnce(): Promise<void> {
  if (!seedPromise) {
    seedPromise = ensureSeeded().catch((e) => {
      seedPromise = null;
      throw e;
    });
  }
  return seedPromise;
}

// Allow `npm run db:seed` to run the same seed directly.
if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("prisma/seed.ts")) {
  ensureSeeded()
    .then(async () => {
      console.log("Seed complete.");
      await prisma.$disconnect();
    })
    .catch(async (e) => {
      console.error(e);
      await prisma.$disconnect();
      process.exit(1);
    });
}
