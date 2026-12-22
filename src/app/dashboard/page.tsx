"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatedNumber } from "@/components/animated-number";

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

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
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
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Operations</p>
          <h1 className="mt-2.5 text-[32px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[38px]">
            Provider dashboard
          </h1>
          <p className="mt-2.5 max-w-xl text-[15px] leading-7 text-muted">
            Lead volume, quota usage and remaining capacity across all eight providers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
          <span className="live-pill">
            <span className="live-dot" aria-hidden="true" />
            Live
          </span>
          <span>Refreshes every 2 seconds</span>
          {snapshot && (
            <span className="tabular-nums">Updated {formatDate(snapshot.generatedAt)}</span>
          )}
        </div>
      </div>

      {error && (
        <div className="notice notice-danger mb-5">
          <p className="text-sm font-semibold text-ink">Dashboard unavailable</p>
          <p className="mt-1 text-sm text-soft">{error}</p>
        </div>
      )}

      {snapshot && (
        <div className="stagger mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard
            label="Providers"
            value={snapshot.providers.length}
            hint="Active in the network"
            icon={<ProvidersIcon />}
          />
          <SummaryCard
            label="Leads distributed"
            value={totalLeads}
            hint="Total assignments across providers"
            icon={<LeadsIcon />}
          />
          <SummaryCard
            label="Pending allocations"
            value={snapshot.pendingAllocations}
            hint="Awaiting eligible capacity"
            icon={<ClockIcon />}
            tone={snapshot.pendingAllocations > 0 ? "warning" : "default"}
          />
          <SummaryCard
            label="Failed notifications"
            value={snapshot.failedNotifications}
            hint="Retry available in test tools"
            icon={<AlertIcon />}
            tone={snapshot.failedNotifications > 0 ? "danger" : "default"}
          />
        </div>
      )}

      {!snapshot && !error && (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="card p-5">
                <div className="flex items-start justify-between">
                  <div className="skeleton h-3 w-24" />
                  <div className="skeleton h-8 w-8 rounded-[8px]" />
                </div>
                <div className="skeleton mt-4 h-8 w-16" />
                <div className="skeleton mt-3 h-3 w-36" />
              </div>
            ))}
          </div>
          <div className="card mb-6 p-5">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
              <div>
                <div className="skeleton h-3 w-20" />
                <div className="skeleton mt-2.5 h-10 w-full" />
              </div>
              <div>
                <div className="skeleton h-3 w-16" />
                <div className="skeleton mt-2.5 h-10 w-full" />
              </div>
            </div>
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="card p-5">
                <div className="flex items-center gap-3">
                  <div className="skeleton h-10 w-10 rounded-[9px]" />
                  <div>
                    <div className="skeleton h-4 w-28" />
                    <div className="skeleton mt-2 h-3 w-36" />
                  </div>
                </div>
                <div className="skeleton mt-5 h-[62px] w-full rounded-[8px]" />
                <div className="skeleton mt-4 h-[6px] w-full" />
                <div className="mt-5 space-y-3">
                  <div className="skeleton h-16 w-full" />
                  <div className="skeleton h-16 w-full" />
                  <div className="skeleton h-16 w-full" />
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {snapshot && (
        <div className="card mb-6 p-5">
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

            <div className="flex items-center gap-3 pb-2.5">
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
      )}

      <div className="stagger grid gap-5 xl:grid-cols-2">
        {snapshot?.providers.map((p) => {
          const leads = filteredByProvider[p.id] ?? [];
          const pageCount = Math.max(1, Math.ceil(leads.length / PAGE_SIZE));
          const page = Math.min(pages[p.id] ?? 1, pageCount);
          const pageLeads = leads.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
          const pct = Math.min(100, Math.round((p.used / Math.max(1, p.monthlyQuota)) * 100));
          const full = p.remaining === 0;
          const barTone = full ? "progress-danger" : pct >= 70 ? "progress-warning" : "";

          return (
            <section key={p.id} className="card card-hover flex flex-col" data-provider-id={p.id}>
              <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="provider-mark" aria-hidden="true">
                    {String(p.id).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">
                      {p.name}
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {p.services.map((s) => (
                        <span key={s} className="badge badge-neutral">
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className={p.active ? "badge badge-success" : "badge badge-neutral"}>
                    {p.active && <span className="dot" aria-hidden="true" />}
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
                <div className="stat-grid grid-cols-2 sm:grid-cols-4">
                  <div className="stat-cell">
                    <p className="stat-label">Monthly quota</p>
                    <p className="stat-value">{p.monthlyQuota}</p>
                  </div>
                  <div className="stat-cell">
                    <p className="stat-label">Total received</p>
                    <p className="stat-value">{p.totalLeadsReceived}</p>
                  </div>
                  <div className="stat-cell">
                    <p className="stat-label">Used this period</p>
                    <p className="stat-value">{p.used}</p>
                  </div>
                  <div className="stat-cell">
                    <p className="stat-label">Remaining</p>
                    <p
                      className={`stat-value ${
                        full ? "text-[var(--danger)]" : "text-[var(--ink)]"
                      }`}
                    >
                      {p.remaining}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between text-xs text-muted">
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

              <div className="flex-1 px-5 pb-5 pt-6">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-[13px] font-semibold text-ink">Received leads</h3>
                  <span className="badge badge-neutral tabular-nums">
                    {leads.length}
                    {leads.length !== p.totalLeadsReceived ? ` of ${p.totalLeadsReceived}` : ""}
                  </span>
                </div>

                {pageLeads.length === 0 ? (
                  <div className="rounded-[10px] border border-dashed border-[var(--border-strong)] px-4 py-8 text-center">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="mx-auto h-7 w-7 text-[var(--muted-light)]"
                    >
                      <path d="M4 13.5 6.2 5.9A1.5 1.5 0 0 1 7.6 4.8h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13.5v4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-4Z" />
                      <path d="M4 13.5h4l1 2h6l1-2h4" />
                    </svg>
                    <p className="mt-3 text-[13px] font-medium text-soft">
                      {p.totalLeadsReceived === 0
                        ? "No leads received yet"
                        : "No leads match the current filters"}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {p.totalLeadsReceived === 0
                        ? "Assigned enquiries will appear here automatically."
                        : "Try a different search term or clear the filters."}
                    </p>
                  </div>
                ) : (
                  <ul className="divide-line">
                    {pageLeads.map((l) => (
                      <li
                        key={l.assignmentId}
                        className="-mx-2 flex gap-3 rounded-[8px] px-2 py-3.5 transition-colors hover:bg-[var(--surface-muted)]"
                      >
                        <span className="avatar" aria-hidden="true">
                          {initials(l.customerName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold leading-5 text-ink">
                                {l.customerName}
                              </p>
                              <p className="mt-0.5 text-xs text-muted tabular-nums">
                                {l.mobile} · {l.city}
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
                          <p className="mt-2 text-[13px] leading-6 text-soft">{l.description}</p>
                          <p className="mt-1.5 text-[11px] text-muted">
                            Received {formatDate(l.assignedAt)}
                          </p>
                        </div>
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
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ReactNode;
  tone?: "default" | "warning" | "danger";
}) {
  const valueColor =
    tone === "danger"
      ? "text-[var(--danger)]"
      : tone === "warning"
        ? "text-[var(--warning)]"
        : "text-ink";

  const tileClass =
    tone === "danger"
      ? "icon-tile icon-tile-danger"
      : tone === "warning"
        ? "icon-tile icon-tile-warning"
        : "icon-tile";

  return (
    <div className="card card-hover p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted">{label}</p>
        <span className={tileClass} aria-hidden="true">
          {icon}
        </span>
      </div>
      <p
        className={`mt-3 text-[30px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${valueColor}`}
      >
        <AnimatedNumber value={value} />
      </p>
      <p className="mt-2.5 text-xs leading-5 text-muted">{hint}</p>
    </div>
  );
}

function ProvidersIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4">
      <circle cx="7" cy="7" r="2.6" />
      <path d="M2.5 16c.4-2.6 2.1-4 4.5-4s4.1 1.4 4.5 4" strokeLinecap="round" />
      <path d="M13.2 5.1a2.4 2.4 0 0 1 0 4.6M14.6 12.4c1.6.4 2.6 1.6 2.9 3.6" strokeLinecap="round" />
    </svg>
  );
}

function LeadsIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4">
      <path d="M17.2 2.8 9.1 10.9M17.2 2.8l-5 14.4-3.1-6.3-6.3-3.1 14.4-5Z" strokeLinejoin="round" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4">
      <circle cx="10" cy="10" r="7.2" />
      <path d="M10 6v4.3l2.8 1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4">
      <path d="M10 3.2 17.2 15.8H2.8L10 3.2Z" strokeLinejoin="round" />
      <path d="M10 8v3.2" strokeLinecap="round" />
      <circle cx="10" cy="13.3" r="0.5" fill="currentColor" stroke="none" />
    </svg>
  );
}
