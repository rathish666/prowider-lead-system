# Prowider — Lead Generation & Automatic Distribution System

A functional mini-version of Prowider built for the Full Stack Internship Evaluation Assignment.

Customers submit enquiries on a public page. Every enquiry is atomically saved and automatically
distributed to **exactly three eligible providers** according to persisted allocation rules.
Providers appear on a shared, real-time dashboard. A simulated payment gateway activates
subscriptions through signed, idempotent webhooks. A protected testing panel exercises every
requirement without Postman.

- **Live demo:** https://prowider-lead-system-five.vercel.app
- **Customer form:** https://prowider-lead-system-five.vercel.app/request-service
- **Provider dashboard:** https://prowider-lead-system-five.vercel.app/dashboard
- **Testing panel:** https://prowider-lead-system-five.vercel.app/test-tools
  (protected with `ADMIN_PASSWORD` — the admin password is shared with the evaluation team separately)

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend + Backend | Next.js 15 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS v4 |
| Database | PostgreSQL (Neon / Supabase / any Postgres) |
| ORM | Prisma 6 + `@prisma/adapter-neon` (Neon serverless driver over WebSocket/HTTPS) |
| Validation | Zod |
| Real-time | 2-second polling of `/api/dashboard/snapshot` (reliable on serverless/Vercel) |
| Payments | Simulated gateway: HMAC-SHA256 signatures with Node `crypto` |
| Email | Resend if `RESEND_API_KEY` is set, otherwise simulated delivery with real failure/retry handling |
| Hosting | Vercel + Neon Postgres |

No in-memory storage, JSON files or SQLite are used. Every piece of state lives in PostgreSQL.

---

## Local setup

Requirements: Node.js 22+ (the Neon driver adapter uses the built-in global `WebSocket`) and a
PostgreSQL database (e.g. free Neon project).

```bash
git clone https://github.com/rathish666/prowider-lead-system.git
cd prowider-lead-system
npm install
cp .env.example .env      # then fill in DATABASE_URL, WEBHOOK_SECRET, ADMIN_PASSWORD, ADMIN_SESSION_SECRET
npx prisma migrate deploy # creates all tables (uses TCP 5432)
npm run dev               # http://localhost:3000
```

If outbound port 5432 is blocked on your network (some ISPs/firewalls), use
`npm run db:migrate-neon` instead — it applies the same `prisma/migrations` SQL over Neon's
WebSocket driver (port 443) and records it in `_prisma_migrations`, so the two commands are
interchangeable. The app runtime always talks to Neon through the WebSocket adapter, so it works
even when 5432 is blocked.

The database is seeded automatically and idempotently on the first request (3 services, 8
providers, provider–service mappings, allocation rules, subscriptions). You can also run
`npm run db:seed` manually. Seeding never overwrites existing rows, so data survives restarts.
To clear test data and start from a clean seeded state: `npm run db:reset-data`.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string. For Neon use the **pooled** connection string (host contains `-pooler`), e.g. `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`. The `channel_binding` query parameter is optional and removed automatically by the app's migration/reset scripts. |
| `WEBHOOK_SECRET` | Yes | Shared secret for HMAC-SHA256 webhook signatures and admin session signing fallback. |
| `ADMIN_PASSWORD` | Yes | Password for `/test-tools`. |
| `ADMIN_SESSION_SECRET` | Recommended | Secret for signing the admin session cookie. |
| `RESEND_API_KEY` | No | If set, lead notification emails are really sent through Resend; otherwise simulated. |
| `EMAIL_FROM` | No | Sender address for Resend. |
| `FORCE_EMAIL_FAILURE` | No | `1` forces all email sends to fail (to demo the retry flow). |

---

## Deployment details (Vercel + Neon)

1. Create a Neon project → copy the **pooled** PostgreSQL connection string
   (e.g. `postgresql://...@ep-xxxx-pooler.<region>.aws.neon.tech/neondb?sslmode=require`).
2. Import `rathish666/prowider-lead-system` in Vercel (Framework preset: Next.js).
   Pick the region closest to your Neon region (e.g. `Singapore (sin1)` for
   `ap-southeast-1`) so each database round-trip is ~1–3 ms instead of ~50–200 ms.
3. Add the environment variables above (Production + Preview).
4. Deploy. The build command is `npm run build`, which runs:
   `prisma generate && prisma migrate deploy && next build`.
   Migrations are applied automatically on every deploy. Node.js 22+ is selected automatically
   via `"engines": { "node": ">=22" }`.
5. Open `/request-service` — the first request seeds the database.

> Note: `prisma migrate deploy` requires a reachable database at build time, so `DATABASE_URL`
> must be configured in Vercel before the first build.

### How the app talks to Neon

`src/lib/prisma.ts` uses Prisma's Neon driver adapter (`@prisma/adapter-neon` +
`@neondatabase/serverless`). Queries and interactive transactions travel over WebSocket
(port 443) instead of PostgreSQL's TCP port 5432, which is what makes local development work on
networks that block 5432 and matches Neon's serverless architecture. No code change is needed
for Vercel.

---

## Database design

```
Service (3)                  Provider (8)
  id, name, description        id, name, email, active, monthlyQuota (=10), quotaResetAt
        │                            │
        ├── AllocationRule ──────────┤ (rules are rows in DB, not code constants)
        │     serviceId, mandatoryProviderIds[], poolProviderIds[],
        │     slotsFromPool, cursor, description
        │
        ├── ProviderService (providerId, serviceId)   ← services offered by each provider
        │
        └── Enquiry
              id, customerName, mobile, city, description, serviceId,
              status (ASSIGNED | PENDING_ALLOCATION), pendingReason, createdAt
              UNIQUE (mobile, serviceId)                ← duplicate rule at DB level
                    │
                    └── LeadAssignment (1 lead → 3 providers)
                          id, enquiryId, providerId, assignedAt
                          UNIQUE (enquiryId, providerId)  ← provider never gets same lead twice
                                │
                                └── Notification (1 per assignment)
                                      status (PENDING | SENT | FAILED), attempts, lastError, sentAt
Provider ── Subscription (providerId unique, status INACTIVE | ACTIVE, activatedAt)
Provider ── Payment (eventId unique, amount, currency, status PENDING | SUCCESS | FAILED)
             │
             └── PaymentEvent (audit log of every webhook delivery)
                   eventId, processedKey (UNIQUE, nullable), signatureValid, processed, outcome,
                   payload (JSON), receivedAt
```

### Seeded data

- **Services:** Service 1, Service 2, Service 3.
- **Providers:**

| Provider | Services offered |
| --- | --- |
| Provider 1 | Service 1, Service 3 |
| Provider 2 | Service 1, Service 3 |
| Provider 3 | Service 1, Service 3 |
| Provider 4 | Service 1, Service 3 |
| Provider 5 | Service 2, Service 3 |
| Provider 6 | Service 2, Service 3 |
| Provider 7 | Service 2, Service 3 |
| Provider 8 | Service 2, Service 3 |

Each provider has a monthly quota of 10.

### Quota accounting

There is no mutable counter that can drift. **Used quota is computed** as the number of
`LeadAssignment` rows for a provider with `assignedAt >= GREATEST(quotaResetAt, start of current UTC month)`:

- the quota automatically rolls over at the start of each calendar month;
- a successful subscription payment sets `quotaResetAt = now()`, so usage since that instant is
  zero — i.e. **the quota is reset to 10**;
- remaining quota = `max(0, monthlyQuota - used)`.

---

## Lead distribution algorithm

Rules are stored in the `AllocationRule` table (seeded, persisted across restarts):

| Service | Mandatory providers (always receive the lead) | Rotation pool | Slots from pool |
| --- | --- | --- | --- |
| Service 1 | Provider 1 | Providers 2, 3, 4 | 2 |
| Service 2 | Provider 5 | Providers 6, 7, 8 | 2 |
| Service 3 | Providers 1, 4 | Providers 2, 3, 5, 6, 7, 8 | 1 |

For each enquiry, inside one transaction:

1. Every provider row is loaded with its current usage.
2. **Mandatory providers** are checked: each must be `active` and `used < monthlyQuota`.
3. **Pool providers** are selected by scanning the pool starting at the rule's persisted
   `cursor`, skipping inactive providers, providers at quota, and providers already selected.
   The cursor advances past the last picked provider and is saved in the database, giving a
   persistent, fair round-robin that survives restarts (e.g. Service 1 leads rotate
   `2,3 → 4,2 → 3,4`, so every pool provider receives 2 of every 3 leads).
4. If any mandatory provider is ineligible, or the pool cannot fill its slots, **no partial
   assignment is made**: the enquiry is stored with status `PENDING_ALLOCATION` and a
   human-readable `pendingReason` (e.g. `Provider 1 (mandatory) has exhausted monthly quota (10/10)`).
   The cursor is not moved.
5. Otherwise exactly three `LeadAssignment` rows and three `Notification` rows are created in
   the same transaction.

`POST /api/test-tools/retry` (`target: "allocations"`) re-runs distribution for pending
enquiries — e.g. after Provider 1 pays and their quota resets. Already assigned enquiries are
skipped and the unique `(enquiryId, providerId)` index prevents duplicates.

---

## Concurrency & reliability (Feature 6)

All of this happens inside a single PostgreSQL transaction per enquiry:

1. **Enquiry insert first** — `UNIQUE (mobile, serviceId)` is the final authority for the
   duplicate rule. If 20 identical requests arrive simultaneously, exactly one succeeds; the
   others get `409 DUPLICATE_ENQUIRY`. The same mobile with a *different* service is allowed.
2. **Row locks serialize allocation** — `SELECT id FROM "Provider" ORDER BY id FOR UPDATE`
   locks all provider rows in a fixed order (prevents deadlocks and serializes quota checks and
   pool rotation across all services). Lead usage is re-read **after** the lock is acquired, so
   two concurrent transactions can never both see "9 used" and both assign the 10th slot.
3. **Rotation cursor updates** happen under the same lock, so the round-robin stays fair under
   parallel load.
4. **All-or-nothing** — either 3 assignments + 3 notifications commit together, or the enquiry
   becomes `PENDING_ALLOCATION`. No partial allocations.
5. **Database-level invariants** back everything up even if application logic were wrong:
   - `UNIQUE (mobile, serviceId)` on `Enquiry`
   - `UNIQUE (enquiryId, providerId)` on `LeadAssignment`
   - `UNIQUE (eventId)` on `Payment`, `UNIQUE (processedKey)` on `PaymentEvent`
   - transaction timeout of 30s and interactive transactions in Prisma.

Parallel requests queue briefly on the provider-row lock; the 20-request test completes in a few
hundred milliseconds.

---

## Webhook security & duplicate event prevention (Feature 5)

Flow:

1. `POST /api/subscribe` with `{ "providerId": 1 }` creates a **PENDING** `Payment` with a unique
   `eventId` (`evt_<uuid>`). Nothing is activated here.
2. The gateway sends `POST /api/webhook/payment-success` with raw JSON body and header
   `x-webhook-signature: <hex HMAC-SHA256(rawBody, WEBHOOK_SECRET)>`.
   The signature is always a signature of the raw request body — chargebacks, amounts, status
   etc. cannot be tampered with.
3. **Signature verification:** HMAC-SHA256 is recomputed over the exact raw body and compared
   with `crypto.timingSafeEqual`. A missing/invalid signature is logged
   (`signatureValid = false`, outcome `invalid_signature`) and rejected with **401**.
4. **Audit log:** every delivery is inserted into `PaymentEvent` with its payload, signature
   validity, outcome and timestamp.
5. **Idempotency (duplicate prevention):** the first accepted delivery inserts the event row with
   `processedKey = eventId`. `processedKey` has a **UNIQUE** constraint. Any repeated or
   concurrent delivery with the same `eventId` hits `P2002`; the transaction rolls back, a
   `duplicate_event` row is logged without `processedKey`, and the response is
   `200 { duplicate: true, outcome: "duplicate_event" }` — **no side effects, no second quota reset**.
6. **Payment finality:** even with a *different* eventId, a payment that is no longer `PENDING`
   is never applied again (`ignored_payment_already_processed`), so one payment can reset quota
   at most once.
7. **Success:** in one transaction — payment → `SUCCESS`, subscription → `ACTIVE`,
   provider `quotaResetAt = now()` (quota effectively reset to 10), event → `processed`.
8. **Failure:** `status: "failed"` marks the payment `FAILED`; subscription stays inactive and
   the quota is untouched. A failed payment cannot later be activated by a "success" event for
   the same payment.

Example:

```bash
BODY='{"eventId":"evt_abc","providerId":1,"paymentId":1,"status":"success"}'
SIG=$(node -e "console.log(require('crypto').createHmac('sha256',process.env.WEBHOOK_SECRET).update(process.argv[1]).digest('hex'))" "$BODY")
curl -X POST http://localhost:3000/api/webhook/payment-success \
  -H "Content-Type: application/json" -H "x-webhook-signature: $SIG" -d "$BODY"
```

---

## Error handling & recovery (Feature 7)

- Notifications (emails) are sent **after** the lead + assignments transaction commits, so an
  email failure can never lose a lead or roll back an assignment.
- Each assignment has a `Notification` row. A failed send is stored as `status = FAILED` with
  `attempts` and `lastError`.
- `POST /api/test-tools/retry` with `{ "target": "notifications" | "allocations" | "all" }`
  (admin only) retries failed notifications. Retrying only updates the `Notification` row — the
  `LeadAssignment` is never re-created, so duplicates are impossible. Successful retries become
  `SENT` and are skipped by later retries.
- The testing panel can simulate an email failure when generating leads (checkbox
  "Simulate email failure") or via `FORCE_EMAIL_FAILURE=1`.

---

## Real-time dashboard (Feature 4)

`/dashboard` fetches `/api/dashboard/snapshot` and schedules the next poll 2 seconds after the
previous one finishes. Every provider card, lead list, total, used count and remaining quota is
re-rendered from the response, so submitting an enquiry in another tab updates the relevant
providers without refreshing. Polling was chosen over WebSockets because Vercel's serverless
functions do not support long-lived Socket.io connections; the brief explicitly allows polling.

The dashboard provides search (name, mobile, city, description, service), service filtering and
per-provider pagination (5 leads per page).

---

## API documentation

All admin endpoints require the session cookie issued by `POST /api/auth/login` (HttpOnly,
SameSite=Lax, signed with HMAC, 12h expiry). Unauthenticated requests receive `401`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/enquiries` | Public | Validate + save an enquiry and run distribution. Body: `{ customerName, mobile, city, serviceId, description }`. `201` with `status: "ASSIGNED"` and `assignedTo: [3 providers]`, or `status: "PENDING_ALLOCATION"` + `pendingReason`. `409` duplicate mobile+service, `400` validation. |
| `GET` | `/api/dashboard/snapshot` | Public | Full dashboard data: 8 providers with services, quotas (`used`, `remaining`), subscription status, all leads with notification status; pending allocation count and failed notification count. |
| `POST` | `/api/subscribe` | Public | Body `{ providerId }`. Creates a PENDING payment, returns `payment` incl. `eventId`. Never activates the subscription. |
| `POST` | `/api/webhook/payment-success` | Signature | Gateway callback. Headers: `x-webhook-signature`. Body: `{ eventId, providerId, status: "success" \| "failed", paymentId?, amount? }`. `401` invalid signature, `200` activated / failed / duplicate, `404` unknown event, `400` bad payload. |
| `POST` | `/api/auth/login` | Public | Body `{ password }` → sets admin cookie. `401` incorrect password. |
| `POST` | `/api/auth/logout` | Public | Clears admin cookie. |
| `GET` | `/api/auth/status` | Public | `{ authenticated: boolean }`. |
| `GET` | `/api/test-tools/state` | Admin | Quotas, pending allocations, failed notifications, recent payments and webhook events. |
| `POST` | `/api/test-tools/generate-leads` | Admin | Body `{ count, serviceId: 1\|2\|3\|"mixed", simulateNotificationFailure? }` — submits all in parallel and returns per-lead outcomes + timing. |
| `POST` | `/api/test-tools/simulate-payment` | Admin | Body `{ providerId, mode: "success" \| "failed" \| "duplicate" \| "invalid-signature" }` — creates a payment and runs the real webhook processor (duplicate mode calls it 3 times with the same event). |
| `POST` | `/api/test-tools/retry` | Admin | Body `{ target: "notifications" \| "allocations" \| "all" }` — retries failed notifications and/or pending allocations. |

Sample enquiry request:

```bash
curl -X POST http://localhost:3000/api/enquiries \
  -H "Content-Type: application/json" \
  -d '{"customerName":"Priya","mobile":"9999999999","city":"Chennai","serviceId":1,"description":"Need deep cleaning for 2BHK"}'
```

---

## Testing panel (`/test-tools`)

Password-protected with `ADMIN_PASSWORD` (all `/api/test-tools/*` routes independently verify
the session cookie — hiding the page is not the security boundary). Features:

- Generate 1 lead, 10 leads simultaneously, 20 leads simultaneously — service selectable (mixed
  cycles 1, 2, 3) and optional simulated email failure. Shows assigned providers, pending
  reasons, duplicates/errors, notification results and duration.
- Simulate successful payment, failed payment, duplicate webhook calls, invalid signature — each
  shows every webhook step with its HTTP status and message.
- Retry failed notifications, pending allocations, or both.
- Live tables: provider quotas & subscriptions, pending allocations with reasons, failed
  notifications with errors, payment records and webhook event history.

---

## Mapping to the evaluation checklist

| Requirement | Where |
| --- | --- |
| Customer form works, validates, saves and distributes | `/request-service`, `POST /api/enquiries` |
| Duplicate mobile+service blocked (race-safe) | `UNIQUE(mobile, serviceId)` on `Enquiry` |
| Same mobile, different service allowed | same unique key includes `serviceId` |
| Mandatory providers always receive correct leads | `AllocationRule.mandatoryProviderIds`, `planAllocation` |
| Fair rotation of remaining providers | persisted `AllocationRule.cursor` |
| Monthly quota respected & reset by subscription | computed usage + `quotaResetAt` |
| Simultaneous submissions safe | transactions + `SELECT … FOR UPDATE` + unique indexes |
| Dashboard updates without refresh | 2s polling in `/dashboard` |
| Duplicate/invalid webhooks rejected | HMAC verification, `UNIQUE(processedKey)`, payment finality |
| Data persists across restarts | PostgreSQL only, idempotent seed never overwrites |
| Failed notifications can be retried without duplicates | `Notification` table + `/api/test-tools/retry` |

---

## Project structure

```
scripts/
  migrate-neon.mjs               apply migrations over Neon WebSocket (port 443)
  reset-data.mjs                 clear test data / restore clean seeded state
prisma/
  schema.prisma                  database schema
  migrations/                    SQL migration applied via prisma migrate deploy
src/
  app/
    request-service/page.tsx     customer enquiry form
    dashboard/page.tsx           live provider dashboard
    test-tools/page.tsx          protected testing panel
    api/
      enquiries/route.ts         POST create enquiry + distribute
      dashboard/snapshot/route.ts
      subscribe/route.ts         POST create pending payment
      webhook/payment-success/route.ts
      auth/{login,logout,status}/route.ts
      test-tools/{state,generate-leads,simulate-payment,retry}/route.ts
  lib/
    prisma.ts                    Prisma client singleton
    seed.ts / seed-data.ts       idempotent seed and rule definitions
    allocation.ts                distribution planner + transactional submission/retry
    webhook.ts                   HMAC signing/verification + idempotent webhook processor
    notifications.ts             email delivery + retry
    quota.ts                     live quota computation
    auth.ts                      signed admin session
    validation.ts                Zod schemas
```
