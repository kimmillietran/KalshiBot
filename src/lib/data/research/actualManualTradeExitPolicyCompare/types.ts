import type { PolicyId } from "./spec";

export type Direction = "long" | "short";

export type PathQuote = {
  timestampMs: number;
  yesBidCents: number;
  yesAskCents: number;
  yesBidSize: number;
  yesAskSize: number;
  failClosed: boolean;
};

export type OutcomeKind =
  | "actual"
  | "target"
  | "stop"
  | "terminal_liq"
  | "passive_fill"
  | "time_stop_overlay"
  | "insufficient_depth"
  | "ambiguous_equal_ts"
  | "unresolved"
  | "structurally_unreachable";

export type FeeModel = {
  /** Dollars charged in this simulation. */
  feesDollars: number;
  /** observed | modeled_split_roundtrip | unknown_zero */
  source: "observed" | "modeled_split_roundtrip" | "unknown_zero";
};

export type PolicyEpisodeResult = {
  episodeId: string;
  policyId: PolicyId;
  delayMs: number;
  direction: Direction;
  entryCents: number;
  quantity: number;
  triggerMs: number | null;
  triggerKind: OutcomeKind | null;
  /** Price that fired the rule (mark vs entry), before delay. */
  triggerMarkCents: number | null;
  executionMs: number | null;
  /** Side-aligned executable exit price in cents. */
  executionCents: number | null;
  depthFeasible: boolean | null;
  outcome: OutcomeKind;
  grossDollars: number | null;
  netDollars: number | null;
  centsPerContract: number | null;
  fees: FeeModel;
  holdingMs: number | null;
  note: string | null;
};

export type AggregateSlice = {
  label: string;
  nEligible: number;
  nResolved: number;
  nUnresolved: number;
  nTarget: number;
  nStop: number;
  nTerminal: number;
  nInsufficientDepth: number;
  nAmbiguous: number;
  sumNetResolved: number | null;
  meanNetResolved: number | null;
  medianNetResolved: number | null;
  winRateResolved: number | null;
  avgWinner: number | null;
  avgLoser: number | null;
  profitFactor: number | null;
  meanCentsPerContract: number | null;
  maxLoss: number | null;
  meanHoldingMs: number | null;
  sumFees: number | null;
  /** Paired vs P0 on intersection of resolved pairs. */
  pairedMeanDeltaVsActual: number | null;
  pairedN: number;
  /** Bounds: unresolved replaced with actual P0 net (when available). */
  meanNetBoundUsingActualForUnresolved: number | null;
};
