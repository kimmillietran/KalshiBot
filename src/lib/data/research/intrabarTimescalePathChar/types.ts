import type { MinuteBar, TradeSide } from "@/lib/data/research/causalPathCharacterization/types";

export type { MinuteBar, TradeSide };

export type PathPrint = {
  timestampMs: number;
  adapterTimestampMs: number;
  exchangeTimestampMs: number | null;
  executableBidCents: number | null;
  sideAskCents: number | null;
  bidSize: number;
  askSize: number;
  spreadCents: number | null;
  chainBreak: boolean;
  failClosed: boolean;
};

export type OpportunityRow = {
  marketTicker: string;
  utcDayKey: string;
  observationTimestampMs: number;
  closeTimeMs: number;
  side: TradeSide;
  referenceAskCents: number;
  referenceBidCents: number;
  floorStrike: number;
  tteMs: number;
  btcCloseCompleted: number;
  completedSep: number | null;
  completedEr: number | null;
  completedAtr: number | null;
  completedEma9: number | null;
  completedEma21: number | null;
};

export type LandmarkRow = {
  marketTicker: string;
  utcDayKey: string;
  observationTimestampMs: number;
  landmarkTimestampMs: number;
  closeTimeMs: number;
  side: TradeSide;
  referenceAskCents: number;
  landmarkBidCents: number;
  landmarkAskCents: number;
  landmarkBidSize: number;
  landmarkSpreadCents: number;
  landmarkSepLive: number | null;
  landmarkAtrFrozen: number | null;
  tteAtLandmarkMs: number;
};

export type AdverseRow = {
  marketTicker: string;
  status: "a5" | "censored-horizon" | "censored-close" | "censored-fail-closed";
  a5TimestampMs: number | null;
  leadMsFromLandmark: number | null;
  continuingWinner: boolean | null;
};

export type LiquidityHit = {
  fired: boolean;
  timestampMs: number | null;
  bidCents: number | null;
  bidSize: number | null;
  spreadCents: number | null;
  observable?: boolean;
  reason?: string;
};

export type LiquidityWarnings = {
  wLiq: LiquidityHit;
  wDepth: LiquidityHit;
  wSpread: LiquidityHit;
  firstComponent: "depth" | "spread" | "both" | "neither";
  wLiqPersist1s: LiquidityHit;
};

export type BtcClockMark = {
  markOffsetMs: number;
  timestampMs: number;
  mid: number | null;
  efficiency15: number | null;
  efficiency30: number | null;
  momShort: number | null;
  momLong: number | null;
  momDeterioration: number | null;
  provisionalSep: number | null;
  provisionalEma9: number | null;
  provisionalEma21: number | null;
  sepDropFromLandmark: number | null;
  emaSepWarn: boolean;
};

export type DiscreteWarnEvent = {
  kind: "ema_sep_drop" | "w_liq" | "w_liq_persist_1s" | "completed_1m_sep_drop";
  timestampMs: number | null;
  fired: boolean;
  leadToA5Ms: number | null;
  precedesA5AfterDelay: Record<string, boolean | null>;
};

export type ContractStateSnapshot = {
  bidCents: number;
  distBelowLandmarkCents: number;
  bidChange1sCents: number | null;
  bidChange3sCents: number | null;
  tteMs: number;
  bidDistStratum: string;
  tteStratum: string;
};

export type MarketPathRow = {
  opportunity: OpportunityRow;
  landmark: LandmarkRow;
  adverse: AdverseRow;
  liquidity: LiquidityWarnings;
  btcMarks: BtcClockMark[];
  discreteWarns: DiscreteWarnEvent[];
  contractAtLandmark: ContractStateSnapshot;
  /** First clock mark where emaSepWarn fires (discrete event for lead times). */
  firstEmaSepWarnMs: number | null;
  shapeScores: {
    efficiency30At15s: number | null;
    momDeteriorationAt15s: number | null;
    pullbackThenRecovery: number | null;
    liqPersistFired: boolean;
    liqInstantOnly: boolean;
  };
};

export type CoinbaseMidPoint = {
  timestampMs: number;
  adapterTimestampMs: number;
  exchangeTimestampMs: number | null;
  mid: number;
  failClosed: boolean;
  chainBreak: boolean;
};

/** Compact day series: last mid per UTC second + completed 1m bars. */
export type CoinbaseDaySeries = {
  utcDayKey: string;
  /** epochSec → last mid in that second (adapter clock). */
  midBySec: Map<number, number>;
  bars: MinuteBar[];
  minTimestampMs: number;
  maxTimestampMs: number;
};

export type FunnelCounts = {
  marketsScanned: number;
  missingFloorStrike: number;
  missingQuotes: number;
  noEligibleOpportunity: number;
  insufficientBtcWarmup: number;
  opportunities: number;
  landmarkReached: number;
  a5: number;
  censoredHorizon: number;
  censoredClose: number;
  censoredFailClosed: number;
  continuingWinners: number;
};

export type AlignShiftResult = {
  shiftMs: number;
  emaSepWarnHitGivenA5: number | null;
  emaSepWarnFpContinuing: number | null;
  timingSensitive: boolean;
};
