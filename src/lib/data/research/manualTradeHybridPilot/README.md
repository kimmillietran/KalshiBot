# Manual trade hybrid pilot (v0)

Provider-neutral execution/episode types + Kalshi Eye BBO → `ExecutableQuote` adapter
for joining TradesViz journal fills to historical change-by-change books.

## Design

- **Fills:** TradesViz REST snapshots (not MCP) → gitignored `data/local-private/`
- **Books:** Kalshi Eye Parquet on disk; MCP only for discovery / signed URLs
- **IDs:** `trade_id` / `execution_id` are journal IDs scoped to account + snapshot
- **Account config:** journal account id lives in gitignored
  `data/local-private/manual-trade-hybrid-pilot/tradesviz/local-config.json`
  (or `TRADESVIZ_ACCOUNT_ID`) — never hardcoded in source
- **Fees:** `observed` | `estimated_taker` | `unknown_zero` (never infer maker from zero)
- **Settlement:** binary event prices exactly `0` or `1` are settlement-like
- **Quotes:** change-by-change BBO only; missing sizes flagged (`bidSizeKnown` /
  `askSizeKnown`); 1s snaps are supplementary depth
- **Snapshot gate:** fail closed on HTTP ≠ 200, truncated pagination, or missing
  executions; publish `LATEST` only after `decidePublishLatest` succeeds
- **Join gate:** `joined` requires genuine fill→quote temporal alignment (every
  fill as-of aligned, path starts at/before first fill, ≥1 `asof_ok`). A quiet
  change-by-change book may have fewer BBO rows than fills — that is still
  covered. Extract presence alone never passes validation.
- **Window:** episode selection enforces UTC
  `[2026-12-06T00:00:00.000Z, 2026-12-12T00:00:00.000Z)`

## Commands

```bash
# Optional refresh of TradesViz windowed snapshot (requires TRADESVIZ_API_KEY
# + local-config.json / TRADESVIZ_ACCOUNT_ID). Does not publish LATEST on failure.
npm run research:manual-trade-hybrid-tv-snapshot

# Normalize, CSV reconcile, select ≤20 in-window episodes, join if extracts exist
npm run research:manual-trade-hybrid-pilot

# Extract BBO JSONL for selected tickers from local Parquet (requires pyarrow)
npm run research:manual-trade-hybrid-extract-bbo
```

Private reports and licensed Parquet stay under `data/local-private/manual-trade-hybrid-pilot/`
(gitignored). Committed tests use synthetic fixtures only.
