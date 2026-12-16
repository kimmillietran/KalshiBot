import { FROZEN_POLICIES } from "../actualManualTradeExitPolicyCompare/spec";
import { simulatePolicyEpisode } from "../actualManualTradeExitPolicyCompare/simulateExit";
import type { Direction, PathQuote } from "../actualManualTradePathChar/pathMetrics";
import { FROZEN_P3 } from "./spec";
import { modeledRoundTripFeeDollars } from "./fees";

const P3 = FROZEN_POLICIES.find((p) => p.id === "P3")!;

export type P3SimResult = {
  outcome: string;
  netDollars: number | null;
  centsPerContract: number | null;
  executionCents: number | null;
  executionMs: number | null;
  note: string | null;
};

/**
 * Run frozen P3 on a hypothetical (or actual) entry.
 * Uses #150 simulatePolicyEpisode unchanged.
 */
export function simulateFrozenP3(input: {
  episodeId: string;
  direction: Direction;
  entryCents: number;
  quantity: number;
  openedAtMs: number;
  closeMs: number;
  quotes: readonly PathQuote[];
  delayMs?: number;
  observedFeesDollars?: number;
}): P3SimResult {
  const delayMs = input.delayMs ?? FROZEN_P3.primaryDelayMs;
  // Placeholder actual exit unused for P3 target_stop path.
  const dummyExit = input.entryCents;
  const observed =
    input.observedFeesDollars
    ?? modeledRoundTripFeeDollars({
      entryCents: input.entryCents,
      exitCents: input.entryCents,
      quantity: input.quantity,
    });

  const result = simulatePolicyEpisode({
    episodeId: input.episodeId,
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: input.quantity,
    openedAtMs: input.openedAtMs,
    closedAtMs: input.closeMs,
    closeMs: input.closeMs,
    actualExitCents: dummyExit,
    observedFeesDollars: observed,
    observedNetDollars: 0,
    quotes: input.quotes,
    policy: P3,
    delayMs,
  });

  return {
    outcome: result.outcome,
    netDollars: result.netDollars,
    centsPerContract: result.centsPerContract,
    executionCents: result.executionCents,
    executionMs: result.executionMs,
    note: result.note,
  };
}
