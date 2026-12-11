import {
  POST_PLUS5_LANDMARK_GIVEBACK_CENTS,
  POST_PLUS5_TARGETS_VS_ENTRY_CENTS,
  POST_PLUS5_TRAILING_GIVEBACK_CENTS,
  type MatrixCellStatus,
} from "./spec";
import type { LandmarkRecord, MatrixCell, PathPrint } from "./types";

export function isStructurallyUnreachableTarget(
  referenceAskCents: number,
  targetVsEntryCents: number,
): boolean {
  return referenceAskCents + targetVsEntryCents > 100;
}

/**
 * First-passage matrix after landmark for landmark-fixed and trailing-peak modes.
 * Uses actual landmark bid (may overshoot +5). Crossing bids retained with overshoot.
 */
export function computeTargetGivebackMatrix(input: {
  landmark: LandmarkRecord;
  prints: readonly PathPrint[];
}): MatrixCell[] {
  const cells: MatrixCell[] = [];
  const A0 = input.landmark.referenceAskCents;
  const L = input.landmark.landmarkBidCents;
  const tL = input.landmark.landmarkTimestampMs;

  for (const target of POST_PLUS5_TARGETS_VS_ENTRY_CENTS) {
    for (const gb of POST_PLUS5_LANDMARK_GIVEBACK_CENTS) {
      cells.push(
        evaluateCell({
          mode: "landmark-fixed",
          targetVsEntryCents: target,
          givebackCents: gb,
          A0,
          landmarkBid: L,
          landmarkTs: tL,
          prints: input.prints,
        }),
      );
    }
    for (const gb of POST_PLUS5_TRAILING_GIVEBACK_CENTS) {
      cells.push(
        evaluateCell({
          mode: "trailing-peak",
          targetVsEntryCents: target,
          givebackCents: gb,
          A0,
          landmarkBid: L,
          landmarkTs: tL,
          prints: input.prints,
        }),
      );
    }
  }
  return cells;
}

function evaluateCell(input: {
  mode: "landmark-fixed" | "trailing-peak";
  targetVsEntryCents: number;
  givebackCents: number;
  A0: number;
  landmarkBid: number;
  landmarkTs: number;
  prints: readonly PathPrint[];
}): MatrixCell {
  const targetBid = input.A0 + input.targetVsEntryCents;

  if (isStructurallyUnreachableTarget(input.A0, input.targetVsEntryCents)) {
    return {
      targetVsEntryCents: input.targetVsEntryCents,
      givebackCents: input.givebackCents,
      mode: input.mode,
      status: "structurally-unreachable",
      tauTargetMs: null,
      tauGivebackMs: null,
      crossingBidCents: null,
      incrementalVsLandmarkCents: null,
    };
  }

  if (input.landmarkBid >= targetBid) {
    return {
      targetVsEntryCents: input.targetVsEntryCents,
      givebackCents: input.givebackCents,
      mode: input.mode,
      status: "already-satisfied-at-landmark",
      tauTargetMs: 0,
      tauGivebackMs: null,
      crossingBidCents: input.landmarkBid,
      incrementalVsLandmarkCents: 0,
    };
  }

  let tauTarget: number | null = null;
  let tauGiveback: number | null = null;
  let crossBid: number | null = null;
  let peak = input.landmarkBid;
  let unobservable = false;

  for (const p of input.prints) {
    if (p.timestampMs < input.landmarkTs) continue;
    if (p.failClosed || p.chainBreak) {
      if (tauTarget == null && tauGiveback == null) unobservable = true;
      break;
    }
    if (p.executableBidCents == null) continue;
    const bid = p.executableBidCents;
    const dt = p.timestampMs - input.landmarkTs;
    if (bid > peak) peak = bid;

    // crossingBidCents is the bid at the *first* decisive event only.
    // Do not overwrite after giveback-first when a later print also hits target
    // (and vice versa); incrementalVsLandmarkCents depends on that print.
    if (tauTarget == null && bid >= targetBid) {
      tauTarget = dt;
      if (crossBid == null) crossBid = bid;
    }

    const stopLevel =
      input.mode === "landmark-fixed"
        ? input.landmarkBid - input.givebackCents
        : peak - input.givebackCents;
    if (tauGiveback == null && bid <= stopLevel) {
      tauGiveback = dt;
      if (crossBid == null) crossBid = bid;
    }

    if (tauTarget != null && tauGiveback != null) break;
  }

  let status: MatrixCellStatus;
  if (unobservable && tauTarget == null && tauGiveback == null) {
    status = "unobservable-ordering";
  } else if (tauTarget != null && tauGiveback != null) {
    if (tauTarget < tauGiveback) status = "favorable-first";
    else if (tauGiveback < tauTarget) status = "giveback-first";
    else status = "unobservable-ordering";
  } else if (tauTarget != null) {
    status = "favorable-first";
  } else if (tauGiveback != null) {
    status = "giveback-first";
  } else {
    status = "neither-by-close";
  }

  let incremental: number | null = null;
  if (status === "favorable-first" && crossBid != null) {
    incremental = crossBid - input.landmarkBid;
  } else if (status === "giveback-first" && crossBid != null) {
    incremental = crossBid - input.landmarkBid;
  } else if (status === "neither-by-close") {
    // Mark-to-market at last executable print after landmark
    let last: number | null = null;
    for (const p of input.prints) {
      if (p.timestampMs < input.landmarkTs) continue;
      if (p.failClosed || p.chainBreak) break;
      if (p.executableBidCents != null) last = p.executableBidCents;
    }
    if (last != null) incremental = last - input.landmarkBid;
  }

  return {
    targetVsEntryCents: input.targetVsEntryCents,
    givebackCents: input.givebackCents,
    mode: input.mode,
    status,
    tauTargetMs: tauTarget,
    tauGivebackMs: tauGiveback,
    crossingBidCents: crossBid,
    incrementalVsLandmarkCents: incremental,
  };
}

/** Locate first ask-ref +5¢ executable passage; retain actual overshoot bid. */
export function findPlus5Landmark(input: {
  referenceAskCents: number;
  observationTimestampMs: number;
  prints: readonly PathPrint[];
}): { timestampMs: number; bidCents: number; askRefExcCents: number } | null {
  for (const p of input.prints) {
    if (p.timestampMs <= input.observationTimestampMs) continue;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    const exc = p.executableBidCents - input.referenceAskCents;
    if (exc >= 5) {
      return {
        timestampMs: p.timestampMs,
        bidCents: p.executableBidCents,
        askRefExcCents: exc,
      };
    }
  }
  return null;
}
