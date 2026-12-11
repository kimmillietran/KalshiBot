/**
 * Hermetic tests for causal path characterization indicators, path statuses,
 * unreachable targets, and +5 continuation giveback semantics.
 */
import { describe, expect, it } from "vitest";

import { computeContinuationAfterPlus5 } from "./continuation";
import {
  classifyF1Signed,
  classifyF2,
  computeAtrSeries,
  computeEmaSeries,
  efficiencyRatioAt,
  pullbackDepthAt,
} from "./indicators";
import {
  computePathSummary,
  isStructurallyUnreachableFavorable,
} from "./pathMetrics";
import type { MinuteBar, PathPoint } from "./types";

function bar(
  i: number,
  close: number,
  high?: number,
  low?: number,
): MinuteBar {
  const openTimeMs = 1_700_000_000_000 + i * 60_000;
  return {
    openTimeMs,
    closeTimeMs: openTimeMs + 59_999,
    open: close,
    high: high ?? close + 1,
    low: low ?? close - 1,
    close,
    volume: 1,
  };
}

describe("causalPathCharacterization indicators", () => {
  it("seeds EMA with SMA then recurses", () => {
    const closes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const ema = computeEmaSeries(closes, 3);
    expect(ema[0]).toBeNull();
    expect(ema[1]).toBeNull();
    expect(ema[2]).toBeCloseTo(2, 10);
    // α=0.5 → next = 0.5*4 + 0.5*2 = 3
    expect(ema[3]).toBeCloseTo(3, 10);
  });

  it("computes Wilder ATR seed as SMA of TRs", () => {
    const bars = Array.from({ length: 20 }, (_, i) => bar(i, 100 + i, 101 + i, 99 + i));
    const atr = computeAtrSeries(bars, 14);
    expect(atr[12]).toBeNull();
    expect(atr[13]).not.toBeNull();
    expect(atr[14]).not.toBeNull();
  });

  it("ER uses 15 closes / 14 increments; zero path → 0", () => {
    const flat = Array.from({ length: 20 }, () => 50);
    expect(efficiencyRatioAt(flat, 14)).toBe(0);
    const trend = Array.from({ length: 20 }, (_, i) => i);
    expect(efficiencyRatioAt(trend, 14)).toBe(1);
  });

  it("classifies F1 with sign preserved; F2 mid excluded from high/low", () => {
    expect(classifyF1Signed(0.8)).toBe("strongFavorable");
    expect(classifyF1Signed(-0.8)).toBe("strongAgainst");
    expect(classifyF1Signed(0.1)).toBe("weak");
    expect(classifyF2(0.2)).toBe("low");
    expect(classifyF2(0.4)).toBe("mid");
    expect(classifyF2(0.6)).toBe("high");
  });

  it("pullbackDepth uses side-aligned neighbor pivot; missing → null", () => {
    // Monotone up — no local high → null for YES
    const up = Array.from({ length: 10 }, (_, i) => bar(i, 100 + i));
    expect(
      pullbackDepthAt({ bars: up, endIndex: 9, side: "YES", atr: 2 }),
    ).toBeNull();
    // Local high at index 5
    const closes = [1, 2, 3, 4, 5, 10, 8, 7, 6, 5];
    const bars = closes.map((c, i) => bar(i, c));
    const depth = pullbackDepthAt({
      bars,
      endIndex: 9,
      side: "YES",
      atr: 5,
    });
    expect(depth).toBeCloseTo((10 - 5) / 5, 10);
  });
});

describe("causalPathCharacterization path metrics", () => {
  it("marks +30 structurally unreachable from 80¢ ask", () => {
    expect(isStructurallyUnreachableFavorable(80, 30)).toBe(true);
    expect(isStructurallyUnreachableFavorable(50, 30)).toBe(false);
  });

  it("distinguishes favorable-first, adverse-first, neither, unreachable", () => {
    const t0 = 1_000_000;
    const points: PathPoint[] = [
      {
        timestampMs: t0 + 1_000,
        executableBidCents: 56,
        sideAskCents: 57,
        bidSize: 10,
        askSize: 10,
        spreadCents: 1,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
      {
        timestampMs: t0 + 2_000,
        executableBidCents: 65,
        sideAskCents: 66,
        bidSize: 10,
        askSize: 10,
        spreadCents: 1,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
    ];
    const summary = computePathSummary({
      marketTicker: "M",
      utcDayKey: "2026-08-17",
      side: "YES",
      referenceAskCents: 50,
      referenceBidCents: 49,
      observationTimestampMs: t0,
      points,
    });
    const cell = summary.firstPassages.find(
      (c) => c.favorableCents === 15 && c.adverseCents === 10,
    );
    expect(cell?.status).toBe("favorable-first");
    expect(summary.mfeAskRefCents).toBe(15);

    const highAsk = computePathSummary({
      marketTicker: "H",
      utcDayKey: "2026-08-17",
      side: "YES",
      referenceAskCents: 80,
      referenceBidCents: 79,
      observationTimestampMs: t0,
      points: [
        {
          timestampMs: t0 + 500,
          executableBidCents: 81,
          sideAskCents: 82,
          bidSize: 5,
          askSize: 5,
          spreadCents: 1,
          gap: false,
          chainBreak: false,
          failClosed: false,
        },
      ],
    });
    const unreachable = highAsk.firstPassages.find(
      (c) => c.favorableCents === 30 && c.adverseCents === 5,
    );
    expect(unreachable?.status).toBe("structurally-unreachable");
  });

  it("marks unobservable-ordering on chain-break before either hit", () => {
    const t0 = 1_000_000;
    const summary = computePathSummary({
      marketTicker: "G",
      utcDayKey: "2026-08-17",
      side: "YES",
      referenceAskCents: 50,
      referenceBidCents: 49,
      observationTimestampMs: t0,
      points: [
        {
          timestampMs: t0 + 100,
          executableBidCents: 51,
          sideAskCents: 52,
          bidSize: 1,
          askSize: 1,
          spreadCents: 1,
          gap: false,
          chainBreak: true,
          failClosed: false,
        },
      ],
    });
    const cell = summary.firstPassages.find(
      (c) => c.favorableCents === 5 && c.adverseCents === 5,
    );
    expect(cell?.status).toBe("unobservable-ordering");
  });
});

describe("causalPathCharacterization continuation", () => {
  it("treats return to entry as 5¢ giveback from +5 landmark, not entry loss", () => {
    const t0 = 1_000_000;
    const closeTimeMs = t0 + 300_000;
    const points: PathPoint[] = [
      {
        timestampMs: t0 + 1_000,
        executableBidCents: 55,
        sideAskCents: 56,
        bidSize: 10,
        askSize: 10,
        spreadCents: 1,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
      {
        timestampMs: t0 + 2_000,
        executableBidCents: 50,
        sideAskCents: 51,
        bidSize: 8,
        askSize: 8,
        spreadCents: 1,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
      {
        timestampMs: t0 + 3_000,
        executableBidCents: 60,
        sideAskCents: 61,
        bidSize: 5,
        askSize: 5,
        spreadCents: 1,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
    ];
    const bars = Array.from({ length: 40 }, (_, i) => bar(i, 100 + i * 0.1));
    const cont = computeContinuationAfterPlus5({
      marketTicker: "M",
      utcDayKey: "2026-08-17",
      side: "YES",
      referenceAskCents: 50,
      observationTimestampMs: t0,
      closeTimeMs,
      points,
      bars,
    });
    expect(cont).not.toBeNull();
    expect(cont!.maxGivebackFromLandmarkCents).toBe(5);
    expect(cont!.reached["10"]).toBe(true);
    expect(cont!.reached["15"]).toBe(false);
  });
});
