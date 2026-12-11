# Causal path characterization v0

**Study id:** `kalshi-kxbtc15m-causal-path-characterization-v0`  
**Role:** exploratory SPENT causal state → subsequent executable bid-path characterization.

Not entry alpha. Not a fitted regime→exit map. Not demonstrated strategy profitability.

## Calendar / inputs

| Item | Value |
| --- | --- |
| Days | 2026-08-17, 18, 19, 25, 26, 09-01, 02, 10 |
| RAW | `/Users/builder/Developer/kalshi-builder2/.../m16-er/raw/` |
| Labels SHA-256 | `7c869cd12d1e3189437db5ec3c3781cee3d988eb36421ef5f9043caddf2cfec7` |
| Candles | Coinbase Exchange **BTC-USD** 1m (`close=open+59999ms`) ≠ TradingView BTCUSDC |
| Warmup | ≥200 contiguous completed bars before first eligible \(t\) |

## Frozen feature / contrast rules

- Continuous F1–F6 always retained; descriptive buckets retained.
- **No F1 tertiles.** Fixed magnitude + signed classes; primary strong vs weak uses `strongFavorable` vs `weak` only.
- Mid-ER excluded from high vs low ER primary contrast.
- Primary contrasts: high/low ER; strongFavorable/weak F1; compress/expand; tight/nontight; ER within F1 strata; F4 within ER strata.
- Full cross-tabs are secondary descriptive only.
- Price/time conditioning via predeclared ask × TTE bands; structurally unreachable targets distinguished.
- First-passage statuses: favorable-first / adverse-first / neither-by-close / unobservable-ordering / structurally-unreachable.
- +5¢ landmark continuation is **conditional**; giveback ≠ entry loss.

## Run

```bash
npm run research:causal-path-characterization-fetch-candles
npm run research:causal-path-characterization -- \
  --raw-root /Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/raw \
  --labels /Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/work/settlement-friction-label-backfill/settlement-labels.jsonl
```

Artifacts: `data/research-results/external-kalshi-data-audit/causal-path-characterization-v0/`
