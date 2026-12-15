# Actual Manual Trade Exit-Policy Comparison v0

Frozen counterfactual exit policies on **actual** Dec 6–11 BTC15M entries.

## Run (private)

```bash
npm run research:actual-manual-trade-exit-policy-compare
```

Writes gitignored artifacts to:

`data/local-private-out/exit-policy-compare-v0/`

Requires existing path-char-v0 + KE parquet under `data/local-private/manual-trade-hybrid-pilot/`.

## Spec

See `SPEC.md`. Policies P0–P6 and delays are frozen — do not optimize on this cohort.
