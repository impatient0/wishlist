#!/usr/bin/env bash
# Forced-command host deploy, online SQLite backup, healthcheck, and rollback script.
# Governed by docs/adr/0008-automated-ssh-deployment.md.
# Installed manually by the operator at /usr/local/bin/wishlist-deploy.
set -euo pipefail

TAG_REGEX='^(latest|sha-[0-9a-f]{7,40})$'

DEPLOY_DIR="${WISHLIST_DEPLOY_DIR:-/opt/wishlist}"
SERVICE="${WISHLIST_SERVICE:-wishlist}"
HEALTH_TIMEOUT="${WISHLIST_HEALTH_TIMEOUT:-45}"
BACKUP_KEEP="${WISHLIST_BACKUP_KEEP:-5}"

trim_whitespace() {
  local value="$1"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}

raw_tag="${SSH_ORIGINAL_COMMAND-${1-}}"
target_tag="$(trim_whitespace "$raw_tag")"

if [[ ! "$target_tag" =~ $TAG_REGEX ]]; then
  echo "Error: invalid image tag; expected 'latest' or 'sha-<hex>' (7-40 chars)" >&2
  exit 1
fi

if [[ ! "$HEALTH_TIMEOUT" =~ ^[0-9]+$ ]] || (( HEALTH_TIMEOUT < 1 )); then
  echo "Error: invalid WISHLIST_HEALTH_TIMEOUT '${HEALTH_TIMEOUT}'; expected positive integer" >&2
  exit 1
fi

if [[ ! "$BACKUP_KEEP" =~ ^[0-9]+$ ]] || (( BACKUP_KEEP < 1 )); then
  echo "Error: invalid WISHLIST_BACKUP_KEEP '${BACKUP_KEEP}'; expected positive integer" >&2
  exit 1
fi

read_app_port() {
  local env_file="$1"
  local port="3001"
  if [[ -f "$env_file" ]]; then
    local line value
    while IFS= read -r line || [[ -n "$line" ]]; do
      if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?APP_PORT[[:space:]]*=[[:space:]]*(.*)$ ]]; then
        value="${BASH_REMATCH[2]}"
        value="$(trim_whitespace "$value")"
        if [[ "$value" =~ ^\"([^\"]*)\"$ ]] || [[ "$value" =~ ^\'([^\']*)\'$ ]]; then
          value="${BASH_REMATCH[1]}"
        fi
        if [[ -n "$value" ]]; then
          port="$value"
        fi
      fi
    done < "$env_file"
  fi
  if [[ ! "$port" =~ ^[0-9]+$ ]] || (( port < 1 || port > 65535 )); then
    echo "Error: invalid APP_PORT '${port}' in ${env_file}" >&2
    exit 1
  fi
  printf '%s' "$port"
}

get_container_id() {
  docker compose ps -q "$SERVICE" 2>/dev/null || true
}

is_container_running() {
  local cid
  cid="$(get_container_id)"
  if [[ -z "$cid" ]]; then
    return 1
  fi
  local running
  running="$(docker inspect -f '{{.State.Running}}' "$cid" 2>/dev/null || true)"
  [[ "$running" == "true" ]]
}

get_running_tag() {
  local cid="$1"
  local image tag
  image="$(docker inspect -f '{{.Config.Image}}' "$cid" 2>/dev/null || true)"
  if [[ -n "$image" && "$image" == *:* ]]; then
    tag="${image##*:}"
    if [[ "$tag" =~ $TAG_REGEX ]]; then
      printf '%s' "$tag"
      return 0
    fi
  fi
  return 1
}

read_last_deployed_tag() {
  local tag_file="$1"
  if [[ ! -f "$tag_file" ]]; then
    return 1
  fi
  local candidate
  candidate="$(trim_whitespace "$(<"$tag_file")")"
  if [[ "$candidate" =~ $TAG_REGEX ]]; then
    printf '%s' "$candidate"
    return 0
  fi
  return 1
}

prune_backups() {
  local backup_dir="$1"
  local keep="$2"
  [[ -d "$backup_dir" ]] || return 0
  local -a backups=()
  local path
  while IFS= read -r path; do
    backups+=("$path")
  done < <(find "$backup_dir" -maxdepth 1 -type f -name 'pre-deploy-*.db' | LC_ALL=C sort)
  local total="${#backups[@]}"
  if (( total <= keep )); then
    return 0
  fi
  local to_remove=$(( total - keep ))
  local i
  for (( i = 0; i < to_remove; i++ )); do
    rm -f -- "${backups[i]}"
  done
}

wait_for_health() {
  local url="$1"
  local timeout_secs="$2"
  local deadline=$(( SECONDS + timeout_secs ))

  while true; do
    if ! is_container_running; then
      echo "Error: container '${SERVICE}' is not running." >&2
      return 1
    fi
    if curl -fsS --max-time 5 "$url" >/dev/null 2>&1; then
      return 0
    fi
    if (( SECONDS >= deadline )); then
      echo "Error: health check timed out after ${timeout_secs}s (${url})." >&2
      return 1
    fi
    sleep 1
  done
}

cd "$DEPLOY_DIR"

app_port="$(read_app_port "$DEPLOY_DIR/.env")"
health_url="http://127.0.0.1:${app_port}/health"
last_tag_file="${DEPLOY_DIR}/.last-deployed-tag"
backup_dir="${DEPLOY_DIR}/data/backups"

# Capture the currently running container and previous tag before any swap.
previous_tag=""
was_running=false
container_id="$(get_container_id)"
if [[ -n "$container_id" ]]; then
  running_state="$(docker inspect -f '{{.State.Running}}' "$container_id" 2>/dev/null || true)"
  if [[ "$running_state" == "true" ]]; then
    was_running=true
    previous_tag="$(get_running_tag "$container_id" || true)"
  fi
fi

if [[ -z "$previous_tag" ]]; then
  previous_tag="$(read_last_deployed_tag "$last_tag_file" || true)"
fi

# Take an online WAL-safe SQLite backup inside the running container before upgrading.
backup_host_path=""
if [[ "$was_running" == true && -f "$DEPLOY_DIR/data/wishlist.db" ]]; then
  timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
  backup_filename="pre-deploy-${timestamp}.db"
  backup_container_path="/app/data/backups/${backup_filename}"
  backup_host_path="${backup_dir}/${backup_filename}"
  echo "Creating online SQLite backup at ${backup_host_path}..."
  # Uses better-sqlite3 db.backup() inside the container so no host sqlite3 binary is required (ADR 0008).
  docker compose exec -T "$SERVICE" node --input-type=module -e "
import fs from 'node:fs';
import Database from 'better-sqlite3';
fs.mkdirSync('/app/data/backups', { recursive: true });
const db = new Database('/app/data/wishlist.db', { readonly: true, fileMustExist: true });
try {
  await db.backup(process.argv[1]);
} finally {
  db.close();
}
" "$backup_container_path"
  prune_backups "$backup_dir" "$BACKUP_KEEP"
fi

echo "Pulling image for tag ${target_tag}..."
if ! IMAGE_TAG="$target_tag" docker compose pull; then
  echo "Error: docker compose pull failed for tag ${target_tag}; running container left untouched." >&2
  exit 1
fi

echo "Recreating ${SERVICE} with tag ${target_tag}..."
deploy_failed=false
if ! IMAGE_TAG="$target_tag" docker compose up -d --remove-orphans; then
  echo "Error: docker compose up failed for tag ${target_tag}." >&2
  deploy_failed=true
elif ! wait_for_health "$health_url" "$HEALTH_TIMEOUT"; then
  deploy_failed=true
fi

if [[ "$deploy_failed" == true ]]; then
  echo "--- Last 50 lines of ${SERVICE} logs ---" >&2
  docker compose logs --tail=50 "$SERVICE" >&2 || true
  echo "--- End of ${SERVICE} logs ---" >&2

  if [[ -n "$previous_tag" && "$previous_tag" != "$target_tag" ]]; then
    echo "Rolling back ${SERVICE} to previous tag ${previous_tag}..." >&2
    if IMAGE_TAG="$previous_tag" docker compose up -d --remove-orphans && wait_for_health "$health_url" "$HEALTH_TIMEOUT"; then
      echo "Rollback to ${previous_tag} succeeded and passed /health." >&2
    else
      echo "Error: rollback to ${previous_tag} failed or did not become healthy." >&2
    fi
  elif [[ -n "$previous_tag" ]]; then
    echo "Previous tag matches failed target tag (${previous_tag}); skipping rollback restart." >&2
  else
    echo "Warning: no previous image tag recorded; automatic rollback skipped." >&2
  fi

  if [[ -n "$backup_host_path" ]]; then
    echo "Warning: a forward-only startup migration may have run before failure. Live wishlist.db was NOT overwritten. Pre-deploy SQLite backup: ${backup_host_path}" >&2
  fi
  exit 1
fi

tmp_tag_file="$(mktemp "${DEPLOY_DIR}/.last-deployed-tag.XXXXXX")"
printf '%s\n' "$target_tag" > "$tmp_tag_file"
mv -f -- "$tmp_tag_file" "$last_tag_file"

echo "Deploy of ${SERVICE} with tag ${target_tag} succeeded."
