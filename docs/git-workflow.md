# Git workflow

Standard workflow for KalshiBot feature work. Applies to humans and any coding agent.

## Feature / research milestone

1. **Dedicated checkout** — Prefer a linked worktree that no other agent is using.
   See [development.md](development.md#worktree-isolation).
2. **Branch from current `origin/main`** (or a named dependency branch when explicitly required):

   ```bash
   git fetch origin
   git checkout -B feature/<milestone-slug> origin/main
   echo 'feature/<milestone-slug>' > .worktree-branch
   ```

3. **Implement only the requested scope.** Do not reopen stopped research families.
4. **Quality checks** before review:

   ```bash
   npm run lint
   npm run build
   npm run test
   git diff --check
   ```

5. **Open a PR into `main`.** Do not merge locally from a builder worktree as a substitute
   for review when project policy requires a PR.
6. **Merge** only when required gates pass (CI quality gates; project review rules). Use the
   host’s normal merge (`gh pr merge …` or UI). Research merge does not authorize live trading.

## Branch naming

| Pattern | Purpose |
| --- | --- |
| `main` | Integration branch |
| `feature/*` | Feature / research milestones (builder worktrees) |
| `fix/*`, `review/*` | Bugfixes and PR follow-ups (prefer review worktree) |

Avoid `merge/*` development branches. Do not commit from the primary `main` worktree.

## Commit messages

Explain **why** in one or two sentences. Keep docs-only commits documentation-only.

## What changed vs early milestones

Early docs referred to `milestone-x` branch names and tagging every milestone. The repo now
uses `feature/*` names and GitHub PRs as the primary integration path. Milestone tags are
optional historical practice — do not invent tags unless asked.
