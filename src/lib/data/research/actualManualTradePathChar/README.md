# Actual Manual Trade Path Characterization v0

Descriptive characterization of market paths around actual Dec 6–11 2026 BTC15M manual trades.

Depends on private artifacts from the Manual Trade Hybrid Data Integration Pilot (PR #146):

- `data/local-private/manual-trade-hybrid-pilot/tradesviz/snapshot-*`
- `data/local-private/manual-trade-hybrid-pilot/reports/episodes.json`
- `data/local-private/manual-trade-hybrid-pilot/kalshi-eye/parquet/bbo-*.parquet`

## Run (local private only)

```bash
npm run research:actual-manual-trade-path-char
```

Writes gitignored artifacts to:

`data/local-private/manual-trade-hybrid-pilot/path-char-v0/`

- `coverage.json` — full-cohort join / quote coverage
- `per-episode-metrics.json` — hold / post-exit / entry→close excursions + first passages
- `first-passage-matrices.json` — favorable-before-adverse
- `behavior-slices.json` — date / size / entry-price / single vs multi cuts
- `interpretation.json` — descriptive answers (not strategy P&L)
- `report.html` — private visual report
- `summary.json` — rollup + recommended next counterfactual

## Scope boundaries

- Change-by-change BBO only (no 1s midpoint proxies).
- Descriptive path metrics — not alternative strategy P&L.
- No additional paid downloads, live trading, or journal work.
- Personal trading data and licensed KE history stay gitignored.
