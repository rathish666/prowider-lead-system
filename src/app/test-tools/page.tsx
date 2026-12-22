"use client";

import { useCallback, useEffect, useState } from "react";

type Quota = {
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

type TestState = {
  ok: boolean;
  fetchedAt: string;
  quotas: Quota[];
  pendingAllocations: {
    id: number;
    customerName: string;
    mobile: string;
    city: string;
    serviceName: string;
    description: string;
    pendingReason: string | null;
    createdAt: string;
  }[];
  failedNotifications: {
    id: number;
    providerName: string;
    providerEmail: string;
    customerName: string;
    attempts: number;
    lastError: string | null;
    assignmentId: number;
  }[];
  recentEvents: {
    id: number;
    eventId: string;
    outcome: string;
    signatureValid: boolean;
    processed: boolean;
    providerId: number | null;
    receivedAt: string;
  }[];
  payments: {
    id: number;
    eventId: string;
    providerName: string;
    amount: number;
    currency: string;
    status: string;
    updatedAt: string;
  }[];
};

type OpResult = {
  title: string;
  ok: boolean;
  message: string;
  details?: unknown;
};

const PAYMENT_MODES: { mode: string; label: string; danger?: boolean }[] = [
  { mode: "success", label: "Simulate successful payment" },
  { mode: "failed", label: "Simulate failed payment" },
  { mode: "duplicate", label: "Trigger duplicate webhook calls" },
  { mode: "invalid-signature", label: "Test invalid webhook signature", danger: true },
];

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function TestToolsPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [state, setState] = useState<TestState | null>(null);
  const [stateError, setStateError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<OpResult | null>(null);

  const [genService, setGenService] = useState("mixed");
  const [simulateFail, setSimulateFail] = useState(false);
  const [payProvider, setPayProvider] = useState("1");

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/test-tools/state", { cache: "no-store" });
      if (res.status === 401) {
        setAuthed(false);
        return;
      }
      const data = (await res.json()) as TestState & { error?: string };
      if (data.ok) {
        setState(data);
        setStateError(null);
        setAuthed(true);
      } else {
        setStateError(data.error ?? "Failed to load state");
      }
    } catch {
      setStateError("Unable to reach the server");
    }
  }, []);

  useEffect(() => {
    fetch("/api/auth/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { authenticated?: boolean }) => {
        if (d.authenticated) {
          setAuthed(true);
          void loadState();
        } else {
          setAuthed(false);
        }
      })
      .catch(() => setAuthed(false));
  }, [loadState]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setLoginError(data.error ?? "Login failed");
        return;
      }
      setPassword("");
      setAuthed(true);
      await loadState();
    } catch {
      setLoginError("Network error");
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthed(false);
    setState(null);
    setResult(null);
  }

  async function run(title: string, fn: () => Promise<{ message: string; details?: unknown; ok?: boolean }>) {
    setBusy(title);
    try {
      const out = await fn();
      setResult({ title, ok: out.ok ?? true, message: out.message, details: out.details });
      await loadState();
    } catch (e) {
      setResult({
        title,
        ok: false,
        message: e instanceof Error ? e.message : "Operation failed",
      });
    } finally {
      setBusy(null);
    }
  }

  async function postJson(url: string, body: unknown) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as Record<string, unknown> & { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) throw new Error((data.error as string) ?? `Request failed (${res.status})`);
    return data;
  }

  function generate(count: number) {
    const label = count === 1 ? "Generate 1 lead" : `Generate ${count} leads simultaneously`;
    void run(label, async () => {
      const data = await postJson("/api/test-tools/generate-leads", {
        count,
        serviceId: genService === "mixed" ? "mixed" : Number(genService),
        simulateNotificationFailure: simulateFail,
      });
      const summary = data.summary as {
        assigned: number;
        pendingAllocation: number;
        duplicatesRejected: number;
        errors: number;
        notificationsFailed: number;
        durationMs: number;
      };
      return {
        message: `${data.message as string}${summary.notificationsFailed ? ` · ${summary.notificationsFailed} notification(s) failed (lead kept, retry available).` : ""}`,
        details: { summary, results: data.results },
      };
    });
  }

  function simulatePayment(mode: string, label: string) {
    void run(label, async () => {
      const data = await postJson("/api/test-tools/simulate-payment", {
        providerId: Number(payProvider),
        mode,
      });
      const steps = data.steps as { label: string; httpStatus: number; body: { message?: string; error?: string } }[];
      const message = steps
        .map((s) => `[${s.httpStatus}] ${s.label}: ${s.body.message ?? s.body.error ?? "done"}`)
        .join("\n");
      return {
        message,
        details: {
          providerId: data.providerId,
          paymentId: data.paymentId,
          eventId: data.eventId,
          paymentStatus: data.paymentStatus,
          providerQuota: data.providerQuota,
          steps,
        },
      };
    });
  }

  function retry(target: "notifications" | "allocations" | "all", label: string) {
    void run(label, async () => {
      const data = await postJson("/api/test-tools/retry", { target });
      return {
        message: data.message as string,
        details: { notifications: data.notifications, allocations: data.allocations },
      };
    });
  }

  if (authed === null) {
    return (
      <div className="mx-auto max-w-sm">
        <div className="card px-6 py-10 text-center">
          <p className="text-sm font-medium text-ink">Checking access</p>
          <p className="mt-1 text-xs text-muted">Verifying your admin session…</p>
        </div>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="mx-auto max-w-sm">
        <div className="text-center">
          <p className="eyebrow">Restricted area</p>
          <h1 className="mt-2 text-[26px] font-semibold leading-tight text-ink">Admin access</h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Sign in to run lead, payment and webhook simulations against the live database.
          </p>
        </div>

        <form onSubmit={login} className="card mt-6 p-6">
          <div>
            <label htmlFor="adminPassword" className="label">
              Admin password
            </label>
            <input
              id="adminPassword"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              autoFocus
            />
          </div>

          {loginError && (
            <p role="alert" className="mt-3 text-sm text-[var(--danger)]">
              {loginError}
            </p>
          )}

          <button type="submit" className="btn btn-primary mt-4 w-full">
            Sign in
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-muted">
          The testing panel is restricted to the evaluation team. Sessions expire after 12 hours.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Quality assurance</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-tight text-ink">Testing panel</h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Exercise every requirement without Postman. All results come from the live database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadState()}
            disabled={!!busy}
          >
            Refresh data
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void logout()}>
            Log out
          </button>
        </div>
      </div>

      {stateError && (
        <div className="notice notice-danger mb-5">
          <p className="text-sm font-medium text-ink">Could not load panel data</p>
          <p className="mt-1 text-sm text-soft">{stateError}</p>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card">
          <SectionHeader
            index="01"
            title="Lead generation"
            description="Fire 1, 10 or 20 leads in parallel to exercise concurrency, duplicate handling and quotas."
          />
          <div className="p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="sm:w-52">
                <label htmlFor="genService" className="label">
                  Service
                </label>
                <select
                  id="genService"
                  className="input"
                  value={genService}
                  onChange={(e) => setGenService(e.target.value)}
                >
                  <option value="mixed">Mixed (cycles 1, 2, 3)</option>
                  <option value="1">Service 1</option>
                  <option value="2">Service 2</option>
                  <option value="3">Service 3</option>
                </select>
              </div>
              <label className="flex items-center gap-2 pb-2 text-[13px] text-soft">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={simulateFail}
                  onChange={(e) => setSimulateFail(e.target.checked)}
                />
                Simulate email failure
              </label>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={!!busy} onClick={() => generate(1)}>
                {busy === "Generate 1 lead" ? "Working…" : "Generate 1 lead"}
              </button>
              <button className="btn btn-secondary" disabled={!!busy} onClick={() => generate(10)}>
                {busy === "Generate 10 leads simultaneously"
                  ? "Working…"
                  : "Generate 10 simultaneously"}
              </button>
              <button className="btn btn-secondary" disabled={!!busy} onClick={() => generate(20)}>
                {busy === "Generate 20 leads simultaneously"
                  ? "Working…"
                  : "Generate 20 simultaneously"}
              </button>
            </div>
          </div>
        </section>

        <section className="card">
          <SectionHeader
            index="02"
            title="Payments & webhooks"
            description="Create a pending payment, then call the real webhook processor with a signed or deliberately invalid payload."
          />
          <div className="p-5">
            <div className="sm:w-52">
              <label htmlFor="payProvider" className="label">
                Provider
              </label>
              <select
                id="payProvider"
                className="input"
                value={payProvider}
                onChange={(e) => setPayProvider(e.target.value)}
              >
                {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    Provider {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m.mode}
                  className={`btn ${m.danger ? "btn-danger" : "btn-secondary"}`}
                  disabled={!!busy}
                  onClick={() => simulatePayment(m.mode, m.label)}
                >
                  {busy === m.label ? "Working…" : m.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card lg:col-span-2">
          <SectionHeader
            index="03"
            title="Recovery & retry"
            description="Retry failed notification emails — assignments are never re-created — and re-attempt pending allocations once providers become eligible."
          />
          <div className="flex flex-wrap gap-2 p-5">
            <button
              className="btn btn-secondary"
              disabled={!!busy}
              onClick={() => retry("notifications", "Retry failed notifications")}
            >
              Retry failed notifications
            </button>
            <button
              className="btn btn-secondary"
              disabled={!!busy}
              onClick={() => retry("allocations", "Retry pending allocations")}
            >
              Retry pending allocations
            </button>
            <button
              className="btn btn-secondary"
              disabled={!!busy}
              onClick={() => retry("all", "Retry notifications & allocations")}
            >
              Retry all
            </button>
          </div>
        </section>
      </div>

      {result && (
        <div
          id="op-result"
          role="status"
          aria-live="polite"
          className={`notice mt-5 ${result.ok ? "notice-success" : "notice-danger"}`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                <span
                  className={`dot ${result.ok ? "text-[var(--success)]" : "text-[var(--danger)]"}`}
                />
                {result.title}
              </p>
              <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[13px] leading-6 text-soft">
                {result.message}
              </pre>
            </div>
            <button
              type="button"
              className="shrink-0 text-xs text-muted hover:text-[var(--ink)]"
              onClick={() => setResult(null)}
            >
              Dismiss
            </button>
          </div>

          {result.details !== undefined && (
            <details className="mt-3 border-t border-line pt-3">
              <summary className="cursor-pointer text-xs font-medium text-soft">
                Detailed response
              </summary>
              <pre className="mono mt-2 max-h-96 overflow-auto rounded-[5px] border border-line bg-[var(--surface-muted)] p-3 leading-5 text-soft">
                {JSON.stringify(result.details, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}

      {!state && !stateError && (
        <div className="card mt-5 p-6 text-center text-sm text-muted">Loading live data…</div>
      )}

      {state && (
        <div className="mt-5 space-y-5">
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">Provider quotas</h2>
                <p className="mt-0.5 text-xs text-muted">
                  Current usage and remaining capacity for the month.
                </p>
              </div>
              <p className="text-xs text-muted tabular-nums">
                Fetched {formatTime(state.fetchedAt)}
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Status</th>
                    <th>Subscription</th>
                    <th>Used / quota</th>
                    <th>Remaining</th>
                    <th>Resets</th>
                    <th>Notifications</th>
                  </tr>
                </thead>
                <tbody>
                  {state.quotas.map((q) => (
                    <tr key={q.id}>
                      <td className="font-medium text-[var(--ink)]">{q.name}</td>
                      <td>
                        <span className={q.active ? "badge badge-success" : "badge badge-neutral"}>
                          {q.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td>
                        <span
                          className={
                            q.subscriptionStatus === "ACTIVE"
                              ? "badge badge-accent"
                              : "badge badge-neutral"
                          }
                        >
                          {q.subscriptionStatus === "ACTIVE" ? "Subscribed" : "Inactive"}
                        </span>
                      </td>
                      <td className="tabular-nums">
                        {q.used} / {q.monthlyQuota}
                      </td>
                      <td
                        className={`font-semibold tabular-nums ${
                          q.remaining === 0 ? "text-[var(--danger)]" : "text-[var(--ink)]"
                        }`}
                      >
                        {q.remaining}
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted">
                        {formatDateTime(q.quotaResetAt)}
                      </td>
                      <td className="whitespace-nowrap text-xs">
                        <span
                          className={
                            q.failedNotifications > 0 ? "text-[var(--danger)]" : "text-muted"
                          }
                        >
                          {q.failedNotifications} failed
                        </span>
                        <span className="text-muted"> · {q.pendingNotifications} pending</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Pending allocations</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Leads held because a required provider was ineligible.
                  </p>
                </div>
                <span
                  className={
                    state.pendingAllocations.length > 0 ? "badge badge-warning" : "badge badge-neutral"
                  }
                >
                  {state.pendingAllocations.length}
                </span>
              </div>

              <div className="p-5">
                {state.pendingAllocations.length === 0 ? (
                  <p className="text-[13px] text-muted">No pending allocations.</p>
                ) : (
                  <ul className="max-h-80 divide-line overflow-auto">
                    {state.pendingAllocations.map((e) => (
                      <li key={e.id} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[13px] font-medium text-ink">
                            #{e.id} {e.customerName}
                            <span className="font-normal text-muted"> · {e.mobile}</span>
                          </p>
                          <span className="badge badge-neutral">{e.serviceName}</span>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-[var(--warning)]">
                          {e.pendingReason}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="card">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Failed notifications</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Leads remain assigned. Retry only re-sends the email.
                  </p>
                </div>
                <span
                  className={
                    state.failedNotifications.length > 0 ? "badge badge-danger" : "badge badge-neutral"
                  }
                >
                  {state.failedNotifications.length}
                </span>
              </div>

              <div className="p-5">
                {state.failedNotifications.length === 0 ? (
                  <p className="text-[13px] text-muted">No failed notifications.</p>
                ) : (
                  <ul className="max-h-80 divide-line overflow-auto">
                    {state.failedNotifications.map((n) => (
                      <li key={n.id} className="py-3 first:pt-0 last:pb-0">
                        <p className="text-[13px] font-medium text-ink">
                          {n.providerName}
                          <span className="font-normal text-muted"> · {n.providerEmail}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          Lead for {n.customerName} · Attempts: {n.attempts}
                        </p>
                        <p className="mt-1 break-words text-xs leading-5 text-[var(--danger)]">
                          {n.lastError}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                <h2 className="text-sm font-semibold text-ink">Payment records</h2>
                <span className="badge badge-neutral">{state.payments.length}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Provider</th>
                      <th>Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.payments.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-xs text-[var(--muted)]">
                          No payments recorded.
                        </td>
                      </tr>
                    ) : (
                      state.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="mono">{p.eventId}</td>
                          <td>{p.providerName}</td>
                          <td className="whitespace-nowrap tabular-nums">
                            {p.currency} {p.amount}
                          </td>
                          <td>
                            <PaymentBadge status={p.status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                <h2 className="text-sm font-semibold text-ink">Webhook event history</h2>
                <span className="badge badge-neutral">{state.recentEvents.length}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Signature</th>
                      <th>Outcome</th>
                      <th>Received</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.recentEvents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-xs text-[var(--muted)]">
                          No webhook deliveries recorded.
                        </td>
                      </tr>
                    ) : (
                      state.recentEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="mono">{ev.eventId}</td>
                          <td>
                            <span
                              className={
                                ev.signatureValid ? "badge badge-success" : "badge badge-danger"
                              }
                            >
                              {ev.signatureValid ? "Valid" : "Invalid"}
                            </span>
                          </td>
                          <td className="mono">{ev.outcome}</td>
                          <td className="whitespace-nowrap text-xs text-muted">
                            {formatTime(ev.receivedAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function SectionHeader({
  index,
  title,
  description,
}: {
  index: string;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-line px-5 py-4">
      <span className="mono mt-0.5 font-semibold text-[var(--muted-light)]">{index}</span>
      <div>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-xs leading-5 text-muted">{description}</p>
      </div>
    </div>
  );
}

function PaymentBadge({ status }: { status: string }) {
  const tone =
    status === "SUCCESS"
      ? "badge badge-success"
      : status === "FAILED"
        ? "badge badge-danger"
        : "badge badge-neutral";
  return <span className={tone}>{status}</span>;
}
