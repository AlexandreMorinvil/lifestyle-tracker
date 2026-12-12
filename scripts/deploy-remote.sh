#!/usr/bin/env bash
# Deploys one commit on the server. .github/workflows/deploy.yml sends this script over SSH:
#
#   ssh user@host 'bash -s -- <full commit sha>' < scripts/deploy-remote.sh
#
# 1. backs up the database (with the backup script of the version being replaced, when it has one),
# 2. checks out exactly <sha>, detached, so the server runs the commit CI tested,
# 3. restarts the service and waits up to 30 seconds for /api/v1/health to report the new version.
# Any failure exits non-zero, which fails the workflow. Lines starting with "deploy-result:" feed the job summary.
#
# Settings (environment variables on the server, all optional):
#   APP_DIR (~/lifestyle-assistant)  SERVICE (lifestyle-assistant)  KEEP_DEPLOY_BACKUPS (10)
#   HEALTH_URL (default: built from the PORT and HOST in the service's unit file)
set -Eeuo pipefail

main() {
  local sha="${1:-}"
  if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    echo "Usage: deploy-remote.sh <full 40-character commit sha>, got: '$sha'" >&2
    return 2
  fi

  local app_dir="${APP_DIR:-$HOME/lifestyle-assistant}"
  local service="${SERVICE:-lifestyle-assistant}"
  local keep="${KEEP_DEPLOY_BACKUPS:-10}"
  cd "$app_dir"

  local previous
  previous="$(git rev-parse HEAD)"
  echo "Deploying ${sha} (currently ${previous})"
  git fetch --quiet --tags origin
  git cat-file -e "${sha}^{commit}"

  # 1. Back up the database while the current version still runs. VACUUM INTO gives a consistent copy.
  local backup_dir="data/backups"
  if [[ -f scripts/backup-db.mjs ]]; then
    local stamp backup
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    backup="${backup_dir}/pre-deploy-${stamp}-${sha:0:12}.db"
    node scripts/backup-db.mjs "$backup"
    [[ -f "$backup" ]] && echo "deploy-result: backup=${backup}"
    # Keep the newest $keep pre-deploy copies (names sort by date).
    if [[ -d "$backup_dir" ]]; then
      find "$backup_dir" -maxdepth 1 -name 'pre-deploy-*.db' | sort | head -n "-${keep}" | xargs -r rm --
    fi
  else
    echo "No database backup: the version being replaced has no scripts/backup-db.mjs."
  fi

  # 2. Check out the tested commit.
  git checkout --quiet --detach "$sha"
  local version
  version="$(node -p "require('./package.json').version")"

  # 3. Restart and wait for the health check.
  sudo systemctl restart "$service"
  local url="${HEALTH_URL:-$(health_url_from_unit "$service")}"
  local body="" started=$SECONDS
  while ((SECONDS - started < 30)); do
    if body="$(curl -fsS --max-time 2 "$url" 2>/dev/null)"; then break; fi
    body=""
    sleep 1
  done
  if [[ -z "$body" ]]; then
    echo "Health check failed: no answer from ${url} within 30 seconds." >&2
    systemctl status "$service" --no-pager --lines 20 >&2 || true
    echo "To roll back: see docs/deployment.md, section 6, Rollback (previous commit: ${previous})." >&2
    return 1
  fi
  if [[ "$body" != *"\"version\":\"${version}\""* ]]; then
    echo "Health check failed: expected version ${version}, got: ${body}" >&2
    return 1
  fi

  echo "Health check passed after $((SECONDS - started))s: ${body}"
  echo "deploy-result: version=${version}"
  echo "deploy-result: sha=${sha}"
  echo "deploy-result: previous=${previous}"
}

# PORT and HOST from the unit's Environment= lines; never prints the rest (it may hold API_TOKEN).
health_url_from_unit() {
  local env port host
  env="$(systemctl show "$1" --property=Environment --value 2>/dev/null || true)"
  port="$(grep -oE '(^| )PORT=[0-9]+' <<<"$env" | tail -n 1 | cut -d= -f2 || true)"
  host="$(grep -oE '(^| )HOST=[^ ]+' <<<"$env" | tail -n 1 | cut -d= -f2 || true)"
  case "$host" in
    '' | 0.0.0.0 | localhost) host=127.0.0.1 ;;
    :: | '[::]') host='[::1]' ;;
    *:*) host="[${host}]" ;;
  esac
  echo "http://${host}:${port:-4321}/api/v1/health"
}

# Commands inside main must not read the rest of this script from stdin.
main "$@" </dev/null
