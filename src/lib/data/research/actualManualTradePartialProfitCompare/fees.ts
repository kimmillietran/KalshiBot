export type FeeModel = {
  feesDollars: number;
  source: "observed" | "modeled_split_roundtrip" | "unknown_zero";
};

/**
 * Fee treatment mirrored from exit-policy-v0, extended for multi-leg exits:
 * - Actual (B0): full observed round-trip when > 0.
 * - Counterfactual: allocate observed * (legQty / entryQty) per successful liquidation
 *   so a fully liquidated path totals the same observed fee dollars.
 * - Observed 0 → unknown_zero (do not invent taker schedules).
 */
export function feeForActual(observedFeesDollars: number): FeeModel {
  if (!(observedFeesDollars > 0)) {
    return { feesDollars: 0, source: "unknown_zero" };
  }
  return { feesDollars: observedFeesDollars, source: "observed" };
}

export function feeForCounterfactualLeg(input: {
  observedFeesDollars: number;
  legQty: number;
  entryQty: number;
}): FeeModel {
  if (!(input.observedFeesDollars > 0)) {
    return { feesDollars: 0, source: "unknown_zero" };
  }
  if (!(input.entryQty > 0) || !(input.legQty > 0)) {
    return { feesDollars: 0, source: "unknown_zero" };
  }
  const fees = input.observedFeesDollars * (input.legQty / input.entryQty);
  return { feesDollars: fees, source: "modeled_split_roundtrip" };
}
