import {
  computeKalshiScheduleFeeCents,
  KALSHI_FEE_SCHEDULE_ROLE,
  KALSHI_FEE_SCHEDULE_VARIANT,
} from "@/lib/data/backtesting/costModel/computeKalshiScheduleFeeCents";
import { buildM16ErFeeContract } from "@/lib/data/research/m16ExternalReplication";

export function feeContractIdentity(): string {
  return buildM16ErFeeContract().feeContractIdentity;
}

/** STANDARD taker fee for quantity contracts at price (ceil-to-cent schedule). */
export function standardTakerFeeCents(input: {
  priceCents: number;
  quantity: number;
}): number {
  return computeKalshiScheduleFeeCents({
    quantity: input.quantity,
    priceCents: input.priceCents,
    role: KALSHI_FEE_SCHEDULE_ROLE.TAKER,
    schedule: KALSHI_FEE_SCHEDULE_VARIANT.STANDARD,
  });
}

/**
 * Per-contract fee-adjusted net for buy-at-ask / sell-at-bid (or settlement).
 * Fees are computed on total quantity then divided for per-contract reporting.
 */
export function perContractNetPnlCents(input: {
  entryPriceCents: number;
  exitPriceCents: number;
  quantity: number;
  exitIsSettlement: boolean;
}): {
  entryFeeTotalCents: number;
  exitFeeTotalCents: number;
  entryFeePerContractCents: number;
  exitFeePerContractCents: number;
  netPerContractCents: number;
} {
  const entryFeeTotalCents = standardTakerFeeCents({
    priceCents: input.entryPriceCents,
    quantity: input.quantity,
  });
  const exitFeeTotalCents = input.exitIsSettlement
    ? 0
    : standardTakerFeeCents({
      priceCents: input.exitPriceCents,
      quantity: input.quantity,
    });
  const grossTotal =
    input.quantity * (input.exitPriceCents - input.entryPriceCents);
  const netTotal = grossTotal - entryFeeTotalCents - exitFeeTotalCents;
  return {
    entryFeeTotalCents,
    exitFeeTotalCents,
    entryFeePerContractCents: entryFeeTotalCents / input.quantity,
    exitFeePerContractCents: exitFeeTotalCents / input.quantity,
    netPerContractCents: netTotal / input.quantity,
  };
}

/** Unresolved terminal-payout envelopes (exit fee 0 at 0/100). */
export function unresolvedBoundsPerContract(input: {
  entryPriceCents: number;
  quantity: number;
}): { lower: number; upper: number } {
  const entryFee = standardTakerFeeCents({
    priceCents: input.entryPriceCents,
    quantity: input.quantity,
  });
  const feePer = entryFee / input.quantity;
  return {
    lower: 0 - input.entryPriceCents - feePer,
    upper: 100 - input.entryPriceCents - feePer,
  };
}
