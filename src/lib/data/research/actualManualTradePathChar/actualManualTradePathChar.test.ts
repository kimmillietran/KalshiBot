import { describe, expect, it } from "vitest";
import {
  ADVERSE_THRESHOLDS_CENTS,
  FAVORABLE_THRESHOLDS_CENTS,
  ACTUAL_MANUAL_TRADE_PATH_CHAR_STUDY_ID,
  captureRatio,
  computeExcursions,
  computeHoldExcursionsSegmented,
  favorableBeforeAdverseMatrix,
  firstPassage,
  firstPassageSuite,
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
    const quote = q(1_000, 55, 57);
    expect(signedMarkCents("long", 50, quote)).toBe(5);
    expect(signedMarkCents("short", 60, quote)).toBe(3);
    expect(signedMarkCents("long", 50, q(1_000, 55, 57, 1, 1, true))).toBeNull();
  });

  it("computes hold MFE/MAE on change-BBO path", () => {
    const quotes = [
      q(1_000, 50, 52),
      q(1_100, 58, 60), // +8 MFE long
      q(1_200, 45, 47), // -5 MAE long
      q(1_300, 53, 55),
    ];
    const stats = computeExcursions({
      direction: "long",
      entryCents: 50,
      quantity: 4,
      startMs: 1_000,
      endMs: 1_300,
      quotes,
    });
    expect(stats.mfeCents).toBe(8);
    expect(stats.maeCents).toBe(-5);
    expect(stats.timeToMfeMs).toBe(100);
    expect(stats.timeToMaeMs).toBe(200);
    expect(stats.mfeDollars).toBeCloseTo(0.32);
    expect(stats.maeDollars).toBeCloseTo(-0.2);
  });

  it("segmented hold excursions follow changing cost basis", () => {
    const quotes = [
      q(1_000, 50, 52),
      q(1_500, 40, 42), // adverse while scaled
      q(2_000, 55, 57),
    ];
    const stats = computeHoldExcursionsSegmented({
      direction: "long",
      segments: [
        { fromMs: 1_000, toMs: 1_800, signedQty: 2, avgCost: 0.5 },
        { fromMs: 1_800, toMs: 2_500, signedQty: 4, avgCost: 0.45 },
      ],
      quotes,
    });
    // At 1500: mark = 40-50 = -10
    expect(stats.maeCents).toBe(-10);
    // At 2000 with avgCost 45¢: mark = 55-45 = +10
    expect(stats.mfeCents).toBe(10);
  });

  it("records first passage and depth feasibility", () => {
    const quotes = [
      q(0, 50, 52, 2, 2),
      q(50, 56, 58, 3, 3), // +6 with size 3 < qty 4
      q(100, 60, 62, 10, 10), // +10 with size ok
    ];
    const hit5 = firstPassage({
      direction: "long",
      entryCents: 50,
      quantity: 4,
      startMs: 0,
      endMs: 200,
      thresholdCents: 5,
      quotes,
    });
    expect(hit5.reached).toBe(true);
    expect(hit5.firstPassageMs).toBe(50);
    expect(hit5.depthFeasibleAtPassage).toBe(false);
    expect(hit5.note).toBe("reached_but_displayed_size_lt_qty");

    const hit10 = firstPassage({
      direction: "long",
      entryCents: 50,
      quantity: 4,
      startMs: 0,
      endMs: 200,
      thresholdCents: 10,
      quotes,
    });
    expect(hit10.firstPassageMs).toBe(100);
    expect(hit10.depthFeasibleAtPassage).toBe(true);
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
    expect(r.reached).toBe(false);
    expect(r.structurallyUnreachable).toBe(true);
  });

  it("builds favorable-before-adverse matrix cells", () => {
    const suite = firstPassageSuite({
      direction: "long",
      entryCents: 50,
      quantity: 1,
      startMs: 0,
      endMs: 500,
      quotes: [
        q(10, 47, 49), // -3 adverse first
        q(100, 60, 62), // +10 fav later
      ],
    });
    const matrix = favorableBeforeAdverseMatrix(suite);
    const cell = matrix.find((c) => c.favorableCents === 10 && c.adverseCents === -3);
    expect(cell?.favBeforeAdv).toBe(false);
    expect(cell?.note).toBe("adv_before_or_tie");
  });

  it("computes capture ratio only for positive MFE", () => {
    expect(captureRatio({ realizedCentsPerContract: 4, mfeCents: 10 })).toBeCloseTo(0.4);
    expect(captureRatio({ realizedCentsPerContract: -2, mfeCents: 0 })).toBeNull();
    expect(captureRatio({ realizedCentsPerContract: 1, mfeCents: null })).toBeNull();
  });
});
