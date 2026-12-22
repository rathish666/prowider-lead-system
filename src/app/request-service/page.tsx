"use client";

import { useState } from "react";

type SubmitResponse = {
  ok: boolean;
  message?: string;
  error?: string;
  enquiryId?: number;
  status?: "ASSIGNED" | "PENDING_ALLOCATION";
  assignedTo?: { providerId: number; providerName: string }[];
  pendingReason?: string;
  notification?: { sent: number; failed: number } | null;
};

const STEPS = [
  {
    title: "Submit your requirement",
    body: "Share your contact details, city and the service you need.",
  },
  {
    title: "We match three providers",
    body: "Eligible providers are selected by service, availability and remaining monthly quota.",
  },
  {
    title: "Providers contact you",
    body: "Your enquiry is delivered to each selected provider so they can follow up directly.",
  },
];

const COVERAGE = [
  { service: "Home deep cleaning", providers: "Providers 1–4" },
  { service: "AC repair & servicing", providers: "Providers 5–8" },
  { service: "Plumbing & electrical works", providers: "All providers" },
];

const STATS = [
  { value: "8", label: "Service providers" },
  { value: "3", label: "Matches per lead" },
  { value: "10", label: "Leads per provider / month" },
];

export default function RequestServicePage() {
  const [form, setForm] = useState({
    customerName: "",
    mobile: "",
    city: "",
    serviceId: "1",
    description: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResponse | null>(null);

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, serviceId: Number(form.serviceId) }),
      });
      const data = (await res.json()) as SubmitResponse;
      setResult(data);
      if (res.ok) {
        setForm({ customerName: "", mobile: "", city: "", serviceId: "1", description: "" });
      }
    } catch {
      setResult({ ok: false, error: "Network error. Please try again." });
    } finally {
      setSubmitting(false);
    }
  }

  const noticeTone = !result
    ? ""
    : !result.ok
      ? "notice-danger"
      : result.status === "ASSIGNED"
        ? "notice-success"
        : "notice-warning";

  return (
    <div>
      <header className="mb-8 flex flex-col gap-6 border-b border-line pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <p className="eyebrow">New enquiry</p>
          <h1 className="mt-2.5 text-[32px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[38px]">
            Request a service
          </h1>
          <p className="mt-3 text-[15px] leading-7 text-muted">
            Tell us what you need. Your enquiry is validated, saved, and matched with three
            suitable providers in one step.
          </p>
        </div>

        <dl className="flex shrink-0 flex-wrap gap-x-7 gap-y-4">
          {STATS.map((stat, index) => (
            <div
              key={stat.label}
              className={index === 0 ? "" : "border-l border-line pl-7"}
            >
              <dd className="text-[24px] font-semibold leading-none tracking-[-0.02em] text-ink tabular-nums">
                {stat.value}
              </dd>
              <dt className="mt-1.5 text-xs text-muted">{stat.label}</dt>
            </div>
          ))}
        </dl>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_336px]">
        <div>
          <form onSubmit={onSubmit} className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Enquiry details</h2>
                <p className="mt-0.5 text-xs text-muted">All fields are required.</p>
              </div>
              <span className="badge badge-neutral">About a minute</span>
            </div>

            <div className="space-y-5 p-6">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="customerName" className="label">
                    Customer name
                  </label>
                  <input
                    id="customerName"
                    className="input"
                    value={form.customerName}
                    onChange={(e) => update("customerName", e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </div>

                <div>
                  <label htmlFor="mobile" className="label">
                    Mobile number
                  </label>
                  <input
                    id="mobile"
                    className="input tabular-nums"
                    value={form.mobile}
                    onChange={(e) => update("mobile", e.target.value.replace(/\D/g, "").slice(0, 10))}
                    placeholder="10-digit mobile number"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    pattern="[6-9][0-9]{9}"
                    required
                  />
                  <p className="hint">10 digits, starting with 6–9. One enquiry per service.</p>
                </div>

                <div>
                  <label htmlFor="city" className="label">
                    City
                  </label>
                  <input
                    id="city"
                    className="input"
                    value={form.city}
                    onChange={(e) => update("city", e.target.value)}
                    placeholder="e.g. Chennai"
                    autoComplete="address-level2"
                    required
                    minLength={2}
                    maxLength={60}
                  />
                </div>

                <div>
                  <label htmlFor="serviceId" className="label">
                    Service type
                  </label>
                  <select
                    id="serviceId"
                    className="input"
                    value={form.serviceId}
                    onChange={(e) => update("serviceId", e.target.value)}
                    required
                  >
                    <option value="1">Service 1 — Home deep cleaning</option>
                    <option value="2">Service 2 — AC repair &amp; servicing</option>
                    <option value="3">Service 3 — Plumbing &amp; electrical works</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="description" className="label">
                  Description of the requirement
                </label>
                <textarea
                  id="description"
                  className="input min-h-32"
                  value={form.description}
                  onChange={(e) => update("description", e.target.value)}
                  placeholder="Describe the work, timing and any access details."
                  required
                  minLength={5}
                  maxLength={2000}
                />
                <div className="mt-1.5 flex items-center justify-between text-xs text-muted">
                  <span>At least 5 characters.</span>
                  <span className="tabular-nums">{form.description.length} / 2000</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-line bg-[var(--surface-muted)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-xs text-xs leading-5 text-muted">
                The same mobile number can enquire once per service type.
              </p>
              <button
                type="submit"
                className="btn btn-primary min-w-[150px]"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Submitting…
                  </>
                ) : (
                  "Submit enquiry"
                )}
              </button>
            </div>
          </form>

          {result && (
            <div role="status" aria-live="polite" className={`notice mt-5 ${noticeTone}`}>
              <div className="flex items-start gap-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                    !result.ok
                      ? "bg-[var(--danger)]"
                      : result.status === "ASSIGNED"
                        ? "bg-[var(--success)]"
                        : "bg-[var(--warning)]"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  {!result.ok ? (
                    <>
                      <p className="text-sm font-semibold text-ink">Enquiry not submitted</p>
                      <p className="mt-1 text-sm leading-6 text-soft">{result.error}</p>
                    </>
                  ) : result.status === "ASSIGNED" ? (
                    <>
                      <p className="text-sm font-semibold text-ink">
                        Enquiry #{result.enquiryId} submitted
                      </p>
                      <p className="mt-1 text-sm leading-6 text-soft">
                        Distributed to three providers:
                      </p>
                      <ul className="mt-2.5 flex flex-wrap gap-1.5">
                        {result.assignedTo?.map((a) => (
                          <li key={a.providerId} className="badge badge-neutral">
                            {a.providerName}
                          </li>
                        ))}
                      </ul>
                      {result.notification && result.notification.failed > 0 && (
                        <p className="mt-3 text-sm leading-6 text-[var(--warning)]">
                          The lead was saved, but {result.notification.failed} notification
                          {result.notification.failed === 1 ? "" : "s"} failed and will be retried.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-ink">
                        Enquiry #{result.enquiryId} saved — pending allocation
                      </p>
                      <p className="mt-1 text-sm leading-6 text-soft">{result.pendingReason}</p>
                      <p className="mt-2.5 rounded-[8px] border border-line bg-white/70 px-3 py-2 text-xs leading-5 text-muted">
                        No allocation rule was broken. The lead will be distributed automatically
                        once the required providers become eligible again.
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-5">
          <section className="card p-5 sm:p-6">
            <h2 className="text-[15px] font-semibold text-ink">What happens next</h2>
            <ol className="mt-5 space-y-5">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3.5">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line bg-[var(--surface-muted)] text-[11px] font-semibold text-soft tabular-nums">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-[13px] font-medium leading-5 text-ink">{step.title}</p>
                    <p className="mt-1 text-xs leading-5 text-muted">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="text-[15px] font-semibold text-ink">Service coverage</h2>
            <ul className="mt-3 divide-line">
              {COVERAGE.map((item) => (
                <li
                  key={item.service}
                  className="flex items-center justify-between gap-3 py-2.5 text-[13px] first:pt-1 last:pb-0"
                >
                  <span className="text-soft">{item.service}</span>
                  <span className="shrink-0 text-xs text-muted">{item.providers}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-muted">
              Each provider receives at most 10 leads per month. When a required provider is at
              capacity, the enquiry is held rather than assigned incorrectly.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
