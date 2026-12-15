# Architecture

KalshiBot has two cooperating surfaces:

1. **Product UI** — Next.js App Router dashboard for live public market context.
2. **Research runtime** — deterministic offline TypeScript/Python CLIs under `scripts/`
   and libraries under `src/lib/data/research/`.

Agents and humans should place changes in the correct layer. Business logic does **not**
belong in `src/app/` route files.

## Application layers

| Layer | Path | Responsibility |
| --- | --- | --- |
| Routes (thin) | `src/app/` | Routing, layouts, BFF handlers that proxy/public-fetch |
| Features | `src/features/` | Vertical slices: UI, hooks, feature-local api/types |
| Shared UI | `src/components/` | Presentational primitives/composites |
| Infrastructure | `src/lib/` | Design system, API clients, utils, data/research libs |
| Providers / hooks / types | `src/providers/`, `src/hooks/`, `src/types/` | App-wide context and shared vocabulary |

Cross-feature imports go through public `index.ts` barrels. Prefer composition over new
abstractions. Use `src/lib/design-system/` and `src/styles/tokens.css` — do not hardcode
visual tokens in components.

## Research module shape

```
src/lib/data/research/<study>/
  types.ts | spec.ts | runStudy.ts | serialize.ts | *.test.ts | README.md | index.ts
scripts/research/run<Study>.ts    # thin CLI entry
```

Studies should:

- Read **immutable** inputs (snapshots, manifests, Parquet, JSONL).
- Write **isolated** outputs under study-specific directories (often gitignored).
- Record code authority / input hashes when the study defines them.
- Fail closed on incomplete pages, missing joins, or violated windows when correctness depends on it.

Example on `main`: `src/lib/data/research/manualTradeHybridPilot/` joins TradesViz
executions to Kalshi Eye change-BBO via shared `ExecutableQuote` types.

## Data flow (conceptual)

```
External venues / journals
        │
        ▼
  Snapshots / Parquet / CSV (local, often private)
        │
        ▼
  Adapters → domain types (ExecutionEvent, ExecutableQuote, Silver envelopes, …)
        │
        ▼
  Deterministic study runners (tsx / python)
        │
        ▼
  Reports / JSONL / HTML under data/… (gitignored unless explicitly audited carve-outs)
```

MCP servers (for example Kalshi Eye) are useful for **discovery** and obtaining signed
download URLs. They are **not** the deterministic backtest runtime: once files are on disk,
studies should read local paths so results reproduce without live MCP.

## Shared quote / execution vocabulary

- **`ExecutableQuote`** — side-aware displayed book state used across pilots (cents, sizes,
  fail-closed / stale / chain-break flags). Adapters map vendor rows into this shape.
- **`ExecutionEvent` / `PositionEpisode`** — provider-neutral fills and flat-to-flat episodes
  (manual-trade hybrid pilot). Journal ids are account+snapshot scoped, not Kalshi broker ids.
- **Settlement labels** — official Kalshi settlement / expiration fields differ from
  exchange mid prices and from BRTI sample paths. See [data-sources.md](data-sources.md).

## What is intentionally not “the architecture”

| Idea | Status |
| --- | --- |
| Custom continuous manual-session recorder as the primary journal | Not the shipped architecture on `main`; TradesViz REST snapshots + local private trees are the current manual-fill path |
| Production order gateway | Out of scope unless an explicit milestone ships it |
| Auth / durable DB for the dashboard | Stubs / deferred — see feature README stubs |

## Reproducibility expectations

- Prefer pinned input snapshots and content hashes over “whatever LATEST points at” when
  publishing claims.
- Fail closed rather than silently truncating pagination or treating extract presence as a join.
- Keep licensed and personal datasets out of git; document how to place them locally instead.

## Related

- [data-sources.md](data-sources.md)
- [research/STATUS.md](research/STATUS.md)
- [engineering-standards.md](engineering-standards.md)
- `.cursor/rules/architecture.mdc` (editor-integrated copy of layer rules)
