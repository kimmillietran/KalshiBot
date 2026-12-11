import {
  EARLY_BAIL_ADVERSE_GIVEBACK_CENTS,
  EARLY_BAIL_CONTINUING_WINNER_ASK_REF_CENTS,
  EARLY_BAIL_HORIZON_MS,
} from "./spec";
import type { AdverseEvent, LandmarkOpp, PathPrint } from "./types";

function horizonEndMs(landmark: LandmarkOpp): number {
  return Math.min(
    landmark.landmarkTimestampMs + EARLY_BAIL_HORIZON_MS,
    landmark.closeTimeMs,
  );
}

export function findAdverseA5(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
}): AdverseEvent {
  const stop = input.landmark.landmarkBidCents - EARLY_BAIL_ADVERSE_GIVEBACK_CENTS;
  const end = horizonEndMs(input.landmark);
  for (const p of input.prints) {
    if (p.timestampMs < input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) {
      return {
        kind: "a5",
        timestampMs: null,
        crossingBidCents: null,
        censored: true,
        censorReason: "fail-closed",
      };
    }
    if (p.executableBidCents == null) continue;
    if (p.executableBidCents <= stop) {
      return {
        kind: "a5",
        timestampMs: p.timestampMs,
        crossingBidCents: p.executableBidCents,
        censored: false,
        censorReason: "none",
      };
    }
  }
  const reason =
    end >= input.landmark.closeTimeMs ? "close" : "horizon";
  return {
    kind: "a5",
    timestampMs: null,
    crossingBidCents: null,
    censored: true,
    censorReason: reason,
  };
}

export function findAdversePeakMinus10(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
}): AdverseEvent {
  const end = horizonEndMs(input.landmark);
  let peak = input.landmark.landmarkBidCents;
  for (const p of input.prints) {
    if (p.timestampMs < input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) {
      return {
        kind: "peak_minus_10",
        timestampMs: null,
        crossingBidCents: null,
        censored: true,
        censorReason: "fail-closed",
      };
    }
    if (p.executableBidCents == null) continue;
    const bid = p.executableBidCents;
    if (bid > peak) peak = bid;
    if (bid <= peak - 10) {
      return {
        kind: "peak_minus_10",
        timestampMs: p.timestampMs,
        crossingBidCents: bid,
        censored: false,
        censorReason: "none",
      };
    }
  }
  return {
    kind: "peak_minus_10",
    timestampMs: null,
    crossingBidCents: null,
    censored: true,
    censorReason: end >= input.landmark.closeTimeMs ? "close" : "horizon",
  };
}

export function findAdverseReturnToEntry(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
}): AdverseEvent {
  const end = horizonEndMs(input.landmark);
  const entry = input.landmark.referenceAskCents;
  for (const p of input.prints) {
    if (p.timestampMs < input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) {
      return {
        kind: "return_to_entry",
        timestampMs: null,
        crossingBidCents: null,
        censored: true,
        censorReason: "fail-closed",
      };
    }
    if (p.executableBidCents == null) continue;
    if (p.executableBidCents <= entry) {
      return {
        kind: "return_to_entry",
        timestampMs: p.timestampMs,
        crossingBidCents: p.executableBidCents,
        censored: false,
        censorReason: "none",
      };
    }
  }
  return {
    kind: "return_to_entry",
    timestampMs: null,
    crossingBidCents: null,
    censored: true,
    censorReason: end >= input.landmark.closeTimeMs ? "close" : "horizon",
  };
}

/** Among non-A5 paths: reaches +10 ask-ref within H (continuing winner probe). */
export function isContinuingWinnerWithinH(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
  adverseA5Occurred: boolean;
}): boolean {
  if (input.adverseA5Occurred) return false;
  const end = horizonEndMs(input.landmark);
  const target =
    input.landmark.referenceAskCents + EARLY_BAIL_CONTINUING_WINNER_ASK_REF_CENTS;
  for (const p of input.prints) {
    if (p.timestampMs < input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    if (p.executableBidCents >= target) return true;
  }
  return false;
}

export function bidAtOrAfter(input: {
  prints: readonly PathPrint[];
  fromTimestampMs: number;
  closeTimeMs: number;
}): number | null {
  for (const p of input.prints) {
    if (p.timestampMs < input.fromTimestampMs) continue;
    if (p.timestampMs > input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents != null) return p.executableBidCents;
  }
  return null;
}
