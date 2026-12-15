#!/usr/bin/env bash
# Install local git hooks that invoke the worktree pre-commit guard.
# Safe for linked worktrees: hooks live in the common .git/hooks.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
top="$(git rev-parse --show-toplevel)"
common="$(cd "$top" && git rev-parse --git-common-dir)"
hooks_dir="$(cd "$top" && cd "$common" && pwd)/hooks"
mkdir -p "$hooks_dir"

guard_rel="scripts/git/pre-commit-worktree-guard.sh"
pre_commit="$hooks_dir/pre-commit"

# Resolve absolute path to guard from this repo version.
guard_abs="$SCRIPT_DIR/pre-commit-worktree-guard.sh"
[[ -f "$guard_abs" ]] || { echo "Missing $guard_abs"; exit 1; }

cat > "$pre_commit" <<EOF
#!/usr/bin/env bash
set -euo pipefail
# KalshiBot worktree isolation pre-commit (installed by scripts/git/install-hooks.sh)
toplevel="\$(git rev-parse --show-toplevel)"
exec bash "\$toplevel/scripts/git/pre-commit-worktree-guard.sh"
EOF
chmod +x "$pre_commit"

echo "✅ Installed pre-commit hook → $pre_commit"
echo "   Invokes: \$toplevel/$guard_rel"
