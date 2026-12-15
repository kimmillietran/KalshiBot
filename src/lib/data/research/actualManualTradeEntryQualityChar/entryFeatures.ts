import {
  asOfQuote,
  quotesForWindow,
  signedMarkCents,
  type PathQuote,
} from "@/lib/data/research/actualManualTradePathChar/pathMetrics";
import { FORWARD_HORIZONS_MS } from "./spec";
import {
  assertNoUnfinishedBarLeakage,
  computeCompletedBarIndicators,
} from "./indicators";
import type {
  BtcTechnicalFeatures,
  ContractStateFeatures,
  Direction,
  ForwardExcursion,
  MinuteBar,
} from "./types";

export function computeBtcTechnicalFeatures(input: {
  bars: readonly MinuteBar[];
  observationMs: number;
  spotSource: string;
  sessionStartMs?: number;
}): BtcTechnicalFeatures {
  const ind = computeCompletedBarIndicators({
    bars: input.bars,
    observationMs: input.observationMs,
    sessionStartMs: input.sessionStartMs,
  });
  assertNoUnfinishedBarLeakage(input.bars, input.observationMs, ind.completedBarIndex);
  return {
    ...ind,
    sessionVwapAvailable: false,
    spotSource: input.spotSource,
  };
}

export function sideTrendAlignment(input: {
  direction: Direction;
  ema9: number | null;
  ema21: number | null;
}): -1 | 0 | 1 | null {
  if (input.ema9 == null || input.ema21 == null) return null;
  const sep = input.ema9 - input.ema21;
  if (Math.abs(sep) < 1e-12) return 0;
  const bullish = sep > 0;
  if (input.direction === "long") return bullish ? 1 : -1;
  return bullish ? -1 : 1;
}

function yesMidCents(q: PathQuote): number | null {
  if (q.failClosed) return null;
  if (!Number.isFinite(q.yesBidCents) || !Number.isFinite(q.yesAskCents)) return null;
  return (q.yesBidCents + q.yesAskCents) / 2;
}

export function computeContractStateFeatures(input: {
  direction: Direction;
  entryCents: number;
  remainingMsAtEntry: number | null;
  floorStrike: number | null;
  spotAtEntry: number | null;
  brtiAtEntry: number | null;
  atr14: number | null;
  ema9: number | null;
  ema21: number | null;
  entryMs: number;
  quotes: readonly PathQuote[];
}): ContractStateFeatures {
  const q0 = asOfQuote(input.quotes, input.entryMs);
  const spreadCents =
    q0 && !q0.failClosed && Number.isFinite(q0.yesBidCents) && Number.isFinite(q0.yesAskCents)
      ? q0.yesAskCents - q0.yesBidCents
      : null;
  const yesBidSize = q0 && !q0.failClosed ? q0.yesBidSize : null;
  const yesAskSize = q0 && !q0.failClosed ? q0.yesAskSize : null;
  let bookImbalance: number | null = null;
  if (yesBidSize != null && yesAskSize != null) {
    const den = yesBidSize + yesAskSize;
    bookImbalance = den > 0 ? (yesBidSize - yesAskSize) / den : null;
  }

  const qPrev = asOfQuote(input.quotes, input.entryMs - 5_000);
  const mid0 = q0 ? yesMidCents(q0) : null;
  const midPrev = qPrev ? yesMidCents(qPrev) : null;
  const quoteMove5sCents =
    mid0 != null && midPrev != null ? mid0 - midPrev : null;
  let liquidityChange5s: number | null = null;
  if (q0 && qPrev && !q0.failClosed && !qPrev.failClosed) {
    const side0 = input.direction === "long" ? q0.yesBidSize : q0.yesAskSize;
    const sidePrev = input.direction === "long" ? qPrev.yesBidSize : qPrev.yesAskSize;
    liquidityChange5s = side0 - sidePrev;
  }

  const distanceFromStrike =
    input.spotAtEntry != null && input.floorStrike != null
      ? input.spotAtEntry - input.floorStrike
      : null;
  const distanceFromStrikeAtr =
    distanceFromStrike != null && input.atr14 != null && input.atr14 > 0
      ? distanceFromStrike / input.atr14
      : null;

  return {
    entryCents: input.entryCents,
    remainingMsAtEntry: input.remainingMsAtEntry,
    floorStrike: input.floorStrike,
    spotAtEntry: input.spotAtEntry,
    brtiAtEntry: input.brtiAtEntry,
    distanceFromStrike,
    distanceFromStrikeAtr,
    sideTrendAlignment: sideTrendAlignment({
      direction: input.direction,
      ema9: input.ema9,
      ema21: input.ema21,
    }),
    spreadCents,
    yesBidSize,
    yesAskSize,
    bookImbalance,
    quoteMove5sCents,
    liquidityChange5s,
  };
}

export function forwardExcursionsFromEntry(input: {
  direction: Direction;
  entryCents: number;
  entryMs: number;
  holdEndMs: number;
  quotes: readonly PathQuote[];
  horizonsMs?: readonly number[];
}): Record<string, ForwardExcursion> {
  const horizons = input.horizonsMs ?? FORWARD_HORIZONS_MS;
  const out: Record<string, ForwardExcursion> = {};
  for (const h of horizons) {
    const endMs = Math.min(input.entryMs + h, input.holdEndMs);
    const censoredByHoldEnd = input.entryMs + h > input.holdEndMs;
    let mfe: number | null = null;
    let mae: number | null = null;
    let endMark: number | null = null;
    let valid = 0;
    // Seed prevailing as-of quote at entry (change-BBO carry), matching path-char windowing.
    const window = quotesForWindow({
      quotes: input.quotes,
      startMs: input.entryMs,
      endMs,
    });
    for (const q of window) {
      const mark = signedMarkCents(input.direction, input.entryCents, q);
      if (mark == null) continue;
      valid += 1;
      if (mfe == null || mark > mfe) mfe = mark;
      if (mae == null || mark < mae) mae = mark;
      endMark = mark;
    }
    const asOf = asOfQuote(input.quotes, endMs);
    if (asOf) {
      const mark = signedMarkCents(input.direction, input.entryCents, asOf);
      if (mark != null) {
        endMark = mark;
        if (mfe == null || mark > mfe) mfe = mark;
        if (mae == null || mark < mae) mae = mark;
      }
    }
    out[`${h}ms`] = {
      horizonMs: h,
      mfeCents: mfe,
      maeCents: mae,
      endMarkCents: endMark,
      validQuoteCount: valid,
      censoredByHoldEnd,
    };
  }
  return out;
}
