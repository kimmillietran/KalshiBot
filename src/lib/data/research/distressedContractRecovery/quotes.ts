/**
 * Study-local change-BBO quotes that preserve sub-cent prices.
 * Do not reuse manualTradeHybridPilot dollarsToCents (Math.round).
 */

import { dollarsToFractionalCents, isSubCentDollars } from "./subCent";

export type ContractSide = "yes" | "no";

export type DistressedQuote = {
  timestampMs: number;
  /** Fractional cents — not integer-rounded. */
  yesBidCents: number | null;
  yesAskCents: number | null;
  yesBidSize: number | null;
  yesAskSize: number | null;
  /** Missing TOB, crossed, or non-finite. */
  failClosed: boolean;
  invalidReason: "ok" | "missing" | "crossed" | "non_finite" | "no_bid" | "no_ask";
  subCentBid: boolean;
  subCentAsk: boolean;
  sourceOrdinal: number;
};

export type RawBboDollars = {
  tsRecvMs: number;
  yesBidDollars: number | null;
  yesAskDollars: number | null;
  yesBidSize: number | null;
  yesAskSize: number | null;
  sourceOrdinal: number;
};

export function rawBboToDistressedQuote(row: RawBboDollars): DistressedQuote {
  const bidD = row.yesBidDollars;
  const askD = row.yesAskDollars;
  const bidOk = bidD !== null && Number.isFinite(bidD);
  const askOk = askD !== null && Number.isFinite(askD);

  if (!bidOk && !askOk) {
    return {
      timestampMs: row.tsRecvMs,
      yesBidCents: null,
      yesAskCents: null,
      yesBidSize: row.yesBidSize,
      yesAskSize: row.yesAskSize,
      failClosed: true,
      invalidReason: "missing",
      subCentBid: false,
      subCentAsk: false,
      sourceOrdinal: row.sourceOrdinal,
    };
  }
  if (!bidOk || !askOk) {
    return {
      timestampMs: row.tsRecvMs,
      yesBidCents: bidOk ? dollarsToFractionalCents(bidD as number) : null,
      yesAskCents: askOk ? dollarsToFractionalCents(askD as number) : null,
      yesBidSize: row.yesBidSize,
      yesAskSize: row.yesAskSize,
      failClosed: true,
      invalidReason: "missing",
      subCentBid: bidOk ? isSubCentDollars(bidD as number) : false,
      subCentAsk: askOk ? isSubCentDollars(askD as number) : false,
      sourceOrdinal: row.sourceOrdinal,
    };
  }
  if (!Number.isFinite(bidD) || !Number.isFinite(askD)) {
    return {
      timestampMs: row.tsRecvMs,
      yesBidCents: null,
      yesAskCents: null,
      yesBidSize: row.yesBidSize,
      yesAskSize: row.yesAskSize,
      failClosed: true,
      invalidReason: "non_finite",
      subCentBid: false,
      subCentAsk: false,
      sourceOrdinal: row.sourceOrdinal,
    };
  }
  if ((bidD as number) > (askD as number)) {
    return {
      timestampMs: row.tsRecvMs,
      yesBidCents: dollarsToFractionalCents(bidD as number),
      yesAskCents: dollarsToFractionalCents(askD as number),
      yesBidSize: row.yesBidSize,
      yesAskSize: row.yesAskSize,
      failClosed: true,
      invalidReason: "crossed",
      subCentBid: isSubCentDollars(bidD as number),
      subCentAsk: isSubCentDollars(askD as number),
      sourceOrdinal: row.sourceOrdinal,
    };
  }

  const yesBidCents = dollarsToFractionalCents(bidD as number);
  const yesAskCents = dollarsToFractionalCents(askD as number);
  let invalidReason: DistressedQuote["invalidReason"] = "ok";
  // Distinguish no-bid (bid size missing/0 with null-ish display) only when bid is 0 and size unknown/0 — callers may refine.
  if (yesBidCents <= 0 && (row.yesBidSize === null || row.yesBidSize === 0)) {
    invalidReason = "no_bid";
  } else if (yesAskCents >= 100 && (row.yesAskSize === null || row.yesAskSize === 0)) {
    invalidReason = "no_ask";
  }

  return {
    timestampMs: row.tsRecvMs,
    yesBidCents,
    yesAskCents,
    yesBidSize: row.yesBidSize,
    yesAskSize: row.yesAskSize,
    failClosed: false,
    invalidReason,
    subCentBid: isSubCentDollars(bidD as number),
    subCentAsk: isSubCentDollars(askD as number),
    sourceOrdinal: row.sourceOrdinal,
  };
}

/** Side ask in fractional cents (buy price). NO ask = 100 − YES bid. */
export function sideAskCents(
  side: ContractSide,
  q: DistressedQuote,
): number | null {
  if (q.failClosed) return null;
  if (side === "yes") return q.yesAskCents;
  if (q.yesBidCents === null) return null;
  return 100 - q.yesBidCents;
}

/** Side bid in fractional cents (sell/exit mark). NO bid = 100 − YES ask. */
export function sideBidCents(
  side: ContractSide,
  q: DistressedQuote,
): number | null {
  if (q.failClosed) return null;
  if (side === "yes") return q.yesBidCents;
  if (q.yesAskCents === null) return null;
  return 100 - q.yesAskCents;
}

export function sideAskSize(side: ContractSide, q: DistressedQuote): number | null {
  return side === "yes" ? q.yesAskSize : q.yesBidSize;
}

export function sideBidSize(side: ContractSide, q: DistressedQuote): number | null {
  return side === "yes" ? q.yesBidSize : q.yesAskSize;
}

/** Stable sort: recv ms, then source ordinal (preserve equal-timestamp order). */
export function sortDistressedQuotesStable(
  quotes: readonly DistressedQuote[],
): DistressedQuote[] {
  return [...quotes].sort((a, b) => {
    if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
    return a.sourceOrdinal - b.sourceOrdinal;
  });
}

/** Last quote at or before tMs (array must be time-sorted). */
export function asOfDistressedQuote(
  quotes: readonly DistressedQuote[],
  tMs: number,
): DistressedQuote | null {
  let best: DistressedQuote | null = null;
  for (const q of quotes) {
    if (q.timestampMs <= tMs) best = q;
    else break;
  }
  return best;
}

/**
 * Quotes effective on (startMs, endMs], seeded with prevailing as-of at startMs.
 */
export function quotesForWindow(input: {
  quotes: readonly DistressedQuote[];
  startMs: number;
  endMs: number;
}): DistressedQuote[] {
  const seed = asOfDistressedQuote(input.quotes, input.startMs);
  const out: DistressedQuote[] = [];
  if (seed) {
    out.push({ ...seed, timestampMs: input.startMs });
  }
  for (const q of input.quotes) {
    if (q.timestampMs <= input.startMs) continue;
    if (q.timestampMs > input.endMs) break;
    out.push(q);
  }
  return out;
}
