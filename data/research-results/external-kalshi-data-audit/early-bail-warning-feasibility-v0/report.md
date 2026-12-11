# kalshi-kxbtc15m-early-bail-warning-feasibility-v0

Bounded exploratory early-bail warning feasibility on the #141 +5¢ landmark cohort (N≈696, G≤8). Tests whether Kalshi liquidity deterioration and/or completed 1m BTC EMA9/21 separation contraction precede material executable giveback. Not stop-grid search, not entry alpha, not independent confirmation, not demonstrated strategy profitability. Completed 1m BTC bars are not intrabar/TradingView live indicators. G≤8 day clusters remain fragile.

- Generated: 2026-12-11T05:36:26.952Z
- Code SHA: `c139d43adc7c1c02b17aae90326a19df8ecef31e`
- Analysis: `early-bail-warning-feasibility-v0.1`

## Parent verification

```json
{
  "nLandmarksInput": 696,
  "nDiagnostics": 696,
  "missingQuotePath": 0,
  "quoteCacheParentDir": "/Users/builder/Desktop/kalshi-builder2/data/research-results/external-kalshi-data-audit/causal-path-characterization-v0",
  "quoteCacheReadOnly": true,
  "inputHashes": {
    "landmarksJsonl": "8b4ab423e48bd43d3734a99c71212e2dce292d5822b4f8e46e4848b1fa095452",
    "matrixReport": "fb7ca960e396d1ae2c5839550c0ec6bb51d56a03a6850e2ae0c4f2c9f39a1dee",
    "candleMeta": "045821f9779e3d1336f82233bac3ad7011bffee4a07e4e572c723544bbf0cbbe"
  },
  "note": "PR #142 appendix omitted from this v0 ship; economics use local fee/delay helpers."
}
```

## Warning incidence & lead times (H=180s, A5=landmark−5¢)

| Signal | incidence | hit\|A5 | mean lead ms | FP\|continuing |
| --- | ---: | ---: | ---: | ---: |
| W_liq | 0.999 | 0.989 | 40013 | 1.000 |
| W_depth | 0.978 | 0.966 | 39561 | 0.977 |
| W_spread | 0.904 | 0.863 | 36125 | 0.950 |
| W_liq persist≥1s | 0.017 | 0.018 | 23375 | 0.018 |

- Cohort n=696 G=8; A5 rate=0.641 (446).
- First component among all landmarks: depth=472, spread=185, both=38, neither=1.
- Within first second: W_liq=0.862, W_depth=0.777, W_spread=0.385.

## Persistence / transient diagnostics

- Persist≥1s fires among W_liq: 0.017 (observable rows=667).
- Depth recovered within 1s: 0.980; spread recovered within 1s: 0.998.
- Mean bid at W_liq / +1s / +3s / +5s: 75.704 / 76.168 / 76.200 / 76.177.

## BTC temporal-opportunity funnel

| Class | n |
| --- | ---: |
| candle-but-no-warning | 179 |
| no-adverse-in-horizon | 250 |
| no-completed-candle-before-adverse | 249 |
| warning-at-or-after-adverse | 18 |

- Mean landmark→next completed candle: 36009 ms.
- P(A5 before next completed candle | A5): 0.558.
- Lack of a completed candle before A5 is **not** ordinary signal failure (insufficient temporal opportunity).

## Complete paired policy economics vs liquidate (qty=1)

| Policy | delay | nDone | meanΔ¢ | medianΔ¢ | dayMeanΔ¢ | CI95 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| adverse_a5 | 0 | 686/696 | 2.764 | -3.000 | 2.767 | [2.381, 3.153] |
| adverse_a5 | 1000 | 686/696 | 0.048 | -4.000 | 0.041 | [-0.690, 0.772] |
| adverse_a5 | 3000 | 686/696 | 0.087 | -2.000 | 0.085 | [-0.625, 0.795] |
| adverse_a5 | 5000 | 685/696 | -0.178 | -1.000 | -0.185 | [-0.988, 0.617] |
| warn_liq_then_a5 | 0 | 696/696 | 0.723 | 1.000 | 0.723 | [0.633, 0.813] |
| warn_liq_then_a5 | 1000 | 696/696 | 0.043 | 0.000 | 0.043 | [-0.041, 0.127] |
| warn_liq_then_a5 | 3000 | 696/696 | 0.063 | 0.000 | 0.062 | [-0.007, 0.130] |
| warn_liq_then_a5 | 5000 | 696/696 | 0.027 | 0.000 | 0.025 | [-0.059, 0.110] |
| warn_btc_then_a5 | 0 | 686/696 | 2.764 | -3.000 | 2.767 | [2.381, 3.153] |
| warn_btc_then_a5 | 1000 | 686/696 | 0.048 | -4.000 | 0.041 | [-0.690, 0.772] |
| warn_btc_then_a5 | 3000 | 686/696 | 0.087 | -2.000 | 0.085 | [-0.625, 0.795] |
| warn_btc_then_a5 | 5000 | 685/696 | -0.178 | -1.000 | -0.185 | [-0.988, 0.617] |

## Recommendation

BTC completed-bar arm lacks temporal opportunity for most A5 events (P(A5 before next candle)≈0.56). Label BTC 1m early-bail `insufficient-temporal-resolution`; do not infer live intrabar indicator behavior. Instantaneous W_liq is near-ubiquitous but not promoteable here (persist≥1s≈0.02; FP|continuing≈1.00). Prefer the persist≥1s diagnostic (or low-latency automation with delay realism) before further liquidity-warning work; tick BTC only if second-level timing is required.

## Practical implications (manual vs automated)

- Manual discretionary traders cannot reliably act on sub-second BBO flicker; use persist≥1s diagnostic as the human-relevant liquidity signal.
- Automated systems could react to instantaneous W_liq, but must model delay fills (1–5s) and fee drag; zero-delay is idealized.
- Completed 1m BTC sep contraction is usually too late for A5 within ~30–60s; do not treat TradingView live EMA slopes as validated by this study.
- Friday Coinbase ticks do not overlap this weekday landmark cohort — no second-level BTC lead claim from retained ticks.

## Failure criteria (predeclared)

Fail / do-not-promote if lead times collapse under delay≥1s, hit-rate below floor with high FP, fee-aware warn exits do not beat A5 at delay≥1s, or BTC arm lacks temporal opportunity for most adverse events.
