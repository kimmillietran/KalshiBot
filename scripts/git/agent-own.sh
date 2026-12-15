#!/usr/bin/env bash
# Atomic ownership lock for a KalshiBot worktree checkout.
# Usage:
#   KALSHI_AGENT_ID=my-agent npm run worktree:own -- acquire
#   npm run worktree:own -- status
#   npm run worktree:own -- release
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/worktree-common.sh
source "$SCRIPT_DIR/lib/worktree-common.sh"

cmd="${1:-status}"
top="$(wt_toplevel)"
owner_file="$(wt_ownership_file)"
lock_dir="$(wt_lock_dir)"
branch="$(wt_current_branch)"
agent_id="${KALSHI_AGENT_ID:-}"
host="$(hostname -s 2>/dev/null || hostname)"

acquire_lock() {
  # mkdir is atomic on POSIX filesystems.
  if mkdir "$lock_dir" 2>/dev/null; then
    echo "$$" > "$lock_dir/pid"
    return 0
  fi
  local existing_pid=""
  if [[ -f "$lock_dir/pid" ]]; then
    existing_pid="$(tr -d '[:space:]' < "$lock_dir/pid")"
  fi
  if [[ -n "$existing_pid" ]] && kill -0 "$existing_pid" 2>/dev/null; then
    wt_fail "Could not acquire .worktree-agent.lock (held by live pid $existing_pid)."
  fi
  wt_warn "Removing stale lock dir $lock_dir (pid ${existing_pid:-unknown} dead)."
  rm -rf "$lock_dir"
  mkdir "$lock_dir"
  echo "$$" > "$lock_dir/pid"
}

release_lock() {
  rm -rf "$lock_dir"
}

case "$cmd" in
  acquire)
    if [[ -z "$agent_id" ]]; then
      # Prefer Cursor conversation id when present; else stable local fallback.
      agent_id="${CURSOR_CONVERSATION_ID:-${AGENT_ID:-local-$(whoami)-$$}}"
      export KALSHI_AGENT_ID="$agent_id"
      wt_warn "KALSHI_AGENT_ID unset; using $agent_id"
    fi
    if [[ -z "$branch" ]]; then
      wt_fail "Detached HEAD — refuse ownership acquire."
    fi
    acquire_lock
    existing="$(wt_read_owner)"
    if [[ -n "$existing" ]] && wt_owner_is_live "$existing"; then
      existing_id="$(echo "$existing" | awk -F'|' '{print $1}')"
      if [[ "$existing_id" != "$agent_id" ]]; then
        release_lock
        wt_fail "Checkout already owned by live agent:
  $existing"
      fi
    fi
    started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    heartbeat="$(date +%s)"
    printf '%s|%s|%s|%s|%s|%s\n' "$agent_id" "$$" "$started" "$branch" "$host" "$heartbeat" > "$owner_file"
    # Ensure assignment matches.
    if [[ ! -f "$(wt_assignment_file)" ]]; then
      printf '%s\n' "$branch" > "$(wt_assignment_file)"
    fi
    release_lock
    echo "✅ Ownership acquired"
    echo "   agent=$agent_id branch=$branch root=$top heartbeat=$heartbeat"
    echo "   export KALSHI_AGENT_ID=$agent_id"
    echo "   Refresh: npm run worktree:own -- heartbeat"
    ;;
  heartbeat)
    acquire_lock
    existing="$(wt_read_owner)"
    if [[ -z "$existing" ]]; then
      release_lock
      wt_fail "No ownership file — run acquire first."
    fi
    existing_id="$(echo "$existing" | awk -F'|' '{print $1}')"
    if [[ -z "$agent_id" || "$agent_id" != "$existing_id" ]]; then
      release_lock
      wt_fail "KALSHI_AGENT_ID must match owner ($existing_id) to heartbeat."
    fi
    started="$(echo "$existing" | awk -F'|' '{print $3}')"
    host_old="$(echo "$existing" | awk -F'|' '{print $5}')"
    heartbeat="$(date +%s)"
    printf '%s|%s|%s|%s|%s|%s\n' "$existing_id" "$$" "$started" "$branch" "${host_old:-$host}" "$heartbeat" > "$owner_file"
    release_lock
    echo "✅ Heartbeat updated ($heartbeat)"
    ;;
  release)
    force="${2:-}"
    acquire_lock
    existing="$(wt_read_owner)"
    if [[ -z "$existing" ]]; then
      release_lock
      echo "No ownership file."
      exit 0
    fi
    existing_id="$(echo "$existing" | awk -F'|' '{print $1}')"
    if [[ "$force" == "--force-stale" ]]; then
      if wt_owner_is_live "$existing"; then
        release_lock
        wt_fail "Refusing --force-stale: owner is still live (heartbeat within TTL).
  owner: $existing
  Have that agent release, wait for TTL expiry (KALSHI_OWNER_STALE_SECONDS, default 12h),
  or only after confirming abandonment lower TTL for one reclaim:
    KALSHI_OWNER_STALE_SECONDS=0 npm run worktree:own -- release --force-stale"
      fi
      rm -f "$owner_file"
      release_lock
      echo "✅ Ownership force-cleared (stale)"
      exit 0
    fi
    if [[ -n "$agent_id" && "$agent_id" != "$existing_id" ]] && wt_owner_is_live "$existing"; then
      release_lock
      wt_fail "Refusing to release another live agent's ownership ($existing)."
    fi
    if [[ -z "$agent_id" ]] && wt_owner_is_live "$existing"; then
      release_lock
      wt_fail "Set KALSHI_AGENT_ID to the owner id before release while owner is live (or pass --force-stale)."
    fi
    rm -f "$owner_file"
    release_lock
    echo "✅ Ownership released"
    ;;
  status)
    existing="$(wt_read_owner)"
    if [[ -z "$existing" ]]; then
      echo "owner: (none)"
      exit 0
    fi
    if wt_owner_is_live "$existing"; then
      echo "owner: $existing (live)"
    else
      echo "owner: $existing (stale — npm run worktree:own -- release --force-stale)"
    fi
    ;;
  *)
    wt_fail "Usage: agent-own.sh acquire|heartbeat|release [--force-stale]|status"
    ;;
esac
