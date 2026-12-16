import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { computeKalshiScheduleFeeCents, KALSHI_FEE_SCHEDULE_ROLE, KALSHI_FEE_SCHEDULE_VARIANT } from "@/lib/data/backtesting/costModel/computeKalshiScheduleFeeCents";
import {
  aggregateStudyA,
  aggregateStudyB,
  classifyPriceBand,
  classifyRemainingTime,
  computeDistressedTakerFeeCents,
  dollarsToFractionalCents,
  evaluateDistressedDataGate,
  evaluateStudyAOpportunity,
  evaluateStudyBEpisode,
  findDistressTrigger,
  findFirstOpportunitiesByBand,
  FORBIDDEN_HOLDOUT_ET_DAYS,
  FORBIDDEN_HOLDOUT_UTC_DAYS,
  insufficientDataVerdict,
  isForbiddenHoldoutUtcDay,
  isSubCentDollars,
  measureRecoveries,
  rawBboToDistressedQuote,
  sideAskCents,
  sideBidCents,
  weightedAverageEntryCents,
  type DistressedQuote,
  type ManualPositionEpisode,
  type StudyAPathMetrics,
  type StudyBArmResult,
} from "./index";

function q(
  partial: Partial<DistressedQuote> & Pick<DistressedQuote, "timestampMs">,
): DistressedQuote {
  return {
    yesBidCents: 50,
    yesAskCents: 52,
    yesBidSize: 10,
    yesAskSize: 10,
    failClosed: false,
    invalidReason: "ok",
    subCentBid: false,
    subCentAsk: false,
    sourceOrdinal: 0,
    ...partial,
  };
}

describe("sub-cent arithmetic", () => {
  it("preserves 0.6¢ without integer rounding", () => {
    expect(dollarsToFractionalCents(0.006)).toBeCloseTo(0.6, 12);
    expect(isSubCentDollars(0.006)).toBe(true);
    expect(isSubCentDollars(0.01)).toBe(false);
  });

  it("matches the averaging-down example (4@49 + 5@0.6)", () => {
    const avg = weightedAverageEntryCents([
      { priceCents: 49, quantity: 4 },
      { priceCents: 0.6, quantity: 5 },
    ]);
    // (4*49 + 5*0.6) / 9 = 199 / 9 = 22.111… wait: 196 + 3 = 199; 199/9 ≈ 22.111
    // User example said 22.53¢ — check: maybe 4@49 + 5@0.6 with different math?
    // 4*49=196; 5*0.6=3; 199/9=22.111...
    // Example text: "average entry 49¢ → 22.53¢" — perhaps illustrative.
    // Hermetic: exact weighted average must be 199/9 without rounding to int.
    expect(avg).toBeCloseTo(199 / 9, 12);
    expect(Number.isInteger(avg)).toBe(false);
  });

  it("does not round sub-cent via shared integer adapter pattern", () => {
    // Shared hybrid adapter would Math.round(0.006*100)=1; we must not.
    expect(Math.round(0.006 * 100)).toBe(1);
    expect(dollarsToFractionalCents(0.006)).not.toBe(1);
  });
});

describe("fee rounding with sub-cent prices", () => {
  it("matches integer schedule helper on integer cents", () => {
    for (const priceCents of [0, 1, 2, 5, 10, 50, 99, 100]) {
      expect(computeDistressedTakerFeeCents({ quantity: 1, priceCents })).toBe(
        computeKalshiScheduleFeeCents({
          quantity: 1,
          priceCents,
          role: KALSHI_FEE_SCHEDULE_ROLE.TAKER,
          schedule: KALSHI_FEE_SCHEDULE_VARIANT.STANDARD,
        }),
      );
    }
  });

  it("ceil-rounds fee for fractional 0.6¢ acquisition", () => {
    const fee = computeDistressedTakerFeeCents({ quantity: 1, priceCents: 0.6 });
    expect(Number.isInteger(fee)).toBe(true);
    expect(fee).toBeGreaterThanOrEqual(0);
    // 0.07 * 0.006 * 0.994 = ~4.17e-5 dollars → ceil to 1 cent
    expect(fee).toBe(1);
  });

  it("scales with quantity and still ceil-rounds", () => {
    const fee5 = computeDistressedTakerFeeCents({ quantity: 5, priceCents: 0.6 });
    expect(Number.isInteger(fee5)).toBe(true);
    expect(fee5).toBeGreaterThanOrEqual(
      computeDistressedTakerFeeCents({ quantity: 1, priceCents: 0.6 }),
    );
  });
});

describe("bands and holdout fence", () => {
  it("classifies frozen ask bands", () => {
    expect(classifyPriceBand(0.6)).toBe("le_1");
    expect(classifyPriceBand(1)).toBe("le_1");
    expect(classifyPriceBand(1.01)).toBe("gt_1_le_2");
    expect(classifyPriceBand(2)).toBe("gt_1_le_2");
    expect(classifyPriceBand(2.5)).toBe("gt_2_le_5");
    expect(classifyPriceBand(5)).toBe("gt_2_le_5");
    expect(classifyPriceBand(5.01)).toBeNull();
  });

  it("classifies remaining-time buckets", () => {
    expect(classifyRemainingTime(30_000)).toBe("lt_1m");
    expect(classifyRemainingTime(60_000)).toBe("1_2m");
    expect(classifyRemainingTime(180_000)).toBe("2_5m");
    expect(classifyRemainingTime(400_000)).toBe("gt_5m");
  });

  it("flags frozen holdout UTC days (ET 2026-11-21..24 / UTC 2026-11-21..25)", () => {
    expect([...FORBIDDEN_HOLDOUT_ET_DAYS]).toEqual([
      "2026-11-21",
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
    ]);
    expect([...FORBIDDEN_HOLDOUT_UTC_DAYS]).toEqual([
      "2026-11-21",
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
    ]);
    for (const day of FORBIDDEN_HOLDOUT_UTC_DAYS) {
      expect(isForbiddenHoldoutUtcDay(day)).toBe(true);
    }
    expect(isForbiddenHoldoutUtcDay("2026-11-20")).toBe(false);
    expect(isForbiddenHoldoutUtcDay("2026-12-06")).toBe(false);
    // Former provisional Dec 12–14 candidates are not this study's frozen holdout.
    expect(isForbiddenHoldoutUtcDay("2026-12-12")).toBe(false);
  });
});

describe("quote adapter preserves sub-cent", () => {
  it("maps dollar BBO without Math.round", () => {
    const quote = rawBboToDistressedQuote({
      tsRecvMs: 1_000,
      yesBidDollars: 0.004,
      yesAskDollars: 0.006,
      yesBidSize: 20,
      yesAskSize: 15,
      sourceOrdinal: 0,
    });
    expect(quote.failClosed).toBe(false);
    expect(quote.yesAskCents).toBeCloseTo(0.6, 12);
    expect(quote.subCentAsk).toBe(true);
    expect(sideAskCents("yes", quote)).toBeCloseTo(0.6, 12);
    expect(sideBidCents("no", quote)).toBeCloseTo(100 - 0.6, 12);
  });
});

describe("Study A opportunity + recovery", () => {
  it("takes first causal opportunity per band and full never-recover denominator", () => {
    const closeMs = 600_000;
    const quotes: DistressedQuote[] = [
      q({
        timestampMs: 100_000,
        yesBidCents: 0.4,
        yesAskCents: 0.6,
        yesAskSize: 5,
        subCentAsk: true,
        sourceOrdinal: 0,
      }),
      q({
        timestampMs: 120_000,
        yesBidCents: 0.5,
        yesAskCents: 0.7,
        yesAskSize: 5,
        subCentAsk: true,
        sourceOrdinal: 1,
      }),
      q({
        timestampMs: 200_000,
        yesBidCents: 1.2,
        yesAskCents: 1.5,
        yesAskSize: 5,
        sourceOrdinal: 2,
      }),
      // never recovers to 5¢
      q({
        timestampMs: 500_000,
        yesBidCents: 2,
        yesAskCents: 3,
        yesAskSize: 5,
        sourceOrdinal: 3,
      }),
    ];
    const opps = findFirstOpportunitiesByBand({
      marketTicker: "KXBTC15M-TEST",
      side: "yes",
      quotes,
      closeMs,
    });
    expect(opps.map((o) => o.bandId)).toEqual(["le_1", "gt_1_le_2", "gt_2_le_5"]);
    expect(opps[0]!.acquisitionAskCents).toBeCloseTo(0.6, 12);

    const metrics = evaluateStudyAOpportunity({
      opportunity: opps[0]!,
      quotes,
      closeMs,
      settlement: "lose",
      winningSide: "no",
      delayMs: 0,
    });
    expect(metrics.recoveries.every((r) => r.reached === false)).toBe(true);
    expect(metrics.settlementPnlDollars).not.toBeNull();
    expect(metrics.settlementPnlDollars!).toBeLessThan(0);

    const agg = aggregateStudyA([metrics]);
    expect(agg.nOpportunities).toBe(1);
    expect(agg.recoveryHitRates["5"]).toBe(0);
  });

  it("records recovery strictly above acquisition with persistence hooks", () => {
    const closeMs = 120_000;
    const quotes: DistressedQuote[] = [
      q({
        timestampMs: 0,
        yesBidCents: 0.5,
        yesAskCents: 0.8,
        yesAskSize: 3,
        subCentAsk: true,
      }),
      q({
        timestampMs: 10_000,
        yesBidCents: 6,
        yesAskCents: 7,
        yesBidSize: 4,
        yesAskSize: 4,
      }),
      q({
        timestampMs: 11_500,
        yesBidCents: 6.2,
        yesAskCents: 7.2,
        yesBidSize: 4,
        yesAskSize: 4,
      }),
    ];
    const [opp] = findFirstOpportunitiesByBand({
      marketTicker: "KXBTC15M-REC",
      side: "yes",
      quotes,
      closeMs,
    });
    const metrics = evaluateStudyAOpportunity({
      opportunity: opp!,
      quotes,
      closeMs,
      settlement: "win",
      winningSide: "yes",
    });
    const hit5 = metrics.recoveries.find((r) => r.targetCents === 5)!;
    expect(hit5.reached).toBe(true);
    expect(hit5.firstPassageMs).toBe(10_000);
    expect(hit5.depthFeasible).toBe(true);
  });

  it("accrues no-bid duration across a closed no-bid stretch", () => {
    const quotes: DistressedQuote[] = [
      q({
        timestampMs: 0,
        yesBidCents: 5,
        yesAskCents: 6,
        yesBidSize: 5,
        yesAskSize: 5,
      }),
      q({
        timestampMs: 100,
        yesBidCents: 0,
        yesAskCents: 1,
        yesBidSize: 0,
        yesAskSize: 5,
      }),
      q({
        timestampMs: 250,
        yesBidCents: 4,
        yesAskCents: 5,
        yesBidSize: 5,
        yesAskSize: 5,
      }),
    ];
    const path = measureRecoveries({
      side: "yes",
      acquisitionAskCents: 0.8,
      startMs: 0,
      endMs: 400,
      quotes,
    });
    // no-bid from t=100 through t=250 (stretch closes when bid returns)
    expect(path.noBidDurationMs).toBe(150);
    expect(path.noBidEventCount).toBe(1);
  });

  it("counts only depth-feasible recoveries in Study A hit rates", () => {
    const thin: StudyAPathMetrics = {
      opportunity: {
        marketTicker: "KXBTC15M-THIN",
        side: "yes",
        bandId: "le_1",
        opportunityMs: 0,
        acquisitionAskCents: 0.8,
        askSize: 1,
        remainingMs: 100_000,
        remainingBucket: "1_2m",
        subCentAsk: true,
        bidAtAcquisitionCents: 0.5,
        bidSizeAtAcquisition: 1,
        noBidAtAcquisition: false,
      },
      settlement: "lose",
      settlementPnlDollars: -0.01,
      entryFeeCents: 1,
      recoveries: [
        {
          targetCents: 5,
          reached: true,
          firstPassageMs: 1_000,
          depthFeasible: false,
          maxFavorableBidCents: 6,
          persistence: {},
        },
      ],
      noBidDurationMs: 0,
      noBidEventCount: 0,
      maxFavorableBidCents: 6,
      exitTargetNets: {},
    };
    const agg = aggregateStudyA([thin]);
    expect(agg.recoveryHitRates["5"]).toBe(0);
  });
});

describe("Study B averaging-down incremental economics", () => {
  it("keeps original exit unchanged and isolates add Δ vs B0", () => {
    const episode: ManualPositionEpisode = {
      episodeId: "E1",
      marketTicker: "KXBTC15M-B",
      side: "yes",
      originalQty: 4,
      originalAvgEntryCents: 49,
      openedAtMs: 0,
      closedAtMs: 50_000,
      actualExitCents: 1,
      observedFeesDollars: 0.08,
      observedNetDollars: -1.92,
      multiEntryHistorical: false,
      utcDay: "2026-12-07",
    };
    const quotes: DistressedQuote[] = [
      q({
        timestampMs: 0,
        yesBidCents: 48,
        yesAskCents: 50,
        yesBidSize: 10,
        yesAskSize: 10,
      }),
      q({
        timestampMs: 20_000,
        yesBidCents: 1.5,
        yesAskCents: 1.8,
        yesBidSize: 10,
        yesAskSize: 10,
      }),
      q({
        timestampMs: 50_000,
        yesBidCents: 1,
        yesAskCents: 1.2,
        yesBidSize: 10,
        yesAskSize: 10,
      }),
    ];
    const trigger = findDistressTrigger({ episode, quotes, closeMs: 900_000 });
    expect(trigger).not.toBeNull();
    expect(trigger!.bidCents).toBeLessThanOrEqual(2);

    const arms = evaluateStudyBEpisode({
      episode,
      trigger: trigger!,
      quotes,
      delayMs: 0,
      settlementWin: false,
    });
    const b0 = arms.find((a) => a.armId === "B0")!;
    const a1 = arms.find((a) => a.armId === "A1")!;
    expect(b0.pairedDeltaVsB0).toBe(0);
    expect(a1.addFilled).toBe(true);
    expect(a1.avgEntryCents).toBeCloseTo((49 * 4 + 1.8 * 1) / 5, 10);
    expect(a1.originalNetDollars).toBe(episode.observedNetDollars);
    expect(a1.pairedDeltaVsB0).toBeCloseTo(a1.addNetDollars!, 10);
  });

  it("excludes filled adds with unmarked exit nets from Study B means", () => {
    const unmarked: StudyBArmResult = {
      armId: "A1",
      addQty: 1,
      addFilled: true,
      addAskCents: 1.5,
      addEntryFeeCents: 1,
      incrementalCapitalDollars: 0.025,
      avgEntryCents: 20,
      breakEvenExitCents: 20.2,
      originalNetDollars: -1,
      addNetDollars: null,
      combinedNetDollars: -1,
      pairedDeltaVsB0: 0,
      combinedDepthFeasibleAtExit: null,
      worthlessAdd: false,
      note: "add_exit_insufficient_depth_or_no_bid",
    };
    const agg = aggregateStudyB([[unmarked]]);
    expect(agg.meanPairedDeltaA1).toBeNull();
    expect(agg.nEpisodes).toBe(1);
  });
});

describe("data gate fail-closed", () => {
  const tempRoots: string[] = [];

  afterEach(() => {
    while (tempRoots.length > 0) {
      const root = tempRoots.pop();
      if (root) rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports insufficient_data when private planes absent", () => {
    const report = evaluateDistressedDataGate({
      root: "/tmp/distressed-recovery-no-private-data",
    });
    expect(report.status).toBe("insufficient_data");
    expect(report.keParquetPresent).toBe(false);
    expect(report.tradesVizEpisodesPresent).toBe(false);
    expect(insufficientDataVerdict().verdict).toBe(
      "Insufficient data or execution fidelity",
    );
  });

  it("flags holdout_contamination_risk for markets/settlements/book_snap holdout files", () => {
    const root = mkdtempSync(join(tmpdir(), "distressed-holdout-gate-"));
    tempRoots.push(root);
    const keRel = "data/local-private/manual-trade-hybrid-pilot/kalshi-eye/parquet";
    const keDir = join(root, keRel);
    mkdirSync(keDir, { recursive: true });
    // Non-BBO prefix must also trip the frozen Nov fence.
    writeFileSync(join(keDir, "markets-2026-11-23.parquet"), "");
    const report = evaluateDistressedDataGate({ root, keParquetDir: keRel });
    expect(report.status).toBe("holdout_contamination_risk");
    expect(report.forbiddenHoldoutDays).toEqual([...FORBIDDEN_HOLDOUT_UTC_DAYS]);
    expect(report.notes.some((n) => n.includes("markets-2026-11-23.parquet"))).toBe(
      true,
    );
  });
});
