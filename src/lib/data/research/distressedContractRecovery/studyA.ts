/**
 * Study A — Distressed contract recovery (hermetic core).
 * First causally eligible opportunity per (market, side, band).
 */

import { classifyPriceBand, classifyRemainingTime } from "./bands";
import { computeDistressedSettlementFeeCents, computeDistressedTakerFeeCents } from "./fees";
import {
  asOfDistressedQuote,
  quotesForWindow,
  sideAskCents,
  sideAskSize,
  sideBidCents,
  sideBidSize,
  type ContractSide,
  type DistressedQuote,
} from "./quotes";
import {
  FROZEN_EXIT_TARGETS_CENTS,
  RECOVERY_PERSISTENCE_MS,
  RECOVERY_TARGETS_CENTS,
  STUDY_A_BUY_QTY,
  type PriceBandId,
  type RemainingTimeBucketId,
} from "./spec";

export type SettlementOutcome = "win" | "lose" | "unresolved";

export type StudyAOpportunity = {
  marketTicker: string;
  side: ContractSide;
  bandId: PriceBandId;
  opportunityMs: number;
  acquisitionAskCents: number;
  askSize: number;
  remainingMs: number;
  remainingBucket: RemainingTimeBucketId;
  subCentAsk: boolean;
  bidAtAcquisitionCents: number | null;
  bidSizeAtAcquisition: number | null;
  noBidAtAcquisition: boolean;
};

export type RecoveryHit = {
  targetCents: number;
  reached: boolean;
  firstPassageMs: number | null;
  depthFeasible: boolean | null;
  maxFavorableBidCents: number | null;
  persistence: Record<string, boolean | null>;
};

export type StudyAPathMetrics = {
  opportunity: StudyAOpportunity;
  settlement: SettlementOutcome;
  settlementPnlDollars: number | null;
  entryFeeCents: number;
  recoveries: RecoveryHit[];
  noBidDurationMs: number;
  noBidEventCount: number;
  maxFavorableBidCents: number | null;
  exitTargetNets: Record<string, number | null>;
};

function hasAskDepth(size: number | null, qty: number): boolean {
  return size !== null && Number.isFinite(size) && size + 1e-9 >= qty;
}

/**
 * Scan chronological quotes for the first eligible opportunity in each band
 * for one (market, side). Quotes must be stably sorted.
 */
export function findFirstOpportunitiesByBand(input: {
  marketTicker: string;
  side: ContractSide;
  quotes: readonly DistressedQuote[];
  closeMs: number;
  buyQty?: number;
}): StudyAOpportunity[] {
  const buyQty = input.buyQty ?? STUDY_A_BUY_QTY;
  const seen = new Set<PriceBandId>();
  const out: StudyAOpportunity[] = [];

  for (const q of input.quotes) {
    if (q.timestampMs > input.closeMs) break;
    if (q.failClosed) continue;
    const ask = sideAskCents(input.side, q);
    if (ask === null) continue;
    const band = classifyPriceBand(ask);
    if (band === null || seen.has(band)) continue;
    const askSize = sideAskSize(input.side, q);
    if (!hasAskDepth(askSize, buyQty)) continue;

    const remainingMs = input.closeMs - q.timestampMs;
    const remainingBucket = classifyRemainingTime(remainingMs);
    if (remainingBucket === null) continue;

    const bid = sideBidCents(input.side, q);
    const bidSize = sideBidSize(input.side, q);
    const noBid =
      bid === null
      || bid <= 0
      || bidSize === null
      || bidSize <= 0
      || q.invalidReason === "no_bid";

    seen.add(band);
    out.push({
      marketTicker: input.marketTicker,
      side: input.side,
      bandId: band,
      opportunityMs: q.timestampMs,
      acquisitionAskCents: ask,
      askSize: askSize as number,
      remainingMs,
      remainingBucket,
      subCentAsk: input.side === "yes" ? q.subCentAsk : q.subCentBid,
      bidAtAcquisitionCents: bid,
      bidSizeAtAcquisition: bidSize,
      noBidAtAcquisition: noBid,
    });
    if (seen.size === 3) break;
  }
  return out;
}

function bidPersistsAtLeast(input: {
  quotes: readonly DistressedQuote[];
  side: ContractSide;
  hitMs: number;
  endMs: number;
  targetCents: number;
  persistMs: number;
}): boolean | null {
  const until = input.hitMs + input.persistMs;
  if (until > input.endMs) return null;
  const window = quotesForWindow({
    quotes: input.quotes,
    startMs: input.hitMs,
    endMs: until,
  });
  if (window.length === 0) return null;
  // Continuous as-of: every seeded/change point in [hit, hit+persist] must have bid ≥ target.
  for (const q of window) {
    if (q.failClosed) return false;
    const bid = sideBidCents(input.side, q);
    if (bid === null || bid < input.targetCents) return false;
  }
  // Also check as-of at the persistence endpoint.
  const endQ = asOfDistressedQuote(input.quotes, until);
  if (!endQ || endQ.failClosed) return false;
  const endBid = sideBidCents(input.side, endQ);
  if (endBid === null || endBid < input.targetCents) return false;
  return true;
}

export function measureRecoveries(input: {
  side: ContractSide;
  acquisitionAskCents: number;
  startMs: number;
  endMs: number;
  quotes: readonly DistressedQuote[];
  buyQty?: number;
}): {
  recoveries: RecoveryHit[];
  maxFavorableBidCents: number | null;
  noBidDurationMs: number;
  noBidEventCount: number;
} {
  const buyQty = input.buyQty ?? STUDY_A_BUY_QTY;
  const window = quotesForWindow({
    quotes: input.quotes,
    startMs: input.startMs,
    endMs: input.endMs,
  });

  let maxBid: number | null = null;
  let noBidDurationMs = 0;
  let noBidEventCount = 0;
  let prevMs = input.startMs;
  let prevNoBid = false;

  for (const q of window) {
    const bid = q.failClosed ? null : sideBidCents(input.side, q);
    const bidSize = q.failClosed ? null : sideBidSize(input.side, q);
    const noBid =
      bid === null
      || bid <= 0
      || bidSize === null
      || bidSize <= 0;
    if (noBid) {
      noBidEventCount += 1;
      // Accrue [prevMs, q) whenever the prior as-of state was already no-bid.
      if (prevNoBid) noBidDurationMs += Math.max(0, q.timestampMs - prevMs);
    } else {
      // Closing a no-bid stretch: accrue through this quote timestamp.
      if (prevNoBid) noBidDurationMs += Math.max(0, q.timestampMs - prevMs);
      if (maxBid === null || bid! > maxBid) {
        maxBid = bid;
      }
    }
    prevNoBid = noBid;
    prevMs = q.timestampMs;
  }
  if (prevNoBid) noBidDurationMs += Math.max(0, input.endMs - prevMs);

  const recoveries: RecoveryHit[] = RECOVERY_TARGETS_CENTS.map((target) => {
    const eligible = target > input.acquisitionAskCents;
    if (!eligible) {
      return {
        targetCents: target,
        reached: false,
        firstPassageMs: null,
        depthFeasible: null,
        maxFavorableBidCents: maxBid,
        persistence: Object.fromEntries(
          RECOVERY_PERSISTENCE_MS.map((ms) => [String(ms), null]),
        ),
      };
    }
    for (const q of window) {
      if (q.failClosed) continue;
      const bid = sideBidCents(input.side, q);
      if (bid === null || bid < target) continue;
      const depth = sideBidSize(input.side, q);
      const depthFeasible = hasAskDepth(depth, buyQty);
      const firstPassageMs = q.timestampMs - input.startMs;
      const persistence: Record<string, boolean | null> = {};
      for (const persistMs of RECOVERY_PERSISTENCE_MS) {
        persistence[String(persistMs)] = bidPersistsAtLeast({
          quotes: input.quotes,
          side: input.side,
          hitMs: q.timestampMs,
          endMs: input.endMs,
          targetCents: target,
          persistMs,
        });
      }
      return {
        targetCents: target,
        reached: true,
        firstPassageMs,
        depthFeasible,
        maxFavorableBidCents: maxBid,
        persistence,
      };
    }
    return {
      targetCents: target,
      reached: false,
      firstPassageMs: null,
      depthFeasible: null,
      maxFavorableBidCents: maxBid,
      persistence: Object.fromEntries(
        RECOVERY_PERSISTENCE_MS.map((ms) => [String(ms), null]),
      ),
    };
  });

  return { recoveries, maxFavorableBidCents: maxBid, noBidDurationMs, noBidEventCount };
}

export function settlementNetDollars(input: {
  side: ContractSide;
  acquisitionAskCents: number;
  quantity: number;
  outcome: SettlementOutcome;
  winningSide: ContractSide | null;
}): number | null {
  if (input.outcome === "unresolved" || input.winningSide === null) return null;
  const entryFee = computeDistressedTakerFeeCents({
    quantity: input.quantity,
    priceCents: input.acquisitionAskCents,
  });
  const settleFee = computeDistressedSettlementFeeCents();
  const win = input.winningSide === input.side;
  const payoutCents = win ? 100 : 0;
  const grossCents =
    (payoutCents - input.acquisitionAskCents) * input.quantity;
  return (grossCents - entryFee - settleFee) / 100;
}

function exitAtTargetNet(input: {
  side: ContractSide;
  acquisitionAskCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  delayMs: number;
  targetCents: number;
  quotes: readonly DistressedQuote[];
  settlement: SettlementOutcome;
  winningSide: ContractSide | null;
}): number | null {
  const decisionWindow = quotesForWindow({
    quotes: input.quotes,
    startMs: input.startMs,
    endMs: input.endMs,
  });
  for (const q of decisionWindow) {
    if (q.failClosed) continue;
    const bid = sideBidCents(input.side, q);
    if (bid === null || bid < input.targetCents) continue;
    const execMs = q.timestampMs + input.delayMs;
    if (execMs > input.endMs) break;
    const execQ = asOfDistressedQuote(input.quotes, execMs);
    if (!execQ || execQ.failClosed) continue;
    const execBid = sideBidCents(input.side, execQ);
    const execSize = sideBidSize(input.side, execQ);
    if (execBid === null || !hasAskDepth(execSize, input.quantity)) continue;
    if (execBid < input.targetCents) continue;
    const entryFee = computeDistressedTakerFeeCents({
      quantity: input.quantity,
      priceCents: input.acquisitionAskCents,
    });
    const exitFee = computeDistressedTakerFeeCents({
      quantity: input.quantity,
      priceCents: execBid,
    });
    const grossCents = (execBid - input.acquisitionAskCents) * input.quantity;
    return (grossCents - entryFee - exitFee) / 100;
  }
  return settlementNetDollars({
    side: input.side,
    acquisitionAskCents: input.acquisitionAskCents,
    quantity: input.quantity,
    outcome: input.settlement,
    winningSide: input.winningSide,
  });
}

export function evaluateStudyAOpportunity(input: {
  opportunity: StudyAOpportunity;
  quotes: readonly DistressedQuote[];
  closeMs: number;
  settlement: SettlementOutcome;
  winningSide: ContractSide | null;
  delayMs?: number;
  buyQty?: number;
}): StudyAPathMetrics {
  const buyQty = input.buyQty ?? STUDY_A_BUY_QTY;
  const delayMs = input.delayMs ?? 0;
  const path = measureRecoveries({
    side: input.opportunity.side,
    acquisitionAskCents: input.opportunity.acquisitionAskCents,
    startMs: input.opportunity.opportunityMs,
    endMs: input.closeMs,
    quotes: input.quotes,
    buyQty,
  });
  const entryFeeCents = computeDistressedTakerFeeCents({
    quantity: buyQty,
    priceCents: input.opportunity.acquisitionAskCents,
  });
  const settlementPnlDollars = settlementNetDollars({
    side: input.opportunity.side,
    acquisitionAskCents: input.opportunity.acquisitionAskCents,
    quantity: buyQty,
    outcome: input.settlement,
    winningSide: input.winningSide,
  });
  const exitTargetNets: Record<string, number | null> = {
    E_settle: settlementPnlDollars,
  };
  for (const target of FROZEN_EXIT_TARGETS_CENTS) {
    exitTargetNets[`E_exit_${target}`] = exitAtTargetNet({
      side: input.opportunity.side,
      acquisitionAskCents: input.opportunity.acquisitionAskCents,
      quantity: buyQty,
      startMs: input.opportunity.opportunityMs,
      endMs: input.closeMs,
      delayMs,
      targetCents: target,
      quotes: input.quotes,
      settlement: input.settlement,
      winningSide: input.winningSide,
    });
  }
  return {
    opportunity: input.opportunity,
    settlement: input.settlement,
    settlementPnlDollars,
    entryFeeCents,
    recoveries: path.recoveries,
    noBidDurationMs: path.noBidDurationMs,
    noBidEventCount: path.noBidEventCount,
    maxFavorableBidCents: path.maxFavorableBidCents,
    exitTargetNets,
  };
}
