import {
  CAUSAL_PATH_ADVERSE_THRESHOLDS_CENTS,
  CAUSAL_PATH_FAVORABLE_THRESHOLDS_CENTS,
  type FirstPassageStatus,
} from "./spec";
import type {
  FirstPassageCell,
  PathPoint,
  PathSummary,
  TradeSide,
} from "./types";

export function isStructurallyUnreachableFavorable(
  referenceAskCents: number,
  favorableCents: number,
): boolean {
  return referenceAskCents + favorableCents > 100;
}

export function isStructurallyUnreachableAdverse(
  referenceAskCents: number,
  adverseCents: number,
): boolean {
  return referenceAskCents - adverseCents < 0;
}

/**
 * Walk executable bid path after t (points with timestampMs > t).
 * Ask-referenced excursion = bid - A0; bid-to-bid = bid - B0.
 */
export function computePathSummary(input: {
  marketTicker: string;
  utcDayKey: string;
  side: TradeSide;
  referenceAskCents: number;
  referenceBidCents: number;
  observationTimestampMs: number;
  points: readonly PathPoint[];
}): PathSummary {
  let mfeAsk = 0;
  let maeAsk = 0;
  let mfeBid = 0;
  let maeBid = 0;
  let timeToMfeMs: number | null = null;
  let timeToMaeMs: number | null = null;
  let gapEventCount = 0;
  let censorReason: string | null = null;

  const tauFavorable = new Map<number, number | null>();
  const tauAdverse = new Map<number, number | null>();
  for (const k of CAUSAL_PATH_FAVORABLE_THRESHOLDS_CENTS) {
    tauFavorable.set(k, null);
  }
  for (const m of CAUSAL_PATH_ADVERSE_THRESHOLDS_CENTS) {
    tauAdverse.set(m, null);
  }

  let sawUnobservable = false;
  let unobservableBeforeHit = false;

  for (const p of input.points) {
    if (p.timestampMs <= input.observationTimestampMs) continue;
    if (p.gap) gapEventCount += 1;
    if (p.failClosed || p.chainBreak) {
      censorReason = p.failClosed ? "path-censored-fail-closed" : "path-censored-chain-break";
      // If neither threshold hit yet for a pair, ordering becomes unobservable.
      sawUnobservable = true;
      break;
    }
    if (p.executableBidCents == null) {
      // Non-executable (size gap): skip for MFE/MAE and first-passage clocks.
      // Size gaps alone do not censor the path; only failClosed / chainBreak do.
      // gapEventCount still records gap frequency for reconstruction audits.
      continue;
    }
    const bid = p.executableBidCents;
    const askExc = bid - input.referenceAskCents;
    const bidExc = bid - input.referenceBidCents;
    const dt = p.timestampMs - input.observationTimestampMs;

    if (askExc > mfeAsk) {
      mfeAsk = askExc;
      timeToMfeMs = dt;
    }
    if (askExc < -maeAsk) {
      maeAsk = -askExc;
      timeToMaeMs = dt;
    }
    if (bidExc > mfeBid) mfeBid = bidExc;
    if (bidExc < -maeBid) maeBid = -bidExc;

    for (const k of CAUSAL_PATH_FAVORABLE_THRESHOLDS_CENTS) {
      if (tauFavorable.get(k) == null && askExc >= k) {
        tauFavorable.set(k, dt);
      }
    }
    for (const m of CAUSAL_PATH_ADVERSE_THRESHOLDS_CENTS) {
      if (tauAdverse.get(m) == null && askExc <= -m) {
        tauAdverse.set(m, dt);
      }
    }
  }

  // If path ended with lingering size gaps and no further executable bids after
  // observation, and neither threshold hit — mark unobservable only when a gap
  // occurred before any hit (conservative: gaps after first hit do not rewrite).
  if (sawUnobservable) {
    unobservableBeforeHit = true;
  }

  const firstPassages: FirstPassageCell[] = [];
  for (const k of CAUSAL_PATH_FAVORABLE_THRESHOLDS_CENTS) {
    for (const m of CAUSAL_PATH_ADVERSE_THRESHOLDS_CENTS) {
      let status: FirstPassageStatus;
      const tf = tauFavorable.get(k) ?? null;
      const ta = tauAdverse.get(m) ?? null;
      const favUnreach = isStructurallyUnreachableFavorable(
        input.referenceAskCents,
        k,
      );
      const advUnreach = isStructurallyUnreachableAdverse(
        input.referenceAskCents,
        m,
      );

      if (favUnreach && advUnreach) {
        status = "structurally-unreachable";
      } else if (favUnreach) {
        // Favorable impossible; adverse may still be reached.
        if (ta != null) status = "adverse-first";
        else if (unobservableBeforeHit) status = "unobservable-ordering";
        else status = "structurally-unreachable";
      } else if (advUnreach) {
        if (tf != null) status = "favorable-first";
        else if (unobservableBeforeHit) status = "unobservable-ordering";
        else status = "structurally-unreachable";
      } else if (tf != null && ta != null) {
        status = tf < ta ? "favorable-first" : ta < tf ? "adverse-first" : "unobservable-ordering";
      } else if (tf != null) {
        status = "favorable-first";
      } else if (ta != null) {
        status = "adverse-first";
      } else if (unobservableBeforeHit) {
        status = "unobservable-ordering";
      } else {
        status = "neither-by-close";
      }

      firstPassages.push({
        favorableCents: k,
        adverseCents: m,
        status,
        tauFavorableMs: tf,
        tauAdverseMs: ta,
      });
    }
  }

  return {
    marketTicker: input.marketTicker,
    utcDayKey: input.utcDayKey,
    side: input.side,
    referenceAskCents: input.referenceAskCents,
    referenceBidCents: input.referenceBidCents,
    mfeAskRefCents: mfeAsk,
    maeAskRefCents: maeAsk,
    mfeBidToBidCents: mfeBid,
    maeBidToBidCents: maeBid,
    timeToMfeMs,
    timeToMaeMs,
    firstPassages,
    censorReason,
    eventCount: input.points.filter((p) => p.timestampMs > input.observationTimestampMs)
      .length,
    gapEventCount,
  };
}
