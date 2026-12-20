---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-20 commit=d48a526 -->
<!-- last-code-audit: YYYY-MM-DD commit=0000000 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- None currently queued (all Phase 1 backend & container/CI slices 1–8 have landed on `main`; next up is Phase 2 human UI design gate **Slice 9** under `Needs a decision` below).

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued (Phase 2 frontend slices remain gated on Slice 9 visual mockups approval).

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- **Slice 10 (Phase 2, Gear 2): Public visitor wishlist SPA (`/v/:slug`)**
  - **Unblocking condition:**
    Slice 9 visual mockups approved by the user per `.rig/rules/ui-change-gate.md`.
  - **Scope & acceptance criteria:**
    - Implement `/v/:slug` public view page matching approved mockups:
      item cards with images/links/prices/tags, display-currency switcher, one-click reserve/unreserve, recovery code/link (`#recover=`) banner & modal, automatic `#recover=` redemption on load, and `noindex`/`no-referrer` SPA headers.
  - **Verification:**
    `npm run typecheck && npm test` plus browser visual check.

- **Slice 11 (Phase 2, Gear 2): Owner admin SPA (`/admin`)**
  - **Unblocking condition:**
    Slice 9 visual mockups approved by the user per `.rig/rules/ui-change-gate.md`.
  - **Scope & acceptance criteria:**
    - Implement `/admin` login and management UI matching approved mockups:
      item CRUD with image drag-drop/paste upload and external URL option, tag editor, archive/restore filter, `ITEM_RESERVED` delete warning + explicit force-delete confirmation dialog, and saved view builder (dynamic filter + manual pin/exclude + preview + one-click copy share URL).
  - **Verification:**
    `npm run typecheck && npm test` plus browser visual check.

## Needs a decision
<!-- Blocked on an explicit product, UX, or architectural question; must state the concrete question to ask the user. -->

- **Slice 9 (Phase 2, Gear 1 — Human UI Gate): Frontend visual design & interactive mockups**
  - **Question:**
    Approve visual direction, layout, and interactive mockups for `/v/:slug` and `/admin` per `.rig/rules/ui-change-gate.md`, and confirm frontend packaging (Vite + React + Tailwind vs zero-bundler vendored Preact + htm).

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
