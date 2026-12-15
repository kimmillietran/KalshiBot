export {
  EXIT_POLICY_COMPARE_STUDY_ID,
  EXIT_POLICY_COMPARE_WINDOW,
  EXECUTION_DELAYS_MS,
  FROZEN_POLICIES,
  EXIT_POLICY_DISCLAIMER,
  EXIT_POLICY_SELECTION_NOTE,
  type PolicyId,
  type PolicyKind,
  type FrozenPolicy,
} from "./spec";

export { feeForPolicy } from "./fees";
export { simulatePolicyEpisode, type SimulateInput } from "./simulateExit";
export {
  aggregateResults,
  indexActual,
  isResolved,
} from "./aggregate";

export type {
  Direction,
  PathQuote,
  OutcomeKind,
  FeeModel,
  PolicyEpisodeResult,
  AggregateSlice,
} from "./types";
