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

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Request a Service</h1>
        <p className="mt-1 text-sm text-slate-600">
          Submit your enquiry and we will automatically connect you with up to three relevant
          service providers.
        </p>
      </div>

      <form onSubmit={onSubmit} className="card space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="customerName" className="mb-1 block text-sm font-medium text-slate-700">
              Customer Name
            </label>
            <input
              id="customerName"
              className="input"
              value={form.customerName}
              onChange={(e) => update("customerName", e.target.value)}
              placeholder="e.g. Priya Sharma"
              required
              minLength={2}
              maxLength={80}
            />
          </div>
          <div>
            <label htmlFor="mobile" className="mb-1 block text-sm font-medium text-slate-700">
              Mobile Number
            </label>
            <input
              id="mobile"
              className="input"
              value={form.mobile}
              onChange={(e) => update("mobile", e.target.value.replace(/\D/g, "").slice(0, 10))}
              placeholder="10-digit mobile number"
              inputMode="numeric"
              pattern="[6-9][0-9]{9}"
              required
            />
            <p className="mt-1 text-xs text-slate-500">
              The same mobile number can enquire once per service type.
            </p>
          </div>
          <div>
            <label htmlFor="city" className="mb-1 block text-sm font-medium text-slate-700">
              City
            </label>
            <input
              id="city"
              className="input"
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              placeholder="e.g. Chennai"
              required
              minLength={2}
              maxLength={60}
            />
          </div>
          <div>
            <label htmlFor="serviceId" className="mb-1 block text-sm font-medium text-slate-700">
              Service Type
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
          <label htmlFor="description" className="mb-1 block text-sm font-medium text-slate-700">
            Description of the Requirement
          </label>
          <textarea
            id="description"
            className="input min-h-28"
            value={form.description}
            onChange={(e) => update("description", e.target.value)}
            placeholder="Tell us what you need..."
            required
            minLength={5}
            maxLength={2000}
          />
        </div>

        <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={submitting}>
          {submitting ? "Submitting…" : "Submit Enquiry"}
        </button>
      </form>

      {result && (
        <div
          role="status"
          className={`mt-6 rounded-xl border p-5 text-sm ${
            !result.ok
              ? "border-red-200 bg-red-50 text-red-800"
              : result.status === "ASSIGNED"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          {!result.ok ? (
            <>
              <p className="font-semibold">Enquiry not submitted</p>
              <p className="mt-1">{result.error}</p>
            </>
          ) : result.status === "ASSIGNED" ? (
            <>
              <p className="font-semibold">Enquiry #{result.enquiryId} submitted successfully</p>
              <p className="mt-1">Distributed to exactly 3 providers:</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {result.assignedTo?.map((a) => (
                  <li
                    key={a.providerId}
                    className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"
                  >
                    {a.providerName}
                  </li>
                ))}
              </ul>
              {result.notification && result.notification.failed > 0 && (
                <p className="mt-3 text-amber-800">
                  Lead saved, but {result.notification.failed} notification(s) failed and will be
                  retried.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold">
                Enquiry #{result.enquiryId} saved — Pending allocation
              </p>
              <p className="mt-1">{result.pendingReason}</p>
              <p className="mt-1 text-xs">
                Allocation rules were not violated. The lead will be allocated when the required
                providers become eligible.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
