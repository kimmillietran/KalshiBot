import type {
  DecisionClass,
  F1SignedClass,
  F2Bucket,
  F4Bucket,
  F5Bucket,
  F6Bucket,
  FirstPassageStatus,
} from "./spec";

export type MinuteBar = {
  openTimeMs: number;
  closeTimeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

export type TradeSide = "YES" | "NO";

export type ContinuousFeatures = {
  signedTrendSep: number | null;
  efficiency15: number | null;
  volLevel: number | null;
  volChange: number | null;
  pullbackDepth: number | null;
  spreadCents: number;
  minBookSize: number;
  ema9: number | null;
  ema21: number | null;
  atr14: number | null;
  tteMs: number;
  yesMid: number;
  atrBuffer: number | null;
  referenceAskCents: number;
  referenceBidCents: number;
  floorStrike: number;
  btcClose: number | null;
};

export type FeatureBuckets = {
  f1Class: F1SignedClass | "unavailable";
  f2: F2Bucket | "unavailable";
  f3Tertile: 1 | 2 | 3 | "unavailable";
  f4: F4Bucket | "unavailable";
  f5: F5Bucket;
  f6: F6Bucket;
};

export type ObservationRow = {
  marketTicker: string;
  utcDayKey: string;
  observationTimestampMs: number;
  closeTimeMs: number;
  side: TradeSide;
  features: ContinuousFeatures;
  buckets: FeatureBuckets;
  askBandId: string;
  tteBandId: string;
  settlementResult: "yes" | "no" | null;
};

export type PathPoint = {
  timestampMs: number;
  executableBidCents: number | null;
  sideAskCents: number | null;
  bidSize: number;
  askSize: number;
  spreadCents: number | null;
  gap: boolean;
  chainBreak: boolean;
  failClosed: boolean;
};

export type FirstPassageCell = {
  favorableCents: number;
  adverseCents: number;
  status: FirstPassageStatus;
  tauFavorableMs: number | null;
  tauAdverseMs: number | null;
};

export type PathSummary = {
  marketTicker: string;
  utcDayKey: string;
  side: TradeSide;
  referenceAskCents: number;
  referenceBidCents: number;
  mfeAskRefCents: number;
  maeAskRefCents: number;
  mfeBidToBidCents: number;
  maeBidToBidCents: number;
  timeToMfeMs: number | null;
  timeToMaeMs: number | null;
  firstPassages: FirstPassageCell[];
  censorReason: string | null;
  eventCount: number;
  gapEventCount: number;
};

export type ContinuationAfterPlus5 = {
  marketTicker: string;
  utcDayKey: string;
  landmarkTimestampMs: number;
  remainingTteMs: number;
  reached: Record<"10" | "15" | "20" | "30", boolean>;
  timeToTargetMs: Record<"10" | "15" | "20" | "30", number | null>;
  maxGivebackFromLandmarkCents: number;
  maxGivebackFromPeakCents: number;
  minExcursionAfterLandmarkAskRefCents: number;
  updatedSignedTrendSep: number | null;
  updatedEfficiency15: number | null;
  spreadAtLandmarkCents: number | null;
  minBookSizeAtLandmark: number | null;
  spreadAtWorstCents: number | null;
};

export type ContrastResult = {
  contrastId: string;
  stratum: string | null;
  groupA: string;
  groupB: string;
  metric: string;
  nA: number;
  nB: number;
  gA: number;
  gB: number;
  meanA: number | null;
  meanB: number | null;
  diff: number | null;
  decisionClass: DecisionClass;
  note: string;
  descriptiveOnly: boolean;
};

export type StudyFunnel = {
  daysScheduled: number;
  daysBtcBlocked: number;
  marketsScanned: number;
  marketsSelected: number;
  marketsInsufficientWarmup: number;
  marketsIneligible: number;
  marketsPathComputed: number;
  continuationLandmarks: number;
  exclusionCounts: Record<string, number>;
};
