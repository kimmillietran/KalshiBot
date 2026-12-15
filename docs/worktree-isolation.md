# Concurrent agent worktree isolation

## Root cause (evidence from Dec 2026 #146 / #147 collision)

Linked Git worktrees **do** isolate working trees and indexes. The collision was
**not** a failure of `git worktree` object sharing. It was operational:

1. **Shared absolute checkout reused by two agents**
   Policy docs hardcoded `cd …/kalshi-builder1` for every builder milestone.
   PR #146 and PR #147 both drove that same directory, switching
   `feature/m17-manual-trade-hybrid-pilot` ↔ `feature/m17-actual-manual-trade-path-char-v0`.
   Each `git checkout` correctly rewrote the single working tree — which the other
   agent experienced as “branch switched underneath me.”

2. **Guards were commit-only**
   Existing tools:
   - `scripts/git/assign-worktree-branch.sh` → writes `.worktree-branch`
   - `scripts/git/pre-commit-worktree-guard.sh` → blocks mismatched commits
   Neither ran before edits, rebases, or pushes. Agents could thrash the branch
   freely until commit time.

3. **Shared stash namespace**
   All linked worktrees share `git-common-dir` (`KalshiBot/.git`). `git stash`
   lists are identical across builder1 / builder2 / … — concurrent stash/pop is
   cross-agent memory corruption.

4. **UI “worktree mode” ≠ exclusive ownership**
   Cursor `move_agent_to_root` can point the chat at path A while shells still
   `cd` to hardcoded path B. Without fail-closed preflight against
   `--expect-root`, agents edit the wrong tree.

5. **What Git already prevents (and what it does not)**
   - Prevents: two worktrees checking out the **same** branch simultaneously.
   - Does **not** prevent: one worktree switching between two branches while two
     agents both believe they own that directory.

## Existing guards (retained)

| Tool | When | Role |
| --- | --- | --- |
| `assign-worktree-branch.sh` | Manual / bootstrap | Writes `.worktree-branch` |
| `pre-commit-worktree-guard.sh` | `git commit` | Blocks main/merge/*, role mismatch, assignment mismatch, dual checkout |

## Added fail-closed controls

| Tool | When | Role |
| --- | --- | --- |
| `agent-preflight.sh` | Before edit/rebase/merge/push | Root, pwd, assignment, role, dual-checkout, ownership |
| `agent-own.sh` | Session start/end | Atomic `.worktree-owner` + `.worktree-agent.lock` |
| `agent-bootstrap.sh` | New concurrent milestone | Dedicated `kalshi-builderN-<slug>` path; never steals foreign checkout |
| `private-data-layout.sh` | Research agents | Shared RO inputs + per-worktree mutable outs |
| `install-hooks.sh` | Once per machine | Installs pre-commit → existing guard |

## Mandatory concurrent-agent bootstrap

```bash
# Prefer setting the agent id BEFORE bootstrap so ownership matches later preflight.
export KALSHI_AGENT_ID=prNN-$(whoami)

# From any healthy checkout of the repo:
npm run worktree:bootstrap -- \
  --slug prNN-short-name \
  --branch feature/your-milestone \
  --start-point origin/main \
  --builder 1

cd ~/Desktop/kalshi-builder1-prNN-short-name   # path printed by bootstrap
# Ownership is already acquired for $KALSHI_AGENT_ID — do not re-acquire under a different id.
export KALSHI_AGENT_ID=prNN-$(whoami)         # same id as above (or the id bootstrap printed)
npm run worktree:preflight -- --expect-root "$PWD" --expect-branch feature/your-milestone --require-owner
# Then move the Cursor agent root to that absolute path before edits.
```

### Resume an existing assigned worktree

```bash
cd /absolute/path/to/kalshi-builderN-<slug>
export KALSHI_AGENT_ID=<same-id-as-owner>
npm run worktree:own -- heartbeat          # or acquire if you are the owner
npm run worktree:own -- status
npm run worktree:preflight -- --expect-root "$PWD" --expect-branch <branch> --require-owner
```

### Ownership release / stale reclaim

```bash
# Owner release:
export KALSHI_AGENT_ID=<owner-id>
npm run worktree:own -- release

# Stale reclaim only when heartbeat is expired (refuses live owners):
npm run worktree:own -- release --force-stale

# Confirmed abandonment before TTL (operator only):
KALSHI_OWNER_STALE_SECONDS=0 npm run worktree:own -- release --force-stale
```

## Forbidden

- `git checkout` / `git switch` inside another agent’s absolute worktree
- Reusing `kalshi-builder1` for two live PRs
- `git stash` / `stash pop` across concurrent agents (shared stash)
- Auto-recovering by checking out “my” branch in a shared directory after preflight failure
- Writing concurrent reports into a shared `LATEST` pointer
- `git worktree add -B` to “fix” a branch into a new path (discards tip)

## Private data

- **Shared inputs (RO by convention):** symlink `data/local-private` / `local-private-shared` → existing multi-GB tree. Not filesystem read-only; agents must not publish LATEST/reports there concurrently.
- **Mutable outputs:** `data/local-private-out/<study>/<run-id>/` per worktree (`npm run worktree:private-layout`)
- **Scratch:** `data/tmp-worktree/`
Never duplicate licensed Parquet unless a concrete blocker requires it.

## What is mechanically enforced vs agent compliance

| Mechanically enforced | Agent compliance only |
| --- | --- |
| Pre-commit: assignment / role / dual-checkout / live foreign owner | Running preflight before edits |
| Bootstrap: refuse branch already checked out elsewhere | Not `cd`ing into another agent’s path |
| Ownership lock + TTL heartbeat; `--force-stale` refuses live | Not switching branches in a shared builder dir |
| Preflight `--expect-root` / `--require-owner` when invoked | Not writing shared `LATEST` via compatibility symlink |
| Git itself: one branch → one worktree | Not using shared `git stash` across agents |

Hooks do **not** prevent arbitrary edits or `git switch` outside of `git commit`.
