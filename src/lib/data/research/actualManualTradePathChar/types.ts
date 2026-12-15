import type { ExcursionStats, FirstPassageResult } from "./pathMetrics";

export type CoverageEpisodeStatus =
  | "joined"
  | "missing_ticker"
  | "missing_path"
  | "unresolved_inventory"
  | "excluded";

export type CohortCoverageSummary = {
  totalEpisodes: number;
  joined: number;
  missingTicker: number;
  missingPath: number;
  unresolvedInventory: number;
  entryQuoteCoverage: number;
  exitQuoteCoverage: number;
  postExitThroughClose: number;
  invalidBookIntervalsTouched: number;
  scaleInOut: number;
  settlement: number;
  sameTimestampAmbiguity: number;
  medianEntryQuoteLagMs: number | null;
  medianExitQuoteLagMs: number | null;
  exclusions: string[];
};

export type EpisodePathMetrics = {
  episodeId: string;
  marketTicker: string | null;
  direction: "long" | "short";
  tradingDateEt: string;
  cohortKind: "single_entry" | "multi_entry";
  entryQty: number;
  exitQty: number;
  peakAbsQty: number;
  entryCents: number;
  realizedGrossDollars: number;
  realizedNetDollars: number;
  realizedFeesDollars: number;
  realizedCentsPerContract: number;
  holdingMs: number;
  remainingMsAtEntry: number | null;
  winner: boolean;
  hold: ExcursionStats;
  postExit: ExcursionStats;
  entryToClose: ExcursionStats;
  captureOfHoldMfe: number | null;
  favorablePassages: FirstPassageResult[];
  adversePassages: FirstPassageResult[];
  exitAfterFavorable: Record<string, boolean | null>;
  exitAfterAdverse: Record<string, boolean | null>;
  coverageStatus: CoverageEpisodeStatus;
  notes: string[];
};
