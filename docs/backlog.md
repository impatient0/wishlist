---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-20 commit=d48a526 -->
<!-- last-code-audit: YYYY-MM-DD commit=0000000 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Slice 11 (Phase 2, Gear 2): Owner admin ledger SPA (`/admin`)**
  - **Core files:**
    `frontend/src/App.tsx`, `frontend/src/pages/AdminPlaceholderPage.tsx`, `frontend/src/lib/api.ts`, `frontend/src/lib/i18n.ts`, `frontend/src/styles/app.css` (implementing admin login, items ledger, item create/edit modal with upload/paste & URL tabs, `409 ITEM_RESERVED` delete guard modal, FX refresh trigger, saved views ledger, and interactive dynamic/manual view builder + live preview).
  - **Scope & acceptance criteria:**
    - Implement `/admin` login and management UI matching [DESIGN.md](DESIGN.md) and [ADR 0007](adr/0007-frontend-packaging.md):
      planner ledger layout with vermilion margin line, zero reservation spoilers anywhere in admin, item CRUD with image drag-drop/paste upload and external URL option, tag editor, active/archived filter, `409 ITEM_RESERVED` delete warning (`Archive` primary + `Force delete` `?force=true`), FX refresh trigger, and saved view builder (dynamic filter + manual pin/exclude + live preview + one-click copy share URL).
  - **Verification:**
    Frontend path-scoped gate (`cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`) and browser visual check (plus backend gate if any shared serving file is touched).

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- **Add frontend verification gate to CI and triage `frontend/` npm audit advisories**
  - **Core files:**
    `.github/workflows/ci.yml`, `frontend/package.json`, `frontend/package-lock.json`.
  - **Scope & acceptance criteria:**
    - Extend `.github/workflows/ci.yml` so PRs and pushes run the frontend gate (`cd frontend && npm ci && npm run typecheck && npm test && npm run lint:design && npm run build`) alongside the backend gate.
    - Triage and resolve the 3 `npm audit` advisories (1 moderate, 2 critical) reported in `frontend/package-lock.json` without introducing breaking toolchain changes.
  - **Verification:**
    `cd frontend && npm audit && npm run typecheck && npm test && npm run lint:design && npm run build` and `npm run typecheck && npm test`.

- **Frontend polish: recovery modal Oxford rule and minor dead-code cleanup**
  - **Core files:**
    `frontend/src/components/RecoveryModal.tsx`, `frontend/src/lib/api.ts`, `frontend/src/lib/i18n.ts`.
  - **Scope & acceptance criteria:**
    - Add the double Oxford rule directly beneath the recovery modal title per [DESIGN.md](DESIGN.md#510-modals--toasts).
    - Remove or wire the unused `signal` parameter on `fetchPublicView` in `frontend/src/lib/api.ts` and the unused `recDone` key in `frontend/src/lib/i18n.ts`.
  - **Verification:**
    `cd frontend && npm run typecheck && npm test && npm run lint:design && npm run build`.

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- None currently gated.

## Needs a decision
<!-- Blocked on an explicit product, UX, or architectural question; must state the concrete question to ask the user. -->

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
