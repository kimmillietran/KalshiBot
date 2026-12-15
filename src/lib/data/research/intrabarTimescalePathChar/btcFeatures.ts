/**
 * Continuous BTC mid features on clock-time marks + discrete EMA-sep warning.
 * Efficiency / momentum are continuous — no automatic lead-time discrete event
 * unless a frozen threshold is defined (none for ER/mom in v0).
 */

import {
  INTRABAR_BTC_CLOCK_MARK_MS,
  INTRABAR_EFFICIENCY_WINDOWS_MS,
  INTRABAR_EMA_SEP_DROP,
  INTRABAR_HORIZON_MS,
  INTRABAR_MOM_LONG_MS,
  INTRABAR_MOM_SHORT_MS,
} from "./spec";
import {
  completedEmaStateAt,
  provisionalSepLive,
  type CompletedEmaState,
} from "./provisionalEma";
import type {
  BtcClockMark,
  CoinbaseDaySeries,
  LandmarkRow,
  MinuteBar,
  TradeSide,
} from "./types";

/** As-of mid with optional Coinbase availability shift (hypothetical sync). */
export function midAsOf(input: {
  series: CoinbaseDaySeries;
  timestampMs: number;
  /** Positive = treat Coinbase as available later (lag). */
  coinbaseAlignShiftMs?: number;
}): number | null {
  const shift = input.coinbaseAlignShiftMs ?? 0;
  // To observe Coinbase at decision time T under +shift lag, use mid at T − shift.
  const asOf = input.timestampMs - shift;
  const sec = Math.floor(asOf / 1000);
  for (let s = sec; s >= sec - 2; s -= 1) {
    const m = input.series.midBySec.get(s);
    if (m != null) return m;
  }
  // Walk back a few more seconds for sparse gaps.
  for (let s = sec - 3; s >= sec - 30; s -= 1) {
    const m = input.series.midBySec.get(s);
    if (m != null) return m;
  }
  return null;
}

function midPath(
  series: CoinbaseDaySeries,
  endMs: number,
  windowMs: number,
  shiftMs: number,
): number[] | null {
  const step = 1000;
  const startMs = endMs - windowMs;
  const out: number[] = [];
  for (let t = startMs; t <= endMs; t += step) {
    const m = midAsOf({ series, timestampMs: t, coinbaseAlignShiftMs: shiftMs });
    if (m == null) return null;
    out.push(m);
  }
  return out;
}

/** Kaufman-style efficiency on 1s mid path: |net| / sum|Δ|. */
export function efficiencyOnMids(mids: readonly number[]): number | null {
  if (mids.length < 2) return null;
  const net = Math.abs(mids[mids.length - 1]! - mids[0]!);
  let path = 0;
  for (let i = 1; i < mids.length; i += 1) {
    path += Math.abs(mids[i]! - mids[i - 1]!);
  }
  if (path === 0) return 0;
  return net / path;
}

/** Side-aligned simple return over window. */
export function signedMidReturn(input: {
  series: CoinbaseDaySeries;
  endMs: number;
  windowMs: number;
  side: TradeSide;
  coinbaseAlignShiftMs?: number;
}): number | null {
  const shift = input.coinbaseAlignShiftMs ?? 0;
  const end = midAsOf({
    series: input.series,
    timestampMs: input.endMs,
    coinbaseAlignShiftMs: shift,
  });
  const start = midAsOf({
    series: input.series,
    timestampMs: input.endMs - input.windowMs,
    coinbaseAlignShiftMs: shift,
  });
  if (end == null || start == null || start === 0) return null;
  const raw = (end - start) / start;
  return input.side === "YES" ? raw : -raw;
}

export function computeBtcClockMarks(input: {
  landmark: LandmarkRow;
  series: CoinbaseDaySeries;
  bars: readonly MinuteBar[];
  landmarkCompleted: CompletedEmaState;
  landmarkSepLive: number | null;
  coinbaseAlignShiftMs?: number;
}): BtcClockMark[] {
  const shift = input.coinbaseAlignShiftMs ?? 0;
  const end = Math.min(
    input.landmark.landmarkTimestampMs + INTRABAR_HORIZON_MS,
    input.landmark.closeTimeMs,
  );
  const marks: BtcClockMark[] = [];

  for (
    let offset = INTRABAR_BTC_CLOCK_MARK_MS;
    input.landmark.landmarkTimestampMs + offset <= end;
    offset += INTRABAR_BTC_CLOCK_MARK_MS
  ) {
    const timestampMs = input.landmark.landmarkTimestampMs + offset;
    const mid = midAsOf({
      series: input.series,
      timestampMs,
      coinbaseAlignShiftMs: shift,
    });

    let efficiency15: number | null = null;
    let efficiency30: number | null = null;
    for (const w of INTRABAR_EFFICIENCY_WINDOWS_MS) {
      const path = midPath(input.series, timestampMs, w, shift);
      const er = path ? efficiencyOnMids(path) : null;
      if (w === 15_000) efficiency15 = er;
      if (w === 30_000) efficiency30 = er;
    }

    const momShort = signedMidReturn({
      series: input.series,
      endMs: timestampMs,
      windowMs: INTRABAR_MOM_SHORT_MS,
      side: input.landmark.side,
      coinbaseAlignShiftMs: shift,
    });
    const momLong = signedMidReturn({
      series: input.series,
      endMs: timestampMs,
      windowMs: INTRABAR_MOM_LONG_MS,
      side: input.landmark.side,
      coinbaseAlignShiftMs: shift,
    });
    const momDeterioration =
      momShort == null || momLong == null ? null : momShort - momLong;

    let provisionalSep: number | null = null;
    let provisionalEma9: number | null = null;
    let provisionalEma21: number | null = null;
    let sepDropFromLandmark: number | null = null;
    let emaSepWarn = false;

    if (mid != null) {
      // Recompute completed state causally at this mark (may roll a new minute).
      const completed =
        completedEmaStateAt({
          bars: input.bars,
          asOfTimestampMs: timestampMs - shift,
          side: input.landmark.side,
        }) ?? input.landmarkCompleted;
      const live = provisionalSepLive({
        currentMid: mid,
        completed,
        side: input.landmark.side,
      });
      provisionalSep = live.sep;
      provisionalEma9 = live.ema9Live;
      provisionalEma21 = live.ema21Live;
      if (input.landmarkSepLive != null) {
        sepDropFromLandmark = input.landmarkSepLive - live.sep;
        emaSepWarn = live.sep <= input.landmarkSepLive - INTRABAR_EMA_SEP_DROP;
      }
    }

    marks.push({
      markOffsetMs: offset,
      timestampMs,
      mid,
      efficiency15,
      efficiency30,
      momShort,
      momLong,
      momDeterioration,
      provisionalSep,
      provisionalEma9,
      provisionalEma21,
      sepDropFromLandmark,
      emaSepWarn,
    });
  }

  return marks;
}

/**
 * Continuous association helper: mean feature at first mark among A5 vs non-A5.
 * Not a discrete lead-time metric.
 */
export function meanAtMark(
  rows: readonly { a5: boolean; value: number | null }[],
): { meanA5: number | null; meanNonA5: number | null; nA5: number; nNonA5: number } {
  let sumA = 0;
  let sumN = 0;
  let nA = 0;
  let nN = 0;
  for (const r of rows) {
    if (r.value == null || !Number.isFinite(r.value)) continue;
    if (r.a5) {
      sumA += r.value;
      nA += 1;
    } else {
      sumN += r.value;
      nN += 1;
    }
  }
  return {
    meanA5: nA > 0 ? sumA / nA : null,
    meanNonA5: nN > 0 ? sumN / nN : null,
    nA5: nA,
    nNonA5: nN,
  };
}
