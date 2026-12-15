/**
 * Frozen experiment specification — Actual Manual Trade Exit-Policy Comparison v0.
 * Do not add targets/stops or optimize on the Dec cohort.
 */

export const EXIT_POLICY_COMPARE_STUDY_ID =
  "actual-manual-trade-exit-policy-compare-v0" as const;

export const EXIT_POLICY_COMPARE_WINDOW = {
  startInclusiveUtc: "2026-12-06T00:00:00.000Z",
  endExclusiveUtc: "2026-12-12T00:00:00.000Z",
} as const;

/** Execution delays after trigger (ms). 0 = optimistic reference only. */
export const EXECUTION_DELAYS_MS = [0, 250, 1000, 3000] as const;

export type PolicyId = "P0" | "P1" | "P2" | "P3" | "P4" | "P5" | "P6";

export type PolicyKind =
  | "actual"
  | "target_stop"
  | "actual_overlay_max_hold"
  | "passive_limit";

export type FrozenPolicy = {
  id: PolicyId;
  kind: PolicyKind;
  label: string;
  /** Favorable target vs entry (¢). Null when N/A. */
  targetCents: number | null;
  /** Adverse stop vs entry (¢, negative). Null when N/A. */
  stopCents: number | null;
  /** P5 only: max hold from entry. */
  maxHoldMs: number | null;
  /** P6 only: passive limit offset. */
  passiveLimitCents: number | null;
  notes: string;
};

/**
 * Predetermined policies — freeze before outcomes.
 * Terminal rule (all autonomous policies): if neither target nor stop fires by
 * market close (or settlement close when that is the inventory end), attempt
 * side-aligned executable liquidation at the terminal as-of book after the
 * configured delay. Insufficient displayed size → unresolved (no invented fill).
 */
export const FROZEN_POLICIES: readonly FrozenPolicy[] = [
  {
    id: "P0",
    kind: "actual",
    label: "Actual historical exits",
    targetCents: null,
    stopCents: null,
    maxHoldMs: null,
    passiveLimitCents: null,
    notes: "Baseline. Observed fees.",
  },
  {
    id: "P1",
    kind: "target_stop",
    label: "+5¢ / −5¢",
    targetCents: 5,
    stopCents: -5,
    maxHoldMs: null,
    passiveLimitCents: null,
    notes: "First actionable target or stop; else terminal liquidation rule.",
  },
  {
    id: "P2",
    kind: "target_stop",
    label: "+5¢ / −10¢",
    targetCents: 5,
    stopCents: -10,
    maxHoldMs: null,
    passiveLimitCents: null,
    notes: "First actionable target or stop; else terminal liquidation rule.",
  },
  {
    id: "P3",
    kind: "target_stop",
    label: "+10¢ / −5¢",
    targetCents: 10,
    stopCents: -5,
    maxHoldMs: null,
    passiveLimitCents: null,
    notes: "First actionable target or stop; else terminal liquidation rule.",
  },
  {
    id: "P4",
    kind: "target_stop",
    label: "+10¢ / −10¢",
    targetCents: 10,
    stopCents: -10,
    maxHoldMs: null,
    passiveLimitCents: null,
    notes: "First actionable target or stop; else terminal liquidation rule.",
  },
  {
    id: "P5",
    kind: "actual_overlay_max_hold",
    label: "Actual exit ∩ 60s max hold (overlay)",
    targetCents: null,
    stopCents: null,
    maxHoldMs: 60_000,
    passiveLimitCents: null,
    notes:
      "Overlay on actual exit behavior — not a standalone autonomous policy. "
      + "Exit at min(actual_exit, entry+60s). If actual ≤ entry+60s, keep the "
      + "observed fill (no delay reprice). Overlay mark/delay apply only when "
      + "forcing exit at entry+60s.",
  },
  {
    id: "P6",
    kind: "passive_limit",
    label: "Passive +10¢ limit (conservative)",
    targetCents: 10,
    stopCents: null,
    maxHoldMs: null,
    passiveLimitCents: 10,
    notes:
      "Conservative fill only on trade-through (strictly beyond limit) with "
      + "displayed size ≥ qty. Touch alone is not a fill. Miss → terminal rule.",
  },
] as const;

export const EXIT_POLICY_DISCLAIMER =
  "Counterfactual exit-policy comparison on actual entries vs historical displayed BBO. "
  + "Exploratory Dec 6–11 cohort — not an established edge, not live-trading authorization. "
  + "Displayed depth does not prove fillability; zero delay is optimistic.";

export const EXIT_POLICY_SELECTION_NOTE =
  "Intent-to-treat: include all eligible single-entry episodes. Do not condition on "
  + "retrospectively reaching a favorable threshold.";
