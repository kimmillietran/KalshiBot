import { describe, expect, it } from "vitest";

import { efficiencyOnMids, signedMidReturn, midAsOf } from "./btcFeatures";
import { detectLiquidityWarnings } from "./liquidity";
import { emaAlpha, provisionalEmaLive, provisionalSepLive } from "./provisionalEma";
import type {
  CoinbaseDaySeries,
  LandmarkRow,
  MinuteBar,
  PathPrint,
} from "./types";
import { INTRABAR_EMA_SEP_DROP } from "./spec";

function bar(
  openTimeMs: number,
  close: number,
  high = close,
  low = close,
): MinuteBar {
  return {
    openTimeMs,
    closeTimeMs: openTimeMs + 60_000,
    open: close,
    high,
    low,
    close,
    volume: null,
  };
}

describe("provisional 1m EMA semantics", () => {
  it("uses alpha = 2/(period+1) once from completed state (not 1s recursion)", () => {
    const alpha = emaAlpha(9);
    expect(alpha).toBeCloseTo(2 / 10, 12);
    const live = provisionalEmaLive({
      currentPrice: 110,
      previousCompletedEma: 100,
      period: 9,
    });
    expect(live).toBeCloseTo(alpha * 110 + (1 - alpha) * 100, 10);
    // Feeding another 1s price must NOT be done by callers recursively into 1m EMA.
    // A second call would be a different completed state — here we assert single-step.
    const again = provisionalEmaLive({
      currentPrice: 120,
      previousCompletedEma: 100,
      period: 9,
    });
    expect(again).not.toBeCloseTo(
      alpha * 120 + (1 - alpha) * live,
      6,
    );
  });

  it("freezes ATR denominator from completed state", () => {
    const completed = {
      endIndex: 20,
      ema9: 100,
      ema21: 99,
      atr14: 2,
      close: 100,
      er15: 0.5,
      sep: 0.5,
    };
    const a = provisionalSepLive({
      currentMid: 101,
      completed,
      side: "YES",
    });
    const b = provisionalSepLive({
      currentMid: 105,
      completed,
      side: "YES",
    });
    expect(a.atrFrozen).toBe(2);
    expect(b.atrFrozen).toBe(2);
    expect(b.sep).not.toBe(a.sep);
  });
});

describe("btc continuous features", () => {
  it("computes efficiency on mid path", () => {
    expect(efficiencyOnMids([100, 101, 102, 103])).toBeCloseTo(1, 6);
    expect(efficiencyOnMids([100, 110, 100, 110])).toBeLessThan(0.5);
  });

  it("signs mid returns by side", () => {
    const series: CoinbaseDaySeries = {
      utcDayKey: "2026-08-14",
      midBySec: new Map([
        [1_000, 100],
        [1_005, 101],
      ]),
      bars: [],
      minTimestampMs: 1_000_000,
      maxTimestampMs: 1_005_000,
    };
    // end at sec 1005 → ms 1_005_000; window 5s → start sec 1000
    const yes = signedMidReturn({
      series,
      endMs: 1_005_000,
      windowMs: 5_000,
      side: "YES",
    });
    const no = signedMidReturn({
      series,
      endMs: 1_005_000,
      windowMs: 5_000,
      side: "NO",
    });
    expect(yes).toBeCloseTo(0.01, 6);
    expect(no).toBeCloseTo(-0.01, 6);
  });

  it("applies Coinbase align shift as availability lag", () => {
    const series: CoinbaseDaySeries = {
      utcDayKey: "2026-08-14",
      midBySec: new Map([
        [100, 100],
        [103, 103],
      ]),
      bars: [],
      minTimestampMs: 100_000,
      maxTimestampMs: 103_000,
    };
    const at = midAsOf({ series, timestampMs: 103_000, coinbaseAlignShiftMs: 0 });
    const lagged = midAsOf({
      series,
      timestampMs: 103_000,
      coinbaseAlignShiftMs: 3_000,
    });
    expect(at).toBe(103);
    expect(lagged).toBe(100);
  });
});

describe("liquidity warnings", () => {
  const landmark: LandmarkRow = {
    marketTicker: "T",
    utcDayKey: "2026-08-14",
    observationTimestampMs: 1_000,
    landmarkTimestampMs: 2_000,
    closeTimeMs: 200_000,
    side: "YES",
    referenceAskCents: 40,
    landmarkBidCents: 45,
    landmarkAskCents: 46,
    landmarkBidSize: 100,
    landmarkSpreadCents: 1,
    landmarkSepLive: 0.5,
    landmarkAtrFrozen: 10,
    tteAtLandmarkMs: 400_000,
  };

  function print(
    timestampMs: number,
    bid: number,
    bidSize: number,
    spread: number,
  ): PathPrint {
    return {
      timestampMs,
      adapterTimestampMs: timestampMs,
      exchangeTimestampMs: timestampMs,
      executableBidCents: bid,
      sideAskCents: bid + spread,
      bidSize,
      askSize: 50,
      spreadCents: spread,
      chainBreak: false,
      failClosed: false,
    };
  }

  it("W_liq is OR of depth and spread; persist requires 1s hold", () => {
    const prints = [
      print(2_000, 45, 100, 1),
      print(2_100, 45, 40, 1), // depth hit
      print(2_500, 45, 40, 1),
      print(3_200, 45, 40, 1), // +1s from first w_liq
    ];
    const res = detectLiquidityWarnings({
      landmark,
      prints,
      adverseStopBid: 40,
    });
    expect(res.wLiq.fired).toBe(true);
    expect(res.wDepth.fired).toBe(true);
    expect(res.wLiqPersist1s.fired).toBe(true);
  });

  it("persist fails when depth recovers before 1s", () => {
    const prints = [
      print(2_000, 45, 100, 1),
      print(2_100, 45, 40, 1),
      print(2_400, 45, 100, 1), // recovered
      print(3_200, 45, 100, 1),
    ];
    const res = detectLiquidityWarnings({
      landmark,
      prints,
      adverseStopBid: 40,
    });
    expect(res.wLiq.fired).toBe(true);
    expect(res.wLiqPersist1s.fired).toBe(false);
    expect(res.wLiqPersist1s.reason).toBe("recovered-before-1s");
  });
});

describe("ema sep warn threshold", () => {
  it("uses frozen 0.25 drop", () => {
    expect(INTRABAR_EMA_SEP_DROP).toBe(0.25);
    const landmarkSep = 1.0;
    const liveSep = 0.7;
    expect(liveSep <= landmarkSep - INTRABAR_EMA_SEP_DROP).toBe(true);
    expect(0.8 <= landmarkSep - INTRABAR_EMA_SEP_DROP).toBe(false);
  });

  it("builds contiguous synthetic bars for smoke", () => {
    const bars = Array.from({ length: 30 }, (_, i) =>
      bar(1_000_000 + i * 60_000, 100 + i * 0.01),
    );
    expect(bars).toHaveLength(30);
    expect(bars[0]!.closeTimeMs).toBe(bars[0]!.openTimeMs + 60_000);
  });
});
