import type { FeeModel } from "./types";

/**
 * Fee treatment (frozen):
 * - P0 / actual: use observed round-trip fees when > 0.
 * - Counterfactual exits: keep half of observed as entry share + half as modeled
 *   exit share (same total as actual when observed). Label modeled_split_roundtrip.
 * - If observed is 0: unknown_zero (do not invent taker schedules).
 */
export function feeForPolicy(input: {
  isActualPolicy: boolean;
  observedFeesDollars: number;
}): FeeModel {
  const obs = input.observedFeesDollars;
  if (!(obs > 0)) {
    return { feesDollars: 0, source: "unknown_zero" };
  }
  if (input.isActualPolicy) {
    return { feesDollars: obs, source: "observed" };
  }
  return { feesDollars: obs, source: "modeled_split_roundtrip" };
}
