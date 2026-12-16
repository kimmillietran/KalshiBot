import type { Direction, PathQuote } from "../actualManualTradePathChar/pathMetrics";
import { PRIMARY_QTY, FROZEN_P3 } from "./spec";
import { settlementNetCentsPerContract } from "./entryQuotes";
import { entryTakerFeeCents } from "./fees";
import { simulateFrozenP3 } from "./simulateP3";
import type { PairEconomics } from "./types";

export function evaluatePairEconomics(input: {
  treatedId: string;
  controlId: string;
  direction: Direction;
  treatedEntryCents: number;
  treatedOpenedAtMs: number;
  treatedCloseMs: number;
  treatedQuotes: readonly PathQuote[];
  controlEntryCents: number;
  controlOpenedAtMs: number;
  controlCloseMs: number;
  controlQuotes: readonly PathQuote[];
  treatedYesSettled: boolean | null;
  controlYesSettled: boolean | null;
  delayMs?: number;
}): PairEconomics {
  const delayMs = input.delayMs ?? FROZEN_P3.primaryDelayMs;

  const treatedP3 = simulateFrozenP3({
    episodeId: `${input.treatedId}:treated`,
    direction: input.direction,
    entryCents: input.treatedEntryCents,
    quantity: PRIMARY_QTY,
    openedAtMs: input.treatedOpenedAtMs,
    closeMs: input.treatedCloseMs,
    quotes: input.treatedQuotes,
    delayMs,
  });

  const controlP3 = simulateFrozenP3({
    episodeId: `${input.controlId}:control`,
    direction: input.direction,
    entryCents: input.controlEntryCents,
    quantity: PRIMARY_QTY,
    openedAtMs: input.controlOpenedAtMs,
    closeMs: input.controlCloseMs,
    quotes: input.controlQuotes,
    delayMs,
  });

  const tFee = entryTakerFeeCents({
    quantity: PRIMARY_QTY,
    priceCents: input.treatedEntryCents,
  });
  const cFee = entryTakerFeeCents({
    quantity: PRIMARY_QTY,
    priceCents: input.controlEntryCents,
  });

  const treatedSettle = settlementNetCentsPerContract({
    direction: input.direction,
    entryAskCents: input.treatedEntryCents,
    yesSettled: input.treatedYesSettled,
    entryFeeCents: tFee,
  });
  const controlSettle = settlementNetCentsPerContract({
    direction: input.direction,
    entryAskCents: input.controlEntryCents,
    yesSettled: input.controlYesSettled,
    entryFeeCents: cFee,
  });

  const treatedCpc = treatedP3.centsPerContract;
  const controlCpc = controlP3.centsPerContract;
  const paired =
    treatedCpc !== null && controlCpc !== null
      ? treatedCpc - controlCpc
      : null;

  return {
    treatedP3NetCpc: treatedCpc,
    controlP3NetCpc: controlCpc,
    pairedDeltaP3Cpc: paired,
    treatedSettlementNetCpc: treatedSettle,
    controlSettlementNetCpc: controlSettle,
    treatedAbsEvDollars1c:
      treatedCpc !== null ? treatedCpc / 100 : null,
    controlAbsEvDollars1c:
      controlCpc !== null ? controlCpc / 100 : null,
  };
}
