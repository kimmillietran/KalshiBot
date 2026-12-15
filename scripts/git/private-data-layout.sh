#!/usr/bin/env bash
# Ensure shared RO private inputs + worktree-specific mutable outputs.
# Does not copy multi-GB datasets.
#
# Usage:
#   npm run worktree:private-layout
#   npm run worktree:private-layout -- --shared /abs/path/to/local-private
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/worktree-common.sh
source "$SCRIPT_DIR/lib/worktree-common.sh"

SHARED=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --shared) SHARED="${2:-}"; shift 2 ;;
    *) wt_fail "Unknown arg $1" ;;
  esac
done

top="$(wt_toplevel)"
cd "$top"
mkdir -p data

if [[ -z "$SHARED" ]]; then
  desktop="$(dirname "$top")"
  for cand in \
    "$desktop/kalshi-builder1/data/local-private" \
    "$top/data/local-private-shared" \
    "$top/data/local-private"
  do
    if [[ -d "$cand" && ! -L "$cand" ]]; then
      SHARED="$(cd "$cand" && pwd -P)"
      break
    fi
    if [[ -L "$cand" && -d "$cand" ]]; then
      SHARED="$(cd "$cand" && pwd -P)"
      break
    fi
  done
fi

mkdir -p data/local-private-out data/tmp-worktree

if [[ -n "$SHARED" ]]; then
  ln -sfn "$SHARED" data/local-private-shared
  if [[ ! -e data/local-private ]]; then
    ln -sfn "$SHARED" data/local-private
  fi
  cat > data/local-private-LAYOUT.md <<EOF
# Private data layout

- Shared inputs (**read-only by convention**, not filesystem RO): \`$SHARED\`
  - Linked as \`data/local-private-shared\` and compatibility \`data/local-private\`
  - Existing runners that still write under \`data/local-private/\` can mutate the shared tree — prefer \`local-private-out/\` for new work.
- Mutable outputs for **this worktree only**: \`data/local-private-out/\`
- Scratch: \`data/tmp-worktree/\`

Rules:
- Do not overwrite shared \`LATEST\` pointers from concurrent agents.
- Publish reports with atomic \`mv\` into \`local-private-out/<study>/<run-id>/\`.
- Keep credentials and licensed data gitignored.
- No mechanical lock makes the shared tree immutable; agent compliance + separate outs are the control.
EOF
  echo "✅ Private layout ready"
  echo "   shared: $SHARED"
  echo "   out:    $top/data/local-private-out"
else
  mkdir -p data/local-private-out
  cat > data/local-private-LAYOUT.md <<EOF
# Private data layout

No shared local-private dataset found. Created:
- \`data/local-private-out/\` for mutable outputs
- \`data/tmp-worktree/\` for scratch

Pass --shared /abs/path when available.
EOF
  wt_warn "No shared local-private found; mutable outs only."
fi
