import { describe, expect, it } from "vitest";

import { findAdverseA5 } from "./adverse";
import { findDelayedBidFill, perContractNet } from "./execute";
import { simulatePolicies } from "./economics";
import { buildRecommendation } from "./serialize";
import {
  detectBtcWarning,
  detectLiquidityWarnings,
  landmarkLiquidityBaseline,
} from "./warnings";
import type { LandmarkOpp, PathPrint } from "./types";
import type { MinuteBar } from "@/lib/data/research/causalPathCharacterization/types";

function lm(over: Partial<LandmarkOpp> = {}): LandmarkOpp {
  return {
    marketTicker: "M",
    utcDayKey: "2026-08-17",
    side: "YES",
    observationTimestampMs: 1_000_000,
    closeTimeMs: 1_600_000,
    referenceAskCents: 47,
    landmarkTimestampMs: 1_010_000,
    landmarkBidCents: 52,
    timeToPlus5Ms: 10_000,
    remainingTteMs: 590_000,
    updatedEfficiency15: 0.4,
    settlementResult: null,
    ...over,
  };
}

function print(
  timestampMs: number,
  bid: number,
  bidSize: number,
  spread = 1,
): PathPrint {
  return {
    timestampMs,
    executableBidCents: bid,
    spreadCents: spread,
    bidSize,
    askSize: 10,
    gap: false,
    chainBreak: false,
    failClosed: false,
  };
}

describe("earlyBailWarningFeasibility", () => {
  it("uses side-specific bid size for landmark baseline (not min bid/ask)", () => {
    const landmark = lm();
    const prints = [
      print(1_010_000, 52, 350, 1), // bidSize 350, askSize 10 on print helper
    ];
    // Override askSize large to ensure we don't take min
    prints[0]!.askSize = 5;
    const base = landmarkLiquidityBaseline({ landmark, prints });
    expect(base?.bidSize).toBe(350);
    expect(base?.bidSize).not.toBe(5);
  });

  it("reports W_depth and W_spread separately; W_liq is OR", () => {
    const landmark = lm();
    const prints = [
      print(1_010_000, 52, 100, 1),
      print(1_010_100, 51, 40, 1), // depth only (40 <= 50)
      print(1_010_200, 51, 90, 3), // spread only later
    ];
    const res = detectLiquidityWarnings({
      landmark,
      prints,
      landmarkBidSize: 100,
      landmarkSpreadCents: 1,
      adverseStopBid: 47,
    });
    expect(res.wDepth.fired).toBe(true);
    expect(res.wDepth.timestampMs).toBe(1_010_100);
    expect(res.wSpread.fired).toBe(true);
    expect(res.wSpread.timestampMs).toBe(1_010_200);
    expect(res.wLiq.fired).toBe(true);
    expect(res.wLiq.timestampMs).toBe(1_010_100);
    expect(res.firstComponent).toBe("depth");
  });

  it("stops W_liq search at A5 even when the A5 print has null spread", () => {
    const landmark = lm({ landmarkBidCents: 65 });
    const prints = [
      print(1_010_000, 65, 100, 1),
      // A5 crossing with null spread — adverse records it; warn must not skip.
      {
        timestampMs: 1_020_000,
        executableBidCents: 58,
        spreadCents: null,
        bidSize: 100,
        askSize: 10,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
      // Recovered book that would otherwise look like a depth warning.
      print(1_030_000, 69, 10, 1),
    ];
    const a5 = findAdverseA5({ landmark, prints });
    expect(a5.timestampMs).toBe(1_020_000);
    const res = detectLiquidityWarnings({
      landmark,
      prints,
      landmarkBidSize: 100,
      landmarkSpreadCents: 1,
      adverseStopBid: 60,
    });
    expect(res.wLiq.fired).toBe(false);
    expect(res.wDepth.fired).toBe(false);
  });

  it("stops W_liq when A5 occurs on a landmark-timestamp print before recovery", () => {
    // Real-cohort failure mode: same-ms batch has A5 (bid<=stop) then later
    // recovered depth that must not count as a warning after adverse.
    const landmark = lm({ landmarkBidCents: 65, landmarkTimestampMs: 1_010_000 });
    const prints = [
      print(1_010_000, 58, 200, 2), // A5 at landmark time
      print(1_010_000, 65, 700, 1), // same-ms non-stop print after A5 in batch
      print(1_018_439, 69, 2.01, 1), // recovered thin book — must not warn
    ];
    const a5 = findAdverseA5({ landmark, prints });
    expect(a5.timestampMs).toBe(1_010_000);
    const res = detectLiquidityWarnings({
      landmark,
      prints,
      landmarkBidSize: 200,
      landmarkSpreadCents: 2,
      adverseStopBid: 60,
    });
    expect(res.wLiq.fired).toBe(false);
    expect(res.wDepth.fired).toBe(false);
  });

  it("requires 1s persistence separately from instantaneous W_liq", () => {
    const landmark = lm();
    const prints = [
      print(1_010_000, 52, 100, 1),
      print(1_010_100, 51, 40, 1), // warn
      print(1_010_200, 51, 90, 1), // recovers before 1s
    ];
    const res = detectLiquidityWarnings({
      landmark,
      prints,
      landmarkBidSize: 100,
      landmarkSpreadCents: 1,
      adverseStopBid: 47,
    });
    expect(res.wLiq.fired).toBe(true);
    expect(res.wLiqPersist1s.fired).toBe(false);
    expect(res.wLiqPersist1s.reason).toBe("recovered-before-1s");
  });

  it("classifies no completed candle before A5 as temporal opportunity failure", () => {
    // Enough warmup for EMA21/ATR14; landmark mid-bar so next close is after A5.
    const bars: MinuteBar[] = [];
    const t0 = 1_000_000;
    for (let i = 0; i < 250; i += 1) {
      const open = t0 + i * 60_000;
      bars.push({
        openTimeMs: open,
        closeTimeMs: open + 59_999,
        open: 100,
        high: 101,
        low: 99,
        close: 100 + (i % 5) * 0.1,
        volume: 1,
      });
    }
    // Landmark during bar whose close is t0+249*60000+59999 — pick mid earlier bar.
    // Use landmark just after bar 200 closes (t0+200*60000+59999 = t0+12_000_000+59999)
    const landmarkTs = t0 + 200 * 60_000 + 30_000; // mid next bar
    const landmark = lm({
      landmarkTimestampMs: landmarkTs,
      closeTimeMs: landmarkTs + 600_000,
      observationTimestampMs: landmarkTs - 60_000,
    });
    const prints = [
      print(landmarkTs, 52, 100, 1),
      print(landmarkTs + 300, 47, 100, 1), // A5 before that bar completes
    ];
    const a5 = findAdverseA5({ landmark, prints });
    expect(a5.timestampMs).toBe(landmarkTs + 300);
    const btc = detectBtcWarning({ landmark, bars, adverseA5: a5 });
    expect(btc.sepAtLandmark).not.toBeNull();
    expect(btc.temporalClass).toBe("no-completed-candle-before-adverse");
    expect(btc.msLandmarkToNextCandle).toBeGreaterThan(300);
  });

  it("charges fees and pairs warning policy vs liquidate on same landmarks", () => {
    const landmark = lm();
    const prints = [
      print(1_010_000, 52, 100, 1),
      print(1_010_050, 52, 40, 1), // warn
      print(1_020_000, 47, 100, 1), // later A5
    ];
    const fee = perContractNet({
      entryPriceCents: 47,
      exitPriceCents: 52,
      exitIsSettlement: false,
    });
    expect(fee.net).toBe(52 - 47 - fee.entryFee - fee.exitFee);

    const outcomes = simulatePolicies({
      landmark,
      prints,
      delayMs: 0,
      adverseA5: findAdverseA5({ landmark, prints }),
      wLiqTimestampMs: 1_010_050,
      wBtcTimestampMs: null,
    });
    const liq = outcomes.find((o) => o.policyId === "liquidate")!;
    const warn = outcomes.find((o) => o.policyId === "warn_liq_then_a5")!;
    expect(liq.fillStatus).toBe("filled");
    expect(warn.decisionKind).toBe("warn-liq");
    expect(warn.completedNetPnlCents).not.toBeNull();
  });

  it("does not fill before decision+delay except observability tolerance", () => {
    const prints = [
      print(1_010_500, 50, 10), // too early for delay=1000 (earliest 1_010_750)
      print(1_011_200, 49, 10),
    ];
    const fill = findDelayedBidFill({
      prints,
      decisionTimestampMs: 1_010_000,
      delayMs: 1000,
      closeTimeMs: 1_600_000,
    });
    expect(fill?.timestampMs).toBe(1_011_200);
    expect(fill?.matchedWithTolerance).toBe(false);
  });

  it("does not over-promote instantaneous W_liq when BTC lacks opportunity and W_liq is transient/noisy", () => {
    const { recommendation } = buildRecommendation({
      warningSummary: {
        n: 696,
        g: 8,
        nA5: 446,
        pA5: 0.64,
        wLiq: {
          incidence: 0.999,
          nFired: 695,
          hitRateGivenA5: 0.989,
          nPrecedesA5: 441,
          meanLeadMs: 40_000,
          medianLeadMs: 25_000,
          falsePositiveAmongContinuingWinners: 1,
          nContinuingWinners: 220,
          nFpContinuing: 220,
        },
        wDepth: {
          incidence: 0.98,
          nFired: 681,
          hitRateGivenA5: 0.97,
          nPrecedesA5: 431,
          meanLeadMs: 39_000,
          medianLeadMs: 25_000,
          falsePositiveAmongContinuingWinners: 0.98,
          nContinuingWinners: 220,
          nFpContinuing: 215,
        },
        wSpread: {
          incidence: 0.9,
          nFired: 629,
          hitRateGivenA5: 0.86,
          nPrecedesA5: 385,
          meanLeadMs: 36_000,
          medianLeadMs: 22_000,
          falsePositiveAmongContinuingWinners: 0.95,
          nContinuingWinners: 220,
          nFpContinuing: 209,
        },
        wLiqPersist1s: {
          incidence: 0.017,
          nFired: 12,
          hitRateGivenA5: 0.018,
          nPrecedesA5: 8,
          meanLeadMs: 23_000,
          medianLeadMs: 15_000,
          falsePositiveAmongContinuingWinners: 0.018,
          nContinuingWinners: 220,
          nFpContinuing: 4,
        },
        withinFirstSecond: { wLiq: 0.86, wDepth: 0.78, wSpread: 0.39 },
        firstComponentCounts: { depth: 472, spread: 185, both: 38, neither: 1 },
        persistence: {
          nObservable: 667,
          nFired: 12,
          rateAmongWLiq: 0.017,
          depthRecoveredWithin1sRate: 0.98,
          spreadRecoveredWithin1sRate: 0.998,
        },
        btcFunnel: {
          "no-completed-candle-before-adverse": 249,
          "no-adverse-in-horizon": 250,
          "candle-but-no-warning": 179,
          "warning-at-or-after-adverse": 18,
        },
        meanMsLandmarkToNextCandle: 36_000,
        pA5BeforeNextCompletedCandle: 0.56,
        postWarnBids: {
          meanBidAtWarn: 76,
          meanBidAfter1s: 76,
          meanBidAfter3s: 76,
          meanBidAfter5s: 76,
        },
      },
      policyEconomics: [
        {
          policyId: "warn_liq_then_a5",
          delayMs: 1000,
          meanIncrementalVsLiquidateCents: 0.04,
        },
      ],
    });
    expect(recommendation).toContain("insufficient-temporal-resolution");
    expect(recommendation).toContain("persist≥1s");
    expect(recommendation).not.toContain("Focus remaining work on liquidity warnings");
  });
});
