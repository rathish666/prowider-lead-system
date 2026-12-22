import { NextResponse } from "next/server";
import { z } from "zod";
import { retryPendingAllocations } from "@/lib/allocation";
import { isAdminRequest } from "@/lib/auth";
import { retryFailedNotifications } from "@/lib/notifications";
import { getProviderQuotas } from "@/lib/quota";
import { ensureSeededOnce } from "@/lib/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  target: z.enum(["notifications", "allocations", "all"]).default("all"),
});

/**
 * POST /api/test-tools/retry — admin only.
 * Retries FAILED notifications and/or PENDING_ALLOCATION enquiries.
 * Retrying never creates duplicate lead assignments.
 */
export async function POST(req: Request) {
  if (!(await isAdminRequest())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown = {};
  try {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "target must be notifications, allocations or all" }, { status: 400 });
  }
  const { target } = parsed.data;

  await ensureSeededOnce();

  const notifications =
    target === "notifications" || target === "all" ? await retryFailedNotifications() : null;
  const allocations =
    target === "allocations" || target === "all" ? await retryPendingAllocations() : null;

  const parts: string[] = [];
  if (notifications) {
    parts.push(`notifications retried: ${notifications.sent} sent, ${notifications.failed} still failed`);
  }
  if (allocations) {
    parts.push(
      `pending allocations retried: ${allocations.assigned} assigned, ${allocations.stillPending} still pending`
    );
  }

  return NextResponse.json({
    ok: true,
    target,
    message: parts.join("; "),
    notifications,
    allocations,
    quotas: await getProviderQuotas(),
  });
}
