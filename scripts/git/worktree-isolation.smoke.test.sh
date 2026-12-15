#!/usr/bin/env bash
# Hermetic smoke checks for worktree isolation helpers (no network).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$ROOT"

# Smoke runs as a synthetic owner so live foreign ownership does not false-fail.
export KALSHI_AGENT_ID="${KALSHI_AGENT_ID:-smoke-test-$$}"
bash "$SCRIPT_DIR/agent-own.sh" acquire >/dev/null

pass=0
fail=0
check() {
  local name="$1"
  shift
  if "$@"; then
    echo "PASS $name"
    pass=$((pass + 1))
  else
    echo "FAIL $name"
    fail=$((fail + 1))
  fi
}

cleanup() {
  bash "$SCRIPT_DIR/agent-own.sh" release >/dev/null 2>&1 || \
    bash "$SCRIPT_DIR/agent-own.sh" release --force-stale >/dev/null 2>&1 || true
}
trap cleanup EXIT

check "common-source" bash -c "source '$SCRIPT_DIR/lib/worktree-common.sh' && wt_role_for_path '/x/kalshi-builder1-isolation' | grep -q builder1"
check "role-primary" bash -c "source '$SCRIPT_DIR/lib/worktree-common.sh' && wt_role_for_path '/Users/x/Desktop/KalshiBot' | grep -q primary"
check "preflight-help" bash "$SCRIPT_DIR/agent-preflight.sh" --help
check "own-status" bash "$SCRIPT_DIR/agent-own.sh" status
check "preflight-runs" bash "$SCRIPT_DIR/agent-preflight.sh" --require-owner
check "assign-matches" bash "$SCRIPT_DIR/assign-worktree-branch.sh" "$(git branch --show-current)"
check "pre-commit-guard" bash "$SCRIPT_DIR/pre-commit-worktree-guard.sh"
check "foreign-owner-blocked" bash -c '! KALSHI_AGENT_ID=foreign-other bash "'"$SCRIPT_DIR"'/agent-preflight.sh" --require-owner'

echo "---"
echo "passed=$pass failed=$fail"
[[ "$fail" -eq 0 ]]
