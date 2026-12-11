# kalshi-kxbtc15m-post-plus5-execution-aware-econ-v0

Bounded exploratory execution-aware comparison of a small outcome-informed target/giveback policy set versus immediate liquidation at the first executable +5¢ landmark (PR #141 cohort). Policies were selected after seeing the continuation matrix — not independently preregistered. Simulated executable bids with STANDARD taker fees and delay sensitivity; zero-delay is an idealized reference, not proof of tradability. Not an exit-policy fit, not independent confirmation, not demonstrated strategy profitability. G≤8 day clusters remain fragile.

- Generated: 2026-12-11T05:12:38.970Z
- Code SHA: `504648c35afeeca73324badb3082eaf066071893`
- Analysis: `post-plus5-execution-aware-econ-v0.1`
- Fee contract: `2c1059ecc142dd6ca9b82375e03fd84b42f55ce6d6f1435a667111eea2d0548f`
- Frozen median time-to-+5 cut: 49545 ms

## Policy selection disclosure

Candidate continuation policies were chosen after inspecting the PR #141 target×giveback matrix (outcome-informed exploratory selections). They are not independently preregistered hypotheses. Do not search additional target/stop combinations to rescue disappointing results.

## Parent verification

```json
{
  "matrixMergeCommit": "504648c35afeeca73324badb3082eaf066071893",
  "matrixExactHead": "18e082573a677a122be126bfb9ce43489e8b7d1e",
  "nObservations": 757,
  "nParentLandmarks": 696,
  "nRebuiltLandmarks": 696,
  "rebuiltFromQuoteCache": 696,
  "missingQuotePath": 0,
  "quoteCacheEnrichmentReason": "Parent path-events.jsonl.gz retains subsampled BBO-change events and does not reliably cover post-+5¢ paths (empirically ≪5 post-landmark executable prints for most landmarks). Fine target/giveback first-passage requires the parent sparse executable-quote JSONL cache (gitignored local reuse of #140 ingest).",
  "inputHashes": {
    "observationJsonl": "1bd32967c3d88e69885ce7c9fbc5a537c8b1ebd9ed0e86526daeb1b57f846b34",
    "continuationJsonl": "ff87f86edbfe43ee5c0ad115873e97a1b9701c8b6f57a0ccb5ad5ea2034c583d",
    "frozenSpec": "972c0b3f60fde781524a72ee1ffc054de380855f141e93a622f679378931ff16",
    "causalReport": "9587df7c1c30d16cac949bd7c8d77bad3d6e5b00eeed6756fee6b748df204a4b",
    "matrixReport": "fb7ca960e396d1ae2c5839550c0ec6bb51d56a03a6850e2ae0c4f2c9f39a1dee"
  },
  "policySelectionDisclosure": "Candidate continuation policies were chosen after inspecting the PR #141 target×giveback matrix (outcome-informed exploratory selections). They are not independently preregistered hypotheses. Do not search additional target/stop combinations to rescue disappointing results."
}
```

## 1. Prior PR #141 incremental economics (fee-naive)

These are mean `(crossingBid − landmarkBid)` from the continuation matrix — not fee-aware, not latency-aware, not paired net vs liquidation.

```json
[
  {
    "mode": "landmark-fixed",
    "targetVsEntryCents": 10,
    "givebackCents": 3,
    "meanIncrementalVsLandmarkCents": 0.7442528735632183,
    "pFavorableFirst": 0.47270114942528735,
    "pGivebackFirst": 0.5272988505747126,
    "n": 696,
    "note": "fee-naive crossingBid−landmarkBid; not paired net P&L"
  },
  {
    "mode": "landmark-fixed",
    "targetVsEntryCents": 15,
    "givebackCents": 5,
    "meanIncrementalVsLandmarkCents": 0.9511400651465798,
    "pFavorableFirst": 0.3990228013029316,
    "pGivebackFirst": 0.6009771986970684,
    "n": 696,
    "note": "fee-naive crossingBid−landmarkBid; not paired net P&L"
  },
  {
    "mode": "landmark-fixed",
    "targetVsEntryCents": 20,
    "givebackCents": 5,
    "meanIncrementalVsLandmarkCents": 1.2840909090909092,
    "pFavorableFirst": 0.3162878787878788,
    "pGivebackFirst": 0.6837121212121212,
    "n": 696,
    "note": "fee-naive crossingBid−landmarkBid; not paired net P&L"
  },
  {
    "mode": "landmark-fixed",
    "targetVsEntryCents": 30,
    "givebackCents": 10,
    "meanIncrementalVsLandmarkCents": 2.751497005988024,
    "pFavorableFirst": 0.3652694610778443,
    "pGivebackFirst": 0.6347305389221557,
    "n": 696,
    "note": "fee-naive crossingBid−landmarkBid; not paired net P&L"
  },
  {
    "mode": "trailing-peak",
    "targetVsEntryCents": 15,
    "givebackCents": 5,
    "meanIncrementalVsLandmarkCents": 1.0602605863192183,
    "pFavorableFirst": 0.2280130293159609,
    "pGivebackFirst": 0.7719869706840391,
    "n": 696,
    "note": "fee-naive crossingBid−landmarkBid; not paired net P&L"
  }
]
```

## 2. Execution-aware paired policy results (qty=1, delay=0)

| Policy | n | G | meanΔ¢ | medianΔ¢ | dayMeanΔ¢ | CI95 | pTarget | class |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| Continue to +10¢ / fixed 3¢ landmark giveback | 696/696 | 8 | 1.614 | 0.000 | 1.611 | [1.296, 1.925] | 0.473 | results-sensitive-to-latency-or-fees |
| Continue to +15¢ / fixed 5¢ landmark giveback | 696/696 | 8 | 2.201 | -2.000 | 2.201 | [1.903, 2.499] | 0.352 | results-sensitive-to-latency-or-fees |
| Continue to +20¢ / fixed 5¢ landmark giveback | 696/696 | 8 | 2.714 | -3.000 | 2.716 | [2.341, 3.090] | 0.240 | positive-but-fragile-exploratory |
| Continue to +30¢ / fixed 10¢ landmark giveback | 696/696 | 8 | 3.842 | -7.000 | 3.826 | [3.089, 4.564] | 0.175 | may-justify-future-independent-confirmation |
| Continue to +15¢ / 5¢ running-peak trailing giveback | 696/696 | 8 | 2.325 | 1.000 | 2.324 | [1.953, 2.696] | 0.201 | results-sensitive-to-latency-or-fees |

## 3. Fee + latency sensitivity (qty=1 continuation policies)

| Policy | delay | meanΔ¢ | dayMeanΔ¢ | CI95 | unresolved | class |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| cont_p10_gb3_fixed | 0 | 1.614 | 1.611 | [1.296, 1.925] | 0 | results-sensitive-to-latency-or-fees |
| cont_p10_gb3_fixed | 1000 | 0.091 | 0.082 | [-0.686, 0.849] | 0 | results-sensitive-to-latency-or-fees |
| cont_p10_gb3_fixed | 3000 | 0.066 | 0.059 | [-0.633, 0.752] | 0 | results-sensitive-to-latency-or-fees |
| cont_p10_gb3_fixed | 5000 | -0.124 | -0.133 | [-0.796, 0.531] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_fixed | 0 | 2.201 | 2.201 | [1.903, 2.499] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_fixed | 1000 | 0.042 | 0.037 | [-0.545, 0.620] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_fixed | 3000 | 0.078 | 0.076 | [-0.378, 0.531] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_fixed | 5000 | -0.078 | -0.084 | [-0.578, 0.409] | 0 | results-sensitive-to-latency-or-fees |
| cont_p20_gb5_fixed | 0 | 2.714 | 2.716 | [2.341, 3.090] | 0 | positive-but-fragile-exploratory |
| cont_p20_gb5_fixed | 1000 | 0.203 | 0.197 | [-0.541, 0.936] | 0 | positive-but-fragile-exploratory |
| cont_p20_gb5_fixed | 3000 | 0.221 | 0.216 | [-0.407, 0.839] | 0 | positive-but-fragile-exploratory |
| cont_p20_gb5_fixed | 5000 | 0.079 | 0.068 | [-0.605, 0.741] | 0 | positive-but-fragile-exploratory |
| cont_p30_gb10_fixed | 0 | 3.842 | 3.826 | [3.089, 4.564] | 0 | may-justify-future-independent-confirmation |
| cont_p30_gb10_fixed | 1000 | 1.167 | 1.147 | [-0.024, 2.317] | 0 | positive-but-fragile-exploratory |
| cont_p30_gb10_fixed | 3000 | 1.205 | 1.188 | [0.098, 2.277] | 0 | positive-but-fragile-exploratory |
| cont_p30_gb10_fixed | 5000 | 0.984 | 0.963 | [-0.244, 2.171] | 0 | positive-but-fragile-exploratory |
| cont_p15_gb5_trail | 0 | 2.325 | 2.324 | [1.953, 2.696] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_trail | 1000 | -0.270 | -0.273 | [-0.956, 0.410] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_trail | 3000 | -0.155 | -0.156 | [-0.714, 0.401] | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_trail | 5000 | -0.205 | -0.212 | [-0.675, 0.251] | 0 | results-sensitive-to-latency-or-fees |

## 4. Five-contract depth sensitivity (delay=0)

| Policy | n | meanΔ¢ | unresolved | class |
| --- | ---: | ---: | ---: | --- |
| cont_p10_gb3_fixed | 696/696 | 1.571 | 0 | results-sensitive-to-latency-or-fees |
| cont_p15_gb5_fixed | 696/696 | 2.152 | 0 | results-sensitive-to-latency-or-fees |
| cont_p20_gb5_fixed | 696/696 | 2.642 | 0 | positive-but-fragile-exploratory |
| cont_p30_gb10_fixed | 696/696 | 3.697 | 0 | may-justify-future-independent-confirmation |
| cont_p15_gb5_trail | 696/696 | 2.278 | 0 | results-sensitive-to-latency-or-fees |

## 5. Distributions (primary +15/gb5 fixed, qty=1, delay=0)

- Incremental: mean=2.201 median=-2.000 p10=-4.000 p90=11.000 min=-6.000 max=13.000
- Giveback exits: mean=-5.047 median=-5.000 worst=-10.000 p10=-5.000
- Hold ms: median=33848 p90=190852
- Win/loss/tie: 293/392/11; avg win=9.867 avg loss=-3.467
- Full-position mean net: policy=3.022 liquidate=0.820
- All-entry incremental bounds mean: [2.201, 2.201]

## 6. Conditional strata (+15/gb5 fixed, qty=1, delay=0)

| Stratum | Group | n | G | meanΔ¢ | pTarget | note |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| entry-ask-band | ask_le_40 | 1 | 1 | 11.000 | 1.000 | Below N/G floor — exploratory only; not a subgroup winner selection. |
| entry-ask-band | ask_40_to_60 | 149 | 8 | 2.282 | 0.416 | Predeclared stratum; cutpoints not optimized. |
| entry-ask-band | ask_gt_60 | 546 | 8 | 2.163 | 0.333 | Predeclared stratum; cutpoints not optimized. |
| landmark-bid-band | landmark_le_55 | 31 | 7 | 3.032 | 0.484 | Predeclared stratum; cutpoints not optimized. |
| landmark-bid-band | landmark_56_70 | 208 | 8 | 1.639 | 0.375 | Predeclared stratum; cutpoints not optimized. |
| landmark-bid-band | landmark_gt_70 | 457 | 8 | 2.400 | 0.333 | Predeclared stratum; cutpoints not optimized. |
| remaining-tte | tte_ge_360s | 612 | 8 | 2.088 | 0.348 | Predeclared stratum; cutpoints not optimized. |
| remaining-tte | tte_lt_360s | 84 | 8 | 3.024 | 0.381 | Predeclared stratum; cutpoints not optimized. |
| updated-er | updatedER_ge_0.55 | 41 | 8 | 3.244 | 0.293 | Predeclared stratum; cutpoints not optimized. |
| updated-er | updatedER_lt_0.35 | 521 | 8 | 2.202 | 0.369 | Predeclared stratum; cutpoints not optimized. |
| time-to-plus5 | fast_le_median | 348 | 8 | 1.626 | 0.339 | Predeclared stratum; cutpoints not optimized. |
| time-to-plus5 | slow_gt_median | 348 | 8 | 2.776 | 0.365 | Predeclared stratum; cutpoints not optimized. |

## 7. Recommendation

At least one continuation policy flips sign under latency sensitivity. Do not treat zero-delay positives as tradable. Next step: freeze a single delay+fee scenario and preregister an independent confirmation sample — or stop if no delay remains positive.

## Caveats

- Eight-day SPENT sample; day-cluster dependence.
- Outcome-informed policy selection (not preregistered).
- Zero-delay idealized; delayed fills use observability tolerance 250ms.
- Unresolved exits retained via all-entry terminal-payout bounds.
- Settlement used when fill missing and parent settlement label present.

