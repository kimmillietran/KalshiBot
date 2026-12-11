import { CAUSAL_PATH_CONTINUATION_TARGETS_CENTS } from "./spec";
import {
  computeAtrSeries,
  computeEmaSeries,
  efficiencyRatioAt,
  rightmostCompletedBarIndex,
} from "./indicators";
import { CAUSAL_PATH_INDICATOR } from "./spec";
import type {
  ContinuationAfterPlus5,
  MinuteBar,
  PathPoint,
  TradeSide,
} from "./types";

/**
 * Conditional continuation after first executable +5¢ ask-referenced passage.
 * Giveback is measured from the +5 landmark / running peak — not as entry loss.
 */
export function computeContinuationAfterPlus5(input: {
  marketTicker: string;
  utcDayKey: string;
  side: TradeSide;
  referenceAskCents: number;
  observationTimestampMs: number;
  closeTimeMs: number;
  points: readonly PathPoint[];
  bars: readonly MinuteBar[];
}): ContinuationAfterPlus5 | null {
  const landmarkExc = 5;
  let landmarkTs: number | null = null;
  let landmarkBid: number | null = null;
  let spreadAtLandmark: number | null = null;
  let minBookAtLandmark: number | null = null;

  for (const p of input.points) {
    if (p.timestampMs <= input.observationTimestampMs) continue;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    const askExc = p.executableBidCents - input.referenceAskCents;
    if (askExc >= landmarkExc) {
      landmarkTs = p.timestampMs;
      landmarkBid = p.executableBidCents;
      spreadAtLandmark = p.spreadCents;
      minBookAtLandmark = Math.min(p.bidSize, p.askSize);
      break;
    }
  }
  if (landmarkTs == null || landmarkBid == null) return null;

  const reached: ContinuationAfterPlus5["reached"] = {
    "10": false,
    "15": false,
    "20": false,
    "30": false,
  };
  const timeToTargetMs: ContinuationAfterPlus5["timeToTargetMs"] = {
    "10": null,
    "15": null,
    "20": null,
    "30": null,
  };

  let peakBid = landmarkBid;
  let maxGivebackFromLandmark = 0;
  let maxGivebackFromPeak = 0;
  let minExcursionAskRef = landmarkBid - input.referenceAskCents;
  let spreadAtWorst: number | null = spreadAtLandmark;

  for (const p of input.points) {
    if (p.timestampMs < landmarkTs) continue;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    const bid = p.executableBidCents;
    const askExc = bid - input.referenceAskCents;
    const dt = p.timestampMs - landmarkTs;

    if (bid > peakBid) peakBid = bid;
    const givebackLandmark = landmarkBid - bid;
    const givebackPeak = peakBid - bid;
    if (givebackLandmark > maxGivebackFromLandmark) {
      maxGivebackFromLandmark = givebackLandmark;
      spreadAtWorst = p.spreadCents;
    }
    if (givebackPeak > maxGivebackFromPeak) maxGivebackFromPeak = givebackPeak;
    if (askExc < minExcursionAskRef) minExcursionAskRef = askExc;

    for (const tgt of CAUSAL_PATH_CONTINUATION_TARGETS_CENTS) {
      const key = String(tgt) as keyof typeof reached;
      if (!reached[key] && askExc >= tgt) {
        reached[key] = true;
        timeToTargetMs[key] = dt;
      }
    }
  }

  // Causally updated BTC features at landmark (completed bars only).
  const endIndex = rightmostCompletedBarIndex(input.bars, landmarkTs);
  let updatedSignedTrendSep: number | null = null;
  let updatedEfficiency15: number | null = null;
  if (endIndex >= 0) {
    const closes = input.bars.map((b) => b.close);
    const ema9 = computeEmaSeries(closes, CAUSAL_PATH_INDICATOR.emaFastPeriod);
    const ema21 = computeEmaSeries(closes, CAUSAL_PATH_INDICATOR.emaSlowPeriod);
    const atrs = computeAtrSeries(input.bars);
    const e9 = ema9[endIndex];
    const e21 = ema21[endIndex];
    const atr = atrs[endIndex];
    if (
      e9 != null
      && e21 != null
      && atr != null
      && atr > CAUSAL_PATH_INDICATOR.atrZeroEpsilon
    ) {
      const raw = (e9 - e21) / atr;
      updatedSignedTrendSep = input.side === "YES" ? raw : -raw;
    }
    updatedEfficiency15 = efficiencyRatioAt(closes, endIndex);
  }

  return {
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    landmarkTimestampMs: landmarkTs,
    remainingTteMs: Math.max(0, input.closeTimeMs - landmarkTs),
    reached,
    timeToTargetMs,
    maxGivebackFromLandmarkCents: maxGivebackFromLandmark,
    maxGivebackFromPeakCents: maxGivebackFromPeak,
    minExcursionAfterLandmarkAskRefCents: minExcursionAskRef,
    updatedSignedTrendSep,
    updatedEfficiency15,
    spreadAtLandmarkCents: spreadAtLandmark,
    minBookSizeAtLandmark: minBookAtLandmark,
    spreadAtWorstCents: spreadAtWorst,
  };
}
