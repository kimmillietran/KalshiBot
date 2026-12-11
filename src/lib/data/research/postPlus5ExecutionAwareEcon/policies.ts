import {
  EXEC_AWARE_POLICIES,
  type ExecAwareDelayMs,
  type ExecAwarePolicyId,
  type ExecAwareQuantity,
} from "./spec";
import {
  detectContinuationTrigger,
  findDelayedBidFill,
  lastEligibleBidBeforeClose,
  settlementExitCents,
} from "./execute";
import {
  perContractNetPnlCents,
  unresolvedBoundsPerContract,
} from "./fees";
import type {
  LandmarkOpportunity,
  PathPrint,
  PolicyOutcome,
} from "./types";

function policyById(id: ExecAwarePolicyId) {
  const p = EXEC_AWARE_POLICIES.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown policy ${id}`);
  return p;
}

function buildOutcome(input: {
  landmark: LandmarkOpportunity;
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  triggerKind: PolicyOutcome["triggerKind"];
  decisionTimestampMs: number;
  fillStatus: PolicyOutcome["fillStatus"];
  execTimestampMs: number | null;
  exitPriceCents: number | null;
  exitIsSettlement: boolean;
  crossingBidAtTriggerCents: number | null;
  targetFirst: boolean | null;
}): PolicyOutcome {
  const entryPriceCents = input.landmark.referenceAskCents;
  const bounds = unresolvedBoundsPerContract({
    entryPriceCents,
    quantity: input.quantity,
  });

  let completedNetPnlCents: number | null = null;
  let entryFeeCents = 0;
  let exitFeeCents = 0;
  const unresolvedMarkToMarketNetCents: number | null = null;

  if (input.exitPriceCents != null && (
    input.fillStatus === "filled" || input.fillStatus === "settled"
  )) {
    const net = perContractNetPnlCents({
      entryPriceCents,
      exitPriceCents: input.exitPriceCents,
      quantity: input.quantity,
      exitIsSettlement: input.exitIsSettlement,
    });
    completedNetPnlCents = net.netPerContractCents;
    entryFeeCents = net.entryFeePerContractCents;
    exitFeeCents = net.exitFeePerContractCents;
  } else {
    const feeOnly = perContractNetPnlCents({
      entryPriceCents,
      exitPriceCents: entryPriceCents,
      quantity: input.quantity,
      exitIsSettlement: false,
    });
    entryFeeCents = feeOnly.entryFeePerContractCents;
  }

  const realizedGivebackVsLandmarkCents =
    input.crossingBidAtTriggerCents != null
    && (input.triggerKind === "giveback-stop"
      || input.triggerKind === "favorable-target"
      || input.triggerKind === "already-at-target"
      || input.triggerKind === "liquidate-at-landmark")
      ? input.crossingBidAtTriggerCents - input.landmark.landmarkBidCents
      : input.exitPriceCents != null
        && (input.fillStatus === "filled" || input.fillStatus === "settled")
        ? input.exitPriceCents - input.landmark.landmarkBidCents
        : null;

  const holdMsFromLandmark =
    input.execTimestampMs != null
      ? input.execTimestampMs - input.landmark.landmarkTimestampMs
      : input.decisionTimestampMs - input.landmark.landmarkTimestampMs;

  // For unresolved, lower/upper are terminal envelopes; completed uses same when filled.
  const allEntryLowerBoundNetCents =
    completedNetPnlCents ?? bounds.lower;
  const allEntryUpperBoundNetCents =
    completedNetPnlCents ?? bounds.upper;

  return {
    marketTicker: input.landmark.marketTicker,
    utcDayKey: input.landmark.utcDayKey,
    policyId: input.policyId,
    delayMs: input.delayMs,
    quantity: input.quantity,
    triggerKind: input.triggerKind,
    landmarkTimestampMs: input.landmark.landmarkTimestampMs,
    decisionTimestampMs: input.decisionTimestampMs,
    intendedExecTimestampMs: input.decisionTimestampMs + input.delayMs,
    execTimestampMs: input.execTimestampMs,
    entryPriceCents,
    entryFeeCents,
    exitPriceCents: input.exitPriceCents,
    exitFeeCents,
    completedNetPnlCents,
    allEntryLowerBoundNetCents,
    allEntryUpperBoundNetCents,
    unresolvedMarkToMarketNetCents,
    fillStatus: input.fillStatus,
    crossingBidAtTriggerCents: input.crossingBidAtTriggerCents,
    realizedGivebackVsLandmarkCents,
    holdMsFromLandmark,
    targetFirst: input.targetFirst,
  };
}

function attachMtm(
  outcome: PolicyOutcome,
  prints: readonly PathPrint[],
  landmark: LandmarkOpportunity,
  quantity: number,
): PolicyOutcome {
  if (outcome.completedNetPnlCents != null) return outcome;
  const last = lastEligibleBidBeforeClose({
    prints,
    fromTimestampMs: landmark.landmarkTimestampMs,
    closeTimeMs: landmark.closeTimeMs,
    quantity,
  });
  if (last == null) return outcome;
  const net = perContractNetPnlCents({
    entryPriceCents: outcome.entryPriceCents,
    exitPriceCents: last.bidCents,
    quantity,
    exitIsSettlement: true, // MTM scenario: no exit fee (pilot convention)
  });
  return {
    ...outcome,
    unresolvedMarkToMarketNetCents: net.netPerContractCents,
  };
}

export function simulatePolicy(input: {
  landmark: LandmarkOpportunity;
  prints: readonly PathPrint[];
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
}): PolicyOutcome {
  const policy = policyById(input.policyId);

  if (policy.kind === "liquidate") {
    const decisionTimestampMs = input.landmark.landmarkTimestampMs;
    const fill = findDelayedBidFill({
      prints: input.prints,
      decisionTimestampMs,
      delayMs: input.delayMs,
      quantity: input.quantity,
      closeTimeMs: input.landmark.closeTimeMs,
    });
    if (fill) {
      return attachMtm(
        buildOutcome({
          landmark: input.landmark,
          policyId: input.policyId,
          delayMs: input.delayMs,
          quantity: input.quantity,
          triggerKind: "liquidate-at-landmark",
          decisionTimestampMs,
          fillStatus: "filled",
          execTimestampMs: fill.timestampMs,
          exitPriceCents: fill.bidCents,
          exitIsSettlement: false,
          crossingBidAtTriggerCents: input.landmark.landmarkBidCents,
          targetFirst: null,
        }),
        input.prints,
        input.landmark,
        input.quantity,
      );
    }
    // Unresolved liquidation: prefer settlement if known
    if (input.landmark.settlementResult != null) {
      const exit = settlementExitCents({
        side: input.landmark.side,
        settlementResult: input.landmark.settlementResult,
      });
      return attachMtm(
        buildOutcome({
          landmark: input.landmark,
          policyId: input.policyId,
          delayMs: input.delayMs,
          quantity: input.quantity,
          triggerKind: "liquidate-at-landmark",
          decisionTimestampMs,
          fillStatus: "settled",
          execTimestampMs: input.landmark.closeTimeMs,
          exitPriceCents: exit,
          exitIsSettlement: true,
          crossingBidAtTriggerCents: input.landmark.landmarkBidCents,
          targetFirst: null,
        }),
        input.prints,
        input.landmark,
        input.quantity,
      );
    }
    return attachMtm(
      buildOutcome({
        landmark: input.landmark,
        policyId: input.policyId,
        delayMs: input.delayMs,
        quantity: input.quantity,
        triggerKind: "liquidate-at-landmark",
        decisionTimestampMs,
        fillStatus: "unresolved-no-fill",
        execTimestampMs: null,
        exitPriceCents: null,
        exitIsSettlement: false,
        crossingBidAtTriggerCents: input.landmark.landmarkBidCents,
        targetFirst: null,
      }),
      input.prints,
      input.landmark,
      input.quantity,
    );
  }

  // Continuation
  const passage = detectContinuationTrigger({
    referenceAskCents: input.landmark.referenceAskCents,
    landmarkBidCents: input.landmark.landmarkBidCents,
    landmarkTimestampMs: input.landmark.landmarkTimestampMs,
    closeTimeMs: input.landmark.closeTimeMs,
    prints: input.prints,
    targetVsEntryCents: policy.targetVsEntryCents!,
    givebackCents: policy.givebackCents!,
    mode: policy.mode!,
  });

  if (
    passage.triggerKind === "unobservable-ordering"
    || passage.triggerKind === "fail-closed-path"
  ) {
    return attachMtm(
      buildOutcome({
        landmark: input.landmark,
        policyId: input.policyId,
        delayMs: input.delayMs,
        quantity: input.quantity,
        triggerKind: passage.triggerKind,
        decisionTimestampMs: passage.decisionTimestampMs,
        fillStatus:
          passage.triggerKind === "fail-closed-path"
            ? "unresolved-fail-closed"
            : "unresolved-unobservable",
        execTimestampMs: null,
        exitPriceCents: null,
        exitIsSettlement: false,
        crossingBidAtTriggerCents: passage.crossingBidCents,
        targetFirst: passage.targetFirst,
      }),
      input.prints,
      input.landmark,
      input.quantity,
    );
  }

  if (passage.triggerKind === "neither-hold-to-close") {
    if (input.landmark.settlementResult != null) {
      const exit = settlementExitCents({
        side: input.landmark.side,
        settlementResult: input.landmark.settlementResult,
      });
      return attachMtm(
        buildOutcome({
          landmark: input.landmark,
          policyId: input.policyId,
          delayMs: input.delayMs,
          quantity: input.quantity,
          triggerKind: passage.triggerKind,
          decisionTimestampMs: passage.decisionTimestampMs,
          fillStatus: "settled",
          execTimestampMs: input.landmark.closeTimeMs,
          exitPriceCents: exit,
          exitIsSettlement: true,
          crossingBidAtTriggerCents: null,
          targetFirst: false,
        }),
        input.prints,
        input.landmark,
        input.quantity,
      );
    }
    return attachMtm(
      buildOutcome({
        landmark: input.landmark,
        policyId: input.policyId,
        delayMs: input.delayMs,
        quantity: input.quantity,
        triggerKind: passage.triggerKind,
        decisionTimestampMs: passage.decisionTimestampMs,
        fillStatus: "unresolved-no-fill",
        execTimestampMs: null,
        exitPriceCents: null,
        exitIsSettlement: false,
        crossingBidAtTriggerCents: null,
        targetFirst: false,
      }),
      input.prints,
      input.landmark,
      input.quantity,
    );
  }

  // Target / giveback / already-at-target → delayed executable exit
  const fill = findDelayedBidFill({
    prints: input.prints,
    decisionTimestampMs: passage.decisionTimestampMs,
    delayMs: input.delayMs,
    quantity: input.quantity,
    closeTimeMs: input.landmark.closeTimeMs,
  });

  if (fill) {
    return attachMtm(
      buildOutcome({
        landmark: input.landmark,
        policyId: input.policyId,
        delayMs: input.delayMs,
        quantity: input.quantity,
        triggerKind: passage.triggerKind,
        decisionTimestampMs: passage.decisionTimestampMs,
        fillStatus: "filled",
        execTimestampMs: fill.timestampMs,
        exitPriceCents: fill.bidCents,
        exitIsSettlement: false,
        crossingBidAtTriggerCents: passage.crossingBidCents,
        targetFirst: passage.targetFirst,
      }),
      input.prints,
      input.landmark,
      input.quantity,
    );
  }

  if (input.landmark.settlementResult != null) {
    const exit = settlementExitCents({
      side: input.landmark.side,
      settlementResult: input.landmark.settlementResult,
    });
    return attachMtm(
      buildOutcome({
        landmark: input.landmark,
        policyId: input.policyId,
        delayMs: input.delayMs,
        quantity: input.quantity,
        triggerKind: passage.triggerKind,
        decisionTimestampMs: passage.decisionTimestampMs,
        fillStatus: "settled",
        execTimestampMs: input.landmark.closeTimeMs,
        exitPriceCents: exit,
        exitIsSettlement: true,
        crossingBidAtTriggerCents: passage.crossingBidCents,
        targetFirst: passage.targetFirst,
      }),
      input.prints,
      input.landmark,
      input.quantity,
    );
  }

  return attachMtm(
    buildOutcome({
      landmark: input.landmark,
      policyId: input.policyId,
      delayMs: input.delayMs,
      quantity: input.quantity,
      triggerKind: passage.triggerKind,
      decisionTimestampMs: passage.decisionTimestampMs,
      fillStatus: "unresolved-no-fill",
      execTimestampMs: null,
      exitPriceCents: null,
      exitIsSettlement: false,
      crossingBidAtTriggerCents: passage.crossingBidCents,
      targetFirst: passage.targetFirst,
    }),
    input.prints,
    input.landmark,
    input.quantity,
  );
}

export function pairIncremental(input: {
  liquidate: PolicyOutcome;
  policy: PolicyOutcome;
}): import("./types").PairedIncremental {
  const bothCompleted =
    input.liquidate.completedNetPnlCents != null
    && input.policy.completedNetPnlCents != null;
  const incrementalNetCents = bothCompleted
    ? input.policy.completedNetPnlCents! - input.liquidate.completedNetPnlCents!
    : null;

  return {
    marketTicker: input.policy.marketTicker,
    utcDayKey: input.policy.utcDayKey,
    policyId: input.policy.policyId,
    delayMs: input.policy.delayMs,
    quantity: input.policy.quantity,
    liquidateNetCents: input.liquidate.completedNetPnlCents,
    policyNetCents: input.policy.completedNetPnlCents,
    incrementalNetCents,
    liquidateLowerBoundCents: input.liquidate.allEntryLowerBoundNetCents,
    liquidateUpperBoundCents: input.liquidate.allEntryUpperBoundNetCents,
    policyLowerBoundCents: input.policy.allEntryLowerBoundNetCents,
    policyUpperBoundCents: input.policy.allEntryUpperBoundNetCents,
    incrementalLowerBoundCents:
      input.policy.allEntryLowerBoundNetCents
      - input.liquidate.allEntryUpperBoundNetCents,
    incrementalUpperBoundCents:
      input.policy.allEntryUpperBoundNetCents
      - input.liquidate.allEntryLowerBoundNetCents,
    bothCompleted,
    liquidateFillStatus: input.liquidate.fillStatus,
    policyFillStatus: input.policy.fillStatus,
    triggerKind: input.policy.triggerKind,
    targetFirst: input.policy.targetFirst,
    realizedGivebackVsLandmarkCents:
      input.policy.realizedGivebackVsLandmarkCents,
    holdMsFromLandmark: input.policy.holdMsFromLandmark,
  };
}
