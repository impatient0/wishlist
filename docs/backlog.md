---
description: Actionability-tiered queue of unlanded implementation slices, gated milestones, open decisions, and rejected ideas.
---

# Backlog

<!-- last-doc-audit: 2026-12-20 commit=d48a526 -->
<!-- last-code-audit: YYYY-MM-DD commit=0000000 -->
<!-- Authoring rule: Keep this file strictly for concrete, slice-level work items (directional multi-milestone epics belong in an optional roadmap.md under docs/ and enter this backlog only after grounding via /ground). Check docs/adr/ for prior rejections and verify against live code (using a read-only utility research subagent if outside current session context) before inserting any item directly into its actionability tier below. -->

## Do next
<!-- High-leverage, unblocked, spec-complete items ready for immediate execution or dispatch (Open Decisions = 0, identified Core files, and verification command). -->

- **Implement automated SSH deployment workflow, compose tag parameterization, and rollback script ([ADR 0008](adr/0008-automated-ssh-deployment.md))**
  - **Core files:**
    `.github/workflows/ci.yml`, `compose.yaml`, `scripts/` (`wishlist-deploy.sh`, new), `tests/deployment.test.ts`.
  - **Contract authorization (`.rig/rules/contract-change-gate.md` Category 5):**
    Explicitly authorized by [ADR 0008](adr/0008-automated-ssh-deployment.md) to parameterize `compose.yaml` image tag (`:${IMAGE_TAG:-latest}`) and add the `deploy` job and `workflow_dispatch`/`paths-ignore` triggers in `.github/workflows/ci.yml`.
  - **Scope & acceptance criteria:**
    - Update `compose.yaml` line 5 to `image: ghcr.io/${GHCR_IMAGE:-impatient0/wishlist}:${IMAGE_TAG:-latest}`.
    - Update `.github/workflows/ci.yml` per [ADR 0008](adr/0008-automated-ssh-deployment.md):
      add `paths-ignore` for `docs/`, `AGENTS.md`, and `README.md` on `push`, add `workflow_dispatch` with `image_tag` input (default `latest`), skip `test`/`frontend`/`build-and-push` on `workflow_dispatch`, output the built `sha-<shortsha>` tag from `build-and-push`, and add the `deploy` job (`environment: production`, `concurrency: { group: production-deploy, cancel-in-progress: false }`, native OpenSSH with `BatchMode=yes`, `StrictHostKeyChecking=yes`, pinned `DEPLOY_KNOWN_HOSTS`, strict tag regex check, zero hardcoded hostnames/IPs/secrets).
    - Create `wishlist-deploy.sh` under `scripts/` (`chmod +x`) implementing the forced-command deploy, online SQLite backup + retention pruning, `/health` polling, automatic rollback to previous image tag with backup-path warning, and non-zero exit on failure per [ADR 0008](adr/0008-automated-ssh-deployment.md).
    - Update `tests/deployment.test.ts` to assert the new `compose.yaml` and `.github/workflows/ci.yml` contracts, verify zero hardcoded IPs/credentials across all deployment files including the new script, run `bash -n` syntax validation, and execute deterministic stubbed-binary tests for invalid tag rejection, happy-path deploy + backup + `.last-deployed-tag`, pull failure abort, and healthcheck failure rollback.
  - **Verification:**
    `npm run typecheck && npm test` (and `bash -n scripts/wishlist-deploy.sh`).
  - **Post-merge operator step (Wave 2, Gear 1):**
    Install the script on the VPS at `/usr/local/bin/wishlist-deploy`, add the forced-command key to `authorized_keys`, populate GitHub `production` Environment secrets, and run a live deploy + rollback smoke check.

## Ready, unblocked
<!-- Clear scope, identified Core files, and unambiguous acceptance criteria (Open Decisions = 0); can be picked up by a Worker subagent at any time without human input. -->

- None currently queued.

## Gated on an in-flight milestone
<!-- Clear scope, but blocked until a named feature or refactor lands; must state the exact unblocking condition. -->

- None currently gated.

## Needs a decision
<!-- Blocked on an explicit product, UX, or architectural question; must state the concrete question to ask the user. -->

- None currently awaiting a decision.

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
