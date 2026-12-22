// Shared, DB-independent seed data for the assignment.
// Three services and eight providers with the exact mapping from the brief.

export const SERVICES = [
  { id: 1, name: "Service 1", description: "Home deep cleaning" },
  { id: 2, name: "Service 2", description: "AC repair & servicing" },
  { id: 3, name: "Service 3", description: "Plumbing & electrical works" },
] as const;

export type ProviderSeed = {
  id: number;
  name: string;
  email: string;
  serviceIds: number[];
};

export const PROVIDERS: ProviderSeed[] = [
  { id: 1, name: "Provider 1", email: "provider1@prowider.test", serviceIds: [1, 3] },
  { id: 2, name: "Provider 2", email: "provider2@prowider.test", serviceIds: [1, 3] },
  { id: 3, name: "Provider 3", email: "provider3@prowider.test", serviceIds: [1, 3] },
  { id: 4, name: "Provider 4", email: "provider4@prowider.test", serviceIds: [1, 3] },
  { id: 5, name: "Provider 5", email: "provider5@prowider.test", serviceIds: [2, 3] },
  { id: 6, name: "Provider 6", email: "provider6@prowider.test", serviceIds: [2, 3] },
  { id: 7, name: "Provider 7", email: "provider7@prowider.test", serviceIds: [2, 3] },
  { id: 8, name: "Provider 8", email: "provider8@prowider.test", serviceIds: [2, 3] },
];

export const MONTHLY_QUOTA = 10;

// Allocation rules exactly per the brief.
export const RULES: Record<
  number,
  { mandatory: number[]; pool: number[]; slotsFromPool: number; description: string }
> = {
  1: {
    mandatory: [1],
    pool: [2, 3, 4],
    slotsFromPool: 2,
    description: "Service 1: Provider 1 always; remaining 2 rotate across Providers 2, 3, 4.",
  },
  2: {
    mandatory: [5],
    pool: [6, 7, 8],
    slotsFromPool: 2,
    description: "Service 2: Provider 5 always; remaining 2 rotate across Providers 6, 7, 8.",
  },
  3: {
    mandatory: [1, 4],
    pool: [2, 3, 5, 6, 7, 8],
    slotsFromPool: 1,
    description:
      "Service 3: Providers 1 and 4 always; remaining 1 rotates across Providers 2, 3, 5, 6, 7, 8.",
  },
};

/** Start of the current UTC calendar month. */
export function startOfMonthUtc(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

/** The instant from which a provider's lead usage is counted. */
export function quotaPeriodStart(quotaResetAt: Date, now: Date = new Date()): Date {
  const monthStart = startOfMonthUtc(now);
  return quotaResetAt > monthStart ? quotaResetAt : monthStart;
}
