import {
  computeKalshiScheduleFeeCents,
  KALSHI_FEE_SCHEDULE_ROLE,
  KALSHI_FEE_SCHEDULE_VARIANT,
} from "@/lib/data/backtesting/costModel/computeKalshiScheduleFeeCents";

import { EARLY_BAIL_OBSERVABILITY_TOLERANCE_MS } from "./spec";
import type { PathPrint } from "./types";

export function standardTakerFeeCents(priceCents: number, quantity = 1): number {
  return computeKalshiScheduleFeeCents({
    quantity,
    priceCents,
    role: KALSHI_FEE_SCHEDULE_ROLE.TAKER,
    schedule: KALSHI_FEE_SCHEDULE_VARIANT.STANDARD,
  });
}

export function perContractNet(input: {
  entryPriceCents: number;
  exitPriceCents: number;
  exitIsSettlement: boolean;
}): { entryFee: number; exitFee: number; net: number } {
  const entryFee = standardTakerFeeCents(input.entryPriceCents);
  const exitFee = input.exitIsSettlement
    ? 0
    : standardTakerFeeCents(input.exitPriceCents);
  return {
    entryFee,
    exitFee,
    net: input.exitPriceCents - input.entryPriceCents - entryFee - exitFee,
  };
}

export function unresolvedBounds(entryPriceCents: number): {
  lower: number;
  upper: number;
} {
  const fee = standardTakerFeeCents(entryPriceCents);
  return {
    lower: 0 - entryPriceCents - fee,
    upper: 100 - entryPriceCents - fee,
  };
}

export type DelayedFill = {
  timestampMs: number;
  bidCents: number;
  /** True when fill used observability tolerance before intended time. */
  matchedWithTolerance: boolean;
};

/**
 * First eligible bid after decision+delay. earliestAccept =
 * max(decision, intended − tolerance). Never before decision.
 */
export function findDelayedBidFill(input: {
  prints: readonly PathPrint[];
  decisionTimestampMs: number;
  delayMs: number;
  closeTimeMs: number;
  quantity?: number;
}): DelayedFill | null {
  const qty = input.quantity ?? 1;
  const intended = input.decisionTimestampMs + input.delayMs;
  const earliestAccept = Math.max(
    input.decisionTimestampMs,
    intended - EARLY_BAIL_OBSERVABILITY_TOLERANCE_MS,
  );
  for (const p of input.prints) {
    if (p.timestampMs < earliestAccept) continue;
    if (p.timestampMs > input.closeTimeMs) break;
    if (p.failClosed || p.chainBreak) break;
    if (p.executableBidCents == null) continue;
    if (p.bidSize < qty) continue;
    return {
      timestampMs: p.timestampMs,
      bidCents: p.executableBidCents,
      matchedWithTolerance: p.timestampMs < intended,
    };
  }
  return null;
}
