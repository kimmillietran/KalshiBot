#!/usr/bin/env bash
# Install local git hooks that invoke the worktree pre-commit guard.
# Safe for linked worktrees: hooks live in the common .git/hooks.
# Does not discard an unrelated existing pre-commit — chains after it.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
top="$(git rev-parse --show-toplevel)"
common="$(cd "$top" && git rev-parse --git-common-dir)"
hooks_dir="$(cd "$top" && cd "$common" && pwd)/hooks"
mkdir -p "$hooks_dir"

guard_rel="scripts/git/pre-commit-worktree-guard.sh"
pre_commit="$hooks_dir/pre-commit"
prior_hook="$hooks_dir/pre-commit.kalshi-prior"
marker="KalshiBot worktree isolation pre-commit"

guard_abs="$SCRIPT_DIR/pre-commit-worktree-guard.sh"
[[ -f "$guard_abs" ]] || { echo "Missing $guard_abs"; exit 1; }

if [[ -f "$pre_commit" ]] && ! grep -qF "$marker" "$pre_commit"; then
  cp "$pre_commit" "$prior_hook"
  chmod +x "$prior_hook"
  echo "⚠️  Preserved existing pre-commit as $prior_hook"
fi

cat > "$pre_commit" <<EOF
#!/usr/bin/env bash
set -euo pipefail
# ${marker} (installed by scripts/git/install-hooks.sh)
hooks_dir="\$(cd "\$(dirname "\$0")" && pwd)"
if [[ -x "\$hooks_dir/pre-commit.kalshi-prior" ]]; then
  "\$hooks_dir/pre-commit.kalshi-prior"
fi
toplevel="\$(git rev-parse --show-toplevel)"
exec bash "\$toplevel/${guard_rel}"
EOF
chmod +x "$pre_commit"

echo "✅ Installed pre-commit hook → $pre_commit"
echo "   Invokes: \$toplevel/$guard_rel"
if [[ -x "$prior_hook" ]]; then
  echo "   Chains prior hook: $prior_hook"
fi
