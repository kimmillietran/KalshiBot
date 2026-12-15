# Path-char v0 correctness audit

## Findings and fixes

### 1. Invalid-book observations on every episode
**Cause:** Coverage counted any fail-closed TOB sample in the full entry→close span. Near open/settlement, YES bid or ask is often null.

**Fix:** Prevailing-book **duration** between change-BBO events. Report `holdInvalidMs` / `holdInvalidFraction` separately from `lifecycleOutsideHoldInvalidMs`.

### 2. MFE / MAE / first-passage vs invalid intervals
Invalid quotes are **skipped** (fail-closed); marks are not interpolated. Depth feasibility recorded at MFE/MAE extrema.

### 3. Favorable-before-adverse (~9% for +10 before −5)
Structurally unreachable = contract-cap below threshold or no valid book. For +10¢, contract-cap unreachability was **0/93** — the ~9% was **not** inflated by structural +10 unreachability. Aggregators exclude structural cells; equal timestamps → `ambiguous_equal_timestamp`.

### 4. Post-exit excursion reference
v0 reported post-exit **vs entry only**. Audit adds **vs liquidation** separately and starts the post-exit window **strictly after** `closed_at_ms` (prevailing as-of book seeded at exit+1ms for change-BBO carry-forward). Settlement / missing-through-close paths are censored in aggregates.

**Q3:** Truncated-upside evidence uses **vs liquidation** after exit. Vs-entry MFE>0 is descriptive only and is **not** evidence that exits truncated further upside.

### 5. Displayed quantity at excursions
Depth feasibility attached to MFE and MAE extrema, not only first-passage.

### 6–8. Censoring, equal timestamps, single-entry comparability
Documented in regenerated `coverage.json` / `interpretation.json`. Pooled 93 single-entry episodes are **not** a homogeneous cohort across size × entry-price.

### Exit-policy selection note
Do **not** condition prospective exit-policy evaluation on the retrospectively observed subset that eventually reached a favorable threshold.


## Audit empirical results (local private regen)

Numbers below are overwritten by each private regen (`interpretation.json` / `before-after.json`). Do not treat committed prose as the live cohort scorecard.

- Hold invalid duration (not raw event counts) is the coverage diagnostic; lifecycle-outside-hold invalid often dominates.
- `+10 before −5` uses structural-fav and nEligible denominators separately; contract-cap unreachability must be reported, not silently dropped.
- Post-exit primary claim is **vs liquidation after exit**; vs-entry continuation shares are secondary and not truncated-upside proof.
- Hold / first-passage walks seed the prevailing as-of quote at window open so change-BBO carry-forward is respected.
