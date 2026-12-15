/**
 * Frozen experiment specification — Actual Manual Trade Partial Profit-Taking Comparison v0.
 * Do not add thresholds/allocations or optimize on the Dec cohort.
 */

export const PARTIAL_PROFIT_COMPARE_STUDY_ID =
  "actual-manual-trade-partial-profit-compare-v0" as const;

export const PARTIAL_PROFIT_COMPARE_WINDOW = {
  startInclusiveUtc: "2026-12-06T00:00:00.000Z",
  endExclusiveUtc: "2026-12-12T00:00:00.000Z",
} as const;

/** Execution delays after each trigger (ms). 0 = optimistic reference only. */
export const EXECUTION_DELAYS_MS = [0, 250, 1000, 3000] as const;

export type PolicyId = "B0" | "B1" | "B2" | "PP1" | "PP2" | "PP3" | "PP4";

export type PolicyKind = "actual" | "full_target_stop" | "partial_two_stage";

export type FrozenPartialPolicy = {
  id: PolicyId;
  kind: PolicyKind;
  label: string;
  /** First-leg favorable target ¢ vs entry. */
  firstTargetCents: number | null;
  /** First-leg fraction of entry qty to liquidate (0.5 or 0.75). Null for full. */
  firstFraction: 0.5 | 0.75 | null;
  /** Remainder favorable target ¢ vs entry. */
  remainderTargetCents: number | null;
  /** Initial stop ¢ vs entry (negative). */
  initialStopCents: number | null;
  /** After successful first partial, move stop to entry (signed mark ≤ 0). */
  tightenStopToEntryAfterPartial: boolean;
  notes: string;
};

/**
 * Predetermined policies — freeze before outcomes.
 * Entry-price stop is NOT net break-even after fees/slippage.
 */
export const FROZEN_PARTIAL_POLICIES: readonly FrozenPartialPolicy[] = [
  {
    id: "B0",
    kind: "actual",
    label: "Actual historical exits",
    firstTargetCents: null,
    firstFraction: null,
    remainderTargetCents: null,
    initialStopCents: null,
    tightenStopToEntryAfterPartial: false,
    notes: "Baseline. Observed fees.",
  },
  {
    id: "B1",
    kind: "full_target_stop",
    label: "Full +5¢ / −10¢",
    firstTargetCents: 5,
    firstFraction: null,
    remainderTargetCents: null,
    initialStopCents: -10,
    tightenStopToEntryAfterPartial: false,
    notes: "Equivalent to exit-policy P2 when semantics match.",
  },
  {
    id: "B2",
    kind: "full_target_stop",
    label: "Full +10¢ / −10¢",
    firstTargetCents: 10,
    firstFraction: null,
    remainderTargetCents: null,
    initialStopCents: -10,
    tightenStopToEntryAfterPartial: false,
    notes: "Equivalent to exit-policy P4 when semantics match.",
  },
  {
    id: "PP1",
    kind: "partial_two_stage",
    label: "50%@+5 then remainder@+10; stop −10",
    firstTargetCents: 5,
    firstFraction: 0.5,
    remainderTargetCents: 10,
    initialStopCents: -10,
    tightenStopToEntryAfterPartial: false,
    notes: "Two-stage fixed targets; stop unchanged after partial.",
  },
  {
    id: "PP2",
    kind: "partial_two_stage",
    label: "50%@+5 then remainder@+15; stop→entry after partial",
    firstTargetCents: 5,
    firstFraction: 0.5,
    remainderTargetCents: 15,
    initialStopCents: -10,
    tightenStopToEntryAfterPartial: true,
    notes: "Protected remainder. Entry-price stop ≠ net breakeven.",
  },
  {
    id: "PP3",
    kind: "partial_two_stage",
    label: "50%@+5 then remainder@+20; stop→entry after partial",
    firstTargetCents: 5,
    firstFraction: 0.5,
    remainderTargetCents: 20,
    initialStopCents: -10,
    tightenStopToEntryAfterPartial: true,
    notes: "Extended continuation. Entry-price stop ≠ net breakeven.",
  },
  {
    id: "PP4",
    kind: "partial_two_stage",
    label: "~75%@+5 then remainder@+15; stop→entry after partial",
    firstTargetCents: 5,
    firstFraction: 0.75,
    remainderTargetCents: 15,
    initialStopCents: -10,
    tightenStopToEntryAfterPartial: true,
    notes: "Larger initial realization. Entry-price stop ≠ net breakeven.",
  },
] as const;

export const PARTIAL_PROFIT_DISCLAIMER =
  "Partial profit-taking counterfactuals on actual entries vs historical displayed BBO. "
  + "Exploratory Dec 6–11 cohort — not an established edge, not live-trading authorization. "
  + "Displayed depth does not prove fillability; zero delay is optimistic. "
  + "Entry-price stop is not net break-even after fees or slippage.";

export const PARTIAL_PROFIT_SELECTION_NOTE =
  "Intent-to-treat: include all eligible single-entry joined episodes. Do not condition on "
  + "retrospectively reaching a favorable threshold. Qty-too-small uses full-liquidation fallback.";

/** Normalized qty sensitivity diagnostics (not additional observed trades). */
export const NORMALIZED_QTY_DIAGNOSTICS = [2, 5, 10] as const;
