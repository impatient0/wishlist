---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-21 commit=5b9bdbc -->
<!-- last-code-audit: 2026-12-21 commit=ef42424 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Layer 1a — Photo-slot-aware broadsheet packer & dual-mode `3×2` card layout (`feature/photo-aware-packer`)**
  - **Gear & Wave:**
    Gear 2, Wave 1 (runs in parallel with Layer 1b).
  - **Core files:**
    `frontend/src/lib/broadsheetPacker.ts`, `frontend/src/components/ItemEntry.tsx`, `frontend/src/styles/app.css`, `frontend/src/lib/broadsheetPacker.test.ts`.
  - **Spec & Human Gates:**
    UI changes explicitly authorized in [DESIGN.md](DESIGN.md#4-grid-rules-and-layout) and [DESIGN.md §5.2](DESIGN.md#52-item-entry-public-vintage-broadsheet-ad-card).
    Score candidate `(w, h, layoutVariant)` placements directly against each slot's real rendered `.ad-plate` aspect ratio (accounting for `cols`, ribbon, and description), add top-plate stacked `1.5×1` (`3×2`) layout for wide landscape photos while keeping horizontal-split `1.5×1` for portrait photos, route unmeasured external URLs (`width: null`) to square-ish slots (`2×3` / `4×2`), raise crop-loss weight over queue-order penalty with lookahead `6–8`, and apply a soft anti-banding penalty against 3+ identical spans on the same baseline while preserving 0 overlaps, 0 internal holes, and straight bottom edges.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

- **Layer 1b — Seeded mock layout-demo dataset generator (`feature/layout-demo-seed`)**
  - **Gear & Wave:**
    Gear 2, Wave 1 (runs in parallel with Layer 1a).
  - **Core files:**
    `src/db/database.ts`, `src/db/migrate.ts`, `src/modules/items/service.ts`, `src/modules/views/service.ts`.
  - **Suggested files to create:**
    `seed-layout-demo.mjs` under `scripts/` and `seed-layout-demo.test.ts` under `tests/`.
  - **Spec & Human Gates:**
    Zero governed contract or UI modifications;
    pure-Node deterministic generator writing to a configurable data directory (defaulting to gitignored `.local/demo-data`) with synthetic labeled PNG/JPEG plates covering wide-canvas/wide-subject, tall-canvas/tall-subject, wide-canvas/tall-subject (centered & off-center), tall-canvas/wide-subject, square-canvas (`1:1`) with tall/wide/full-bleed subjects, non-white uniform backgrounds (`#EFEFEF`, `#161616`), no-photo card, and external URLs (`width: null`) with short and long descriptions, plus a seeded public view for local browser inspection.
  - **Verification:**
    `npm run typecheck && npm test`

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued.

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- **Layer 2a — Backend image framing & uniform-background analysis (`feature/image-content-analysis`)**
  - **Unblocking condition:**
    Visual inspection sign-off on Layer 1 using the local mock dataset server.
  - **Core files:**
    `package.json`, `src/modules/items/images.ts`, `src/modules/items/repository.ts`, `src/modules/items/schemas.ts`, `src/modules/items/service.ts`, `src/server.ts`, `frontend/src/lib/api.ts`.
  - **Spec & Human Gates:**
    Schema, `sharp` dependency, and `ItemImage` DTO changes explicitly authorized in [ADR 0003](adr/0003-domain-schema-and-view-evaluation.md) (`003_item_image_analysis.sql`) and [ADR 0006](adr/0006-api-contract.md).
    Add `sharp` (`cache(false)`, `concurrency(1)`), migration `003_item_image_analysis.sql`, border-flood uniform-background + foreground `contentBox` extraction plus gradient-energy focal fallback for full-bleed uploads, idempotent startup backfill for `image_analyzed_at IS NULL`, and full DTO propagation (`bgColor`, `contentBox`) across backend and frontend types/tests with zero compatibility shims.
  - **Verification:**
    `npm run typecheck && npm test` and `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

- **Layer 2b — Frontend safe-trim packing, focal `object-position`, & matched-matte `contain` (`feature/smart-photo-matte`)**
  - **Unblocking condition:**
    Layer 2a (`feature/image-content-analysis`) merged to `main`.
  - **Core files:**
    `frontend/src/lib/broadsheetPacker.ts`, `frontend/src/components/ItemEntry.tsx`, `frontend/src/styles/app.css`.
  - **Spec & Human Gates:**
    Visual behavior explicitly authorized in [DESIGN.md §4](DESIGN.md#4-grid-rules-and-layout) and [DESIGN.md §5.4](DESIGN.md#54-photo-treatment).
    Consume `image.contentBox` to compute safe crop bounds `[minSafeAR, maxSafeAR]` in the packer and set `object-position` to the foreground center;
    when `image.bgColor !== null` and `cover` would still clip the foreground `contentBox`, render `object-fit: contain` inside an inner media backdrop painted with `image.bgColor` (applying desktop hover greyscale to the inner media wrapper while keeping `.plate-stamp-wrap` outside it).
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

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
