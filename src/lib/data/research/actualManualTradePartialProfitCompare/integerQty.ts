/**
 * Deterministic integer allocation for partial liquidation.
 * Kalshi quantities are discrete contracts.
 */

export type PartialAllocation = {
  entryQty: number;
  fraction: 0.5 | 0.75;
  sellQty: number;
  retainQty: number;
  /** sell/entry (0–1). */
  realizedFraction: number;
  /** True when position cannot support a valid split (retain≥1 and sell≥1). */
  fallbackFullLiquidation: boolean;
};

/**
 * Allocate first-leg sell vs retain.
 *
 * Rules (frozen):
 * - qty < 2 → fallback full liquidation (cannot partial).
 * - 50%: sell = floor(qty * 0.5); retain = qty − sell; if sell < 1, sell = 1 and retain = qty−1.
 * - 75%: sell = floor(qty * 0.75); retain = qty − sell; clamp so both legs ≥ 1.
 * - Always retain ≥ 1 and sell ≥ 1 when not fallback (examples: 5@50%→2/3; 5@75%→3/2).
 */
export function allocatePartialQty(
  entryQty: number,
  fraction: 0.5 | 0.75,
): PartialAllocation {
  const qty = Math.trunc(entryQty);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error(`invalid entryQty: ${entryQty}`);
  }
  if (qty < 2) {
    return {
      entryQty: qty,
      fraction,
      sellQty: qty,
      retainQty: 0,
      realizedFraction: 1,
      fallbackFullLiquidation: true,
    };
  }

  let sell = Math.floor(qty * fraction);
  let retain = qty - sell;
  if (sell < 1) {
    sell = 1;
    retain = qty - 1;
  }
  if (retain < 1) {
    retain = 1;
    sell = qty - 1;
  }
  // Safety: never negative inventory.
  if (sell + retain !== qty || sell < 1 || retain < 1) {
    throw new Error(`allocation invariant failed for qty=${qty} fraction=${fraction}`);
  }
  return {
    entryQty: qty,
    fraction,
    sellQty: sell,
    retainQty: retain,
    realizedFraction: sell / qty,
    fallbackFullLiquidation: false,
  };
}
