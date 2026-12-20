# Backlog

<!-- last-doc-audit: YYYY-MM-DD commit=0000000 -->
<!-- last-code-audit: YYYY-MM-DD commit=0000000 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Slice 1 (Wave 1, Gear 2): Project scaffold, config, SQLite migration runner, and Fastify server shell**
  - **Core files:**
    [`AGENTS.md`](../AGENTS.md), [ADR 0002](adr/0002-stack-and-module-architecture.md), [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md), [ADR 0004](adr/0004-auth-privacy-and-reservations.md), [ADR 0006](adr/0006-api-contract.md).
  - **Governed contracts authorized:**
    Create `package.json` (`type: "module"`, Fastify 5 + `@fastify/cookie` + `@fastify/multipart` + `@fastify/rate-limit` + `@fastify/static` + `better-sqlite3` + `@modelcontextprotocol/server` + `@modelcontextprotocol/node` + TypeScript), `tsconfig.json`, `.env.example`, full initial SQLite migration (`001_initial_schema.sql` matching the exact DDL in [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md) and [ADR 0004](adr/0004-auth-privacy-and-reservations.md)), and `GET /health` ([ADR 0006](adr/0006-api-contract.md)).
  - **Scope & acceptance criteria:**
    - Initialize the Node 24 TypeScript project layout specified in [ADR 0002](adr/0002-stack-and-module-architecture.md) with `npm run build`, `npm run typecheck`, `npm run dev`, `npm start`, `npm test`, `npm run hash-password`, and `npm run hash-token`.
    - Implement `config` loading (strict production validation of `APP_ORIGIN` and `OWNER_PASSWORD_HASH`), SQLite connection (`WAL`, `foreign_keys = ON`, `busy_timeout = 5000`), transactional migration runner (`schema_migrations` table, copying `.sql` migrations into `dist/`), and shared libs (`Clock`, `AppError` envelope mapping, `scrypt` password hashing/verification, CSPRNG/SHA-256/Crockford token helpers).
    - Implement `buildServer()` wiring global error handler (`{ error: { code, message } }`), `@fastify/cookie`, `@fastify/rate-limit`, `GET /health` (`200 { ok: true }`), and non-disclosing root `GET /` (exposes zero wishlist data).
    - Add CLI helpers `hash-password` and `hash-token` under the scripts directory.
    - Add deterministic `node --test` tests verifying migrations (idempotent re-run + table/check constraints), password/token crypto helpers, config validation, and `GET /health` via `app.inject()`.
  - **Verification:**
    `npm run typecheck && npm test`

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued (Waves 2–5 unlock sequentially as Slice 1 and its downstream milestones land).

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- **Slice 2 (Wave 2 — parallel with Slice 8, Gear 2): Owner authentication & static Bearer middleware**
  - **Unblocking condition:**
    Slice 1 merged on `main`.
  - **Contracts & specs:**
    [ADR 0002](adr/0002-stack-and-module-architecture.md), [ADR 0004](adr/0004-auth-privacy-and-reservations.md), [ADR 0006](adr/0006-api-contract.md).
  - **Scope & acceptance criteria:**
    - Implement `auth` repository, service, and routes:
      `POST /api/admin/session` (rate-limited 10/15min per IP, sets `owner_session` `HttpOnly; SameSite=Lax; Path=/` cookie with `Secure` in production, 30-day expiry stored hashed in `owner_sessions`), `GET /api/admin/session`, and `DELETE /api/admin/session`.
    - Export reusable `requireOwnerAuth` preHandler supporting both `owner_session` cookie (with `Origin`/`Referer` === `APP_ORIGIN` CSRF check on state-changing methods) and `Authorization: Bearer <token>` (compared via SHA-256 + `timingSafeEqual` against `API_TOKEN_HASH`, failing closed when unset).
    - Export Bearer verification helper for `/mcp` reuse.
    - Add deterministic `app.inject()` tests covering login success/failure, rate limiting, session expiry via injected `Clock`, logout revocation, CSRF origin rejection on cookie writes, Bearer acceptance/rejection, and fail-closed behavior when `API_TOKEN_HASH` is unset.
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 8 (Wave 2 — parallel with Slice 2, Gear 2): Production Dockerfile, compose.yaml, and GitHub Actions GHCR workflow**
  - **Unblocking condition:**
    Slice 1 merged on `main`.
  - **Contracts & specs:**
    [ADR 0002](adr/0002-stack-and-module-architecture.md).
  - **Scope & acceptance criteria:**
    - Add multi-stage `Dockerfile` (`node:24-bookworm-slim`, non-root UID/GID `10001` `app:app`, `/app/data` directory, `EXPOSE 3000`) and `.dockerignore`.
    - Add production `compose.yaml` binding `127.0.0.1:${APP_PORT:-3001}:3000`, mounting `./data:/app/data`, deriving `APP_ORIGIN=https://${APP_DOMAIN}`, configuring `/health` healthcheck, and requiring secrets via `.env` (zero hardcoded IPs, domains, or secrets).
    - Add GitHub Actions workflow under `.github/workflows/*` that runs `npm ci`, `npm run typecheck`, `npm test`, and on pushes to `main` builds and pushes the `linux/amd64` Docker image to `ghcr.io/${{ github.repository }}:latest` (and commit SHA tag).
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 3 (Wave 3 — parallel with Slice 4, Gear 2): Multi-currency FX cache & provider adapters**
  - **Unblocking condition:**
    Slices 1 and 2 merged on `main`.
  - **Contracts & specs:**
    [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md), [ADR 0006](adr/0006-api-contract.md).
  - **Scope & acceptance criteria:**
    - Implement `fx` repository (`fx_rates`, `fx_metadata` transactional upsert/read), HTTP provider adapters (`open.er-api.com` primary, `cbr-xml-daily.ru` fallback deriving USD cross rates via RUB, 8s timeout), service (conversion math with exact same-currency bypass and `FX_UNAVAILABLE` error on missing currency, startup/periodic 12h `.unref()` refresh scheduler, graceful fallback to stale cache when upstreams fail), and routes (`GET /api/public/currencies`, `GET /api/admin/currencies`, `POST /api/admin/currencies/refresh` protected by `requireOwnerAuth`).
    - Add deterministic unit & route tests using injected fetch stubs (primary success, primary failure -> CBR fallback, both fail -> keep cached rates, same-currency bypass, cross-currency minor-unit rounding, `503 FX_UNAVAILABLE` on uncached currency).
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 4 (Wave 3 — parallel with Slice 3, Gear 2): Items CRUD, tags, archive/restore, and local image uploads**
  - **Unblocking condition:**
    Slices 1 and 2 merged on `main`.
  - **Contracts & specs:**
    [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md), [ADR 0004](adr/0004-auth-privacy-and-reservations.md), [ADR 0006](adr/0006-api-contract.md).
  - **Scope & acceptance criteria:**
    - Define shared JSON Schemas for items (feeding Fastify route validation now and MCP tools in Slice 7).
    - Implement `items` repository, service, and `requireOwnerAuth`-protected routes:
      `GET /api/admin/items` (`includeArchived`, `tag`, `search`), `POST`, `GET /:id`, `PATCH /:id`, `POST /:id/archive`, `POST /:id/restore`, `DELETE /:id` (transactional check against `reservations`: returns `409 ITEM_RESERVED` unless `?force=true`), `POST /:id/image` (multipart up to 5 MiB, magic-byte validation for JPEG/PNG/WebP/GIF, atomic write to `<DATA_DIR>/uploads/`, cleans up replaced file), `DELETE /:id/image`, and public `GET /uploads/:filename` (strict regex validation, `X-Content-Type-Options: nosniff`, immutable cache).
    - Enforce Unicode lowercase tag normalization (including Cyrillic), `http(s)` URL validation, and zero reservation leakage in every admin item response.
    - Add deterministic `app.inject()` tests covering full CRUD, tag normalization, archive/restore idempotency, magic-byte upload validation/cleanup, path-traversal rejection on `/uploads/:filename`, and `409 ITEM_RESERVED` vs `?force=true` (seeding a reservation row directly in SQLite for the delete-guard test).
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 5 (Wave 4, Gear 2): Saved views CRUD, dynamic/manual evaluation, and public view read**
  - **Unblocking condition:**
    Slices 2, 3, and 4 merged on `main`.
  - **Contracts & specs:**
    [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md), [ADR 0004](adr/0004-auth-privacy-and-reservations.md), [ADR 0006](adr/0006-api-contract.md).
  - **Scope & acceptance criteria:**
    - Define shared JSON Schemas for views (reused by MCP in Slice 7).
    - Implement `views` repository, service, and routes:
      admin CRUD (`GET/POST /api/admin/views`, `GET/PATCH/DELETE /api/admin/views/:id`, `GET /api/admin/views/:id/preview` with optional `?currency=`) and public read (`GET /api/public/views/:slug` with optional `?currency=`).
    - Implement CSPRNG 16-byte base64url slug generation, `dynamic` evaluation (archived exclusion, exclude/include overrides, OR-tag matching, multi-currency FX price filtering, excluding unpriced items from price-bounded views unless pinned), `manual` evaluation (includes only, rejects filter rules or excludes), unknown/overlapping override item ID validation (`400 VALIDATION_ERROR`), and deterministic ordering (`created_at DESC, id ASC`).
    - Attach `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` to `/api/public/views/*` responses;
      accept an optional pluggable reservation-status resolver so Slice 6 projects `reservationStatus` without rewriting view evaluation.
    - Add deterministic tests covering dynamic auto-inclusion of newly added matching items, multi-currency conversion filtering, manual mode, hybrid include/exclude overrides, archived item hiding, privacy headers, and `404` on unknown slugs.
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 6 (Wave 5 — parallel with Slice 7, Gear 2): No-account visitor reservations & cross-browser recovery**
  - **Unblocking condition:**
    Slice 5 merged on `main`.
  - **Contracts & specs:**
    [ADR 0004](adr/0004-auth-privacy-and-reservations.md), [ADR 0006](adr/0006-api-contract.md).
  - **Scope & acceptance criteria:**
    - Implement `reservations` repository, service, and public routes:
      `POST /api/public/views/:slug/items/:itemId/reserve`, `DELETE /api/public/views/:slug/items/:itemId/reserve`, `POST /api/public/visitor/recovery-code`, and rate-limited `POST /api/public/visitor/recover` (10 attempts / 15 min per IP).
    - Enforce view-membership verification via `ViewsService` before mutating (`404` if item is not visible in `slug`), atomic `BEGIN IMMEDIATE` reservation lock across all views (`409 ALREADY_RESERVED` on conflict, idempotent `200` on same visitor), one-time Crockford `recoveryCode` return on first reservation, rotatable recovery hash, and multi-device `visitor_cookie_tokens` issuance on recovery.
    - Wire reservation status projection into `GET /api/public/views/:slug` (`available` | `reserved_by_me` | `reserved_by_other`) and `hasVisitorSession`.
    - Add end-to-end tests covering cross-view reservation visibility, concurrent/conflicting claims, unreserve authorization (`401`/`403`/`200`), recovery across two independent browser cookie jars keeping both synced, recovery rate limiting, owner spoiler non-disclosure, and admin delete guard (`409 ITEM_RESERVED` vs `?force=true`).
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 7 (Wave 5 — parallel with Slice 6, Gear 2): In-process MCP server adapter (`/mcp`)**
  - **Unblocking condition:**
    Slices 2, 3, 4, and 5 merged on `main`.
  - **Contracts & specs:**
    [ADR 0005](adr/0005-mcp-in-process-adapter.md), [ADR 0006](adr/0006-api-contract.md).
  - **Scope & acceptance criteria:**
    - Mount stateless Streamable HTTP `POST /mcp` (`GET`/`DELETE` -> `405`, `Allow: POST`) inside Fastify using `@modelcontextprotocol/server` and `@modelcontextprotocol/node` with per-request `McpServer` factory.
    - Enforce static Bearer auth (`401` + `WWW-Authenticate: Bearer` on invalid/missing token; `503` when `API_TOKEN_HASH` unset) and `Host`/`Origin` DNS-rebinding validation (`403`) before JSON-RPC reaches the SDK.
    - Register all 13 tools from [ADR 0005](adr/0005-mcp-in-process-adapter.md) reusing shared `inputSchema`/`outputSchema` (top-level `type: 'object'`), returning `{ isError: true }` on validation/domain errors (including `ITEM_RESERVED` on `delete_item` with zero `force` option) and never exposing reservation state.
    - Add route-to-tool parity test verifying every non-excluded admin write route maps to an MCP tool or a named exclusion in [ADR 0005](adr/0005-mcp-in-process-adapter.md), plus full `app.inject()` JSON-RPC tests covering `tools/list`, read/write tools, `ITEM_RESERVED` rejection, and transport auth failures.
  - **Verification:**
    `npm run typecheck && npm test`

- **Slice 10 (Phase 2, Gear 2): Public visitor wishlist SPA (`/v/:slug`)**
  - **Unblocking condition:**
    Slice 6 merged on `main` AND Slice 9 visual mockups approved by the user per `.rig/rules/ui-change-gate.md`.
  - **Scope & acceptance criteria:**
    - Implement `/v/:slug` public view page matching approved mockups:
      item cards with images/links/prices/tags, display-currency switcher, one-click reserve/unreserve, recovery code/link (`#recover=`) banner & modal, automatic `#recover=` redemption on load, and `noindex`/`no-referrer` SPA headers.
  - **Verification:**
    `npm run typecheck && npm test` plus browser visual check.

- **Slice 11 (Phase 2, Gear 2): Owner admin SPA (`/admin`)**
  - **Unblocking condition:**
    Slices 4 and 5 merged on `main` AND Slice 9 visual mockups approved by the user per `.rig/rules/ui-change-gate.md`.
  - **Scope & acceptance criteria:**
    - Implement `/admin` login and management UI matching approved mockups:
      item CRUD with image drag-drop/paste upload and external URL option, tag editor, archive/restore filter, `ITEM_RESERVED` delete warning + explicit force-delete confirmation dialog, and saved view builder (dynamic filter + manual pin/exclude + preview + one-click copy share URL).
  - **Verification:**
    `npm run typecheck && npm test` plus browser visual check.

## Needs a decision
<!-- Blocked on an explicit product, UX, or architectural question; must state the concrete question to ask the user. -->

- **Slice 9 (Phase 2, Gear 1 — Human UI Gate): Frontend visual design & interactive mockups**
  - **Question:**
    Once the backend slices land, approve visual direction, layout, and interactive mockups for `/v/:slug` and `/admin` per `.rig/rules/ui-change-gate.md`, and confirm frontend packaging (Vite + React + Tailwind vs zero-bundler vendored Preact + htm).

- **Automated SSH deployment in GitHub Actions**
  - **Question:**
    Should the GitHub Actions workflow stop after pushing `ghcr.io/impatient0/wishlist:latest` (manual `docker compose pull && docker compose up -d` on the VPS), or also SSH-deploy automatically on push to `main` (with rollback)?

## Waiting on an external trigger
<!-- Blocked on an upstream release, real-world usage data, or a measured bottleneck; must state the trigger metric or event. -->

- **OAuth 2.1 Authorization Server for `/mcp`**
  - **Trigger:**
    Needing to connect an MCP client (such as a multi-user or web connector) that cannot authenticate via static `Authorization: Bearer` headers ([ADR 0005](adr/0005-mcp-in-process-adapter.md)).

## Not sanctioned
<!-- Recorded so the idea is not forgotten, but explicitly out of scope unless priorities change. -->

- **Automated product URL / OpenGraph scraping for adding items** — Rejected for MVP due to low ROI and marketplace anti-bot churn ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md)).
- **Friend user accounts / registration** — Rejected as unnecessary friction and PII storage for a single-owner wishlist ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
- **IP-based reservation pinning** — Rejected due to CGNAT/VPN IP rotation and shared Wi-Fi collisions ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
