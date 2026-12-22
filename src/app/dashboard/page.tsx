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

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Provider Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            All eight providers — leads, quotas and remaining capacity, live from the database.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-200">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Live · auto-updates every 2s
          </span>
          {snapshot && (
            <span className="text-slate-500">Updated {formatDate(snapshot.generatedAt)}</span>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {snapshot && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <div className="card p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Providers</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{snapshot.providers.length}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Pending allocations
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-600">{snapshot.pendingAllocations}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Failed notifications
            </p>
            <p className="mt-1 text-2xl font-bold text-red-600">{snapshot.failedNotifications}</p>
          </div>
        </div>
      )}

      <div className="card mb-6 flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="search" className="mb-1 block text-xs font-semibold text-slate-600">
            Search leads (name, mobile, city, description)
          </label>
          <input
            id="search"
            className="input"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPages({});
            }}
            placeholder="Search…"
          />
        </div>
        <div className="sm:w-64">
          <label htmlFor="serviceFilter" className="mb-1 block text-xs font-semibold text-slate-600">
            Filter by service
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
      </div>

      {!snapshot && !error && (
        <div className="card p-10 text-center text-sm text-slate-500">Loading dashboard…</div>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        {snapshot?.providers.map((p) => {
          const leads = filteredByProvider[p.id] ?? [];
          const pageCount = Math.max(1, Math.ceil(leads.length / PAGE_SIZE));
          const page = Math.min(pages[p.id] ?? 1, pageCount);
          const pageLeads = leads.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
          const pct = Math.min(100, Math.round((p.used / Math.max(1, p.monthlyQuota)) * 100));
          const full = p.remaining === 0;

          return (
            <section key={p.id} className="card flex flex-col p-5" data-provider-id={p.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{p.name}</h2>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {p.services.map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      p.active
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
                    }`}
                  >
                    {p.active ? "Active" : "Inactive"}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      p.subscriptionStatus === "ACTIVE"
                        ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                        : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
                    }`}
                  >
                    Subscription: {p.subscriptionStatus}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Monthly quota" value={String(p.monthlyQuota)} />
                <Stat label="Total received" value={String(p.totalLeadsReceived)} />
                <Stat label="Used this period" value={String(p.used)} />
                <Stat
                  label="Remaining quota"
                  value={String(p.remaining)}
                  tone={full ? "danger" : "ok"}
                />
              </div>

              <div className="mt-3">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-2 rounded-full transition-all ${
                      full ? "bg-red-500" : pct > 70 ? "bg-amber-500" : "bg-indigo-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="mt-5 flex-1">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-800">
                    Received leads{" "}
                    <span className="font-normal text-slate-500">
                      ({leads.length}
                      {leads.length !== p.totalLeadsReceived ? ` of ${p.totalLeadsReceived}` : ""})
                    </span>
                  </h3>
                </div>

                {pageLeads.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400">
                    {p.totalLeadsReceived === 0 ? "No leads received yet." : "No leads match your filters."}
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {pageLeads.map((l) => (
                      <li
                        key={l.assignmentId}
                        className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            {l.customerName}{" "}
                            <span className="font-normal text-slate-500">· {l.mobile}</span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-100">
                              {l.serviceName}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                l.notificationStatus === "SENT"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : l.notificationStatus === "FAILED"
                                    ? "bg-red-50 text-red-700"
                                    : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              Email: {l.notificationStatus}
                            </span>
                          </span>
                        </div>
                        <p className="mt-1 text-slate-700">{l.description}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          City: {l.city} · Received: {formatDate(l.assignedAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                {leads.length > PAGE_SIZE && (
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                    <button
                      type="button"
                      className="btn btn-secondary px-3 py-1"
                      disabled={page <= 1}
                      onClick={() => setPages((s) => ({ ...s, [p.id]: page - 1 }))}
                    >
                      ← Prev
                    </button>
                    <span>
                      Page {page} of {pageCount}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary px-3 py-1"
                      disabled={page >= pageCount}
                      onClick={() => setPages((s) => ({ ...s, [p.id]: page + 1 }))}
                    >
                      Next →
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

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "ok" | "danger";
}) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p
        className={`mt-0.5 text-lg font-bold ${
          tone === "danger" ? "text-red-600" : "text-slate-900"
        }`}
      >
        {value}
      </p>
    </div>
  );
}
