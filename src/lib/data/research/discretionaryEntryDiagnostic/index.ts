export {
  DISCRETIONARY_ENTRY_STUDY_ID,
  SPENT_WINDOW_UTC,
  FORBIDDEN_HOLDOUT_ET_DAYS,
  FORBIDDEN_HOLDOUT_UTC_DAYS,
  LOOKBACK_MS,
  DELAYED_ENTRY_MS,
  MEANINGFUL_MOVE_CENTS,
  FROZEN_P3,
  PRIMARY_QTY,
  MATCH_CALIPERS,
  CONTROL_STRIDE_MS,
  MATCH_SEED,
  PRIVATE_OUT_DIR,
  DISCLAIMER,
  SELECTION_NOTE,
  INTERPRETATION_CLASSES,
  type InterpretationClass,
} from "./spec";

export {
  acquisitionAskCents,
  acquisitionAskSize,
  spreadCents,
  attemptEntry,
  buildLookbacks,
  forwardTiming,
  actualFillVsAskCents,
  settlementNetCentsPerContract,
} from "./entryQuotes";

export { entryTakerFeeCents, modeledRoundTripFeeDollars } from "./fees";
export { simulateFrozenP3 } from "./simulateP3";
export { evaluateStudyAEpisode } from "./studyA";
export { matchScore, matchTreatedToControls } from "./matching";
export { evaluatePairEconomics } from "./studyB";
export {
  favorableSettlement,
  aggregateDirectional,
} from "./studyC";
export {
  mean,
  leaveOneDayOutMeans,
  classifyInterpretation,
  lodoAllPositive,
} from "./aggregate";
export {
  utcDayFromMs,
  isForbiddenHoldoutUtcDay,
  assertNotHoldoutUtcDay,
  isWithinSpentWindowMs,
  evaluateDataGate,
} from "./dataGate";
export { mulberry32, hashString32, seededShuffle } from "./rng";

export type * from "./types";
