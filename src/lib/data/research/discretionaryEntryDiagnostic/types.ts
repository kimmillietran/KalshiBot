import type { Direction, PathQuote } from "../actualManualTradePathChar/pathMetrics";

export type { Direction, PathQuote };

export type EntryFillKind =
  | "filled"
  | "miss_depth"
  | "miss_invalid_book"
  | "miss_closed"
  | "miss_no_ask";

export type LookbackSnapshot = {
  lookbackMs: number;
  asOfMs: number;
  askCents: number | null;
  bidCents: number | null;
  spreadCents: number | null;
  askSize: number | null;
  sideAlignedAskMoveCents: number | null;
  failClosed: boolean;
};

export type TimingForward = {
  mfeCents: number | null;
  maeCents: number | null;
  timeToMeaningfulMoveMs: number | null;
  meaningfulMoveCents: number;
};

export type DelayedEntryResult = {
  delayMs: number;
  fillKind: EntryFillKind;
  entryMs: number | null;
  entryAskCents: number | null;
  actualFillVsAskCents: number | null;
  p3NetCentsPerContract: number | null;
  p3NetDollars: number | null;
  p3Outcome: string | null;
  settlementNetCentsPerContract: number | null;
  note: string | null;
};

export type StudyAEpisode = {
  episodeId: string;
  direction: Direction;
  marketTicker: string;
  tradingDateEt: string;
  openedAtMs: number;
  closeMs: number;
  actualEntryCents: number;
  actualQty: number;
  actualNetDollars: number;
  actualFeesDollars: number;
  lookbacks: LookbackSnapshot[];
  forward: TimingForward;
  actualFillVsAskCents: number | null;
  delayedEntries: DelayedEntryResult[];
};

export type MatchCovariates = {
  askCents: number;
  remainingMs: number;
  spreadCents: number;
  askSize: number;
  side: Direction;
  tradingDateEt: string;
  marketTicker: string;
  entryMs: number;
};

export type ControlCandidate = MatchCovariates & {
  candidateId: string;
};

export type MatchedPair = {
  treatedEpisodeId: string;
  controlCandidateId: string | null;
  matched: boolean;
  score: number | null;
  absAskGap: number | null;
  absRemainingGapMs: number | null;
  absSpreadGap: number | null;
  unmatchedReason: string | null;
};

export type PairEconomics = {
  treatedP3NetCpc: number | null;
  controlP3NetCpc: number | null;
  pairedDeltaP3Cpc: number | null;
  treatedSettlementNetCpc: number | null;
  controlSettlementNetCpc: number | null;
  treatedAbsEvDollars1c: number | null;
  controlAbsEvDollars1c: number | null;
};

export type DirectionalStats = {
  n: number;
  favorableSettlementFreq: number | null;
  meanAcquisitionAsk: number | null;
  meanSettlementEvCpc: number | null;
};

export type InterpretationVerdict = {
  primaryClass: "A" | "B" | "C" | "D" | "E";
  rationale: string;
  stopVsConfirm: "stop" | "one_confirmation_protocol";
};
