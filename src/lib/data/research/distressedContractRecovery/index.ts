export {
  DISTRESSED_RECOVERY_STUDY_ID,
  DISTRESSED_SPENT_WINDOW_UTC,
  FORBIDDEN_HOLDOUT_ET_DAYS,
  FORBIDDEN_HOLDOUT_UTC_DAYS,
  EXECUTION_DELAYS_MS,
  PRICE_BANDS,
  REMAINING_TIME_BUCKETS,
  RECOVERY_TARGETS_CENTS,
  RECOVERY_PERSISTENCE_MS,
  STUDY_A_BUY_QTY,
  STUDY_B_DISTRESS_BID_CENTS,
  STUDY_B_ARMS,
  FROZEN_EXIT_TARGETS_CENTS,
  PRIVATE_OUT_DIR,
  DISTRESSED_DISCLAIMER,
  DISTRESSED_SELECTION_NOTE,
  type PriceBandId,
  type RemainingTimeBucketId,
  type StudyBArmId,
} from "./spec";

export {
  dollarsToFractionalCents,
  fractionalCentsToDollars,
  isSubCentDollars,
  isSubCentCents,
  weightedAverageEntryCents,
  incrementalCapitalDollars,
  longBreakEvenExitCents,
  clampPriceCents,
  nearlyEqual,
} from "./subCent";

export {
  DISTRESSED_FEE_SCHEDULE,
  computeDistressedTakerFeeCents,
  computeDistressedSettlementFeeCents,
} from "./fees";

export {
  rawBboToDistressedQuote,
  sideAskCents,
  sideBidCents,
  sideAskSize,
  sideBidSize,
  sortDistressedQuotesStable,
  asOfDistressedQuote,
  quotesForWindow,
  type ContractSide,
  type DistressedQuote,
  type RawBboDollars,
} from "./quotes";

export {
  classifyPriceBand,
  classifyRemainingTime,
  isForbiddenHoldoutUtcDay,
  utcDayFromMs,
  assertNotHoldoutDay,
} from "./bands";

export {
  findFirstOpportunitiesByBand,
  measureRecoveries,
  settlementNetDollars,
  evaluateStudyAOpportunity,
  type SettlementOutcome,
  type StudyAOpportunity,
  type RecoveryHit,
  type StudyAPathMetrics,
} from "./studyA";

export {
  findDistressTrigger,
  evaluateStudyBEpisode,
  type ManualPositionEpisode,
  type DistressTrigger,
  type StudyBArmResult,
} from "./studyB";

export {
  aggregateStudyA,
  aggregateStudyB,
  insufficientDataVerdict,
  type StudyAAggregate,
  type StudyBAggregate,
} from "./aggregate";

export {
  evaluateDistressedDataGate,
  assertAllowedUtcDay,
  envSecretPresence,
  type DistressedDataGateReport,
  type DataPlaneStatus,
} from "./dataGate";
