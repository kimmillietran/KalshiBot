import {
  asOfQuote,
  contractFavorableCapCents,
  displayedExitSize,
  executableExitCents,
  quotesForWindow,
  signedMarkCents,
  type Direction,
  type PathQuote,
} from "../actualManualTradePathChar/pathMetrics";
import { feeForActual, feeForCounterfactualLeg, type FeeModel } from "./fees";
import { allocatePartialQty } from "./integerQty";
import type { FrozenPartialPolicy } from "./spec";
import type { LegResult, OutcomeKind, PolicyEpisodeResult } from "./types";

export type SimulatePartialInput = {
  episodeId: string;
  direction: Direction;
  entryCents: number;
  quantity: number;
  openedAtMs: number;
  closedAtMs: number;
  closeMs: number;
  actualExitCents: number;
  observedFeesDollars: number;
  quotes: readonly PathQuote[];
  policy: FrozenPartialPolicy;
  delayMs: number;
};

function pnlLeg(
  direction: Direction,
  entryCents: number,
  exitCents: number,
  qty: number,
  fees: number,
): number {
  const signed =
    direction === "long" ? exitCents - entryCents : entryCents - exitCents;
  return (signed / 100) * qty - fees;
}

function grossLeg(
  direction: Direction,
  entryCents: number,
  exitCents: number,
  qty: number,
): number {
  const signed =
    direction === "long" ? exitCents - entryCents : entryCents - exitCents;
  return (signed / 100) * qty;
}

/** Consumed displayed size by underlying quote timestamp (no multi-leg reuse). */
type DepthLedger = Map<number, number>;

function availableDisplayedSize(
  direction: Direction,
  quotes: readonly PathQuote[],
  asOfMs: number,
  ledger: DepthLedger | undefined,
): { quote: PathQuote | null; available: number; underlyingTs: number | null } {
  const q = asOfQuote(quotes, asOfMs);
  if (!q || q.failClosed) {
    return { quote: q, available: 0, underlyingTs: q?.timestampMs ?? null };
  }
  const displayed = displayedExitSize(direction, q);
  const consumed = ledger?.get(q.timestampMs) ?? 0;
  return {
    quote: q,
    available: Math.max(0, displayed - consumed),
    underlyingTs: q.timestampMs,
  };
}

function recordDepthConsumption(
  ledger: DepthLedger | undefined,
  underlyingTs: number | null,
  qty: number,
): void {
  if (!ledger || underlyingTs == null || !(qty > 0)) return;
  ledger.set(underlyingTs, (ledger.get(underlyingTs) ?? 0) + qty);
}

function executeAfterDelay(input: {
  direction: Direction;
  quantity: number;
  decisionMs: number;
  delayMs: number;
  terminalMs: number;
  quotes: readonly PathQuote[];
  depthLedger?: DepthLedger;
}): {
  executionMs: number | null;
  executionCents: number | null;
  depthFeasible: boolean | null;
  outcomeExtra: OutcomeKind | null;
  note: string | null;
  underlyingQuoteTs: number | null;
} {
  const execMs = input.decisionMs + input.delayMs;
  if (execMs > input.terminalMs) {
    return {
      executionMs: null,
      executionCents: null,
      depthFeasible: null,
      outcomeExtra: "unresolved",
      note: "execution_after_terminal",
      underlyingQuoteTs: null,
    };
  }
  const { quote: q, available, underlyingTs } = availableDisplayedSize(
    input.direction,
    input.quotes,
    execMs,
    input.depthLedger,
  );
  if (!q || q.failClosed) {
    return {
      executionMs: execMs,
      executionCents: null,
      depthFeasible: false,
      outcomeExtra: "insufficient_depth",
      note: "fail_closed_or_missing_book_at_execution",
      underlyingQuoteTs: underlyingTs,
    };
  }
  const px = executableExitCents(input.direction, q);
  if (px === null) {
    return {
      executionMs: execMs,
      executionCents: null,
      depthFeasible: false,
      outcomeExtra: "insufficient_depth",
      note: "no_executable_exit",
      underlyingQuoteTs: underlyingTs,
    };
  }
  if (available + 1e-9 < input.quantity) {
    return {
      executionMs: execMs,
      executionCents: px,
      depthFeasible: false,
      outcomeExtra: "insufficient_depth",
      note: "displayed_size_lt_qty_no_invented_fill",
      underlyingQuoteTs: underlyingTs,
    };
  }
  return {
    executionMs: execMs,
    executionCents: px,
    depthFeasible: true,
    outcomeExtra: null,
    note: null,
    underlyingQuoteTs: underlyingTs,
  };
}

type Hit = {
  kind: "target" | "stop";
  atMs: number;
  markCents: number;
};

function scanTargetStop(input: {
  direction: Direction;
  entryCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  targetCents: number | null;
  stopCents: number | null;
  quotes: readonly PathQuote[];
  depthLedger?: DepthLedger;
}): { hit: Hit | null; ambiguous: boolean; structural: boolean; note: string | null } {
  const cap = contractFavorableCapCents(input.direction, input.entryCents);
  if (
    input.targetCents !== null
    && input.targetCents > 0
    && cap < input.targetCents
  ) {
    return {
      hit: null,
      ambiguous: false,
      structural: true,
      note: "contract_cap_below_target",
    };
  }

  const window = quotesForWindow({
    quotes: input.quotes,
    startMs: input.startMs,
    endMs: input.endMs,
  });

  let targetHit: Hit | null = null;
  let stopHit: Hit | null = null;

  for (const q of window) {
    const mark = signedMarkCents(input.direction, input.entryCents, q);
    if (mark === null) continue;
    // Use this window row's own size (equal-ts order). Seed rows share ledger
    // with the underlying as-of quote used at execution.
    const underlying = asOfQuote(input.quotes, q.timestampMs);
    const ledgerKey = underlying?.timestampMs ?? q.timestampMs;
    const available =
      displayedExitSize(input.direction, q)
      - (input.depthLedger?.get(ledgerKey) ?? 0);
    const depthOk = available + 1e-9 >= input.quantity;

    if (input.targetCents !== null && targetHit === null) {
      if (mark >= input.targetCents && depthOk) {
        targetHit = { kind: "target", atMs: q.timestampMs, markCents: mark };
      }
    }
    if (input.stopCents !== null && stopHit === null) {
      if (mark <= input.stopCents && depthOk) {
        stopHit = { kind: "stop", atMs: q.timestampMs, markCents: mark };
      }
    }
    if (targetHit && stopHit) break;
    if (targetHit && input.stopCents === null) break;
    if (stopHit && input.targetCents === null) break;
  }

  if (targetHit && stopHit && targetHit.atMs === stopHit.atMs) {
    return {
      hit: null,
      ambiguous: true,
      structural: false,
      note: "ambiguous_equal_timestamp",
    };
  }
  if (targetHit && stopHit) {
    const hit = targetHit.atMs <= stopHit.atMs ? targetHit : stopHit;
    return { hit, ambiguous: false, structural: false, note: null };
  }
  if (targetHit) return { hit: targetHit, ambiguous: false, structural: false, note: null };
  if (stopHit) return { hit: stopHit, ambiguous: false, structural: false, note: null };
  return { hit: null, ambiguous: false, structural: false, note: "neither_reached" };
}

function terminalLiquidate(input: {
  direction: Direction;
  quantity: number;
  openedAtMs: number;
  holdEndMs: number;
  delayMs: number;
  quotes: readonly PathQuote[];
  depthLedger?: DepthLedger;
}) {
  const exec = executeAfterDelay({
    direction: input.direction,
    quantity: input.quantity,
    decisionMs: input.holdEndMs,
    delayMs: 0,
    terminalMs: input.holdEndMs,
    quotes: input.quotes,
    depthLedger: input.depthLedger,
  });
  const termDecision = Math.max(input.openedAtMs, input.holdEndMs - input.delayMs);
  const termExec = executeAfterDelay({
    direction: input.direction,
    quantity: input.quantity,
    decisionMs: termDecision,
    delayMs: input.delayMs,
    terminalMs: input.holdEndMs,
    quotes: input.quotes,
    depthLedger: input.depthLedger,
  });
  return input.delayMs > 0 ? termExec : exec;
}

function sumFees(legs: readonly LegResult[]): FeeModel {
  const total = legs.reduce((s, l) => s + l.fees.feesDollars, 0);
  const sources = new Set(legs.map((l) => l.fees.source));
  if (sources.size === 1 && sources.has("observed")) {
    return { feesDollars: total, source: "observed" };
  }
  if (total > 0) {
    return { feesDollars: total, source: "modeled_split_roundtrip" };
  }
  return { feesDollars: 0, source: "unknown_zero" };
}

const ACCOUNTING_OUTCOMES = new Set<OutcomeKind>([
  "actual",
  "target",
  "stop",
  "partial_target",
  "remainder_target",
  "remainder_stop",
  "terminal_liq",
  "fallback_full",
]);

function finishEpisode(input: {
  episodeId: string;
  policyId: FrozenPartialPolicy["id"];
  delayMs: number;
  direction: Direction;
  entryCents: number;
  entryQty: number;
  sellQtyFirst: number | null;
  retainQty: number | null;
  realizedFirstFraction: number | null;
  fallbackFullLiquidation: boolean;
  stopAfterPartialCents: number | null;
  legs: LegResult[];
  remainingQtyEnd: number;
  outcome: OutcomeKind;
  openedAtMs: number;
  note: string | null;
}): PolicyEpisodeResult {
  const feesTotal = sumFees(input.legs);
  let gross = 0;
  let net = 0;
  let any = false;
  // Only credit P&L for successful liquidations. Insufficient-depth / unresolved
  // may carry a displayed px for diagnostics but must not invent fills (mirror exit-policy).
  const creditPnl =
    input.remainingQtyEnd === 0 && ACCOUNTING_OUTCOMES.has(input.outcome);
  for (const leg of input.legs) {
    if (!creditPnl) continue;
    if (!ACCOUNTING_OUTCOMES.has(leg.outcome)) continue;
    if (leg.executionCents === null) continue;
    if (leg.grossDollars !== null) {
      gross += leg.grossDollars;
    } else {
      gross += grossLeg(
        input.direction,
        input.entryCents,
        leg.executionCents,
        leg.qty,
      );
    }
    net += pnlLeg(
      input.direction,
      input.entryCents,
      leg.executionCents,
      leg.qty,
      leg.fees.feesDollars,
    );
    any = true;
  }
  const lastExec = [...input.legs].reverse().find((l) => l.executionMs !== null);
  return {
    episodeId: input.episodeId,
    policyId: input.policyId,
    delayMs: input.delayMs,
    direction: input.direction,
    entryCents: input.entryCents,
    entryQty: input.entryQty,
    sellQtyFirst: input.sellQtyFirst,
    retainQty: input.retainQty,
    realizedFirstFraction: input.realizedFirstFraction,
    fallbackFullLiquidation: input.fallbackFullLiquidation,
    stopAfterPartialCents: input.stopAfterPartialCents,
    legs: input.legs,
    remainingQtyEnd: input.remainingQtyEnd,
    outcome: input.outcome,
    grossDollars: any ? gross : null,
    netDollars: any ? net : null,
    feesTotal,
    holdingMs:
      lastExec?.executionMs != null ? lastExec.executionMs - input.openedAtMs : null,
    exitActionCount: input.legs.filter((l) => l.executionCents !== null).length,
    firstPartialExecuted: input.legs.some((l) => l.leg === "first_partial" && l.executionCents !== null),
    remainderTargetHit: input.legs.some(
      (l) => l.leg === "remainder" && l.outcome === "remainder_target",
    ),
    remainderStopHit: input.legs.some(
      (l) => l.leg === "remainder" && l.outcome === "remainder_stop",
    ),
    note: input.note,
  };
}

function makeLeg(input: {
  leg: LegResult["leg"];
  qty: number;
  hit: Hit | null;
  exec: ReturnType<typeof executeAfterDelay>;
  outcome: OutcomeKind;
  entryCents: number;
  direction: Direction;
  fees: FeeModel;
  note: string | null;
}): LegResult {
  const gross =
    input.exec.executionCents !== null
      ? grossLeg(input.direction, input.entryCents, input.exec.executionCents, input.qty)
      : null;
  return {
    leg: input.leg,
    triggerMs: input.hit?.atMs ?? null,
    triggerKind: input.hit
      ? input.hit.kind === "target"
        ? input.leg === "first_partial"
          ? "partial_target"
          : input.leg === "remainder"
          ? "remainder_target"
          : "target"
        : input.leg === "remainder"
        ? "remainder_stop"
        : "stop"
      : input.outcome === "terminal_liq"
      ? "terminal_liq"
      : null,
    triggerMarkCents: input.hit?.markCents ?? null,
    executionMs: input.exec.executionMs,
    executionCents: input.exec.executionCents,
    qty: input.qty,
    depthFeasible: input.exec.depthFeasible,
    outcome: input.outcome,
    grossDollars: gross,
    fees: input.fees,
    note: input.note ?? input.exec.note,
  };
}

function simulateFullTargetStop(input: SimulatePartialInput): PolicyEpisodeResult {
  const holdEndMs = input.closeMs;
  const qty = Math.trunc(input.quantity);
  const scan = scanTargetStop({
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: qty,
    startMs: input.openedAtMs,
    endMs: holdEndMs,
    targetCents: input.policy.firstTargetCents,
    stopCents: input.policy.initialStopCents,
    quotes: input.quotes,
  });

  const baseMeta = {
    episodeId: input.episodeId,
    policyId: input.policy.id,
    delayMs: input.delayMs,
    direction: input.direction,
    entryCents: input.entryCents,
    entryQty: qty,
    sellQtyFirst: null as number | null,
    retainQty: null as number | null,
    realizedFirstFraction: null as number | null,
    fallbackFullLiquidation: false,
    stopAfterPartialCents: null as number | null,
    openedAtMs: input.openedAtMs,
  };

  if (scan.structural) {
    return finishEpisode({
      ...baseMeta,
      legs: [],
      remainingQtyEnd: qty,
      outcome: "structurally_unreachable",
      note: scan.note,
    });
  }
  if (scan.ambiguous) {
    return finishEpisode({
      ...baseMeta,
      legs: [],
      remainingQtyEnd: qty,
      outcome: "ambiguous_equal_ts",
      note: scan.note,
    });
  }

  if (scan.hit) {
    const exec = executeAfterDelay({
      direction: input.direction,
      quantity: qty,
      decisionMs: scan.hit.atMs,
      delayMs: input.delayMs,
      terminalMs: holdEndMs,
      quotes: input.quotes,
    });
    const fees = feeForCounterfactualLeg({
      observedFeesDollars: input.observedFeesDollars,
      legQty: qty,
      entryQty: qty,
      isFinalLiquidation: true,
    });
    if (exec.outcomeExtra != null || exec.executionCents === null) {
      const leg = makeLeg({
        leg: "full",
        qty,
        hit: scan.hit,
        exec,
        outcome: exec.outcomeExtra ?? "unresolved",
        entryCents: input.entryCents,
        direction: input.direction,
        fees: { feesDollars: 0, source: "unknown_zero" },
        note: exec.note,
      });
      return finishEpisode({
        ...baseMeta,
        legs: [leg],
        remainingQtyEnd: qty,
        outcome: exec.outcomeExtra ?? "unresolved",
        note: exec.note,
      });
    }
    const outcome: OutcomeKind = scan.hit.kind === "target" ? "target" : "stop";
    const leg = makeLeg({
      leg: "full",
      qty,
      hit: scan.hit,
      exec,
      outcome,
      entryCents: input.entryCents,
      direction: input.direction,
      fees,
      note: scan.hit.kind === "stop" ? "stop_trigger_then_delayed_executable_exit" : null,
    });
    return finishEpisode({
      ...baseMeta,
      legs: [leg],
      remainingQtyEnd: 0,
      outcome,
      note: null,
    });
  }

  const use = terminalLiquidate({
    direction: input.direction,
    quantity: qty,
    openedAtMs: input.openedAtMs,
    holdEndMs,
    delayMs: input.delayMs,
    quotes: input.quotes,
  });
  const fees = feeForCounterfactualLeg({
    observedFeesDollars: input.observedFeesDollars,
    legQty: qty,
    entryQty: qty,
    isFinalLiquidation: true,
  });
  if (use.executionCents === null || use.outcomeExtra != null) {
    const leg = makeLeg({
      leg: "full",
      qty,
      hit: null,
      exec: use,
      outcome: use.outcomeExtra ?? "unresolved",
      entryCents: input.entryCents,
      direction: input.direction,
      fees: { feesDollars: 0, source: "unknown_zero" },
      note: use.note ?? "terminal_unresolved",
    });
    return finishEpisode({
      ...baseMeta,
      legs: [leg],
      remainingQtyEnd: qty,
      outcome: use.outcomeExtra ?? "unresolved",
      note: use.note ?? "terminal_unresolved",
    });
  }
  const leg = makeLeg({
    leg: "full",
    qty,
    hit: null,
    exec: use,
    outcome: "terminal_liq",
    entryCents: input.entryCents,
    direction: input.direction,
    fees,
    note: "terminal_executable_liquidation",
  });
  return finishEpisode({
    ...baseMeta,
    legs: [leg],
    remainingQtyEnd: 0,
    outcome: "terminal_liq",
    note: null,
  });
}

export function simulatePartialPolicyEpisode(
  input: SimulatePartialInput,
): PolicyEpisodeResult {
  const holdEndMs = input.closeMs;
  const qty = Math.trunc(input.quantity);

  // --- B0 actual ---
  if (input.policy.kind === "actual") {
    const fees = feeForActual(input.observedFeesDollars);
    const leg: LegResult = {
      leg: "actual",
      triggerMs: input.closedAtMs,
      triggerKind: "actual",
      triggerMarkCents:
        input.direction === "long"
          ? input.actualExitCents - input.entryCents
          : input.entryCents - input.actualExitCents,
      executionMs: input.closedAtMs,
      executionCents: input.actualExitCents,
      qty,
      depthFeasible: true,
      outcome: "actual",
      grossDollars: grossLeg(
        input.direction,
        input.entryCents,
        input.actualExitCents,
        qty,
      ),
      fees,
      note: "observed_exit",
    };
    return finishEpisode({
      episodeId: input.episodeId,
      policyId: input.policy.id,
      delayMs: input.delayMs,
      direction: input.direction,
      entryCents: input.entryCents,
      entryQty: qty,
      sellQtyFirst: null,
      retainQty: null,
      realizedFirstFraction: null,
      fallbackFullLiquidation: false,
      stopAfterPartialCents: null,
      legs: [leg],
      remainingQtyEnd: 0,
      outcome: "actual",
      openedAtMs: input.openedAtMs,
      note: "observed_exit",
    });
  }

  // --- B1 / B2 full ---
  if (input.policy.kind === "full_target_stop") {
    return simulateFullTargetStop(input);
  }

  // --- PP1–PP4 ---
  const fraction = input.policy.firstFraction;
  if (fraction == null || input.policy.firstTargetCents == null) {
    throw new Error(`partial policy ${input.policy.id} missing fraction/target`);
  }
  const alloc = allocatePartialQty(qty, fraction);

  // Too small → full-liquidation fallback at first target / initial stop.
  if (alloc.fallbackFullLiquidation) {
    const fallbackPolicy: FrozenPartialPolicy = {
      ...input.policy,
      kind: "full_target_stop",
      firstFraction: null,
      remainderTargetCents: null,
      tightenStopToEntryAfterPartial: false,
    };
    const full = simulateFullTargetStop({ ...input, policy: fallbackPolicy });
    return {
      ...full,
      fallbackFullLiquidation: true,
      outcome:
        full.outcome === "target" || full.outcome === "stop" || full.outcome === "terminal_liq"
          ? "fallback_full"
          : full.outcome,
      note: `fallback_full_qty_lt_2;${full.note ?? ""}`,
      sellQtyFirst: alloc.sellQty,
      retainQty: 0,
      realizedFirstFraction: 1,
    };
  }

  const baseMeta = {
    episodeId: input.episodeId,
    policyId: input.policy.id,
    delayMs: input.delayMs,
    direction: input.direction,
    entryCents: input.entryCents,
    entryQty: qty,
    sellQtyFirst: alloc.sellQty,
    retainQty: alloc.retainQty,
    realizedFirstFraction: alloc.realizedFraction,
    fallbackFullLiquidation: false,
    openedAtMs: input.openedAtMs,
  };

  // Shared depth ledger so multi-leg fills cannot reuse the same displayed size.
  const depthLedger: DepthLedger = new Map();

  // Stage 1: first partial target OR initial stop (stop uses FULL remaining = entry qty).
  const scan1 = scanTargetStop({
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: alloc.sellQty, // depth for partial target uses sell qty
    startMs: input.openedAtMs,
    endMs: holdEndMs,
    targetCents: input.policy.firstTargetCents,
    stopCents: null, // stop scanned separately at full qty
    quotes: input.quotes,
    depthLedger,
  });
  const scanStopFull = scanTargetStop({
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: qty,
    startMs: input.openedAtMs,
    endMs: holdEndMs,
    targetCents: null,
    stopCents: input.policy.initialStopCents,
    quotes: input.quotes,
    depthLedger,
  });

  // Merge first-stage hits with correct qty semantics.
  let stage1: Hit | null = null;
  let ambiguous = false;
  let structural = false;
  let stageNote: string | null = null;

  if (scan1.structural || scanStopFull.structural) {
    // Target structural only blocks the partial target path; stop may still apply.
    if (scan1.structural && !scanStopFull.hit) {
      structural = true;
      stageNote = scan1.note;
    }
  }
  if (scan1.ambiguous || scanStopFull.ambiguous) {
    ambiguous = true;
    stageNote = "ambiguous_equal_timestamp";
  }

  const tHit = scan1.hit;
  const sHit = scanStopFull.hit;
  if (tHit && sHit && tHit.atMs === sHit.atMs) {
    ambiguous = true;
    stageNote = "ambiguous_equal_timestamp";
  } else if (tHit && sHit) {
    stage1 = tHit.atMs <= sHit.atMs ? tHit : sHit;
  } else {
    stage1 = tHit ?? sHit;
  }

  if (structural && !stage1) {
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: null,
      legs: [],
      remainingQtyEnd: qty,
      outcome: "structurally_unreachable",
      note: stageNote,
    });
  }
  if (ambiguous && !stage1) {
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: null,
      legs: [],
      remainingQtyEnd: qty,
      outcome: "ambiguous_equal_ts",
      note: stageNote,
    });
  }

  // Stop before/at first partial → full liquidation (no partial).
  if (stage1 && stage1.kind === "stop") {
    const exec = executeAfterDelay({
      direction: input.direction,
      quantity: qty,
      decisionMs: stage1.atMs,
      delayMs: input.delayMs,
      terminalMs: holdEndMs,
      quotes: input.quotes,
      depthLedger,
    });
    const fees = feeForCounterfactualLeg({
      observedFeesDollars: input.observedFeesDollars,
      legQty: qty,
      entryQty: qty,
      isFinalLiquidation: true,
    });
    if (exec.executionCents === null || exec.outcomeExtra != null) {
      const leg = makeLeg({
        leg: "full",
        qty,
        hit: stage1,
        exec,
        outcome: exec.outcomeExtra ?? "unresolved",
        entryCents: input.entryCents,
        direction: input.direction,
        fees: { feesDollars: 0, source: "unknown_zero" },
        note: exec.note,
      });
      return finishEpisode({
        ...baseMeta,
        stopAfterPartialCents: null,
        legs: [leg],
        remainingQtyEnd: qty,
        outcome: exec.outcomeExtra ?? "unresolved",
        note: exec.note,
      });
    }
    recordDepthConsumption(depthLedger, exec.underlyingQuoteTs, qty);
    const leg = makeLeg({
      leg: "full",
      qty,
      hit: stage1,
      exec,
      outcome: "stop",
      entryCents: input.entryCents,
      direction: input.direction,
      fees,
      note: "stop_before_partial_full_liquidation",
    });
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: null,
      legs: [leg],
      remainingQtyEnd: 0,
      outcome: "stop",
      note: "stop_before_partial_full_liquidation",
    });
  }

  if (!stage1 || stage1.kind !== "target") {
    // Neither first target nor stop → terminal full.
    const use = terminalLiquidate({
      direction: input.direction,
      quantity: qty,
      openedAtMs: input.openedAtMs,
      holdEndMs,
      delayMs: input.delayMs,
      quotes: input.quotes,
      depthLedger,
    });
    const fees = feeForCounterfactualLeg({
      observedFeesDollars: input.observedFeesDollars,
      legQty: qty,
      entryQty: qty,
      isFinalLiquidation: true,
    });
    if (use.executionCents === null || use.outcomeExtra != null) {
      const leg = makeLeg({
        leg: "full",
        qty,
        hit: null,
        exec: use,
        outcome: use.outcomeExtra ?? "unresolved",
        entryCents: input.entryCents,
        direction: input.direction,
        fees: { feesDollars: 0, source: "unknown_zero" },
        note: use.note ?? "terminal_before_partial",
      });
      return finishEpisode({
        ...baseMeta,
        stopAfterPartialCents: null,
        legs: [leg],
        remainingQtyEnd: qty,
        outcome: use.outcomeExtra ?? "unresolved",
        note: use.note ?? "terminal_before_partial",
      });
    }
    recordDepthConsumption(depthLedger, use.underlyingQuoteTs, qty);
    const leg = makeLeg({
      leg: "full",
      qty,
      hit: null,
      exec: use,
      outcome: "terminal_liq",
      entryCents: input.entryCents,
      direction: input.direction,
      fees,
      note: "terminal_before_partial",
    });
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: null,
      legs: [leg],
      remainingQtyEnd: 0,
      outcome: "terminal_liq",
      note: "terminal_before_partial",
    });
  }

  // Execute first partial.
  const exec1 = executeAfterDelay({
    direction: input.direction,
    quantity: alloc.sellQty,
    decisionMs: stage1.atMs,
    delayMs: input.delayMs,
    terminalMs: holdEndMs,
    quotes: input.quotes,
    depthLedger,
  });
  if (exec1.executionCents === null || exec1.outcomeExtra != null) {
    const leg = makeLeg({
      leg: "first_partial",
      qty: alloc.sellQty,
      hit: stage1,
      exec: exec1,
      outcome: exec1.outcomeExtra ?? "unresolved",
      entryCents: input.entryCents,
      direction: input.direction,
      fees: { feesDollars: 0, source: "unknown_zero" },
      note: exec1.note,
    });
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: null,
      legs: [leg],
      remainingQtyEnd: qty,
      outcome: exec1.outcomeExtra ?? "unresolved",
      note: exec1.note,
    });
  }

  recordDepthConsumption(depthLedger, exec1.underlyingQuoteTs, alloc.sellQty);
  const fees1 = feeForCounterfactualLeg({
    observedFeesDollars: input.observedFeesDollars,
    legQty: alloc.sellQty,
    entryQty: qty,
  });
  const leg1 = makeLeg({
    leg: "first_partial",
    qty: alloc.sellQty,
    hit: stage1,
    exec: exec1,
    outcome: "partial_target",
    entryCents: input.entryCents,
    direction: input.direction,
    fees: fees1,
    note: `realized_fraction=${alloc.realizedFraction.toFixed(4)}`,
  });

  // Post-partial stop activation only after successful first partial.
  const stopAfter =
    input.policy.tightenStopToEntryAfterPartial
      ? 0
      : input.policy.initialStopCents;
  const remStart = exec1.executionMs!;
  const remaining = alloc.retainQty;

  const scan2 = scanTargetStop({
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: remaining,
    startMs: remStart,
    endMs: holdEndMs,
    targetCents: input.policy.remainderTargetCents,
    stopCents: stopAfter,
    quotes: input.quotes,
    depthLedger,
  });

  if (scan2.ambiguous) {
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: stopAfter,
      legs: [leg1],
      remainingQtyEnd: remaining,
      outcome: "ambiguous_equal_ts",
      note: `partial_ok;${scan2.note}`,
    });
  }
  if (scan2.structural && !scan2.hit) {
    // Remainder target unreachable; stop/terminal may still apply — rescan stop only.
    const stopOnly = scanTargetStop({
      direction: input.direction,
      entryCents: input.entryCents,
      quantity: remaining,
      startMs: remStart,
      endMs: holdEndMs,
      targetCents: null,
      stopCents: stopAfter,
      quotes: input.quotes,
      depthLedger,
    });
    if (stopOnly.hit) {
      Object.assign(scan2, stopOnly);
    }
  }

  if (scan2.hit) {
    const exec2 = executeAfterDelay({
      direction: input.direction,
      quantity: remaining,
      decisionMs: scan2.hit.atMs,
      delayMs: input.delayMs,
      terminalMs: holdEndMs,
      quotes: input.quotes,
      depthLedger,
    });
    const fees2 = feeForCounterfactualLeg({
      observedFeesDollars: input.observedFeesDollars,
      legQty: remaining,
      entryQty: qty,
      priorAllocatedFeesDollars: fees1.feesDollars,
      isFinalLiquidation: true,
    });
    if (exec2.executionCents === null || exec2.outcomeExtra != null) {
      const leg2 = makeLeg({
        leg: "remainder",
        qty: remaining,
        hit: scan2.hit,
        exec: exec2,
        outcome: exec2.outcomeExtra ?? "unresolved",
        entryCents: input.entryCents,
        direction: input.direction,
        fees: { feesDollars: 0, source: "unknown_zero" },
        note: exec2.note,
      });
      return finishEpisode({
        ...baseMeta,
        stopAfterPartialCents: stopAfter,
        legs: [leg1, leg2],
        remainingQtyEnd: remaining,
        outcome: exec2.outcomeExtra ?? "unresolved",
        note: `partial_ok;remainder_${exec2.note ?? "unresolved"}`,
      });
    }
    recordDepthConsumption(depthLedger, exec2.underlyingQuoteTs, remaining);
    const remOutcome: OutcomeKind =
      scan2.hit.kind === "target" ? "remainder_target" : "remainder_stop";
    const leg2 = makeLeg({
      leg: "remainder",
      qty: remaining,
      hit: scan2.hit,
      exec: exec2,
      outcome: remOutcome,
      entryCents: input.entryCents,
      direction: input.direction,
      fees: fees2,
      note:
        remOutcome === "remainder_stop" && stopAfter === 0
          ? "entry_price_stop_not_net_breakeven"
          : scan2.hit.kind === "stop"
          ? "stop_trigger_then_delayed_executable_exit"
          : null,
    });
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: stopAfter,
      legs: [leg1, leg2],
      remainingQtyEnd: 0,
      outcome: remOutcome,
      note: null,
    });
  }

  // Remainder terminal.
  const use = terminalLiquidate({
    direction: input.direction,
    quantity: remaining,
    openedAtMs: remStart,
    holdEndMs,
    delayMs: input.delayMs,
    quotes: input.quotes,
    depthLedger,
  });
  const fees2 = feeForCounterfactualLeg({
    observedFeesDollars: input.observedFeesDollars,
    legQty: remaining,
    entryQty: qty,
    priorAllocatedFeesDollars: fees1.feesDollars,
    isFinalLiquidation: true,
  });
  if (use.executionCents === null || use.outcomeExtra != null) {
    const leg2 = makeLeg({
      leg: "remainder",
      qty: remaining,
      hit: null,
      exec: use,
      outcome: use.outcomeExtra ?? "unresolved",
      entryCents: input.entryCents,
      direction: input.direction,
      fees: { feesDollars: 0, source: "unknown_zero" },
      note: use.note ?? "remainder_terminal_unresolved",
    });
    return finishEpisode({
      ...baseMeta,
      stopAfterPartialCents: stopAfter,
      legs: [leg1, leg2],
      remainingQtyEnd: remaining,
      outcome: use.outcomeExtra ?? "unresolved",
      note: use.note ?? "remainder_terminal_unresolved",
    });
  }
  recordDepthConsumption(depthLedger, use.underlyingQuoteTs, remaining);
  const leg2 = makeLeg({
    leg: "remainder",
    qty: remaining,
    hit: null,
    exec: use,
    outcome: "terminal_liq",
    entryCents: input.entryCents,
    direction: input.direction,
    fees: fees2,
    note: "remainder_terminal_executable_liquidation",
  });
  return finishEpisode({
    ...baseMeta,
    stopAfterPartialCents: stopAfter,
    legs: [leg1, leg2],
    remainingQtyEnd: 0,
    outcome: "terminal_liq",
    note: null,
  });
}

export type { PathQuote };
