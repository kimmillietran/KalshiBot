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
v0 reported post-exit **vs entry only**. Audit adds **vs liquidation** separately. Settlement / missing-through-close paths are censored in aggregates.

### 5. Displayed quantity at excursions
Depth feasibility attached to MFE and MAE extrema, not only first-passage.

### 6–8. Censoring, equal timestamps, single-entry comparability
Documented in regenerated `coverage.json` / `interpretation.json`. Pooled 93 single-entry episodes are **not** a homogeneous cohort across size × entry-price.

### Exit-policy selection note
Do **not** condition prospective exit-policy evaluation on the retrospectively observed subset that eventually reached a favorable threshold.


## Audit1 empirical results (local private regen)

- `medianHoldInvalidMs = 0` / `medianHoldInvalidFraction = 0` — invalid TOB events are almost entirely **outside the hold** (lifecycle open/settlement); median lifecycle-outside-hold invalid ≈ 35s.
- `+10 before −5` on single-entry remains ≈ **8.6%** with `structuralFav=0` for +10 (contract-cap unreachable does not inflate the rate).
- Post-exit dual baseline: vs entry ≈99% +MFE / ≈80% −MAE (uncensored); vs liquidation ≈97% +MFE / ≈100% −MAE.
- Settlement/missing post-exit censored: 32 episodes.
