# Prowider — Lead Generation & Automatic Distribution System

**Project documentation / submission report**

| Item | Value |
| --- | --- |
| Assignment | Full Stack Internship Evaluation — Practical Coding Assignment |
| Repository | https://github.com/rathish666/prowider-lead-system (public, `main`) |
| Live demo | https://prowider-lead-system-five.vercel.app |
| Customer form | https://prowider-lead-system-five.vercel.app/request-service |
| Provider dashboard | https://prowider-lead-system-five.vercel.app/dashboard |
| Testing panel | https://prowider-lead-system-five.vercel.app/test-tools (password protected) |
| Stack | Next.js 15 (App Router) · React 19 · TypeScript · PostgreSQL (Neon) · Prisma 6 with Neon driver adapter · Tailwind CSS 4 · Zod |
| Hosting | Vercel (region `sin1`, Node.js 22.x) + Neon Postgres (`ap-southeast-1`) |
| Local path | `C:\Users\rathish\prowider-lead-system` |

> The admin password for `/test-tools` is provided to the evaluation team separately
> (`ADMIN_PASSWORD` environment variable). It is intentionally not published in the repository.

---

## 1. What was built

A working mini-version of the Prowider platform:

1. A public customer enquiry page that validates and stores enquiries and immediately runs
   automated lead distribution.
2. A rule-driven distribution engine that gives every lead to **exactly three eligible
   providers** — mandatory providers always, remaining seats through a persistent fair
   rotation — while enforcing monthly quotas and recording pending allocations with reasons.
3. A shared provider dashboard showing all eight providers, quotas, leads, search, service
   filter and pagination, updating automatically without page refresh.
4. A simulated subscription + payment gateway callback (webhook) that activates the
   subscription and resets the provider's quota to 10, secured with HMAC signatures,
   replay/duplicate protection, failed-payment handling and a full event history.
5. A password-protected testing panel that exercises every scenario (parallel lead bursts,
   payment success/failure, duplicate and invalid webhooks, retries) with clear results.
6. Reliability features: database transactions, row-level locks and unique constraints for
   concurrent submissions; notification failure tracking and safe retries; persistent seed data.

All data lives in PostgreSQL. No in-memory storage, JSON files or SQLite are used.

---

## 2. Stack and dependencies

| Layer | Technology | Notes |
| --- | --- | --- |
| Framework | Next.js 15.5.31 (App Router) | UI pages and backend API route handlers in one app |
| UI | React 19, TypeScript 5.8, Tailwind CSS 4 | lightweight custom components, utility classes |
| Database | PostgreSQL 18.7 (Neon serverless) | pooled connection string |
| ORM | Prisma Client 6.19.3 + `@prisma/adapter-neon` 6.19.3 | schema, migrations, interactive transactions |
| DB driver | `@neondatabase/serverless` 1.2.2 | queries/transactions over WebSocket (port 443) |
| Validation | Zod 3.24 | server-side validation for every API input |
| Crypto | Node.js `crypto` | HMAC-SHA256 webhook signatures, session cookies, timing-safe compares |
| Email | Resend HTTP API if `RESEND_API_KEY` is set, else simulated | failure and retry pipeline works either way |
| Hosting | Vercel + Neon | live demo, auto-deploy from `main` |

---

## 3. Repository layout

```
prowider-lead-system/
├─ prisma/
│  ├─ schema.prisma                       database schema
│  ├─ migrations/
│  │  ├─ migration_lock.toml
│  │  └─ 20260301000000_init/migration.sql  full SQL schema migration (LF, checksummed)
│  └─ seed.ts (convenience runner) — real seed logic lives in src/lib/seed.ts
├─ scripts/
│  ├─ migrate-neon.mjs                    apply migrations over Neon WebSocket (port 443)
│  └─ reset-data.mjs                      clear test data / restore clean seeded state
├─ src/
│  ├─ app/
│  │  ├─ layout.tsx, globals.css, page.tsx (redirects to /request-service)
│  │  ├─ request-service/page.tsx         public enquiry form
│  │  ├─ dashboard/page.tsx               live provider dashboard (2s polling)
│  │  ├─ test-tools/page.tsx              protected testing panel
│  │  └─ api/
│  │     ├─ enquiries/route.ts            POST create enquiry + distribute
│  │     ├─ dashboard/snapshot/route.ts   GET dashboard data
│  │     ├─ subscribe/route.ts            POST create pending payment
│  │     ├─ webhook/payment-success/route.ts  POST payment gateway callback
│  │     ├─ auth/{login,logout,status}/route.ts
│  │     └─ test-tools/
│  │        ├─ state/route.ts             GET quotas, pending, failures, history
│  │        ├─ generate-leads/route.ts    POST parallel lead generator
│  │        ├─ simulate-payment/route.ts  POST webhook simulation modes
│  │        └─ retry/route.ts             POST retry notifications / allocations
│  └─ lib/
│     ├─ prisma.ts                        Prisma client with Neon serverless adapter
│     ├─ seed-data.ts                     services, providers, rules, quota helpers
│     ├─ seed.ts                          race-safe idempotent seeding
│     ├─ allocation.ts                    distribution planner, transactions, retries
│     ├─ webhook.ts                       HMAC sign/verify + idempotent webhook processor
│     ├─ notifications.ts                 notification delivery, failure recording, retry
│     ├─ quota.ts                         live quota calculation for test tools
│     ├─ auth.ts                          admin password check + signed session cookie
│     └─ validation.ts                    Zod enquiry schema
├─ .env.example                           documented environment variables
├─ .gitattributes                         LF normalisation for migration checksum stability
├─ README.md                              submission README (setup, API, design, deployment)
└─ DOCUMENTATION.md                       this report
```

---

## 4. Architecture

```
Browser tabs
 ├─ /request-service  ──POST /api/enquiries──┐
 ├─ /dashboard  ──poll GET /api/dashboard/snapshot (every 2s)
 └─ /test-tools  ──admin cookie──► /api/test-tools/*  ──► webhook processor / retry / generator
                                                              │
                                                              ▼
                                            Next.js Route Handlers (Node runtime)
                                                              │  Prisma + Neon driver adapter
                                                              ▼  (WebSocket / HTTPS)
                                            Neon PostgreSQL
                                              Services · Providers · ProviderService
                                              AllocationRule (rules + rotation cursor)
                                              Enquiry · LeadAssignment · Notification
                                              Subscription · Payment · PaymentEvent
```

- Every mutation runs in a PostgreSQL transaction through Prisma interactive transactions.
- Real-time dashboard updates use 2-second polling of a read-only snapshot endpoint. Polling is
  explicitly allowed by the brief and is the reliable option on Vercel serverless functions.

---

## 5. Database design

### 5.1 Tables

| Table | Key columns | Purpose / constraints |
| --- | --- | --- |
| `Service` | `id`, `name`, `description` | 3 seeded services |
| `Provider` | `id`, `name`, `email`, `active`, `monthlyQuota` (10), `quotaResetAt` | 8 seeded providers |
| `ProviderService` | `(providerId, serviceId)` PK | services offered by each provider |
| `AllocationRule` | `serviceId` UNIQUE, `mandatoryProviderIds[]`, `poolProviderIds[]`, `slotsFromPool`, `cursor`, `description` | persisted distribution rules + round-robin cursor |
| `Enquiry` | `id`, `customerName`, `mobile`, `city`, `description`, `serviceId`, `status`, `pendingReason`, `createdAt` | **UNIQUE `(mobile, serviceId)`** = duplicate rule at DB level; index on `status`, `createdAt` |
| `LeadAssignment` | `enquiryId`, `providerId`, `assignedAt` | **UNIQUE `(enquiryId, providerId)`** = no provider gets same lead twice; index `(providerId, assignedAt)` |
| `Notification` | `assignmentId` UNIQUE, `providerId`, `status` (`PENDING/SENT/FAILED`), `attempts`, `lastError`, `sentAt` | per-assignment email status for recovery |
| `Subscription` | `providerId` UNIQUE, `status` (`INACTIVE/ACTIVE`), `plan`, `activatedAt` | provider subscription state |
| `Payment` | `eventId` UNIQUE, `providerId`, `amount`, `currency`, `status` (`PENDING/SUCCESS/FAILED`) | gateway payment record |
| `PaymentEvent` | `eventId`, `processedKey` UNIQUE nullable, `paymentId`, `providerId`, `payload` JSONB, `signatureValid`, `processed`, `outcome`, `receivedAt` | audit log of every webhook delivery; `processedKey` gives idempotency |

### 5.2 Enumerations

`EnquiryStatus` = `ASSIGNED | PENDING_ALLOCATION`; `NotificationStatus` = `PENDING | SENT | FAILED`;
`PaymentStatus` = `PENDING | SUCCESS | FAILED`; `SubscriptionStatus` = `INACTIVE | ACTIVE`.

### 5.3 Seeded data

Services: Service 1 (Home deep cleaning), Service 2 (AC repair & servicing), Service 3 (Plumbing &
electrical works).

| Provider | Services offered |
| --- | --- |
| Provider 1, 2, 3, 4 | Service 1, Service 3 |
| Provider 5, 6, 7, 8 | Service 2, Service 3 |

All providers start active with a monthly quota of 10.

### 5.4 Quota accounting

There is no mutable counter that can drift. Usage is **computed**:

```
used(provider) = count(LeadAssignment)
                 where assignedAt >= GREATEST(provider.quotaResetAt, start_of_current_UTC_month)
remaining       = max(0, monthlyQuota - used)
```

- Quota automatically rolls over at the start of each UTC calendar month.
- A successful payment sets `quotaResetAt = now()`, so usage since that instant is 0 → quota is
  effectively reset to 10.
- Because usage is derived from rows, resetting quota can never double-count or lose data.

### 5.5 Seeding & persistence

`ensureSeeded()` runs on first use and uses `createMany({ skipDuplicates: true })` (PostgreSQL
`ON CONFLICT DO NOTHING`), so it is race-safe and **never overwrites existing rows**. Rules,
rotation cursors, quota reset timestamps, leads and payments therefore survive restarts and
redeployments. `npm run db:reset-data` clears transactional data and restores the clean state.

---

## 6. Lead distribution

Rules in `AllocationRule`:

| Service | Mandatory providers | Rotation pool | Slots from pool |
| --- | --- | --- | --- |
| Service 1 | Provider 1 | Providers 2, 3, 4 | 2 |
| Service 2 | Provider 5 | Providers 6, 7, 8 | 2 |
| Service 3 | Providers 1, 4 | Providers 2, 3, 5, 6, 7, 8 | 1 |

### 6.1 Algorithm (`planAllocation` in `src/lib/allocation.ts`)

1. Load all providers with current usage.
2. Mandatory providers: each must exist, be `active`, and have `used < monthlyQuota`. Otherwise a
   reason is recorded (e.g. `Provider 1 (mandatory) has exhausted monthly quota (10/10)`).
3. Pool slots: scan the pool starting at the persisted `cursor` (mod pool length), wrapping
   around. Skip inactive providers, providers at quota, mandatory providers and already-picked
   providers. Pick until `slotsFromPool` is filled.
4. Cursor advances to the position after the last picked pool member and is saved **only when the
   allocation succeeds**.
5. If there are any reasons (mandatory ineligible, or pool cannot fill its slots), the enquiry is
   saved as `PENDING_ALLOCATION` with `pendingReason` and **zero** assignments are created (no
   partial allocation).
6. Otherwise exactly 3 `LeadAssignment` rows and 3 `Notification` rows are created in the same
   transaction, and the enquiry becomes `ASSIGNED`.

Example Service 1 rotation (pool 2,3,4; cursor starts 0):
lead 1 → 2+3 (cursor 2), lead 2 → 4+2 (cursor 1), lead 3 → 3+4 (cursor 0). Each provider receives
2 of every 3 leads. Service 3 pool of 6 rotates one provider per lead.

### 6.2 Retry of pending allocations

`POST /api/test-tools/retry` with `target: "allocations"` re-runs allocation for all
`PENDING_ALLOCATION` enquiries (for example after Provider 1 pays and their quota resets).
Already-assigned enquiries are skipped inside the transaction, and the unique
`(enquiryId, providerId)` index prevents duplicate assignments.

---

## 7. Concurrency and reliability

Each enquiry submission is one Prisma interactive transaction:

1. **Insert enquiry first.** `UNIQUE (mobile, serviceId)` is the final authority for duplicates:
   under 20 simultaneous identical requests, exactly one inserts, the rest fail with `P2002` and
   are returned as `409 DUPLICATE_ENQUIRY`. The same mobile with another service is allowed.
2. **Lock providers** (statement 1):
   `SELECT id FROM "Provider" ORDER BY id FOR UPDATE`.
   Fixed lock order ⇒ no deadlocks. All services and the payment webhook use the same
   provider-row locks, so quota checks, rotation cursor updates and quota resets are fully
   serialized.
3. **Read fresh state after the lock** (statement 2): providers with computed usage and the
   allocation rule with its current cursor. This deliberately is a separate statement: the lock
   statement may have waited for other transactions to commit, and a new statement takes a new
   READ COMMITTED snapshot that sees those committed assignments/quota resets. (Combining the
   lock and the usage `COUNT` subquery in one statement was tested and **caused quota overruns**
   because the subquery used the pre-lock snapshot — it was reverted.)
4. Evaluate rules and either create 3 assignments + 3 notifications + update cursor (all-or-nothing)
   or mark the enquiry `PENDING_ALLOCATION` with a reason.
5. Commit. Notifications are sent after commit, outside the transaction.

Database-level invariants back up the application logic even under bugs:

- `Enquiry(mobile, serviceId)` unique
- `LeadAssignment(enquiryId, providerId)` unique
- `Payment(eventId)` unique, `PaymentEvent(processedKey)` unique
- Foreign keys with cascade/restrict where appropriate

Transaction options: `maxWait 50s`, `timeout 50s`; test-tools routes export `maxDuration = 60`.

### Verification

- Local + production E2E: **20 parallel mixed leads** → 0 errors, 12 assigned (36 assignments),
  8 pending with reasons, no provider over 10; 10 identical parallel enquiries → 1 created, 9
  rejected; same mobile across 3 services in parallel → all accepted.
- Production timing (Vercel `sin1` → Neon `ap-southeast-1`): **20 parallel leads processed in 677 ms**.

---

## 8. Subscription and payment webhook

### 8.1 Flow

1. `POST /api/subscribe { providerId }` → creates a `PENDING` Payment with unique
   `eventId = evt_<uuid>` (and an inactive Subscription if absent). Nothing is activated here.
2. Gateway calls `POST /api/webhook/payment-success` with the raw JSON body and header
   `x-webhook-signature: hex(HMAC_SHA256(rawBody, WEBHOOK_SECRET))`.
3. Signature is recomputed over the exact raw body and compared using `crypto.timingSafeEqual`.
   Missing/invalid signature → logged (`signatureValid=false`, outcome `invalid_signature`) and
   **401**.
4. Valid payload is validated (Zod); payment must exist for `eventId` and match `providerId` /
   `paymentId`.
5. Inside one transaction: lock provider row then payment row; insert `PaymentEvent` with
   `processedKey = eventId` (UNIQUE); apply state change; mark event processed.
6. Outcomes:

| Situation | Payment | Subscription | Quota impact | Response |
| --- | --- | --- | --- | --- |
| `status: "success"`, payment `PENDING` | `SUCCESS` | `ACTIVE`, `activatedAt=now` | `quotaResetAt = now` → usage 0, quota 10 | 200 `subscription_activated` |
| `status: "failed"` | `FAILED` | unchanged (inactive) | none | 200 `payment_failed` |
| Same `eventId` delivered again (or concurrently) | unchanged | unchanged | **none** | 200 `{duplicate:true, outcome:"duplicate_event"}` |
| Payment no longer `PENDING` (different eventId) | unchanged | unchanged | **none** | 200 `ignored_payment_already_processed` |
| Invalid signature | unchanged (stays PENDING) | unchanged | none | 401 `invalid_signature` |
| Unknown `eventId` | — | — | — | 404 `unknown_payment` |

### 8.2 Duplicate / replay prevention

- `PaymentEvent.processedKey` is UNIQUE. The first accepted delivery inserts it; any repeated or
  concurrent delivery hits unique violation `P2002`, the transaction rolls back, a
  `duplicate_event` audit row is logged without `processedKey`, and no side effects occur.
- **Payment finality** ensures even a different event id for an already-final payment cannot reset
  quota again — one payment can reset quota at most once.
- Every delivery (valid, invalid, duplicate, unknown, mismatch) is recorded in `PaymentEvent` and
  shown in the testing panel.

### 8.3 Test panel payment actions (`/api/test-tools/simulate-payment`)

Creates a pending payment and calls the real webhook processor with a properly signed (or
deliberately mis-signed) payload:

- **Simulate successful payment** → 200 `subscription_activated`
- **Simulate failed payment** → 200 `payment_failed`
- **Trigger duplicate webhook calls** → activation followed by two `duplicate_event` responses
- **Test invalid webhook signature** → 401 `invalid_signature`, payment stays `PENDING`

Tested both via the panel API and with raw `fetch` calls to the public webhook endpoint
(signed request + replay) — all passed.

---

## 9. Notification failure and recovery

- After a lead transaction commits, each assignment's `Notification` is attempted.
- Provider: Resend API when `RESEND_API_KEY` is present; otherwise simulated success. Failures can
  be forced with the test-tools checkbox **"Simulate email failure"** (passed as
  `simulateNotificationFailure`) or `FORCE_EMAIL_FAILURE=1`.
- A failed send sets `status=FAILED`, increments `attempts`, stores `lastError`. The lead,
  assignments and dashboard are unaffected — the lead is never lost.
- `POST /api/test-tools/retry` (`target: "notifications"`) retries FAILED notifications. It only
  updates `Notification` rows; assignments are never recreated, so duplicates are impossible.
- Verified: 3 forced failures → lead recorded & assigned → retry sent 3, failed 0 → total lead
  count unchanged → failure list empty.

---

## 10. Pages and user experience

### `/request-service` (public)

Fields: Customer Name, Mobile Number, City, Service Type (Service 1/2/3, pre-selected to
Service 1 so the form can be submitted without touching it), Description. Client hints plus
Zod validation on the server (name 2–80, Indian 10-digit mobile `[6-9]\d{9}`, city 2–60,
description 5–2000). Success banner lists the 3 providers or the pending-allocation reason;
duplicates show a clear error.

### `/dashboard`

Polls `/api/dashboard/snapshot` every 2 seconds (next poll scheduled after the previous finishes).
Header stats: providers count, pending allocations, failed notifications. Global search (customer
name, mobile, city, description, service), service filter, per-provider pagination (5 leads per
page). Each provider card shows name, active badge, subscription badge, services offered, monthly
quota, total leads received, used this period, remaining quota, progress bar, and leads with
customer name, mobile, city, service, description, received time and email status.

### `/test-tools` (admin)

- Login form → `POST /api/auth/login` → HttpOnly SameSite=Lax signed cookie (HMAC, 12h).
- **Generate leads:** 1, 10 simultaneously, 20 simultaneously; service `mixed` (cycles 1,2,3) or
  specific; optional simulated email failure. Parallel requests via `Promise.allSettled`.
  Results: summary + per-lead outcome (assigned providers, pending reason, duplicates, errors) and
  duration.
- **Payment simulation:** provider selector 1–8 with the four webhook modes above; each step is
  shown with HTTP status and message.
- **Recovery:** retry failed notifications / pending allocations / all.
- **Live tables:** provider quotas & subscriptions, pending allocations with reasons, failed
  notifications with errors, payment records, webhook event history.

All `/api/test-tools/*` routes independently verify the admin cookie (the UI gate is not the
security boundary).

---

## 11. API reference

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/enquiries` | Public | Validate, save, distribute. 201 ASSIGNED (with `assignedTo`) or PENDING_ALLOCATION (`pendingReason`); 409 duplicate; 400 validation |
| GET | `/api/dashboard/snapshot` | Public | All providers with services, quotas, subscription, leads; pending/failed counts |
| POST | `/api/subscribe` | Public | `{ providerId }` → 201 pending payment with `eventId` |
| POST | `/api/webhook/payment-success` | HMAC header | `x-webhook-signature` + raw body; 401/400/404/200 outcomes above |
| POST | `/api/auth/login` | Public | `{ password }` → sets admin cookie; 401 wrong |
| POST | `/api/auth/logout` | Public | Clears cookie |
| GET | `/api/auth/status` | Public | `{ authenticated }` |
| GET | `/api/test-tools/state` | Admin | Quotas, pending allocations, failed notifications, payments, recent webhook events |
| POST | `/api/test-tools/generate-leads` | Admin | `{ count, serviceId, simulateNotificationFailure? }` |
| POST | `/api/test-tools/simulate-payment` | Admin | `{ providerId, mode }` where mode ∈ success/failed/duplicate/invalid-signature |
| POST | `/api/test-tools/retry` | Admin | `{ target: "notifications"\|"allocations"\|"all" }` |

Example signed webhook:

```bash
BODY='{"eventId":"evt_abc","providerId":1,"paymentId":1,"status":"success"}'
SIG=$(node -e "console.log(require('crypto').createHmac('sha256',process.env.WEBHOOK_SECRET).update(process.argv[1]).digest('hex'))" "$BODY")
curl -X POST http://localhost:3000/api/webhook/payment-success \
  -H "Content-Type: application/json" -H "x-webhook-signature: $SIG" -d "$BODY"
```

---

## 12. Deployment details

| Setting | Value |
| --- | --- |
| Vercel project | `prowider-lead-system` (`prj_wSBLJN6w8UQ0eTkscHJAv4eDnhE5`), team `team_OsAHivSWp2zcIrnydmCFTpN3` |
| Git link | `rathish666/prowider-lead-system`, production branch `main`, auto-deploy enabled |
| Framework | Next.js |
| Node.js | 22.x |
| Function region | `sin1` (Singapore) — same region as Neon |
| Production URL | `https://prowider-lead-system-five.vercel.app` |
| Database | Neon Postgres 18, `ap-southeast-1`, pooled connection string, schema `public` |

Environment variables (production + preview + development):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon pooled connection string (`...-pooler...neondb?sslmode=require`) |
| `WEBHOOK_SECRET` | HMAC-SHA256 shared secret for webhook signatures |
| `ADMIN_PASSWORD` | Password for `/test-tools` |
| `ADMIN_SESSION_SECRET` | HMAC secret for signing admin session cookies |
| `RESEND_API_KEY` (optional) | Real email delivery through Resend |
| `EMAIL_FROM` (optional) | Sender for Resend |
| `FORCE_EMAIL_FAILURE` (optional) | `1` forces all email sends to fail |

Build command: `npm run build` = `prisma generate && prisma migrate deploy && next build`
(`postinstall` also runs `prisma generate`). Migrations are already recorded in
`_prisma_migrations`, so deploys are no-ops for the schema.

### 12.1 Notable deployment adaptations

- **Neon serverless driver adapter.** Local network blocked outbound TCP 5432, so Prisma was
  switched to `@prisma/adapter-neon` + `@neondatabase/serverless`, which talk to Neon over
  WebSocket/HTTPS (443). Works identically on Vercel and locally. Requires Node 22+ (global
  `WebSocket`), enforced by `"engines": { "node": ">=22" }` and Vercel project setting 22.x.
- **Migration over WebSocket (`scripts/migrate-neon.mjs`).** Used locally to apply the SQL
  migration and record it in `_prisma_migrations` with Prisma's format. The migration file has LF
  line endings (enforced by `.gitattributes`) and the stored SHA-256 checksum matches the LF file,
  so `prisma migrate deploy` on Vercel sees the migration as already applied.
- **Migration cleanup.** The first generated `migration.sql` accidentally included Prisma's
  update-notice banner (stderr mixed into stdout); it was regenerated cleanly and checked.
- **Database state** was reset at the end of testing via `npm run db:reset-data`:
  0 enquiries/assignments/notifications/payments/events, 8 providers, 3 services, 3 rules,
  16 provider-service mappings, all quotas 10/10, subscriptions inactive, rotation cursors 0.

---

## 13. Verification performed

A Node.js E2E script ran the same suite against the local dev server and the live Vercel
deployment. Every check passed. Covered scenarios:

1. Seeded snapshot: 8 providers, all quotas 0/10.
2. Service 1 lead assigned with Provider 1 + 2 pool providers; 3 consecutive leads give all three
   pool pairs (fair rotation).
3. Duplicate mobile+service → 409; same mobile different services → allowed; Service 2 includes
   Provider 5; Service 3 includes Providers 1 & 4; invalid input → 400.
4. `/test-tools` state → 401 without admin; wrong admin password → 401; correct login sets cookie.
5. 20 parallel mixed leads → 0 errors, all accounted for, 12 assigned / 8 pending with reasons
   (quota exhaustion), every assigned enquiry has exactly 3 distinct valid providers, no provider
   exceeds quota; production duration **677 ms**.
6. 10 simultaneous identical enquiries → exactly 1 × 201 and 9 × 409.
7. Same mobile across 3 different services in parallel → 3 × 201.
8. Payment success → subscription ACTIVE, quota reset to 10; pending allocations retried → 6
   assigned, 5 still pending; still no rule/quota violations.
9. Duplicate webhook test → `subscription_activated`, `duplicate_event`, `duplicate_event`; quota
   remains reset once.
10. Failed payment → `FAILED`, subscription not activated, quota unchanged.
11. Invalid signature → 401, payment stays `PENDING`, no activation.
12. Raw `/api/subscribe` creates only `PENDING` payment; raw signed webhook activates; replaying
    the same raw webhook returns `duplicate: true`.
13. Lead with forced email failure → saved & assigned, 3 failures recorded; retry → 3 sent,
    0 failed, lead count unchanged; failure list empty.
14. Webhook history contains `invalid_signature`, `duplicate_event`, `subscription_activated`.
15. Live pages `/request-service`, `/dashboard`, `/test-tools` return HTTP 200; production
    snapshot confirmed clean after database reset.
16. `npx tsc --noEmit` passes; `npx next build` completes successfully (exit 0).

---

## 14. Commit history

| Commit | Summary |
| --- | --- |
| `9349fdb` | Initial complete system: Next.js + Prisma + PostgreSQL, all pages, APIs, README |
| `f22a0bb` | Neon serverless driver adapter, hardened concurrent allocation, corrected migration checksum/LF, deploy scripts |
| `c59da0c` | Add live demo URL and testing panel info to README |
| `e829e35` | Keep test panel admin password out of public README |

---

## 15. Known notes / interpretations

- **Real-time** is implemented as polling every 2 seconds (allowed by the brief; WebSockets are
  not supported on Vercel serverless functions).
- **Email** is simulated when `RESEND_API_KEY` is not configured. The failure/retry behaviour is
  real (database state, retries, idempotency).
- **Inactive providers**: the allocation engine skips inactive pool providers and marks a lead
  pending if a mandatory provider is inactive. There is no UI button to toggle `active`; it is
  changed via the database.
- **Service Type** in the enquiry form is pre-selected to Service 1 so a visitor can submit
  without selecting a service, while still being able to choose 1, 2 or 3.
- **Dashboard search/filter/pagination** operate client-side over the live snapshot returned from
  the database (the dataset is small by design).
- **Secrets**: `.env` is gitignored; production secrets are stored as encrypted Vercel env vars.
  The Vercel API token shared during setup should be revoked by the account owner.
