---
description: Automated SSH deployment from GitHub Actions using a production Environment, forced-command SSH restriction, immutable SHA tags, pre-deploy SQLite backups, and healthcheck rollback.
---

# ADR 0008: Automated SSH Deployment and Rollback Pipeline

## Status

Accepted.

## Context

[ADR 0002](0002-stack-and-module-architecture.md) established GitHub Actions CI that tests the application and pushes `linux/amd64` container images to GitHub Container Registry (`ghcr.io`), keeping heavy builds off the 1-vCPU, 0-swap VPS.
Deploying a newly published image previously required manual SSH commands on the VPS.
Because the target VPS also hosts unrelated production services behind a host Caddy reverse proxy, automating deployment from GitHub Actions must minimize SSH blast radius, keep all host identifiers and credentials out of this public repository, avoid restarting production on documentation-only commits, and handle forward-only SQLite startup migrations ([ADR 0002](0002-stack-and-module-architecture.md)) safely during failure recovery.

## Decision

### Trigger, Gating, and Workflow Structure

- Extend `.github/workflows/ci.yml` rather than splitting deployment into a separate `workflow_run` workflow.
- On `push` to `main`, ignore documentation-only changes via `paths-ignore` covering all files under `docs/` plus `AGENTS.md` and `README.md` so `/ground`, `/doc-audit`, and `/wrap-up` commits do not rebuild images or restart production;
  `pull_request` continues running verification jobs without `paths-ignore`:

  ```yaml
  paths-ignore:
    - 'docs/**'
    - 'AGENTS.md'
    - 'README.md'
  ```
- Support `workflow_dispatch` on `main` with an `image_tag` input (defaulting to `latest`) to allow manual re-deploys or rollbacks to an already-published GHCR tag without re-running `test`, `frontend`, or `build-and-push`.
- Gate automatic deployment on `needs: [build-and-push]` (which itself depends on `[test, frontend]`), emitting the exact `sha-<shortsha>` tag from `build-and-push` outputs.
- Run the `deploy` job in a GitHub `production` Environment with `concurrency: { group: production-deploy, cancel-in-progress: false }` so concurrent pushes queue serially and never cancel an in-flight container swap.

### SSH Privilege Boundary and Config Layering

- Use native OpenSSH (`ssh`) on the runner rather than a third-party SSH action.
- Validate the target tag strictly against `^(latest|sha-[0-9a-f]{7,40})$` on both the runner and the VPS before executing any Docker command.
- Keep all target host details and credentials strictly in GitHub `production` Environment secrets (`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, optional `DEPLOY_PORT` defaulting to `22`);
  never commit hostnames, IP addresses, SSH aliases, or private paths into the repository.
- Enforce `BatchMode=yes` and `StrictHostKeyChecking=yes` against the pinned `DEPLOY_KNOWN_HOSTS`.
- Restrict the dedicated deploy SSH key on the VPS via `authorized_keys` (`restrict,command="/usr/local/bin/wishlist-deploy"`), passing only the target image tag through `SSH_ORIGINAL_COMMAND`.
- Keep the host `compose.yaml` and `.env` (`0600`) operator-managed on the VPS so a compromised CI secret cannot modify bind mounts, ports, volumes, Caddy config, or sibling services.

### Image Pinning, Backup, and Rollback Contract

- Parameterize `compose.yaml` to reference `ghcr.io/${GHCR_IMAGE:-impatient0/wishlist}:${IMAGE_TAG:-latest}` (preserving `:latest` as the default for manual runs while allowing immutable `sha-<shortsha>` deploys).
- Ship a versioned, generic host deploy script under `scripts/` (`wishlist-deploy.sh`, installed manually by the operator to `/usr/local/bin/wishlist-deploy`) that accepts no arbitrary shell arguments beyond a validated image tag and supports environment overrides (`WISHLIST_DEPLOY_DIR`, `WISHLIST_SERVICE`, `WISHLIST_HEALTH_TIMEOUT`, `WISHLIST_BACKUP_KEEP`) for deterministic local testing.
- Deploy sequence inside the host script:
  1. Validate the requested tag from `SSH_ORIGINAL_COMMAND` (or `$1` for local CLI/test invocation).
  2. Capture the previously running image tag from the active container (falling back to `.last-deployed-tag` in the deploy directory).
  3. When a container is running and `data/wishlist.db` exists, create an online SQLite backup via `better-sqlite3` `db.backup()` inside the running container under `/app/data/backups/pre-deploy-<timestamp>.db` (safe under WAL mode without requiring a host `sqlite3` binary) and prune backups beyond `WISHLIST_BACKUP_KEEP` (default `5`).
  4. Pull the target image via `IMAGE_TAG="$TARGET_TAG" docker compose pull`;
     abort immediately without touching the running container if the pull fails.
  5. Recreate the container via `IMAGE_TAG="$TARGET_TAG" docker compose up -d --remove-orphans`.
  6. Poll loopback `GET /health` (`http://127.0.0.1:${APP_PORT:-3001}/health`) while checking the container stays running, up to `WISHLIST_HEALTH_TIMEOUT` seconds (default `45`).
  7. On success, record `TARGET_TAG` in `.last-deployed-tag` and exit `0`.
  8. On failure, emit the last 50 lines of container logs to stderr, automatically roll back to the previous image tag (if recorded) and verify its `/health` check, print a clear warning with the pre-deploy SQLite backup path in case a forward-only startup migration ran before failure (never silently overwriting live `wishlist.db`), and exit non-zero so CI marks the deployment failed.

## Rejected Alternatives

- **Keep CI push-only to GHCR (manual SSH deploy) or `workflow_dispatch`-only:**
  Rejected to eliminate routine manual SSH steps on every `main` release while retaining `workflow_dispatch` for targeted rollbacks.
- **Unrestricted SSH shell execution from GitHub Actions (`root` or `docker`-group shell):**
  Rejected because `docker`-group shell access is root-equivalent on a shared multi-service VPS;
  an `authorized_keys` forced command confines a leaked deploy key to pulling and restarting only the wishlist service with a validated tag.
- **Deploy mutable `:latest` without automated rollback:**
  Rejected because mutable tags make deterministic rollback ambiguous once `:latest` is overwritten on GHCR.
- **Separate `deploy.yml` triggered by `workflow_run`:**
  Rejected to keep the CI-to-CD pipeline in a single auditable workflow while handling `workflow_dispatch` rollbacks cleanly via job conditions.

## Consequences

- `compose.yaml` and `.github/workflows/ci.yml` updates are explicitly authorized under `.rig/rules/contract-change-gate.md` (Category 5: deployment descriptors) for Gear 2 implementation.
- Changing deployment script behavior requires updating both the versioned script in `scripts/` and the operator-installed copy at `/usr/local/bin/wishlist-deploy` on the VPS.
- Initial provisioning of the GitHub `production` Environment secrets, VPS `authorized_keys` entry, and live deploy/rollback smoke test remain a Gear 1 operator step after the code slice merges.
