# Actual Manual Trade Entry Quality Characterization v0

**Study id:** `actual-manual-trade-entry-quality-char-v0`  
**Status:** exploratory / do-not-promote (December cohort already examined)

## Question

Are technical and market conditions observable at actual BTC15M entries associated with materially different subsequent price paths and trading outcomes?

Descriptive only — not entry-rule optimization.

## Cohort

| Cohort | N (approx) | Use |
| --- | --- | --- |
| All joined episodes | 152 | Entry-context characterization |
| Single-entry | 93 | Primary forward-path + frozen exit-policy joins |
| Multi-entry | 59 | Coverage; initial vs scale-in distinguished |

Intent-to-treat: do not condition inclusion on favorable future movement.

## Features (causal at entry)

Completed 1m bars only (`closeTimeMs < entryMs`). Spot from Kalshi Eye `spot-BTC` Coinbase mid (BRTI separate). Session **mean** of typical price — not volume VWAP (no trade tape).

See `ENTRY_QUALITY_TV_PARITY_NOTES` in `spec.ts` and `AVAILABILITY.md`.

## Outcomes

Actual net / per-contract P&L; hold MFE/MAE; forward 15/30/60/120s excursions; fav-before-adv; frozen exit-policy P0/P3 (single-entry); missingness.

## Forbidden

Threshold search, classifiers, composite signals, retrospective profitable subsets, new paid downloads, live trading, additional exit-policy variants.
