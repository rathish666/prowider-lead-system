import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { deliverNotificationsForEnquiries } from "./notifications";

export type LockedProvider = {
  id: number;
  name: string;
  active: boolean;
  monthlyQuota: number;
  quotaResetAt: Date;
  used: number;
};

export type AssignmentResult =
  | {
      status: "ASSIGNED";
      enquiryId: number;
      assignments: { providerId: number; providerName: string }[];
    }
  | { status: "PENDING_ALLOCATION"; enquiryId: number; reason: string };

export type NotificationSummary = {
  sent: number;
  failed: number;
  errors: { notificationId: number; error: string }[];
};

export class DuplicateEnquiryError extends Error {
  constructor() {
    super("This mobile number has already submitted an enquiry for this service.");
    this.name = "DuplicateEnquiryError";
  }
}

export type EnquiryInput = {
  customerName: string;
  mobile: string;
  city: string;
  serviceId: number;
  description: string;
};

function isUniqueViolation(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError
      ? e.code === "P2002"
      : typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002"
  );
}

type RuleRow = {
  id: number;
  serviceId: number;
  mandatoryProviderIds: number[];
  poolProviderIds: number[];
  slotsFromPool: number;
  cursor: number;
  description: string;
};

type LockedProviderRow = {
  id: number;
  name: string;
  active: boolean;
  monthlyQuota: number;
  quotaResetAt: string | Date;
  used: number;
  rule: RuleRow | null;
};

const TX_OPTIONS = { maxWait: 50000, timeout: 50000 };

/**
 * Serializes allocation and loads fresh state.
 *
 * IMPORTANT: the lock and the reads are two separate statements on purpose.
 * `SELECT ... FOR UPDATE` blocks until every concurrent allocator has committed.
 * A second statement (new READ COMMITTED snapshot) then sees all of those
 * committed assignments / quota resets. Combining the lock and a COUNT
 * subquery in one statement would evaluate the count against the pre-lock
 * snapshot and could overrun quotas under concurrency.
 *
 * Step 1 — lock every provider row in fixed order (no deadlocks; all services
 *          and the payment webhook use the same provider-row lock).
 * Step 2 — compute each provider's usage inside its quota period and read the
 *          persisted allocation rule (mandatory providers, pool, cursor):
 *          usage = assignments since max(quotaResetAt, start of current UTC month).
 *          - quota rolls over automatically each calendar month
 *          - a successful subscription payment sets quotaResetAt = now => usage 0 => quota 10
 */
async function lockProvidersAndRule(
  tx: Prisma.TransactionClient,
  serviceId: number
): Promise<{ providers: LockedProvider[]; rule: RuleRow | null }> {
  await tx.$queryRaw`SELECT id FROM "Provider" ORDER BY id FOR UPDATE`;

  const rows = await tx.$queryRaw<LockedProviderRow[]>`
    SELECT p.id, p.name, p.active, p."monthlyQuota", p."quotaResetAt",
      (SELECT COUNT(*)::int FROM "LeadAssignment" la
        WHERE la."providerId" = p.id
          AND la."assignedAt" >= GREATEST(
            p."quotaResetAt",
            date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
          )
      ) AS used,
      (SELECT row_to_json(r) FROM "AllocationRule" r WHERE r."serviceId" = ${serviceId}) AS rule
    FROM "Provider" p
    ORDER BY p.id
  `;
  const providers: LockedProvider[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    active: r.active,
    monthlyQuota: r.monthlyQuota,
    quotaResetAt: new Date(r.quotaResetAt),
    used: Number(r.used),
  }));
  const rule = rows.find((r) => r.rule)?.rule ?? null;
  return { providers, rule };
}

export type AllocationPlan = {
  selected: number[];
  newCursor: number;
  cursorChanged: boolean;
  reasons: string[];
};

/**
 * Pure allocation planner.
 *  - Mandatory providers must all be active and under quota, otherwise the lead
 *    cannot be allocated without breaking the rules.
 *  - Remaining slots are filled from the rotation pool by scanning from the
 *    persisted round-robin cursor and skipping ineligible providers.
 */
export function planAllocation(
  rule: {
    mandatoryProviderIds: number[];
    poolProviderIds: number[];
    slotsFromPool: number;
    cursor: number;
  },
  providers: LockedProvider[]
): AllocationPlan {
  const byId = new Map(providers.map((p) => [p.id, p]));
  const reasons: string[] = [];
  const { mandatoryProviderIds: mandatory, poolProviderIds: pool, slotsFromPool: need } = rule;

  for (const id of mandatory) {
    const p = byId.get(id);
    if (!p) reasons.push(`Mandatory Provider ${id} is not configured`);
    else if (!p.active) reasons.push(`${p.name} (mandatory) is inactive`);
    else if (p.used >= p.monthlyQuota)
      reasons.push(`${p.name} (mandatory) has exhausted monthly quota (${p.used}/${p.monthlyQuota})`);
  }

  const picked: number[] = [];
  const n = pool.length;
  const cursor = n > 0 ? ((rule.cursor % n) + n) % n : 0;
  let lastPickedIdx = -1;

  for (let k = 0; k < n && picked.length < need; k++) {
    const idx = (cursor + k) % n;
    const id = pool[idx];
    if (mandatory.includes(id) || picked.includes(id)) continue;
    const p = byId.get(id);
    if (!p || !p.active || p.used >= p.monthlyQuota) continue;
    picked.push(id);
    lastPickedIdx = idx;
  }

  if (picked.length < need) {
    const detail = pool
      .map((id) => {
        const p = byId.get(id);
        if (!p) return `${id}:missing`;
        if (!p.active) return `${p.name}:inactive`;
        if (p.used >= p.monthlyQuota) return `${p.name}:quota full ${p.used}/${p.monthlyQuota}`;
        return `${p.name}:eligible`;
      })
      .join(", ");
    reasons.push(
      `Rotation pool cannot fill ${need} slot(s): only ${picked.length} eligible [${detail}]`
    );
  }

  const cursorChanged = picked.length > 0 && n > 0;
  const newCursor = cursorChanged ? (lastPickedIdx + 1) % n : cursor;
  return { selected: [...mandatory, ...picked], newCursor, cursorChanged, reasons };
}

/**
 * Runs inside an open transaction. Locks providers, evaluates the rules, and
 * either assigns EXACTLY three providers (all-or-nothing) or leaves the enquiry
 * in PENDING_ALLOCATION with a recorded reason. Cursor only advances when the
 * allocation actually succeeds.
 */
async function allocateWithinTx(
  tx: Prisma.TransactionClient,
  enquiryId: number,
  serviceId: number
): Promise<AssignmentResult> {
  const { providers, rule } = await lockProvidersAndRule(tx, serviceId);
  if (!rule) {
    const reason = `No allocation rule configured for service ${serviceId}`;
    await tx.enquiry.update({
      where: { id: enquiryId },
      data: { status: "PENDING_ALLOCATION", pendingReason: reason },
    });
    return { status: "PENDING_ALLOCATION", enquiryId, reason };
  }

  const plan = planAllocation(rule, providers);

  if (plan.reasons.length > 0) {
    const reason = plan.reasons.join("; ");
    await tx.enquiry.update({
      where: { id: enquiryId },
      data: { status: "PENDING_ALLOCATION", pendingReason: reason },
    });
    return { status: "PENDING_ALLOCATION", enquiryId, reason };
  }

  await tx.enquiry.update({
    where: { id: enquiryId },
    data: { status: "ASSIGNED", pendingReason: null },
  });
  if (plan.cursorChanged) {
    await tx.allocationRule.update({ where: { serviceId }, data: { cursor: plan.newCursor } });
  }

  const created = await tx.leadAssignment.createManyAndReturn({
    data: plan.selected.map((providerId) => ({ enquiryId, providerId })),
    select: { id: true, providerId: true },
  });
  await tx.notification.createMany({
    data: created.map((a) => ({ assignmentId: a.id, providerId: a.providerId })),
  });

  const byId = new Map(providers.map((p) => [p.id, p]));
  const assignments = created
    .map((a) => ({
      providerId: a.providerId,
      providerName: byId.get(a.providerId)?.name ?? `Provider ${a.providerId}`,
    }))
    .sort((a, b) => a.providerId - b.providerId);

  return { status: "ASSIGNED", enquiryId, assignments };
}

export type SubmitEnquiryResponse = {
  result: AssignmentResult;
  notification: NotificationSummary | null;
};

/**
 * Creates an enquiry and distributes it in a single database transaction.
 * The unique index on (mobile, serviceId) rejects duplicate enquiries even when
 * many identical requests arrive at the same instant.
 */
export async function submitEnquiry(
  input: EnquiryInput,
  opts: { simulateNotificationFailure?: boolean } = {}
): Promise<SubmitEnquiryResponse> {
  let result: AssignmentResult;
  try {
    result = await prisma.$transaction(
      async (tx) => {
        const enquiry = await tx.enquiry.create({
          data: {
            customerName: input.customerName,
            mobile: input.mobile,
            city: input.city,
            serviceId: input.serviceId,
            description: input.description,
            status: "PENDING_ALLOCATION",
          },
        });
        return allocateWithinTx(tx, enquiry.id, input.serviceId);
      },
      TX_OPTIONS
    );
  } catch (e) {
    if (isUniqueViolation(e)) throw new DuplicateEnquiryError();
    throw e;
  }

  let notification: NotificationSummary | null = null;
  if (result.status === "ASSIGNED") {
    notification = await deliverNotificationsForEnquiries([result.enquiryId], {
      forceFail: opts.simulateNotificationFailure,
    });
  }
  return { result, notification };
}

/**
 * Re-runs distribution for enquiries left in PENDING_ALLOCATION (e.g. after a
 * mandatory provider paid and had their quota reset, or was re-activated).
 * Safe to call repeatedly: already-assigned enquiries are skipped and the
 * unique (enquiryId, providerId) index prevents duplicate assignments.
 */
export async function retryPendingAllocations() {
  const pending = await prisma.enquiry.findMany({
    where: { status: "PENDING_ALLOCATION" },
    orderBy: { id: "asc" },
    take: 500,
    select: { id: true, serviceId: true },
  });

  const results: (AssignmentResult | { status: "SKIPPED"; enquiryId: number })[] = [];
  const assignedIds: number[] = [];

  for (const e of pending) {
    const r = await prisma.$transaction(
      async (tx) => {
        const current = await tx.enquiry.findUnique({ where: { id: e.id }, select: { status: true } });
        if (!current || current.status !== "PENDING_ALLOCATION") {
          return { status: "SKIPPED" as const, enquiryId: e.id };
        }
        return allocateWithinTx(tx, e.id, e.serviceId);
      },
      TX_OPTIONS
    );
    results.push(r);
    if (r.status === "ASSIGNED") assignedIds.push(e.id);
  }

  const notification = await deliverNotificationsForEnquiries(assignedIds);
  return {
    attempted: pending.length,
    assigned: results.filter((r) => r.status === "ASSIGNED").length,
    stillPending: results.filter((r) => r.status === "PENDING_ALLOCATION").length,
    skipped: results.filter((r) => r.status === "SKIPPED").length,
    results,
    notification,
  };
}
