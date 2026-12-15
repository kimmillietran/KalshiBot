import {
  computeAtrSeries,
  computeEmaSeries,
  rightmostCompletedBarIndex,
} from "@/lib/data/research/causalPathCharacterization/indicators";
import { CAUSAL_PATH_INDICATOR } from "@/lib/data/research/causalPathCharacterization/spec";
import type { MinuteBar } from "@/lib/data/research/causalPathCharacterization/types";

import {
  EARLY_BAIL_BTC_SEP_DROP,
  EARLY_BAIL_DEPTH_RATIO_MAX,
  EARLY_BAIL_HORIZON_MS,
  EARLY_BAIL_LIQ_PERSIST_MS,
  EARLY_BAIL_SPREAD_WIDEN_CENTS,
} from "./spec";
import type {
  AdverseEvent,
  BtcWarningResult,
  LandmarkOpp,
  LiquidityComponentHit,
  LiquidityWarningResult,
  PathPrint,
} from "./types";

function horizonEndMs(landmark: LandmarkOpp): number {
  return Math.min(
    landmark.landmarkTimestampMs + EARLY_BAIL_HORIZON_MS,
    landmark.closeTimeMs,
  );
}

export function landmarkLiquidityBaseline(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
}): { bidSize: number; spreadCents: number; print: PathPrint } | null {
  // Exact landmark print if present; else first executable print at/after landmark.
  let at: PathPrint | null = null;
  for (const p of input.prints) {
    if (p.timestampMs < input.landmark.landmarkTimestampMs) continue;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    if (p.timestampMs === input.landmark.landmarkTimestampMs) {
      at = p;
      break;
    }
    if (at == null) at = p;
    if (p.timestampMs > input.landmark.landmarkTimestampMs) break;
  }
  if (at == null || at.spreadCents == null) return null;
  // Side-specific bid size from the print (NOT min(bid,ask)).
  return {
    bidSize: at.bidSize,
    spreadCents: at.spreadCents,
    print: at,
  };
}

function emptyHit(): LiquidityComponentHit {
  return {
    fired: false,
    timestampMs: null,
    bidCents: null,
    bidSize: null,
    spreadCents: null,
  };
}

function depthTriggered(
  bidSize: number,
  landmarkBidSize: number,
): boolean {
  return bidSize <= EARLY_BAIL_DEPTH_RATIO_MAX * landmarkBidSize;
}

function spreadTriggered(
  spreadCents: number,
  landmarkSpreadCents: number,
): boolean {
  return spreadCents >= landmarkSpreadCents + EARLY_BAIL_SPREAD_WIDEN_CENTS;
}

/**
 * Instantaneous liquidity warnings. W_liq = W_depth OR W_spread.
 * Must fire while bid still above A5 stop (warn precedes adverse price).
 */
export function detectLiquidityWarnings(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
  landmarkBidSize: number;
  landmarkSpreadCents: number;
  adverseStopBid: number;
}): LiquidityWarningResult {
  const end = horizonEndMs(input.landmark);
  let wDepth = emptyHit();
  let wSpread = emptyHit();
  let wLiq = emptyHit();
  // Align landmark inclusion with findAdverseA5 (`<`, not `<=`): A5 can occur
  // on a landmark-timestamp print; skipping that batch let W_liq fire later on
  // a recovered book after adverse.
  let adverseHitTs: number | null = null;

  for (const p of input.prints) {
    if (p.timestampMs < input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) break;
    // Align with findAdverseA5: missing executable skips; A5 stop ends the
    // search even when spread is null (otherwise a later recovered print can
    // fire W_liq after adverse).
    if (p.executableBidCents == null) continue;
    if (p.executableBidCents <= input.adverseStopBid) {
      adverseHitTs = p.timestampMs;
      break;
    }
    if (p.spreadCents == null) continue;

    const depth = depthTriggered(p.bidSize, input.landmarkBidSize);
    const spread = spreadTriggered(p.spreadCents, input.landmarkSpreadCents);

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

  // Warn must strictly precede adverse (same-ms batch counts as not preceding).
  if (adverseHitTs != null) {
    const precedes = (hit: ReturnType<typeof emptyHit>) =>
      hit.fired
      && hit.timestampMs != null
      && hit.timestampMs < adverseHitTs
        ? hit
        : emptyHit();
    wLiq = precedes(wLiq);
    wDepth = precedes(wDepth);
    wSpread = precedes(wSpread);
  }

  let firstComponent: LiquidityWarningResult["firstComponent"] = "neither";
  if (wDepth.fired && wSpread.fired) {
    if (wDepth.timestampMs === wSpread.timestampMs) firstComponent = "both";
    else if ((wDepth.timestampMs ?? Infinity) < (wSpread.timestampMs ?? Infinity)) {
      firstComponent = "depth";
    } else firstComponent = "spread";
  } else if (wDepth.fired) firstComponent = "depth";
  else if (wSpread.fired) firstComponent = "spread";

  const persist = detectLiqPersist1s({
    landmark: input.landmark,
    prints: input.prints,
    landmarkBidSize: input.landmarkBidSize,
    landmarkSpreadCents: input.landmarkSpreadCents,
    adverseStopBid: input.adverseStopBid,
    wLiqStartMs: wLiq.timestampMs,
  });

  return { wLiq, wDepth, wSpread, firstComponent, wLiqPersist1s: persist };
}

/**
 * Predeclared 1s persistence diagnostic: after first W_liq print, require the
 * OR condition to hold on every subsequent observable print until +1s, with
 * at least one print at/after +1s. Unchanged quotes are not new evidence;
 * gaps/fail-closed → unobservable.
 */
function detectLiqPersist1s(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
  landmarkBidSize: number;
  landmarkSpreadCents: number;
  adverseStopBid: number;
  wLiqStartMs: number | null;
}): LiquidityWarningResult["wLiqPersist1s"] {
  if (input.wLiqStartMs == null) {
    return {
      ...emptyHit(),
      observable: true,
      reason: "no-instantaneous-w-liq",
    };
  }
  const start = input.wLiqStartMs;
  const needUntil = start + EARLY_BAIL_LIQ_PERSIST_MS;
  const end = horizonEndMs(input.landmark);
  if (needUntil > end) {
    return {
      ...emptyHit(),
      observable: false,
      reason: "horizon-before-1s-window",
    };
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
    if (p.executableBidCents == null) {
      return {
        ...emptyHit(),
        observable: false,
        reason: "invalid-book-during-persist-window",
      };
    }
    // Adverse stop beats null-spread unobservable (same order as W_liq scan).
    if (p.executableBidCents <= input.adverseStopBid) {
      return {
        ...emptyHit(),
        observable: true,
        reason: "adverse-before-1s-persist",
      };
    }
    if (p.spreadCents == null) {
      return {
        ...emptyHit(),
        observable: false,
        reason: "invalid-book-during-persist-window",
      };
    }
    const cond =
      depthTriggered(p.bidSize, input.landmarkBidSize)
      || spreadTriggered(p.spreadCents, input.landmarkSpreadCents);
    if (!cond) {
      return {
        ...emptyHit(),
        observable: true,
        reason: "recovered-before-1s",
      };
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

export function recoveryWithin1s(input: {
  prints: readonly PathPrint[];
  warnTimestampMs: number | null;
  landmarkBidSize: number;
  landmarkSpreadCents: number;
  kind: "depth" | "spread";
  closeTimeMs: number;
}): boolean | null {
  if (input.warnTimestampMs == null) return null;
  const until = input.warnTimestampMs + EARLY_BAIL_LIQ_PERSIST_MS;
  for (const p of input.prints) {
    if (p.timestampMs <= input.warnTimestampMs) continue;
    if (p.timestampMs > until) break;
    if (p.timestampMs > input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) return null;
    if (p.executableBidCents == null || p.spreadCents == null) return null;
    if (input.kind === "depth") {
      if (!depthTriggered(p.bidSize, input.landmarkBidSize)) return true;
    } else if (!spreadTriggered(p.spreadCents, input.landmarkSpreadCents)) {
      return true;
    }
  }
  return false;
}

function sideAlignedSep(input: {
  bars: readonly MinuteBar[];
  endIndex: number;
  side: "YES" | "NO";
}): number | null {
  if (input.endIndex < 0) return null;
  const closes = input.bars.map((b) => b.close);
  const ema9 = computeEmaSeries(closes, CAUSAL_PATH_INDICATOR.emaFastPeriod);
  const ema21 = computeEmaSeries(closes, CAUSAL_PATH_INDICATOR.emaSlowPeriod);
  const atrs = computeAtrSeries(input.bars, CAUSAL_PATH_INDICATOR.atrPeriod);
  const e9 = ema9[input.endIndex];
  const e21 = ema21[input.endIndex];
  const atr = atrs[input.endIndex];
  if (
    e9 == null
    || e21 == null
    || atr == null
    || atr <= CAUSAL_PATH_INDICATOR.atrZeroEpsilon
  ) {
    return null;
  }
  const raw = (e9 - e21) / atr;
  return input.side === "YES" ? raw : -raw;
}

export function detectBtcWarning(input: {
  landmark: LandmarkOpp;
  bars: readonly MinuteBar[];
  adverseA5: AdverseEvent;
}): BtcWarningResult {
  const endIdxAtLandmark = rightmostCompletedBarIndex(
    input.bars,
    input.landmark.landmarkTimestampMs,
  );
  const sepAtLandmark = sideAlignedSep({
    bars: input.bars,
    endIndex: endIdxAtLandmark,
    side: input.landmark.side,
  });

  if (sepAtLandmark == null || endIdxAtLandmark < 0) {
    return {
      sepAtLandmark,
      nextCompletedCandleCloseTimeMs: null,
      warningTimestampMs: null,
      warningSep: null,
      temporalClass: "missing-invalid-btc",
      msLandmarkToNextCandle: null,
    };
  }

  const nextIdx = endIdxAtLandmark + 1;
  if (nextIdx >= input.bars.length) {
    return {
      sepAtLandmark,
      nextCompletedCandleCloseTimeMs: null,
      warningTimestampMs: null,
      warningSep: null,
      temporalClass: input.adverseA5.timestampMs == null
        ? "no-adverse-in-horizon"
        : "no-completed-candle-before-adverse",
      msLandmarkToNextCandle: null,
    };
  }

  const nextBar = input.bars[nextIdx]!;
  const nextClose = nextBar.closeTimeMs;
  const msLandmarkToNextCandle =
    nextClose - input.landmark.landmarkTimestampMs;

  const horizonEnd = horizonEndMs(input.landmark);
  const adverseTs = input.adverseA5.timestampMs;

  // Scan completed bars after landmark; causal availability = closeTimeMs.
  let warningTimestampMs: number | null = null;
  let warningSep: number | null = null;
  for (let i = nextIdx; i < input.bars.length; i += 1) {
    const bar = input.bars[i]!;
    if (bar.closeTimeMs > horizonEnd) break;
    const sep = sideAlignedSep({
      bars: input.bars,
      endIndex: i,
      side: input.landmark.side,
    });
    if (sep == null) continue;
    if (sep <= sepAtLandmark - EARLY_BAIL_BTC_SEP_DROP) {
      warningTimestampMs = bar.closeTimeMs;
      warningSep = sep;
      break;
    }
  }

  let temporalClass: BtcWarningResult["temporalClass"];
  if (adverseTs == null) {
    // No A5 in horizon — opportunity accounting still reported separately.
    temporalClass = "no-adverse-in-horizon";
  } else if (nextClose > adverseTs) {
    temporalClass = "no-completed-candle-before-adverse";
  } else if (warningTimestampMs == null) {
    temporalClass = "candle-but-no-warning";
  } else if (warningTimestampMs < adverseTs) {
    temporalClass = "warning-before-adverse";
  } else {
    temporalClass = "warning-at-or-after-adverse";
  }

  return {
    sepAtLandmark,
    nextCompletedCandleCloseTimeMs: nextClose,
    warningTimestampMs,
    warningSep,
    temporalClass,
    msLandmarkToNextCandle,
  };
}
