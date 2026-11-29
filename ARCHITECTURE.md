# FairWork Architecture

## Overview

FairWork is a local-first home-services marketplace for Denton County homeowners and Dallas-Fort Worth (DFW) Pros, designed to run entirely on a local Docker Compose stack.

```mermaid
flowchart LR
  Browser["Browser (http://localhost:3001)"] --> FE["Frontend: Vite 6 + React 18 + TS"]
  FE -->|"/api/* (Axios)"| BE["Backend: Express API (:3000)"]
  BE -->|"pg Pool (DATABASE_URL / DB_*)"| PG[("PostgreSQL 15 (:5432)")]
  BE -->|"Phase 3 M2"| Storage["Local Object Storage Volume"]
```

## Project Structure

```text
fairwork/
├── CLAUDE.md                 # Engineering invariants & verification gates for Claude Code agents
├── PRODUCT.md                # Product specification & 7 launch services
├── ROADMAP.md                # Phase 3 M1–M5 vertical slices (<= 4 files / <= 250 LOC)
├── ARCHITECTURE.md           # System architecture (this file)
├── docker-compose.yml        # Local PostgreSQL 15 (healthchecked), backend, frontend
├── backend/                  # Node.js + Express REST API
│   ├── server.js             # Express app, canonical /api/* mounts + legacy aliases
│   ├── config/database.js    # pg Pool (DATABASE_URL with DB_* fallback)
│   ├── db/
│   │   ├── init.js           # Idempotent schema creation + 7 launch services seed
│   │   └── schema.md         # Authoritative PostgreSQL table documentation
│   ├── controllers/          # Request validation & response formatting
│   ├── models/               # SQL data access (User, Service, Job, + Phase 3 models)
│   ├── routes/               # Express routers (auth, profile, services, jobs)
│   ├── middleware/           # JWT auth (authenticateToken, requireAdmin)
│   └── tests/                # Hermetic Jest + Supertest suites (no external Postgres)
├── frontend/                 # Vite 6 + React 18 + strict TypeScript SPA
│   ├── index.html            # Vite root entry loading /src/main.tsx
│   ├── vite.config.ts        # Vite + Vitest config with /api dev proxy to :3000
│   ├── tsconfig.json         # Strict TypeScript config
│   ├── Dockerfile            # Node 22 Alpine multi-stage build -> serve dist/ on :3001
│   └── src/
│       ├── main.tsx          # React 18 root
│       ├── App.tsx           # Client-side routes (React Router 6)
│       ├── types/api.ts      # Shared domain & API response types
│       ├── services/api.ts   # Typed Axios client targeting /api/*
│       ├── components/       # UI components (.tsx + .css)
│       └── test/             # Vitest + Testing Library suite (jsdom)
└── ops/agents/               # Sanitized Mac Mini 4-agent swarm ops (user-space only)
    ├── install.sh            # User-space config & state directory setup
    ├── env.example           # Sanitized swarm & M4 Pro Ollama tuning template
    ├── prompts/              # PM-y, SWE-y, Approver-y, Tester-y role prompts
    └── scripts/              # start-ollama, start-swarm, stop-swarm, run-agent, swarm-loop, healthcheck
```

## Technology Stack

### Frontend (`frontend/`)
- **Runtime / Build:** Vite 6, React 18, TypeScript 5 (`strict: true`)
- **Routing & HTTP:** `react-router-dom` v6, Axios (`VITE_API_BASE_URL`, defaults to `http://localhost:3000/api`)
- **Testing:** Vitest 3, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`
- **Container:** Multi-stage `node:22-alpine` build serving `dist/` on port `3001`

### Backend (`backend/`)
- **Runtime / Framework:** Node.js, Express 4, `pg`, `bcryptjs`, `jsonwebtoken`, `cors`
- **Database:** PostgreSQL 15 with idempotent startup initialization (`backend/db/init.js`) and 7 seeded launch services from `PRODUCT.md`
- **Testing:** Jest 29 + Supertest 6 (100% hermetic via mocked `../config/database`)

### Infrastructure (`docker-compose.yml`)
- `db`: `postgres:15` with `pg_isready -U fairwork_user -d fairwork` healthcheck and persistent `postgres_data` volume
- `backend`: waits on `db` with `condition: service_healthy`, connects via `DATABASE_URL`
- `frontend`: serves built SPA on port `3001`

## Canonical Backend API Surface

| Area | Canonical Endpoint | Legacy Alias | Notes |
| --- | --- | --- | --- |
| Health | `GET /`, `GET /health` | — | Service heartbeat |
| Auth | `POST /api/auth/register`, `/login`, `/logout` | `/auth/*` | JWT payload includes `{ id, name, email, role }` |
| Profile | `GET /api/auth/profile`, `PUT /api/auth/profile` | `/auth/profile` | Protected; `GET` fetches fresh DB row via `User.getUserById` |
| Services | `GET /api/services`, `GET /api/services/:id`, `POST /api/services` | `/services/*` | Backed by 7 idempotently seeded launch services |
| Jobs | `GET /api/jobs`, `GET /api/jobs/category/:category`, `GET /api/jobs/:id`, `POST/PUT/DELETE /api/jobs` | — | Static `/category/:category` precedes `/:id` |

## Local Development & Verification

### Full Stack via Docker Compose
```bash
docker compose up --build
# Frontend: http://localhost:3001
# Backend : http://localhost:3000
# Postgres: localhost:5432
```

### Fast Local Test & Build Loop (No Postgres Required)
```bash
# Backend unit & API tests (Jest)
cd backend && npm ci && npm test

# Frontend typecheck, component tests (Vitest), and Vite build
cd frontend && npm ci && npm run typecheck && npm test && npm run build
```

## Environment Variables

### Backend
- `DATABASE_URL` (preferred, e.g., `postgresql://fairwork_user:fairwork_password@db:5432/fairwork`)
- Fallback when `DATABASE_URL` is unset: `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT`
- `JWT_SECRET` (signing key for JWT tokens; defaults to dev fallback locally)
- `PORT` (defaults to `3000`)

### Frontend
- `VITE_API_BASE_URL` (defaults to `http://localhost:3000/api`)
- `VITE_API_PROXY_TARGET` (Vite dev server `/api` proxy target; defaults to `http://localhost:3000`)

## Autonomous Development Swarm (`ops/agents/`)

FairWork is developed by a 4-agent local swarm (`PM-y`, `SWE-y`, `Approver-y`, `Tester-y`) running **Claude Code + Ollama 0.40.16 (`qwen3-coder:30b`)** on an Apple M4 Pro Mac Mini (48 GB RAM), with manual PR merges overseen remotely from a MacBook Air:
- **User-space only:** Triggered via `./ops/agents/scripts/start-swarm.sh` (which starts tuned Ollama in user space + launches a `tmux` session) and stopped via `./ops/agents/scripts/stop-swarm.sh`.
- **Guardrails:** `MAX_IN_FLIGHT=2`, `<= 4` files / `<= 250` LOC per slice, deterministic shell gates before LLM calls, and zero automated PR merges.