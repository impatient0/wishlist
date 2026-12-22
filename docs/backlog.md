---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-21 commit=0af1333 -->
<!-- last-code-audit: 2026-12-21 commit=ef42424 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Item Groups Slice 1: SQLite schema (`004_item_groups.sql`), groups module, `items.group_id`, and `409 GROUP_RESERVATION_CONFLICT` guard**
  - **Contract:**
    [ADR 0009](adr/0009-item-groups-and-exclusive-options.md) (`item_groups` schema, cover invariants, `/api/admin/groups` CRUD + cover upload/delete, `AdminItem.groupId`, and `409 GROUP_RESERVATION_CONFLICT` inside `BEGIN IMMEDIATE`).
  - **Core files:**
    new `004_item_groups.sql` migration in `src/db/migrations/`, new `groups` module (`repository.ts`, `service.ts`, `routes.ts`, `schemas.ts`) in `src/modules/`, `src/modules/items/repository.ts`, `src/modules/items/service.ts`, `src/modules/items/schemas.ts`, `src/modules/items/routes.ts`, `src/lib/errors.ts`, `src/server.ts`, `tests/`.
  - **Verification:**
    `npm run typecheck && npm test`.

- **Item Groups Slice 2: Group reservation exclusivity, atomic sibling swap, and public view `groups[]` projection** (depends on Slice 1)
  - **Contract:**
    [ADR 0009](adr/0009-item-groups-and-exclusive-options.md) (`BEGIN IMMEDIATE` group mutual exclusion, atomic sibling swap returning `switchedFromItemId`, `PublicItem.groupId` / `reserved_by_me_sibling`, and `groups[]` omitting single-survivor groups).
  - **Core files:**
    `src/modules/reservations/repository.ts`, `src/modules/reservations/service.ts`, `src/modules/reservations/schemas.ts`, `src/modules/views/service.ts`, `src/modules/views/schemas.ts`, `src/server.ts`, `tests/`.
  - **Verification:**
    `npm run typecheck && npm test`.

- **Item Groups Slice 3: MCP item-group tools and `groupId` item support** (depends on Slice 1; parallel with Slice 2)
  - **Contract:**
    [ADR 0009](adr/0009-item-groups-and-exclusive-options.md) & [ADR 0005](adr/0005-mcp-in-process-adapter.md) (`groupId` on `create_item`/`update_item`, `list/get/create/update/delete_item_group` tools, `GROUP_RESERVATION_CONFLICT` `{ isError: true }`, and browser-only cover route parity exclusions).
  - **Core files:**
    `src/modules/mcp/server.ts`, `src/server.ts`, `tests/`.
  - **Verification:**
    `npm run typecheck && npm test`.

- **Item Groups Slice 4: Public broadsheet Choice Cards, Group Catalogue Slip (desktop inline + mobile Classifieds Rows), and non-destructive `My picks` switch** (depends on Slice 2)
  - **Contract:**
    [ADR 0009](adr/0009-item-groups-and-exclusive-options.md) & [DESIGN.md](DESIGN.md) (pre-fold availability/`#tag` filtering, desktop horizontal & mobile `2×3` vertical 2–3 panel ruled specimen strips, single-cover fallback, desktop inline & mobile Classifieds Rows drawer Group Slip, and non-destructive `Pick another option` in-place flow).
  - **Core files:**
    `frontend/src/lib/api.ts`, `frontend/src/lib/viewState.ts`, `frontend/src/lib/broadsheetPacker.ts`, `frontend/src/lib/format.ts`, `frontend/src/lib/i18n.ts`, `frontend/src/pages/PublicViewPage.tsx`, `frontend/src/components/ItemEntry.tsx`, `frontend/src/components/CatalogueSlipModal.tsx`, `frontend/src/styles/app.css`, `frontend/src/**/*.test.ts*`.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`.

- **Item Groups Slice 5: Admin Ledger adjacent grouping with `1px` comb bracket, Group Edit modal, and `ViewBuilder` group badges** (depends on Slice 1; parallel with Slice 4)
  - **Contract:**
    [ADR 0009](adr/0009-item-groups-and-exclusive-options.md) & [DESIGN.md](DESIGN.md) (strictly adjacent grouped items in `ItemsLedger`, `1px` midpoint-tick comb bracket with `14px` tick-tip-to-photo gap, Group Edit modal with Auto/Item/Upload+URL cover picker and `409 GROUP_RESERVATION_CONFLICT` handling, group selector in `ItemFormModal`, and group badges in `ViewBuilder`).
  - **Core files:**
    `frontend/src/lib/api.ts`, `frontend/src/lib/adminState.ts`, `frontend/src/lib/i18n.ts`, `frontend/src/pages/AdminPage.tsx`, `frontend/src/components/admin/ItemsLedger.tsx`, `frontend/src/components/admin/ItemFormModal.tsx`, `frontend/src/components/admin/ViewBuilder.tsx`, `frontend/src/styles/app.css`, `frontend/src/**/*.test.ts*`.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`.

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
