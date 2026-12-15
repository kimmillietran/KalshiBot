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
  # Refuse to steal a branch already checked out elsewhere.
  elsewhere="$(git -C "$PRIMARY" worktree list | awk -v b="[$BRANCH]" '$0 ~ b {print $1; exit}')"
  if [[ -n "$elsewhere" && "$elsewhere" != "$path" ]]; then
    wt_fail "Branch $BRANCH is already checked out at:
  $elsewhere
Move that agent or choose a different branch. Refusing to steal the checkout."
  fi
  git -C "$PRIMARY" worktree add -B "$BRANCH" "$path" "$START_POINT"
fi

cd "$path"
printf '%s\n' "$BRANCH" > .worktree-branch
KALSHI_AGENT_ID="${KALSHI_AGENT_ID:-bootstrap-$$}" bash "$SCRIPT_DIR/agent-own.sh" acquire

# Private data: shared RO inputs + worktree-specific mutable outs (no multi-GB copy).
mkdir -p data
shared_private=""
for cand in \
  "$DESKTOP/kalshi-builder1/data/local-private" \
  "$PRIMARY/data/local-private"
do
  if [[ -d "$cand" ]]; then
    shared_private="$(cd "$cand" && pwd -P)"
    break
  fi
done
if [[ -n "$shared_private" ]]; then
  if [[ ! -e data/local-private-shared ]]; then
    ln -sfn "$shared_private" data/local-private-shared
  fi
  mkdir -p data/local-private-out
  mkdir -p data/tmp-worktree
  if [[ ! -e data/local-private ]]; then
    # Prefer shared symlink for read path compatibility with existing scripts.
    ln -sfn "$shared_private" data/local-private
  fi
  cat > data/local-private-LAYOUT.md <<EOF
# Private data layout (this worktree)

- \`local-private-shared\` → read-only shared inputs (symlink): \`$shared_private\`
- \`local-private\` → compatibility symlink to shared inputs (do not write LATEST/reports here from concurrent agents)
- \`local-private-out/\` → **this worktree's mutable outputs** (reports, path-char, extracts)
- \`tmp-worktree/\` → scratch only for this checkout

Never overwrite another worktree's \`LATEST\` pointers. Publish with atomic renames into \`local-private-out/\`.
EOF
fi

echo "✅ Bootstrap complete"
echo "   cd $path"
echo "   export KALSHI_AGENT_ID=${KALSHI_AGENT_ID:-}"
echo "   npm run worktree:preflight -- --expect-root $path --expect-branch $BRANCH --require-owner"
echo "   # Cursor: move agent root to $path before edits"
