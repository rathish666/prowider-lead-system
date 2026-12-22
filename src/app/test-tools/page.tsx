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
      return { message: data.message as string, details: { notifications: data.notifications, allocations: data.allocations } };
    });
  }

  if (authed === null) {
    return <div className="card p-10 text-center text-sm text-slate-500">Checking access…</div>;
  }

  if (!authed) {
    return (
      <div className="mx-auto max-w-md">
        <form onSubmit={login} className="card space-y-4 p-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Test Tools — Admin Login</h1>
            <p className="mt-1 text-sm text-slate-600">
              This panel is protected. Enter the admin password to simulate leads, payments and
              webhooks.
            </p>
          </div>
          <div>
            <label htmlFor="adminPassword" className="mb-1 block text-sm font-medium text-slate-700">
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
            />
          </div>
          {loginError && <p className="text-sm text-red-700">{loginError}</p>}
          <button type="submit" className="btn btn-primary w-full">
            Log in
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Testing Panel</h1>
          <p className="mt-1 text-sm text-slate-600">
            Exercise every requirement without Postman. All results come from the live database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn btn-secondary" onClick={() => void loadState()} disabled={!!busy}>
            Refresh data
          </button>
          <button className="btn btn-secondary" onClick={() => void logout()}>
            Log out
          </button>
        </div>
      </div>

      {stateError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {stateError}
        </div>
      )}

      {result && (
        <div
          role="status"
          className={`rounded-xl border p-4 ${
            result.ok
              ? "border-emerald-200 bg-emerald-50"
              : "border-red-200 bg-red-50"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">
                {result.ok ? "✓" : "✗"} {result.title}
              </p>
              <pre className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800">
                {result.message}
              </pre>
            </div>
            <button
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              onClick={() => setResult(null)}
            >
              Dismiss
            </button>
          </div>
          {result.details !== undefined && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                View detailed results
              </summary>
              <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-white/80 p-3 text-xs text-slate-700 ring-1 ring-slate-200">
                {JSON.stringify(result.details, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-bold text-slate-900">1. Generate test leads</h2>
          <p className="mt-1 text-xs text-slate-500">
            10 / 20 leads are fired as parallel HTTP requests to test concurrency, duplicates,
            quotas and allocation rules.
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="sm:w-48">
              <label htmlFor="genService" className="mb-1 block text-xs font-semibold text-slate-600">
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
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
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
            <button
              className="btn btn-primary"
              disabled={!!busy}
              onClick={() => generate(10)}
            >
              {busy === "Generate 10 leads simultaneously" ? "Working…" : "Generate 10 leads simultaneously"}
            </button>
            <button
              className="btn btn-primary"
              disabled={!!busy}
              onClick={() => generate(20)}
            >
              {busy === "Generate 20 leads simultaneously" ? "Working…" : "Generate 20 leads simultaneously"}
            </button>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="font-bold text-slate-900">2. Payment &amp; webhook simulation</h2>
          <p className="mt-1 text-xs text-slate-500">
            Creates a pending payment for the provider, then calls the real webhook processor with
            a signed (or deliberately invalid) payload.
          </p>
          <div className="mt-4 sm:w-48">
            <label htmlFor="payProvider" className="mb-1 block text-xs font-semibold text-slate-600">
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
        </section>

        <section className="card p-5 lg:col-span-2">
          <h2 className="font-bold text-slate-900">3. Recovery &amp; retry</h2>
          <p className="mt-1 text-xs text-slate-500">
            Retries failed notification emails (assignments are never re-created) and re-attempts
            pending allocations after providers become eligible again.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn btn-secondary" disabled={!!busy} onClick={() => retry("notifications", "Retry failed notifications")}>
              Retry failed notifications
            </button>
            <button className="btn btn-secondary" disabled={!!busy} onClick={() => retry("allocations", "Retry pending allocations")}>
              Retry pending allocations
            </button>
            <button className="btn btn-secondary" disabled={!!busy} onClick={() => retry("all", "Retry notifications & allocations")}>
              Retry all
            </button>
          </div>
        </section>
      </div>

      {state && (
        <>
          <section className="card overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-bold text-slate-900">Provider quotas</h2>
              <p className="text-xs text-slate-500">Fetched {new Date(state.fetchedAt).toLocaleTimeString()}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Provider</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Subscription</th>
                    <th className="px-4 py-2.5">Used / Quota</th>
                    <th className="px-4 py-2.5">Remaining</th>
                    <th className="px-4 py-2.5">Quota reset at</th>
                    <th className="px-4 py-2.5">Notifications (failed)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.quotas.map((q) => (
                    <tr key={q.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-800">{q.name}</td>
                      <td className="px-4 py-2.5">
                        <span className={q.active ? "text-emerald-700" : "text-slate-400"}>
                          {q.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            q.subscriptionStatus === "ACTIVE"
                              ? "bg-violet-50 text-violet-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {q.subscriptionStatus}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs">
                        {q.used} / {q.monthlyQuota}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-bold ${
                          q.remaining === 0 ? "text-red-600" : "text-slate-800"
                        }`}
                      >
                        {q.remaining}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {new Date(q.quotaResetAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {q.failedNotifications} failed / {q.pendingNotifications} pending
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="font-bold text-slate-900">
                Pending lead allocations{" "}
                <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                  {state.pendingAllocations.length}
                </span>
              </h2>
              {state.pendingAllocations.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">No pending allocations.</p>
              ) : (
                <ul className="mt-3 max-h-80 space-y-2 overflow-auto">
                  {state.pendingAllocations.map((e) => (
                    <li key={e.id} className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm">
                      <p className="font-semibold text-slate-800">
                        #{e.id} {e.customerName} · {e.mobile} · {e.serviceName}
                      </p>
                      <p className="mt-1 text-xs text-amber-900">{e.pendingReason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card p-5">
              <h2 className="font-bold text-slate-900">
                Failed notifications{" "}
                <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                  {state.failedNotifications.length}
                </span>
              </h2>
              {state.failedNotifications.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">No failed notifications.</p>
              ) : (
                <ul className="mt-3 max-h-80 space-y-2 overflow-auto">
                  {state.failedNotifications.map((n) => (
                    <li key={n.id} className="rounded-lg border border-red-200 bg-red-50/60 p-3 text-sm">
                      <p className="font-semibold text-slate-800">
                        #{n.id} → {n.providerName} ({n.providerEmail}) · lead for {n.customerName}
                      </p>
                      <p className="mt-1 text-xs text-red-800">
                        Attempts: {n.attempts} · Error: {n.lastError}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3">
                <h2 className="font-bold text-slate-900">Payment records</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Event ID</th>
                      <th className="px-4 py-2">Provider</th>
                      <th className="px-4 py-2">Amount</th>
                      <th className="px-4 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2 font-mono">{p.eventId}</td>
                        <td className="px-4 py-2">{p.providerName}</td>
                        <td className="px-4 py-2">
                          {p.currency} {p.amount}
                        </td>
                        <td className="px-4 py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              p.status === "SUCCESS"
                                ? "bg-emerald-50 text-emerald-700"
                                : p.status === "FAILED"
                                  ? "bg-red-50 text-red-700"
                                  : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3">
                <h2 className="font-bold text-slate-900">Webhook event history</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Event ID</th>
                      <th className="px-4 py-2">Signature</th>
                      <th className="px-4 py-2">Outcome</th>
                      <th className="px-4 py-2">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.recentEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-2 font-mono">{ev.eventId}</td>
                        <td className="px-4 py-2">
                          <span className={ev.signatureValid ? "text-emerald-700" : "text-red-700"}>
                            {ev.signatureValid ? "valid" : "invalid"}
                          </span>
                        </td>
                        <td className="px-4 py-2 font-mono">{ev.outcome}</td>
                        <td className="px-4 py-2 text-slate-500">
                          {new Date(ev.receivedAt).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
