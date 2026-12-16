import { INTERPRETATION_CLASSES, type InterpretationClass } from "./spec";
import type { InterpretationVerdict } from "./types";

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function leaveOneDayOutMeans(
  rows: readonly { day: string; value: number }[],
): Array<{ leftOutDay: string; mean: number; n: number }> {
  const days = [...new Set(rows.map((r) => r.day))].sort();
  return days.map((day) => {
    const kept = rows.filter((r) => r.day !== day).map((r) => r.value);
    return {
      leftOutDay: day,
      mean: mean(kept) ?? NaN,
      n: kept.length,
    };
  });
}

export type VerdictInputs = {
  /** Mean delayed-entry paired Δ ¢/contract (primary: delay15 − delay0 aggressive). */
  timingPairedDeltaCpc: number | null;
  timingLodoAllPositive: boolean;
  /** Treated − control P3 ¢/contract. */
  selectionPairedDeltaCpc: number | null;
  selectionLodoAllPositive: boolean;
  /** Absolute treated P3 EV ¢/contract (actual-fill entry; gross CPC). */
  absoluteEvCpc: number | null;
  absoluteLodoAllPositive: boolean;
  /** Directional settlement EV treated − control. */
  directionalDeltaSettlementCpc: number | null;
  directionalLodoAllPositive: boolean;
  nMatched: number;
  /** Absolute-EV sample size (class D gate). */
  nAbsolute: number;
  /** Timing paired-Δ sample size (class A gate). */
  nTiming: number;
};

/**
 * Apply frozen interpretation classes A–E. Prefer D > B/C > A > E when multiple
 * could apply; D requires absolute +EV robustness.
 */
export function classifyInterpretation(
  input: VerdictInputs,
): InterpretationVerdict {
  const absOk =
    input.absoluteEvCpc !== null
    && input.absoluteEvCpc > 0
    && input.absoluteLodoAllPositive
    && input.nAbsolute >= 30;

  if (absOk) {
    return {
      primaryClass: "D",
      rationale: INTERPRETATION_CLASSES.D,
      stopVsConfirm: "one_confirmation_protocol",
    };
  }

  const selectionOk =
    input.selectionPairedDeltaCpc !== null
    && input.selectionPairedDeltaCpc > 0
    && input.selectionLodoAllPositive
    && input.nMatched >= 30;

  const directionalOk =
    input.directionalDeltaSettlementCpc !== null
    && input.directionalDeltaSettlementCpc > 0
    && input.directionalLodoAllPositive
    && input.nMatched >= 30;

  if (selectionOk) {
    return {
      primaryClass: "B",
      rationale: INTERPRETATION_CLASSES.B,
      stopVsConfirm: "one_confirmation_protocol",
    };
  }
  if (directionalOk) {
    return {
      primaryClass: "C",
      rationale: INTERPRETATION_CLASSES.C,
      stopVsConfirm: "one_confirmation_protocol",
    };
  }

  const timingOk =
    input.timingPairedDeltaCpc !== null
    && input.timingPairedDeltaCpc > 0
    && input.timingLodoAllPositive
    && input.nTiming >= 30;

  if (timingOk) {
    return {
      primaryClass: "A",
      rationale: INTERPRETATION_CLASSES.A,
      stopVsConfirm: "stop",
    };
  }

  return {
    primaryClass: "E",
    rationale: INTERPRETATION_CLASSES.E,
    stopVsConfirm: "stop",
  };
}

export function lodoAllPositive(
  lodo: readonly { mean: number; n: number }[],
): boolean {
  if (lodo.length === 0) return false;
  return lodo.every((x) => x.n > 0 && x.mean > 0);
}

export type { InterpretationClass };
