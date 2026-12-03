# FairWork — Phase 3 Roadmap (Bidro Vertical Slices)

This roadmap breaks FairWork's Phase 3 marketplace build (cloning `joinbidro.com` against `PRODUCT.md`) into small, sequential-yet-parallelizable vertical slices tailored for the 4-agent Mac Mini swarm (`PM-y`, `SWE-y`, `Approver-y`, `Tester-y`).

## Slice Sizing & Concurrency Rules
- **Slice budget:** Every slice targets **`<= 4` files** and **`<= 250` LOC** (excluding lockfiles).
- **Concurrency:** Up to **`2` non-overlapping slices** may be in flight simultaneously (e.g., one backend slice + one disjoint frontend slice, or two disjoint domain modules).
- **Done criteria:** Hermetic tests pass (`cd backend && npm test` and/or `cd frontend && npm run typecheck && npm test && npm run build`), approved with `ready-to-merge`, and manually merged to `main`.

---

## Completed Foundations (Pre-Phase 3)
- [x] **PR #141 (`chore/backend-foundations`):** `DATABASE_URL` support, idempotent `db/init.js` + 7 launch services seed, profile route/JWT/fresh DB fix, `/api/jobs/category/:category` route fix, canonical `/api/*` mounts, hermetic Jest tests, Postgres `pg_isready` healthcheck.
- [x] **PR #142 (`chore/frontend-vite-typescript`):** Migrated `frontend/` from CRA to Vite 6 + React 18 + strict TypeScript + Vitest, aligned API client to `/api/*`, fixed service/job/register contract bugs.
- [x] **PR #144 (`chore/agent-ops-mac-mini`):** Version-controlled sanitized 4-agent swarm scripts, role prompts, and user-space tuned Ollama/swarm startup scripts under `ops/agents/`.
- [x] **PR 4 (`docs/phase3-launchpad`):** `CLAUDE.md`, `ROADMAP.md`, and updated `ARCHITECTURE.md`.

---

## M1 — Two-Sided Onboarding & Job Posting Flow

Goal: Homeowners can post jobs against the 7 launch services; Homeowners and Pros can manage their profiles.

| Slice | Title | Target Files (`<= 4`) | Max LOC | Depends On |
| --- | --- | --- | --- | --- |
| **M1.1** | Authenticated Job CRUD Backend (`POST /api/jobs` derives `homeowner_id` from JWT and persists `budget` + `location`; `PUT` & `DELETE /api/jobs/:id` require JWT and verify homeowner ownership) | `backend/routes/jobs.js`, `backend/controllers/jobController.js`, `backend/models/job.js`, `backend/tests/job-create.test.js` | `<= 220` | Foundations |
| **M1.2** | Frontend "Post a Job" Form (`/jobs/new` selecting from the 7 launch services, budget, Denton County ZIP/city, description) | `frontend/src/components/PostJobForm.tsx`, `frontend/src/services/api.ts`, `frontend/src/App.tsx`, `frontend/src/test/PostJobForm.test.tsx` | `<= 240` | M1.1 |
| **M1.3** | Pro Profile Backend (`GET /api/pros/me`, `PUT /api/pros/me` upsert for `business_name`, `license_number`, DFW service area) | `backend/models/Pro.js`, `backend/controllers/proController.js`, `backend/routes/pros.js`, `backend/tests/pro.test.js` *(mount in `server.js`)* | `<= 240` | Foundations *(parallelizable with M1.1)* |
| **M1.4** | Frontend Profile Edit UI (edit `name`/`email` via `PUT /api/auth/profile` + Pro business fields when `role === 'pro'`) | `frontend/src/components/Profile.tsx`, `frontend/src/services/api.ts`, `frontend/src/types/api.ts`, `frontend/src/test/Profile.test.tsx` | `<= 230` | M1.3 |
| **M1.5** | Job CRUD UI & Post-a-Job Navigation (add "Post a Job" link in `Navigation.tsx` & `JobsList.tsx`, plus Homeowner inline Edit & Cancel controls wired to `PUT`/`DELETE /api/jobs/:id`) | `frontend/src/components/Navigation.tsx`, `frontend/src/components/JobsList.tsx`, `frontend/src/services/api.ts`, `frontend/src/test/JobsCrud.test.tsx` | `<= 240` | M1.1, M1.2 |
| **M1.6** | Wire Pro Profile UI to `/api/pros/me` (load & save Pro `business_name` and `license_number` via `GET`/`PUT /api/pros/me` in `Profile.tsx` alongside `PUT /api/auth/profile`) | `frontend/src/components/Profile.tsx`, `frontend/src/services/api.ts`, `frontend/src/types/api.ts`, `frontend/src/test/Profile.test.tsx` | `<= 200` | M1.3, M1.4 |

---

## M2 — Pro Credential Verification (COI & Business Registration / Photo ID)

Goal: Pros upload required verification documents locally; Pros cannot submit quotes until verified.

| Slice | Title | Target Files (`<= 4`) | Max LOC | Depends On |
| --- | --- | --- | --- | --- |
| **M2.1** | Local File Storage Utility (validated local upload directory for PDF/PNG/JPG `<= 5 MB`, Docker volume mount in `docker-compose.yml`) | `backend/services/storage.js`, `backend/tests/storage.test.js`, `docker-compose.yml`, `.gitignore` | `<= 200` | Foundations |
| **M2.2** | Pro Credential Submission Endpoints (`POST /api/pros/credentials`, `GET /api/pros/me/verification` saving `certificate_of_insurance` and `business_registration`) | `backend/routes/pros.js`, `backend/controllers/proController.js`, `backend/models/Pro.js`, `backend/tests/pro-credentials.test.js` | `<= 240` | M1.3, M2.1 |
| **M2.3** | Admin Credential Verification Endpoint (`PATCH /api/pros/:userId/verify` gated by `requireAdmin`, updates `pros.verified`) | `backend/routes/pros.js`, `backend/controllers/proController.js`, `backend/models/Pro.js`, `backend/tests/pro-verify.test.js` | `<= 180` | M2.2 |
| **M2.4** | Frontend Pro Verification Status & Upload Panel (badge + COI / business registration upload form on Profile) | `frontend/src/components/ProVerification.tsx`, `frontend/src/services/api.ts`, `frontend/src/types/api.ts`, `frontend/src/test/ProVerification.test.tsx` | `<= 240` | M2.2 *(parallelizable with M2.3)* |

---

## M3 — Zero-Lead-Fee Quoting & Side-by-Side Quote Comparison

Goal: Core Bidro value loop—verified Pros bid free on open jobs; Homeowners compare quotes side-by-side and accept one.

| Slice | Title | Target Files (`<= 4`) | Max LOC | Depends On |
| --- | --- | --- | --- | --- |
| **M3.1** | Backend Quote Model & Submission (`POST /api/jobs/:jobId/quotes` enforcing verified Pro, open job, 1 active quote per pro/job, `quotes.status` column via idempotent `init.js`) | `backend/db/init.js`, `backend/models/Quote.js`, `backend/controllers/quoteController.js`, `backend/tests/quote-submit.test.js` | `<= 240` | M2.3 |
| **M3.2** | Backend Quote Listing & Acceptance (`GET /api/jobs/:jobId/quotes` with Pro rating/completed_jobs, `POST /api/quotes/:quoteId/accept` transitioning job `open -> in_progress` & declining other quotes) | `backend/routes/quotes.js`, `backend/controllers/quoteController.js`, `backend/server.js`, `backend/tests/quote-accept.test.js` | `<= 240` | M3.1 |
| **M3.3** | Frontend Job Detail & Pro Quote Form (`/jobs/:id` showing job scope + free quote submission form for verified Pros) | `frontend/src/components/JobDetail.tsx`, `frontend/src/services/api.ts`, `frontend/src/App.tsx`, `frontend/src/test/JobDetail.test.tsx` | `<= 240` | M3.2 |
| **M3.4** | Frontend Side-by-Side Quote Comparison Table (Homeowner view on `/jobs/:id` comparing price, timeline/note, Pro verified badge, rating, completed jobs, and "Accept Quote" action) | `frontend/src/components/QuoteComparison.tsx`, `frontend/src/components/JobDetail.tsx`, `frontend/src/types/api.ts`, `frontend/src/test/QuoteComparison.test.tsx` | `<= 240` | M3.3 |

---

## M4 — Job Completion, Platform Fee Settlement & Verified Reviews

Goal: Platform fee applies only on completed jobs; reviews are strictly gated to completed + paid jobs and update Pro merit metrics.

| Slice | Title | Target Files (`<= 4`) | Max LOC | Depends On |
| --- | --- | --- | --- | --- |
| **M4.1** | Backend Job Completion & Local Settlement (`POST /api/jobs/:id/complete` recording `paid_at` & `platform_fee_cents` via idempotent `init.js` columns, transitioning `in_progress -> completed`) | `backend/db/init.js`, `backend/models/job.js`, `backend/controllers/jobController.js`, `backend/tests/job-complete.test.js` | `<= 230` | M3.2 |
| **M4.2** | Backend Verified Reviews API (`POST /api/jobs/:jobId/reviews` gated to completed+paid job & homeowner, `GET /api/pros/:proId/reviews`, recalculating `pros.rating` and `pros.completed_jobs`) | `backend/models/Review.js`, `backend/controllers/reviewController.js`, `backend/routes/reviews.js`, `backend/tests/review.test.js` | `<= 250` | M4.1 |
| **M4.3** | Frontend Completion & Review Flow (Homeowner "Mark Complete & Pay" + 1–5 star verified review modal/form on `/jobs/:id`) | `frontend/src/components/ReviewForm.tsx`, `frontend/src/components/JobDetail.tsx`, `frontend/src/services/api.ts`, `frontend/src/test/ReviewForm.test.tsx` | `<= 230` | M4.2 |
| **M4.4** | Frontend Public Pro Profile & Verified Reviews (`/pros/:id` showing credentials badge, rating, completed count, and review history) | `frontend/src/components/ProProfile.tsx`, `frontend/src/App.tsx`, `frontend/src/services/api.ts`, `frontend/src/test/ProProfile.test.tsx` | `<= 220` | M4.2 *(parallelizable with M4.3)* |

---

## M5 — Merit-Based Pro Directory & Bidro Launch Polish

Goal: Transparent merit-ranked Pro discovery (zero paid placement), Bidro-style landing page for the 7 Denton County services, and end-to-end local verification.

| Slice | Title | Target Files (`<= 4`) | Max LOC | Depends On |
| --- | --- | --- | --- | --- |
| **M5.1** | Backend Merit-Based Pro Directory (`GET /api/pros` strictly ordered by `verified DESC, rating DESC, completed_jobs DESC` with optional category/service filter—zero paid boosts) | `backend/models/Pro.js`, `backend/controllers/proController.js`, `backend/routes/pros.js`, `backend/tests/pro-ranking.test.js` | `<= 210` | M4.2 |
| **M5.2** | Frontend Merit-Ranked Pro Directory (`/pros` displaying rank signals: Verified COI badge, rating, completed jobs, service category filter) | `frontend/src/components/ProsDirectory.tsx`, `frontend/src/components/Navigation.tsx`, `frontend/src/App.tsx`, `frontend/src/test/ProsDirectory.test.tsx` | `<= 240` | M5.1 |
| **M5.3** | Bidro-Style Home Landing Page (Denton County hero, 7 launch service quick-start cards linking to `/jobs/new`, zero-lead-fee & merit-ranking breakdown) | `frontend/src/components/Home.tsx`, `frontend/src/components/Home.css`, `frontend/src/test/Home.test.tsx` | `<= 230` | M1.2, M5.2 |
| **M5.4** | Local Docker Compose E2E Smoke Script (`ops/scripts/smoke-e2e.sh` running register -> post job -> verify pro -> quote -> accept -> complete -> review -> ranked directory against live Compose stack) | `ops/scripts/smoke-e2e.sh`, `README.md` | `<= 200` | M5.1 *(parallelizable with M5.3)* |

---

## Sprint 3 — Functional Completeness, Dev Test Accounts & Single-Page Admin Console

### M6 — Dev/Staging Test Accounts & Single-Page Admin Console

Goal: Instant local/staging testability across all 3 user roles (`admin/admin`, `homeowner1/homeowner1`, `pro1/pro1`, `pro2/pro2`) and a dedicated 1-page `/admin` console for platform KPIs, COI verification approvals, recent activity, service catalog CRUD, and job moderation.

| Slice | Title | Key Scope | Depends On |
| --- | --- | --- | --- |
| **M6.1** | Dev/Staging Test Accounts & Short Login Aliases | Idempotent non-prod seeder (`ENABLE_DEV_TEST_ACCOUNTS=true`, strictly off in production) for `admin/admin`, `homeowner1/homeowner1`, `pro1/pro1` (verified), `pro2/pro2` (pending COI) + sample Denton jobs; username/email login support in `authController` & `LoginForm` | M5 |
| **M6.2** | Admin Overview, Pro Queue, Job Moderation & Service CRUD Backend | `requireAdmin`-protected `GET /api/admin/overview` (KPIs + recent activity), `GET /api/admin/pros` (pending-first COI queue), `GET`/`DELETE /api/admin/jobs`, and `POST`/`PUT`/`DELETE /api/admin/services` | M6.1 |
| **M6.3** | Single-Page Admin Console (`/admin`) | Dedicated `/admin` dashboard (auto-routed for `role === 'admin'`), KPI cards, 1-click Pro COI Approve/Revoke queue, recent activity feed, service catalog CRUD, and job moderation | M6.2 |

### M7 — Complete Core CRUD for Pros & Homeowners

Goal: Close all remaining everyday CRUD gaps for Pros and Homeowners.

| Slice | Title | Key Scope | Depends On |
| --- | --- | --- | --- |
| **M7.1** | Missing Quote, Review, Profile & Pro Specialty CRUD Backend | `PUT`/`DELETE /api/quotes/:id` (Pro edit/withdraw active quote), `POST /api/quotes/:id/decline` (Homeowner decline quote), `GET /api/jobs/:jobId/review` (persist submitted review across reloads), `phone`/`address` profile fields + `PUT /api/auth/password`, and Pro `service_categories`/`bio`/`service_area` | M6.1 |
| **M7.2** | Missing Pro & Homeowner CRUD UI | Pro quote edit/withdraw, Pro Active Jobs & Payouts/Tips ledger, Pro specialties/bio editor, Homeowner Edit/Cancel directly on `/jobs/:id`, explicit Decline on `QuoteComparison`, persisted review display on reload, and `phone`/`address`/Change Password on `/profile` | M7.1 |

### M8 — Post-M7 Backlog
- **M8.1:** Job-scoped Q&A / Messaging thread between Homeowner and quoting/hired Pro on `/jobs/:id`.
- **M8.2:** Job photo attachments (1–3 photos via local `storage.js`).
- **M8.3:** Human-on-the-Loop Automation (`Merger-y` deterministic auto-merger with `needs-human-review` escalation + `Tester-y` Milestone Test-Ready Digest).
