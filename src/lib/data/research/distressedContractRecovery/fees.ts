/**
 * STANDARD taker fees with sub-cent price support.
 * Same schedule as computeKalshiScheduleFeeCents, but allows fractional priceCents
 * so distressed asks (e.g. 0.6¢) are not forced through integer rounding first.
 * Fee itself always ceil-rounds to the next cent.
 */

import {
  KALSHI_FEE_MULTIPLIER_BY_VARIANT,
  KALSHI_FEE_SCHEDULE_ROLE,
  KALSHI_FEE_SCHEDULE_VARIANT,
} from "@/lib/data/backtesting/costModel/computeKalshiScheduleFeeCents";

export const DISTRESSED_FEE_SCHEDULE = {
  role: KALSHI_FEE_SCHEDULE_ROLE.TAKER,
  schedule: KALSHI_FEE_SCHEDULE_VARIANT.STANDARD,
  rounding: "ceil-to-next-cent" as const,
  settlementFee: "none" as const,
};

function assertValidQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error(`fee quantity must be a positive integer; got ${quantity}`);
  }
}

function assertValidFractionalPriceCents(priceCents: number): void {
  if (!Number.isFinite(priceCents) || priceCents < 0 || priceCents > 100) {
    throw new Error(
      `fee priceCents must be finite in [0,100]; got ${priceCents}`,
    );
  }
}

/**
 * Taker fee in integer cents for quantity contracts at fractional priceCents.
 * fee_dollars = 0.07 * C * P * (1-P), P = priceCents/100; fee_cents = ceil(100 * fee_dollars).
 */
export function computeDistressedTakerFeeCents(input: {
  quantity: number;
  priceCents: number;
}): number {
  assertValidQuantity(input.quantity);
  assertValidFractionalPriceCents(input.priceCents);

  const multiplier =
    KALSHI_FEE_MULTIPLIER_BY_VARIANT[DISTRESSED_FEE_SCHEDULE.schedule][
      DISTRESSED_FEE_SCHEDULE.role
    ];
  const feeNumerator =
    multiplier.numerator
    * input.quantity
    * input.priceCents
    * (100 - input.priceCents);
  const feeDenominator = multiplier.denominator * 100;
  return Math.ceil(feeNumerator / feeDenominator);
}

/** Settlement fee under attested schedule — always 0. */
export function computeDistressedSettlementFeeCents(): number {
  return 0;
}
