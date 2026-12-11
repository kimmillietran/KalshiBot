# Intrabar timescale path characterization v0

- Study: `kalshi-kxbtc15m-intrabar-timescale-path-char-v0`
- Analysis: `intrabar-timescale-path-char-v0.1`
- Generated: 2026-12-11T06:22:57.291Z
- Code SHA: `2786031b32a8a249feaa4627181018ff23e644d9`
- Days (G=5): 2026-08-14, 2026-08-21, 2026-08-28, 2026-09-04, 2026-09-11

## Disclaimer

Exploratory Friday-only (G≤5 SPENT) descriptive characterization of 5–30s BTC mid features and ≥1s sustained Kalshi liquidity vs post-+5¢ giveback. Adapter-domain clocks; cross-venue sync unverified. Provisional 1m EMA (EMA_live=α·mid+(1−α)·EMA_completed) is not a 1s-fed EMA and not verified TradingView parity. Not executable exit proof, not delayed-repricing entry, not a #143 weekday transfer. No fee P&L grids.

## Distinction from related work

- **Not delayed-repricing (#M17 pilot):** no entry triggers, delays-as-fees, or P&L grids. Cohort is #140 opportunity-sampler analog on Fridays, then +5 landmark funnel — not the delayed-BTC entry cohort.
- **Relation to provisional #143:** motivation only (instant W_liq ubiquitous / persist rare / 1m BTC often late). This study does not edit #143 and does not transfer weekday landmark IDs. Primary EMA is **provisional 1m** (α·mid+(1−α)·EMA_completed), not 1s-fed EMA.

## Opportunity → landmark funnel

| Stage | N |
| --- | ---: |
| Markets scanned | 494 |
| Missing floor strike | 2 |
| Missing quotes | 0 |
| No eligible opportunity | 17 |
| Insufficient BTC warmup | 68 |
| **Opportunities** | **407** |
| **Landmark (+5)** | **368** |
| A5 | 224 |
| Censored horizon | 141 |
| Censored close | 3 |
| Censored fail-closed | 0 |
| Continuing winners (non-A5) | 133 |

## Discrete warnings (lead-time eligible)

Only EMA-sep-drop, W_liq, W_liq_persist≥1s, and completed-1m sep-drop define causal warn→A5 clocks. Hit|A5 requires strict precede (warn timestamp before A5). Efficiency / momentum remain continuous (next section).

### ema_sep_drop
- Incidence: 0.3% (G=5)
- Hit | A5: 0.0%
- FP among continuing winners: 0.8%
- Median lead→A5 (ms): n/a
- Still precedes after delay: delay_0=n/a, delay_3000=n/a, delay_5000=n/a

### w_liq
- Incidence: 99.7% (G=5)
- Hit | A5: 99.6%
- FP among continuing winners: 100.0%
- Median lead→A5 (ms): 18701
- Still precedes after delay: delay_0=100.0%, delay_3000=88.3%, delay_5000=83.9%

### w_liq_persist_1s
- Incidence: 0.5% (G=5)
- Hit | A5: 0.0%
- FP among continuing winners: 1.5%
- Median lead→A5 (ms): n/a
- Still precedes after delay: delay_0=n/a, delay_3000=n/a, delay_5000=n/a

### completed_1m_sep_drop
- Incidence: 0.0% (G=5)
- Hit | A5: 0.0%
- FP among continuing winners: 0.0%
- Median lead→A5 (ms): n/a
- Still precedes after delay: delay_0=n/a, delay_3000=n/a, delay_5000=n/a

## Continuous BTC features (no discrete lead clock)

Continuous features — not discrete lead-time events. Compare conditional means among A5 vs non-A5; no warn threshold for ER/mom in v0.

| Feature @+15s | Mean | A5 | Mean | non-A5 |
| --- | ---: | ---: |
| ER15 | 0.511 | 0.498 |
| ER30 | 0.438 | 0.606 |
| Mom det (5s−30s) | -0.000 | -0.000 |
| Sep drop from L | 0.006 | -0.029 |

## BTC temporal opportunity

A5 events: 224
- a5_before_5000ms: 14.7%
- a5_before_15000ms: 40.2%
- a5_before_30000ms: 60.3%
- a5_before_60000ms: 81.7%

## Coinbase alignment sensitivity (±1s / ±3s hypothetical)

Shifts are **not** verified sync bounds. Reaction-delay sensitivity is separate. Align Hit|A5 uses strict precede; shift≠0 FP retained from prior empirical (re-run study to refresh shifted path rows).

| Shift ms | EMA-sep hit\|A5 | FP cont. | Timing-sensitive |
| ---: | ---: | ---: | --- |
| -3000 | 0.0% | 0.8% | false |
| -1000 | 0.0% | 0.8% | false |
| 0 | 0.0% | 0.8% | false |
| 1000 | 0.0% | 0.8% | false |
| 3000 | 0.0% | 0.8% | false |

## Incremental info (contract-state strata)

See `report.json` → `incremental` for full per-stratum tables. Strata are predeclared TTE × bid-distance at landmark.

## Market-shape representatives

- **efficientDirectional:** KXBTC15M-26AUG140030-30 @ 2026-08-14 (side=YES, A5=true)
- **inefficientOscillation:** KXBTC15M-26AUG140745-45 @ 2026-08-14 (side=YES, A5=true)
- **momentumDeterioration:** KXBTC15M-26AUG210500-00 @ 2026-08-21 (side=YES, A5=true)
- **directionalRecovery:** KXBTC15M-26AUG210730-30 @ 2026-08-21 (side=NO, A5=true)
- **sustainedLiquidity:** KXBTC15M-26AUG141845-45 @ 2026-08-14 (side=YES, A5=false)
- **transientLiquidity:** KXBTC15M-26AUG132345-45 @ 2026-08-14 (side=NO, A5=true)

## Failure / promotion gate

Result: **FAIL / do-not-promote**
- instantaneous W_liq FP among continuing winners 1 > 0.85
