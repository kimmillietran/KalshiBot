import { describe, expect, it } from "vitest";
import { allocatePartialQty } from "./integerQty";
import { feeForCounterfactualLeg } from "./fees";
import { FROZEN_PARTIAL_POLICIES } from "./spec";
import { simulatePartialPolicyEpisode } from "./simulatePartial";
import type { PathQuote } from "../actualManualTradePathChar/pathMetrics";

function q(
  t: number,
  bid: number,
  ask: number,
  bidSz = 100,
  askSz = 100,
  fail = false,
): PathQuote {
  return {
    timestampMs: t,
    yesBidCents: bid,
    yesAskCents: ask,
    yesBidSize: bidSz,
    yesAskSize: askSz,
    failClosed: fail,
  };
}

function policy(id: "PP1" | "PP2" | "PP4" | "B1" | "B0") {
  return FROZEN_PARTIAL_POLICIES.find((p) => p.id === id)!;
}

describe("allocatePartialQty", () => {
  it("qty 5 @ 50% → sell 2 retain 3", () => {
    const a = allocatePartialQty(5, 0.5);
    expect(a).toMatchObject({
      sellQty: 2,
      retainQty: 3,
      fallbackFullLiquidation: false,
    });
  });

  it("qty 5 @ 75% → sell 3 retain 2", () => {
    const a = allocatePartialQty(5, 0.75);
    expect(a).toMatchObject({
      sellQty: 3,
      retainQty: 2,
      fallbackFullLiquidation: false,
    });
  });

  it("qty 1 cannot partial — fallback full", () => {
    const a = allocatePartialQty(1, 0.5);
    expect(a.fallbackFullLiquidation).toBe(true);
    expect(a.sellQty).toBe(1);
    expect(a.retainQty).toBe(0);
  });

  it("always keeps ≥1 on each leg when qty≥2", () => {
    for (const qty of [2, 3, 4, 5, 10]) {
      for (const f of [0.5, 0.75] as const) {
        const a = allocatePartialQty(qty, f);
        expect(a.sellQty).toBeGreaterThanOrEqual(1);
        expect(a.retainQty).toBeGreaterThanOrEqual(1);
        expect(a.sellQty + a.retainQty).toBe(qty);
      }
    }
  });
});

describe("fee allocation", () => {
  it("legs sum to observed when fully liquidated", () => {
    const a = feeForCounterfactualLeg({
      observedFeesDollars: 1.0,
      legQty: 2,
      entryQty: 5,
    });
    const b = feeForCounterfactualLeg({
      observedFeesDollars: 1.0,
      legQty: 3,
      entryQty: 5,
      priorAllocatedFeesDollars: a.feesDollars,
      isFinalLiquidation: true,
    });
    expect(a.feesDollars + b.feesDollars).toBe(1.0);
    expect(a.source).toBe("modeled_split_roundtrip");
  });

  it("final residual absorbs float rounding", () => {
    const a = feeForCounterfactualLeg({
      observedFeesDollars: 0.1,
      legQty: 2,
      entryQty: 5,
    });
    const b = feeForCounterfactualLeg({
      observedFeesDollars: 0.1,
      legQty: 3,
      entryQty: 5,
      priorAllocatedFeesDollars: a.feesDollars,
      isFinalLiquidation: true,
    });
    expect(a.feesDollars + b.feesDollars).toBe(0.1);
  });
});

describe("simulatePartialPolicyEpisode inventory", () => {
  const t0 = 1_000_000;

  it("PP1: partial then remainder target; no negative inventory", () => {
    // Entry 50¢ long. Bid reaches 55 (+5) then 60 (+10).
    const quotes = [
      q(t0 - 1000, 50, 51),
      q(t0 + 1000, 55, 56),
      q(t0 + 5000, 60, 61),
      q(t0 + 60_000, 60, 61),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e1",
      direction: "long",
      entryCents: 50,
      quantity: 5,
      openedAtMs: t0,
      closedAtMs: t0 + 30_000,
      closeMs: t0 + 60_000,
      actualExitCents: 52,
      observedFeesDollars: 0.1,
      quotes,
      policy: policy("PP1"),
      delayMs: 0,
    });
    expect(r.fallbackFullLiquidation).toBe(false);
    expect(r.sellQtyFirst).toBe(2);
    expect(r.retainQty).toBe(3);
    expect(r.firstPartialExecuted).toBe(true);
    expect(r.remainderTargetHit).toBe(true);
    expect(r.remainingQtyEnd).toBe(0);
    expect(r.exitActionCount).toBe(2);
    expect(r.legs.map((l) => l.qty)).toEqual([2, 3]);
    expect(r.netDollars).not.toBeNull();
  });

  it("stop before partial liquidates full qty", () => {
    const quotes = [
      q(t0 - 1000, 50, 51),
      q(t0 + 500, 40, 41), // −10 stop
      q(t0 + 60_000, 40, 41),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e2",
      direction: "long",
      entryCents: 50,
      quantity: 5,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 45,
      observedFeesDollars: 0.2,
      quotes,
      policy: policy("PP2"),
      delayMs: 0,
    });
    expect(r.outcome).toBe("stop");
    expect(r.legs).toHaveLength(1);
    expect(r.legs[0]!.qty).toBe(5);
    expect(r.remainingQtyEnd).toBe(0);
    expect(r.firstPartialExecuted).toBe(false);
  });

  it("qty 1 uses full fallback and stays in ITT", () => {
    const quotes = [
      q(t0 - 1000, 50, 51),
      q(t0 + 1000, 55, 56),
      q(t0 + 60_000, 55, 56),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e3",
      direction: "long",
      entryCents: 50,
      quantity: 1,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 54,
      observedFeesDollars: 0.05,
      quotes,
      policy: policy("PP1"),
      delayMs: 0,
    });
    expect(r.fallbackFullLiquidation).toBe(true);
    expect(r.outcome).toBe("fallback_full");
    expect(r.remainingQtyEnd).toBe(0);
  });

  it("insufficient depth does not invent a fill", () => {
    const quotes = [
      q(t0 - 1000, 50, 51, 1, 1),
      q(t0 + 1000, 55, 56, 1, 1), // depth 1 < sell 2
      q(t0 + 60_000, 55, 56, 1, 1),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e4",
      direction: "long",
      entryCents: 50,
      quantity: 5,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 50,
      observedFeesDollars: 0.1,
      quotes,
      policy: policy("PP1"),
      delayMs: 0,
    });
    expect(r.outcome).toBe("insufficient_depth");
    expect(r.remainingQtyEnd).toBe(5);
    expect(r.netDollars).toBeNull();
    expect(r.firstPartialExecuted).toBe(false);
  });

  it("partial fill then insufficient remainder leaves partial P&L unresolved overall", () => {
    const quotes = [
      q(t0 - 1000, 50, 51, 100, 100),
      q(t0 + 1000, 55, 56, 100, 100), // first partial ok
      q(t0 + 5000, 60, 61, 1, 1), // remainder target but depth 1 < retain 3
      q(t0 + 60_000, 60, 61, 1, 1),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e4b",
      direction: "long",
      entryCents: 50,
      quantity: 5,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 50,
      observedFeesDollars: 0.1,
      quotes,
      policy: policy("PP1"),
      delayMs: 0,
    });
    expect(r.firstPartialExecuted).toBe(true);
    expect(r.outcome).toBe("insufficient_depth");
    expect(r.remainingQtyEnd).toBe(3);
    expect(r.netDollars).toBeNull();
  });

  it("PP2 tightens stop to entry only after partial fills", () => {
    // Hit +5 partial, then bid drops to entry (50) — remainder stop at 0.
    const quotes = [
      q(t0 - 1000, 50, 51),
      q(t0 + 1000, 55, 56),
      q(t0 + 3000, 50, 51),
      q(t0 + 60_000, 50, 51),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e5",
      direction: "long",
      entryCents: 50,
      quantity: 5,
      openedAtMs: t0,
      closedAtMs: t0 + 20_000,
      closeMs: t0 + 60_000,
      actualExitCents: 50,
      observedFeesDollars: 0.1,
      quotes,
      policy: policy("PP2"),
      delayMs: 0,
    });
    expect(r.firstPartialExecuted).toBe(true);
    expect(r.remainderStopHit).toBe(true);
    expect(r.stopAfterPartialCents).toBe(0);
    expect(r.legs[1]!.note).toMatch(/entry_price_stop_not_net_breakeven/);
  });

  it("B0 uses observed fees and actual exit", () => {
    const r = simulatePartialPolicyEpisode({
      episodeId: "e6",
      direction: "short",
      entryCents: 40,
      quantity: 4,
      openedAtMs: t0,
      closedAtMs: t0 + 5000,
      closeMs: t0 + 60_000,
      actualExitCents: 35,
      observedFeesDollars: 0.4,
      quotes: [q(t0, 34, 35)],
      policy: policy("B0"),
      delayMs: 250,
    });
    expect(r.outcome).toBe("actual");
    expect(r.feesTotal.source).toBe("observed");
    expect(r.feesTotal.feesDollars).toBeCloseTo(0.4);
  });

  it("delay>0 does not fill stop at trigger price", () => {
    const quotes = [
      q(t0 - 1000, 50, 51),
      q(t0 + 1000, 40, 41), // stop trigger
      q(t0 + 1250, 38, 39), // delayed executable worse
      q(t0 + 60_000, 38, 39),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e7",
      direction: "long",
      entryCents: 50,
      quantity: 5,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 40,
      observedFeesDollars: 0,
      quotes,
      policy: policy("B1"),
      delayMs: 250,
    });
    expect(r.outcome).toBe("stop");
    expect(r.legs[0]!.executionCents).toBe(38);
    expect(r.legs[0]!.triggerMarkCents).toBe(-10);
  });

  it("does not reuse same displayed liquidity for two legs", () => {
    // Mark already past +5 and +10; depth 40 < 25+25.
    const quotes = [
      q(t0 - 1000, 50, 51, 40, 40),
      q(t0 + 1000, 62, 63, 40, 40),
      q(t0 + 2000, 62, 63, 30, 30), // fresh book for remainder
      q(t0 + 60_000, 62, 63, 30, 30),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e8",
      direction: "long",
      entryCents: 50,
      quantity: 50,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 55,
      observedFeesDollars: 0.5,
      quotes,
      policy: policy("PP1"),
      delayMs: 0,
    });
    expect(r.firstPartialExecuted).toBe(true);
    expect(r.sellQtyFirst).toBe(25);
    expect(r.retainQty).toBe(25);
    expect(r.legs).toHaveLength(2);
    expect(r.legs[0]!.executionMs).toBe(t0 + 1000);
    // Remainder cannot fill on the same 40-lot book after 25 consumed.
    expect(r.legs[1]!.executionMs).toBe(t0 + 2000);
    expect(r.remainingQtyEnd).toBe(0);
    expect(r.feesTotal.feesDollars).toBe(0.5);
  });

  it("allows same-quote dual fill only when residual depth covers remainder", () => {
    const quotes = [
      q(t0 - 1000, 50, 51, 100, 100),
      q(t0 + 1000, 62, 63, 100, 100),
      q(t0 + 60_000, 62, 63, 100, 100),
    ];
    const r = simulatePartialPolicyEpisode({
      episodeId: "e9",
      direction: "long",
      entryCents: 50,
      quantity: 50,
      openedAtMs: t0,
      closedAtMs: t0 + 10_000,
      closeMs: t0 + 60_000,
      actualExitCents: 55,
      observedFeesDollars: 0.4,
      quotes,
      policy: policy("PP1"),
      delayMs: 0,
    });
    expect(r.legs[0]!.executionMs).toBe(t0 + 1000);
    expect(r.legs[1]!.executionMs).toBe(t0 + 1000);
    expect(r.feesTotal.feesDollars).toBe(0.4);
    expect(r.remainingQtyEnd).toBe(0);
  });

  it("B0 short trigger mark is direction-aligned", () => {
    const r = simulatePartialPolicyEpisode({
      episodeId: "e10",
      direction: "short",
      entryCents: 40,
      quantity: 2,
      openedAtMs: t0,
      closedAtMs: t0 + 1000,
      closeMs: t0 + 60_000,
      actualExitCents: 30,
      observedFeesDollars: 0.1,
      quotes: [q(t0, 29, 30)],
      policy: policy("B0"),
      delayMs: 0,
    });
    expect(r.legs[0]!.triggerMarkCents).toBe(10);
  });
});
