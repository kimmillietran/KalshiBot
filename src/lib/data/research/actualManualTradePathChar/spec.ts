export const ACTUAL_MANUAL_TRADE_PATH_CHAR_STUDY_ID =
  "actual-manual-trade-path-char-v0" as const;

export const ACTUAL_MANUAL_TRADE_PATH_CHAR_WINDOW = {
  startInclusiveUtc: "2026-12-06T00:00:00.000Z",
  endExclusiveUtc: "2026-12-12T00:00:00.000Z",
} as const;

/** Favorable thresholds vs entry, in contract cents. */
export const FAVORABLE_THRESHOLDS_CENTS = [5, 10, 15, 20, 30] as const;

/** Adverse thresholds vs entry, in contract cents (negative). */
export const ADVERSE_THRESHOLDS_CENTS = [-3, -5, -10, -15] as const;

export const PATH_CHAR_DISCLAIMER =
  "Descriptive path metrics on actual fills vs historical displayed BBO. "
  + "Not alternative strategy P&L, not proof fills would have occurred at displayed prices.";

export type CohortKind = "all" | "single_entry" | "multi_entry";
