---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-21 commit=5b9bdbc -->
<!-- last-code-audit: 2026-12-21 commit=ef42424 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- None currently queued.

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued.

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
