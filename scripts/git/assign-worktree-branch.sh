#!/usr/bin/env bash
# Assign the current linked worktree to exactly one feature/review branch.
# Writes .worktree-branch (gitignored). Extended to share helpers with preflight.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/worktree-common.sh
source "$SCRIPT_DIR/lib/worktree-common.sh"

top="$(wt_toplevel)"
top_p="$(cd "$top" && pwd -P)"
branch="${1:-$(wt_current_branch)}"

if [[ -z "$branch" ]]; then
  wt_fail "No branch specified and none checked out.
Usage: npm run worktree:assign -- <branch>
  Builder:  feature/m6.XXy-milestone-slug
  Review:   review/pr-id  or  fix/short-description"
fi

if ! wt_path_allowed_for_assign "$top_p"; then
  wt_fail "Assign branches only from kalshi-builder1..4 (or kalshi-builderN-<slug>), or kalshi-review.
  toplevel: $top_p"
fi

role="$(wt_role_for_path "$top_p")"
if [[ "$role" == "primary" || "$role" == "unknown" ]]; then
  wt_fail "Cannot assign in role='$role' at $top_p"
fi

if ! wt_branch_allowed_for_role "$role" "$branch"; then
  if [[ "$role" == "review" ]]; then
    wt_fail "Review worktree requires review/* or fix/* (got: $branch)"
  fi
  wt_fail "Builder worktrees require feature/* (got: $branch)"
fi

# Refuse assigning a branch that is live in a different worktree.
elsewhere="$(wt_branch_checked_out_elsewhere "$branch" "$top_p" || true)"
if [[ -n "$elsewhere" ]]; then
  wt_fail "Branch '$branch' is already checked out in another worktree:
  $elsewhere
Use that worktree (or bootstrap a different branch). Do not reassign across agents."
fi

# Refuse assign while another live agent owns this checkout.
owner_line="$(wt_read_owner)"
if [[ -n "$owner_line" ]] && wt_owner_is_live "$owner_line"; then
  owner_id="$(echo "$owner_line" | awk -F'|' '{print $1}')"
  self_id="${KALSHI_AGENT_ID:-}"
  if [[ -z "$self_id" || "$self_id" != "$owner_id" ]]; then
    wt_fail "Checkout owned by live agent '$owner_id'.
  export KALSHI_AGENT_ID=$owner_id to continue as that owner, or use another worktree."
  fi
fi

current="$(wt_current_branch)"
if [[ -n "$current" && "$current" != "$branch" ]]; then
  wt_fail "Current checkout is '$current' but assign requested '$branch'.
Check out the branch in THIS worktree first (only if you exclusively own it), then re-run assign.
Refusing to git checkout automatically — that is how concurrent agents clobber each other."
fi

printf '%s\n' "$branch" > "$(wt_assignment_file)"
echo "✅ Assigned worktree to branch: $branch"
echo "   $top_p"
echo "   Next: npm run worktree:own -- acquire && npm run worktree:preflight"
