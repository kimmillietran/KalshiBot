/**
 * Frozen specification — Discretionary Entry Value & Timing Diagnostic v0.
 * Do not optimize lookbacks, delays, calipers, or matching seed on Dec SPENT.
 */

export const DISCRETIONARY_ENTRY_STUDY_ID =
  "discretionary-entry-diagnostic-v0" as const;

/** Already-exposed exploratory pilot window (SPENT). */
export const SPENT_WINDOW_UTC = {
  startInclusive: "2026-12-06T00:00:00.000Z",
  endExclusive: "2026-12-12T00:00:00.000Z",
} as const;

/**
 * Frozen retrospective holdout — must never be read to develop entry hypotheses.
 * Nov holdout is already exit-policy exposed; not pristine confirmation for v0.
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

/** Study A lookbacks before actual entry (ms). */
export const LOOKBACK_MS = [5_000, 15_000, 30_000, 60_000] as const;

/** Study A delayed-entry offsets from actual entry (ms). Includes 0 = as-of actual. */
export const DELAYED_ENTRY_MS = [0, 5_000, 15_000, 30_000] as const;

/** Meaningful forward move threshold (¢, side-aligned). */
export const MEANINGFUL_MOVE_CENTS = 2 as const;

/**
 * Frozen P3 from #150 — unchanged.
 * Target +10¢ / stop −5¢; primary execution delay 250 ms.
 */
export const FROZEN_P3 = {
  id: "P3" as const,
  targetCents: 10,
  stopCents: -5,
  primaryDelayMs: 250,
  sensitivityDelaysMs: [0, 250, 1000, 3000] as const,
};

/** Primary diagnostic size (contracts). Actual-dollar is secondary only. */
export const PRIMARY_QTY = 1 as const;

/** Study B matching calipers (frozen). */
export const MATCH_CALIPERS = {
  askCents: 2,
  remainingMs: 90_000,
  spreadCents: 2,
  minAskSize: 1,
  selfMatchExclusionMs: 1_000,
  /** Prefer controls with |log(size_c/size_t)| ≤ this when multiple. */
  logSizePrefer: 1,
} as const;

/** Predetermined control-grid stride for Study B (ms). */
export const CONTROL_STRIDE_MS = 15_000 as const;

/** Deterministic matching RNG seed (frozen before empirics). */
export const MATCH_SEED = 0xdec0e71 as const;

export const PRIVATE_OUT_DIR =
  "data/local-private-out/discretionary-entry-diagnostic-v0" as const;

export const DISCLAIMER =
  "Exploratory discretionary-entry diagnostic on SPENT Dec 6–11 data. "
  + "Relative skill ≠ absolute EV. Not live-trading authorization. "
  + "Frozen P3 semantics unchanged. Do not develop entry hypotheses on Nov holdout.";

export const SELECTION_NOTE =
  "ITT single-entry joined path-char cohort. Multi-entry separate. "
  + "No outcome in match score. No best-timestamp cherry-pick. "
  + "Maker improvement vs ask is not timing skill.";

export type InterpretationClass = "A" | "B" | "C" | "D" | "E";

export const INTERPRETATION_CLASSES: Record<InterpretationClass, string> = {
  A: "Timing defect only — delayed same-side entries improve paired Δ; selection not established",
  B: "Relative selection skill — treated beats matched controls; absolute EV ≤ 0",
  C: "Directional judgment skill — settlement metrics beat controls without absolute +EV",
  D: "Absolute economic entry value — fee/execution-adjusted absolute EV > 0 robustly",
  E: "Management-dominated — entry timing/selection null/weak; underperformance consistent with exit/sizing",
};
