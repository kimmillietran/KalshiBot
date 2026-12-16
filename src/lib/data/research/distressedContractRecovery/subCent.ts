/**
 * Sub-cent price arithmetic for distressed recovery.
 * Never Math.round acquisition/exit marks to integer cents.
 */

const CENT_EPS = 1e-9;

/** Convert dollar price in [0, 1] to fractional cents without integer rounding. */
export function dollarsToFractionalCents(dollars: number): number {
  if (!Number.isFinite(dollars)) {
    throw new Error(`dollarsToFractionalCents: non-finite ${dollars}`);
  }
  return dollars * 100;
}

/** Convert fractional cents back to dollars. */
export function fractionalCentsToDollars(cents: number): number {
  if (!Number.isFinite(cents)) {
    throw new Error(`fractionalCentsToDollars: non-finite ${cents}`);
  }
  return cents / 100;
}

/** True when the dollar quote is not on an integer-cent grid (within ε). */
export function isSubCentDollars(dollars: number, eps = CENT_EPS): boolean {
  if (!Number.isFinite(dollars)) return false;
  const cents = dollars * 100;
  return Math.abs(cents - Math.round(cents)) > eps;
}

/** True when fractional cents are not an integer (within ε). */
export function isSubCentCents(cents: number, eps = CENT_EPS): boolean {
  if (!Number.isFinite(cents)) return false;
  return Math.abs(cents - Math.round(cents)) > eps;
}

/**
 * Quantity-weighted average entry in fractional cents.
 * Example: 4 @ 49¢ + 5 @ 0.6¢ → 199/9 ≈ 22.111…¢ (not integer-rounded).
 */
export function weightedAverageEntryCents(
  legs: readonly { priceCents: number; quantity: number }[],
): number {
  let notional = 0;
  let qty = 0;
  for (const leg of legs) {
    if (!Number.isFinite(leg.priceCents) || !Number.isInteger(leg.quantity) || leg.quantity <= 0) {
      throw new Error("weightedAverageEntryCents: invalid leg");
    }
    notional += leg.priceCents * leg.quantity;
    qty += leg.quantity;
  }
  if (qty <= 0) throw new Error("weightedAverageEntryCents: empty");
  return notional / qty;
}

/** Incremental capital in dollars (notional + entry fees already in dollars). */
export function incrementalCapitalDollars(input: {
  addQty: number;
  askCents: number;
  entryFeeCents: number;
}): number {
  return (
    (input.addQty * input.askCents) / 100
    + input.entryFeeCents / 100
  );
}

/**
 * Break-even exit mark (fractional cents) for a long position after entry fees,
 * ignoring exit fees (diagnostic only — not justification for adding).
 */
export function longBreakEvenExitCents(input: {
  avgEntryCents: number;
  quantity: number;
  entryFeeCentsTotal: number;
}): number {
  if (input.quantity <= 0) throw new Error("longBreakEvenExitCents: qty");
  return input.avgEntryCents + input.entryFeeCentsTotal / input.quantity;
}

export function clampPriceCents(cents: number): number {
  if (!Number.isFinite(cents)) throw new Error("clampPriceCents: non-finite");
  return Math.min(100, Math.max(0, cents));
}

export function nearlyEqual(a: number, b: number, eps = 1e-9): boolean {
  return Math.abs(a - b) <= eps;
}
