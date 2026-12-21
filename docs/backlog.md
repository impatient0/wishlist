---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-21 commit=5b9bdbc -->
<!-- last-code-audit: 2026-12-21 commit=ef42424 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Align backend module boundaries, canonical `405` error contract, and exact 16-byte scrypt salt check**
  - **Gear & Wave:**
    Gear 2, Session 1 Wave 1 (`Guardrail delta: None`).
  - **Core files:**
    `src/lib/errors.ts`, `src/lib/password.ts`, `src/lib/tokens.ts`, `src/config.ts`, `src/server.ts`, `src/modules/auth/middleware.ts`, `src/modules/items/routes.ts`, `src/modules/items/service.ts`, `src/modules/items/repository.ts`, `src/modules/reservations/repository.ts`, `src/modules/views/routes.ts`, `src/modules/views/service.ts`, `src/modules/mcp/routes.ts`, `tests/crypto.test.ts`, `tests/items.test.ts`, `tests/mcp.test.ts`.
  - **Acceptance criteria:**
    - Add `METHOD_NOT_ALLOWED: 405` and `MethodNotAllowedError` to `src/lib/errors.ts` and use it in `src/modules/mcp/routes.ts` for `GET /mcp` and `DELETE /mcp` ([ADR 0002](adr/0002-stack-and-module-architecture.md), [ADR 0005](adr/0005-mcp-in-process-adapter.md)).
    - Route `GET /uploads/:filename` in `src/modules/items/routes.ts` through a method on `ItemsService` so `registerItemRoutes` no longer imports `readUploadedImage` directly or receives `uploadsDir` from `src/server.ts` ([ADR 0002](adr/0002-stack-and-module-architecture.md)).
    - Replace the direct `SELECT 1 AS reserved FROM reservations` query inside `ItemsRepository.deleteById` (`src/modules/items/repository.ts`) with a synchronous `isItemReserved: (itemId: string) => boolean` predicate backed by `ReservationsRepository`, wired in `src/server.ts`, and executed inside `ItemsRepository.deleteById`'s `tx.immediate()` transaction ([ADR 0002](adr/0002-stack-and-module-architecture.md), [ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
    - Require exact 16-byte scrypt salt length (`saltHex.length === SALT_LENGTH * 2`) in `isValidPasswordHash` (`src/lib/password.ts`) with regression test coverage in `tests/crypto.test.ts` ([ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
    - Import `VISITOR_SESSION_COOKIE_NAME` in `src/modules/views/routes.ts` from `src/modules/reservations/service.ts`, share `SHA256_HEX_PATTERN` and exact-origin parsing between `src/config.ts`, `src/lib/tokens.ts`, and `src/modules/auth/middleware.ts`, and remove the stale `"Slice 6"` comments in `src/modules/views/routes.ts` and `src/modules/views/service.ts`.
  - **Verification:**
    `npm run typecheck && npm test`

- **Fix self-hosted `@fontsource` `unicode-range` subset loading and drop duplicate `.woff` assets**
  - **Gear & Wave:**
    Gear 2, Session 1 Wave 1 (`Guardrail delta:` adds a Vitest font-subset assertion test under `frontend/src/`).
  - **Core files:**
    `frontend/src/fonts.ts`, `frontend/package.json`.
  - **Acceptance criteria:**
    - Replace the `unicode-range`-less per-subset `@fontsource/*/{latin,latin-ext,cyrillic}-*.css` imports in `frontend/src/fonts.ts` with `@font-face` declarations that pair each self-hosted `latin`, `latin-ext` (covering `U+20BD` `₽`), and `cyrillic` (covering `U+2116` `№`) `.woff2` asset from `@fontsource/playfair-display`, `@fontsource/pt-serif`, and `@fontsource/jetbrains-mono` with its upstream `@fontsource` `unicode-range` descriptor ([ADR 0007](adr/0007-frontend-packaging.md), [DESIGN.md](DESIGN.md)).
    - Reference `.woff2` files only so legacy `.woff` duplicates and non-target subsets (`greek`, `vietnamese`, `cyrillic-ext`) are excluded from `frontend/dist/assets/`.
    - Add a Vitest unit test under `frontend/src/` verifying that every declared `@font-face` block defines `unicode-range`, covers `U+20BD` and `U+2116`, and references only `latin`, `latin-ext`, and `cyrillic` `.woff2` files.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

- **Fix ViewBuilder draft missing-FX currency list, admin tag `aria-pressed`, search `maxLength`, and test-only client shims**
  - **Gear & Wave:**
    Gear 2, Session 1 Wave 1 (`Guardrail delta: None`).
  - **Core files:**
    `frontend/src/lib/adminState.ts`, `frontend/src/lib/adminState.test.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/api.test.ts`, `frontend/src/lib/format.ts`, `frontend/src/lib/format.test.ts`, `frontend/src/components/admin/ItemsLedger.tsx`, `frontend/src/components/admin/ViewBuilder.tsx`.
  - **Acceptance criteria:**
    - Update `evaluateViewPreviewDraft` in `frontend/src/lib/adminState.ts` (and `frontend/src/lib/adminState.test.ts`) so `missingFxCurrencies` records only currencies whose rate is actually missing or invalid in `rates`, matching `FxService.convertMinor` ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md)).
    - Add `aria-pressed` to admin tag filter buttons in `frontend/src/components/admin/ItemsLedger.tsx` and filter-tag toggle chips in `frontend/src/components/admin/ViewBuilder.tsx` ([DESIGN.md](DESIGN.md) §8), and add `maxLength={200}` to the admin item search `<input>` in `frontend/src/components/admin/ItemsLedger.tsx` matching `listItemsQuerySchema` ([ADR 0006](adr/0006-api-contract.md)).
    - Make `currency: string | null` required on `fetchPublicView` in `frontend/src/lib/api.ts` (updating `frontend/src/lib/api.test.ts`), remove the unused `quote` export from `frontend/src/lib/format.ts` (and `frontend/src/lib/format.test.ts`), and remove unused `= 'RUB'` defaults on `itemToFormValues` and `viewToFormValues` in `frontend/src/lib/adminState.ts`.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

- **Require explicit `Clock` injection, remove test-only Fastify decorators and token default, and add backend architecture guardrail test**
  - **Gear & Wave:**
    Gear 2, Session 1 Wave 2 (`Guardrail delta:` adds a new architecture and determinism test file under `tests/` with zero allowlist entries).
  - **Core files:**
    `src/db/migrate.ts`, `src/server.ts`, `src/lib/tokens.ts`, `src/modules/auth/middleware.ts`, `src/modules/items/routes.ts`, `src/modules/views/routes.ts`, `src/modules/reservations/routes.ts`, `tests/auth.test.ts`, `tests/crypto.test.ts`, `tests/items.test.ts`, `tests/mcp.test.ts`, `tests/reservations.test.ts`, `tests/server.test.ts`, `tests/views.test.ts`.
  - **Acceptance criteria:**
    - Make `clock: Clock` required on `runMigrations` (`src/db/migrate.ts`) and `ServerOptions` (`src/server.ts`), pass the test `clock` at the three `runMigrations` call sites in `tests/views.test.ts` and `tests/reservations.test.ts` that leaked `systemClock()`, and remove the stale `"subsequent slices"` comment on `ServerOptions.db` in `src/server.ts`.
    - Make `byteLength: number` required on `generateToken` in `src/lib/tokens.ts` and update `tests/crypto.test.ts`.
    - Remove the unused or test-only Fastify decorators `app.itemsService`, `app.viewsService`, `app.reservationsService`, and `request.authMethod` from `src/server.ts`, `src/modules/auth/middleware.ts`, `src/modules/items/routes.ts`, `src/modules/views/routes.ts`, and `src/modules/reservations/routes.ts`, updating `tests/auth.test.ts`, `tests/items.test.ts`, `tests/views.test.ts`, and `tests/mcp.test.ts` to test through HTTP/MCP routes or direct service instances, and include a full `buildServer` + SQLite startup smoke check in `tests/server.test.ts`.
    - Add a lightweight backend guardrail test under `tests/` verifying that:
      (1) every `runMigrations(` call in `tests/*.test.ts` passes `clock`;
      (2) every `app.decorate` and `app.decorateRequest` property in `src/` has a production consumer in `src/`;
      (3) `src/modules/*/routes.ts` emits no inline `code:` error literals outside `AppError` / `ERROR_STATUS_CODES`;
      and (4) `src/modules/*/repository.ts` executes no SQL against another module's tables.
  - **Verification:**
    `npm run typecheck && npm test`

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- **Scope `/admin` `Referrer-Policy: same-origin` for CSRF fallback and expand `frontend/scripts/design-lint.mjs` checks**
  - **Gear & Wave:**
    Gear 2, Session 1 Wave 3 (`Guardrail delta:` expands `frontend/scripts/design-lint.mjs` with one explicit `.perf` `radial-gradient` allowlist entry per [DESIGN.md](DESIGN.md) §5.7).
  - **Core files:**
    `frontend/index.html`, `src/server.ts`, `tests/server.test.ts`, `frontend/scripts/design-lint.mjs`.
  - **Acceptance criteria:**
    - Remove `<meta name="referrer" content="no-referrer" />` from `frontend/index.html` and emit `Referrer-Policy: same-origin` on `/admin` and `/admin/*` in `src/server.ts` while preserving `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer` on `/`, `/v`, `/v/*`, and `/api/public/views*` ([ADR 0004](adr/0004-auth-privacy-and-reservations.md), [ADR 0007](adr/0007-frontend-packaging.md)), with route header assertions in `tests/server.test.ts`.
    - Expand `frontend/scripts/design-lint.mjs` ([DESIGN.md](DESIGN.md) §10) to reject bare `rounded` and `shadow` utilities, raw CSS non-zero `border-radius`, soft `box-shadow`, `rgb()`/`rgba()`/`hsl()`/`oklch()` colour literals outside `frontend/src/styles/tokens.css`, raw CSS gradients (allowlisting `.perf` `radial-gradient` in `frontend/src/styles/app.css`), font sizes below `12px` (`text-[10px]`, `text-[11px]`, raw CSS `< 12px`), `outline-none` / `outline: none`, disallowed `transition-*` utilities, and external font/CDN URLs.
  - **Verification:**
    `npm run typecheck && npm test && (cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build)`

- **Consolidate backend cross-module primitives, CLI crypto sharing, and edge cleanup**
  - **Gear:**
    Gear 2 (`Open Decisions = 0`).
  - **Core files:**
    `src/lib/errors.ts`, `src/lib/password.ts`, `src/lib/tokens.ts`, `scripts/hash-password.mjs`, `scripts/hash-token.mjs`, `src/server.ts`, `src/modules/items/service.ts`, `src/modules/items/repository.ts`, `src/modules/items/schemas.ts`, `src/modules/views/service.ts`, `src/modules/views/schemas.ts`, `src/modules/fx/providers.ts`, `src/modules/mcp/routes.ts`, `tests/crypto.test.ts`, `tests/items.test.ts`, `tests/mcp.test.ts`.
  - **Acceptance criteria:**
    - Share scrypt and SHA-256/token primitives between `src/lib/password.ts`, `src/lib/tokens.ts`, `scripts/hash-password.mjs`, and `scripts/hash-token.mjs` (or extract a shared zero-dependency runtime `.mjs` crypto module imported by both `src/lib/` and `scripts/`) so `hashPassword` is no longer duplicated across production/test vs. CLI scripts ([ADR 0002](adr/0002-stack-and-module-architecture.md), [ADR 0004](adr/0004-auth-privacy-and-reservations.md)).
    - Unify `ISO_CURRENCY_PATTERN` (`^[A-Z]{3}$`) and x100 minor-unit money conversion helpers across `items`, `views`, and `fx` ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md)), compose `publicItemSchema` in `src/modules/views/schemas.ts` from `adminItemSchema.properties`, and route `src/server.ts` error/not-found envelopes through `AppError` / `ERROR_STATUS_CODES` ([ADR 0002](adr/0002-stack-and-module-architecture.md)).
    - Log and swallow post-commit non-`ENOENT` `deleteUploadedImage` filesystem unlink errors in `src/modules/items/service.ts` so committed SQLite item mutations do not return false `500` responses ([ADR 0003](adr/0003-domain-schema-and-view-evaluation.md)), and enforce port-aware `Host` validation against `new URL(config.appOrigin).host` on `POST /mcp` in `src/modules/mcp/routes.ts` ([ADR 0005](adr/0005-mcp-in-process-adapter.md)).
  - **Verification:**
    `npm run typecheck && npm test`

- **Consolidate frontend modal/masthead chrome, `☞` error prefix ownership, and unused API defaults**
  - **Gear:**
    Gear 2 (`Open Decisions = 0`, zero visual layout change).
  - **Core files:**
    `frontend/src/components/RecoveryModal.tsx`, `frontend/src/components/admin/DeleteGuardModal.tsx`, `frontend/src/components/admin/ViewDeleteModal.tsx`, `frontend/src/components/admin/ItemFormModal.tsx`, `frontend/src/components/admin/AdminThumbnail.tsx`, `frontend/src/App.tsx`, `frontend/src/pages/PublicViewPage.tsx`, `frontend/src/pages/AdminPage.tsx`, `frontend/src/lib/i18n.ts`, `frontend/src/lib/i18n.test.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/api.test.ts`.
  - **Acceptance criteria:**
    - Extract a shared modal wrapper component under `frontend/src/components/` preserving identical DOM classes and ARIA roles across `RecoveryModal`, `DeleteGuardModal`, `ViewDeleteModal`, and `ItemFormModal`, while guarding `RecoveryModal` Escape/backdrop dismissal during in-flight submissions ([DESIGN.md](DESIGN.md) §5.10).
    - Extract a shared 560px masthead notice layout used by root not-found (`frontend/src/App.tsx`) and public view not-found/error states (`frontend/src/pages/PublicViewPage.tsx`) without altering rendered markup or classes.
    - Store bare error copy in `frontend/src/lib/i18n.ts` (removing leading `☞ ` from dictionary entries and regex stripping in `frontend/src/pages/AdminPage.tsx`) and prepend `☞ ` solely at inline field/alert render sites so teleprinter toasts never include `☞ ` ([DESIGN.md](DESIGN.md) §5.9, §5.10).
    - Remove unused default/optional parameters on `fetchAdminSession`, `fetchAdminItems` (`= {}`), `deleteAdminItem`, `uploadAdminItemImage`, and `fetchAdminViewPreview` in `frontend/src/lib/api.ts` and `catalogNumber` on `frontend/src/components/admin/AdminThumbnail.tsx`, updating callers/tests cleanly.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- None currently gated.

## Needs a decision
<!-- Blocked on an explicit product, UX, or architectural question; must state the concrete question to ask the user. -->

- **Reconcile Broadsheet & Planner visual details between `frontend/` and [DESIGN.md](DESIGN.md)**
  - **Gear:**
    Gear 1 (Interactive Pairing session under `.rig/rules/ui-change-gate.md`, sequential after Session 1 Gear 2 slices land).
  - **Core files:**
    [`docs/DESIGN.md`](DESIGN.md), `frontend/src/styles/tokens.css`, `frontend/src/styles/app.css`, `frontend/src/components/ItemEntry.tsx`, `frontend/src/components/admin/ItemsLedger.tsx`, `frontend/src/lib/i18n.ts`.
  - **Open question (decide interactively per item in Gear 1):**
    For each of the four discrepancies between live `frontend/` and [DESIGN.md](DESIGN.md), decide on the spot whether current rendered styling or [DESIGN.md](DESIGN.md) prose wins:
    1. Dark-mode modal `--backdrop` (`#12110F` `--paper` at `72%` in `frontend/src/styles/tokens.css` vs. `--ink` at `45%` in [DESIGN.md](DESIGN.md) §5.10).
    2. Inline `#tag` runs (original-case `tracking-[0.02em]` in `frontend/src/components/ItemEntry.tsx` and `frontend/src/components/admin/ItemsLedger.tsx` matching [DESIGN.md](DESIGN.md) §9 vs. uppercase `.t-label` in [DESIGN.md](DESIGN.md) §5.2).
    3. Fine-pointer compact button/chip heights and active states (`.btn-sm` `28px`/`13px`, `.rubric-btn` `28px`/`12px`, `.cur-cell` `32px`/`13px`, `.btn-primary:active` `--ink-2` fill, and `.link-inline` `min-height: 0` in `frontend/src/styles/app.css` vs. [DESIGN.md](DESIGN.md) §5.5 and §8).
    4. Glyphs `←`, `⌘`, and `≈` used in `frontend/src/lib/i18n.ts` and `frontend/src/components/ItemEntry.tsx` vs. the explicit glyph allowlist in [DESIGN.md](DESIGN.md) §6.
  - **Verification:**
    `rig check-docs && rig reflow-docs --check` plus `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build` (when frontend files change).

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
