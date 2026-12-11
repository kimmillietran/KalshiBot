import {
  CAUSAL_PATH_ELIGIBILITY,
  CAUSAL_PATH_F6_TIGHT_SPREAD_MAX_INCLUSIVE,
  CAUSAL_PATH_INDICATOR,
  type F6Bucket,
} from "./spec";
import {
  assignTertile,
  classifyF1Signed,
  classifyF2,
  classifyF4,
  classifyF5,
  computeAtrSeries,
  computeEmaSeries,
  efficiencyRatioAt,
  pullbackDepthAt,
  rightmostCompletedBarIndex,
} from "./indicators";
import type {
  ContinuousFeatures,
  FeatureBuckets,
  MinuteBar,
  TradeSide,
} from "./types";

export function sideAskBidCents(input: {
  side: TradeSide;
  yesBidCents: number;
  yesAskCents: number;
}): { askCents: number; bidCents: number; spreadCents: number } {
  if (input.side === "YES") {
    return {
      askCents: input.yesAskCents,
      bidCents: input.yesBidCents,
      spreadCents: input.yesAskCents - input.yesBidCents,
    };
  }
  // NO ask = 100 - yesBid; NO bid = 100 - yesAsk
  const askCents = 100 - input.yesBidCents;
  const bidCents = 100 - input.yesAskCents;
  return {
    askCents,
    bidCents,
    spreadCents: askCents - bidCents,
  };
}

export function sideSizes(input: {
  side: TradeSide;
  yesBidSize: number;
  yesAskSize: number;
}): { bidSize: number; askSize: number } {
  if (input.side === "YES") {
    return { bidSize: input.yesBidSize, askSize: input.yesAskSize };
  }
  // NO bid size = YES ask size; NO ask size = YES bid size
  return { bidSize: input.yesAskSize, askSize: input.yesBidSize };
}

export function resolveTradeSide(input: {
  btcClose: number;
  floorStrike: number;
}): TradeSide {
  return input.btcClose > input.floorStrike ? "YES" : "NO";
}

export function classifyF6(spreadCents: number): F6Bucket {
  return spreadCents <= CAUSAL_PATH_F6_TIGHT_SPREAD_MAX_INCLUSIVE
    ? "tight"
    : "nontight";
}

export function computeFeaturesAtObservation(input: {
  bars: readonly MinuteBar[];
  observationTimestampMs: number;
  side: TradeSide;
  yesBidCents: number;
  yesAskCents: number;
  yesBidSize: number;
  yesAskSize: number;
  tteMs: number;
  floorStrike: number;
  f3Cutpoints: { c1: number; c2: number } | null;
}): {
  features: ContinuousFeatures;
  buckets: FeatureBuckets;
  endIndex: number;
} | null {
  const endIndex = rightmostCompletedBarIndex(
    input.bars,
    input.observationTimestampMs,
  );
  if (endIndex < 0) return null;

  const closes = input.bars.map((b) => b.close);
  const ema9 = computeEmaSeries(closes, CAUSAL_PATH_INDICATOR.emaFastPeriod);
  const ema21 = computeEmaSeries(closes, CAUSAL_PATH_INDICATOR.emaSlowPeriod);
  const atrs = computeAtrSeries(input.bars, CAUSAL_PATH_INDICATOR.atrPeriod);

  const e9 = ema9[endIndex] ?? null;
  const e21 = ema21[endIndex] ?? null;
  const atr = atrs[endIndex] ?? null;
  const close = closes[endIndex]!;

  let signedTrendSep: number | null = null;
  if (
    e9 != null
    && e21 != null
    && atr != null
    && atr > CAUSAL_PATH_INDICATOR.atrZeroEpsilon
  ) {
    const raw = (e9 - e21) / atr;
    signedTrendSep = input.side === "YES" ? raw : -raw;
  }

  const er = efficiencyRatioAt(closes, endIndex);
  const volLevel =
    atr != null && close > 0 ? atr / close : null;

  let volChange: number | null = null;
  const lookback = CAUSAL_PATH_INDICATOR.volChangeLookbackBars;
  if (
    atr != null
    && endIndex >= lookback
    && atrs[endIndex - lookback] != null
    && atrs[endIndex - lookback]! > CAUSAL_PATH_INDICATOR.atrZeroEpsilon
  ) {
    volChange = atr / atrs[endIndex - lookback]! - 1;
  }

  const pullback =
    atr == null
      ? null
      : pullbackDepthAt({
          bars: input.bars,
          endIndex,
          side: input.side,
          atr,
        });

  const { askCents, bidCents, spreadCents } = sideAskBidCents({
    side: input.side,
    yesBidCents: input.yesBidCents,
    yesAskCents: input.yesAskCents,
  });
  const sizes = sideSizes({
    side: input.side,
    yesBidSize: input.yesBidSize,
    yesAskSize: input.yesAskSize,
  });
  const minutesRemaining = Math.max(input.tteMs / 60_000, 1 / 60);
  const atrBuffer =
    atr != null && atr > CAUSAL_PATH_INDICATOR.atrZeroEpsilon
      ? Math.abs(close - input.floorStrike) / (atr * Math.sqrt(minutesRemaining))
      : null;

  const yesMid = (input.yesBidCents + input.yesAskCents) / 2 / 100;

  const features: ContinuousFeatures = {
    signedTrendSep,
    efficiency15: er,
    volLevel,
    volChange,
    pullbackDepth: pullback,
    spreadCents,
    minBookSize: Math.min(sizes.bidSize, sizes.askSize),
    ema9: e9,
    ema21: e21,
    atr14: atr,
    tteMs: input.tteMs,
    yesMid,
    atrBuffer,
    referenceAskCents: askCents,
    referenceBidCents: bidCents,
    floorStrike: input.floorStrike,
    btcClose: close,
  };

  const buckets: FeatureBuckets = {
    f1Class: signedTrendSep == null ? "unavailable" : classifyF1Signed(signedTrendSep),
    f2: er == null ? "unavailable" : classifyF2(er),
    f3Tertile:
      volLevel == null || input.f3Cutpoints == null
        ? "unavailable"
        : assignTertile(volLevel, input.f3Cutpoints),
    f4: volChange == null ? "unavailable" : classifyF4(volChange),
    f5: classifyF5(pullback),
    f6: classifyF6(spreadCents),
  };

  return { features, buckets, endIndex };
}

export function isEligibleQuote(input: {
  yesBidCents: number;
  yesAskCents: number;
  yesBidSize: number;
  yesAskSize: number;
  tteMs: number;
  failClosed: boolean;
  chainBreak: boolean;
}): { ok: true } | { ok: false; reason: string } {
  const e = CAUSAL_PATH_ELIGIBILITY;
  if (input.failClosed) return { ok: false, reason: "fail-closed" };
  if (input.chainBreak) return { ok: false, reason: "chain-break" };
  if (input.tteMs < e.tteMsMinInclusive || input.tteMs > e.tteMsMaxInclusive) {
    return { ok: false, reason: "tte-out-of-range" };
  }
  if (
    !Number.isFinite(input.yesBidCents)
    || !Number.isFinite(input.yesAskCents)
  ) {
    return { ok: false, reason: "invalid-bbo" };
  }
  if (input.yesBidCents >= input.yesAskCents) {
    return { ok: false, reason: "crossed-or-locked" };
  }
  const spread = input.yesAskCents - input.yesBidCents;
  if (spread > e.spreadCentsMaxInclusive) {
    return { ok: false, reason: "spread-too-wide" };
  }
  const mid = (input.yesBidCents + input.yesAskCents) / 2 / 100;
  if (mid <= e.yesMidMinExclusive || mid >= e.yesMidMaxExclusive) {
    return { ok: false, reason: "mid-out-of-range" };
  }
  if (input.yesBidSize < e.minBidSize || input.yesAskSize < e.minAskSize) {
    return { ok: false, reason: "insufficient-size" };
  }
  return { ok: true };
}
