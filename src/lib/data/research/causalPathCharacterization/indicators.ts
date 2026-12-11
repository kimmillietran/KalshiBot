import {
  CAUSAL_PATH_F1_BUCKETS,
  CAUSAL_PATH_F2_BUCKETS,
  CAUSAL_PATH_F4_BUCKETS,
  CAUSAL_PATH_F5_BUCKETS,
  CAUSAL_PATH_INDICATOR,
  type F1SignedClass,
  type F2Bucket,
  type F4Bucket,
  type F5Bucket,
} from "./spec";
import type { MinuteBar, TradeSide } from "./types";

/**
 * Frozen indicator semantics for causal path characterization.
 *
 * EMA: seed = SMA of first `period` closes; then EMA_t = α·close + (1-α)·EMA_{t-1},
 * α = 2/(period+1).
 * ATR14: Wilder/RMA — seed = SMA of first 14 true ranges; then
 * ATR_t = (ATR_{t-1}·(n-1) + TR_t) / n.
 * ER15: |close_0 - close_14| / sum_{i=1..14}|Δclose_i| over exactly 15 closes;
 * denom 0 → 0.
 */

export function trueRange(
  bar: MinuteBar,
  prevClose: number | null,
): number {
  if (prevClose == null) return bar.high - bar.low;
  return Math.max(
    bar.high - bar.low,
    Math.abs(bar.high - prevClose),
    Math.abs(bar.low - prevClose),
  );
}

export function computeEmaSeries(
  closes: readonly number[],
  period: number,
): Array<number | null> {
  const out: Array<number | null> = Array.from({ length: closes.length }, () => null);
  if (closes.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += closes[i]!;
  let ema = sum / period;
  out[period - 1] = ema;
  const alpha = 2 / (period + 1);
  for (let i = period; i < closes.length; i += 1) {
    ema = alpha * closes[i]! + (1 - alpha) * ema;
    out[i] = ema;
  }
  return out;
}

export function computeAtrSeries(
  bars: readonly MinuteBar[],
  period: number = CAUSAL_PATH_INDICATOR.atrPeriod,
): Array<number | null> {
  const out: Array<number | null> = Array.from({ length: bars.length }, () => null);
  if (bars.length < period) return out;
  const trs: number[] = [];
  for (let i = 0; i < bars.length; i += 1) {
    const prevClose = i === 0 ? null : bars[i - 1]!.close;
    trs.push(trueRange(bars[i]!, prevClose));
  }
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += trs[i]!;
  let atr = sum / period;
  out[period - 1] = atr;
  for (let i = period; i < bars.length; i += 1) {
    atr = (atr * (period - 1) + trs[i]!) / period;
    out[i] = atr;
  }
  return out;
}

/** Kaufman efficiency ratio on the last `closeCount` closes ending at `endIndex` inclusive. */
export function efficiencyRatioAt(
  closes: readonly number[],
  endIndex: number,
  closeCount: number = CAUSAL_PATH_INDICATOR.erCloseCount,
): number | null {
  const increments = closeCount - 1;
  if (endIndex < closeCount - 1) return null;
  const start = endIndex - (closeCount - 1);
  const net = Math.abs(closes[endIndex]! - closes[start]!);
  let path = 0;
  for (let i = start + 1; i <= endIndex; i += 1) {
    path += Math.abs(closes[i]! - closes[i - 1]!);
  }
  if (path === 0) return 0;
  if (increments !== CAUSAL_PATH_INDICATOR.erIncrementCount) {
    // Defensive: frozen contract is 14 increments.
  }
  return net / path;
}

/**
 * Side-aligned pullback depth in ATR units.
 * YES: last local high (close[i] > close[i-1] && close[i] > close[i+1]).
 * NO: last local low.
 * Depth = (pivotClose - lastClose) / ATR for YES (positive when retraced down);
 *         (lastClose - pivotClose) / ATR for NO (positive when retraced up).
 * Missing qualifying pivot → null.
 */
export function pullbackDepthAt(input: {
  bars: readonly MinuteBar[];
  endIndex: number;
  side: TradeSide;
  atr: number;
  lookbackBars?: number;
}): number | null {
  const lookback =
    input.lookbackBars ?? CAUSAL_PATH_INDICATOR.pullbackLookbackBars;
  const { bars, endIndex, side, atr } = input;
  if (!(atr > CAUSAL_PATH_INDICATOR.atrZeroEpsilon)) return null;
  if (endIndex < 2) return null;
  const windowStart = Math.max(1, endIndex - lookback + 1);
  // Need neighbor i+1 ≤ endIndex for causal confirmation of pivot i.
  let pivotIdx: number | null = null;
  for (let i = endIndex - 1; i >= windowStart; i -= 1) {
    if (i + 1 > endIndex) continue;
    const c = bars[i]!.close;
    const prev = bars[i - 1]!.close;
    const next = bars[i + 1]!.close;
    const isHigh = c > prev && c > next;
    const isLow = c < prev && c < next;
    if (side === "YES" && isHigh) {
      pivotIdx = i;
      break;
    }
    if (side === "NO" && isLow) {
      pivotIdx = i;
      break;
    }
  }
  if (pivotIdx == null) return null;
  const pivotClose = bars[pivotIdx]!.close;
  const lastClose = bars[endIndex]!.close;
  if (side === "YES") return (pivotClose - lastClose) / atr;
  return (lastClose - pivotClose) / atr;
}

export function classifyF1Signed(signedTrendSep: number): F1SignedClass {
  const abs = Math.abs(signedTrendSep);
  if (abs < CAUSAL_PATH_F1_BUCKETS.weakMaxExclusive) return "weak";
  if (abs < CAUSAL_PATH_F1_BUCKETS.moderateMaxExclusive) {
    return signedTrendSep >= 0 ? "moderateFavorable" : "moderateAgainst";
  }
  return signedTrendSep >= 0 ? "strongFavorable" : "strongAgainst";
}

export function classifyF2(er: number): F2Bucket {
  if (er < CAUSAL_PATH_F2_BUCKETS.lowMaxExclusive) return "low";
  if (er < CAUSAL_PATH_F2_BUCKETS.highMinInclusive) return "mid";
  return "high";
}

export function classifyF4(volChange: number): F4Bucket {
  if (volChange < CAUSAL_PATH_F4_BUCKETS.compressMaxExclusive) return "compressing";
  if (volChange > CAUSAL_PATH_F4_BUCKETS.expandMinExclusive) return "expanding";
  return "stable";
}

export function classifyF5(pullbackDepth: number | null): F5Bucket {
  if (pullbackDepth == null || !Number.isFinite(pullbackDepth)) return "unavailable";
  if (pullbackDepth < CAUSAL_PATH_F5_BUCKETS.shallowMaxExclusive) return "shallow";
  if (pullbackDepth < CAUSAL_PATH_F5_BUCKETS.deepMinInclusive) return "medium";
  return "deep";
}

/** Rightmost bar with closeTimeMs < observationTimestampMs. */
export function rightmostCompletedBarIndex(
  bars: readonly MinuteBar[],
  observationTimestampMs: number,
): number {
  let lo = 0;
  let hi = bars.length - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.closeTimeMs < observationTimestampMs) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}

export function barsAreContiguous(bars: readonly MinuteBar[]): boolean {
  for (let i = 1; i < bars.length; i += 1) {
    if (bars[i]!.openTimeMs - bars[i - 1]!.openTimeMs !== 60_000) return false;
  }
  return true;
}

export function tertileCutpoints(values: readonly number[]): {
  c1: number;
  c2: number;
} | null {
  if (values.length < 3) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const i1 = Math.floor((sorted.length - 1) / 3);
  const i2 = Math.floor((2 * (sorted.length - 1)) / 3);
  return { c1: sorted[i1]!, c2: sorted[i2]! };
}

export function assignTertile(
  value: number,
  cut: { c1: number; c2: number },
): 1 | 2 | 3 {
  if (value <= cut.c1) return 1;
  if (value <= cut.c2) return 2;
  return 3;
}
