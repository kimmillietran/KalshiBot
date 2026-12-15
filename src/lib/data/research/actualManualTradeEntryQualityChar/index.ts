export {
  ENTRY_QUALITY_CHAR_STUDY_ID,
  ENTRY_QUALITY_CHAR_WINDOW,
  ENTRY_QUALITY_PRIMARY_COHORT,
  ENTRY_QUALITY_FULL_COHORT,
  FORWARD_HORIZONS_MS,
  ENTRY_QUALITY_INDICATORS,
  ENTRY_QUALITY_SPOT_BAR_SOURCE,
  ENTRY_QUALITY_DISCLAIMER,
  ENTRY_QUALITY_TV_PARITY_NOTES,
} from "./spec";

export {
  computeRsiSeries,
  computeBollingerAt,
  sessionMeanTypicalAt,
  utcMidnightMs,
  computeCompletedBarIndicators,
  assertNoUnfinishedBarLeakage,
  rightmostCompletedBarIndex,
} from "./indicators";

export {
  computeBtcTechnicalFeatures,
  computeContractStateFeatures,
  forwardExcursionsFromEntry,
  sideTrendAlignment,
} from "./entryFeatures";

export {
  summarizeSlice,
  tertileSlices,
  binarySlices,
  pearson,
  featureOutcomeCorrelations,
} from "./aggregate";

export type {
  MinuteBar,
  Direction,
  BtcTechnicalFeatures,
  ContractStateFeatures,
  EntryQualityRow,
  EntryQualityOutcomes,
  ForwardExcursion,
  AssociationSlice,
  AvailabilityAudit,
} from "./types";
