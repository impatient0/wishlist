---
description: TypeScript on Node 24 with Fastify 5, better-sqlite3, raw SQL migrations, single-container Docker deployment, and modular routes -> service -> repository boundaries.
---

# ADR 0002: Stack, SQLite Storage, and Modular Monolith Architecture

## Status

Accepted.

## Context

This application is a single-owner personal wishlist with shareable friend views, anonymous gift reservations, multi-currency price filtering, and an MCP endpoint for personal AI assistants.
It deploys onto a modest Linux `x86_64` VPS (1 vCPU, 1.9 GiB RAM, no swap) alongside existing services fronted by a host-managed Caddy reverse proxy.
The architecture must stay light in memory (< 100 MiB RSS), avoid compiling heavy dependencies on the VPS, expose clean JSON and MCP interfaces before UI design begins, and support autonomous Gear 2 implementation slices with fast deterministic tests.

## Decision

### Runtime, HTTP Framework, and Storage

- **Backend runtime:**
  Node.js 24 (`"type": "module"`) with strict TypeScript compiled via `tsc`.
- **HTTP server:**
  Fastify 5 with `@fastify/cookie`, `@fastify/multipart`, `@fastify/rate-limit`, and `@fastify/static`.
- **Database:**
  SQLite via `better-sqlite3` running synchronously with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`.
- **Migrations:**
  Raw numbered SQL files under the migrations directory, applied in ascending filename order at startup and tracked in a `schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)` table inside a transaction per migration.
- **No ORM or codegen:**
  Repositories execute explicit parameterized SQL statements directly.

### Modular Monolith & Layering

The backend is organized as a modular monolith with strict one-way dependencies (`delivery adapter -> service -> repository`):

```text
src/
  index.ts                      # Process entrypoint, graceful shutdown, FX timer
  server.ts                     # Fastify factory (buildServer) wiring plugins, routes, MCP
  config.ts                     # Typed environment loader & production validation
  db/
    database.ts                 # SQLite connection setup & pragma initialization
    migrate.ts                  # Transactional SQL migration runner
    migrations/
      001_initial_schema.sql      # Core tables and constraints (ADRs 0003 & 0004)
      002_item_image_dimensions.sql # Uploaded image pixel dimensions (ADR 0003)
      003_item_image_analysis.sql # Uploaded image framing & background metadata (ADR 0003)
      004_item_groups.sql         # Mutually exclusive item_groups & items.group_id (ADR 0009)
  lib/
    clock.ts                    # Injectable Clock interface (() => Date)
    errors.ts                   # AppError hierarchy with machine-readable codes
    money.ts                    # ISO 4217 validation & x100 integer minor-unit helpers
    password.ts                 # crypto.scrypt password hashing & timing-safe verify
    tokens.ts                   # CSPRNG token generation, SHA-256 hashing, Crockford codes
  modules/
    auth/                       # Owner cookie sessions, Bearer verification, CSRF origin check
    fx/                         # Cached multi-currency FX rates & external provider adapters
    groups/                     # Mutually exclusive item groups CRUD & cover uploads (ADR 0009)
    items/                      # Items CRUD, tags, archive/restore, local image uploads
    views/                      # Saved views CRUD, dynamic/manual evaluation, public reads
    reservations/               # No-account visitor cookies, recovery codes, item reservations
    mcp/                        # In-process Streamable HTTP /mcp delivery adapter
scripts/
  hash-password.mjs             # CLI helper to generate OWNER_PASSWORD_HASH
  hash-token.mjs                # CLI helper to generate API_TOKEN_HASH
  seed-layout-demo.mjs          # Local demo dataset seeder for broadsheet layout checks
  wishlist-deploy.sh            # Forced-command VPS deploy, backup, and rollback script (ADR 0008)
frontend/                       # Vite + React + Tailwind SPA package (ADR 0007)
tests/                          # Deterministic integration & unit tests (node --test)
```

- Cross-module reads or checks must cross explicit service interfaces or synchronous predicates injected in server wiring (including single-transaction guards such as `isItemReserved` inside `BEGIN IMMEDIATE` per [ADR 0004](0004-auth-privacy-and-reservations.md)) rather than importing another module's repository or querying another module's tables directly.
- Shared JSON Schema definitions live inside each domain module (`schemas.ts`) and feed both Fastify route validation and MCP tool schemas ([ADR 0005](0005-mcp-in-process-adapter.md)).

### Uniform Error Contract

All HTTP error responses return JSON with a machine-readable `code` and human-readable `message`:

```json
{
  "error": {
    "code": "ITEM_RESERVED",
    "message": "Item is currently reserved and cannot be deleted without force confirmation."
  }
}
```

Canonical codes: `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `VALIDATION_ERROR`, `ITEM_RESERVED`, `GROUP_RESERVATION_CONFLICT`, `ALREADY_RESERVED`, `CONFLICT`, `RATE_LIMITED`, `FX_UNAVAILABLE`, `UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`.

### Environment Configuration

All runtime configuration is read in `config.ts` from environment variables:

- `NODE_ENV` (`development` | `production` | `test`, default `development`).
- `PORT` (default `3000`).
- `HOST` (default `0.0.0.0` in container, `127.0.0.1` in local dev).
- `DATA_DIR` (default `./data`; stores `wishlist.db` unless `DB_PATH` overrides it, plus `uploads/`).
- `DB_PATH` (default `<DATA_DIR>/wishlist.db`).
- `APP_ORIGIN` (required in production; derived from `https://${APP_DOMAIN}` in compose; default `http://localhost:3000` in dev/test).
- `OWNER_PASSWORD_HASH` (required in production; scrypt hash generated by `hash-password.mjs`).
- `API_TOKEN_HASH` (optional SHA-256 hex digest for Bearer auth on admin API and `/mcp`; fails closed when unset).
- `FX_REFRESH_INTERVAL_MS` (default `43200000`, i.e. 12 hours; `0` disables background timer in tests).
- `TRUST_PROXY` (boolean, default `true` in production behind host Caddy loopback proxy).

### Frontend & Deployment Boundary

- **Frontend:**
  Built as a separate client SPA in `frontend/` ([ADR 0007](0007-frontend-packaging.md)) and served as static files by Fastify in production;
  visual design and interactive flows are strictly human-gated per `.rig/rules/ui-change-gate.md`.
- **Containerization:**
  Multi-stage `node:24-bookworm-slim` Dockerfile running as fixed non-root UID/GID `10001` (`app:app`), exposing port `3000`, bound on the host to `127.0.0.1:3001:3000` with `./data:/app/data` and a `/health` healthcheck.
- **CI/CD:**
  GitHub Actions runs typecheck and tests, builds the `linux/amd64` Docker image, and pushes it to GitHub Container Registry (`ghcr.io`), keeping heavy builds off the 1-vCPU, 0-swap VPS.

### Testing & Determinism

- Automated tests run via Node's native test runner (`node --test`) against compiled TypeScript output (`tsc`).
- Tests run against real in-memory or temporary SQLite databases and Fastify's `app.inject()` with zero bound TCP ports.
- Wall-clock time (`Clock`) and external FX HTTP fetches are injected into `buildServer()` so `npm test` performs zero live network calls and never flakes on real time.

## Rejected Alternatives

- **Node 24 built-in `node:sqlite`:**
  Rejected because Node `v24.13` still emits `ExperimentalWarning: SQLite is an experimental feature`, whereas `better-sqlite3` v13 ships prebuilt `linux-x64` binaries and is proven on the target VPS.
- **Hono instead of Fastify 5:**
  Rejected because Fastify 5 gives native JSON Schema (AJV) validation that shares schemas directly with `@modelcontextprotocol/server`, built-in `app.inject()` testing, and operational parity with the sibling service on the same host.
- **PostgreSQL or separate DB container:**
  Rejected as unnecessary memory and operational overhead for a single-owner low-traffic app on a 1.9 GiB / 0-swap VPS.
- **Prisma / Drizzle ORM:**
  Rejected to avoid schema codegen drift and keep migrations and SQL transactions (`BEGIN IMMEDIATE`) transparent.
- **Go backend:**
  Viable for minimal RAM, but rejected in favor of a single TypeScript toolchain across backend, MCP SDK v2, and frontend.

## Consequences

- Every backend slice can be built, tested, and verified in Gear 2 before committing to frontend visual styling.
- Backing up the entire production application requires copying only `/opt/wishlist/data` (SQLite database + uploaded images).
- The frontend SPA ([ADR 0007](0007-frontend-packaging.md)) layers cleanly over the stable REST contract ([ADR 0006](0006-api-contract.md)).
