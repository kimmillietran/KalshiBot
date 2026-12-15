import type { PolicyId } from "./spec";
import type { FeeModel } from "./fees";
import type { Direction } from "../actualManualTradePathChar/pathMetrics";

export type { Direction };

export type OutcomeKind =
  | "actual"
  | "target"
  | "stop"
  | "partial_target"
  | "remainder_target"
  | "remainder_stop"
  | "terminal_liq"
  | "insufficient_depth"
  | "ambiguous_equal_ts"
  | "unresolved"
  | "structurally_unreachable"
  | "fallback_full";

export type LegResult = {
  leg: "full" | "first_partial" | "remainder" | "actual";
  triggerMs: number | null;
  triggerKind: OutcomeKind | null;
  triggerMarkCents: number | null;
  executionMs: number | null;
  executionCents: number | null;
  qty: number;
  depthFeasible: boolean | null;
  outcome: OutcomeKind;
  grossDollars: number | null;
  fees: FeeModel;
  note: string | null;
};

export type PolicyEpisodeResult = {
  episodeId: string;
  policyId: PolicyId;
  delayMs: number;
  direction: Direction;
  entryCents: number;
  entryQty: number;
  /** Allocation used (null for actual / non-partial). */
  sellQtyFirst: number | null;
  retainQty: number | null;
  realizedFirstFraction: number | null;
  fallbackFullLiquidation: boolean;
  stopAfterPartialCents: number | null;
  legs: LegResult[];
  remainingQtyEnd: number;
  outcome: OutcomeKind;
  grossDollars: number | null;
  netDollars: number | null;
  feesTotal: FeeModel;
  holdingMs: number | null;
  exitActionCount: number;
  firstPartialExecuted: boolean;
  remainderTargetHit: boolean;
  remainderStopHit: boolean;
  note: string | null;
};

export type AggregateSlice = {
  label: string;
  nEligible: number;
  nResolved: number;
  nUnresolved: number;
  nFallbackFull: number;
  nFirstPartial: number;
  nRemainderTarget: number;
  nRemainderStop: number;
  nTerminal: number;
  nInsufficientDepth: number;
  nAmbiguous: number;
  sumNetResolved: number | null;
  meanNetResolved: number | null;
  pairedMeanDeltaVsActual: number | null;
  pairedMeanDeltaVsB1: number | null;
  pairedMeanDeltaVsB2: number | null;
  pairedN: number;
  avgWinner: number | null;
  avgLoser: number | null;
  maxLoss: number | null;
  meanHoldingMs: number | null;
  sumFees: number | null;
  meanExitActions: number | null;
};
