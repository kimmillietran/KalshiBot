import type { MatrixCellStatus } from "./spec";

export type LandmarkRecord = {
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
  /** Entry-time features */
  entrySignedTrendSep: number | null;
  entryEfficiency15: number | null;
  entryVolLevel: number | null;
  entryVolChange: number | null;
  entryPullbackDepth: number | null;
  entrySpreadCents: number;
  entryMinBookSize: number;
  entryAskBandId: string;
  entryTteBandId: string;
  entryF2: string;
  entryF1Class: string;
  /** Landmark-updated features (from parent continuation when present) */
  updatedSignedTrendSep: number | null;
  updatedEfficiency15: number | null;
  spreadAtLandmarkCents: number | null;
  minBookSizeAtLandmark: number | null;
  atrBufferEntry: number | null;
  settlementResult: "yes" | "no" | null;
};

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

export type MatrixCell = {
  targetVsEntryCents: number;
  givebackCents: number;
  mode: "landmark-fixed" | "trailing-peak";
  status: MatrixCellStatus;
  tauTargetMs: number | null;
  tauGivebackMs: number | null;
  crossingBidCents: number | null;
  /** Incremental executable ¢ vs selling at landmark bid (before fees). */
  incrementalVsLandmarkCents: number | null;
};

export type LandmarkMatrixRow = {
  marketTicker: string;
  utcDayKey: string;
  landmarkBidCents: number;
  referenceAskCents: number;
  cells: MatrixCell[];
};

export type MatrixAggregateCell = {
  targetVsEntryCents: number;
  givebackCents: number;
  mode: "landmark-fixed" | "trailing-peak";
  n: number;
  g: number;
  nFavorableFirst: number;
  nGivebackFirst: number;
  nNeither: number;
  nUnobservable: number;
  nUnreachable: number;
  nAlreadySatisfied: number;
  /** Among evaluable (excl unreachable/unobservable/already) */
  pFavorableFirst: number | null;
  pGivebackFirst: number | null;
  meanIncrementalVsLandmarkCents: number | null;
  meanTimeToTargetMs: number | null;
  meanTimeToGivebackMs: number | null;
};
