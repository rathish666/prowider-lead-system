"use client";

import { useEffect, useMemo, useState } from "react";

type Lead = {
  assignmentId: number;
  enquiryId: number;
  customerName: string;
  mobile: string;
  city: string;
  serviceId: number;
  serviceName: string;
  description: string;
  assignedAt: string;
  notificationStatus: string;
};

type ProviderSnapshot = {
  id: number;
  name: string;
  active: boolean;
  monthlyQuota: number;
  used: number;
  remaining: number;
  quotaResetsAt: string;
  services: string[];
  subscriptionStatus: string;
  totalLeadsReceived: number;
  leads: Lead[];
};

type Snapshot = {
  ok: boolean;
  generatedAt: string;
  pendingAllocations: number;
  failedNotifications: number;
  providers: ProviderSnapshot[];
};

const PAGE_SIZE = 5;

const NOTIFICATION_LABEL: Record<string, string> = {
  SENT: "Email sent",
  FAILED: "Email failed",
  PENDING: "Email pending",
};

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DashboardPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [pages, setPages] = useState<Record<number, number>>({});

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function load() {
      try {
        const res = await fetch("/api/dashboard/snapshot", { cache: "no-store" });
        const data = (await res.json()) as Snapshot & { error?: string };
        if (cancelled) return;
        if (data.ok) {
          setSnapshot(data);
          setError(null);
        } else {
          setError(data.error ?? "Failed to load dashboard");
        }
      } catch {
        if (!cancelled) setError("Unable to reach the server. Retrying…");
      } finally {
        if (!cancelled) timer = setTimeout(load, 2000);
      }
    }

    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  const filteredByProvider = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map: Record<number, Lead[]> = {};
    for (const p of snapshot?.providers ?? []) {
      map[p.id] = p.leads.filter((l) => {
        if (serviceFilter !== "all" && String(l.serviceId) !== serviceFilter) return false;
        if (!q) return true;
        return [l.customerName, l.mobile, l.city, l.description, l.serviceName]
          .join(" ")
          .toLowerCase()
          .includes(q);
      });
    }
    return map;
  }, [snapshot, search, serviceFilter]);

  const totalLeads = useMemo(
    () => (snapshot?.providers ?? []).reduce((sum, p) => sum + p.totalLeadsReceived, 0),
    [snapshot]
  );

  const filteredTotal = useMemo(
    () => Object.values(filteredByProvider).reduce((sum, leads) => sum + leads.length, 0),
    [filteredByProvider]
  );

  const filtersActive = search.trim() !== "" || serviceFilter !== "all";

  function clearFilters() {
    setSearch("");
    setServiceFilter("all");
    setPages({});
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Operations</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-tight text-ink">
            Provider dashboard
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Lead volume, quota usage and remaining capacity across all eight providers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
          <span className="badge badge-success">
            <span className="dot" />
            Live
          </span>
          <span>Auto-refresh · 2s</span>
          {snapshot && <span className="tabular-nums">Updated {formatDate(snapshot.generatedAt)}</span>}
        </div>
      </div>

      {error && (
        <div className="notice notice-danger mb-5">
          <p className="text-sm font-medium text-ink">Dashboard unavailable</p>
          <p className="mt-1 text-sm text-soft">{error}</p>
        </div>
      )}

      {snapshot && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard label="Providers" value={snapshot.providers.length} />
          <SummaryCard label="Leads distributed" value={totalLeads} />
          <SummaryCard
            label="Pending allocations"
            value={snapshot.pendingAllocations}
            tone={snapshot.pendingAllocations > 0 ? "warning" : "default"}
          />
          <SummaryCard
            label="Failed notifications"
            value={snapshot.failedNotifications}
            tone={snapshot.failedNotifications > 0 ? "danger" : "default"}
          />
        </div>
      )}

      <div className="card mb-6 p-4">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end">
          <div>
            <label htmlFor="search" className="label">
              Search leads
            </label>
            <div className="relative">
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-light)]"
              >
                <circle cx="7" cy="7" r="4.25" />
                <path d="m10.5 10.5 3 3" strokeLinecap="round" />
              </svg>
              <input
                id="search"
                className="input pl-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPages({});
                }}
                placeholder="Name, mobile, city or description"
              />
            </div>
          </div>

          <div>
            <label htmlFor="serviceFilter" className="label">
              Service
            </label>
            <select
              id="serviceFilter"
              className="input"
              value={serviceFilter}
              onChange={(e) => {
                setServiceFilter(e.target.value);
                setPages({});
              }}
            >
              <option value="all">All services</option>
              <option value="1">Service 1</option>
              <option value="2">Service 2</option>
              <option value="3">Service 3</option>
            </select>
          </div>

          <div className="flex items-center gap-3 pb-0.5">
            <span className="text-xs text-muted tabular-nums">
              {filteredTotal} {filteredTotal === 1 ? "lead" : "leads"}
            </span>
            {filtersActive && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {!snapshot && !error && (
        <div className="card p-10 text-center">
          <p className="text-sm font-medium text-ink">Loading dashboard</p>
          <p className="mt-1 text-xs text-muted">Fetching the latest data from the database…</p>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        {snapshot?.providers.map((p) => {
          const leads = filteredByProvider[p.id] ?? [];
          const pageCount = Math.max(1, Math.ceil(leads.length / PAGE_SIZE));
          const page = Math.min(pages[p.id] ?? 1, pageCount);
          const pageLeads = leads.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
          const pct = Math.min(100, Math.round((p.used / Math.max(1, p.monthlyQuota)) * 100));
          const full = p.remaining === 0;
          const barTone = full ? "progress-danger" : pct >= 70 ? "progress-warning" : "";

          return (
            <section key={p.id} className="card flex flex-col" data-provider-id={p.id}>
              <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-ink">{p.name}</h2>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {p.services.map((s) => (
                      <span key={s} className="badge badge-neutral">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className={p.active ? "badge badge-success" : "badge badge-neutral"}>
                    {p.active ? "Active" : "Inactive"}
                  </span>
                  <span
                    className={
                      p.subscriptionStatus === "ACTIVE"
                        ? "badge badge-accent"
                        : "badge badge-neutral"
                    }
                  >
                    {p.subscriptionStatus === "ACTIVE" ? "Subscribed" : "No subscription"}
                  </span>
                </div>
              </div>

              <div className="px-5 pt-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <Stat label="Monthly quota" value={String(p.monthlyQuota)} />
                  <Stat label="Total received" value={String(p.totalLeadsReceived)} />
                  <Stat label="Used this period" value={String(p.used)} />
                  <Stat
                    label="Remaining"
                    value={String(p.remaining)}
                    tone={full ? "danger" : "default"}
                  />
                </div>

                <div className="mt-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs text-muted">
                    <span>Quota usage</span>
                    <span className="tabular-nums">
                      {p.used} of {p.monthlyQuota}
                    </span>
                  </div>
                  <div className={`progress ${barTone}`}>
                    <span style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>

              <div className="flex-1 px-5 pb-5 pt-5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h3 className="text-[13px] font-semibold text-ink">Received leads</h3>
                  <span className="text-xs text-muted tabular-nums">
                    {leads.length}
                    {leads.length !== p.totalLeadsReceived ? ` of ${p.totalLeadsReceived}` : ""}
                  </span>
                </div>

                {pageLeads.length === 0 ? (
                  <div className="rounded-[6px] border border-dashed border-line px-4 py-6 text-center">
                    <p className="text-xs text-muted">
                      {p.totalLeadsReceived === 0
                        ? "No leads received yet."
                        : "No leads match the current filters."}
                    </p>
                  </div>
                ) : (
                  <ul className="divide-line">
                    {pageLeads.map((l) => (
                      <li key={l.assignmentId} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium leading-5 text-ink">
                              {l.customerName}
                              <span className="font-normal text-muted"> · {l.mobile}</span>
                            </p>
                            <p className="mt-0.5 text-xs text-muted">
                              {l.city} · Received {formatDate(l.assignedAt)}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <span className="badge badge-neutral">{l.serviceName}</span>
                            <span
                              className={
                                l.notificationStatus === "SENT"
                                  ? "badge badge-success"
                                  : l.notificationStatus === "FAILED"
                                    ? "badge badge-danger"
                                    : "badge badge-neutral"
                              }
                            >
                              {NOTIFICATION_LABEL[l.notificationStatus] ?? l.notificationStatus}
                            </span>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[13px] leading-5 text-soft">{l.description}</p>
                      </li>
                    ))}
                  </ul>
                )}

                {leads.length > PAGE_SIZE && (
                  <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-muted">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={page <= 1}
                      onClick={() => setPages((s) => ({ ...s, [p.id]: page - 1 }))}
                    >
                      Previous
                    </button>
                    <span className="tabular-nums">
                      Page {page} of {pageCount}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={page >= pageCount}
                      onClick={() => setPages((s) => ({ ...s, [p.id]: page + 1 }))}
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "warning" | "danger";
}) {
  const valueColor =
    tone === "danger"
      ? "text-[var(--danger)]"
      : tone === "warning"
        ? "text-[var(--warning)]"
        : "text-ink";

  return (
    <div className="card px-4 py-3.5">
      <p className="stat-label">{label}</p>
      <p className={`mt-1 text-[22px] font-semibold leading-tight tabular-nums ${valueColor}`}>
        {value}
      </p>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "danger";
}) {
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p
        className={`stat-value ${
          tone === "danger" ? "text-[var(--danger)]" : "text-ink"
        }`}
      >
        {value}
      </p>
    </div>
  );
}
