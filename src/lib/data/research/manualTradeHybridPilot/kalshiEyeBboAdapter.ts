import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";
import type { QuoteClockNote } from "./types";

/**
 * One change-by-change Kalshi Eye BBO row (already deserialized).
 * Equal-timestamp rows are preserved in array order — do not collapse for
 * first-passage unless an as-of consumer explicitly keep-lasts.
 */
export type KalshiEyeBboRow = {
  ts_recv: string | number | Date;
  ts_venue: string | number | Date | null;
  ticker: string;
  series?: string;
  yes_bid: number | null;
  yes_ask: number | null;
  yes_bid_size: number | null;
  yes_ask_size: number | null;
};

export type AdaptedBboEvent = {
  ticker: string;
  /** Stable row ordinal within the source file/stream (0-based). */
  sourceOrdinal: number;
  quote: ExecutableQuote;
  invalidBook: boolean;
};

export const KALSHI_EYE_CLOCK_NOTE: QuoteClockNote = {
  recvClock: "ts_recv",
  venueClock: "ts_venue",
  decisionDefault: "ts_recv",
  limitation:
    "TradesViz executed_at is a journal clock; Kalshi Eye provides ts_recv and ts_venue. "
    + "Joins use executed_at against ts_recv by default and report venue lag separately. "
    + "Cross-source alignment is approximate — not proof of exchange-time causality.",
};

function toMs(v: string | number | Date | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") {
    // ns vs ms heuristic
    if (v > 1e15) return Math.floor(v / 1e6);
    if (v > 1e12) return Math.floor(v);
    return Math.floor(v);
  }
  if (v instanceof Date) return v.getTime();
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

function dollarsToCents(p: number): number {
  return Math.round(p * 100);
}

/**
 * Map a YES BBO row into the shared ExecutableQuote shape.
 * Invalid / crossed / missing TOB ⇒ failClosed; sizes may be null.
 */
export function bboRowToExecutableQuote(
  row: KalshiEyeBboRow,
  opts: { sourceOrdinal: number; chainBreak?: boolean },
): AdaptedBboEvent {
  const recvMs = toMs(row.ts_recv);
  if (recvMs === null) {
    throw new Error(`BBO row missing ts_recv (ordinal ${opts.sourceOrdinal})`);
  }
  const venueMs = toMs(row.ts_venue);
  const bid = row.yes_bid;
  const ask = row.yes_ask;
  const bidSize = row.yes_bid_size ?? 0;
  const askSize = row.yes_ask_size ?? 0;
  const missing = bid === null || ask === null || !Number.isFinite(bid) || !Number.isFinite(ask);
  const crossed = !missing && (bid as number) > (ask as number);
  const invalidBook = missing || crossed;
  const yesBid = missing ? 0 : dollarsToCents(bid as number);
  const yesAsk = missing ? 0 : dollarsToCents(ask as number);
  const quote: ExecutableQuote = {
    timestampMs: recvMs,
    clockDomain: "adapter",
    timestampSource: "adapter",
    adapterTimestampMs: recvMs,
    exchangeTimestampMs: venueMs,
    yesBidCents: yesBid,
    yesAskCents: yesAsk,
    yesBidSize: bidSize,
    yesAskSize: askSize,
    noBidCents: missing ? 0 : dollarsToCents(1 - (ask as number)),
    noAskCents: missing ? 0 : dollarsToCents(1 - (bid as number)),
    noBidSize: askSize,
    noAskSize: bidSize,
    stale: false,
    chainBreak: opts.chainBreak === true,
    failClosed: invalidBook || opts.chainBreak === true,
  };
  return {
    ticker: row.ticker,
    sourceOrdinal: opts.sourceOrdinal,
    quote,
    invalidBook,
  };
}

/** Preserve equal-timestamp ordering: sort by recv ms, then source ordinal. */
export function sortBboEventsStable(events: readonly AdaptedBboEvent[]): AdaptedBboEvent[] {
  return [...events].sort((a, b) => {
    if (a.quote.timestampMs !== b.quote.timestampMs) {
      return a.quote.timestampMs - b.quote.timestampMs;
    }
    return a.sourceOrdinal - b.sourceOrdinal;
  });
}

/**
 * As-of lookup for consumers that need a single book state.
 * keep-last among equal timestamps; does not mutate the event stream.
 */
export function asOfQuote(
  events: readonly AdaptedBboEvent[],
  timestampMs: number,
): AdaptedBboEvent | null {
  let best: AdaptedBboEvent | null = null;
  for (const e of events) {
    if (e.quote.timestampMs <= timestampMs) best = e;
    else break;
  }
  return best;
}
