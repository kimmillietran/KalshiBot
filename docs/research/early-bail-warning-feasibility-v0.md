# Early-bail warning feasibility v0

Follow-up to merged `#140`/`#141` (and independent of a `#142` appendix).

**Question:** After the first executable +5¢ landmark, do Kalshi liquidity
deterioration and/or completed 1m BTC EMA9/21 separation contraction provide
advance warning of material giveback (A5 = landmark−5¢ within 180s)?

## Run

```bash
npm run research:early-bail-warning-feasibility
```

Uses `#141` landmarks, `#140` 1m candles, and a read-only sparse quote cache
(defaults to sibling `kalshi-builder2` cache when present).

Artifacts: `data/research-results/external-kalshi-data-audit/early-bail-warning-feasibility-v0/`
