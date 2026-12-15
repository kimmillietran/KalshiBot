# Manual trade hybrid pilot (v0)

Provider-neutral execution/episode types + Kalshi Eye BBO → `ExecutableQuote` adapter
for joining TradesViz journal fills to historical change-by-change books.

## Design

- **Fills:** TradesViz REST snapshots (not MCP) → gitignored `data/local-private/`
- **Books:** Kalshi Eye Parquet on disk; MCP only for discovery / signed URLs
- **IDs:** `trade_id` / `execution_id` are journal IDs scoped to account + snapshot
- **Fees:** `observed` | `estimated_taker` | `unknown_zero` (never infer maker from zero)
- **Quotes:** change-by-change BBO only; 1s snaps are supplementary depth

## Commands

```bash
# Optional refresh of TradesViz windowed snapshot (requires TRADESVIZ_API_KEY)
npm run research:manual-trade-hybrid-tv-snapshot

# Normalize, CSV reconcile, select ≤20 episodes, join if extracts exist
npm run research:manual-trade-hybrid-pilot

# Extract BBO JSONL for selected tickers from local Parquet (requires pyarrow)
npm run research:manual-trade-hybrid-extract-bbo
```

Private reports and licensed Parquet stay under `data/local-private/manual-trade-hybrid-pilot/`
(gitignored). Committed tests use synthetic fixtures only.
