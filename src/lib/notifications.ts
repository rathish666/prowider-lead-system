import { prisma } from "./prisma";

type NotificationWithRefs = Awaited<ReturnType<typeof findNotification>>;

function findNotification(id: number) {
  return prisma.notification.findUniqueOrThrow({
    where: { id },
    include: {
      provider: true,
      assignment: { include: { enquiry: { include: { service: true } } } },
    },
  });
}

export class SimulatedNotificationError extends Error {
  constructor(message = "Simulated email delivery failure") {
    super(message);
    this.name = "SimulatedNotificationError";
  }
}

/**
 * Sends one lead notification email. When RESEND_API_KEY is configured it uses
 * Resend; otherwise delivery is simulated and succeeds. A simulated failure can
 * be forced so the retry flow can be demonstrated from /test-tools.
 */
async function sendEmail(n: NonNullable<NotificationWithRefs>, forceFail: boolean): Promise<void> {
  if (forceFail) throw new SimulatedNotificationError();
  if (process.env.FORCE_EMAIL_FAILURE === "1") {
    throw new SimulatedNotificationError("Email delivery disabled by FORCE_EMAIL_FAILURE=1");
  }
  const e = n.assignment.enquiry;
  const subject = `New ${e.service.name} lead: ${e.customerName} (${e.city})`;
  const text = [
    `Hello ${n.provider.name},`,
    "",
    "A new lead has been assigned to you on Prowider:",
    `Customer: ${e.customerName}`,
    `Mobile: ${e.mobile}`,
    `City: ${e.city}`,
    `Service: ${e.service.name}`,
    `Requirement: ${e.description}`,
    `Received: ${e.createdAt.toISOString()}`,
    "",
    "Log in to your dashboard to view the lead.",
  ].join("\n");

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return; // simulated success

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || "Prowider <onboarding@resend.dev>",
      to: n.provider.email,
      subject,
      text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Email provider responded ${res.status}: ${body.slice(0, 200)}`);
  }
}

/**
 * Attempts to deliver a list of notifications exactly once per call. It never
 * touches lead assignments, so retrying can never create duplicate leads.
 */
export async function attemptNotifications(
  notificationIds: number[],
  opts: { forceFail?: boolean } = {}
): Promise<{ sent: number; failed: number; errors: { notificationId: number; error: string }[] }> {
  let sent = 0;
  let failed = 0;
  const errors: { notificationId: number; error: string }[] = [];

  for (const id of notificationIds) {
    const n = await findNotification(id);
    if (!n || n.status === "SENT") continue;
    try {
      await sendEmail(n, !!opts.forceFail);
      await prisma.notification.update({
        where: { id },
        data: { status: "SENT", attempts: { increment: 1 }, sentAt: new Date(), lastError: null },
      });
      sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await prisma.notification.update({
        where: { id },
        data: { status: "FAILED", attempts: { increment: 1 }, lastError: message.slice(0, 500) },
      });
      failed++;
      errors.push({ notificationId: id, error: message });
    }
  }
  return { sent, failed, errors };
}

/** Deliver all PENDING notifications that belong to the given enquiry ids. */
export async function deliverNotificationsForEnquiries(
  enquiryIds: number[],
  opts: { forceFail?: boolean } = {}
) {
  if (enquiryIds.length === 0) return { sent: 0, failed: 0, errors: [] };
  const pending = await prisma.notification.findMany({
    where: { status: "PENDING", assignment: { enquiryId: { in: enquiryIds } } },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return attemptNotifications(pending.map((p) => p.id), opts);
}

/** Retry every FAILED notification (optionally limited to specific ids). */
export async function retryFailedNotifications(ids?: number[]) {
  const failed = await prisma.notification.findMany({
    where: { status: "FAILED", ...(ids && ids.length ? { id: { in: ids } } : {}) },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return attemptNotifications(failed.map((f) => f.id));
}
