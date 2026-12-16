import { describe, expect, it } from "vitest";
import type { PathQuote } from "../actualManualTradePathChar/pathMetrics";
import {
  CONTROL_STRIDE_MS,
  DISCRETIONARY_ENTRY_STUDY_ID,
  MATCH_SEED,
  acquisitionAskCents,
  actualFillVsAskCents,
  attemptEntry,
  buildLookbacks,
  classifyInterpretation,
  evaluateDataGate,
  evaluateStudyAEpisode,
  favorableSettlement,
  isForbiddenHoldoutUtcDay,
  leaveOneDayOutMeans,
  matchTreatedToControls,
  settlementNetCentsPerContract,
  seededShuffle,
} from "./index";

function q(
  t: number,
  bid: number,
  ask: number,
  bidSz = 10,
  askSz = 10,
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

describe("discretionaryEntryDiagnostic frozen constants", () => {
  it("uses the frozen study id", () => {
    expect(DISCRETIONARY_ENTRY_STUDY_ID).toBe(
      "discretionary-entry-diagnostic-v0",
    );
  });

  it("freezes the Study B control grid stride", () => {
    expect(CONTROL_STRIDE_MS).toBe(15_000);
  });

  it("fences November holdout UTC days", () => {
    expect(isForbiddenHoldoutUtcDay("2026-11-23")).toBe(true);
    expect(isForbiddenHoldoutUtcDay("2026-12-08")).toBe(false);
    const gate = evaluateDataGate({
      utcDaysTouched: ["2026-12-08", "2026-11-21"],
      parquetPaths: ["bbo-KXBTC15M-2026-12-08.parquet"],
    });
    expect(gate.ok).toBe(false);
    expect(gate.reasons.some((r) => r.includes("2026-11-21"))).toBe(true);
  });
});

describe("acquisition / maker gap", () => {
  it("uses ask for long and bid for short aggressive acquisition", () => {
    const quote = q(1000, 40, 42);
    expect(acquisitionAskCents("long", quote)).toBe(42);
    expect(acquisitionAskCents("short", quote)).toBe(40);
  });

  it("reports maker gap without treating it as skill", () => {
    const quotes = [q(1000, 50, 52)];
    // Long filled at 51 vs ask 52 → −1 (better than ask).
    expect(
      actualFillVsAskCents({
        direction: "long",
        actualFillCents: 51,
        entryMs: 1000,
        quotes,
      }),
    ).toBe(-1);
    // Short filled at 51 vs bid 50 → +1 (better than bid).
    expect(
      actualFillVsAskCents({
        direction: "short",
        actualFillCents: 51,
        entryMs: 1000,
        quotes,
      }),
    ).toBe(1);
  });
});

describe("Study A timing + delayed entry", () => {
  it("builds lookbacks and delayed fills without cherry-picking", () => {
    const t0 = 1_000_000;
    const quotes: PathQuote[] = [
      q(t0 - 60_000, 48, 50),
      q(t0 - 30_000, 49, 51),
      q(t0 - 15_000, 50, 52),
      q(t0 - 5_000, 51, 53),
      q(t0, 52, 54),
      q(t0 + 5_000, 55, 57),
      q(t0 + 15_000, 60, 62, 10, 10),
      q(t0 + 30_000, 58, 60),
      q(t0 + 120_000, 40, 42),
    ];
    const closeMs = t0 + 200_000;

    const lookbacks = buildLookbacks({
      direction: "long",
      entryMs: t0,
      entryAskCents: 54,
      lookbackMs: [5_000, 15_000, 30_000, 60_000],
      quotes,
    });
    expect(lookbacks).toHaveLength(4);
    expect(lookbacks[0]?.askCents).toBe(53);

    const missDepth = attemptEntry({
      direction: "long",
      qty: 1,
      decisionMs: t0 + 5_000,
      closeMs,
      quotes: [q(t0 + 5_000, 55, 57, 10, 0)],
    });
    expect(missDepth.fillKind).toBe("miss_depth");

    const episode = evaluateStudyAEpisode({
      episodeId: "ep1",
      direction: "long",
      marketTicker: "KXBTC15M-26DEC081200-50",
      tradingDateEt: "2026-12-08",
      openedAtMs: t0,
      closeMs,
      actualEntryCents: 54,
      actualQty: 5,
      actualNetDollars: -1,
      actualFeesDollars: 0.02,
      quotes,
      yesSettled: true,
    });
    expect(episode.delayedEntries).toHaveLength(4);
    expect(episode.delayedEntries.map((d) => d.delayMs)).toEqual([
      0, 5_000, 15_000, 30_000,
    ]);
    // All delays attempted — no best-timestamp selection in the API.
    expect(episode.delayedEntries.every((d) => d.fillKind !== undefined)).toBe(
      true,
    );
  });
});

describe("Study B matching", () => {
  it("is deterministic, respects calipers, and excludes self-matches", () => {
    const treated = [
      {
        episodeId: "T1",
        askCents: 40,
        remainingMs: 300_000,
        spreadCents: 2,
        askSize: 5,
        side: "long" as const,
        tradingDateEt: "2026-12-08",
        marketTicker: "TICK-A",
        entryMs: 1_000_000,
      },
    ];
    const controls = [
      {
        candidateId: "self",
        askCents: 40,
        remainingMs: 300_000,
        spreadCents: 2,
        askSize: 5,
        side: "long" as const,
        tradingDateEt: "2026-12-08",
        marketTicker: "TICK-A",
        entryMs: 1_000_500, // within 1s self exclusion
      },
      {
        candidateId: "far_price",
        askCents: 50,
        remainingMs: 300_000,
        spreadCents: 2,
        askSize: 5,
        side: "long" as const,
        tradingDateEt: "2026-12-08",
        marketTicker: "TICK-B",
        entryMs: 2_000_000,
      },
      {
        candidateId: "good",
        askCents: 41,
        remainingMs: 310_000,
        spreadCents: 2,
        askSize: 4,
        side: "long" as const,
        tradingDateEt: "2026-12-08",
        marketTicker: "TICK-B",
        entryMs: 2_000_000,
      },
    ];

    const a = matchTreatedToControls({ treated, controls, seed: MATCH_SEED });
    const b = matchTreatedToControls({ treated, controls, seed: MATCH_SEED });
    expect(a.pairs).toEqual(b.pairs);
    expect(a.nMatched).toBe(1);
    expect(a.pairs[0]?.controlCandidateId).toBe("good");
  });

  it("seeded shuffle is stable for a fixed seed", () => {
    const items = [1, 2, 3, 4, 5];
    expect(seededShuffle(items, MATCH_SEED)).toEqual(
      seededShuffle(items, MATCH_SEED),
    );
  });
});

describe("Study C directional", () => {
  it("normalizes YES/NO settlement favorability", () => {
    expect(
      favorableSettlement({ direction: "long", yesSettled: true }),
    ).toBe(true);
    expect(
      favorableSettlement({ direction: "short", yesSettled: true }),
    ).toBe(false);
    expect(
      favorableSettlement({ direction: "short", yesSettled: false }),
    ).toBe(true);
  });

  it("computes fee-adjusted settlement EV", () => {
    const longWin = settlementNetCentsPerContract({
      direction: "long",
      entryAskCents: 40,
      yesSettled: true,
      entryFeeCents: 1,
    });
    expect(longWin).toBe(59);
    const shortWin = settlementNetCentsPerContract({
      direction: "short",
      entryAskCents: 40,
      yesSettled: false,
      entryFeeCents: 1,
    });
    expect(shortWin).toBe(39);
  });
});

describe("interpretation / LODO", () => {
  it("classifies absolute +EV as D and null entry skill as E", () => {
    const d = classifyInterpretation({
      timingPairedDeltaCpc: 1,
      timingLodoAllPositive: true,
      selectionPairedDeltaCpc: 2,
      selectionLodoAllPositive: true,
      absoluteEvCpc: 3,
      absoluteLodoAllPositive: true,
      directionalDeltaSettlementCpc: 1,
      directionalLodoAllPositive: true,
      nMatched: 40,
      nAbsolute: 40,
      nTiming: 40,
    });
    expect(d.primaryClass).toBe("D");
    expect(d.stopVsConfirm).toBe("one_confirmation_protocol");

    const e = classifyInterpretation({
      timingPairedDeltaCpc: -1,
      timingLodoAllPositive: false,
      selectionPairedDeltaCpc: -2,
      selectionLodoAllPositive: false,
      absoluteEvCpc: -5,
      absoluteLodoAllPositive: false,
      directionalDeltaSettlementCpc: -1,
      directionalLodoAllPositive: false,
      nMatched: 40,
      nAbsolute: 40,
      nTiming: 40,
    });
    expect(e.primaryClass).toBe("E");
    expect(e.stopVsConfirm).toBe("stop");
  });

  it("gates class D on absolute n and class A on timing n separately", () => {
    const notD = classifyInterpretation({
      timingPairedDeltaCpc: 1,
      timingLodoAllPositive: true,
      selectionPairedDeltaCpc: null,
      selectionLodoAllPositive: false,
      absoluteEvCpc: 3,
      absoluteLodoAllPositive: true,
      directionalDeltaSettlementCpc: null,
      directionalLodoAllPositive: false,
      nMatched: 40,
      nAbsolute: 10,
      nTiming: 40,
    });
    expect(notD.primaryClass).toBe("A");

    const notA = classifyInterpretation({
      timingPairedDeltaCpc: 1,
      timingLodoAllPositive: true,
      selectionPairedDeltaCpc: null,
      selectionLodoAllPositive: false,
      absoluteEvCpc: -1,
      absoluteLodoAllPositive: false,
      directionalDeltaSettlementCpc: null,
      directionalLodoAllPositive: false,
      nMatched: 40,
      nAbsolute: 40,
      nTiming: 10,
    });
    expect(notA.primaryClass).toBe("E");
  });

  it("leave-one-day-out means drop one day", () => {
    const rows = [
      { day: "a", value: 1 },
      { day: "a", value: 1 },
      { day: "b", value: 10 },
    ];
    const lodo = leaveOneDayOutMeans(rows);
    expect(lodo).toHaveLength(2);
    const leaveB = lodo.find((x) => x.leftOutDay === "b");
    expect(leaveB?.mean).toBe(1);
  });
});
