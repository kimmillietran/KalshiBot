import type { FORWARD_HORIZONS_MS } from "./spec";

export type Direction = "long" | "short";

export type MinuteBar = {
  openTimeMs: number;
  closeTimeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Null when built from mid ticks without trade volume. */
  volume: number | null;
};

export type BtcTechnicalFeatures = {
  /** Bar index used (rightmost completed). -1 if none. */
  completedBarIndex: number;
  barCloseTimeMs: number | null;
  ema9: number | null;
  ema21: number | null;
  emaSeparation: number | null;
  emaSeparationAtr: number | null;
  ema9Slope: number | null;
  ema21Slope: number | null;
  sessionMeanTypical: number | null;
  distanceFromSessionMean: number | null;
  distanceFromSessionMeanAtr: number | null;
  /** True volume VWAP unavailable without trades. */
  sessionVwapAvailable: false;
  bbMid: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  bbBandwidth: number | null;
  /** (close - lower) / (upper - lower); null if band width 0. */
  bbPercentB: number | null;
  rsi7: number | null;
  atr14: number | null;
  atrChange: number | null;
  efficiencyRatio15: number | null;
  momentum5: number | null;
  spotClose: number | null;
  spotSource: string;
};

export type ContractStateFeatures = {
  entryCents: number;
  remainingMsAtEntry: number | null;
  floorStrike: number | null;
  spotAtEntry: number | null;
  brtiAtEntry: number | null;
  distanceFromStrike: number | null;
  distanceFromStrikeAtr: number | null;
  /** +1 aligned with EMA9>EMA21 for long / EMA9<EMA21 for short; -1 counter; 0 flat/unknown. */
  sideTrendAlignment: -1 | 0 | 1 | null;
  spreadCents: number | null;
  yesBidSize: number | null;
  yesAskSize: number | null;
  /** (bidSz - askSz) / (bidSz + askSz). */
  bookImbalance: number | null;
  /** Mid change over prior 5s in cents (YES mid). */
  quoteMove5sCents: number | null;
  /** Change in displayed exit-side size over prior 5s. */
  liquidityChange5s: number | null;
};

export type ForwardHorizonKey = `${(typeof FORWARD_HORIZONS_MS)[number]}ms`;

export type ForwardExcursion = {
  horizonMs: number;
  mfeCents: number | null;
  maeCents: number | null;
  endMarkCents: number | null;
  validQuoteCount: number;
  censoredByHoldEnd: boolean;
};

export type EntryQualityOutcomes = {
  realizedNetDollars: number | null;
  realizedCentsPerContract: number | null;
  holdMfeCents: number | null;
  holdMaeCents: number | null;
  favBeforeAdv5m3: boolean | null;
  favBeforeAdv10m5: boolean | null;
  forward: Record<string, ForwardExcursion>;
  /** Frozen exit-policy nets when joined (single-entry). */
  exitPolicyP0Net: number | null;
  exitPolicyP3Net: number | null;
  exitPolicyP3PairedDelta: number | null;
};

export type EntryQualityRow = {
  episodeId: string;
  cohortKind: "single_entry" | "multi_entry";
  multiEntryRole: "initial" | "scale_in" | "n/a";
  marketTicker: string;
  tradingDateEt: string;
  direction: Direction;
  entryQty: number | null;
  sizeRegime: string | null;
  openedAtMs: number;
  btc: BtcTechnicalFeatures;
  contract: ContractStateFeatures;
  outcomes: EntryQualityOutcomes;
  featureMissingness: string[];
};

export type AssociationSlice = {
  label: string;
  n: number;
  meanNet: number | null;
  medianNet: number | null;
  meanCentsPerContract: number | null;
  meanHoldMfe: number | null;
  meanHoldMae: number | null;
  winRate: number | null;
};

export type AvailabilityAudit = {
  studyId: typeof import("./spec").ENTRY_QUALITY_CHAR_STUDY_ID;
  window: typeof import("./spec").ENTRY_QUALITY_CHAR_WINDOW;
  inputs: Record<
    string,
    {
      present: boolean;
      path?: string;
      sha256?: string;
      notes: string;
    }
  >;
  spotBarSource: typeof import("./spec").ENTRY_QUALITY_SPOT_BAR_SOURCE;
  tvParityNotes: readonly string[];
};
