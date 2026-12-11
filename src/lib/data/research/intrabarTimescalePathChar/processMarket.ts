/**
 * Opportunity (#140 sampler) → optional +5 landmark → path features.
 * Landmark conditioning happens AFTER opportunity selection (funnel-complete).
 */

import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";
import {
  isEligibleQuote,
  resolveTradeSide,
  sideAskBidCents,
  sideSizes,
} from "@/lib/data/research/causalPathCharacterization/features";
import { selectEarliestEligible } from "@/lib/data/research/causalPathCharacterization/processMarket";
import { barsAreContiguous } from "@/lib/data/research/causalPathCharacterization/indicators";

import { computeBtcClockMarks, midAsOf } from "./btcFeatures";
import { detectLiquidityWarnings } from "./liquidity";
import { completedEmaStateAt, provisionalSepLive } from "./provisionalEma";
import {
  INTRABAR_ADVERSE_GIVEBACK_CENTS,
  INTRABAR_BID_DIST_STRATA,
  INTRABAR_BTC_WARMUP_BARS,
  INTRABAR_CONTINUING_WINNER_ASK_REF_CENTS,
  INTRABAR_EMA_SEP_DROP,
  INTRABAR_HORIZON_MS,
  INTRABAR_LANDMARK_ASK_REF_CENTS,
  INTRABAR_REACTION_DELAY_MS,
  INTRABAR_TTE_STRATA,
} from "./spec";
import type {
  AdverseRow,
  CoinbaseDaySeries,
  ContractStateSnapshot,
  DiscreteWarnEvent,
  LandmarkRow,
  MarketPathRow,
  MinuteBar,
  OpportunityRow,
  PathPrint,
  TradeSide,
} from "./types";

function bidDistStratum(dist: number): string {
  for (const s of INTRABAR_BID_DIST_STRATA) {
    if (dist < s.minInclusive) continue;
    if (s.maxExclusive == null || dist < s.maxExclusive) return s.id;
  }
  return "dist_other";
}

function tteStratum(tteMs: number): string {
  for (const s of INTRABAR_TTE_STRATA) {
    if (tteMs < s.minInclusive) continue;
    if ("maxExclusive" in s && s.maxExclusive != null && tteMs < s.maxExclusive) {
      return s.id;
    }
    if ("maxInclusive" in s && s.maxInclusive != null && tteMs <= s.maxInclusive) {
      return s.id;
    }
  }
  return "tte_other";
}

export function buildPathPrints(input: {
  side: TradeSide;
  quotes: readonly ExecutableQuote[];
  fromTimestampMs: number;
}): PathPrint[] {
  const out: PathPrint[] = [];
  for (const q of input.quotes) {
    if (q.timestampMs < input.fromTimestampMs) continue;
    const { askCents, bidCents, spreadCents } = sideAskBidCents({
      side: input.side,
      yesBidCents: q.yesBidCents,
      yesAskCents: q.yesAskCents,
    });
    const sizes = sideSizes({
      side: input.side,
      yesBidSize: q.yesBidSize,
      yesAskSize: q.yesAskSize,
    });
    const executable = sizes.bidSize >= 1;
    out.push({
      timestampMs: q.timestampMs,
      adapterTimestampMs: q.adapterTimestampMs,
      exchangeTimestampMs: q.exchangeTimestampMs,
      executableBidCents: executable ? bidCents : null,
      sideAskCents: askCents,
      bidSize: sizes.bidSize,
      askSize: sizes.askSize,
      spreadCents,
      chainBreak: q.chainBreak,
      failClosed: q.failClosed,
    });
  }
  return out;
}

function findLandmark(input: {
  prints: readonly PathPrint[];
  observationTimestampMs: number;
  referenceAskCents: number;
  closeTimeMs: number;
}): PathPrint | null {
  const need = input.referenceAskCents + INTRABAR_LANDMARK_ASK_REF_CENTS;
  for (const p of input.prints) {
    if (p.timestampMs < input.observationTimestampMs) continue;
    if (p.timestampMs >= input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    if (p.executableBidCents >= need) return p;
  }
  return null;
}

function resolveAdverse(input: {
  landmark: LandmarkRow;
  prints: readonly PathPrint[];
}): AdverseRow {
  const stop = input.landmark.landmarkBidCents - INTRABAR_ADVERSE_GIVEBACK_CENTS;
  const end = Math.min(
    input.landmark.landmarkTimestampMs + INTRABAR_HORIZON_MS,
    input.landmark.closeTimeMs,
  );
  let a5TimestampMs: number | null = null;
  let status: AdverseRow["status"] = "censored-horizon";

  for (const p of input.prints) {
    if (p.timestampMs <= input.landmark.landmarkTimestampMs) continue;
    if (p.timestampMs > end) break;
    if (p.failClosed || p.chainBreak) {
      status = "censored-fail-closed";
      break;
    }
    if (p.executableBidCents == null) continue;
    if (p.executableBidCents <= stop) {
      a5TimestampMs = p.timestampMs;
      status = "a5";
      break;
    }
  }

  if (status === "censored-horizon" && end >= input.landmark.closeTimeMs) {
    status = "censored-close";
  }

  let continuingWinner: boolean | null = null;
  if (status !== "a5") {
    const needAsk =
      input.landmark.referenceAskCents + INTRABAR_CONTINUING_WINNER_ASK_REF_CENTS;
    continuingWinner = false;
    for (const p of input.prints) {
      if (p.timestampMs <= input.landmark.landmarkTimestampMs) continue;
      if (p.timestampMs > end) break;
      if (p.failClosed || p.chainBreak) break;
      if (p.sideAskCents != null && p.sideAskCents >= needAsk) {
        continuingWinner = true;
        break;
      }
    }
  }

  return {
    marketTicker: input.landmark.marketTicker,
    status,
    a5TimestampMs,
    leadMsFromLandmark:
      a5TimestampMs == null
        ? null
        : a5TimestampMs - input.landmark.landmarkTimestampMs,
    continuingWinner,
  };
}

function bidAtOrBefore(
  prints: readonly PathPrint[],
  timestampMs: number,
): number | null {
  let last: number | null = null;
  for (const p of prints) {
    if (p.timestampMs > timestampMs) break;
    if (p.executableBidCents != null) last = p.executableBidCents;
  }
  return last;
}

function contractSnapshot(input: {
  landmark: LandmarkRow;
  prints: readonly PathPrint[];
}): ContractStateSnapshot {
  const bid = input.landmark.landmarkBidCents;
  const dist = 0;
  const bid1 = bidAtOrBefore(
    input.prints,
    input.landmark.landmarkTimestampMs - 1000,
  );
  const bid3 = bidAtOrBefore(
    input.prints,
    input.landmark.landmarkTimestampMs - 3000,
  );
  return {
    bidCents: bid,
    distBelowLandmarkCents: dist,
    bidChange1sCents: bid1 == null ? null : bid - bid1,
    bidChange3sCents: bid3 == null ? null : bid - bid3,
    tteMs: input.landmark.tteAtLandmarkMs,
    bidDistStratum: bidDistStratum(dist),
    tteStratum: tteStratum(input.landmark.tteAtLandmarkMs),
  };
}

function precedesAfterDelay(
  warnMs: number | null,
  a5Ms: number | null,
  delayMs: number,
): boolean | null {
  if (warnMs == null || a5Ms == null) return null;
  return warnMs + delayMs < a5Ms;
}

function buildDiscreteWarns(input: {
  landmark: LandmarkRow;
  adverse: AdverseRow;
  liquidity: ReturnType<typeof detectLiquidityWarnings>;
  firstEmaSepWarnMs: number | null;
  completedSepDropMs: number | null;
}): DiscreteWarnEvent[] {
  const a5 = input.adverse.a5TimestampMs;
  const mk = (
    kind: DiscreteWarnEvent["kind"],
    timestampMs: number | null,
    fired: boolean,
  ): DiscreteWarnEvent => {
    const precedesA5AfterDelay: Record<string, boolean | null> = {};
    for (const d of INTRABAR_REACTION_DELAY_MS) {
      precedesA5AfterDelay[`delay_${d}`] = precedesAfterDelay(timestampMs, a5, d);
    }
    return {
      kind,
      timestampMs,
      fired,
      leadToA5Ms:
        timestampMs != null && a5 != null ? a5 - timestampMs : null,
      precedesA5AfterDelay,
    };
  };

  return [
    mk("ema_sep_drop", input.firstEmaSepWarnMs, input.firstEmaSepWarnMs != null),
    mk(
      "w_liq",
      input.liquidity.wLiq.timestampMs,
      input.liquidity.wLiq.fired,
    ),
    mk(
      "w_liq_persist_1s",
      input.liquidity.wLiqPersist1s.timestampMs,
      input.liquidity.wLiqPersist1s.fired,
    ),
    mk(
      "completed_1m_sep_drop",
      input.completedSepDropMs,
      input.completedSepDropMs != null,
    ),
  ];
}

/**
 * Detect first time completed-bar sep drops ≥ 0.25 vs landmark completed sep
 * (baseline: last completed 1m state — not provisional).
 */
function firstCompletedSepDropMs(input: {
  bars: readonly MinuteBar[];
  landmark: LandmarkRow;
  landmarkCompletedSep: number;
  adverseStopMs: number;
}): number | null {
  const startBar = Math.floor(input.landmark.landmarkTimestampMs / 60_000) * 60_000
    + 60_000;
  for (
    let closeMs = startBar;
    closeMs <= input.adverseStopMs;
    closeMs += 60_000
  ) {
    const st = completedEmaStateAt({
      bars: input.bars,
      asOfTimestampMs: closeMs,
      side: input.landmark.side,
    });
    if (!st) continue;
    if (st.sep <= input.landmarkCompletedSep - INTRABAR_EMA_SEP_DROP) {
      return closeMs;
    }
  }
  return null;
}

export function processMarketIntrabar(input: {
  marketTicker: string;
  utcDayKey: string;
  startMs: number;
  expiryMs: number;
  quotes: readonly ExecutableQuote[];
  bars: readonly MinuteBar[];
  series: CoinbaseDaySeries;
  floorStrike: number;
  coinbaseAlignShiftMs?: number;
}):
  | { kind: "opportunity-only"; opportunity: OpportunityRow }
  | { kind: "full"; row: MarketPathRow }
  | { skipReason: string } {
  const selected = selectEarliestEligible({
    quotes: input.quotes,
    startMs: input.startMs,
    expiryMs: input.expiryMs,
  });
  if (!selected) return { skipReason: "no-eligible-observation" };

  // Warmup check using completed bars only.
  const completedAtObs = completedEmaStateAt({
    bars: input.bars,
    asOfTimestampMs: selected.quote.timestampMs,
    side: "YES", // side resolved below; warmup only needs index
  });
  if (!completedAtObs || completedAtObs.endIndex + 1 < INTRABAR_BTC_WARMUP_BARS) {
    return { skipReason: "insufficient-btc-warmup" };
  }
  const warmupStart = completedAtObs.endIndex - INTRABAR_BTC_WARMUP_BARS + 1;
  if (warmupStart < 0) return { skipReason: "insufficient-btc-warmup" };
  const warmupSlice = input.bars.slice(warmupStart, completedAtObs.endIndex + 1);
  if (!barsAreContiguous(warmupSlice)) {
    return { skipReason: "insufficient-btc-warmup-gap" };
  }

  const side = resolveTradeSide({
    btcClose: completedAtObs.close,
    floorStrike: input.floorStrike,
  });

  // Recompute completed state with correct side.
  const completedSide = completedEmaStateAt({
    bars: input.bars,
    asOfTimestampMs: selected.quote.timestampMs,
    side,
  });
  if (!completedSide) return { skipReason: "feature-unavailable" };

  const elig = isEligibleQuote({
    yesBidCents: selected.quote.yesBidCents,
    yesAskCents: selected.quote.yesAskCents,
    yesBidSize: selected.quote.yesBidSize,
    yesAskSize: selected.quote.yesAskSize,
    tteMs: selected.tteMs,
    failClosed: selected.quote.failClosed,
    chainBreak: selected.quote.chainBreak,
  });
  if (!elig.ok) return { skipReason: elig.reason };

  const { askCents, bidCents } = sideAskBidCents({
    side,
    yesBidCents: selected.quote.yesBidCents,
    yesAskCents: selected.quote.yesAskCents,
  });

  const opportunity: OpportunityRow = {
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    observationTimestampMs: selected.quote.timestampMs,
    closeTimeMs: input.expiryMs,
    side,
    referenceAskCents: askCents,
    referenceBidCents: bidCents,
    floorStrike: input.floorStrike,
    tteMs: selected.tteMs,
    btcCloseCompleted: completedSide.close,
    completedSep: completedSide.sep,
    completedEr: completedSide.er15,
    completedAtr: completedSide.atr14,
    completedEma9: completedSide.ema9,
    completedEma21: completedSide.ema21,
  };

  const prints = buildPathPrints({
    side,
    quotes: input.quotes,
    fromTimestampMs: selected.quote.timestampMs,
  });

  const lmPrint = findLandmark({
    prints,
    observationTimestampMs: selected.quote.timestampMs,
    referenceAskCents: askCents,
    closeTimeMs: input.expiryMs,
  });
  if (!lmPrint || lmPrint.executableBidCents == null || lmPrint.spreadCents == null) {
    return { kind: "opportunity-only", opportunity };
  }

  const shift = input.coinbaseAlignShiftMs ?? 0;
  const midAtLandmark = midAsOf({
    series: input.series,
    timestampMs: lmPrint.timestampMs,
    coinbaseAlignShiftMs: shift,
  });

  const completedAtLandmark =
    completedEmaStateAt({
      bars: input.bars,
      asOfTimestampMs: lmPrint.timestampMs - shift,
      side,
    }) ?? completedSide;

  let landmarkSepLive: number | null = null;
  let landmarkAtrFrozen: number | null = completedAtLandmark.atr14;
  if (midAtLandmark != null) {
    const live = provisionalSepLive({
      currentMid: midAtLandmark,
      completed: completedAtLandmark,
      side,
    });
    landmarkSepLive = live.sep;
    landmarkAtrFrozen = live.atrFrozen;
  }

  const landmark: LandmarkRow = {
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    observationTimestampMs: selected.quote.timestampMs,
    landmarkTimestampMs: lmPrint.timestampMs,
    closeTimeMs: input.expiryMs,
    side,
    referenceAskCents: askCents,
    landmarkBidCents: lmPrint.executableBidCents,
    landmarkAskCents: lmPrint.sideAskCents ?? askCents,
    landmarkBidSize: lmPrint.bidSize,
    landmarkSpreadCents: lmPrint.spreadCents,
    landmarkSepLive,
    landmarkAtrFrozen,
    tteAtLandmarkMs: input.expiryMs - lmPrint.timestampMs,
  };

  const adverseStopBid =
    landmark.landmarkBidCents - INTRABAR_ADVERSE_GIVEBACK_CENTS;
  const adverse = resolveAdverse({ landmark, prints });
  const liquidity = detectLiquidityWarnings({
    landmark,
    prints,
    adverseStopBid,
  });

  const btcMarks = computeBtcClockMarks({
    landmark,
    series: input.series,
    bars: input.bars,
    landmarkCompleted: completedAtLandmark,
    landmarkSepLive,
    coinbaseAlignShiftMs: shift,
  });

  // Discrete EMA-sep warn must precede A5 when A5 exists (strict lead-time).
  const firstEmaSepWarnMs =
    btcMarks.find((m) => {
      if (!m.emaSepWarn) return false;
      if (adverse.a5TimestampMs == null) return true;
      return m.timestampMs < adverse.a5TimestampMs;
    })?.timestampMs ?? null;

  const horizonEnd = Math.min(
    landmark.landmarkTimestampMs + INTRABAR_HORIZON_MS,
    landmark.closeTimeMs,
  );
  const completedSepDropMs = firstCompletedSepDropMs({
    bars: input.bars,
    landmark,
    landmarkCompletedSep: completedAtLandmark.sep,
    adverseStopMs: adverse.a5TimestampMs ?? horizonEnd,
  });

  const discreteWarns = buildDiscreteWarns({
    landmark,
    adverse,
    liquidity,
    firstEmaSepWarnMs,
    completedSepDropMs,
  });

  const mark15 = btcMarks.find((m) => m.markOffsetMs === 15_000);
  const shapeScores = {
    efficiency30At15s: mark15?.efficiency30 ?? null,
    momDeteriorationAt15s: mark15?.momDeterioration ?? null,
    pullbackThenRecovery: mark15?.momDeterioration ?? null,
    liqPersistFired: liquidity.wLiqPersist1s.fired,
    liqInstantOnly: liquidity.wLiq.fired && !liquidity.wLiqPersist1s.fired,
  };

  return {
    kind: "full",
    row: {
      opportunity,
      landmark,
      adverse,
      liquidity,
      btcMarks,
      discreteWarns,
      contractAtLandmark: contractSnapshot({ landmark, prints }),
      firstEmaSepWarnMs,
      shapeScores,
    },
  };
}
