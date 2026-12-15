# actualManualTradeEntryQualityChar

Reusable causal entry-feature extractor + descriptive association helpers for actual Dec 6–11 manual trades.

## Commands

```bash
npm run research:actual-manual-trade-entry-quality-char
```

Writes gitignored artifacts under `data/local-private-out/entry-quality-char-v0/`.

## Tests

```bash
npx vitest run src/lib/data/research/actualManualTradeEntryQualityChar
```

Hermetic coverage: unfinished-candle leakage, RSI/Bollinger construction, forward-horizon censoring, descriptive tertiles (not threshold search).

## Dependencies

- Corrected path-char-v0 `per-episode-metrics.json`
- Kalshi Eye `spot-BTC`, `cf_index` (BRTI), `bbo`, `markets` parquet already under the hybrid pilot
- Frozen exit-policy compare v0 results (optional join; single-entry)
