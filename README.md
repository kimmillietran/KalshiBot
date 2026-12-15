# KalshiBot

Research and tooling repository for studying **Kalshi BTC 15-minute event contracts** (`KXBTC15M`) with an execution-aware lens: observed books, fees, fillability, and—where available—actual manual fills joined to historical market data.

This is **not** a proven profitable trading system. Research results here do **not** authorize live trading or order placement.

## What it is today

| Surface | Status |
| --- | --- |
| Next.js trading dashboard (`/`) | Live BTC (Coinbase BFF) + Kalshi market/orderbook BFF; mock/engine UI for decision display |
| Historical research pipeline | Large offline CLI suite under `scripts/research/*` reading/writing `data/` |
| Native / vendor capture tooling | Capture health, quality validation, CryptoStruct intake, Kalshi WS-related studies |
| Execution-aware M17 studies | External BTC delayed-repricing, path characterization, post-+5 matrices, early-bail / intrabar diagnostics |
| Manual-trade hybrid pilot (main) | TradesViz REST snapshots → provider-neutral episodes + Kalshi Eye BBO joins (private local data) |
| Auth / DB / live order routing | **Not** production capabilities — stubs or out of scope unless a milestone explicitly ships them |

## Current research direction

Recent work moved from **generic simulated-entry** sweeps toward:

1. **Actual manual-trade path characterization** — join real journal fills to historical change-by-change books (see `src/lib/data/research/manualTradeHybridPilot/`; open follow-ons may extend this).
2. **Execution-aware counterfactual exits** — “what happened to the book after an observed entry?” without claiming alternative fills would have occurred.
3. **Independent / prospective validation** — when a family survives exploratory gates, preregister before promoting.

Preserve **negative and stopped** lineages (for example grid-entry CF-v2 NO fade under the tested SPENT specification). Do not reopen failed families silently.

Authoritative status: **[docs/research/STATUS.md](docs/research/STATUS.md)**.

## Architecture (short)

```
src/app/          Thin App Router pages + BFF route handlers only
src/features/     UI/product vertical slices (dashboard, btc-feed, market-data, …)
src/components/   Presentational shared UI
src/lib/          Infrastructure + research libraries (esp. src/lib/data/research/*)
scripts/          Offline CLIs (research, import, capture, git guards)
docs/             Canonical human/agent documentation
data/             Local artifacts (mostly gitignored); never commit private/licensed datasets
```

Details: **[docs/architecture.md](docs/architecture.md)** · Data sources: **[docs/data-sources.md](docs/data-sources.md)**.

## Quick start

```bash
npm install
npm run dev      # http://localhost:3000
npm run lint
npm run build
npm run test     # Vitest; no network required (externals mocked)
```

Package manager is **npm** (`package-lock.json`). Node.js 20+ recommended.

### Environment

| Variable | Needed for |
| --- | --- |
| *(none)* | Core dashboard + unit tests (public Coinbase/Kalshi GETs at runtime) |
| `TRADESVIZ_API_KEY` | Optional refresh of private TradesViz REST snapshots |
| `TRADESVIZ_ACCOUNT_ID` or gitignored local config | Journal account id for snapshot scripts (never hardcode in source) |
| Kalshi / capture credentials | Only for authenticated capture or WS milestones that explicitly require them |

Private paths: `data/local-private/` (gitignored). Do not commit account ids, fills, licensed Parquet, `.env`, keys, or PEMs.

### Frequent research commands

```bash
# Manual-trade hybrid pilot (requires existing private snapshot + optional KE extracts)
npm run research:manual-trade-hybrid-pilot
npm run research:manual-trade-hybrid-tv-snapshot    # needs TRADESVIZ_API_KEY + local account config
npm run research:manual-trade-hybrid-extract-bbo   # local Parquet → JSONL (pyarrow)

# Examples of other M17-era studies (see package.json for the full list)
npm run research:external-btc-delayed-repricing-pilot
npm run research:intrabar-timescale-path-char
npm run research:early-bail-warning-feasibility
```

Verify any command against `package.json` before documenting or scripting it. Many research CLIs expect local `data/` trees that are not in git.

## Concurrent agents / worktrees

Parallel milestones must not share one absolute checkout. See **[docs/development.md](docs/development.md#worktree-isolation)** and `.cursor/rules/worktree.mdc`.

- Prefer a **dedicated** linked worktree per live PR (`kalshi-builderN-<slug>`).
- Assign the branch (`.worktree-branch`) before commits.
- Do not `git stash` across concurrent agents (shared `git-common-dir`).
- Fail-closed preflight/ownership tooling is evolving on open PR #148 — follow whatever is on the branch you checked out; do not assume unmerged scripts exist on `main`.

## Documentation map

| Doc | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Agent-agnostic handoff (any coding agent) |
| [docs/architecture.md](docs/architecture.md) | Layers, modules, reproducibility |
| [docs/data-sources.md](docs/data-sources.md) | Kalshi, CryptoStruct, exchanges, TradesViz, Kalshi Eye, quote semantics |
| [docs/research/STATUS.md](docs/research/STATUS.md) | Research lineages, stop/go, limitations |
| [docs/development.md](docs/development.md) | Setup, env, worktrees, quality gates, private data |
| [docs/engineering-standards.md](docs/engineering-standards.md) | Architecture/testing DoD |
| [docs/git-workflow.md](docs/git-workflow.md) | Branches, PRs, merge expectations |
| [docs/DOCUMENTATION_INVENTORY.md](docs/DOCUMENTATION_INVENTORY.md) | Doc dispositions (updated / archived / …) |
| [docs/research/](docs/research/) | Specs, memos, frozen study notes (historical evidence) |
| [docs/prs/](docs/prs/) | Per-PR historical writeups (archival) |
| [scripts/README.md](scripts/README.md) | Offline script areas → `package.json` |

## Quality gates

PRs targeting `main` must pass `npm run lint`, `npm run build`, and `npm run test` (also via GitHub Actions). Research merge ≠ live trading authorization.

## License / data

Respect Kalshi, vendor, and licensed dataset terms. Do not redistribute paid Parquet or personal trading journals via git.
