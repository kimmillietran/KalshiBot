# kalshi-kxbtc15m-post-plus5-continuation-matrix-v0

Bounded exploratory post-+5¢ target-versus-giveback characterization on the causal-path-characterization-v0 landmark cohort. Simulated executable bids at observed quotes only. Not an exit-policy fit, not independent confirmation, not demonstrated strategy profitability. Immediate liquidation at the observed landmark bid is the comparison baseline. G≤8 day clusters remain fragile.

- Generated: 2026-12-11T04:41:55.519Z
- Code SHA: `899591e49edbffb5c8e4e48ebf84f9ea8301c3dc`
- Analysis: `post-plus5-continuation-matrix-v0.1`
- Frozen median time-to-+5 cut: 50027 ms

## Parent verification (PR #140)

```json
{
  "mergeCommit": "723221d589867f2ee89b582854a77ef643437f4b",
  "exactHead": "36a3d7e86e4a6f192d8eb38db0217380e247a628",
  "nObservations": 757,
  "nParentLandmarks": 696,
  "nRebuiltLandmarks": 696,
  "rebuiltFromQuoteCache": 696,
  "missingQuotePath": 0,
  "terminologyNote": "PR #140 review relabeled material contrasts without CI to material-but-uncertain-exploratory. Meeting N/G + materiality is not statistical evidence excluding zero.",
  "quoteCacheEnrichmentReason": "Parent path-events.jsonl.gz retains subsampled BBO-change events and does not reliably cover post-+5¢ paths (empirically ≪5 post-landmark executable prints for most landmarks). Fine target/giveback first-passage requires the parent sparse executable-quote JSONL cache (gitignored local reuse of #140 ingest).",
  "inputHashes": {
    "observationJsonl": "1bd32967c3d88e69885ce7c9fbc5a537c8b1ebd9ed0e86526daeb1b57f846b34",
    "continuationJsonl": "ff87f86edbfe43ee5c0ad115873e97a1b9701c8b6f57a0ccb5ad5ea2034c583d",
    "frozenSpec": "972c0b3f60fde781524a72ee1ffc054de380855f141e93a622f679378931ff16",
    "parentReport": "9587df7c1c30d16cac949bd7c8d77bad3d6e5b00eeed6756fee6b748df204a4b"
  }
}
```

## Landmark-fixed matrix (excerpt: target×giveback → P(fav-first) among evaluable)

| target | gb | n | pFav | pGB | meanInc¢ | class counts unreachable/already |
| ---: | ---: | ---: | ---: | ---: | ---: | --- |
| +10 | 3 | 696 | 0.473 | 0.527 | 4.480 | U0/A0 |
| +10 | 5 | 696 | 0.588 | 0.412 | 4.348 | U0/A0 |
| +10 | 10 | 696 | 0.697 | 0.303 | 4.016 | U0/A0 |
| +15 | 3 | 696 | 0.313 | 0.687 | 8.316 | U82/A0 |
| +15 | 5 | 696 | 0.399 | 0.601 | 8.055 | U82/A0 |
| +15 | 10 | 696 | 0.539 | 0.461 | 7.410 | U82/A0 |
| +20 | 3 | 696 | 0.233 | 0.767 | 11.992 | U168/A0 |
| +20 | 5 | 696 | 0.316 | 0.684 | 11.657 | U168/A0 |
| +20 | 10 | 696 | 0.456 | 0.544 | 10.835 | U168/A0 |
| +30 | 3 | 696 | 0.174 | 0.826 | 18.524 | U362/A0 |
| +30 | 5 | 696 | 0.251 | 0.749 | 18.072 | U362/A0 |
| +30 | 10 | 696 | 0.365 | 0.635 | 16.922 | U362/A0 |

## Trailing-peak matrix (same excerpt)

| target | gb | n | pFav | pGB | meanInc¢ |
| ---: | ---: | ---: | ---: | ---: | ---: |
| +10 | 3 | 696 | 0.333 | 0.667 | 4.569 |
| +10 | 5 | 696 | 0.484 | 0.516 | 4.453 |
| +10 | 10 | 696 | 0.671 | 0.329 | 4.135 |
| +15 | 3 | 696 | 0.116 | 0.884 | 8.642 |
| +15 | 5 | 696 | 0.228 | 0.772 | 8.445 |
| +15 | 10 | 696 | 0.446 | 0.554 | 7.865 |
| +20 | 3 | 696 | 0.049 | 0.951 | 12.470 |
| +20 | 5 | 696 | 0.114 | 0.886 | 12.282 |
| +20 | 10 | 696 | 0.299 | 0.701 | 11.561 |
| +30 | 3 | 696 | 0.006 | 0.994 | 19.281 |
| +30 | 5 | 696 | 0.027 | 0.973 | 19.042 |
| +30 | 10 | 696 | 0.132 | 0.868 | 18.260 |

## Predeclared landmark-state contrasts (+15 / gb5 landmark-fixed)

- **updated-er-high-vs-low** updatedER≥0.55 vs updatedER<0.35: Δpp=7.664 (n 25/476) → `evidence-against-material-association` — |pp| below 10pp materiality reference.
- **time-to-plus5-fast-vs-slow** timeTo+5≤50027ms vs timeTo+5>50027ms: Δpp=-8.695 (n 329/285) → `evidence-against-material-association` — |pp| below 10pp materiality reference.
- **ask-band-er-within** ask_le_40|updatedER≥0.55 vs ask_le_40|updatedER<0.35: Δpp=n/a (n 0/1) → `insufficient-observability-or-sample` — Below N/G contrast floor.
- **ask-band-er-within** ask_40_to_60|updatedER≥0.55 vs ask_40_to_60|updatedER<0.35: Δpp=-10.215 (n 3/124) → `insufficient-observability-or-sample` — Below N/G contrast floor.
- **ask-band-er-within** ask_gt_60|updatedER≥0.55 vs ask_gt_60|updatedER<0.35: Δpp=10.969 (n 22/351) → `material-but-uncertain-exploratory` — Material |pp| difference under G≤8 fragility; no CI excluding zero claimed.
- **remaining-tte-band** tte_360_600 vs tte_180_360: Δpp=-5.844 (n 543/71) → `evidence-against-material-association` — |pp| below 10pp materiality reference.

## Representative paths (deterministic quantiles of incremental ¢)

- {"marketTicker":"KXBTC15M-26SEP010100-00","side":"YES","referenceAskCents":76,"landmarkBidCents":83,"status":"giveback-first","incrementalVsLandmarkCents":-10,"timeToPlus5Ms":326441,"updatedEfficiency15":0.047415998635487205}
- {"marketTicker":"KXBTC15M-26AUG172100-00","side":"NO","referenceAskCents":67,"landmarkBidCents":72,"status":"giveback-first","incrementalVsLandmarkCents":10,"timeToPlus5Ms":5130,"updatedEfficiency15":0.31868245514243365}
- {"marketTicker":"KXBTC15M-26AUG250730-30","side":"YES","referenceAskCents":72,"landmarkBidCents":77,"status":"favorable-first","incrementalVsLandmarkCents":10,"timeToPlus5Ms":6519,"updatedEfficiency15":0.16912230453580152}
- {"marketTicker":"KXBTC15M-26SEP011545-45","side":"NO","referenceAskCents":62,"landmarkBidCents":67,"status":"giveback-first","incrementalVsLandmarkCents":10,"timeToPlus5Ms":105748,"updatedEfficiency15":0.2087058065555509}
- {"marketTicker":"KXBTC15M-26AUG190645-45","side":"NO","referenceAskCents":45,"landmarkBidCents":51,"status":"giveback-first","incrementalVsLandmarkCents":26,"timeToPlus5Ms":356537,"updatedEfficiency15":0.42639098411578774}

## Limitations

- SPENT / G≤8; no CI excluding zero claimed for contrasts.
- Immediate liquidation baseline ignores fees unless noted in appendix.
- Crossing bids include overshoot; stops are not fillable at exact levels.
- Parent path-events insufficient; quote-cache enrichment required (documented).
- Not an authorization to deploy an exit policy.
- STALE UNTIL REGEN: committed meanInc / representative paths / matrix-rows
  incrementalVsLandmarkCents for giveback-first can be overwritten by a later
  target print (crossingBid kept first-event only in code after LRM fix).
  Re-run `npm run research:post-plus5-continuation-matrix` with parent quote cache.
