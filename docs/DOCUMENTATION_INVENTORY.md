# Documentation inventory and disposition

Produced by the comprehensive documentation audit on branch
`feature/docs-comprehensive-documentation-audit` (base `main` @ PR #144 merge).
Dispositions: **updated** · **retained** · **archived** · **superseded pointer** · **pending**.

## Canonical set (prefer these)

| Doc | Disposition | Notes |
| --- | --- | --- |
| `README.md` | **updated** | Agent-agnostic entry point; current capabilities; no profitability claims |
| `AGENTS.md` | **updated** | Tool-agnostic handoff (Codex/Cursor/etc.) |
| `CLAUDE.md` | **retained** | Points at `AGENTS.md` |
| `docs/architecture.md` | **updated** (new) | Layers + research runtime |
| `docs/data-sources.md` | **updated** (new) | Kalshi / CryptoStruct / TV / KE / MCP / quote semantics |
| `docs/research/STATUS.md` | **updated** (new) | Living research index |
| `docs/research/README.md` | **updated** (new) | Points to STATUS |
| `docs/development.md` | **updated** (new) | Setup, env, worktrees, gates |
| `docs/engineering-standards.md` | **updated** | De-Cursor-only framing |
| `docs/git-workflow.md` | **updated** | `feature/*` + PR workflow |
| `docs/DOCUMENTATION_INVENTORY.md` | **updated** (new) | This file |
| `docs/prs/README.md` | **updated** (new) | Archival notice for PR writeups |
| `.cursor/rules/roadmap.mdc` | **updated** | Aligns with STATUS / pending PRs |
| `.cursor/rules/worktree.mdc` | **updated** | Concurrent-agent rules; links development.md |
| `src/lib/data/research/manualTradeHybridPilot/README.md` | **retained** | Accurate module doc on `main` |

## Product / stub READMEs

| Doc | Disposition |
| --- | --- |
| `src/features/auth/README.md` | **updated** — explicit stub |
| `src/features/journal/README.md` | **updated** — stub; points to TradesViz research path |
| Other `src/features/*/README.md`, `src/lib/*/README.md` | **retained** — mostly stubs; not rewritten wholesale |

## Research memos (`docs/research/*`)

| Pattern | Disposition |
| --- | --- |
| Frozen M17+ specs/memos | **retained** as evidence |
| `m17-next-experiment-queue.md` | **updated** — banner → STATUS.md |
| Entire folder | Not bulk-edited; empirics preserved |

## Historical PR docs (`docs/prs/*`)

| Pattern | Disposition |
| --- | --- |
| `docs/prs/PR-*.md` (large set) | **archived** via folder README — provenance only |
| No mass deletion | Avoids destroying history |

## Operator / specialty

| Doc | Disposition |
| --- | --- |
| `docs/macos-operator-setup.md` | **updated** — scoped as operator/capture, not default onboarding |
| `docs/technical-debt.md` | **retained** |
| `docs/strategies/baseline/README.md` | **retained** |

## Editor / automation rules (`.cursor/rules/*`)

| Doc | Disposition |
| --- | --- |
| `architecture.mdc`, `testing.mdc` | **retained** (still valid layer/test rules) |
| `kalshibot-*.mdc` | **retained** — repo-specific merge/review automation; optional for non-Cursor agents |
| `roadmap.mdc`, `worktree.mdc` | **updated** |

## Pending external docs (not on this branch)

| Item | Note |
| --- | --- |
| PR **#148** `docs/worktree-isolation.md` + bootstrap scripts | Documented as pending in STATUS/development; do not claim shipped on `main` |
| PR **#147** actual manual-trade path-char | Pending; not documented as available on `main` |

## Command audit (spot-checked against `package.json`)

Documented in README/development/STATUS and verified present:

- `research:manual-trade-hybrid-pilot|tv-snapshot|extract-bbo`
- `research:intrabar-timescale-path-char`
- `research:intrabar-riskset-er-closeout`
- `research:early-bail-warning-feasibility`
- `research:external-btc-delayed-repricing-pilot`
- `research:causal-path-characterization`
- `research:post-plus5-continuation-matrix`
- `research:post-plus5-execution-aware-econ`

Stale README commands removed: early “milestone-x only”, Binance-as-current-feed framing,
“full trading engine + deferred replay” as the whole project story.

## Corrected claims (summary)

| Old implication | Correction |
| --- | --- |
| Project ≈ early dashboard milestones 4–6 | Large research + M17 stack on `main` |
| Next work = auth/db/AI/journal product | Research direction = manual-trade joins + execution-aware studies; product stubs deferred |
| BTC feed = Binance | Coinbase BFF on current app |
| In-app journal is primary fill source | TradesViz REST + private local data for manual-trade pilot |
| MCP required for backtests | MCP = discovery/downloads; deterministic studies use local files |
| Exploratory studies ⇒ promote/trade | Explicit do-not-promote / stopped lineages in STATUS |
| Docs assume Cursor Cloud only | AGENTS.md / README agent-agnostic |

## Follow-ups applied after inventory pass

Inventory subagent findings (pre-rewrite tip) that were still open after the first
docs commit:

- `src/features/btc-feed/README.md` — clarified Coinbase default; Binance historical only
- `docs/technical-debt.md` — outstanding “replay engine” reframed vs shipped research CLIs
- `scripts/README.md` — thin index of script areas → `package.json`

## Remaining gaps (depend on pending work)

1. Fold PR #148 isolation doc into `docs/development.md` after merge (replace “may land” language).
2. Document PR #147 path-char cohort results only after merge + private-safe public summary.
3. Optional: thin index of `docs/prs/` by milestone era (not required for agent onboarding).
4. Optional: audit every historical `docs/prs/*.md` for broken paths (deferred; archival).

## Private-data review of this PR

No account ids, fills, Parquet, `.env`, or machine-local Downloads paths committed.
Examples use env var names and gitignored path patterns only.
