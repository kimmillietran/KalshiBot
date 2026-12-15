#!/usr/bin/env bash
# Fail-closed concurrent-agent preflight. Run before edits, commits, rebases,
# merges, and pushes. Extends (does not replace) pre-commit-worktree-guard.sh.
#
# Usage:
#   npm run worktree:preflight
#   npm run worktree:preflight -- --expect-branch feature/foo --expect-root /abs/path
#   npm run worktree:preflight -- --require-owner
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/worktree-common.sh
source "$SCRIPT_DIR/lib/worktree-common.sh"

EXPECT_BRANCH=""
EXPECT_ROOT=""
REQUIRE_OWNER=0
OPERATION="edit"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --expect-branch)
      EXPECT_BRANCH="${2:-}"
      shift 2
      ;;
    --expect-root)
      EXPECT_ROOT="${2:-}"
      shift 2
      ;;
    --require-owner)
      REQUIRE_OWNER=1
      shift
      ;;
    --operation)
      OPERATION="${2:-edit}"
      shift 2
      ;;
    -h|--help)
      sed -n '1,20p' "$0"
      exit 0
      ;;
    *)
      wt_fail "Unknown argument: $1"
      ;;
  esac
done

top="$(wt_toplevel)"
pwd_now="$(pwd -P)"
top_p="$(cd "$top" && pwd -P)"
branch="$(wt_current_branch)"
role="$(wt_role_for_path "$top_p")"
git_dir="$(cd "$top" && wt_git_dir)"
git_common="$(cd "$top" && wt_git_common_dir)"
assigned="$(wt_read_assigned_branch)"
owner_line="$(wt_read_owner)"

echo "🔍 Worktree preflight ($OPERATION)"
echo "   toplevel: $top_p"
echo "   pwd:      $pwd_now"
echo "   branch:   ${branch:-"(detached)"}"
echo "   assigned: ${assigned:-"(none)"}"
echo "   role:     $role"
echo "   git-dir:  $git_dir"
echo "   common:   $git_common"

# 1) Must be inside the checkout we claim to be using.
case "$pwd_now" in
  "$top_p"|"$top_p"/*) ;;
  *)
    wt_fail "pwd is outside git toplevel.
  pwd:      $pwd_now
  toplevel: $top_p
Aborting — refuse to edit a possibly shared or wrong checkout."
    ;;
esac

# 2) Optional expected root (agent bootstrap / prompt).
if [[ -n "$EXPECT_ROOT" ]]; then
  expect_p="$(cd "$EXPECT_ROOT" && pwd -P)"
  if [[ "$top_p" != "$expect_p" ]]; then
    wt_fail "Repository root mismatch.
  expected: $expect_p
  actual:   $top_p
Do not switch into another agent's checkout."
  fi
fi

# 3) Role / primary protections.
if [[ "$role" == "primary" ]]; then
  wt_fail "Primary KalshiBot checkout is read-only for feature work. Use a dedicated builder worktree."
fi
if [[ "$role" == "unknown" ]]; then
  wt_fail "Checkout path is not a recognized builder/review worktree:
  $top_p
Use kalshi-builder1..4 (or kalshi-builderN-<slug>), or kalshi-review."
fi

# 4) Branch present and matches assignment.
if [[ -z "$branch" ]]; then
  wt_fail "Detached HEAD. Check out the assigned feature/review branch in this worktree only."
fi
if [[ "$branch" == "main" ]]; then
  wt_fail "main is reserved for the primary worktree. Do not develop on main here."
fi
if [[ "$branch" == merge/* ]]; then
  wt_fail "merge/* branches are forbidden for agent development."
fi
if ! wt_branch_allowed_for_role "$role" "$branch"; then
  wt_fail "Branch '$branch' is not allowed for role '$role'."
fi
if [[ -z "$assigned" ]]; then
  wt_fail "Missing .worktree-branch. Run: npm run worktree:assign -- $branch"
fi
if [[ "$branch" != "$assigned" ]]; then
  wt_fail "Branch/assignment mismatch (fail-closed; no auto-checkout).
  assigned: $assigned
  current:  $branch
Stay in this worktree and check out the assigned branch only if you exclusively own it,
or move to the worktree that already holds that branch."
fi

# 5) Optional expected branch.
if [[ -n "$EXPECT_BRANCH" && "$branch" != "$EXPECT_BRANCH" ]]; then
  wt_fail "Expected branch '$EXPECT_BRANCH' but found '$branch'."
fi

# 6) Branch must not also be checked out elsewhere (git usually enforces; double-check).
elsewhere="$(wt_branch_checked_out_elsewhere "$branch" "$top_p" || true)"
if [[ -n "$elsewhere" ]]; then
  wt_fail "Branch '$branch' is also checked out at:
  $elsewhere
Two agents must not share one branch checkout."
fi

# 7) git-dir must belong to this worktree (not accidentally the primary bare path alone).
case "$git_dir" in
  *.git/worktrees/*|*/.git/worktrees/*) ;;
  *.git)
    # Primary-style git dir — only ok for primary role (already rejected).
    wt_fail "git-dir looks like a primary repo checkout ($git_dir). Use a linked worktree."
    ;;
esac

# 8) Ownership.
if [[ -n "$owner_line" ]]; then
  owner_id="$(echo "$owner_line" | awk -F'|' '{print $1}')"
  owner_pid="$(echo "$owner_line" | awk -F'|' '{print $2}')"
  owner_branch="$(echo "$owner_line" | awk -F'|' '{print $4}')"
  if wt_owner_is_live "$owner_line"; then
    self_id="${KALSHI_AGENT_ID:-}"
    if [[ -n "$self_id" && "$self_id" == "$owner_id" ]]; then
      echo "   owner:    $owner_id (self)"
      # Refresh heartbeat when the rightful owner preflights.
      bash "$SCRIPT_DIR/agent-own.sh" heartbeat >/dev/null || true
    else
      wt_fail "Checkout owned by another live agent.
  owner:  $owner_line
  Set KALSHI_AGENT_ID to your id after acquiring ownership with:
    npm run worktree:own -- acquire
Or use a different dedicated worktree. Do not auto-checkout here."
    fi
  else
    wt_warn "Ownership heartbeat expired (stale). Not auto-clearing.
  owner: $owner_line
  Clear explicitly: npm run worktree:own -- release --force-stale"
    if [[ "$REQUIRE_OWNER" -eq 1 ]]; then
      wt_fail "Stale ownership with --require-owner. Re-acquire after force-stale release."
    fi
  fi
elif [[ "$REQUIRE_OWNER" -eq 1 ]]; then
  wt_fail "No .worktree-owner and --require-owner was set.
  npm run worktree:own -- acquire"
fi

wt_warn_shared_stash

# 9) Destructive ops: extra caution.
case "$OPERATION" in
  rebase|merge|push|reset)
    echo "   operation: $OPERATION (high-impact)"
    if [[ -n "$(git status --porcelain 2>/dev/null || true)" ]]; then
      wt_warn "Working tree is dirty before $OPERATION — ensure changes belong to this agent."
    fi
    ;;
esac

echo "✅ Preflight passed ($role @ $branch)"
echo "   root=$top_p"
