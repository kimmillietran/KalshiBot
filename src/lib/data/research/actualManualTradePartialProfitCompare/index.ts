export {
  PARTIAL_PROFIT_COMPARE_STUDY_ID,
  PARTIAL_PROFIT_COMPARE_WINDOW,
  EXECUTION_DELAYS_MS,
  FROZEN_PARTIAL_POLICIES,
  PARTIAL_PROFIT_DISCLAIMER,
  PARTIAL_PROFIT_SELECTION_NOTE,
  NORMALIZED_QTY_DIAGNOSTICS,
  type PolicyId,
  type PolicyKind,
  type FrozenPartialPolicy,
} from "./spec";

export { allocatePartialQty, type PartialAllocation } from "./integerQty";
export { feeForActual, feeForCounterfactualLeg, type FeeModel } from "./fees";
export {
  simulatePartialPolicyEpisode,
  type SimulatePartialInput,
} from "./simulatePartial";
export {
  aggregatePolicyResults,
  indexNetByEpisode,
} from "./aggregate";
export type {
  OutcomeKind,
  LegResult,
  PolicyEpisodeResult,
  AggregateSlice,
  Direction,
} from "./types";
