import { describe, expect, it } from "vitest";
import {
  ADVERSE_THRESHOLDS_CENTS,
  FAVORABLE_THRESHOLDS_CENTS,
  ACTUAL_MANUAL_TRADE_PATH_CHAR_STUDY_ID,
  captureRatio,
  computeExcursions,
  computeHoldExcursionsSegmented,
  contractFavorableCapCents,
  favorableBeforeAdverseMatrix,
  firstPassage,
  firstPassageSuite,
  measureInvalidBookDurations,
  signedMarkCents,
  type PathQuote,
} from "./index";

function q(
  timestampMs: number,
  yesBidCents: number,
  yesAskCents: number,
  yesBidSize = 100,
  yesAskSize = 100,
  failClosed = false,
): PathQuote {
  return { timestampMs, yesBidCents, yesAskCents, yesBidSize, yesAskSize, failClosed };
}

describe("actualManualTradePathChar", () => {
  it("exports study id and threshold grids", () => {
    expect(ACTUAL_MANUAL_TRADE_PATH_CHAR_STUDY_ID).toBe("actual-manual-trade-path-char-v0");
    expect([...FAVORABLE_THRESHOLDS_CENTS]).toEqual([5, 10, 15, 20, 30]);
    expect([...ADVERSE_THRESHOLDS_CENTS]).toEqual([-3, -5, -10, -15]);
  });

  it("marks long on bid and short on ask", () => {
    expect(signedMarkCents("long", 50, q(1_000, 55, 57))).toBe(5);
    expect(signedMarkCents("short", 60, q(1_000, 55, 57))).toBe(3);
    expect(signedMarkCents("long", 50, q(1_000, 55, 57, 1, 1, true))).toBeNull();
  });

  it("computes hold MFE/MAE and skips invalid quotes", () => {
    const stats = computeExcursions({
      direction: "long",
      referenceCents: 50,
      quantity: 4,
      startMs: 1_000,
      endMs: 1_300,
      quotes: [
        q(1_000, 50, 52),
        q(1_050, 0, 0, 0, 0, true),
        q(1_100, 58, 60),
        q(1_200, 45, 47),
        q(1_300, 53, 55),
      ],
    });
    expect(stats.mfeCents).toBe(8);
    expect(stats.maeCents).toBe(-5);
    expect(stats.skippedInvalidQuoteCount).toBe(1);
    expect(stats.mfeDepthFeasible).toBe(true);
  });

  it("flags depth infeasible at MFE when displayed size < qty", () => {
    const stats = computeExcursions({
      direction: "long",
      referenceCents: 50,
      quantity: 10,
      startMs: 0,
      endMs: 100,
      quotes: [q(10, 60, 62, 2, 2)],
    });
    expect(stats.mfeCents).toBe(10);
    expect(stats.mfeDepthFeasible).toBe(false);
  });

  it("segmented hold excursions follow changing cost basis", () => {
    const stats = computeHoldExcursionsSegmented({
      direction: "long",
      segments: [
        { fromMs: 1_000, toMs: 1_800, signedQty: 2, avgCost: 0.5 },
        { fromMs: 1_800, toMs: 2_500, signedQty: 4, avgCost: 0.45 },
      ],
      quotes: [q(1_000, 50, 52), q(1_500, 40, 42), q(2_000, 55, 57)],
    });
    expect(stats.maeCents).toBe(-10);
    expect(stats.mfeCents).toBe(10);
  });

  it("measures invalid duration on hold vs lifecycle separately", () => {
    const d = measureInvalidBookDurations({
      holdStartMs: 200,
      holdEndMs: 800,
      windowStartMs: 0,
      windowEndMs: 1000,
      quotes: [q(100, 50, 52, 1, 1, false), q(500, 0, 0, 0, 0, true)],
      initialFailClosed: true,
    });
    expect(d.holdInvalidMs).toBe(300);
    expect(d.holdValidMs).toBe(300);
    expect(d.lifecycleOutsideHoldInvalidMs).toBe(300);
  });

  it("marks contract-cap structural unreachability for +10 near 100", () => {
    expect(contractFavorableCapCents("long", 95)).toBe(5);
    const r = firstPassage({
      direction: "long",
      entryCents: 95,
      quantity: 1,
      startMs: 0,
      endMs: 100,
      thresholdCents: 10,
      quotes: [q(10, 99, 100)],
    });
    expect(r.structurallyUnreachable).toBe(true);
    expect(r.note).toBe("contract_cap_below_threshold");
  });

  it("records first passage and depth feasibility", () => {
    const quotes = [q(0, 50, 52, 2, 2), q(50, 56, 58, 3, 3), q(100, 60, 62, 10, 10)];
    const hit5 = firstPassage({
      direction: "long",
      entryCents: 50,
      quantity: 4,
      startMs: 0,
      endMs: 200,
      thresholdCents: 5,
      quotes,
    });
    expect(hit5.firstPassageMs).toBe(50);
    expect(hit5.depthFeasibleAtPassage).toBe(false);
  });

  it("marks structurally unreachable when no valid book", () => {
    const r = firstPassage({
      direction: "long",
      entryCents: 50,
      quantity: 1,
      startMs: 0,
      endMs: 100,
      thresholdCents: 5,
      quotes: [q(10, 0, 0, 0, 0, true)],
    });
    expect(r.structurallyUnreachable).toBe(true);
  });

  it("flags equal-timestamp fav/adv as ambiguous", () => {
    const suite = firstPassageSuite({
      direction: "long",
      entryCents: 50,
      quantity: 1,
      startMs: 0,
      endMs: 500,
      quotes: [q(10, 47, 49), q(100, 60, 62)],
    });
    const cell = favorableBeforeAdverseMatrix(suite).find(
      (c) => c.favorableCents === 10 && c.adverseCents === -3,
    );
    expect(cell?.note).toBe("adv_before");

    const tied = favorableBeforeAdverseMatrix({
      favorable: [{
        thresholdCents: 10, reached: true, firstPassageMs: 50,
        structurallyUnreachable: false, maxFavorableObservedCents: 10,
        depthFeasibleAtPassage: true, note: null,
      }],
      adverse: [{
        thresholdCents: -5, reached: true, firstPassageMs: 50,
        structurallyUnreachable: false, maxFavorableObservedCents: 10,
        depthFeasibleAtPassage: true, note: null,
      }],
    });
    expect(tied[0]?.note).toBe("ambiguous_equal_timestamp");
  });

  it("computes capture ratio only for positive MFE", () => {
    expect(captureRatio({ realizedCentsPerContract: 4, mfeCents: 10 })).toBeCloseTo(0.4);
    expect(captureRatio({ realizedCentsPerContract: 1, mfeCents: null })).toBeNull();
  });

  it("supports post-exit marks vs liquidation separately from entry", () => {
    const quotes = [q(200, 70, 72)];
    const vsEntry = computeExcursions({
      direction: "long", referenceCents: 50, quantity: 1, startMs: 150, endMs: 300, quotes,
    });
    const vsExit = computeExcursions({
      direction: "long", referenceCents: 60, quantity: 1, startMs: 150, endMs: 300, quotes,
    });
    expect(vsEntry.mfeCents).toBe(20);
    expect(vsExit.mfeCents).toBe(10);
  });

  it("seeds prevailing as-of quote at hold/first-passage window start", () => {
    const quotes = [q(50, 58, 60), q(150, 55, 57)];
    const stats = computeExcursions({
      direction: "long",
      referenceCents: 50,
      quantity: 1,
      startMs: 100,
      endMs: 200,
      quotes,
    });
    expect(stats.mfeCents).toBe(8);
    const hit = firstPassage({
      direction: "long",
      entryCents: 50,
      quantity: 1,
      startMs: 100,
      endMs: 200,
      thresholdCents: 5,
      quotes,
    });
    expect(hit.reached).toBe(true);
    expect(hit.firstPassageMs).toBe(0);
  });

  it("exclusiveStart post-exit omits exit-instant quote and marks vs liquidation", () => {
    // Exit at t=100 with bid +8¢ vs entry; path then falls and never exceeds exit mark.
    const quotes = [q(100, 58, 60), q(160, 52, 54)];
    const vsEntryInclusive = computeExcursions({
      direction: "long",
      referenceCents: 50,
      quantity: 1,
      startMs: 100,
      endMs: 200,
      quotes,
    });
    const vsEntryExclusive = computeExcursions({
      direction: "long",
      referenceCents: 50,
      quantity: 1,
      startMs: 100,
      endMs: 200,
      quotes,
      exclusiveStart: true,
    });
    const vsLiqExclusive = computeExcursions({
      direction: "long",
      referenceCents: 58,
      quantity: 1,
      startMs: 100,
      endMs: 200,
      quotes,
      exclusiveStart: true,
    });
    expect(vsEntryInclusive.mfeCents).toBe(8);
    // Seeded exclusive still carries exit book vs entry, but vs-liquidation shows no further upside.
    expect(vsEntryExclusive.mfeCents).toBe(8);
    expect(vsLiqExclusive.mfeCents).toBe(0);
    expect(vsLiqExclusive.maeCents).toBe(-6);
  });
});
