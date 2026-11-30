# CLAUDE.md — FairWork Engineering & Swarm Guide

FairWork (`sweetestsj/fairwork`) is a local-first home-services marketplace (cloning `joinbidro.com`) for **Denton County homeowners** and **DFW Pros**. Ranking is earned strictly through completed jobs and verified reviews—zero ad spend and zero lead fees.

Read `PRODUCT.md`, `ROADMAP.md`, and `ARCHITECTURE.md` before planning or implementing any work.

## Repository Layout

```text
backend/      Node.js + Express + PostgreSQL API (Jest + Supertest)
frontend/     Vite 6 + React 18 + strict TypeScript SPA (Vitest + Testing Library)
ops/agents/   Sanitized Mac Mini 4-agent swarm scripts & prompts (user-space only)
docker-compose.yml  Local stack (postgres:15 with pg_isready healthcheck, backend:3000, frontend:3001)
```

## Canonical API & Database Contracts

- **Canonical API mounts (`backend/server.js`):**
  - `/api/auth` (`POST /register`, `POST /login`, `POST /logout`)
  - `/api/auth/profile` (`GET /`, `PUT /`, protected by `authenticateToken`; `getProfile` loads fresh user via `User.getUserById(req.user.id)`)
  - `/api/services` (`GET /`, `GET /:id`, `POST /`)
  - `/api/jobs` (`GET /`, `GET /category/:category`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`)
  - Legacy `/services`, `/auth`, and `/auth/profile` aliases remain mounted—do not break them.
- **Route ordering rule:** Always mount static/prefixed routes (e.g., `/category/:category`, `/me`) **before** parameterized `/:id` routes.
- **Database config (`backend/config/database.js`):** Prefers `DATABASE_URL`; falls back to `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT`.
- **Database init (`backend/db/init.js`):**
  - **NEVER add `DROP TABLE` statements.**
  - Every schema addition MUST be idempotent (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `ON CONFLICT (...) DO NOTHING`).
  - Keep `backend/db/schema.md` updated whenever schema changes.
  - The 7 launch services from `PRODUCT.md` are seeded idempotently via `LAUNCH_SERVICES`.
- **Frontend (`frontend/`):**
  - Strict TypeScript (`strict: true`, `noUnusedLocals`, `noUnusedParameters`).
  - Define shared API contracts in `frontend/src/types/api.ts` and HTTP helpers in `frontend/src/services/api.ts` (base URL `import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api'`).

## Mandatory Verification Gates

Run the relevant commands before committing, opening, or approving any PR:

```bash
# Backend (100% hermetic — must pass with NO external Postgres running)
cd backend && npm test

# Frontend (strict typecheck + Vitest + production Vite build)
cd frontend && npm run typecheck && npm test && npm run build
```

- All backend tests MUST mock `../config/database` (or injected `db`) so tests run hermetically.
- All frontend tests MUST run cleanly in Vitest (`jsdom`) with zero console warnings or TypeScript errors.

## Swarm & Git Workflow Invariants

1. **Manual PR merges only:** Agents NEVER push to `main` and NEVER run `gh pr merge`. `Approver-y` applies `ready-to-merge` for human merge from MacBook Air.
2. **WIP cap (`<= 2`):** At most 2 non-overlapping issues/PRs in flight simultaneously. Never start a second slice that touches files modified by an open PR.
3. **Small vertical slices:** Target `<= 4` files and `<= 250` LOC per PR (follow `ROADMAP.md` slices `M1.1`–`M5.4`).
4. **GitHub labels:** `status:ready`, `in-progress`, `ready-to-merge`, `changes-requested`, `blocked`, `feature`, `bug`.
5. **Hygiene & security:** Never commit secrets, `.env`, tokens, `node_modules/`, `dist/`, or hardcoded local user paths.
