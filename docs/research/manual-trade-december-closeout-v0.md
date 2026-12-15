# Manual-trade research closeout — December exploratory phase

**Study id:** `manual-trade-validation-readiness-v0`  
**Status:** exploratory phase **closed** for Dec 6–11 (ET trading dates Dec 5–10).  
**Not:** independent validation, promotion, or live-trading authorization.

Related: [retrospective holdout spec](manual-trade-retrospective-holdout-spec-v0.md),
[download inventory](manual-trade-holdout-download-inventory-v0.md),
[prospective session review](manual-trade-prospective-session-review-v0.md).

## Scope closed

PRs **#146**, **#147**, **#150**, **#151**, **#152** (plus isolation **#148**) complete the
bounded December actual-manual-trade program. Do **not** add indicators, exit variants,
partial-profit policies, or threshold searches on this cohort.

## Corrected findings by PR

### #146 — Manual-trade hybrid pilot (harness)

- **Robust:** TradesViz REST snapshots can be normalized into episodes and joined to
  Kalshi Eye change-BBO under fail-closed gates; private layout + identity hashing work.
- **Limitation:** Cross-clock alignment is approximate; extract presence ≠ join quality.
- **Not claimed:** Profitability or edge.

### #147 — Actual path characterization v0

- **Robust (descriptive):** On ~93 single-entry joined episodes, paths show material
  MFE/MAE asymmetry; adverse often precedes favorable at several thresholds; large dollar
  losses reflect **both** larger size and worse ¢/contract moves; post-exit continuation
  vs liquidation is common on uncensored holds.
- **Unsupported:** Treating fav-before-adv frequencies as an exit policy edge; evaluating
  policies only on episodes that eventually hit +N¢.
- **Sensitive:** Heterogeneous size × entry-price regimes — pooled stats are not one strategy.

### #150 — Exit-policy comparison v0 (P0–P6)

- **Exploratory counterfactual:** Fixed targets/stops (esp. P3 +10/−5) **truncate left-tail
  losses** (max loss roughly −$4 vs −$46 on actual) with modest positive mean paired Δ vs
  actual on resolved paths across 0–3000 ms delays and modeled fees.
- **Cost:** Win rate collapses (~26% vs ~71%); many eventual winners are stopped early.
- **Sensitive:** Date strata — Dec 10 paired Δ slightly negative; not Dec-8-only but
  date-clustered. Size regimes drive much of the dollar improvement.
- **Unsupported:** “Established exit edge” or production stops; zero delay as realistic
  fill guarantee; invented fills when depth insufficient.
- **P5/P6:** Overlay / conservative passive — not standalone promotion candidates.

### #151 — Partial profit-taking v0 (PP1–PP4)

- **Disposition:** **Insufficient incremental benefit** over simpler full-liquidation
  baselines (B1/B2) on this cohort. Paired Δ vs B1 non-positive across delays; size-normalized
  diagnostics agree. **Do not promote.**
- **Unsupported:** Partial-profit overlays as an improvement over frozen #150-style exits.

### #152 — Entry quality characterization v0

- **Robust (descriptive):** Causal completed-1m Coinbase mid features are reconstructable
  without unfinished-candle leakage; true volume VWAP unavailable (session mean used).
- **Exploratory association:** Strongest link is **position size** (larger qty ↔ worse
  ¢/contract / deeper MAE), not a clean technical-indicator edge. Trend-alignment and RSI/BB
  correlations are weak; date sensitivity is large.
- **Unsupported:** Indicator-based entry rules; inferring subjective rationale from
  technicals alone.

## Classification summary

| Class | What holds |
| --- | --- |
| Robust descriptive | Join harness; path MFE/MAE / first-passage structure; size in large losses; stop left-tail truncation **on this sample**; entry-size association |
| Exploratory counterfactual | #150 paired Δ vs actual under frozen P1–P4 after fees/delays |
| Unsupported hypotheses | Partial profit > simple exits; indicator entry edge; promotion of any policy |
| Execution-model limits | Displayed BBO ≠ fill; depth unresolved; 0 ms optimistic; passive trade-through ≠ queue fill |
| Data-source limits | Windowed TradesViz snapshot; mid≠TV; no trade volume for VWAP; clock uncertainty |
| Date / size sensitivity | Exit paired Δ and entry associations vary by ET date and qty regime |

## Recommendation

1. **Stop** exploratory Dec threshold/indicator work.
2. If further research is justified: run the **preregistered retrospective holdout**
   ([spec](manual-trade-retrospective-holdout-spec-v0.md)) only after authorizing the
   [download inventory](manual-trade-holdout-download-inventory-v0.md).
3. For practice: use the [prospective session-review workflow](manual-trade-prospective-session-review-v0.md)
   on new sessions without expanding the research engine.
