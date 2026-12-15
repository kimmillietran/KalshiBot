/**
 * Early-bail warning feasibility v0 — post-+5 landmark cohort.
 * Frozen before opening outcomes. Not exit-policy fitting.
 */

import { RESPONSE_MATCH_TOLERANCE_MS } from "@/lib/data/research/kalshiTobMomentumFamily";

export const EARLY_BAIL_STUDY_ID =
  "kalshi-kxbtc15m-early-bail-warning-feasibility-v0" as const;

export const EARLY_BAIL_ANALYSIS_VERSION =
  "early-bail-warning-feasibility-v0.1" as const;

export const EARLY_BAIL_DISCLAIMER =
  "Bounded exploratory early-bail warning feasibility on the #141 +5¢ landmark "
  + "cohort (N≈696, G≤8). Tests whether Kalshi liquidity deterioration and/or "
  + "completed 1m BTC EMA9/21 separation contraction precede material executable "
  + "giveback. Not stop-grid search, not entry alpha, not independent confirmation, "
  + "not demonstrated strategy profitability. Completed 1m BTC bars are not "
  + "intrabar/TradingView live indicators. G≤8 day clusters remain fragile.";

export const EARLY_BAIL_MATRIX_PARENT_ARTIFACT_DIR =
  "data/research-results/external-kalshi-data-audit/post-plus5-continuation-matrix-v0" as const;

export const EARLY_BAIL_CAUSAL_PARENT_ARTIFACT_DIR =
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0" as const;

export const EARLY_BAIL_EXPECTED = {
  nLandmarks: 696,
  gDays: 8,
} as const;

/** Finite forward horizon after landmark (ms). */
export const EARLY_BAIL_HORIZON_MS = 180_000 as const;

/** Primary adverse: landmarkBid − 5¢. */
export const EARLY_BAIL_ADVERSE_GIVEBACK_CENTS = 5 as const;

export const EARLY_BAIL_DELAY_MS = [0, 1000, 3000, 5000] as const;
export type EarlyBailDelayMs = (typeof EARLY_BAIL_DELAY_MS)[number];

export const EARLY_BAIL_OBSERVABILITY_TOLERANCE_MS =
  RESPONSE_MATCH_TOLERANCE_MS;

/** Depth: side bid size ≤ α × landmark side bid size. */
export const EARLY_BAIL_DEPTH_RATIO_MAX = 0.5 as const;

/** Spread: spread ≥ landmarkSpread + Δ¢. */
export const EARLY_BAIL_SPREAD_WIDEN_CENTS = 1 as const;

/** BTC sep contraction vs landmark-updated sep (ATR units). */
export const EARLY_BAIL_BTC_SEP_DROP = 0.25 as const;

/** Predeclared persistence diagnostic (not searched). */
export const EARLY_BAIL_LIQ_PERSIST_MS = 1_000 as const;

/** Continuing-winner probe: ask-ref +10 within horizon among non-A5. */
export const EARLY_BAIL_CONTINUING_WINNER_ASK_REF_CENTS = 10 as const;

export const EARLY_BAIL_POLICY_IDS = [
  "liquidate",
  "adverse_a5",
  "warn_liq_then_a5",
  "warn_btc_then_a5",
] as const;

export type EarlyBailPolicyId = (typeof EARLY_BAIL_POLICY_IDS)[number];

export const EARLY_BAIL_FAILURE_CRITERIA = {
  minHitRateGivenAdverse: 0.4,
  maxFalsePositiveAmongContinuingWinners: 0.5,
  note:
    "Fail / do-not-promote if lead times collapse under delay≥1s, hit-rate below "
    + "floor with high FP, fee-aware warn exits do not beat A5 at delay≥1s, or "
    + "BTC arm lacks temporal opportunity for most adverse events.",
} as const;
