# Development and operations

Agent-agnostic setup for humans and coding agents. Verify commands against `package.json`
on your checkout — this file does not invent scripts.

## Setup

```bash
git clone <repo-url> KalshiBot
cd KalshiBot
npm install
npm run dev      # http://localhost:3000
```

Requirements: Node.js 20+, npm. Some research extractors need **Python 3 + pyarrow**.
Capture / signed downloads may need additional OS tools (documented by those studies).

### Quality gates

```bash
npm run lint
npm run build
npm run test
```

GitHub Actions workflow `.github/workflows/quality-gates.yml` runs the same class of checks
on PRs to `main`. Docs-only PRs should still keep `git diff --check` clean.

### Environment variables

| Variable | Purpose |
| --- | --- |
| *(empty)* | Dashboard + unit tests |
| `TRADESVIZ_API_KEY` | Optional TradesViz REST snapshot refresh |
| `TRADESVIZ_ACCOUNT_ID` / `TRADESVIZ_LOCAL_CONFIG` | Journal account config for snapshots |
| Study-specific keys | Only when that study’s README says so |

Never commit `.env`, API keys, PEMs, or account identifiers.

## Local data layout

| Path | Role |
| --- | --- |
| `data/` | Local research/capture artifacts (mostly gitignored) |
| `data/local-private/` | Personal/licensed inputs — **gitignored** |
| `data/research-results/` | Study outputs; many trees gitignored; some audit carve-outs exist |
| `data/tmp-worktree/` | Scratch (when used) |

**Shared read-only inputs:** concurrent worktrees may symlink `data/local-private` to one
multi-GB tree. **Mutable outputs:** prefer per-study / per-run directories; avoid fighting
over a shared `LATEST` pointer across agents.

## Worktree isolation

Parallel milestones conflict when agents share one absolute path and switch branches.

### Baseline rules (always)

1. One worktree directory → one assigned branch → one owner.
2. Before edit/rebase/push: confirm toplevel path, current branch, and `.worktree-branch`.
3. Do not `git checkout` a second live PR branch inside another agent’s directory.
4. Do not `git stash` across concurrent agents (shared stash via `git-common-dir`).
5. Primary `KalshiBot` checkout on `main` is read-oriented — do not land feature commits there.

### Dedicated checkout pattern

```bash
# From the primary clone:
git fetch origin
git worktree add -B feature/<slug> ../kalshi-builder1-<slug> origin/main
cd ../kalshi-builder1-<slug>
echo 'feature/<slug>' > .worktree-branch
```

Open PR #148 adds fail-closed `worktree:bootstrap` / `worktree:preflight` / `worktree:own`
npm scripts. If your checkout already contains them, prefer:

```bash
npm run worktree:bootstrap -- --slug <slug> --branch feature/<slug> --start-point origin/main
cd ~/Desktop/kalshi-builder1-<slug>   # path printed by bootstrap
export KALSHI_AGENT_ID=<unique>
npm run worktree:own -- acquire
npm run worktree:preflight -- --expect-root "$PWD" --expect-branch feature/<slug> --require-owner
```

If those scripts are **not** on your branch yet, still follow the baseline rules manually.

Editor-specific rule mirrors: `.cursor/rules/worktree.mdc` (optional tooling — the rules
above apply regardless of editor).

## Research CLIs

Thin entries live in `scripts/research/*` and are wired in `package.json` as `research:*`.
Examples on `main`:

```bash
npm run research:manual-trade-hybrid-pilot
npm run research:intrabar-timescale-path-char
npm run research:external-btc-delayed-repricing-pilot
```

Many CLIs need local datasets. Missing data → fix inputs or skip; do not download paid
datasets unless explicitly authorized.

## PR review and merge expectations

- Feature work on `feature/*` branches; fixes often on `fix/*` / `review/*` in a review worktree.
- Pass lint/build/test; keep secrets and private artifacts out of the diff.
- Repository automation may post structured reviews (tooling-specific). Humans/agents merge
  only when project gates say so — research merge ≠ live trading.
- Auto-merge helpers under `scripts/github/` encode trusted review/gate identity checks.
  Do not weaken them casually.

## Artifact publication

- Default: keep large/private outputs gitignored.
- When a study allows committing audit carve-outs, follow that study’s hygiene rules
  (no account ids, no raw journals, no licensed Parquet).

## Related

- [../README.md](../README.md)
- [../AGENTS.md](../AGENTS.md)
- [git-workflow.md](git-workflow.md)
- [architecture.md](architecture.md)
