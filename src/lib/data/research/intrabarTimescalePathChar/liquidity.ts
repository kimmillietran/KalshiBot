/**
 * Kalshi liquidity warnings — independent reimplementation of the #143 family
 * (instant W_liq = depth OR spread; persist≥1s diagnostic). Side bid size only.
 */

import {
  INTRABAR_DEPTH_RATIO_MAX,
  INTRABAR_HORIZON_MS,
  INTRABAR_LIQ_PERSIST_MS,
  INTRABAR_SPREAD_WIDEN_CENTS,
} from "./spec";
import type { LandmarkRow, LiquidityHit, LiquidityWarnings, PathPrint } from "./types";

function emptyHit(): LiquidityHit {
  return {
    fired: false,
    timestampMs: null,
    bidCents: null,
    bidSize: null,
    spreadCents: null,
  };
}

function horizonEndMs(landmark: LandmarkRow): number {
  return Math.min(
    landmark.landmarkTimestampMs + INTRABAR_HORIZON_MS,
    landmark.closeTimeMs,
  );
}

function depthTriggered(bidSize: number, landmarkBidSize: number): boolean {
  return bidSize <= INTRABAR_DEPTH_RATIO_MAX * landmarkBidSize;
}

function spreadTriggered(
  spreadCents: number,
  landmarkSpreadCents: number,
): boolean {
  return spreadCents >= landmarkSpreadCents + INTRABAR_SPREAD_WIDEN_CENTS;
}

function detectLiqPersist1s(input: {
  landmark: LandmarkRow;
  prints: readonly PathPrint[];
  adverseStopBid: number;
  wLiqStartMs: number | null;
}): LiquidityHit {
  if (input.wLiqStartMs == null) {
    return { ...emptyHit(), observable: true, reason: "no-instantaneous-w-liq" };
  }
  const start = input.wLiqStartMs;
  const needUntil = start + INTRABAR_LIQ_PERSIST_MS;
  const end = horizonEndMs(input.landmark);
  if (needUntil > end) {
    return { ...emptyHit(), observable: false, reason: "horizon-before-1s-window" };
  }

  let lastCondPrint: PathPrint | null = null;
  let sawAtOrAfter1s = false;

  for (const p of input.prints) {
    if (p.timestampMs < start) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) {
      return {
        ...emptyHit(),
        observable: false,
        reason: "fail-closed-during-persist-window",
      };
    }
    if (p.executableBidCents == null || p.spreadCents == null) {
      return {
        ...emptyHit(),
        observable: false,
        reason: "invalid-book-during-persist-window",
      };
    }
    if (p.executableBidCents <= input.adverseStopBid) {
      return {
        ...emptyHit(),
        observable: true,
        reason: "adverse-before-1s-persist",
      };
    }
    const cond =
      depthTriggered(p.bidSize, input.landmark.landmarkBidSize)
      || spreadTriggered(p.spreadCents, input.landmark.landmarkSpreadCents);
    if (!cond) {
      return { ...emptyHit(), observable: true, reason: "recovered-before-1s" };
    }
    lastCondPrint = p;
    if (p.timestampMs >= needUntil) {
      sawAtOrAfter1s = true;
      break;
    }
  }

  if (!sawAtOrAfter1s || lastCondPrint == null) {
    return {
      ...emptyHit(),
      observable: false,
      reason: "no-quote-at-or-after-1s-while-condition-held",
    };
  }

  return {
    fired: true,
    timestampMs: lastCondPrint.timestampMs,
    bidCents: lastCondPrint.executableBidCents,
    bidSize: lastCondPrint.bidSize,
    spreadCents: lastCondPrint.spreadCents,
    observable: true,
    reason: "persisted-1s",
  };
}

export function detectLiquidityWarnings(input: {
  landmark: LandmarkRow;
  prints: readonly PathPrint[];
  adverseStopBid: number;
}): LiquidityWarnings {
  const end = horizonEndMs(input.landmark);
  let wDepth = emptyHit();
  let wSpread = emptyHit();
  let wLiq = emptyHit();

  for (const p of input.prints) {
    if (p.timestampMs <= input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null || p.spreadCents == null) continue;
    if (p.executableBidCents <= input.adverseStopBid) break;

    const depth = depthTriggered(p.bidSize, input.landmark.landmarkBidSize);
    const spread = spreadTriggered(
      p.spreadCents,
      input.landmark.landmarkSpreadCents,
    );

    if (depth && !wDepth.fired) {
      wDepth = {
        fired: true,
        timestampMs: p.timestampMs,
        bidCents: p.executableBidCents,
        bidSize: p.bidSize,
        spreadCents: p.spreadCents,
      };
    }
    if (spread && !wSpread.fired) {
      wSpread = {
        fired: true,
        timestampMs: p.timestampMs,
        bidCents: p.executableBidCents,
        bidSize: p.bidSize,
        spreadCents: p.spreadCents,
      };
    }
    if ((depth || spread) && !wLiq.fired) {
      wLiq = {
        fired: true,
        timestampMs: p.timestampMs,
        bidCents: p.executableBidCents,
        bidSize: p.bidSize,
        spreadCents: p.spreadCents,
      };
    }
    if (wLiq.fired && wDepth.fired && wSpread.fired) break;
  }

  let firstComponent: LiquidityWarnings["firstComponent"] = "neither";
  if (wDepth.fired && wSpread.fired) {
    if (wDepth.timestampMs === wSpread.timestampMs) firstComponent = "both";
    else if ((wDepth.timestampMs ?? Infinity) < (wSpread.timestampMs ?? Infinity)) {
      firstComponent = "depth";
    } else firstComponent = "spread";
  } else if (wDepth.fired) firstComponent = "depth";
  else if (wSpread.fired) firstComponent = "spread";

  const wLiqPersist1s = detectLiqPersist1s({
    landmark: input.landmark,
    prints: input.prints,
    adverseStopBid: input.adverseStopBid,
    wLiqStartMs: wLiq.timestampMs,
  });

  return { wLiq, wDepth, wSpread, firstComponent, wLiqPersist1s };
}
