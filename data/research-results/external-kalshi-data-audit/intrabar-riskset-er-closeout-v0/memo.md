# Intrabar risk-set ER closeout diagnostic

- Study: `kalshi-kxbtc15m-intrabar-riskset-er-closeout-v0`
- Analysis: `intrabar-riskset-er-closeout-v0.1`
- Pinned paths artifact: `9af190dbf33d5e0599c473919d2a794babc9427e` (PR #144)
- Generated: 2026-12-11T06:58:55.308657Z

## Disclaimer

Exploratory Friday-only (G≤5 SPENT) closeout diagnostic on retained PR #144 market-path artifacts (pinned 9af190d). Prospective risk-set ER15/ER30 at t∈{5s,15s,30s}. Adapter-clock; cross-venue sync unverified. Contemporaneous executable contract bid is NOT in the retained artifact — this cannot establish incremental information beyond contract-price movement. No threshold optimization, exit rule, or fee P&L.

## Question

After excluding paths already past A5 (and requiring observability + valid BTC features), does ER15/ER30 at t∈{5s,15s,30s} still associate with *subsequent* A5 — or was the reported 0.438 vs 0.606 ER30 gap mostly temporal contamination?

## Risk-set rules

- no A5 at or before t
- market open at t (landmark+t < close)
- not fail-closed with unknown timing
- btcMarks@t present with finite ER15 and ER30

**Unavailable:** contemporaneous executable contract bid / live distance from landmark (artifact has landmark-only `contractAtLandmark`).

## Results by decision time

### t = +5s

- Risk set N=335 (G=5); excluded 33: `{'a5_at_or_before_t': 33}`
- **Landmark-relative horizon (through min(120s, close))**
  - Outcomes: event=191, non_event=144, unresolved=0 `{}`
  - ER30 mean event/non_event: 0.537 / 0.548 (Δ=-0.011; n=191/144)
  - ER15 Δ=-0.069; momShort Δ=-0.000
  - Remaining TTE mean event/non_event: 505530 / 498212 ms
  - Day-clustered ER30 mean Δ (event−non_event): -0.017 (G_both=5; diffs=['0.012', '-0.087', '-0.065', '-0.056', '0.109'])
- **Fixed +30s forward window**
  - Outcomes: event=114, non_event=221, unresolved=0 `{}`
  - ER30 mean event/non_event: 0.518 / 0.554 (Δ=-0.037; n=114/221)
  - ER15 Δ=-0.092; momShort Δ=-0.000
  - Remaining TTE mean event/non_event: 498543 / 504366 ms
  - Day-clustered ER30 mean Δ (event−non_event): -0.044 (G_both=5; diffs=['-0.008', '-0.084', '-0.021', '-0.026', '-0.081'])

### t = +15s

- Risk set N=278 (G=5); excluded 90: `{'a5_at_or_before_t': 90}`
- **Landmark-relative horizon (through min(120s, close))**
  - Outcomes: event=134, non_event=144, unresolved=0 `{}`
  - ER30 mean event/non_event: 0.510 / 0.606 (Δ=-0.096; n=134/144)
  - ER15 Δ=-0.029; momShort Δ=-0.000
  - Remaining TTE mean event/non_event: 500428 / 488212 ms
  - Day-clustered ER30 mean Δ (event−non_event): -0.087 (G_both=5; diffs=['-0.119', '-0.109', '-0.069', '-0.157', '0.020'])
- **Fixed +30s forward window**
  - Outcomes: event=71, non_event=207, unresolved=0 `{}`
  - ER30 mean event/non_event: 0.429 / 0.605 (Δ=-0.176; n=71/207)
  - ER15 Δ=-0.007; momShort Δ=-0.000
  - Remaining TTE mean event/non_event: 485077 / 497195 ms
  - Day-clustered ER30 mean Δ (event−non_event): -0.148 (G_both=5; diffs=['-0.211', '-0.109', '-0.094', '-0.242', '-0.086'])

### t = +30s

- Risk set N=233 (G=5); excluded 135: `{'a5_at_or_before_t': 135}`
- **Landmark-relative horizon (through min(120s, close))**
  - Outcomes: event=89, non_event=144, unresolved=0 `{}`
  - ER30 mean event/non_event: 0.377 / 0.442 (Δ=-0.065; n=89/144)
  - ER15 Δ=0.039; momShort Δ=-0.000
  - Remaining TTE mean event/non_event: 491251 / 473212 ms
  - Day-clustered ER30 mean Δ (event−non_event): -0.070 (G_both=5; diffs=['-0.178', '-0.062', '0.019', '-0.040', '-0.088'])
- **Fixed +30s forward window**
  - Outcomes: event=48, non_event=185, unresolved=0 `{}`
  - ER30 mean event/non_event: 0.285 / 0.452 (Δ=-0.167; n=48/185)
  - ER15 Δ=0.027; momShort Δ=-0.000
  - Remaining TTE mean event/non_event: 481994 / 479612 ms
  - Day-clustered ER30 mean Δ (event−non_event): -0.179 (G_both=5; diffs=['-0.524', '-0.077', '-0.048', '-0.064', '-0.184'])

## Interpretation

Pooled PR #144 continuousAssociations ER30 (0.438 vs 0.606) included 90/224 A5 paths that had already experienced A5 before +15s. This risk-set pass removes that contamination.

Landmark-only contract strata and remaining TTE are reported in `results.json`. They are **not** contemporaneous bid controls.

## Closeout verdict

- **Label:** `primarily_explained_by_temporal_contamination`
- **Detail:** The audited pooled ER30@+15s association is primarily temporal contamination (90 pre-+15s A5 paths; at t=5s risk-set forward-30s Δ=-0.037). Residual lower ER30 among later survivors (forward-30s Δ@15s=-0.176, Δ@30s=-0.167) is material-but-uncertain under G≤5 without contemporaneous bid — not a basis for another cycle.
- **Recommend:** `close_research_branch`
- **Further work:** None
- No further investigation automatically justified: live contract bid absent from artifact; adding it would be a new data dependency, not a continuation of this closeout.
