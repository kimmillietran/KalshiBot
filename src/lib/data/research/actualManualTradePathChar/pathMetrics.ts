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
  /** Max favorable excursion in cents per contract (bid for long, ask for short). */
  mfeCents: number | null;
  maeCents: number | null;
  timeToMfeMs: number | null;
  timeToMaeMs: number | null;
  /** Dollar excursion using remaining qty at each quote (signed favorable +). */
  mfeDollars: number | null;
  maeDollars: number | null;
};

export type FirstPassageResult = {
  thresholdCents: number;
  reached: boolean;
  firstPassageMs: number | null;
  structurallyUnreachable: boolean;
  depthFeasibleAtPassage: boolean | null;
  note: string | null;
};

/**
 * Signed per-contract mark vs entry using the executable exit quote:
 * long → yes bid; short → yes ask. Positive = favorable.
 */
export function signedMarkCents(
  direction: Direction,
  entryCents: number,
  quote: PathQuote,
): number | null {
  if (quote.failClosed) return null;
  if (direction === "long") return quote.yesBidCents - entryCents;
  return entryCents - quote.yesAskCents;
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

/**
 * Walk quotes in [startMs, endMs] with fixed entryCents and qty for MFE/MAE.
 * For changing exposure, callers should segment or use computeHoldExcursionsWeighted.
 */
export function computeExcursions(input: {
  direction: Direction;
  entryCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  quotes: readonly PathQuote[];
}): ExcursionStats {
  let mfeCents: number | null = null;
  let maeCents: number | null = null;
  let timeToMfeMs: number | null = null;
  let timeToMaeMs: number | null = null;
  let mfeDollars: number | null = null;
  let maeDollars: number | null = null;

  for (const q of input.quotes) {
    if (q.timestampMs < input.startMs || q.timestampMs > input.endMs) continue;
    const mark = signedMarkCents(input.direction, input.entryCents, q);
    if (mark === null) continue;
    const dollars = (mark / 100) * input.quantity;
    const t = q.timestampMs - input.startMs;
    if (mfeCents === null || mark > mfeCents) {
      mfeCents = mark;
      timeToMfeMs = t;
      mfeDollars = dollars;
    }
    if (maeCents === null || mark < maeCents) {
      maeCents = mark;
      timeToMaeMs = t;
      maeDollars = dollars;
    }
  }

  return { mfeCents, maeCents, timeToMfeMs, timeToMaeMs, mfeDollars, maeDollars };
}

export type InventoryPoint = {
  fromMs: number;
  toMs: number;
  /** Signed YES inventory (long +, short −). */
  signedQty: number;
  /** Average cost of current inventory in dollars [0,1]. */
  avgCost: number;
};

/**
 * Piecewise hold excursions using inventory segments (scale-in/out aware).
 * Mark uses avgCost; dollars use |signedQty|.
 */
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
  const t0 = input.segments[0]?.fromMs ?? 0;

  for (const seg of input.segments) {
    if (Math.abs(seg.signedQty) < 1e-12) continue;
    const entryCents = Math.round(seg.avgCost * 100);
    const qty = Math.abs(seg.signedQty);
    for (const q of input.quotes) {
      if (q.timestampMs < seg.fromMs || q.timestampMs > seg.toMs) continue;
      const mark = signedMarkCents(input.direction, entryCents, q);
      if (mark === null) continue;
      const dollars = (mark / 100) * qty;
      const t = q.timestampMs - t0;
      if (mfeCents === null || mark > mfeCents) {
        mfeCents = mark;
        timeToMfeMs = t;
        mfeDollars = dollars;
      }
      if (maeCents === null || mark < maeCents) {
        maeCents = mark;
        timeToMaeMs = t;
        maeDollars = dollars;
      }
    }
  }

  return { mfeCents, maeCents, timeToMfeMs, timeToMaeMs, mfeDollars, maeDollars };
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
  for (const q of input.quotes) {
    if (q.timestampMs < input.startMs || q.timestampMs > input.endMs) continue;
    const mark = signedMarkCents(input.direction, input.entryCents, q);
    if (mark === null) continue;
    const hit = favorable ? mark >= input.thresholdCents : mark <= input.thresholdCents;
    if (!hit) continue;
    const depthOk = displayedExitSize(input.direction, q) + 1e-9 >= input.quantity;
    return {
      thresholdCents: input.thresholdCents,
      reached: true,
      firstPassageMs: q.timestampMs - input.startMs,
      structurallyUnreachable: false,
      depthFeasibleAtPassage: depthOk,
      note: depthOk ? null : "reached_but_displayed_size_lt_qty",
    };
  }
  // Structurally unreachable: never had a valid book in window.
  let anyValid = false;
  for (const q of input.quotes) {
    if (q.timestampMs < input.startMs || q.timestampMs > input.endMs) continue;
    if (signedMarkCents(input.direction, input.entryCents, q) !== null) {
      anyValid = true;
      break;
    }
  }
  return {
    thresholdCents: input.thresholdCents,
    reached: false,
    firstPassageMs: null,
    structurallyUnreachable: !anyValid,
    depthFeasibleAtPassage: null,
    note: anyValid ? "not_reached" : "no_valid_quotes_in_window",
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

/**
 * Favorable-before-adverse: for each (fav, adv) pair, whether fav first passage
 * occurs strictly before adv first passage (both must be reached).
 */
export function favorableBeforeAdverseMatrix(input: {
  favorable: readonly FirstPassageResult[];
  adverse: readonly FirstPassageResult[];
}): Array<{
  favorableCents: number;
  adverseCents: number;
  favBeforeAdv: boolean | null;
  note: string;
}> {
  const out: Array<{
    favorableCents: number;
    adverseCents: number;
    favBeforeAdv: boolean | null;
    note: string;
  }> = [];
  for (const f of input.favorable) {
    for (const a of input.adverse) {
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
      } else {
        const fb =
          (f.firstPassageMs as number) < (a.firstPassageMs as number);
        out.push({
          favorableCents: f.thresholdCents,
          adverseCents: a.thresholdCents,
          favBeforeAdv: fb,
          note: fb ? "fav_before_adv" : "adv_before_or_tie",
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
