import type { Direction } from "../actualManualTradePathChar/pathMetrics";
import { settlementNetCentsPerContract } from "./entryQuotes";
import { entryTakerFeeCents } from "./fees";
import { PRIMARY_QTY } from "./spec";
import type { DirectionalStats } from "./types";

export type DirectionalRow = {
  direction: Direction;
  entryAskCents: number;
  yesSettled: boolean | null;
};

export function favorableSettlement(input: {
  direction: Direction;
  yesSettled: boolean | null;
}): boolean | null {
  if (input.yesSettled === null) return null;
  return input.direction === "long" ? input.yesSettled : !input.yesSettled;
}

export function aggregateDirectional(
  rows: readonly DirectionalRow[],
): DirectionalStats {
  const resolved = rows.filter((r) => r.yesSettled !== null);
  if (resolved.length === 0) {
    return {
      n: 0,
      favorableSettlementFreq: null,
      meanAcquisitionAsk: null,
      meanSettlementEvCpc: null,
    };
  }

  let fav = 0;
  let askSum = 0;
  let evSum = 0;
  let evN = 0;

  for (const r of resolved) {
    const f = favorableSettlement(r);
    if (f) fav += 1;
    askSum += r.entryAskCents;
    const fee = entryTakerFeeCents({
      quantity: PRIMARY_QTY,
      priceCents: r.entryAskCents,
    });
    const ev = settlementNetCentsPerContract({
      direction: r.direction,
      entryAskCents: r.entryAskCents,
      yesSettled: r.yesSettled,
      entryFeeCents: fee,
    });
    if (ev !== null) {
      evSum += ev;
      evN += 1;
    }
  }

  return {
    n: resolved.length,
    favorableSettlementFreq: fav / resolved.length,
    meanAcquisitionAsk: askSum / resolved.length,
    meanSettlementEvCpc: evN > 0 ? evSum / evN : null,
  };
}
