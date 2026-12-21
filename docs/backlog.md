---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-21 commit=5b9bdbc -->
<!-- last-code-audit: 2026-12-21 commit=ef42424 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Vintage Broadsheet Modular Ad-Grid, Half-Cell Packer, Adaptive Catalogue Slip & Upload Image Dimensions (Gear 1)**
  - **Governing docs:**
    [DESIGN.md](DESIGN.md) (§1, §3, §4, §5.1, §5.2, §5.4, §5.6, §5.10, §6, Rejected Alternatives), [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md) (Schema Amendment `002_item_image_dimensions.sql`), [ADR 0006](adr/0006-api-contract.md) (`ItemImage` `width`/`height`), and [ADR 0007](adr/0007-frontend-packaging.md).
  - **Core files (backend):**
    new migration `002_item_image_dimensions.sql` under `src/db/migrations/`, `src/modules/items/images.ts` (pure-Node JPEG/PNG/GIF/WebP header dimension parser), `src/modules/items/repository.ts`, `src/modules/items/schemas.ts`, `src/modules/items/service.ts` (persist dimensions on upload, clear on URL/removal, idempotent startup backfill for legacy uploads), `src/index.ts` (trigger backfill after `runMigrations`), and backend tests in `tests/`.
  - **Core files (frontend):**
    `frontend/src/lib/api.ts` (`ItemImageDto` `width`/`height`), new pure packer & ad-recipe module under `frontend/src/lib/` (with Vitest unit tests covering zero internal holes across `2..6` columns, mobile vertical-only `1×`/`1.5×`, desktop `1×`/`1.5×`/`2×` straight-bottom-edge squaring, and tiny `N < cols` fallback), `frontend/src/components/ItemEntry.tsx` (vintage ad card with 4 frames, ink-block/ribbon polarity, flexing photo plate, inline description snippets, typographic no-photo ads, compact paper-backed plate stamps), new Catalogue Slip modal component under `frontend/src/components/` (centred desktop slip + `< 640px` docked bottom sheet with pinned header/footer and `contain`-fit photo), `frontend/src/pages/PublicViewPage.tsx`, `frontend/src/styles/app.css`, `frontend/src/lib/i18n.ts`, and `frontend/src/lib/stamps.ts`.
  - **Verification gates (cross-cutting — run both):**
    backend `npm run typecheck && npm test` and frontend `npm run typecheck && npm test && npm run lint:design && npm run build` inside `frontend/` (note: `frontend/scripts/design-lint.mjs` strictly forbids any `font-size < 12px` and raw hex outside `tokens.css`).
  - **Human visual review gate (required before Cold Verifier stamp & `/merge-to-main`):**
    start a local live test server (built frontend served by Fastify, or Fastify + Vite proxy) seeded with a temporary SQLite database and realistic mock wishlist items (local uploaded images spanning wide landscape, moderately wide, square/4:3, moderately tall, and tall portrait aspect ratios, plus external URL and photo-less items, varied RU/EN descriptions, multi-currency prices, and available / `reserved_by_me` / `reserved_by_other` states) and let the user visually inspect and sign off on the live app across desktop (`1080p` / `2K`) and mobile (`390px`), Day/Night, RU/EN, and the mobile bottom-sheet Catalogue Slip.

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued.

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- None currently gated.

## Needs a decision
<!-- Blocked on an explicit product, UX, or architectural question; must state the concrete question to ask the user. -->

- None currently blocked.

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
