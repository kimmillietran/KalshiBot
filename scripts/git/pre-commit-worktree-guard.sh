#!/usr/bin/env bash
# Pre-commit worktree guard (existing). Extended to share worktree-common.sh and
# refuse commits when another live agent owns this checkout.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/worktree-common.sh
source "$SCRIPT_DIR/lib/worktree-common.sh"

branch="$(wt_current_branch)"
top="$(wt_toplevel)"
top_p="$(cd "$top" && pwd -P)"
pwd_now="$(pwd -P)"
assignment_file="$(wt_assignment_file)"

# Never allow commits directly to main
if [[ "$branch" == "main" ]]; then
  wt_fail "Direct commits to 'main' are blocked. Create a feature branch in a builder worktree."
fi

# Block integration branches that mix milestones
if [[ "$branch" == merge/* ]]; then
  wt_fail "Commits on merge/* branches are blocked. Use a feature/* branch in one builder worktree."
fi

worktree_role="$(wt_role_for_path "$pwd_now")"
case "$worktree_role" in
  primary)
    wt_fail "Feature commits from the primary worktree are blocked. Use a builder worktree (kalshi-builder1–4 or kalshi-builderN-<slug>)."
    ;;
  unknown)
    wt_fail "Commit blocked outside a builder/reviewer worktree.
Current directory:
   $pwd_now

Use kalshi-builder1..4 (or kalshi-builderN-<slug>), or kalshi-review."
    ;;
esac

if ! wt_branch_allowed_for_role "$worktree_role" "$branch"; then
  if [[ "$worktree_role" == "review" ]]; then
    wt_fail "Review worktree must use review/* or fix/* branches (current: $branch)."
  fi
  wt_fail "Builder worktrees must use feature/* branches (current: $branch)."
fi

if [[ ! -f "$assignment_file" ]]; then
  wt_fail "Missing .worktree-branch in this worktree.

Assign the current milestone branch before committing:
   npm run worktree:assign -- $branch"
fi

assigned_branch="$(wt_read_assigned_branch)"
if [[ -z "$assigned_branch" ]]; then
  wt_fail ".worktree-branch is empty. Run:
   npm run worktree:assign -- feature/your-milestone"
fi

if [[ "$branch" != "$assigned_branch" ]]; then
  wt_fail "Branch/worktree mismatch.
   Worktree assignment: $assigned_branch
   Current branch:      $branch

Fix with (only in THIS exclusive worktree):
   git checkout $assigned_branch
   npm run worktree:assign -- $assigned_branch"
fi

# pwd must be inside toplevel
case "$pwd_now" in
  "$top_p"|"$top_p"/*) ;;
  *)
    wt_fail "pwd outside repository toplevel (pwd=$pwd_now top=$top_p)."
    ;;
esac

elsewhere="$(wt_branch_checked_out_elsewhere "$branch" "$top_p" || true)"
if [[ -n "$elsewhere" ]]; then
  wt_fail "Branch '$branch' is checked out in another worktree:
   $elsewhere

Use that worktree or choose a different branch."
fi

# Live foreign ownership blocks commits.
owner_line="$(wt_read_owner)"
if [[ -n "$owner_line" ]] && wt_owner_is_live "$owner_line"; then
  owner_id="$(echo "$owner_line" | awk -F'|' '{print $1}')"
  self_id="${KALSHI_AGENT_ID:-}"
  if [[ -z "$self_id" || "$self_id" != "$owner_id" ]]; then
    wt_fail "Checkout owned by another live agent — commit blocked.
  owner: $owner_line
  export KALSHI_AGENT_ID=<your-id> after npm run worktree:own -- acquire"
  fi
fi

wt_warn_shared_stash

echo "✅ Worktree check passed ($worktree_role @ $branch)"
