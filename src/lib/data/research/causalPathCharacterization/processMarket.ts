import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";

import { askBandId, tteBandId } from "./analysis";
import { computeContinuationAfterPlus5 } from "./continuation";
import {
  computeFeaturesAtObservation,
  isEligibleQuote,
  resolveTradeSide,
  sideAskBidCents,
  sideSizes,
} from "./features";
import { CAUSAL_PATH_BTC_WARMUP_BARS } from "./spec";
import { barsAreContiguous, rightmostCompletedBarIndex } from "./indicators";
import { computePathSummary } from "./pathMetrics";
import type {
  ContinuationAfterPlus5,
  MinuteBar,
  ObservationRow,
  PathPoint,
  PathSummary,
} from "./types";

export type SettlementLabel = {
  marketTicker: string;
  result?: string | null;
  floorStrike?: number | null;
};

export async function* readQuotes(
  jsonlPath: string,
): AsyncGenerator<ExecutableQuote> {
  const rl = createInterface({
    input: createReadStream(jsonlPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    yield JSON.parse(line) as ExecutableQuote;
  }
}

export function selectEarliestEligible(input: {
  quotes: readonly ExecutableQuote[];
  startMs: number;
  expiryMs: number;
}): { quote: ExecutableQuote; tteMs: number } | null {
  for (const q of input.quotes) {
    if (q.timestampMs < input.startMs || q.timestampMs >= input.expiryMs) continue;
    const tteMs = input.expiryMs - q.timestampMs;
    const elig = isEligibleQuote({
      yesBidCents: q.yesBidCents,
      yesAskCents: q.yesAskCents,
      yesBidSize: q.yesBidSize,
      yesAskSize: q.yesAskSize,
      tteMs,
      failClosed: q.failClosed,
      chainBreak: q.chainBreak,
    });
    if (!elig.ok) continue;
    return { quote: q, tteMs };
  }
  return null;
}

export function buildPathPoints(input: {
  side: "YES" | "NO";
  quotes: readonly ExecutableQuote[];
  observationTimestampMs: number;
}): PathPoint[] {
  const points: PathPoint[] = [];
  for (const q of input.quotes) {
    if (q.timestampMs < input.observationTimestampMs) continue;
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
    points.push({
      timestampMs: q.timestampMs,
      executableBidCents: executable ? bidCents : null,
      sideAskCents: askCents,
      bidSize: sizes.bidSize,
      askSize: sizes.askSize,
      spreadCents,
      gap: !executable,
      chainBreak: q.chainBreak,
      failClosed: q.failClosed,
    });
  }
  return points;
}

export function processMarketOpportunity(input: {
  marketTicker: string;
  utcDayKey: string;
  startMs: number;
  expiryMs: number;
  quotes: readonly ExecutableQuote[];
  bars: readonly MinuteBar[];
  floorStrike: number;
  settlementResult: "yes" | "no" | null;
  f3Cutpoints: { c1: number; c2: number } | null;
}): {
  observation: ObservationRow;
  summary: PathSummary;
  continuation: ContinuationAfterPlus5 | null;
  pathPoints: PathPoint[];
} | { skipReason: string } {
  if (!barsAreContiguous(input.bars)) {
    return { skipReason: "btc-bars-noncontiguous" };
  }

  const selected = selectEarliestEligible({
    quotes: input.quotes,
    startMs: input.startMs,
    expiryMs: input.expiryMs,
  });
  if (!selected) return { skipReason: "no-eligible-observation" };

  const endIndex = rightmostCompletedBarIndex(
    input.bars,
    selected.quote.timestampMs,
  );
  if (endIndex + 1 < CAUSAL_PATH_BTC_WARMUP_BARS) {
    return { skipReason: "insufficient-btc-warmup" };
  }
  // Contiguous warmup window ending at endIndex
  const warmupStart = endIndex - CAUSAL_PATH_BTC_WARMUP_BARS + 1;
  if (warmupStart < 0) return { skipReason: "insufficient-btc-warmup" };
  const warmupSlice = input.bars.slice(warmupStart, endIndex + 1);
  if (!barsAreContiguous(warmupSlice)) {
    return { skipReason: "insufficient-btc-warmup-gap" };
  }

  const btcClose = input.bars[endIndex]!.close;
  const side = resolveTradeSide({
    btcClose,
    floorStrike: input.floorStrike,
  });

  const feat = computeFeaturesAtObservation({
    bars: input.bars,
    observationTimestampMs: selected.quote.timestampMs,
    side,
    yesBidCents: selected.quote.yesBidCents,
    yesAskCents: selected.quote.yesAskCents,
    yesBidSize: selected.quote.yesBidSize,
    yesAskSize: selected.quote.yesAskSize,
    tteMs: selected.tteMs,
    floorStrike: input.floorStrike,
    f3Cutpoints: input.f3Cutpoints,
  });
  if (!feat) return { skipReason: "feature-unavailable" };

  const pathPoints = buildPathPoints({
    side,
    quotes: input.quotes,
    observationTimestampMs: selected.quote.timestampMs,
  });

  const summary = computePathSummary({
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    side,
    referenceAskCents: feat.features.referenceAskCents,
    referenceBidCents: feat.features.referenceBidCents,
    observationTimestampMs: selected.quote.timestampMs,
    points: pathPoints,
  });

  const continuation = computeContinuationAfterPlus5({
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    side,
    referenceAskCents: feat.features.referenceAskCents,
    observationTimestampMs: selected.quote.timestampMs,
    closeTimeMs: input.expiryMs,
    points: pathPoints,
    bars: input.bars,
  });

  const observation: ObservationRow = {
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    observationTimestampMs: selected.quote.timestampMs,
    closeTimeMs: input.expiryMs,
    side,
    features: feat.features,
    buckets: feat.buckets,
    askBandId: askBandId(feat.features.referenceAskCents),
    tteBandId: tteBandId(selected.tteMs),
    settlementResult: input.settlementResult,
  };

  return { observation, summary, continuation, pathPoints };
}
