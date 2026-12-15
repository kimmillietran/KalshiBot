#!/usr/bin/env bash
# Shared helpers for KalshiBot worktree / concurrent-agent isolation.
# Sourced by assign, pre-commit guard, preflight, ownership, and bootstrap.
# shellcheck disable=SC2034

set -euo pipefail

wt_fail() {
  echo ""
  echo "❌ $1" >&2
  echo "" >&2
  exit 1
}

wt_warn() {
  echo "⚠️  $1" >&2
}

# Resolve absolute repo root of the current checkout (worktree or primary).
wt_toplevel() {
  git rev-parse --show-toplevel
}

wt_git_dir() {
  git rev-parse --git-dir
}

wt_git_common_dir() {
  git rev-parse --git-common-dir
}

wt_current_branch() {
  git branch --show-current
}

wt_assignment_file() {
  echo "$(wt_toplevel)/.worktree-branch"
}

wt_ownership_file() {
  echo "$(wt_toplevel)/.worktree-owner"
}

wt_lock_dir() {
  # Per-checkout lock (not shared via common git dir).
  echo "$(wt_toplevel)/.worktree-agent.lock"
}

# Map absolute path → role. Milestone-dedicated checkouts like
# kalshi-builder1-pr147 / kalshi-builder1-isolation share the builderN role
# family but keep a distinct absolute root.
wt_role_for_path() {
  local path="$1"
  case "$path" in
    *kalshi-builder1*) echo "builder1" ;;
    *kalshi-builder2*) echo "builder2" ;;
    *kalshi-builder3*) echo "builder3" ;;
    *kalshi-builder4*) echo "builder4" ;;
    *kalshi-review*) echo "review" ;;
    */KalshiBot) echo "primary" ;;
    *KalshiBot)
      # Primary only when the path ends at KalshiBot (not a nested name).
      if [[ "$(basename "$path")" == "KalshiBot" ]]; then
        echo "primary"
      else
        echo "unknown"
      fi
      ;;
    *) echo "unknown" ;;
  esac
}

wt_path_allowed_for_assign() {
  local path="$1"
  case "$path" in
    *kalshi-builder1*|*kalshi-builder2*|*kalshi-builder3*|*kalshi-builder4*|*kalshi-review*)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

wt_branch_allowed_for_role() {
  local role="$1"
  local name="$2"
  case "$role" in
    builder1|builder2|builder3|builder4)
      [[ "$name" == feature/* ]]
      ;;
    review)
      [[ "$name" == review/* || "$name" == fix/* ]]
      ;;
    *)
      return 1
      ;;
  esac
}

wt_read_assigned_branch() {
  local f
  f="$(wt_assignment_file)"
  if [[ ! -f "$f" ]]; then
    echo ""
    return 0
  fi
  tr -d '[:space:]' < "$f"
}

wt_read_owner() {
  local f
  f="$(wt_ownership_file)"
  if [[ ! -f "$f" ]]; then
    echo ""
    return 0
  fi
  # Format: agent_id|pid|started_iso|branch|host|heartbeat_epoch
  head -n 1 "$f" | tr -d '\r'
}

# Ownership is agent-id based. npm-invoked acquire exits immediately, so PID
# liveness alone is useless. Live = heartbeat within TTL (default 12h).
# Conservative: missing/invalid heartbeat ⇒ still live until TTL from started
# cannot be parsed, then require explicit release --force-stale.
wt_owner_stale_seconds() {
  echo "${KALSHI_OWNER_STALE_SECONDS:-43200}"
}

wt_owner_is_live() {
  local owner_line="$1"
  [[ -n "$owner_line" ]] || return 1
  local heartbeat started_epoch now ttl
  heartbeat="$(echo "$owner_line" | awk -F'|' '{print $6}')"
  now="$(date +%s)"
  ttl="$(wt_owner_stale_seconds)"
  if [[ "$heartbeat" =~ ^[0-9]+$ ]]; then
    if (( now - heartbeat <= ttl )); then
      return 0
    fi
    return 1
  fi
  # Legacy lines without heartbeat: treat as live (fail-closed) unless
  # KALSHI_OWNER_FORCE_STALE=1.
  if [[ "${KALSHI_OWNER_FORCE_STALE:-0}" == "1" ]]; then
    return 1
  fi
  return 0
}

# Parse `git worktree list --porcelain` (safe with spaces in paths).
# Prints: path<TAB>branch (branch empty when detached).
wt_worktree_entries() {
  local dir="${1:-.}"
  git -C "$dir" worktree list --porcelain | awk '
    BEGIN { path=""; branch="" }
    /^worktree / { if (path != "") print path "\t" branch; path=substr($0, 10); branch="" }
    # "branch refs/heads/" is 18 chars; name starts at awk index 19 (1-based).
    /^branch refs\/heads\// { branch=substr($0, 19) }
    /^detached/ { branch="" }
    END { if (path != "") print path "\t" branch }
  '
}

wt_branch_checked_out_elsewhere() {
  local branch="$1"
  local top="$2"
  local dir="${3:-.}"
  local wt_path wt_branch top_p
  # `$top` may be a planned bootstrap path that does not exist yet.
  if [[ -d "$top" ]]; then
    top_p="$(cd "$top" && pwd -P)"
  else
    top_p="$top"
  fi
  while IFS=$'\t' read -r wt_path wt_branch; do
    [[ -n "$wt_path" ]] || continue
    local wt_p
    if [[ -d "$wt_path" ]]; then
      wt_p="$(cd "$wt_path" && pwd -P)"
    else
      wt_p="$wt_path"
    fi
    if [[ -n "$wt_branch" && "$wt_branch" == "$branch" && "$wt_p" != "$top_p" ]]; then
      echo "$wt_path"
      return 0
    fi
  done < <(wt_worktree_entries "$dir")
  return 1
}

# Shared-stash warning (linked worktrees share stash via common git dir).
wt_warn_shared_stash() {
  local common top
  top="$(wt_toplevel)"
  common="$(cd "$top" && wt_git_common_dir)"
  common="$(cd "$top" && cd "$common" && pwd -P)"
  local expected_primary
  expected_primary="$(cd "$top" && cd "$(git rev-parse --git-common-dir)/.." && pwd -P 2>/dev/null || true)"
  if [[ -n "$common" ]]; then
    wt_warn "Linked worktrees share one stash namespace via git-common-dir ($common). Do not git stash/pop across concurrent agents — use patch backups under the agent store instead."
  fi
}
