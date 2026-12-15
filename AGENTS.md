# Agent handoff (tool-agnostic)

This file is for **any** coding agent (Codex, Claude Code, Cursor, etc.) and their subagents.
Do not assume a particular IDE, cloud VM, or prior chat transcript. Prefer repository files over memory.

## Project in one paragraph

KalshiBot is a Next.js app plus a large **offline research** codebase for Kalshi BTC 15m markets.
The dashboard shows live public market data; the research CLIs study historical books, settlements,
and (privately) actual manual fills. Results are exploratory unless a doc explicitly says otherwise.
**Never treat research output as permission to place live orders.**

## Read these first

1. [README.md](README.md) — entry point
2. [docs/architecture.md](docs/architecture.md) — where code belongs
3. [docs/data-sources.md](docs/data-sources.md) — what each data plane is (and is not)
4. [docs/research/STATUS.md](docs/research/STATUS.md) — what is active / stopped / exploratory
5. [docs/development.md](docs/development.md) — setup, worktrees, private data, gates
6. [docs/worktree-isolation.md](docs/worktree-isolation.md) — fail-closed concurrent-agent controls

For Next.js APIs in *this* repo, also check `node_modules/next/dist/docs/` — this App Router
generation may differ from older training data.

## Hard boundaries

- **Scope:** Implement only the milestone / PR explicitly requested. Do not “helpfully” add auth,
  DB, AI providers, live order routing, or reopen stopped research families.
- **Private data:** Never commit `data/local-private/`, account ids, fills, `.env`, keys, PEMs,
  or licensed Parquet. Synthetic fixtures belong in tests.
- **Economics wording:** Distinguish actual fills, observed quotes, simulated opportunities,
  and hypothetical passive fills. Do not claim counterfactual fillability.
- **Commands:** Verify against `package.json`. Do not invent scripts.
- **Main:** Do not commit on `main` from a builder worktree. Open a PR.

## Worktree / concurrency safety

Linked worktrees isolate checkouts, **not** overlapping responsibilities.

- One absolute checkout → one branch → one agent ownership at a time.
- Before edits: confirm `git rev-parse --show-toplevel`, `git branch --show-current`, and
  that `.worktree-branch` matches the task.
- Do **not** `git checkout` another live PR’s branch inside a shared builder directory.
- Do **not** `git stash` / `stash pop` across concurrent agents (stash is shared via
  `git-common-dir`).
- Prefer bootstrapping a dedicated path for concurrent work:

```bash
export KALSHI_AGENT_ID=<unique>   # set BEFORE bootstrap so ownership matches preflight
npm run worktree:bootstrap -- --slug <unique> --branch feature/<branch> --start-point origin/<base>
cd <dedicated-path>               # must equal Cursor agent root
# Ownership already acquired for $KALSHI_AGENT_ID — do not re-acquire under a different id.
npm run worktree:preflight -- --expect-root "$PWD" --expect-branch feature/<branch> --require-owner
```

See [docs/worktree-isolation.md](docs/worktree-isolation.md) and `.cursor/rules/worktree.mdc`.
Shared `data/local-private` is read-only **by convention**; write mutable outs to
`data/local-private-out/`. Install hooks with `npm run worktree:install-hooks` on multi-worktree
machines.

## How to avoid redundant work

1. Search `src/lib/data/research/` and `docs/research/STATUS.md` for an existing study id.
2. Prefer extending a module over copying a parallel pipeline.
3. Treat open PRs as **not** shipped on `main` until merged. Document pending vs available.
4. Historical `docs/prs/*` and frozen memos are evidence — add “superseded” notices; do not
   rewrite past results to match today’s architecture.

## Interpreting research results

| Label | Meaning |
| --- | --- |
| Exploratory / do-not-promote | Descriptive association only |
| Stopped / rejected | Spec closed; do not reopen without explicit human direction |
| Preregistered validation | Outcome-blind protocol required before claims |
| Manual-trade join | Actual fills + historical quotes; still not live trading |

## Quality bar

```bash
npm run lint
npm run build
npm run test
```

Docs-only changes: still run `git diff --check` and fix broken internal links you touch.

## What not to put in this file

Long procedure dumps belong in `docs/*`. Keep `AGENTS.md` short enough that every agent
reads it fully at session start.
