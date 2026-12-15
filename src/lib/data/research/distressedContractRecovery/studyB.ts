/**
 * Study B — Bounded averaging down on actual manual positions (hermetic core).
 * Trigger: held-side bid first ≤ 2¢ while position still open.
 */

import { classifyRemainingTime } from "./bands";
import { computeDistressedTakerFeeCents } from "./fees";
import {
  asOfDistressedQuote,
  quotesForWindow,
  sideAskCents,
  sideAskSize,
  sideBidCents,
  sideBidSize,
  type ContractSide,
  type DistressedQuote,
} from "./quotes";
import {
  STUDY_B_ARMS,
  STUDY_B_DISTRESS_BID_CENTS,
  type RemainingTimeBucketId,
  type StudyBArmId,
} from "./spec";
import {
  incrementalCapitalDollars,
  longBreakEvenExitCents,
  weightedAverageEntryCents,
} from "./subCent";

export type ManualPositionEpisode = {
  episodeId: string;
  marketTicker: string;
  side: ContractSide;
  /** long ⇒ YES, short ⇒ NO — side field is the held contract side. */
  originalQty: number;
  originalAvgEntryCents: number;
  openedAtMs: number;
  closedAtMs: number;
  actualExitCents: number;
  observedFeesDollars: number;
  observedNetDollars: number;
  multiEntryHistorical: boolean;
  utcDay: string;
};

export type DistressTrigger = {
  episodeId: string;
  triggerMs: number;
  bidCents: number;
  remainingMs: number;
  remainingBucket: RemainingTimeBucketId;
  askCents: number | null;
  askSize: number | null;
};

export type StudyBArmResult = {
  armId: StudyBArmId;
  addQty: number;
  addFilled: boolean;
  addAskCents: number | null;
  addEntryFeeCents: number;
  incrementalCapitalDollars: number;
  avgEntryCents: number;
  breakEvenExitCents: number;
  originalNetDollars: number;
  addNetDollars: number | null;
  combinedNetDollars: number;
  pairedDeltaVsB0: number;
  combinedDepthFeasibleAtExit: boolean | null;
  worthlessAdd: boolean;
  note: string | null;
};

function hasDepth(size: number | null, qty: number): boolean {
  return size !== null && Number.isFinite(size) && size + 1e-9 >= qty;
}

/**
 * First time held-side bid ≤ distress threshold while episode still open.
 */
export function findDistressTrigger(input: {
  episode: ManualPositionEpisode;
  quotes: readonly DistressedQuote[];
  closeMs: number;
}): DistressTrigger | null {
  const window = quotesForWindow({
    quotes: input.quotes,
    startMs: input.episode.openedAtMs,
    endMs: Math.min(input.episode.closedAtMs, input.closeMs),
  });
  for (const q of window) {
    if (q.timestampMs < input.episode.openedAtMs) continue;
    if (q.timestampMs > input.episode.closedAtMs) break;
    if (q.failClosed) continue;
    const bid = sideBidCents(input.episode.side, q);
    if (bid === null || bid > STUDY_B_DISTRESS_BID_CENTS) continue;
    const ask = sideAskCents(input.episode.side, q);
    const askSize = sideAskSize(input.episode.side, q);
    const remainingMs = input.closeMs - q.timestampMs;
    const remainingBucket = classifyRemainingTime(remainingMs);
    if (remainingBucket === null) continue;
    return {
      episodeId: input.episode.episodeId,
      triggerMs: q.timestampMs,
      bidCents: bid,
      remainingMs,
      remainingBucket,
      askCents: ask,
      askSize,
    };
  }
  return null;
}

function simulateAddFill(input: {
  side: ContractSide;
  triggerMs: number;
  delayMs: number;
  addQty: number;
  closedAtMs: number;
  quotes: readonly DistressedQuote[];
}): {
  filled: boolean;
  askCents: number | null;
  feeCents: number;
  note: string | null;
} {
  if (input.addQty <= 0) {
    return { filled: false, askCents: null, feeCents: 0, note: "no_add" };
  }
  const execMs = input.triggerMs + input.delayMs;
  if (execMs > input.closedAtMs) {
    return {
      filled: false,
      askCents: null,
      feeCents: 0,
      note: "add_after_original_exit",
    };
  }
  const q = asOfDistressedQuote(input.quotes, execMs);
  if (!q || q.failClosed) {
    return {
      filled: false,
      askCents: null,
      feeCents: 0,
      note: "fail_closed_or_missing_book",
    };
  }
  const ask = sideAskCents(input.side, q);
  const askSize = sideAskSize(input.side, q);
  if (ask === null) {
    return { filled: false, askCents: null, feeCents: 0, note: "no_ask" };
  }
  if (!hasDepth(askSize, input.addQty)) {
    return {
      filled: false,
      askCents: ask,
      feeCents: 0,
      note: "insufficient_ask_depth",
    };
  }
  const feeCents = computeDistressedTakerFeeCents({
    quantity: input.addQty,
    priceCents: ask,
  });
  return { filled: true, askCents: ask, feeCents, note: null };
}

function addLegNetDollars(input: {
  side: ContractSide;
  addQty: number;
  addAskCents: number;
  addEntryFeeCents: number;
  exitCents: number;
  exitFeeCents: number;
}): number {
  // Side held: payout/exit vs ask. For binary, exit mark is side bid cents.
  const grossCents = (input.exitCents - input.addAskCents) * input.addQty;
  return (grossCents - input.addEntryFeeCents - input.exitFeeCents) / 100;
}

export function evaluateStudyBEpisode(input: {
  episode: ManualPositionEpisode;
  trigger: DistressTrigger;
  quotes: readonly DistressedQuote[];
  delayMs: number;
  /** Settlement win on held side — used for worthless-add flag when exit is settlement-like. */
  settlementWin: boolean | null;
}): StudyBArmResult[] {
  const b0Net = input.episode.observedNetDollars;
  const results: StudyBArmResult[] = [];

  for (const arm of STUDY_B_ARMS) {
    const fill = simulateAddFill({
      side: input.episode.side,
      triggerMs: input.trigger.triggerMs,
      delayMs: input.delayMs,
      addQty: arm.addQty,
      closedAtMs: input.episode.closedAtMs,
      quotes: input.quotes,
    });

    if (arm.id === "B0") {
      results.push({
        armId: arm.id,
        addQty: 0,
        addFilled: false,
        addAskCents: null,
        addEntryFeeCents: 0,
        incrementalCapitalDollars: 0,
        avgEntryCents: input.episode.originalAvgEntryCents,
        breakEvenExitCents: longBreakEvenExitCents({
          avgEntryCents: input.episode.originalAvgEntryCents,
          quantity: input.episode.originalQty,
          entryFeeCentsTotal: 0,
        }),
        originalNetDollars: b0Net,
        addNetDollars: 0,
        combinedNetDollars: b0Net,
        pairedDeltaVsB0: 0,
        combinedDepthFeasibleAtExit: true,
        worthlessAdd: false,
        note: "baseline",
      });
      continue;
    }

    if (!fill.filled || fill.askCents === null) {
      results.push({
        armId: arm.id,
        addQty: arm.addQty,
        addFilled: false,
        addAskCents: fill.askCents,
        addEntryFeeCents: 0,
        incrementalCapitalDollars: 0,
        avgEntryCents: input.episode.originalAvgEntryCents,
        breakEvenExitCents: longBreakEvenExitCents({
          avgEntryCents: input.episode.originalAvgEntryCents,
          quantity: input.episode.originalQty,
          entryFeeCentsTotal: 0,
        }),
        originalNetDollars: b0Net,
        addNetDollars: null,
        combinedNetDollars: b0Net,
        pairedDeltaVsB0: 0,
        combinedDepthFeasibleAtExit: null,
        worthlessAdd: false,
        note: fill.note,
      });
      continue;
    }

    const avgEntryCents = weightedAverageEntryCents([
      {
        priceCents: input.episode.originalAvgEntryCents,
        quantity: input.episode.originalQty,
      },
      { priceCents: fill.askCents, quantity: arm.addQty },
    ]);
    const totalQty = input.episode.originalQty + arm.addQty;
    const breakEven = longBreakEvenExitCents({
      avgEntryCents,
      quantity: totalQty,
      entryFeeCentsTotal: fill.feeCents,
    });
    const capital = incrementalCapitalDollars({
      addQty: arm.addQty,
      askCents: fill.askCents,
      entryFeeCents: fill.feeCents,
    });

    // Same exit timing as original; delay-aware bid at closedAtMs (actual exit instant).
    const exitQ = asOfDistressedQuote(input.quotes, input.episode.closedAtMs);
    let addNet: number | null = null;
    let combinedDepth: boolean | null = null;
    let note: string | null = fill.note;
    let worthlessAdd = false;

    if (!exitQ || exitQ.failClosed) {
      // Fall back to observed actual exit cents for the add mark (same timing).
      const exitFee = computeDistressedTakerFeeCents({
        quantity: arm.addQty,
        priceCents: input.episode.actualExitCents,
      });
      addNet = addLegNetDollars({
        side: input.episode.side,
        addQty: arm.addQty,
        addAskCents: fill.askCents,
        addEntryFeeCents: fill.feeCents,
        exitCents: input.episode.actualExitCents,
        exitFeeCents: exitFee,
      });
      combinedDepth = null;
      note = "exit_mark_from_observed_actual_exit_cents";
    } else {
      const exitBid = sideBidCents(input.episode.side, exitQ);
      const exitBidSize = sideBidSize(input.episode.side, exitQ);
      combinedDepth = hasDepth(exitBidSize, totalQty);
      const addDepthOk = hasDepth(exitBidSize, arm.addQty);
      if (exitBid === null || !addDepthOk) {
        addNet = null;
        note = "add_exit_insufficient_depth_or_no_bid";
      } else {
        const exitFee = computeDistressedTakerFeeCents({
          quantity: arm.addQty,
          priceCents: exitBid,
        });
        addNet = addLegNetDollars({
          side: input.episode.side,
          addQty: arm.addQty,
          addAskCents: fill.askCents,
          addEntryFeeCents: fill.feeCents,
          exitCents: exitBid,
          exitFeeCents: exitFee,
        });
      }
    }

    if (
      addNet !== null
      && input.settlementWin === false
      && input.episode.actualExitCents <= 0 + 1e-9
    ) {
      worthlessAdd = true;
    }

    const combined = b0Net + (addNet ?? 0);
    results.push({
      armId: arm.id,
      addQty: arm.addQty,
      addFilled: true,
      addAskCents: fill.askCents,
      addEntryFeeCents: fill.feeCents,
      incrementalCapitalDollars: capital,
      avgEntryCents,
      breakEvenExitCents: breakEven,
      originalNetDollars: b0Net,
      addNetDollars: addNet,
      combinedNetDollars: combined,
      pairedDeltaVsB0: combined - b0Net,
      combinedDepthFeasibleAtExit: combinedDepth,
      worthlessAdd,
      note,
    });
  }

  return results;
}
