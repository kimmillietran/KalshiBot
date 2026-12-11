# kalshi-kxbtc15m-causal-path-characterization-v0

Exploratory SPENT state→path characterization on eight weekday M16-ER days. Simulated executable-bid paths at observed quotes only. Not entry alpha, not a fitted regime→exit map, not demonstrated strategy profitability. Coinbase Exchange BTC-USD 1m ≠ TradingView COINBASE:BTCUSDC; no TV parity. CIs / contrasts do not remove SPENT selection or multiple-comparison fragility (G≤8 day clusters).

- Generated: 2026-12-11T04:07:30.268Z
- Code SHA: `a945e572320561a39d30b34062bd586caa696558`
- Analysis version: `causal-path-characterization-v0.1`
- Candle instrument: BTC-USD (Research candles are Coinbase Exchange BTC-USD. TradingView COINBASE:BTCUSDC is a different instrument; no parity claim.)
- F3 tertile cutpoints: {"c1":0.00038953164762903523,"c2":0.0006736923280869157}

## Funnel

```json
{
  "daysScheduled": 8,
  "daysBtcBlocked": 0,
  "marketsScanned": 780,
  "marketsSelected": 757,
  "marketsInsufficientWarmup": 0,
  "marketsIneligible": 23,
  "marketsPathComputed": 757,
  "continuationLandmarks": 696,
  "exclusionCounts": {
    "no-eligible-observation": 22,
    "missing-floor-strike": 1
  }
}
```

## Primary contrasts

| contrast | stratum | metric | nA/nB | gA/gB | meanA | meanB | diff | class |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| high-vs-low-er | — | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 49/514 | 8/8 | 0.3061 | 0.3794 | -7.3255 | evidence-against-material-association |
| high-vs-low-er | — | mean MFE ask-ref ¢ diff | 63/542 | 8/8 | 19.7302 | 24.6402 | -4.9101 | material-but-uncertain-exploratory |
| strongFavorable-vs-weak-f1 | — | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 187/178 | 8/8 | 0.3797 | 0.3989 | -1.9197 | evidence-against-material-association |
| strongFavorable-vs-weak-f1 | — | mean MFE ask-ref ¢ diff | 210/191 | 8/8 | 22.1619 | 24.1047 | -1.9428 | evidence-against-material-association |
| compress-vs-expand | — | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 259/186 | 8/8 | 0.3359 | 0.3925 | -5.6566 | evidence-against-material-association |
| compress-vs-expand | — | mean MFE ask-ref ¢ diff | 271/209 | 8/8 | 24.3801 | 22.8278 | 1.5523 | evidence-against-material-association |
| tight-vs-nontight-book | — | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 696/6 | 8/4 | 0.3635 | 0.5000 | -13.6494 | insufficient-observability-or-sample |
| tight-vs-nontight-book | — | mean MFE ask-ref ¢ diff | 751/6 | 8/4 | 23.4274 | 30.0000 | -6.5726 | insufficient-observability-or-sample |
| high-vs-low-er-within-f1-strata | f1=strongFavorable | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 43/70 | 8/8 | 0.3023 | 0.4429 | -14.0532 | material-but-uncertain-exploratory |
| high-vs-low-er-within-f1-strata | f1=strongFavorable | mean MFE ask-ref ¢ diff | 55/72 | 8/8 | 20.0727 | 24.6667 | -4.5939 | material-but-uncertain-exploratory |
| high-vs-low-er-within-f1-strata | f1=weak | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 1/162 | 1/8 | 0.0000 | 0.4259 | -42.5926 | insufficient-observability-or-sample |
| high-vs-low-er-within-f1-strata | f1=weak | mean MFE ask-ref ¢ diff | 1/175 | 1/8 | 29.0000 | 24.5371 | 4.4629 | insufficient-observability-or-sample |
| compress-vs-expand-within-er-strata | f2=high | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 14/22 | 8/8 | 0.2857 | 0.3182 | -3.2468 | insufficient-observability-or-sample |
| compress-vs-expand-within-er-strata | f2=high | mean MFE ask-ref ¢ diff | 18/29 | 8/8 | 21.2778 | 18.6207 | 2.6571 | insufficient-observability-or-sample |
| compress-vs-expand-within-er-strata | f2=low | P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) | 201/125 | 8/8 | 0.3532 | 0.4240 | -7.0766 | evidence-against-material-association |
| compress-vs-expand-within-er-strata | f2=low | mean MFE ask-ref ¢ diff | 205/136 | 8/8 | 25.9951 | 24.1397 | 1.8554 | evidence-against-material-association |

## Conditional ask×TTE contrasts (bounded)

- ask_le_40×tte_180_360: f2=high vs f2=low P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) diff=n/a (N 0/0, insufficient-observability-or-sample)
- ask_le_40×tte_180_360: f2=high vs f2=low mean MFE ask-ref ¢ diff diff=n/a (N 0/0, insufficient-observability-or-sample)
- ask_le_40×tte_360_600: f2=high vs f2=low P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) diff=n/a (N 0/1, insufficient-observability-or-sample)
- ask_le_40×tte_360_600: f2=high vs f2=low mean MFE ask-ref ¢ diff diff=n/a (N 0/1, insufficient-observability-or-sample)
- ask_40_to_60×tte_180_360: f2=high vs f2=low P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) diff=n/a (N 0/0, insufficient-observability-or-sample)
- ask_40_to_60×tte_180_360: f2=high vs f2=low mean MFE ask-ref ¢ diff diff=n/a (N 0/0, insufficient-observability-or-sample)
- ask_40_to_60×tte_360_600: f2=high vs f2=low P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) diff=4.706 (N 5/136, insufficient-observability-or-sample)
- ask_40_to_60×tte_360_600: f2=high vs f2=low mean MFE ask-ref ¢ diff diff=-3.726 (N 5/136, insufficient-observability-or-sample)
- ask_gt_60×tte_180_360: f2=high vs f2=low P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) diff=n/a (N 0/0, insufficient-observability-or-sample)
- ask_gt_60×tte_180_360: f2=high vs f2=low mean MFE ask-ref ¢ diff diff=n/a (N 0/0, insufficient-observability-or-sample)
- ask_gt_60×tte_360_600: f2=high vs f2=low P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable) diff=-9.181 (N 44/377, evidence-against-material-association)
- ask_gt_60×tte_360_600: f2=high vs f2=low mean MFE ask-ref ¢ diff diff=-2.847 (N 58/405, evidence-against-material-association)

## Continuation after +5¢ (conditional cohort)

```json
{
  "n": 696,
  "g": 8,
  "conditionalNote": "Probabilities are conditional on having reached +5¢ ask-ref — not unconditional entry rates.",
  "pReach10": 0.9324712643678161,
  "pReach15": 0.7672413793103449,
  "pReach20": 0.6336206896551724,
  "pReach30": 0.3706896551724138,
  "meanGivebackFromLandmarkCents": 28.903735632183906,
  "meanGivebackFromPeakCents": 38.21551724137931,
  "meanRemainingTteMs": 502176.1666666667
}
```

## Reconstruction limits

Can reconstruct:
- Executable side bid/ask and displayed TOB sizes at BBO-change events after t
- Quote validity, size gaps, chain-break / failClosed censor markers
- Ask-referenced and bid-to-bid excursions; first-passage matrix statuses
- Causal BTC feature snapshots at observation and at +5 landmark (completed bars only)
- Settlement result as a separate terminal field when labels join

Cannot reconstruct:
- Full L2 depth away from best bid/ask
- Maker queue position or fill probability
- Quote age / exchange-vs-receive latency beyond retained dual timestamps
- TradingView BTCUSDC path (different instrument)
- Live HUD signals or fitted exit policies

## Input hashes

- labels: `7c869cd12d1e3189437db5ec3c3781cee3d988eb36421ef5f9043caddf2cfec7`
- candle:2026-08-17: `5f8d3d4cb943b18604143c7d3490c41ee8dafe0cdcdf2c10c7a725cbc9e6b4cf`
- candle:2026-08-18: `0aad031abf0511e90253a84a527a09764538cb29d621184dd77ffdc7f909e478`
- candle:2026-08-19: `857a97e76d6764a4b6bbe8801b9cbe7870911f7433967627407c09060ed6ca92`
- candle:2026-08-25: `b77689274c16a25a7d3ed3ee73dd3801f02afda71aeca7402386d19ee0f6cace`
- candle:2026-08-26: `aaa1ccc66747989cb551ab904bbd9350bb5eb5237d1135ee34c47c179ebde385`
- candle:2026-09-01: `988b46927aab25778e4fdf0eb8c6e2caafc5be21b7469b359c6b65a9c7cf3362`
- candle:2026-09-02: `5b0db8a00e3b4beaa36b768441ba44428f6cd0578e81d787d5576ce35e243a23`
- candle:2026-09-10: `dcb5080c91c7411fcbc35fa637104d095e857b9e983f7164d5e4e9533fd82c7b`
- zip:2026-08-17: `ced0da07b9a44b4566b7ec8005489f77b1ec1614a19b77b7e6850db55fbc7137`
- zip:2026-08-18: `b4888abfb8443fcd6b6e2481ce651556c1e1f9ebe3851076e3702f225dad4b21`
- zip:2026-08-19: `424126bae8fdc74981e654163274240a7f2ef7e2291abd38c15d2c7c6db22c81`
- zip:2026-08-25: `2f47d19de531f011b017639883400603e079b3eddb0170f28b62a299bc214668`
- zip:2026-08-26: `faaaa6076c5fdaa9b62528033ecdd9126d1bfe95afa3281ae0e8732c92515f61`
- zip:2026-09-01: `7530034bdb23dd13c1b097ba66c49c9c8f5de663044c02622304ec5ba3d927ac`
- zip:2026-09-02: `db08f13892c67047b45e40df9500c9609cb85ffc34c7ba346490981a3e9965af`
- zip:2026-09-10: `64443cf32d279a7686b18b5085839d36d923fc4662e19c4323bbd71cab94dd6d`
