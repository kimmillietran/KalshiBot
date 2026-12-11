import type {
  ExecAwareDelayMs,
  ExecAwarePolicyId,
  ExecAwareQuantity,
} from "./spec";

export type PathPrint = {
  timestampMs: number;
  executableBidCents: number | null;
  spreadCents: number | null;
  bidSize: number;
  askSize: number;
  gap: boolean;
  chainBreak: boolean;
  failClosed: boolean;
};

export type LandmarkOpportunity = {
  marketTicker: string;
  utcDayKey: string;
  side: "YES" | "NO";
  observationTimestampMs: number;
  closeTimeMs: number;
  referenceAskCents: number;
  referenceBidCents: number;
  landmarkTimestampMs: number;
  landmarkBidCents: number;
  landmarkAskRefExcCents: number;
  timeToPlus5Ms: number;
  remainingTteMs: number;
  entryAskBandId: string;
  entryTteBandId: string;
  updatedEfficiency15: number | null;
  settlementResult: "yes" | "no" | null;
};

export type ExitTriggerKind =
  | "liquidate-at-landmark"
  | "favorable-target"
  | "giveback-stop"
  | "already-at-target"
  | "neither-hold-to-close"
  | "unobservable-ordering"
  | "fail-closed-path";

export type ExitFillStatus =
  | "filled"
  | "settled"
  | "unresolved-no-fill"
  | "unresolved-unobservable"
  | "unresolved-fail-closed";

export type PolicyOutcome = {
  marketTicker: string;
  utcDayKey: string;
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  triggerKind: ExitTriggerKind;
  landmarkTimestampMs: number;
  decisionTimestampMs: number;
  intendedExecTimestampMs: number;
  execTimestampMs: number | null;
  entryPriceCents: number;
  entryFeeCents: number;
  exitPriceCents: number | null;
  exitFeeCents: number;
  /** Per-contract fee-adjusted net from original entry ask. */
  completedNetPnlCents: number | null;
  allEntryLowerBoundNetCents: number;
  allEntryUpperBoundNetCents: number;
  unresolvedMarkToMarketNetCents: number | null;
  fillStatus: ExitFillStatus;
  crossingBidAtTriggerCents: number | null;
  realizedGivebackVsLandmarkCents: number | null;
  holdMsFromLandmark: number | null;
  targetFirst: boolean | null;
};

export type PairedIncremental = {
  marketTicker: string;
  utcDayKey: string;
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  liquidateNetCents: number | null;
  policyNetCents: number | null;
  incrementalNetCents: number | null;
  liquidateLowerBoundCents: number;
  liquidateUpperBoundCents: number;
  policyLowerBoundCents: number;
  policyUpperBoundCents: number;
  incrementalLowerBoundCents: number;
  incrementalUpperBoundCents: number;
  bothCompleted: boolean;
  liquidateFillStatus: ExitFillStatus;
  policyFillStatus: ExitFillStatus;
  triggerKind: ExitTriggerKind;
  targetFirst: boolean | null;
  realizedGivebackVsLandmarkCents: number | null;
  holdMsFromLandmark: number | null;
};

export type QuantileSummary = {
  n: number;
  mean: number | null;
  median: number | null;
  p10: number | null;
  p25: number | null;
  p75: number | null;
  p90: number | null;
  min: number | null;
  max: number | null;
};

export type PolicyAggregate = {
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  n: number;
  g: number;
  nCompletedPaired: number;
  nUnresolvedEither: number;
  meanIncrementalNetCents: number | null;
  medianIncrementalNetCents: number | null;
  meanPolicyNetCents: number | null;
  meanLiquidateNetCents: number | null;
  meanWinnerIncrementalCents: number | null;
  meanLoserIncrementalCents: number | null;
  nIncrementalWins: number;
  nIncrementalLosses: number;
  nIncrementalTies: number;
  pTargetFirst: number | null;
  givebackDistribution: QuantileSummary;
  incrementalDistribution: QuantileSummary;
  holdMsDistribution: QuantileSummary;
  dayClusteredMeanIncrementalCents: number | null;
  dayClusteredSeCents: number | null;
  dayClusteredCi95: { low: number; high: number } | null;
  dailyMeanIncrementalCents: Array<{ utcDayKey: string; n: number; mean: number }>;
  allEntryIncrementalLowerMeanCents: number | null;
  allEntryIncrementalUpperMeanCents: number | null;
  decisionClass: string;
  decisionNote: string;
};

export type StratumAggregate = {
  stratumId: string;
  group: string;
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  n: number;
  g: number;
  meanIncrementalNetCents: number | null;
  pTargetFirst: number | null;
  note: string;
};
