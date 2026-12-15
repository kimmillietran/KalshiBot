/**
 * Completed-bar indicators for entry-quality v0.
 * Reuses causal-path EMA/ATR/ER; adds RSI7, Bollinger(20,2), session mean.
 */
import {
  computeAtrSeries,
  computeEmaSeries,
  efficiencyRatioAt,
  rightmostCompletedBarIndex,
} from "@/lib/data/research/causalPathCharacterization/indicators";
import type { MinuteBar as CausalMinuteBar } from "@/lib/data/research/causalPathCharacterization/types";
import { ENTRY_QUALITY_INDICATORS } from "./spec";
import type { MinuteBar } from "./types";

export { rightmostCompletedBarIndex, computeEmaSeries, computeAtrSeries, efficiencyRatioAt };

function asCausal(bars: readonly MinuteBar[]): CausalMinuteBar[] {
  return bars.map((b) => ({
    openTimeMs: b.openTimeMs,
    closeTimeMs: b.closeTimeMs,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));
}

/** Wilder RSI; null until `period` bars of change are available. */
export function computeRsiSeries(
  closes: readonly number[],
  period: number = ENTRY_QUALITY_INDICATORS.rsiPeriod,
): Array<number | null> {
  const out: Array<number | null> = Array.from({ length: closes.length }, () => null);
  if (closes.length <= period) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const d = closes[i]! - closes[i - 1]!;
    if (d >= 0) avgGain += d;
    else avgLoss -= d;
  }
  avgGain /= period;
  avgLoss /= period;
  const rsiAt = (g: number, l: number): number => {
    if (l === 0) return 100;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };
  out[period] = rsiAt(avgGain, avgLoss);
  for (let i = period + 1; i < closes.length; i += 1) {
    const d = closes[i]! - closes[i - 1]!;
    const gain = d > 0 ? d : 0;
    const loss = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = rsiAt(avgGain, avgLoss);
  }
  return out;
}

/**
 * Bollinger mid/upper/lower.
 * Mid = SMA(closes, period). Stdev uses population divisor N (document vs TV sample N-1).
 */
export function computeBollingerAt(
  closes: readonly number[],
  endIndex: number,
  period: number = ENTRY_QUALITY_INDICATORS.bollingerPeriod,
  stdMult: number = ENTRY_QUALITY_INDICATORS.bollingerStdMult,
): { mid: number; upper: number; lower: number; bandwidth: number; percentB: number } | null {
  if (endIndex < period - 1) return null;
  const start = endIndex - period + 1;
  let sum = 0;
  for (let i = start; i <= endIndex; i += 1) sum += closes[i]!;
  const mid = sum / period;
  let varSum = 0;
  for (let i = start; i <= endIndex; i += 1) {
    const d = closes[i]! - mid;
    varSum += d * d;
  }
  const stdev = Math.sqrt(varSum / period);
  const upper = mid + stdMult * stdev;
  const lower = mid - stdMult * stdev;
  const width = upper - lower;
  const bandwidth = mid !== 0 ? width / mid : null;
  const percentB = width === 0 ? null : (closes[endIndex]! - lower) / width;
  if (bandwidth == null || percentB == null) {
    return { mid, upper, lower, bandwidth: 0, percentB: 0.5 };
  }
  return { mid, upper, lower, bandwidth, percentB };
}

/** Equal-weight mean of typical price (H+L+C)/3 over completed bars in [sessionStart, endIndex]. */
export function sessionMeanTypicalAt(
  bars: readonly MinuteBar[],
  endIndex: number,
  sessionStartMs: number,
): number | null {
  if (endIndex < 0) return null;
  let sum = 0;
  let n = 0;
  for (let i = 0; i <= endIndex; i += 1) {
    const b = bars[i]!;
    if (b.openTimeMs < sessionStartMs) continue;
    sum += (b.high + b.low + b.close) / 3;
    n += 1;
  }
  if (n === 0) return null;
  return sum / n;
}

export function utcMidnightMs(timestampMs: number): number {
  const d = new Date(timestampMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function slopeAt(
  series: readonly (number | null)[],
  endIndex: number,
  lookbackBars: number,
): number | null {
  if (endIndex < lookbackBars) return null;
  const a = series[endIndex - lookbackBars];
  const b = series[endIndex];
  if (a == null || b == null) return null;
  return (b - a) / lookbackBars;
}

export type CompletedBarIndicators = {
  completedBarIndex: number;
  barCloseTimeMs: number | null;
  ema9: number | null;
  ema21: number | null;
  emaSeparation: number | null;
  emaSeparationAtr: number | null;
  ema9Slope: number | null;
  ema21Slope: number | null;
  sessionMeanTypical: number | null;
  distanceFromSessionMean: number | null;
  distanceFromSessionMeanAtr: number | null;
  bbMid: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  bbBandwidth: number | null;
  bbPercentB: number | null;
  rsi7: number | null;
  atr14: number | null;
  atrChange: number | null;
  efficiencyRatio15: number | null;
  momentum5: number | null;
  spotClose: number | null;
};

/**
 * Causal indicators at observation: only bars with closeTimeMs < observationMs.
 */
export function computeCompletedBarIndicators(input: {
  bars: readonly MinuteBar[];
  observationMs: number;
  sessionStartMs?: number;
}): CompletedBarIndicators {
  const empty: CompletedBarIndicators = {
    completedBarIndex: -1,
    barCloseTimeMs: null,
    ema9: null,
    ema21: null,
    emaSeparation: null,
    emaSeparationAtr: null,
    ema9Slope: null,
    ema21Slope: null,
    sessionMeanTypical: null,
    distanceFromSessionMean: null,
    distanceFromSessionMeanAtr: null,
    bbMid: null,
    bbUpper: null,
    bbLower: null,
    bbBandwidth: null,
    bbPercentB: null,
    rsi7: null,
    atr14: null,
    atrChange: null,
    efficiencyRatio15: null,
    momentum5: null,
    spotClose: null,
  };
  const causalBars = asCausal(input.bars);
  const endIndex = rightmostCompletedBarIndex(causalBars, input.observationMs);
  if (endIndex < 0) return empty;

  const closes = input.bars.map((b) => b.close);
  const ema9s = computeEmaSeries(closes, ENTRY_QUALITY_INDICATORS.emaFastPeriod);
  const ema21s = computeEmaSeries(closes, ENTRY_QUALITY_INDICATORS.emaSlowPeriod);
  const atrs = computeAtrSeries(causalBars, ENTRY_QUALITY_INDICATORS.atrPeriod);
  const rsis = computeRsiSeries(closes, ENTRY_QUALITY_INDICATORS.rsiPeriod);
  const bb = computeBollingerAt(closes, endIndex);
  const sessionStart = input.sessionStartMs ?? utcMidnightMs(input.observationMs);
  const sessionMean = sessionMeanTypicalAt(input.bars, endIndex, sessionStart);

  const ema9 = ema9s[endIndex] ?? null;
  const ema21 = ema21s[endIndex] ?? null;
  const atr14 = atrs[endIndex] ?? null;
  const sep = ema9 != null && ema21 != null ? ema9 - ema21 : null;
  const atrChangeLookback = ENTRY_QUALITY_INDICATORS.atrChangeLookbackBars;
  let atrChange: number | null = null;
  if (atr14 != null && endIndex >= atrChangeLookback) {
    const prev = atrs[endIndex - atrChangeLookback];
    if (prev != null && prev > 0) atrChange = atr14 / prev - 1;
  }
  let momentum5: number | null = null;
  const mBars = ENTRY_QUALITY_INDICATORS.momentumBars;
  if (endIndex >= mBars) {
    const prev = closes[endIndex - mBars]!;
    if (prev !== 0) momentum5 = closes[endIndex]! / prev - 1;
  }

  return {
    completedBarIndex: endIndex,
    barCloseTimeMs: input.bars[endIndex]!.closeTimeMs,
    ema9,
    ema21,
    emaSeparation: sep,
    emaSeparationAtr:
      sep != null && atr14 != null && atr14 > 0 ? sep / atr14 : null,
    ema9Slope: slopeAt(ema9s, endIndex, ENTRY_QUALITY_INDICATORS.emaSlopeBars),
    ema21Slope: slopeAt(ema21s, endIndex, ENTRY_QUALITY_INDICATORS.emaSlopeBars),
    sessionMeanTypical: sessionMean,
    distanceFromSessionMean:
      sessionMean != null ? closes[endIndex]! - sessionMean : null,
    distanceFromSessionMeanAtr:
      sessionMean != null && atr14 != null && atr14 > 0
        ? (closes[endIndex]! - sessionMean) / atr14
        : null,
    bbMid: bb?.mid ?? null,
    bbUpper: bb?.upper ?? null,
    bbLower: bb?.lower ?? null,
    bbBandwidth: bb?.bandwidth ?? null,
    bbPercentB: bb?.percentB ?? null,
    rsi7: rsis[endIndex] ?? null,
    atr14,
    atrChange,
    efficiencyRatio15: efficiencyRatioAt(
      closes,
      endIndex,
      ENTRY_QUALITY_INDICATORS.erCloseCount,
    ),
    momentum5,
    spotClose: closes[endIndex]!,
  };
}

/**
 * Assert no unfinished-candle leakage: if a bar straddles observation, it must not be used.
 */
export function assertNoUnfinishedBarLeakage(
  bars: readonly MinuteBar[],
  observationMs: number,
  usedIndex: number,
): void {
  if (usedIndex < 0) return;
  const used = bars[usedIndex]!;
  if (!(used.closeTimeMs < observationMs)) {
    throw new Error(
      `leakage: used bar closeTimeMs=${used.closeTimeMs} not < observationMs=${observationMs}`,
    );
  }
  for (let i = usedIndex + 1; i < bars.length; i += 1) {
    if (bars[i]!.closeTimeMs < observationMs) {
      throw new Error("leakage: rightmostCompletedBarIndex skipped a completed bar");
    }
  }
}
