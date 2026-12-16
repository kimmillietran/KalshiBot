/**
 * Frozen validation-readiness constants for concluding the Dec exploratory
 * manual-trade phase. No threshold search; no empirics in this module.
 */

export const MANUAL_TRADE_VALIDATION_READINESS_STUDY_ID =
  "manual-trade-validation-readiness-v0" as const;

/** UTC window used by the exploratory hybrid pilot / path-char cohort. */
export const EXPLORATORY_PILOT_WINDOW_UTC = {
  startInclusive: "2026-12-06T00:00:00.000Z",
  endExclusive: "2026-12-12T00:00:00.000Z",
} as const;

/**
 * America/New_York calendar dates that appear in the local TradesViz pilot
 * snapshot (opened_at). These are contaminated for independent validation.
 */
export const EXPLORATORY_TRADING_DATES_ET = [
  "2026-12-05",
  "2026-12-06",
  "2026-12-07",
  "2026-12-08",
  "2026-12-09",
  "2026-12-10",
] as const;

/** Frozen exit policies from #150 — reuse without modification. */
export const HOLDOUT_FROZEN_POLICY_IDS = [
  "P0",
  "P1",
  "P2",
  "P3",
  "P4",
  "P5",
  "P6",
] as const;

export const HOLDOUT_EXECUTION_DELAYS_MS = [0, 250, 1000, 3000] as const;

/**
 * Former primary candidate (post-exploratory) UTC days. TradesViz census found
 * **zero** BTC15M fills — rejected. Kept for documentation / exclusion lists.
 */
export const PROPOSED_HOLDOUT_UTC_DAYS_PENDING_TV = [
  "2026-12-12",
  "2026-12-13",
  "2026-12-14",
] as const;

/**
 * Frozen retrospective holdout (Stage 0 decision, user-approved 2026-12-15).
 * ET trading dates Nov 21–24 → UTC download days Nov 21–25 inclusive.
 * Do not widen without a new day-list decision.
 */
export const FROZEN_HOLDOUT_TRADING_DATES_ET = [
  "2026-11-21",
  "2026-11-22",
  "2026-11-23",
  "2026-11-24",
] as const;

export const FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS = [
  "2026-11-21",
  "2026-11-22",
  "2026-11-23",
  "2026-11-24",
  "2026-11-25",
] as const;

export const KE_CATALOG = {
  kalshiBboFirst: "2026-10-12",
  lastPublishedAtCloseout: "2026-12-14",
  spotAndCfIndexFirst: "2026-11-11",
} as const;

export const VALIDATION_READINESS_DISCLAIMER =
  "Closes the exploratory December manual-trade phase. Not independent validation. "
  + "No new downloads authorized by this document alone. Not live-trading permission.";
