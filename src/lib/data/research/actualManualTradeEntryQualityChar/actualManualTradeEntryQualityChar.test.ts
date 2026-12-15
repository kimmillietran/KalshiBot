import { describe, expect, it } from "vitest";
import {
  ENTRY_QUALITY_CHAR_STUDY_ID,
  ENTRY_QUALITY_INDICATORS,
  assertNoUnfinishedBarLeakage,
  computeBollingerAt,
  computeBtcTechnicalFeatures,
  computeCompletedBarIndicators,
  computeContractStateFeatures,
  computeRsiSeries,
  featureOutcomeCorrelations,
  forwardExcursionsFromEntry,
  rightmostCompletedBarIndex,
  sideTrendAlignment,
  summarizeSlice,
  tertileSlices,
} from "./index";
import type { EntryQualityRow, MinuteBar } from "./types";
import type { PathQuote } from "@/lib/data/research/actualManualTradePathChar/pathMetrics";

function bar(
  openTimeMs: number,
  close: number,
  high?: number,
  low?: number,
): MinuteBar {
  return {
    openTimeMs,
    closeTimeMs: openTimeMs + 60_000,
    open: close,
    high: high ?? close + 1,
    low: low ?? close - 1,
    close,
    volume: null,
  };
}

function makeBars(n: number, startMs = 0, base = 100): MinuteBar[] {
  const out: MinuteBar[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = base + i * 0.1;
    out.push(bar(startMs + i * 60_000, c, c + 0.5, c - 0.5));
  }
  return out;
}

describe("actualManualTradeEntryQualityChar", () => {
  it("exports frozen study id", () => {
    expect(ENTRY_QUALITY_CHAR_STUDY_ID).toBe(
      "actual-manual-trade-entry-quality-char-v0",
    );
  });

  it("uses only completed bars (no unfinished candle close)", () => {
    const bars = makeBars(30);
    // Observation mid unfinished bar 29 (open at 29*60k)
    const observationMs = 29 * 60_000 + 30_000;
    const idx = rightmostCompletedBarIndex(
      bars.map((b) => ({ ...b })),
      observationMs,
    );
    expect(idx).toBe(28);
    expect(bars[idx]!.closeTimeMs).toBeLessThan(observationMs);
    expect(bars[29]!.closeTimeMs).toBeGreaterThan(observationMs);

    const ind = computeCompletedBarIndicators({ bars, observationMs });
    expect(ind.completedBarIndex).toBe(28);
    expect(ind.spotClose).toBe(bars[28]!.close);
    expect(ind.spotClose).not.toBe(bars[29]!.close);
    assertNoUnfinishedBarLeakage(bars, observationMs, ind.completedBarIndex);
  });

  it("rejects leakage when unfinished bar is incorrectly selected", () => {
    const bars = makeBars(5);
    const observationMs = 3 * 60_000 + 1;
    expect(() =>
      assertNoUnfinishedBarLeakage(bars, observationMs, 3),
    ).toThrow(/leakage/);
  });

  it("computes Wilder RSI7 and Bollinger(20,2) on completed closes", () => {
    const closes = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i / 3) * 2);
    const rsi = computeRsiSeries(closes, 7);
    expect(rsi[6]).toBeNull();
    expect(rsi[7]).not.toBeNull();
    expect(rsi[7]!).toBeGreaterThan(0);
    expect(rsi[7]!).toBeLessThanOrEqual(100);

    const bb = computeBollingerAt(closes, 30, 20, 2);
    expect(bb).not.toBeNull();
    expect(bb!.upper).toBeGreaterThan(bb!.mid);
    expect(bb!.lower).toBeLessThan(bb!.mid);
    expect(bb!.percentB).toBeGreaterThanOrEqual(0);
  });

  it("BTC features expose session mean not volume VWAP", () => {
    const bars = makeBars(40, Date.UTC(2026, 11, 8, 0, 0, 0));
    const observationMs = Date.UTC(2026, 11, 8, 0, 35, 0);
    const f = computeBtcTechnicalFeatures({
      bars,
      observationMs,
      spotSource: "coinbase",
    });
    expect(f.sessionVwapAvailable).toBe(false);
    expect(f.sessionMeanTypical).not.toBeNull();
    expect(f.ema9).not.toBeNull();
    expect(f.ema21).not.toBeNull();
    expect(f.atr14).not.toBeNull();
    expect(f.rsi7).not.toBeNull();
    expect(f.bbMid).not.toBeNull();
  });

  it("sideTrendAlignment is +1 for trend-aligned long", () => {
    expect(sideTrendAlignment({ direction: "long", ema9: 102, ema21: 100 })).toBe(1);
    expect(sideTrendAlignment({ direction: "long", ema9: 98, ema21: 100 })).toBe(-1);
    expect(sideTrendAlignment({ direction: "short", ema9: 98, ema21: 100 })).toBe(1);
  });

  it("contract features use as-of quote at entry and prior 5s", () => {
    const quotes: PathQuote[] = [
      {
        timestampMs: 1000,
        yesBidCents: 40,
        yesAskCents: 42,
        yesBidSize: 10,
        yesAskSize: 20,
        failClosed: false,
      },
      {
        timestampMs: 6000,
        yesBidCents: 45,
        yesAskCents: 47,
        yesBidSize: 12,
        yesAskSize: 18,
        failClosed: false,
      },
    ];
    const c = computeContractStateFeatures({
      direction: "long",
      entryCents: 46,
      remainingMsAtEntry: 600_000,
      floorStrike: 47_000,
      spotAtEntry: 47_100,
      brtiAtEntry: 47_105,
      atr14: 50,
      ema9: 101,
      ema21: 100,
      entryMs: 6000,
      quotes,
    });
    expect(c.spreadCents).toBe(2);
    expect(c.bookImbalance).toBeCloseTo((12 - 18) / 30);
    expect(c.quoteMove5sCents).toBeCloseTo(5); // mid 46 - mid 41
    expect(c.distanceFromStrike).toBe(100);
    expect(c.sideTrendAlignment).toBe(1);
  });

  it("forward excursions seed prevailing quote at entry on quiet books", () => {
    const quotes: PathQuote[] = [
      {
        timestampMs: 4_000,
        yesBidCents: 60,
        yesAskCents: 61,
        yesBidSize: 5,
        yesAskSize: 5,
        failClosed: false,
      },
      {
        timestampMs: 25_000,
        yesBidCents: 51,
        yesAskCents: 52,
        yesBidSize: 5,
        yesAskSize: 5,
        failClosed: false,
      },
    ];
    const fwd15 = forwardExcursionsFromEntry({
      direction: "long",
      entryCents: 50,
      entryMs: 5_000,
      holdEndMs: 120_000,
      quotes,
      horizonsMs: [15_000],
    });
    expect(fwd15["15000ms"]!.mfeCents).toBe(10);
    expect(fwd15["15000ms"]!.maeCents).toBe(10);

    const fwd30 = forwardExcursionsFromEntry({
      direction: "long",
      entryCents: 50,
      entryMs: 5_000,
      holdEndMs: 120_000,
      quotes,
      horizonsMs: [30_000],
    });
    expect(fwd30["30000ms"]!.mfeCents).toBe(10);
    expect(fwd30["30000ms"]!.maeCents).toBe(1);
  });

  it("forward excursions do not look past hold end", () => {
    const quotes: PathQuote[] = [
      {
        timestampMs: 0,
        yesBidCents: 50,
        yesAskCents: 51,
        yesBidSize: 5,
        yesAskSize: 5,
        failClosed: false,
      },
      {
        timestampMs: 10_000,
        yesBidCents: 55,
        yesAskCents: 56,
        yesBidSize: 5,
        yesAskSize: 5,
        failClosed: false,
      },
      {
        timestampMs: 20_000,
        yesBidCents: 60,
        yesAskCents: 61,
        yesBidSize: 5,
        yesAskSize: 5,
        failClosed: false,
      },
    ];
    const fwd = forwardExcursionsFromEntry({
      direction: "long",
      entryCents: 50,
      entryMs: 0,
      holdEndMs: 12_000,
      quotes,
      horizonsMs: [15_000, 30_000],
    });
    expect(fwd["15000ms"]!.censoredByHoldEnd).toBe(true);
    expect(fwd["15000ms"]!.mfeCents).toBe(5);
    expect(fwd["15000ms"]!.mfeCents).not.toBe(10);
  });

  it("descriptive tertiles and correlations do not invent thresholds", () => {
    const rows: EntryQualityRow[] = Array.from({ length: 9 }, (_, i) => ({
      episodeId: `e${i}`,
      cohortKind: "single_entry",
      multiEntryRole: "n/a",
      marketTicker: "T",
      tradingDateEt: "2026-12-08",
      direction: "long",
      entryQty: i + 1,
      sizeRegime: "qty_1_4",
      openedAtMs: i,
      btc: {
        completedBarIndex: 0,
        barCloseTimeMs: 0,
        ema9: null,
        ema21: null,
        emaSeparation: i,
        emaSeparationAtr: i,
        ema9Slope: null,
        ema21Slope: null,
        sessionMeanTypical: null,
        distanceFromSessionMean: null,
        distanceFromSessionMeanAtr: null,
        sessionVwapAvailable: false,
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
        spotSource: "coinbase",
      },
      contract: {
        entryCents: 50,
        remainingMsAtEntry: null,
        floorStrike: null,
        spotAtEntry: null,
        brtiAtEntry: null,
        distanceFromStrike: null,
        distanceFromStrikeAtr: null,
        sideTrendAlignment: 1,
        spreadCents: null,
        yesBidSize: null,
        yesAskSize: null,
        bookImbalance: null,
        quoteMove5sCents: null,
        liquidityChange5s: null,
      },
      outcomes: {
        realizedNetDollars: i,
        realizedCentsPerContract: i,
        holdMfeCents: i,
        holdMaeCents: -i,
        favBeforeAdv5m3: null,
        favBeforeAdv10m5: null,
        forward: {},
        exitPolicyP0Net: null,
        exitPolicyP3Net: null,
        exitPolicyP3PairedDelta: null,
      },
      featureMissingness: [],
    }));
    const slices = tertileSlices(rows, "emaSeparationAtr", (r) => r.btc.emaSeparationAtr);
    expect(slices).toHaveLength(3);
    expect(slices[0]!.label).toContain("T1");
    const corr = featureOutcomeCorrelations(rows, [
      { name: "emaSeparationAtr", get: (r) => r.btc.emaSeparationAtr },
    ]);
    expect(corr[0]!.pearson).toBeCloseTo(1, 5);
    expect(summarizeSlice(rows, "all").n).toBe(9);
    expect(ENTRY_QUALITY_INDICATORS.rsiPeriod).toBe(7);
  });
});
