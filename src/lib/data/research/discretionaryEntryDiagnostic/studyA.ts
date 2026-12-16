import type { Direction, PathQuote } from "../actualManualTradePathChar/pathMetrics";
import {
  DELAYED_ENTRY_MS,
  LOOKBACK_MS,
  PRIMARY_QTY,
  FROZEN_P3,
} from "./spec";
import {
  actualFillVsAskCents,
  attemptEntry,
  buildLookbacks,
  forwardTiming,
  settlementNetCentsPerContract,
} from "./entryQuotes";
import { entryTakerFeeCents } from "./fees";
import { simulateFrozenP3 } from "./simulateP3";
import type { DelayedEntryResult, StudyAEpisode } from "./types";

export type StudyAInput = {
  episodeId: string;
  direction: Direction;
  marketTicker: string;
  tradingDateEt: string;
  openedAtMs: number;
  closeMs: number;
  actualEntryCents: number;
  actualQty: number;
  actualNetDollars: number;
  actualFeesDollars: number;
  quotes: readonly PathQuote[];
  yesSettled: boolean | null;
  delayMs?: number;
};

export function evaluateStudyAEpisode(input: StudyAInput): StudyAEpisode {
  const p3Delay = input.delayMs ?? FROZEN_P3.primaryDelayMs;
  const entryAskGap = actualFillVsAskCents({
    direction: input.direction,
    actualFillCents: input.actualEntryCents,
    entryMs: input.openedAtMs,
    quotes: input.quotes,
  });

  const lookbacks = buildLookbacks({
    direction: input.direction,
    entryMs: input.openedAtMs,
    entryAskCents: input.actualEntryCents,
    lookbackMs: LOOKBACK_MS,
    quotes: input.quotes,
  });

  const forward = forwardTiming({
    direction: input.direction,
    entryCents: input.actualEntryCents,
    entryMs: input.openedAtMs,
    endMs: input.closeMs,
    qty: PRIMARY_QTY,
    quotes: input.quotes,
  });

  const delayedEntries: DelayedEntryResult[] = DELAYED_ENTRY_MS.map((d) => {
    const decisionMs = input.openedAtMs + d;
    const attempt = attemptEntry({
      direction: input.direction,
      qty: PRIMARY_QTY,
      decisionMs,
      closeMs: input.closeMs,
      quotes: input.quotes,
    });
    if (attempt.fillKind !== "filled" || attempt.entryMs === null || attempt.askCents === null) {
      return {
        delayMs: d,
        fillKind: attempt.fillKind,
        entryMs: attempt.entryMs,
        entryAskCents: attempt.askCents,
        actualFillVsAskCents: null,
        p3NetCentsPerContract: null,
        p3NetDollars: null,
        p3Outcome: null,
        settlementNetCentsPerContract: null,
        note: attempt.note,
      };
    }

    const p3 = simulateFrozenP3({
      episodeId: `${input.episodeId}:delay${d}`,
      direction: input.direction,
      entryCents: attempt.askCents,
      quantity: PRIMARY_QTY,
      openedAtMs: attempt.entryMs,
      closeMs: input.closeMs,
      quotes: input.quotes,
      delayMs: p3Delay,
    });

    const feeC = entryTakerFeeCents({
      quantity: PRIMARY_QTY,
      priceCents: attempt.askCents,
    });
    const settleCpc = settlementNetCentsPerContract({
      direction: input.direction,
      entryAskCents: attempt.askCents,
      yesSettled: input.yesSettled,
      entryFeeCents: feeC,
    });

    return {
      delayMs: d,
      fillKind: "filled",
      entryMs: attempt.entryMs,
      entryAskCents: attempt.askCents,
      actualFillVsAskCents: entryAskGap,
      p3NetCentsPerContract: p3.centsPerContract,
      p3NetDollars: p3.netDollars,
      p3Outcome: p3.outcome,
      settlementNetCentsPerContract: settleCpc,
      note: p3.note,
    };
  });

  return {
    episodeId: input.episodeId,
    direction: input.direction,
    marketTicker: input.marketTicker,
    tradingDateEt: input.tradingDateEt,
    openedAtMs: input.openedAtMs,
    closeMs: input.closeMs,
    actualEntryCents: input.actualEntryCents,
    actualQty: input.actualQty,
    actualNetDollars: input.actualNetDollars,
    actualFeesDollars: input.actualFeesDollars,
    lookbacks,
    forward,
    actualFillVsAskCents: entryAskGap,
    delayedEntries,
  };
}
