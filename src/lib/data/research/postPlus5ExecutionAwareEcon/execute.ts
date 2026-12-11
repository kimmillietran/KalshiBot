import { EXEC_AWARE_OBSERVABILITY_TOLERANCE_MS } from "./spec";
import type { ExitTriggerKind, PathPrint } from "./types";

export type DelayedFill = {
  timestampMs: number;
  bidCents: number;
  bidSize: number;
};

/**
 * First eligible observed bid after decision+delay.
 * Observability window: earliestAccept = intendedExec − tolerance, but never
 * before the decision/trigger time. Once a delayed exit is triggered, do not
 * cancel retrospectively.
 */
export function findDelayedBidFill(input: {
  prints: readonly PathPrint[];
  decisionTimestampMs: number;
  delayMs: number;
  quantity: number;
  closeTimeMs: number;
}): DelayedFill | null {
  const intended = input.decisionTimestampMs + input.delayMs;
  const earliestAccept = Math.max(
    input.decisionTimestampMs,
    intended - EXEC_AWARE_OBSERVABILITY_TOLERANCE_MS,
  );

  for (const p of input.prints) {
    if (p.timestampMs < earliestAccept) continue;
    if (p.timestampMs > input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    if (p.bidSize < input.quantity) continue;
    return {
      timestampMs: p.timestampMs,
      bidCents: p.executableBidCents,
      bidSize: p.bidSize,
    };
  }
  return null;
}

export function lastEligibleBidBeforeClose(input: {
  prints: readonly PathPrint[];
  fromTimestampMs: number;
  closeTimeMs: number;
  quantity: number;
}): DelayedFill | null {
  let last: DelayedFill | null = null;
  for (const p of input.prints) {
    if (p.timestampMs < input.fromTimestampMs) continue;
    if (p.timestampMs > input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    if (p.bidSize < input.quantity) continue;
    last = {
      timestampMs: p.timestampMs,
      bidCents: p.executableBidCents,
      bidSize: p.bidSize,
    };
  }
  return last;
}

export type FirstPassageResult = {
  triggerKind: ExitTriggerKind;
  decisionTimestampMs: number;
  crossingBidCents: number | null;
  targetFirst: boolean | null;
  tauTargetMs: number | null;
  tauGivebackMs: number | null;
};

/**
 * Detect first-passage trigger for a continuation policy.
 * Unreachable targets never fire; giveback / hold-to-close still apply.
 * Already-at-target at landmark → decision at landmark (same as liquidate path).
 */
export function detectContinuationTrigger(input: {
  referenceAskCents: number;
  landmarkBidCents: number;
  landmarkTimestampMs: number;
  closeTimeMs: number;
  prints: readonly PathPrint[];
  targetVsEntryCents: number;
  givebackCents: number;
  mode: "landmark-fixed" | "trailing-peak";
}): FirstPassageResult {
  const targetBid = input.referenceAskCents + input.targetVsEntryCents;
  const unreachable = targetBid > 100;

  if (!unreachable && input.landmarkBidCents >= targetBid) {
    return {
      triggerKind: "already-at-target",
      decisionTimestampMs: input.landmarkTimestampMs,
      crossingBidCents: input.landmarkBidCents,
      targetFirst: true,
      tauTargetMs: 0,
      tauGivebackMs: null,
    };
  }

  let tauTarget: number | null = null;
  let tauGiveback: number | null = null;
  let crossBid: number | null = null;
  let peak = input.landmarkBidCents;
  let failClosed = false;

  for (const p of input.prints) {
    if (p.timestampMs < input.landmarkTimestampMs) continue;
    if (p.timestampMs > input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) {
      if (tauTarget == null && tauGiveback == null) failClosed = true;
      break;
    }
    if (p.executableBidCents == null) continue;
    const bid = p.executableBidCents;
    const dt = p.timestampMs - input.landmarkTimestampMs;
    if (bid > peak) peak = bid;

    if (!unreachable && tauTarget == null && bid >= targetBid) {
      tauTarget = dt;
      if (crossBid == null) crossBid = bid;
    }

    const stopLevel =
      input.mode === "landmark-fixed"
        ? input.landmarkBidCents - input.givebackCents
        : peak - input.givebackCents;
    if (tauGiveback == null && bid <= stopLevel) {
      tauGiveback = dt;
      if (crossBid == null) crossBid = bid;
    }

    if (tauTarget != null && tauGiveback != null) break;
  }

  if (failClosed && tauTarget == null && tauGiveback == null) {
    return {
      triggerKind: "fail-closed-path",
      decisionTimestampMs: input.landmarkTimestampMs,
      crossingBidCents: null,
      targetFirst: null,
      tauTargetMs: null,
      tauGivebackMs: null,
    };
  }

  if (tauTarget != null && tauGiveback != null) {
    if (tauTarget === tauGiveback) {
      return {
        triggerKind: "unobservable-ordering",
        decisionTimestampMs: input.landmarkTimestampMs + tauTarget,
        crossingBidCents: crossBid,
        targetFirst: null,
        tauTargetMs: tauTarget,
        tauGivebackMs: tauGiveback,
      };
    }
    if (tauTarget < tauGiveback) {
      return {
        triggerKind: "favorable-target",
        decisionTimestampMs: input.landmarkTimestampMs + tauTarget,
        crossingBidCents: crossBid,
        targetFirst: true,
        tauTargetMs: tauTarget,
        tauGivebackMs: tauGiveback,
      };
    }
    return {
      triggerKind: "giveback-stop",
      decisionTimestampMs: input.landmarkTimestampMs + tauGiveback,
      crossingBidCents: crossBid,
      targetFirst: false,
      tauTargetMs: tauTarget,
      tauGivebackMs: tauGiveback,
    };
  }

  if (tauTarget != null) {
    return {
      triggerKind: "favorable-target",
      decisionTimestampMs: input.landmarkTimestampMs + tauTarget,
      crossingBidCents: crossBid,
      targetFirst: true,
      tauTargetMs: tauTarget,
      tauGivebackMs: null,
    };
  }

  if (tauGiveback != null) {
    return {
      triggerKind: "giveback-stop",
      decisionTimestampMs: input.landmarkTimestampMs + tauGiveback,
      crossingBidCents: crossBid,
      targetFirst: false,
      tauTargetMs: null,
      tauGivebackMs: tauGiveback,
    };
  }

  return {
    triggerKind: "neither-hold-to-close",
    decisionTimestampMs: input.closeTimeMs,
    crossingBidCents: null,
    targetFirst: false,
    tauTargetMs: null,
    tauGivebackMs: null,
  };
}

export function settlementExitCents(input: {
  side: "YES" | "NO";
  settlementResult: "yes" | "no";
}): number {
  if (input.side === "YES") {
    return input.settlementResult === "yes" ? 100 : 0;
  }
  return input.settlementResult === "no" ? 100 : 0;
}
