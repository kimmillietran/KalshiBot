import type { EarlyBailDelayMs, EarlyBailPolicyId } from "./spec";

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

export type LandmarkOpp = {
  marketTicker: string;
  utcDayKey: string;
  side: "YES" | "NO";
  observationTimestampMs: number;
  closeTimeMs: number;
  referenceAskCents: number;
  landmarkTimestampMs: number;
  landmarkBidCents: number;
  timeToPlus5Ms: number;
  remainingTteMs: number;
  updatedEfficiency15: number | null;
  settlementResult: "yes" | "no" | null;
};

export type AdverseEvent = {
  kind: "a5" | "peak_minus_10" | "return_to_entry";
  timestampMs: number | null;
  crossingBidCents: number | null;
  censored: boolean;
  censorReason: "horizon" | "close" | "fail-closed" | "none";
};

export type LiquidityComponentHit = {
  fired: boolean;
  timestampMs: number | null;
  bidCents: number | null;
  bidSize: number | null;
  spreadCents: number | null;
};

export type LiquidityWarningResult = {
  wLiq: LiquidityComponentHit;
  wDepth: LiquidityComponentHit;
  wSpread: LiquidityComponentHit;
  /** Which component timestamp is earlier; both if same print. */
  firstComponent: "depth" | "spread" | "both" | "neither";
  /** Persist ≥1s diagnostic (separate from primary instantaneous). */
  wLiqPersist1s: LiquidityComponentHit & {
    observable: boolean;
    reason: string;
  };
};

export type BtcTemporalClass =
  | "no-completed-candle-before-adverse"
  | "candle-but-no-warning"
  | "warning-before-adverse"
  | "warning-at-or-after-adverse"
  | "missing-invalid-btc"
  | "no-adverse-in-horizon";

export type BtcWarningResult = {
  sepAtLandmark: number | null;
  nextCompletedCandleCloseTimeMs: number | null;
  warningTimestampMs: number | null;
  warningSep: number | null;
  temporalClass: BtcTemporalClass;
  msLandmarkToNextCandle: number | null;
};

export type LandmarkDiagnostics = {
  marketTicker: string;
  utcDayKey: string;
  landmarkBidCents: number;
  landmarkBidSize: number;
  landmarkSpreadCents: number;
  adverseA5: AdverseEvent;
  adversePeak10: AdverseEvent;
  adverseReturnEntry: AdverseEvent;
  liquidity: LiquidityWarningResult;
  btc: BtcWarningResult;
  continuingWinnerWithinH: boolean;
  warnIncidenceFirstSecond: {
    wLiq: boolean;
    wDepth: boolean;
    wSpread: boolean;
  };
  persistence: {
    depthRecoveredWithin1s: boolean | null;
    spreadRecoveredWithin1s: boolean | null;
    /** Continuous 1s hold of W_liq condition when measurable. */
    liqPersisted1s: boolean | null;
  };
  postWarnBids: {
    atWarn: number | null;
    after1s: number | null;
    after3s: number | null;
    after5s: number | null;
  };
};

export type PolicyOutcome = {
  marketTicker: string;
  utcDayKey: string;
  policyId: EarlyBailPolicyId;
  delayMs: EarlyBailDelayMs;
  decisionTimestampMs: number;
  decisionKind: string;
  intendedExecTimestampMs: number;
  execTimestampMs: number | null;
  entryPriceCents: number;
  entryFeeCents: number;
  exitPriceCents: number | null;
  exitFeeCents: number;
  completedNetPnlCents: number | null;
  allEntryLowerBoundNetCents: number;
  allEntryUpperBoundNetCents: number;
  fillStatus:
    | "filled"
    | "horizon-terminal"
    | "unresolved-no-fill"
    | "unresolved-fail-closed"
    | "unresolved-unobservable";
  holdMsFromLandmark: number | null;
};

export type PairedRow = {
  marketTicker: string;
  utcDayKey: string;
  delayMs: EarlyBailDelayMs;
  policyId: EarlyBailPolicyId;
  liquidateNetCents: number | null;
  policyNetCents: number | null;
  incrementalVsLiquidateCents: number | null;
  bothCompleted: boolean;
  decisionKind: string;
};
