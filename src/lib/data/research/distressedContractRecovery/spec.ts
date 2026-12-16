/**
 * Frozen specification — Distressed Contract Recovery & Bounded Averaging Down v0.
 * Do not optimize bands/targets/delays on the exploratory cohort.
 */

export const DISTRESSED_RECOVERY_STUDY_ID =
  "distressed-contract-recovery-v0" as const;

/** Already-exposed exploratory pilot window (SPENT). Holdout UTC days forbidden. */
export const DISTRESSED_SPENT_WINDOW_UTC = {
  startInclusive: "2026-12-06T00:00:00.000Z",
  endExclusive: "2026-12-12T00:00:00.000Z",
} as const;

/**
 * Frozen retrospective holdout — must never be read by this study.
 * ET trading dates 2026-11-21..24 map to UTC calendar days 2026-11-21..25
 * (ET evening sessions cross midnight UTC).
 */
export const FORBIDDEN_HOLDOUT_ET_DAYS = [
  "2026-11-21",
  "2026-11-22",
  "2026-11-23",
  "2026-11-24",
] as const;

export const FORBIDDEN_HOLDOUT_UTC_DAYS = [
  "2026-11-21",
  "2026-11-22",
  "2026-11-23",
  "2026-11-24",
  "2026-11-25",
] as const;

export const EXECUTION_DELAYS_MS = [0, 1000, 3000, 5000] as const;

export const PRICE_BANDS = [
  { id: "le_1", minExclusive: -Infinity, maxInclusive: 1 },
  { id: "gt_1_le_2", minExclusive: 1, maxInclusive: 2 },
  { id: "gt_2_le_5", minExclusive: 2, maxInclusive: 5 },
] as const;

export type PriceBandId = (typeof PRICE_BANDS)[number]["id"];

export const REMAINING_TIME_BUCKETS = [
  { id: "lt_1m", minMsInclusive: 0, maxMsExclusive: 60_000 },
  { id: "1_2m", minMsInclusive: 60_000, maxMsExclusive: 120_000 },
  { id: "2_5m", minMsInclusive: 120_000, maxMsExclusive: 300_000 },
  { id: "gt_5m", minMsInclusive: 300_000, maxMsExclusive: Infinity },
] as const;

export type RemainingTimeBucketId = (typeof REMAINING_TIME_BUCKETS)[number]["id"];

/** Executable bid recovery targets (¢). Must be strictly above acquisition ask. */
export const RECOVERY_TARGETS_CENTS = [5, 10, 20, 30] as const;

export const RECOVERY_PERSISTENCE_MS = [1000, 3000, 5000] as const;

/** Study A default buy size. */
export const STUDY_A_BUY_QTY = 1 as const;

/** Study B distress trigger: held-side bid ≤ this (¢). */
export const STUDY_B_DISTRESS_BID_CENTS = 2 as const;

export const STUDY_B_ARMS = [
  { id: "B0", addQty: 0 },
  { id: "A1", addQty: 1 },
  { id: "A2", addQty: 2 },
] as const;

export type StudyBArmId = (typeof STUDY_B_ARMS)[number]["id"];

export const FROZEN_EXIT_TARGETS_CENTS = [5, 10, 20] as const;

export const PRIVATE_OUT_DIR =
  "data/local-private-out/distressed-contract-recovery-v0" as const;

export const DISTRESSED_DISCLAIMER =
  "Exploratory distressed-contract recovery / bounded averaging-down on SPENT Dec data. "
  + "Not an established edge, not live-trading authorization. "
  + "Lower average entry alone does not justify adding; only positive incremental EV after "
  + "fees/delays/liquidity would. Do not contaminate reserved holdout dates.";

export const DISTRESSED_SELECTION_NOTE =
  "First causally eligible opportunity per (market, side, band). Full denominator includes "
  + "never-recover. No selection on subsequent recovery. No threshold search.";
