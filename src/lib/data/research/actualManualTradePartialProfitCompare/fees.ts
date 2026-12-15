export type FeeModel = {
  feesDollars: number;
  source: "observed" | "modeled_split_roundtrip" | "unknown_zero";
};

/**
 * Fee treatment mirrored from exit-policy-v0, extended for multi-leg exits:
 * - Actual (B0): full observed round-trip when > 0.
 * - Counterfactual: allocate observed * (legQty / entryQty) per successful liquidation
 *   so a fully liquidated path totals the same observed fee dollars.
 * - Final leg of a fully liquidated path takes the residual so float rounding
 *   cannot leave unallocated fee dollars.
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
  /** Fees already allocated to prior successful legs in this episode. */
  priorAllocatedFeesDollars?: number;
  /** True when this leg brings remaining inventory to zero. */
  isFinalLiquidation?: boolean;
}): FeeModel {
  if (!(input.observedFeesDollars > 0)) {
    return { feesDollars: 0, source: "unknown_zero" };
  }
  if (!(input.entryQty > 0) || !(input.legQty > 0)) {
    return { feesDollars: 0, source: "unknown_zero" };
  }
  const prior = input.priorAllocatedFeesDollars ?? 0;
  if (input.isFinalLiquidation) {
    const residual = input.observedFeesDollars - prior;
    return {
      feesDollars: residual > 0 ? residual : 0,
      source: "modeled_split_roundtrip",
    };
  }
  const fees = input.observedFeesDollars * (input.legQty / input.entryQty);
  return { feesDollars: fees, source: "modeled_split_roundtrip" };
}
