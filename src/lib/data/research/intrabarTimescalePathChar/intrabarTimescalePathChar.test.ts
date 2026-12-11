import { describe, expect, it } from "vitest";

import { summarizeDiscreteWarn } from "./analysis";
import { efficiencyOnMids, signedMidReturn, midAsOf } from "./btcFeatures";
import { detectLiquidityWarnings } from "./liquidity";
import { emaAlpha, provisionalEmaLive, provisionalSepLive } from "./provisionalEma";
import type {
  CoinbaseDaySeries,
  DiscreteWarnEvent,
  LandmarkRow,
  MarketPathRow,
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

describe("summarizeDiscreteWarn strict precede", () => {
  function warn(
    partial: Partial<DiscreteWarnEvent> & Pick<DiscreteWarnEvent, "kind">,
  ): DiscreteWarnEvent {
    return {
      timestampMs: null,
      fired: false,
      leadToA5Ms: null,
      precedesA5AfterDelay: {
        delay_0: null,
        delay_3000: null,
        delay_5000: null,
      },
      ...partial,
    };
  }

  function path(input: {
    status: "a5" | "censored-horizon";
    continuingWinner: boolean | null;
    warns: DiscreteWarnEvent[];
  }): MarketPathRow {
    return {
      opportunity: {} as MarketPathRow["opportunity"],
      landmark: {
        ...landmark,
        utcDayKey: "2026-08-14",
      },
      adverse: {
        marketTicker: "T",
        status: input.status,
        a5TimestampMs: input.status === "a5" ? 5_000 : null,
        leadMsFromLandmark: input.status === "a5" ? 3_000 : null,
        continuingWinner: input.continuingWinner,
      },
      liquidity: {
        wLiq: {
          fired: false,
          timestampMs: null,
          bidCents: null,
          bidSize: null,
          spreadCents: null,
        },
        wDepth: {
          fired: false,
          timestampMs: null,
          bidCents: null,
          bidSize: null,
          spreadCents: null,
        },
        wSpread: {
          fired: false,
          timestampMs: null,
          bidCents: null,
          bidSize: null,
          spreadCents: null,
        },
        firstComponent: "neither",
        wLiqPersist1s: {
          fired: false,
          timestampMs: null,
          bidCents: null,
          bidSize: null,
          spreadCents: null,
        },
      },
      btcMarks: [],
      discreteWarns: input.warns,
      contractAtLandmark: {
        bidCents: 45,
        distBelowLandmarkCents: 0,
        bidChange1sCents: null,
        bidChange3sCents: null,
        tteMs: 400_000,
        bidDistStratum: "dist_0_2",
        tteStratum: "tte_360_600",
      },
      firstEmaSepWarnMs: null,
      shapeScores: {
        efficiency30At15s: null,
        momDeteriorationAt15s: null,
        pullbackThenRecovery: null,
        liqPersistFired: false,
        liqInstantOnly: false,
      },
    };
  }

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

  it("excludes post-A5 fires from Hit|A5", () => {
    const rows = [
      path({
        status: "a5",
        continuingWinner: null,
        warns: [
          warn({
            kind: "ema_sep_drop",
            fired: true,
            timestampMs: 6_000,
            leadToA5Ms: -1_000,
            precedesA5AfterDelay: {
              delay_0: false,
              delay_3000: false,
              delay_5000: false,
            },
          }),
        ],
      }),
      path({
        status: "a5",
        continuingWinner: null,
        warns: [
          warn({
            kind: "ema_sep_drop",
            fired: true,
            timestampMs: 3_000,
            leadToA5Ms: 2_000,
            precedesA5AfterDelay: {
              delay_0: true,
              delay_3000: false,
              delay_5000: false,
            },
          }),
        ],
      }),
      path({
        status: "censored-horizon",
        continuingWinner: true,
        warns: [
          warn({
            kind: "ema_sep_drop",
            fired: true,
            timestampMs: 4_000,
            leadToA5Ms: null,
            precedesA5AfterDelay: {
              delay_0: null,
              delay_3000: null,
              delay_5000: null,
            },
          }),
        ],
      }),
    ];
    const summary = summarizeDiscreteWarn(rows, "ema_sep_drop") as {
      hitRateGivenA5: number | null;
      fpAmongContinuingWinners: number | null;
      nLeadObservable: number;
      stillPrecedesAfterDelay: Record<string, number | null>;
    };
    expect(summary.hitRateGivenA5).toBeCloseTo(0.5, 10);
    expect(summary.fpAmongContinuingWinners).toBeCloseTo(1, 10);
    expect(summary.nLeadObservable).toBe(1);
    expect(summary.stillPrecedesAfterDelay.delay_0).toBeCloseTo(1, 10);
  });
});
