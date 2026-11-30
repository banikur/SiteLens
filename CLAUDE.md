# SiteLens

Inspection-driven project control, WBS/S-Curve monitoring, RFI/Hold-Point Four-Eyes approval, and CAPA platform (Construction/EPC, MEP, IT/SPEKTEK procurement).

Official S-Curve physical progress is recognized only after independent Four-Eyes verification and closure of critical/high CAPA findings (open critical/high CAPA caps node progress at 99%).

## Commands

Use `npm` (matches CI in `.github/workflows/ci.yml` and `README.md`):

- `npm install --legacy-peer-deps` — install dependencies
- `npm run dev` — start Express + Vite dev server on `http://localhost:3000` (`tsx server.ts`)
- `npm run build` — production frontend bundle (`vite build` -> `dist/`)
- `npm run lint` — TypeScript check (`tsc --noEmit`)
- `npm test` — integration/unit tests (`tsx --test --test-concurrency=1 tests/*.test.ts`; requires PostgreSQL)
- `npm run db:generate` / `npm run db:push` / `npm run db:seed` / `npm run db:seed:demo`

## Stack

- **Frontend:** React 19, React Router 7, Tailwind CSS v4 (`@tailwindcss/vite`, `@theme` in `src/index.css`), Vite 8 + `vite-plugin-pwa`, IndexedDB (`idb`) offline sync, `lucide-react`, `motion`, `leaflet`, `jspdf`, `tesseract.js`, `@simplewebauthn/browser`.
- **Backend:** Express 4 (`server.ts`, `src/server/routes/`), PostgreSQL 16 + Drizzle ORM (`src/server/db/schema.ts`), WebAuthn (`@simplewebauthn/server`), `@google/genai`, `multer`, `nodemailer`.
- **Infra:** Docker (`Dockerfile`, `docker-compose.yml` with `postgres:16-alpine`, `app`, `caddy:2-alpine`), `Caddyfile`.

## Architecture & Boundaries

- **Single server:** `server.ts` mounts `/api/*` routers and serves Vite (dev) or `dist/` (prod).
- **Target backend layering:** `route (src/server/routes/) -> service (src/server/services/) -> db (src/server/db/)`. Keep pure calculation services free of `express` and `drizzle-orm` (reference: `src/server/services/scurveEngine.ts`). Existing route handlers that query `getDb()` directly are legacy — do not imitate them in new code.
- **SSOT & Security:** WBS rollups (`src/server/wbs.ts`) and S-Curve (`src/server/services/scurveEngine.ts`) are server-authoritative. Every API endpoint enforces `requireAuth`, project isolation (`requireProjectAccess` / `assertProjectAccess`), and `requirePermission`.
- **Shared pure utilities:** `src/utils/` is imported by both client and server and must stay browser-safe (no Node/Express/Drizzle imports).

## Documentation

- [README.md](./README.md) — product overview, roles, and local/Docker setup
- [GLOSSARY.md](./GLOSSARY.md) — domain terms (WBS, RFI, Hold Point, Four-Eyes, CAPA, VO, Provisional Work)
- [docs/PRD_PILOTING_v1.0.md](./docs/PRD_PILOTING_v1.0.md) — pilot product requirements
- [docs/adr/0001-non-blocking-variation-order-and-pragmatic-four-eyes.md](./docs/adr/0001-non-blocking-variation-order-and-pragmatic-four-eyes.md) — VO & Four-Eyes architecture decision
- [docs/QA_TEST_SCENARIOS_PER_ROLE.md](./docs/QA_TEST_SCENARIOS_PER_ROLE.md) — role-based QA scenarios
