import {
  asOfQuote,
  displayedExitSize,
  executableExitCents,
  quotesForWindow,
  signedMarkCents,
  type Direction,
  type PathQuote,
} from "../actualManualTradePathChar/pathMetrics";
import { MEANINGFUL_MOVE_CENTS } from "./spec";
import type { EntryFillKind, LookbackSnapshot, TimingForward } from "./types";

/**
 * Side-aligned aggressive acquisition price in YES-cents space (path-char convention):
 * - long (buy YES): executable ask
 * - short (sell YES): executable bid
 */
export function acquisitionAskCents(
  direction: Direction,
  quote: PathQuote,
): number | null {
  if (quote.failClosed) return null;
  return direction === "long" ? quote.yesAskCents : quote.yesBidCents;
}

export function acquisitionAskSize(
  direction: Direction,
  quote: PathQuote,
): number {
  return direction === "long" ? quote.yesAskSize : quote.yesBidSize;
}

export function spreadCents(quote: PathQuote): number | null {
  if (quote.failClosed) return null;
  return quote.yesAskCents - quote.yesBidCents;
}

export function attemptEntry(input: {
  direction: Direction;
  qty: number;
  decisionMs: number;
  closeMs: number;
  quotes: readonly PathQuote[];
}): {
  fillKind: EntryFillKind;
  entryMs: number | null;
  askCents: number | null;
  note: string | null;
} {
  if (input.decisionMs > input.closeMs) {
    return {
      fillKind: "miss_closed",
      entryMs: null,
      askCents: null,
      note: "decision_after_close",
    };
  }
  const q = asOfQuote(input.quotes, input.decisionMs);
  if (!q || q.failClosed) {
    return {
      fillKind: "miss_invalid_book",
      entryMs: input.decisionMs,
      askCents: null,
      note: "fail_closed_or_missing",
    };
  }
  const ask = acquisitionAskCents(input.direction, q);
  if (ask === null) {
    return {
      fillKind: "miss_no_ask",
      entryMs: input.decisionMs,
      askCents: null,
      note: "no_ask",
    };
  }
  const size = acquisitionAskSize(input.direction, q);
  if (size + 1e-9 < input.qty) {
    return {
      fillKind: "miss_depth",
      entryMs: input.decisionMs,
      askCents: ask,
      note: "displayed_ask_lt_qty",
    };
  }
  return {
    fillKind: "filled",
    entryMs: input.decisionMs,
    askCents: ask,
    note: null,
  };
}

export function buildLookbacks(input: {
  direction: Direction;
  entryMs: number;
  entryAskCents: number;
  lookbackMs: readonly number[];
  quotes: readonly PathQuote[];
}): LookbackSnapshot[] {
  return input.lookbackMs.map((lb) => {
    const asOfMs = input.entryMs - lb;
    const q = asOfQuote(input.quotes, asOfMs);
    if (!q || q.failClosed) {
      return {
        lookbackMs: lb,
        asOfMs,
        askCents: null,
        bidCents: null,
        spreadCents: null,
        askSize: null,
        sideAlignedAskMoveCents: null,
        failClosed: true,
      };
    }
    const ask = acquisitionAskCents(input.direction, q);
    const move =
      ask === null ? null : input.entryAskCents - ask;
    return {
      lookbackMs: lb,
      asOfMs,
      askCents: ask,
      bidCents: q.yesBidCents,
      spreadCents: spreadCents(q),
      askSize: acquisitionAskSize(input.direction, q),
      sideAlignedAskMoveCents: move,
      failClosed: false,
    };
  });
}

export function forwardTiming(input: {
  direction: Direction;
  entryCents: number;
  entryMs: number;
  endMs: number;
  qty: number;
  quotes: readonly PathQuote[];
  meaningfulCents?: number;
}): TimingForward {
  const meaningful = input.meaningfulCents ?? MEANINGFUL_MOVE_CENTS;
  const window = quotesForWindow({
    quotes: input.quotes,
    startMs: input.entryMs,
    endMs: input.endMs,
  });
  let mfe: number | null = null;
  let mae: number | null = null;
  let timeToMeaningful: number | null = null;

  for (const q of window) {
    const mark = signedMarkCents(input.direction, input.entryCents, q);
    if (mark === null) continue;
    const depthOk = displayedExitSize(input.direction, q) + 1e-9 >= input.qty;
    if (!depthOk) continue;
    if (mfe === null || mark > mfe) mfe = mark;
    if (mae === null || mark < mae) mae = mark;
    if (timeToMeaningful === null && Math.abs(mark) >= meaningful) {
      timeToMeaningful = q.timestampMs - input.entryMs;
    }
  }

  return {
    mfeCents: mfe,
    maeCents: mae,
    timeToMeaningfulMoveMs: timeToMeaningful,
    meaningfulMoveCents: meaningful,
  };
}

/**
 * Actual fill vs aggressive acquisition at entry.
 * Long: fill − ask (negative = better than ask / maker).
 * Short: fill − bid (positive = better than bid / maker).
 * Maker improvement is reported but not credited as timing skill.
 */
export function actualFillVsAskCents(input: {
  direction: Direction;
  actualFillCents: number;
  entryMs: number;
  quotes: readonly PathQuote[];
}): number | null {
  const q = asOfQuote(input.quotes, input.entryMs);
  if (!q || q.failClosed) return null;
  const aggressive = acquisitionAskCents(input.direction, q);
  if (aggressive === null) return null;
  return input.actualFillCents - aggressive;
}

/**
 * Fee-adjusted hold-to-settlement ¢/contract in YES-cents space.
 * Long: (100|0) − entry − fee. Short: entry − (100|0) − fee when YES settles 1|0.
 */
export function settlementNetCentsPerContract(input: {
  direction: Direction;
  entryAskCents: number;
  yesSettled: boolean | null;
  entryFeeCents: number;
}): number | null {
  if (input.yesSettled === null) return null;
  if (input.direction === "long") {
    const payout = input.yesSettled ? 100 : 0;
    return payout - input.entryAskCents - input.entryFeeCents;
  }
  const cover = input.yesSettled ? 100 : 0;
  return input.entryAskCents - cover - input.entryFeeCents;
}

export { executableExitCents, asOfQuote };
