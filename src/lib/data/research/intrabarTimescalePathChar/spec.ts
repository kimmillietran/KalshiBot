/**
 * Intrabar timescale path characterization v0 — frozen before outcome compute.
 * Friday SPENT exploratory only. No P&L, no #143 edits, no entry retune.
 */

import { CAUSAL_PATH_ELIGIBILITY } from "@/lib/data/research/causalPathCharacterization/spec";

export const INTRABAR_STUDY_ID =
  "kalshi-kxbtc15m-intrabar-timescale-path-char-v0" as const;

export const INTRABAR_ANALYSIS_VERSION =
  "intrabar-timescale-path-char-v0.1" as const;

export const INTRABAR_DISCLAIMER =
  "Exploratory Friday-only (G≤5 SPENT) descriptive characterization of 5–30s "
  + "BTC mid features and ≥1s sustained Kalshi liquidity vs post-+5¢ giveback. "
  + "Adapter-domain clocks; cross-venue sync unverified. Provisional 1m EMA "
  + "(EMA_live=α·mid+(1−α)·EMA_completed) is not a 1s-fed EMA and not verified "
  + "TradingView parity. Not executable exit proof, not delayed-repricing entry, "
  + "not a #143 weekday transfer. No fee P&L grids.";

/** Friday SPENT CryptoStruct days (G=5). */
export const INTRABAR_UTC_DAYS = [
  "2026-08-14",
  "2026-08-21",
  "2026-08-28",
  "2026-09-04",
  "2026-09-11",
] as const;

/** Exact #140 opportunity eligibility (reused, not retuned). */
export const INTRABAR_ELIGIBILITY = CAUSAL_PATH_ELIGIBILITY;

export const INTRABAR_BTC_WARMUP_BARS = 200 as const;

export const INTRABAR_EMA = {
  fastPeriod: 9,
  slowPeriod: 21,
  atrPeriod: 14,
  atrZeroEpsilon: 1e-12,
} as const;

/** Landmark: side executable bid ≥ referenceAsk + 5¢ after opportunity. */
export const INTRABAR_LANDMARK_ASK_REF_CENTS = 5 as const;

/** Adverse A5 within H after landmark. */
export const INTRABAR_ADVERSE_GIVEBACK_CENTS = 5 as const;
export const INTRABAR_HORIZON_MS = 120_000 as const;

/** Continuing-winner probe among non-A5. */
export const INTRABAR_CONTINUING_WINNER_ASK_REF_CENTS = 10 as const;

/** Clock-time BTC feature marks after landmark. */
export const INTRABAR_BTC_CLOCK_MARK_MS = 5_000 as const;
export const INTRABAR_EFFICIENCY_WINDOWS_MS = [15_000, 30_000] as const;
export const INTRABAR_MOM_SHORT_MS = 5_000 as const;
export const INTRABAR_MOM_LONG_MS = 30_000 as const;

/**
 * Discrete EMA sep warning only (continuous ER/mom have no lead-time warn).
 * Warn when provisional side-aligned sep ≤ sep_L − 0.25 (ATR units, frozen ATR).
 */
export const INTRABAR_EMA_SEP_DROP = 0.25 as const;

/** Liquidity warning family (same semantics as provisional #143; independent copy). */
export const INTRABAR_DEPTH_RATIO_MAX = 0.5 as const;
export const INTRABAR_SPREAD_WIDEN_CENTS = 1 as const;
export const INTRABAR_LIQ_PERSIST_MS = 1_000 as const;

/** Descriptive reaction delays (not fee economics). */
export const INTRABAR_REACTION_DELAY_MS = [0, 3_000, 5_000] as const;

/**
 * Hypothetical Coinbase availability shifts (adapter clock).
 * Not empirical sync bounds.
 */
export const INTRABAR_COINBASE_ALIGN_SHIFT_MS = [
  -3_000, -1_000, 0, 1_000, 3_000,
] as const;

/** BTC temporal opportunity boundaries after landmark. */
export const INTRABAR_BTC_BOUNDARY_MS = [
  5_000, 15_000, 30_000, 60_000,
] as const;

/** Predeclared contract-state strata for incremental-info checks. */
export const INTRABAR_BID_DIST_STRATA = [
  { id: "dist_0_2", minInclusive: 0, maxExclusive: 2 },
  { id: "dist_2_5", minInclusive: 2, maxExclusive: 5 },
  { id: "dist_ge_5", minInclusive: 5, maxExclusive: null },
] as const;

export const INTRABAR_TTE_STRATA = [
  { id: "tte_180_360", minInclusive: 180_000, maxExclusive: 360_000 },
  { id: "tte_360_600", minInclusive: 360_000, maxInclusive: 600_000 },
] as const;

export const INTRABAR_FAILURE_CRITERIA = {
  minLandmarks: 30,
  minHitRateLiftVsInstantWLiq: 0.05,
  maxFpAmongContinuingWinners: 0.85,
  note:
    "Fail / do-not-promote if N_landmarks < 30, discrete warns add no hit/FP "
    + "lift vs instantaneous W_liq and completed-1m baseline by frozen margins, "
    + "relationship vanishes under ±1s/±3s Coinbase align shifts, or BTC 15–30s "
    + "features usually only available after A5.",
} as const;

export const INTRABAR_ARTIFACT_DIR =
  "data/research-results/external-kalshi-data-audit/intrabar-timescale-path-char-v0" as const;
