---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-20 commit=d48a526 -->
<!-- last-code-audit: YYYY-MM-DD commit=0000000 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Slice 10 (Phase 2, Gear 2): Frontend scaffold (`frontend/`), SPA serving, `/` private page, and `/v/:slug` public visitor SPA**
  - **Core files:**
    `frontend/` (Vite + React + strict TypeScript + Tailwind CSS, self-hosted `@fontsource` fonts, RU/EN i18n, design tokens & lint script), `src/server.ts` (Fastify `@fastify/static` SPA serving with `noindex`/`no-referrer` headers on `/` and `/v/*`), `Dockerfile` (multi-stage frontend build), `AGENTS.md` (path-scoped frontend verification gate).
  - **Scope & acceptance criteria:**
    - Scaffold `frontend/` per [ADR 0007](adr/0007-frontend-packaging.md) and enforce [DESIGN.md](DESIGN.md) tokens, zero border-radius, hard offsets only, and the design lint script.
    - Serve the SPA from Fastify for `/`, `/v/:slug`, and `/admin` (`/` renders the static private masthead with zero item/slug disclosure and no `/admin` link; `/v/*` carries `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`).
    - Implement `/v/:slug` matching [DESIGN.md](DESIGN.md):
      broadsheet masthead with top-right corner tear-off coupon (`Есть код?` / `Мой код`), centered item count/budget flanked by `РУС / ENG` and `День / Ночь`, optional balanced view description, availability index tabs defaulting to **Available**, ruled currency strip (`Original | ₽ | $ | €`), wrapping rubric `#tag` strip, shared-border responsive item grid (`1/2/3` cols) with full-width title + dedicated price/`Any budget` line, 4:3 placeholder plate for no-image items, greyscale-until-hover photos on fine pointers, fixed-height action slot (`0px` shift), distressed rubber stamps with deterministic jitter, compact `Cancel reservation` secondary button, tear-off recovery sticker on first reserve, recovery modal, automatic `#recover=` redemption on load, and jargon-free `impatient0` colophon.
  - **Verification:**
    `npm run typecheck && npm test` plus frontend path-scoped gate (`typecheck`, Vitest, design lint, production build) and browser visual check.

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued (Slice 11 unblocks immediately once Slice 10 lands the `frontend/` workspace and shared Broadsheet & Planner components).

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- **Slice 11 (Phase 2, Gear 2): Owner admin ledger SPA (`/admin`)**
  - **Unblocking condition:**
    Slice 10 merged to `main` (provides the `frontend/` package, shared Broadsheet & Planner components, API client, i18n, and Fastify SPA serving).
  - **Core files:**
    `frontend/src/` (admin login, items ledger, item create/edit modal with upload/paste & URL tabs, `409 ITEM_RESERVED` delete guard modal, saved views ledger & interactive dynamic/manual view builder + live preview).
  - **Scope & acceptance criteria:**
    - Implement `/admin` login and management UI matching [DESIGN.md](DESIGN.md) and [ADR 0007](adr/0007-frontend-packaging.md):
      planner ledger layout with vermilion margin line, zero reservation spoilers anywhere in admin, item CRUD with image drag-drop/paste upload and external URL option, tag editor, active/archived filter, `409 ITEM_RESERVED` delete warning (`Archive` primary + `Force delete` `?force=true`), FX refresh trigger, and saved view builder (dynamic filter + manual pin/exclude + live preview + one-click copy share URL).
  - **Verification:**
    `npm run typecheck && npm test` plus frontend path-scoped gate and browser visual check.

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
