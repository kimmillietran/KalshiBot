# Data sources

This document reconciles the **data planes** KalshiBot actually uses. Always distinguish
**what was observed** from **what was simulated**.

## Quick taxonomy

| Kind | Meaning | Example |
| --- | --- | --- |
| Actual historical execution | A real fill from a journal / broker export | TradesViz REST execution row |
| Observed market quote | Historical displayed BBO / depth at a timestamp | Kalshi Eye change-BBO Parquet; CryptoStruct books |
| Simulated executable opportunity | Strategy logic marks an entry/exit at observed quotes | Harness / pilot “would-have” marks |
| Hypothetical passive fill | Assumes resting liquidity would have traded | Often **unproven** — label explicitly |
| Official settlement | Kalshi market settlement / expiration value | Official labels used in hold-to-settlement evals |
| BTC exchange price | Coinbase (or other) mid/trades | Live dashboard feed; research candle joins |
| BRTI / RTI path | Settlement-index style samples | **Not** the same as Coinbase mid; often incomplete historically |

## Kalshi native market data

- **Live (dashboard BFF):** `src/app/api/kalshi/*` proxies public Kalshi HTTP for active
  markets / orderbooks. No API key required for the core public paths used by the UI.
- **Capture / WS studies:** Research and capture tooling under `scripts/` and
  `src/lib/data/research/*` for forward capture health, quality validation, and WS spikes.
  Authenticated capture needs credentials configured locally — never commit them.

## CryptoStruct historical data

Used heavily for SPENT-day books and replay-oriented M17 studies. Treat vendor zips /
derived JSONL as **immutable inputs** once ingested. Coverage ≠ settlement-state
completeness (BRTI/banked paths may be missing even when books exist).

## External BTC exchange data

- **Live UI:** Coinbase public API via `src/app/api/btc/*`.
- **Research:** Coinbase candles and related fetches used for delayed-repricing / path
  studies. Exchange mid is a research feature input — **not** official Kalshi settlement.

## TradesViz REST (manual journal snapshots)

On `main`, the manual-trade hybrid pilot snapshots journal trades/executions via
**TradesViz HTTP REST** (not MCP):

- Scripts: `npm run research:manual-trade-hybrid-tv-snapshot`
- Account id: gitignored local config or `TRADESVIZ_ACCOUNT_ID` (not hardcoded)
- Fail closed on non-200, truncated pagination, or empty executions; publish `LATEST`
  only after validation
- Private tree: `data/local-private/manual-trade-hybrid-pilot/tradesviz/`

Normalize into provider-neutral `ExecutionEvent` / `PositionEpisode` types before joining.

## Kalshi Eye historical Parquet

Licensed/change-BBO and related datasets land locally under private paths, e.g.
`data/local-private/manual-trade-hybrid-pilot/kalshi-eye/parquet/`.

- Studies should read **on-disk** Parquet/JSONL extracts for determinism.
- Extract helper: `npm run research:manual-trade-hybrid-extract-bbo` (pyarrow).

## Kalshi Eye MCP

Useful for:

- Searching series / events / markets
- Checking recording status
- Listing dataset files and obtaining **download links**

Not a substitute for:

- Deterministic backtests (network/MCP availability would break reproducibility)
- Silent substitution for missing local files

## Quote adapters and ExecutableQuote

Adapters map vendor rows → shared `ExecutableQuote` (cents, sizes, clocks, fail-closed).
Manual-trade joins use change-by-change BBO; 1s snapshots may exist as supplementary depth
but are not the primary join clock unless a study says so.

Missing sizes should be flagged as unknown — do not treat placeholder `0` as “empty book.”

## Snapshots, manifests, reproducibility

- Prefer content-addressed or manifest-listed inputs.
- Shared read-only inputs can be symlinked across worktrees; mutable outputs should be
  isolated per study/run when concurrent agents run.
- Do not commit personalized trading reports or licensed datasets.

## Related

- [architecture.md](architecture.md)
- [research/STATUS.md](research/STATUS.md)
- `src/lib/data/research/manualTradeHybridPilot/README.md`
