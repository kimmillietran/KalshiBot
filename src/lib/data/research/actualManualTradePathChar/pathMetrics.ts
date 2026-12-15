import {
  ADVERSE_THRESHOLDS_CENTS,
  FAVORABLE_THRESHOLDS_CENTS,
} from "./spec";

export type Direction = "long" | "short";

/** Sparse YES TOB sample (cents + sizes). Equal timestamps allowed in order. */
export type PathQuote = {
  timestampMs: number;
  yesBidCents: number;
  yesAskCents: number;
  yesBidSize: number;
  yesAskSize: number;
  failClosed: boolean;
};

export type ExcursionStats = {
  mfeCents: number | null;
  maeCents: number | null;
  timeToMfeMs: number | null;
  timeToMaeMs: number | null;
  mfeDollars: number | null;
  maeDollars: number | null;
  mfeDepthFeasible: boolean | null;
  maeDepthFeasible: boolean | null;
  validQuoteCount: number;
  skippedInvalidQuoteCount: number;
};

export type FirstPassageResult = {
  thresholdCents: number;
  reached: boolean;
  firstPassageMs: number | null;
  structurallyUnreachable: boolean;
  maxFavorableObservedCents: number | null;
  depthFeasibleAtPassage: boolean | null;
  note: string | null;
};

export type InvalidBookDurationStats = {
  holdInvalidMs: number;
  holdValidMs: number;
  holdSpanMs: number;
  holdInvalidFraction: number | null;
  lifecycleOutsideHoldInvalidMs: number;
  entryToCloseInvalidMs: number;
  entryToCloseSpanMs: number;
};

export type MatrixCell = {
  favorableCents: number;
  adverseCents: number;
  favBeforeAdv: boolean | null;
  note: string;
};

export function signedMarkCents(
  direction: Direction,
  referenceCents: number,
  quote: PathQuote,
): number | null {
  if (quote.failClosed) return null;
  if (direction === "long") return quote.yesBidCents - referenceCents;
  return referenceCents - quote.yesAskCents;
}

export function executableExitCents(
  direction: Direction,
  quote: PathQuote,
): number | null {
  if (quote.failClosed) return null;
  return direction === "long" ? quote.yesBidCents : quote.yesAskCents;
}

export function displayedExitSize(
  direction: Direction,
  quote: PathQuote,
): number {
  return direction === "long" ? quote.yesBidSize : quote.yesAskSize;
}


/** Last quote at or before tMs (array must be time-sorted). */
export function asOfQuote(
  quotes: readonly PathQuote[],
  tMs: number,
): PathQuote | null {
  let best: PathQuote | null = null;
  for (const q of quotes) {
    if (q.timestampMs <= tMs) best = q;
    else break;
  }
  return best;
}

/**
 * Quotes effective on (startMs, endMs], seeded with the prevailing as-of quote
 * stamped at startMs so change-BBO carry-forward is respected at window open.
 * When exclusiveStart is true, the seed is stamped at startMs+1 and in-window
 * quotes must be > startMs (post-exit continuation after liquidation).
 */
export function quotesForWindow(input: {
  quotes: readonly PathQuote[];
  startMs: number;
  endMs: number;
  exclusiveStart?: boolean;
}): PathQuote[] {
  const exclusive = input.exclusiveStart === true;
  const seedAt = exclusive ? input.startMs + 1 : input.startMs;
  if (seedAt > input.endMs) return [];
  const seed = asOfQuote(input.quotes, input.startMs);
  const out: PathQuote[] = [];
  if (seed) {
    out.push({ ...seed, timestampMs: seedAt });
  }
  for (const q of input.quotes) {
    if (q.timestampMs <= input.startMs || q.timestampMs > input.endMs) continue;
    // Skip duplicate stamp if seed already represents this event.
    if (seed && q.timestampMs === seed.timestampMs && q.timestampMs === seedAt) continue;
    out.push(q);
  }
  return out;
}

export function contractFavorableCapCents(
  direction: Direction,
  referenceCents: number,
): number {
  if (direction === "long") return Math.max(0, 100 - referenceCents);
  return Math.max(0, referenceCents);
}

function emptyExcursions(
  validQuoteCount = 0,
  skippedInvalidQuoteCount = 0,
): ExcursionStats {
  return {
    mfeCents: null,
    maeCents: null,
    timeToMfeMs: null,
    timeToMaeMs: null,
    mfeDollars: null,
    maeDollars: null,
    mfeDepthFeasible: null,
    maeDepthFeasible: null,
    validQuoteCount,
    skippedInvalidQuoteCount,
  };
}

export function computeExcursions(input: {
  direction: Direction;
  referenceCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  quotes: readonly PathQuote[];
  /** When true, window is (startMs, endMs] after liquidation. */
  exclusiveStart?: boolean;
}): ExcursionStats {
  let mfeCents: number | null = null;
  let maeCents: number | null = null;
  let timeToMfeMs: number | null = null;
  let timeToMaeMs: number | null = null;
  let mfeDollars: number | null = null;
  let maeDollars: number | null = null;
  let mfeDepthFeasible: boolean | null = null;
  let maeDepthFeasible: boolean | null = null;
  let validQuoteCount = 0;
  let skippedInvalidQuoteCount = 0;
  const windowQuotes = quotesForWindow({
    quotes: input.quotes,
    startMs: input.startMs,
    endMs: input.endMs,
    exclusiveStart: input.exclusiveStart,
  });

  for (const q of windowQuotes) {
    const mark = signedMarkCents(input.direction, input.referenceCents, q);
    if (mark === null) {
      skippedInvalidQuoteCount += 1;
      continue;
    }
    validQuoteCount += 1;
    const dollars = (mark / 100) * input.quantity;
    const t = q.timestampMs - input.startMs;
    const depthOk = displayedExitSize(input.direction, q) + 1e-9 >= input.quantity;
    if (mfeCents === null || mark > mfeCents) {
      mfeCents = mark;
      timeToMfeMs = t;
      mfeDollars = dollars;
      mfeDepthFeasible = depthOk;
    }
    if (maeCents === null || mark < maeCents) {
      maeCents = mark;
      timeToMaeMs = t;
      maeDollars = dollars;
      maeDepthFeasible = depthOk;
    }
  }

  return {
    mfeCents,
    maeCents,
    timeToMfeMs,
    timeToMaeMs,
    mfeDollars,
    maeDollars,
    mfeDepthFeasible,
    maeDepthFeasible,
    validQuoteCount,
    skippedInvalidQuoteCount,
  };
}

/** @deprecated Prefer computeExcursions({ referenceCents: entryCents, ... }). */
export function computeExcursionsFromEntry(input: {
  direction: Direction;
  entryCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  quotes: readonly PathQuote[];
}): ExcursionStats {
  return computeExcursions({
    direction: input.direction,
    referenceCents: input.entryCents,
    quantity: input.quantity,
    startMs: input.startMs,
    endMs: input.endMs,
    quotes: input.quotes,
  });
}

export type InventoryPoint = {
  fromMs: number;
  toMs: number;
  signedQty: number;
  avgCost: number;
};

export function computeHoldExcursionsSegmented(input: {
  direction: Direction;
  segments: readonly InventoryPoint[];
  quotes: readonly PathQuote[];
}): ExcursionStats {
  let mfeCents: number | null = null;
  let maeCents: number | null = null;
  let timeToMfeMs: number | null = null;
  let timeToMaeMs: number | null = null;
  let mfeDollars: number | null = null;
  let maeDollars: number | null = null;
  let mfeDepthFeasible: boolean | null = null;
  let maeDepthFeasible: boolean | null = null;
  let validQuoteCount = 0;
  let skippedInvalidQuoteCount = 0;
  const t0 = input.segments[0]?.fromMs ?? 0;

  for (const seg of input.segments) {
    if (Math.abs(seg.signedQty) < 1e-12) continue;
    const referenceCents = Math.round(seg.avgCost * 100);
    const qty = Math.abs(seg.signedQty);
    const segQuotes = quotesForWindow({
      quotes: input.quotes,
      startMs: seg.fromMs,
      endMs: seg.toMs,
    });
    for (const q of segQuotes) {
      const mark = signedMarkCents(input.direction, referenceCents, q);
      if (mark === null) {
        skippedInvalidQuoteCount += 1;
        continue;
      }
      validQuoteCount += 1;
      const dollars = (mark / 100) * qty;
      const t = q.timestampMs - t0;
      const depthOk = displayedExitSize(input.direction, q) + 1e-9 >= qty;
      if (mfeCents === null || mark > mfeCents) {
        mfeCents = mark;
        timeToMfeMs = t;
        mfeDollars = dollars;
        mfeDepthFeasible = depthOk;
      }
      if (maeCents === null || mark < maeCents) {
        maeCents = mark;
        timeToMaeMs = t;
        maeDollars = dollars;
        maeDepthFeasible = depthOk;
      }
    }
  }

  if (validQuoteCount === 0 && skippedInvalidQuoteCount === 0) {
    return emptyExcursions();
  }

  return {
    mfeCents,
    maeCents,
    timeToMfeMs,
    timeToMaeMs,
    mfeDollars,
    maeDollars,
    mfeDepthFeasible,
    maeDepthFeasible,
    validQuoteCount,
    skippedInvalidQuoteCount,
  };
}

export function measureInvalidBookDurations(input: {
  holdStartMs: number;
  holdEndMs: number;
  windowStartMs: number;
  windowEndMs: number;
  quotes: readonly PathQuote[];
  initialFailClosed: boolean | null;
}): InvalidBookDurationStats {
  const {
    holdStartMs,
    holdEndMs,
    windowStartMs,
    windowEndMs,
    quotes,
    initialFailClosed,
  } = input;

  const inWindow = quotes
    .filter((q) => q.timestampMs >= windowStartMs && q.timestampMs <= windowEndMs)
    .slice()
    .sort((a, b) => a.timestampMs - b.timestampMs);

  let holdInvalidMs = 0;
  let holdValidMs = 0;
  let entryToCloseInvalidMs = 0;
  let lifecycleOutsideHoldInvalidMs = 0;

  const holdSpanMs = Math.max(0, holdEndMs - holdStartMs);
  const entryToCloseSpanMs = Math.max(0, windowEndMs - windowStartMs);

  function addDuration(from: number, to: number, fail: boolean) {
    if (to <= from) return;
    const overlap = (a0: number, a1: number, b0: number, b1: number) =>
      Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
    const holdPart = overlap(from, to, holdStartMs, holdEndMs);
    const windowPart = overlap(from, to, windowStartMs, windowEndMs);
    const outsideHold = Math.max(0, windowPart - holdPart);
    if (fail) {
      holdInvalidMs += holdPart;
      entryToCloseInvalidMs += windowPart;
      lifecycleOutsideHoldInvalidMs += outsideHold;
    } else {
      holdValidMs += holdPart;
    }
  }

  let cursor = windowStartMs;
  let fail = initialFailClosed;
  for (const q of inWindow) {
    if (fail !== null) addDuration(cursor, q.timestampMs, fail);
    fail = q.failClosed;
    cursor = Math.max(cursor, q.timestampMs);
  }
  if (fail !== null) addDuration(cursor, windowEndMs, fail);

  return {
    holdInvalidMs,
    holdValidMs,
    holdSpanMs,
    holdInvalidFraction: holdSpanMs > 0 ? holdInvalidMs / holdSpanMs : null,
    lifecycleOutsideHoldInvalidMs,
    entryToCloseInvalidMs,
    entryToCloseSpanMs,
  };
}

export function firstPassage(input: {
  direction: Direction;
  entryCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  thresholdCents: number;
  quotes: readonly PathQuote[];
}): FirstPassageResult {
  const favorable = input.thresholdCents > 0;
  const cap = contractFavorableCapCents(input.direction, input.entryCents);
  const capBlocked = favorable && cap < input.thresholdCents;

  let maxFavorableObservedCents: number | null = null;
  let anyValid = false;
  const windowQuotes = quotesForWindow({
    quotes: input.quotes,
    startMs: input.startMs,
    endMs: input.endMs,
  });

  for (const q of windowQuotes) {
    const mark = signedMarkCents(input.direction, input.entryCents, q);
    if (mark === null) continue;
    anyValid = true;
    if (maxFavorableObservedCents === null || mark > maxFavorableObservedCents) {
      maxFavorableObservedCents = mark;
    }
  }

  if (capBlocked) {
    return {
      thresholdCents: input.thresholdCents,
      reached: false,
      firstPassageMs: null,
      structurallyUnreachable: true,
      maxFavorableObservedCents,
      depthFeasibleAtPassage: null,
      note: "contract_cap_below_threshold",
    };
  }

  if (!anyValid) {
    return {
      thresholdCents: input.thresholdCents,
      reached: false,
      firstPassageMs: null,
      structurallyUnreachable: true,
      maxFavorableObservedCents: null,
      depthFeasibleAtPassage: null,
      note: "no_valid_quotes_in_window",
    };
  }

  for (const q of windowQuotes) {
    const mark = signedMarkCents(input.direction, input.entryCents, q);
    if (mark === null) continue;
    const hit = favorable
      ? mark >= input.thresholdCents
      : mark <= input.thresholdCents;
    if (!hit) continue;
    const depthOk = displayedExitSize(input.direction, q) + 1e-9 >= input.quantity;
    return {
      thresholdCents: input.thresholdCents,
      reached: true,
      firstPassageMs: q.timestampMs - input.startMs,
      structurallyUnreachable: false,
      maxFavorableObservedCents,
      depthFeasibleAtPassage: depthOk,
      note: depthOk ? null : "reached_but_displayed_size_lt_qty",
    };
  }

  return {
    thresholdCents: input.thresholdCents,
    reached: false,
    firstPassageMs: null,
    structurallyUnreachable: false,
    maxFavorableObservedCents,
    depthFeasibleAtPassage: null,
    note: "not_reached",
  };
}

export function firstPassageSuite(input: {
  direction: Direction;
  entryCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  quotes: readonly PathQuote[];
}): { favorable: FirstPassageResult[]; adverse: FirstPassageResult[] } {
  return {
    favorable: FAVORABLE_THRESHOLDS_CENTS.map((th) =>
      firstPassage({ ...input, thresholdCents: th }),
    ),
    adverse: ADVERSE_THRESHOLDS_CENTS.map((th) =>
      firstPassage({ ...input, thresholdCents: th }),
    ),
  };
}

export function favorableBeforeAdverseMatrix(input: {
  favorable: readonly FirstPassageResult[];
  adverse: readonly FirstPassageResult[];
}): MatrixCell[] {
  const out: MatrixCell[] = [];
  for (const f of input.favorable) {
    for (const a of input.adverse) {
      if (f.structurallyUnreachable) {
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: null,
          note: "fav_structurally_unreachable",
        });
        continue;
      }
      if (!f.reached && !a.reached) {
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: null,
          note: "neither_reached",
        });
      } else if (!f.reached) {
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: false,
          note: "adverse_only_or_fav_missing",
        });
      } else if (!a.reached) {
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: true,
          note: "favorable_only",
        });
      } else if ((f.firstPassageMs as number) === (a.firstPassageMs as number)) {
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: null,
          note: "ambiguous_equal_timestamp",
        });
      } else {
        const fb = (f.firstPassageMs as number) < (a.firstPassageMs as number);
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: fb,
          note: fb ? "fav_before_adv" : "adv_before",
        });
      }
    }
  }
  return out;
}

export function captureRatio(input: {
  realizedCentsPerContract: number;
  mfeCents: number | null;
}): number | null {
  if (input.mfeCents === null || input.mfeCents <= 0) return null;
  return input.realizedCentsPerContract / input.mfeCents;
}

export const EXIT_POLICY_SELECTION_NOTE =
  "First-passage / fav-before-adverse matrices are descriptive path facts. "
  + "Do not evaluate prospective exit policies only on the subset that eventually "
  + "reached a favorable threshold — that selection is only knowable ex post.";
