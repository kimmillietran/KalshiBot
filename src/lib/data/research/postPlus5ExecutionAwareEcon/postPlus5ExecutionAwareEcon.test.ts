/**
 * Hermetic tests for execution-aware post-+5 economics.
 */
import { describe, expect, it } from "vitest";

import {
  detectContinuationTrigger,
  findDelayedBidFill,
  settlementExitCents,
} from "./execute";
import { perContractNetPnlCents, standardTakerFeeCents } from "./fees";
import { pairIncremental, simulatePolicy } from "./policies";
import { summarizeQuantiles } from "./analyze";
import type { LandmarkOpportunity, PathPrint } from "./types";

function landmark(over: Partial<LandmarkOpportunity> = {}): LandmarkOpportunity {
  return {
    marketTicker: "M",
    utcDayKey: "2026-08-17",
    side: "YES",
    observationTimestampMs: 1_000_000,
    closeTimeMs: 1_600_000,
    referenceAskCents: 47,
    referenceBidCents: 46,
    landmarkTimestampMs: 1_010_000,
    landmarkBidCents: 52,
    landmarkAskRefExcCents: 5,
    timeToPlus5Ms: 10_000,
    remainingTteMs: 590_000,
    entryAskBandId: "ask_40_to_60",
    entryTteBandId: "tte_360_600",
    updatedEfficiency15: 0.4,
    settlementResult: "yes",
    ...over,
  };
}

function print(
  timestampMs: number,
  bid: number,
  bidSize = 10,
): PathPrint {
  return {
    timestampMs,
    executableBidCents: bid,
    spreadCents: 1,
    bidSize,
    askSize: 10,
    gap: false,
    chainBreak: false,
    failClosed: false,
  };
}

describe("postPlus5ExecutionAwareEcon", () => {
  it("charges STANDARD taker fees on entry and exit for completed nets", () => {
    const entryFee = standardTakerFeeCents({ priceCents: 47, quantity: 1 });
    const exitFee = standardTakerFeeCents({ priceCents: 62, quantity: 1 });
    const net = perContractNetPnlCents({
      entryPriceCents: 47,
      exitPriceCents: 62,
      quantity: 1,
      exitIsSettlement: false,
    });
    expect(net.entryFeePerContractCents).toBe(entryFee);
    expect(net.exitFeePerContractCents).toBe(exitFee);
    expect(net.netPerContractCents).toBe(62 - 47 - entryFee - exitFee);
  });

  it("charges no exit fee on settlement", () => {
    const net = perContractNetPnlCents({
      entryPriceCents: 47,
      exitPriceCents: 100,
      quantity: 1,
      exitIsSettlement: true,
    });
    expect(net.exitFeePerContractCents).toBe(0);
    expect(settlementExitCents({ side: "YES", settlementResult: "yes" })).toBe(100);
    expect(settlementExitCents({ side: "NO", settlementResult: "yes" })).toBe(0);
  });

  it("keeps first-event crossingBid when giveback precedes later target", () => {
    const prints = [
      print(1_020_000, 49), // giveback 52-3=49
      print(1_030_000, 62), // later target +15=62
    ];
    const trig = detectContinuationTrigger({
      referenceAskCents: 47,
      landmarkBidCents: 52,
      landmarkTimestampMs: 1_010_000,
      closeTimeMs: 1_600_000,
      prints,
      targetVsEntryCents: 15,
      givebackCents: 3,
      mode: "landmark-fixed",
    });
    expect(trig.triggerKind).toBe("giveback-stop");
    expect(trig.crossingBidCents).toBe(49);
    expect(trig.targetFirst).toBe(false);
  });

  it("does not cancel delayed exit when a later quote is better", () => {
    const prints = [
      print(1_011_000, 50), // first eligible after 0 delay from landmark
      print(1_020_000, 70), // better later — must not replace
    ];
    const fill = findDelayedBidFill({
      prints,
      decisionTimestampMs: 1_010_000,
      delayMs: 0,
      quantity: 1,
      closeTimeMs: 1_600_000,
    });
    expect(fill?.bidCents).toBe(50);
    expect(fill?.timestampMs).toBe(1_011_000);
  });

  it("waits for delay before fill and respects displayed depth", () => {
    const prints = [
      print(1_010_500, 55, 10), // within delay window for 1s — too early if delay=1000 and tol=250 → earliest 1_010_750
      print(1_011_200, 54, 2), // enough time but size < 5
      print(1_011_500, 53, 8), // eligible for qty 5
    ];
    const fill1 = findDelayedBidFill({
      prints,
      decisionTimestampMs: 1_010_000,
      delayMs: 1000,
      quantity: 1,
      closeTimeMs: 1_600_000,
    });
    // earliestAccept = max(1010000, 1011000-250)=1010750 → 1011200 bid 54 size 2 ok for qty1
    expect(fill1?.bidCents).toBe(54);

    const fill5 = findDelayedBidFill({
      prints,
      decisionTimestampMs: 1_010_000,
      delayMs: 1000,
      quantity: 5,
      closeTimeMs: 1_600_000,
    });
    expect(fill5?.bidCents).toBe(53);
  });

  it("pairs continuation vs liquidation on identical landmarks", () => {
    const lm = landmark();
    const prints = [
      print(1_010_000, 52),
      print(1_015_000, 62), // +15 target
    ];
    const liq = simulatePolicy({
      landmark: lm,
      prints,
      policyId: "liquidate",
      delayMs: 0,
      quantity: 1,
    });
    const cont = simulatePolicy({
      landmark: lm,
      prints,
      policyId: "cont_p15_gb5_fixed",
      delayMs: 0,
      quantity: 1,
    });
    expect(liq.fillStatus).toBe("filled");
    expect(cont.triggerKind).toBe("favorable-target");
    expect(cont.fillStatus).toBe("filled");
    const paired = pairIncremental({ liquidate: liq, policy: cont });
    expect(paired.bothCompleted).toBe(true);
    expect(paired.incrementalNetCents).toBe(
      cont.completedNetPnlCents! - liq.completedNetPnlCents!,
    );
    expect(paired.incrementalNetCents!).toBeGreaterThan(0);
  });

  it("marks fail-closed paths without a decisive exit as unresolved triggers", () => {
    const failPrints: PathPrint[] = [
      {
        timestampMs: 1_020_000,
        executableBidCents: 55,
        spreadCents: 1,
        bidSize: 10,
        askSize: 10,
        gap: false,
        chainBreak: false,
        failClosed: true,
      },
    ];
    const trig = detectContinuationTrigger({
      referenceAskCents: 47,
      landmarkBidCents: 52,
      landmarkTimestampMs: 1_010_000,
      closeTimeMs: 1_600_000,
      prints: failPrints,
      targetVsEntryCents: 15,
      givebackCents: 5,
      mode: "landmark-fixed",
    });
    expect(trig.triggerKind).toBe("fail-closed-path");
  });

  it("retains unresolved economics via bounds rather than dropping the row", () => {
    const lm = landmark({ settlementResult: null });
    const prints: PathPrint[] = []; // no post-landmark prints → liquidate unresolved
    const liq = simulatePolicy({
      landmark: lm,
      prints,
      policyId: "liquidate",
      delayMs: 5000,
      quantity: 1,
    });
    expect(liq.fillStatus).toBe("unresolved-no-fill");
    expect(liq.completedNetPnlCents).toBeNull();
    expect(liq.allEntryLowerBoundNetCents).toBeLessThan(0);
    expect(liq.allEntryUpperBoundNetCents).toBeGreaterThan(0);
  });

  it("summarizes quantiles deterministically", () => {
    const s = summarizeQuantiles([1, 2, 3, 4, 5]);
    expect(s.median).toBe(3);
    expect(s.min).toBe(1);
    expect(s.max).toBe(5);
  });
});
