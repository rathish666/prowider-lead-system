import { NextResponse } from "next/server";
import { z } from "zod";
import { DuplicateEnquiryError, submitEnquiry, type SubmitEnquiryResponse } from "@/lib/allocation";
import { isAdminRequest } from "@/lib/auth";
import { getProviderQuotas } from "@/lib/quota";
import { ensureSeededOnce } from "@/lib/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  count: z.coerce.number().int().min(1).max(50).default(1),
  serviceId: z
    .union([z.literal("mixed"), z.coerce.number().int().min(1).max(3)])
    .default("mixed"),
  simulateNotificationFailure: z.boolean().optional().default(false),
});

const CITIES = ["Chennai", "Coimbatore", "Madurai", "Bengaluru", "Hyderabad", "Mumbai", "Pune"];
const SERVICE_NAMES: Record<number, string> = {
  1: "Service 1",
  2: "Service 2",
  3: "Service 3",
};

type LeadResult = {
  index: number;
  customerName: string;
  mobile: string;
  city: string;
  serviceId: number;
  serviceName: string;
  outcome: "ASSIGNED" | "PENDING_ALLOCATION" | "DUPLICATE" | "ERROR";
  enquiryId?: number;
  assignedTo?: string[];
  pendingReason?: string;
  notification?: SubmitEnquiryResponse["notification"];
  error?: string;
};

/**
 * POST /api/test-tools/generate-leads — admin only.
 * Body: { count, serviceId: 1|2|3|"mixed", simulateNotificationFailure? }
 * Fires all submissions in parallel via Promise.allSettled to exercise
 * concurrency handling in the database.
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
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }
  const { count, serviceId, simulateNotificationFailure } = parsed.data;

  await ensureSeededOnce();

  const stamp = String(Date.now()).slice(-6);
  const inputs = Array.from({ length: count }, (_, i) => {
    const svc = serviceId === "mixed" ? ((i % 3) + 1) : serviceId;
    const randomDigit = Math.floor(Math.random() * 10);
    const mobile = `9${stamp}${String(i).padStart(2, "0")}${randomDigit}`;
    return {
      index: i + 1,
      svc,
      input: {
        customerName: `Test Customer ${i + 1}`,
        mobile,
        city: CITIES[i % CITIES.length],
        serviceId: svc,
        description: `Automated test enquiry #${i + 1} for ${SERVICE_NAMES[svc]} (${new Date().toISOString()})`,
      },
    };
  });

  const startedAt = Date.now();
  const settled = await Promise.allSettled(
    inputs.map(({ input }) => submitEnquiry(input, { simulateNotificationFailure }))
  );
  const durationMs = Date.now() - startedAt;

  const results: LeadResult[] = settled.map((s, i) => {
    const { index, svc, input } = inputs[i];
    const base = {
      index,
      customerName: input.customerName,
      mobile: input.mobile,
      city: input.city,
      serviceId: svc,
      serviceName: SERVICE_NAMES[svc],
    };
    if (s.status === "rejected") {
      const err = s.reason;
      if (err instanceof DuplicateEnquiryError) {
        return { ...base, outcome: "DUPLICATE", error: err.message };
      }
      return { ...base, outcome: "ERROR", error: err instanceof Error ? err.message : String(err) };
    }
    const value = s.value;
    if (value.result.status === "ASSIGNED") {
      return {
        ...base,
        outcome: "ASSIGNED",
        enquiryId: value.result.enquiryId,
        assignedTo: value.result.assignments.map((a) => a.providerName),
        notification: value.notification ?? undefined,
      };
    }
    return {
      ...base,
      outcome: "PENDING_ALLOCATION",
      enquiryId: value.result.enquiryId,
      pendingReason: value.result.reason,
    };
  });

  const summary = {
    requested: count,
    assigned: results.filter((r) => r.outcome === "ASSIGNED").length,
    pendingAllocation: results.filter((r) => r.outcome === "PENDING_ALLOCATION").length,
    duplicatesRejected: results.filter((r) => r.outcome === "DUPLICATE").length,
    errors: results.filter((r) => r.outcome === "ERROR").length,
    notificationsSent: results.reduce((n, r) => n + (r.notification?.sent ?? 0), 0),
    notificationsFailed: results.reduce((n, r) => n + (r.notification?.failed ?? 0), 0),
    durationMs,
  };

  return NextResponse.json({
    ok: true,
    message: `${count} lead(s) generated in parallel in ${durationMs} ms: ${summary.assigned} assigned, ${summary.pendingAllocation} pending, ${summary.errors} errors.`,
    summary,
    results,
    quotas: await getProviderQuotas(),
  });
}
