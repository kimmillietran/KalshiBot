/**
 * Provisional one-minute EMA/ATR — TradingView-style intrabar update.
 *
 * EMA_live = α · current_price + (1−α) · previous_completed_EMA
 *
 * Do NOT recursively feed every 1s observation into the 1m EMA.
 * ATR denominator is frozen at the last completed bar.
 */

import {
  computeAtrSeries,
  computeEmaSeries,
  efficiencyRatioAt,
  rightmostCompletedBarIndex,
} from "@/lib/data/research/causalPathCharacterization/indicators";
import type { MinuteBar } from "@/lib/data/research/causalPathCharacterization/types";

import { INTRABAR_EMA } from "./spec";
import type { TradeSide } from "./types";

export function emaAlpha(period: number): number {
  return 2 / (period + 1);
}

/**
 * Single provisional update from the last completed EMA state.
 * Not a recursive 1s chain.
 */
export function provisionalEmaLive(input: {
  currentPrice: number;
  previousCompletedEma: number;
  period: number;
}): number {
  const alpha = emaAlpha(input.period);
  return alpha * input.currentPrice + (1 - alpha) * input.previousCompletedEma;
}

export type CompletedEmaState = {
  endIndex: number;
  ema9: number;
  ema21: number;
  atr14: number;
  close: number;
  er15: number | null;
  /** Side-aligned completed sep (EMA9−EMA21)/ATR. */
  sep: number;
};

export function completedEmaStateAt(input: {
  bars: readonly MinuteBar[];
  asOfTimestampMs: number;
  side: TradeSide;
}): CompletedEmaState | null {
  const endIndex = rightmostCompletedBarIndex(input.bars, input.asOfTimestampMs);
  if (endIndex < 0) return null;
  const closes = input.bars.map((b) => b.close);
  const ema9s = computeEmaSeries(closes, INTRABAR_EMA.fastPeriod);
  const ema21s = computeEmaSeries(closes, INTRABAR_EMA.slowPeriod);
  const atrs = computeAtrSeries(input.bars, INTRABAR_EMA.atrPeriod);
  const e9 = ema9s[endIndex];
  const e21 = ema21s[endIndex];
  const atr = atrs[endIndex];
  if (e9 == null || e21 == null || atr == null) return null;
  if (atr <= INTRABAR_EMA.atrZeroEpsilon) return null;
  const raw = (e9 - e21) / atr;
  const sep = input.side === "YES" ? raw : -raw;
  return {
    endIndex,
    ema9: e9,
    ema21: e21,
    atr14: atr,
    close: closes[endIndex]!,
    er15: efficiencyRatioAt(closes, endIndex),
    sep,
  };
}

/**
 * Provisional live sep using frozen completed ATR as normalization denominator.
 * EMA_live uses last completed EMA + current mid once (not 1s recursion).
 */
export function provisionalSepLive(input: {
  currentMid: number;
  completed: CompletedEmaState;
  side: TradeSide;
}): {
  ema9Live: number;
  ema21Live: number;
  atrFrozen: number;
  sep: number;
} {
  const ema9Live = provisionalEmaLive({
    currentPrice: input.currentMid,
    previousCompletedEma: input.completed.ema9,
    period: INTRABAR_EMA.fastPeriod,
  });
  const ema21Live = provisionalEmaLive({
    currentPrice: input.currentMid,
    previousCompletedEma: input.completed.ema21,
    period: INTRABAR_EMA.slowPeriod,
  });
  const atrFrozen = input.completed.atr14;
  const raw = (ema9Live - ema21Live) / atrFrozen;
  const sep = input.side === "YES" ? raw : -raw;
  return { ema9Live, ema21Live, atrFrozen, sep };
}
