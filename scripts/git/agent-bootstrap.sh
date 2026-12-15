#!/usr/bin/env bash
# Create (or attach to) a dedicated linked worktree for one concurrent agent.
# Does NOT switch branches in an existing foreign checkout.
#
# Usage:
#   npm run worktree:bootstrap -- \
#     --slug pr147-path-char \
#     --branch feature/m17-actual-manual-trade-path-char-v0 \
#     --start-point origin/feature/m17-manual-trade-hybrid-pilot
#
# Resulting path: <Desktop>/kalshi-builder<N>-<slug> (default N=1)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/worktree-common.sh
source "$SCRIPT_DIR/lib/worktree-common.sh"

SLUG=""
BRANCH=""
START_POINT=""
BUILDER_N=1
DESKTOP="${KALSHI_WORKTREE_DESKTOP:-$HOME/Desktop}"
PRIMARY=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --slug) SLUG="${2:-}"; shift 2 ;;
    --branch) BRANCH="${2:-}"; shift 2 ;;
    --start-point) START_POINT="${2:-}"; shift 2 ;;
    --builder) BUILDER_N="${2:-}"; shift 2 ;;
    --desktop) DESKTOP="${2:-}"; shift 2 ;;
    --primary) PRIMARY="${2:-}"; shift 2 ;;
    -h|--help)
      sed -n '1,25p' "$0"
      exit 0
      ;;
    *) wt_fail "Unknown argument: $1" ;;
  esac
done

[[ -n "$SLUG" ]] || wt_fail "--slug is required (e.g. pr147-path-char)"
[[ -n "$BRANCH" ]] || wt_fail "--branch is required"
[[ "$SLUG" =~ ^[a-z0-9][a-z0-9-]*$ ]] || wt_fail "--slug must be lowercase alphanumeric/hyphen"
[[ "$BUILDER_N" =~ ^[1-4]$ ]] || wt_fail "--builder must be 1..4"

if [[ -z "$PRIMARY" ]]; then
  for cand in "$DESKTOP/KalshiBot" "$(cd "$SCRIPT_DIR/../../.." && pwd)"; do
    if [[ -d "$cand/.git" || -f "$cand/.git" ]]; then
      if git -C "$cand" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
        PRIMARY="$(cd "$cand" && pwd -P)"
        break
      fi
    fi
  done
fi
[[ -n "$PRIMARY" ]] || wt_fail "Could not locate primary KalshiBot clone (pass --primary)"

START_POINT="${START_POINT:-$BRANCH}"
path="$DESKTOP/kalshi-builder${BUILDER_N}-${SLUG}"

echo "🔧 Bootstrapping dedicated agent worktree"
echo "   primary: $PRIMARY"
echo "   path:    $path"
echo "   branch:  $BRANCH"
echo "   start:   $START_POINT"

git -C "$PRIMARY" fetch --quiet origin 2>/dev/null || true

if [[ -d "$path" ]]; then
  existing_top="$(git -C "$path" rev-parse --show-toplevel 2>/dev/null || true)"
  existing_branch="$(git -C "$path" branch --show-current 2>/dev/null || true)"
  if [[ "$(cd "$path" && pwd -P)" == "$(cd "${existing_top:-$path}" && pwd -P)" && "$existing_branch" == "$BRANCH" ]]; then
    echo "   reusing existing worktree at $path"
  else
    wt_fail "Path exists but is not the expected worktree for $BRANCH:
  $path
Remove it only after confirming no other agent owns it."
  fi
else
  # Refuse to steal a branch already checked out elsewhere (exact branch match).
  elsewhere="$(wt_branch_checked_out_elsewhere "$BRANCH" "$path" "$PRIMARY" || true)"
  if [[ -n "$elsewhere" ]]; then
    wt_fail "Branch $BRANCH is already checked out at:
  $elsewhere
Move that agent or choose a different branch. Refusing to steal the checkout."
  fi

  # Never use `worktree add -B` — that resets an existing branch tip.
  if git -C "$PRIMARY" show-ref --verify --quiet "refs/heads/$BRANCH"; then
    tip="$(git -C "$PRIMARY" rev-parse "$BRANCH")"
    start_oid="$(git -C "$PRIMARY" rev-parse "$START_POINT^{commit}" 2>/dev/null || true)"
    if [[ -n "$start_oid" && "$tip" != "$start_oid" ]]; then
      wt_warn "Local branch $BRANCH exists at $tip (start-point resolves to ${start_oid}).
  Attaching the existing tip without resetting. Pass a new --branch to create from --start-point."
    fi
    git -C "$PRIMARY" worktree add "$path" "$BRANCH"
  else
    git -C "$PRIMARY" worktree add -b "$BRANCH" "$path" "$START_POINT"
  fi
fi

cd "$path"
printf '%s\n' "$BRANCH" > .worktree-branch

# Ownership: keep a stable id the caller can reuse. Do not acquire as a throwaway
# bootstrap-$$ and then tell the caller to acquire under a different id.
if [[ -z "${KALSHI_AGENT_ID:-}" ]]; then
  KALSHI_AGENT_ID="bootstrap-${SLUG}-$$"
  export KALSHI_AGENT_ID
  wt_warn "KALSHI_AGENT_ID unset; acquired as $KALSHI_AGENT_ID (export this id for later preflight)."
fi
export KALSHI_AGENT_ID
bash "$SCRIPT_DIR/agent-own.sh" acquire

# Private data: shared RO-by-convention inputs + worktree-specific mutable outs.
bash "$SCRIPT_DIR/private-data-layout.sh" || true

echo "✅ Bootstrap complete"
echo "   cd $path"
echo "   export KALSHI_AGENT_ID=$KALSHI_AGENT_ID"
echo "   npm run worktree:preflight -- --expect-root $path --expect-branch $BRANCH --require-owner"
echo "   # Cursor: move agent root to $path before edits"
echo "   # Ownership already acquired for $KALSHI_AGENT_ID — do not re-acquire under a different id."
