import {
  EARLY_BAIL_HORIZON_MS,
  type EarlyBailDelayMs,
  type EarlyBailPolicyId,
} from "./spec";
import {
  findDelayedBidFill,
  perContractNet,
  unresolvedBounds,
} from "./execute";
import type {
  AdverseEvent,
  LandmarkOpp,
  PathPrint,
  PolicyOutcome,
} from "./types";

function horizonEndMs(landmark: LandmarkOpp): number {
  return Math.min(
    landmark.landmarkTimestampMs + EARLY_BAIL_HORIZON_MS,
    landmark.closeTimeMs,
  );
}

function buildOutcome(input: {
  landmark: LandmarkOpp;
  policyId: EarlyBailPolicyId;
  delayMs: EarlyBailDelayMs;
  decisionTimestampMs: number;
  decisionKind: string;
  fill: { timestampMs: number; bidCents: number } | null;
  fillStatus: PolicyOutcome["fillStatus"];
}): PolicyOutcome {
  const entryPriceCents = input.landmark.referenceAskCents;
  const bounds = unresolvedBounds(entryPriceCents);
  let entryFeeCents = 0;
  let exitFeeCents = 0;
  let completedNetPnlCents: number | null = null;
  let exitPriceCents: number | null = null;

  if (input.fill != null && (
    input.fillStatus === "filled" || input.fillStatus === "horizon-terminal"
  )) {
    const net = perContractNet({
      entryPriceCents,
      exitPriceCents: input.fill.bidCents,
      exitIsSettlement: false,
    });
    entryFeeCents = net.entryFee;
    exitFeeCents = net.exitFee;
    completedNetPnlCents = net.net;
    exitPriceCents = input.fill.bidCents;
  } else {
    entryFeeCents = perContractNet({
      entryPriceCents,
      exitPriceCents: entryPriceCents,
      exitIsSettlement: false,
    }).entryFee;
  }

  return {
    marketTicker: input.landmark.marketTicker,
    utcDayKey: input.landmark.utcDayKey,
    policyId: input.policyId,
    delayMs: input.delayMs,
    decisionTimestampMs: input.decisionTimestampMs,
    decisionKind: input.decisionKind,
    intendedExecTimestampMs: input.decisionTimestampMs + input.delayMs,
    execTimestampMs: input.fill?.timestampMs ?? null,
    entryPriceCents,
    entryFeeCents,
    exitPriceCents,
    exitFeeCents,
    completedNetPnlCents,
    allEntryLowerBoundNetCents: completedNetPnlCents ?? bounds.lower,
    allEntryUpperBoundNetCents: completedNetPnlCents ?? bounds.upper,
    fillStatus: input.fillStatus,
    holdMsFromLandmark:
      input.fill != null
        ? input.fill.timestampMs - input.landmark.landmarkTimestampMs
        : input.decisionTimestampMs - input.landmark.landmarkTimestampMs,
  };
}

function resolveExit(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
  decisionTimestampMs: number;
  delayMs: EarlyBailDelayMs;
  decisionKind: string;
  policyId: EarlyBailPolicyId;
}): PolicyOutcome {
  const fill = findDelayedBidFill({
    prints: input.prints,
    decisionTimestampMs: input.decisionTimestampMs,
    delayMs: input.delayMs,
    closeTimeMs: input.landmark.closeTimeMs,
  });
  if (fill) {
    return buildOutcome({
      landmark: input.landmark,
      policyId: input.policyId,
      delayMs: input.delayMs,
      decisionTimestampMs: input.decisionTimestampMs,
      decisionKind: input.decisionKind,
      fill,
      fillStatus:
        input.decisionKind === "horizon-terminal"
          ? "horizon-terminal"
          : "filled",
    });
  }
  return buildOutcome({
    landmark: input.landmark,
    policyId: input.policyId,
    delayMs: input.delayMs,
    decisionTimestampMs: input.decisionTimestampMs,
    decisionKind: input.decisionKind,
    fill: null,
    fillStatus: "unresolved-no-fill",
  });
}

/**
 * Complete paired policies on identical landmarks.
 * Warning policies: exit at warning if it precedes A5; else A5; else horizon terminal.
 * BTC decision time = completed-bar closeTimeMs (causal availability).
 */
export function simulatePolicies(input: {
  landmark: LandmarkOpp;
  prints: readonly PathPrint[];
  delayMs: EarlyBailDelayMs;
  adverseA5: AdverseEvent;
  wLiqTimestampMs: number | null;
  wBtcTimestampMs: number | null;
}): PolicyOutcome[] {
  const { landmark, prints, delayMs } = input;
  const out: PolicyOutcome[] = [];

  // 1) Immediate liquidation at landmark
  out.push(
    resolveExit({
      landmark,
      prints,
      decisionTimestampMs: landmark.landmarkTimestampMs,
      delayMs,
      decisionKind: "liquidate-at-landmark",
      policyId: "liquidate",
    }),
  );

  // 2) Adverse A5 (or horizon terminal)
  {
    let decisionTimestampMs: number;
    let decisionKind: string;
    if (input.adverseA5.timestampMs != null) {
      decisionTimestampMs = input.adverseA5.timestampMs;
      decisionKind = "adverse-a5";
    } else {
      decisionTimestampMs = horizonEndMs(landmark);
      decisionKind = "horizon-terminal";
    }
    out.push(
      resolveExit({
        landmark,
        prints,
        decisionTimestampMs,
        delayMs,
        decisionKind,
        policyId: "adverse_a5",
      }),
    );
  }

  // 3) W_liq then A5 fallback then horizon
  {
    let decisionTimestampMs: number;
    let decisionKind: string;
    const w = input.wLiqTimestampMs;
    const a = input.adverseA5.timestampMs;
    if (w != null && (a == null || w < a)) {
      decisionTimestampMs = w;
      decisionKind = "warn-liq";
    } else if (a != null) {
      decisionTimestampMs = a;
      decisionKind = "fallback-a5";
    } else {
      decisionTimestampMs = horizonEndMs(landmark);
      decisionKind = "horizon-terminal";
    }
    out.push(
      resolveExit({
        landmark,
        prints,
        decisionTimestampMs,
        delayMs,
        decisionKind,
        policyId: "warn_liq_then_a5",
      }),
    );
  }

  // 4) W_btc then A5 fallback then horizon (BTC time = bar close)
  {
    let decisionTimestampMs: number;
    let decisionKind: string;
    const w = input.wBtcTimestampMs;
    const a = input.adverseA5.timestampMs;
    if (w != null && (a == null || w < a)) {
      decisionTimestampMs = w;
      decisionKind = "warn-btc";
    } else if (a != null) {
      decisionTimestampMs = a;
      decisionKind = "fallback-a5";
    } else {
      decisionTimestampMs = horizonEndMs(landmark);
      decisionKind = "horizon-terminal";
    }
    out.push(
      resolveExit({
        landmark,
        prints,
        decisionTimestampMs,
        delayMs,
        decisionKind,
        policyId: "warn_btc_then_a5",
      }),
    );
  }

  return out;
}

export function pairVsLiquidate(input: {
  liquidate: PolicyOutcome;
  policy: PolicyOutcome;
}): import("./types").PairedRow {
  const both =
    input.liquidate.completedNetPnlCents != null
    && input.policy.completedNetPnlCents != null;
  return {
    marketTicker: input.policy.marketTicker,
    utcDayKey: input.policy.utcDayKey,
    delayMs: input.policy.delayMs,
    policyId: input.policy.policyId,
    liquidateNetCents: input.liquidate.completedNetPnlCents,
    policyNetCents: input.policy.completedNetPnlCents,
    incrementalVsLiquidateCents: both
      ? input.policy.completedNetPnlCents! - input.liquidate.completedNetPnlCents!
      : null,
    bothCompleted: both,
    decisionKind: input.policy.decisionKind,
  };
}
