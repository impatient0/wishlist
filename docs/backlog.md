---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-21 commit=5b9bdbc -->
<!-- last-code-audit: 2026-12-21 commit=ef42424 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Layer 2b — Frontend safe-trim packing, focal `object-position`, & matched-matte `contain` (`feature/smart-photo-matte`)**
  - **Core files:**
    `frontend/src/lib/broadsheetPacker.ts`, `frontend/src/components/ItemEntry.tsx`, `frontend/src/styles/app.css`.
  - **Spec & Human Gates:**
    Visual behavior explicitly authorized in [DESIGN.md §4](DESIGN.md#4-grid-rules-and-layout) and [DESIGN.md §5.4](DESIGN.md#54-photo-treatment).
    Consume `image.contentBox` to compute safe crop bounds `[minSafeAR, maxSafeAR]` in the packer and set `object-position` to the foreground center;
    when `image.bgColor !== null` and `cover` would still clip the foreground `contentBox`, render `object-fit: contain` inside an inner media backdrop painted with `image.bgColor` (applying desktop hover greyscale to the inner media wrapper while keeping `.plate-stamp-wrap` outside it);
    clean up unused `classifyItemAspect` export from `frontend/src/lib/broadsheetPacker.ts` if no longer referenced in production.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`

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
