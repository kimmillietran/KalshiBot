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
import { feeForPolicy } from "./fees";
import type { FrozenPolicy } from "./spec";
import type { OutcomeKind, PolicyEpisodeResult } from "./types";

export type SimulateInput = {
  episodeId: string;
  direction: Direction;
  entryCents: number;
  quantity: number;
  openedAtMs: number;
  /** Actual liquidation instant. */
  closedAtMs: number;
  /** Market close (ticker) ms; may equal or exceed closedAt for settlement. */
  closeMs: number;
  actualExitCents: number;
  observedFeesDollars: number;
  observedNetDollars: number;
  quotes: readonly PathQuote[];
  policy: FrozenPolicy;
  delayMs: number;
};

function pnlDollars(
  direction: Direction,
  entryCents: number,
  exitCents: number,
  qty: number,
  fees: number,
): { gross: number; net: number; centsPer: number } {
  const signed =
    direction === "long" ? exitCents - entryCents : entryCents - exitCents;
  const gross = (signed / 100) * qty;
  return { gross, net: gross - fees, centsPer: signed };
}

function executeAfterDelay(input: {
  direction: Direction;
  quantity: number;
  decisionMs: number;
  delayMs: number;
  terminalMs: number;
  quotes: readonly PathQuote[];
}): {
  executionMs: number | null;
  executionCents: number | null;
  depthFeasible: boolean | null;
  outcomeExtra: OutcomeKind | null;
  note: string | null;
} {
  const execMs = input.decisionMs + input.delayMs;
  if (execMs > input.terminalMs) {
    return {
      executionMs: null,
      executionCents: null,
      depthFeasible: null,
      outcomeExtra: "unresolved",
      note: "execution_after_terminal",
    };
  }
  const q = asOfQuote(input.quotes, execMs);
  if (!q || q.failClosed) {
    return {
      executionMs: execMs,
      executionCents: null,
      depthFeasible: false,
      outcomeExtra: "insufficient_depth",
      note: "fail_closed_or_missing_book_at_execution",
    };
  }
  const px = executableExitCents(input.direction, q);
  const depth = displayedExitSize(input.direction, q);
  if (px === null) {
    return {
      executionMs: execMs,
      executionCents: null,
      depthFeasible: false,
      outcomeExtra: "insufficient_depth",
      note: "no_executable_exit",
    };
  }
  if (depth + 1e-9 < input.quantity) {
    return {
      executionMs: execMs,
      executionCents: px,
      depthFeasible: false,
      outcomeExtra: "insufficient_depth",
      note: "displayed_size_lt_qty_no_invented_fill",
    };
  }
  return {
    executionMs: execMs,
    executionCents: px,
    depthFeasible: true,
    outcomeExtra: null,
    note: null,
  };
}

type Hit = {
  kind: "target" | "stop" | "passive_fill";
  atMs: number;
  markCents: number;
};

/**
 * Scan hold window for first target/stop (or passive trade-through).
 * Equal-timestamp target+stop → ambiguous (caller handles).
 */
function scanTargetStop(input: {
  direction: Direction;
  entryCents: number;
  quantity: number;
  startMs: number;
  endMs: number;
  targetCents: number | null;
  stopCents: number | null;
  passiveTradeThroughOnly: boolean;
  quotes: readonly PathQuote[];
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
    const depthOk = displayedExitSize(input.direction, q) + 1e-9 >= input.quantity;

    if (input.targetCents !== null && targetHit === null) {
      const tgt = input.targetCents;
      const reached = input.passiveTradeThroughOnly
        ? mark > tgt
        : mark >= tgt;
      if (reached && depthOk) {
        targetHit = {
          kind: input.passiveTradeThroughOnly ? "passive_fill" : "target",
          atMs: q.timestampMs,
          markCents: mark,
        };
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

function finish(input: {
  base: Omit<
    PolicyEpisodeResult,
    | "grossDollars"
    | "netDollars"
    | "centsPerContract"
    | "fees"
    | "holdingMs"
    | "executionCents"
    | "executionMs"
    | "depthFeasible"
    | "outcome"
    | "note"
  >;
  outcome: OutcomeKind;
  executionMs: number | null;
  executionCents: number | null;
  depthFeasible: boolean | null;
  feesObserved: number;
  isActual: boolean;
  entryCents: number;
  direction: Direction;
  quantity: number;
  openedAtMs: number;
  note: string | null;
}): PolicyEpisodeResult {
  const fees = feeForPolicy({
    isActualPolicy: input.isActual,
    observedFeesDollars: input.feesObserved,
  });
  let gross: number | null = null;
  let net: number | null = null;
  let cents: number | null = null;
  if (input.executionCents !== null) {
    const p = pnlDollars(
      input.direction,
      input.entryCents,
      input.executionCents,
      input.quantity,
      fees.feesDollars,
    );
    gross = p.gross;
    net = p.net;
    cents = p.centsPer;
  }
  const holdingMs =
    input.executionMs !== null ? input.executionMs - input.openedAtMs : null;
  return {
    ...input.base,
    outcome: input.outcome,
    executionMs: input.executionMs,
    executionCents: input.executionCents,
    depthFeasible: input.depthFeasible,
    grossDollars: gross,
    netDollars: net,
    centsPerContract: cents,
    fees,
    holdingMs,
    note: input.note,
  };
}

export function simulatePolicyEpisode(input: SimulateInput): PolicyEpisodeResult {
  // Hold / terminal horizon is ticker close (settlement inventory end still ≤ close).
  const holdEndMs = input.closeMs;

  const base = {
    episodeId: input.episodeId,
    policyId: input.policy.id,
    delayMs: input.delayMs,
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: input.quantity,
    triggerMs: null as number | null,
    triggerKind: null as OutcomeKind | null,
    triggerMarkCents: null as number | null,
  };

  // --- P0 actual ---
  if (input.policy.kind === "actual") {
    return finish({
      base: {
        ...base,
        triggerMs: input.closedAtMs,
        triggerKind: "actual",
        triggerMarkCents: input.actualExitCents - input.entryCents,
      },
      outcome: "actual",
      executionMs: input.closedAtMs,
      executionCents: input.actualExitCents,
      depthFeasible: true,
      feesObserved: input.observedFeesDollars,
      isActual: true,
      entryCents: input.entryCents,
      direction: input.direction,
      quantity: input.quantity,
      openedAtMs: input.openedAtMs,
      note: "observed_exit",
    });
  }

  // --- P5 overlay ---
  // min(actual_exit, entry+maxHold). When actual is at/before maxHold, keep the
  // observed fill (no delay reprice). Delay/as-of apply only when the overlay fires.
  if (input.policy.kind === "actual_overlay_max_hold") {
    const maxHold = input.policy.maxHoldMs ?? 60_000;
    const maxHoldAt = input.openedAtMs + maxHold;
    if (input.closedAtMs <= maxHoldAt) {
      return finish({
        base: {
          ...base,
          triggerMs: input.closedAtMs,
          triggerKind: "actual",
          triggerMarkCents:
            input.direction === "long"
              ? input.actualExitCents - input.entryCents
              : input.entryCents - input.actualExitCents,
        },
        outcome: "actual",
        executionMs: input.closedAtMs,
        executionCents: input.actualExitCents,
        depthFeasible: true,
        feesObserved: input.observedFeesDollars,
        isActual: true,
        entryCents: input.entryCents,
        direction: input.direction,
        quantity: input.quantity,
        openedAtMs: input.openedAtMs,
        note: "actual_before_or_at_max_hold",
      });
    }
    const decisionMs = maxHoldAt;
    const exec = executeAfterDelay({
      direction: input.direction,
      quantity: input.quantity,
      decisionMs,
      delayMs: input.delayMs,
      terminalMs: holdEndMs,
      quotes: input.quotes,
    });
    if (exec.outcomeExtra === "insufficient_depth" || exec.executionCents === null) {
      return finish({
        base: {
          ...base,
          triggerMs: decisionMs,
          triggerKind: "time_stop_overlay",
          triggerMarkCents: null,
        },
        outcome: "insufficient_depth",
        executionMs: exec.executionMs,
        executionCents: null,
        depthFeasible: exec.depthFeasible,
        feesObserved: input.observedFeesDollars,
        isActual: false,
        entryCents: input.entryCents,
        direction: input.direction,
        quantity: input.quantity,
        openedAtMs: input.openedAtMs,
        note: `overlay_insufficient;${exec.note ?? ""}`,
      });
    }
    return finish({
      base: {
        ...base,
        triggerMs: decisionMs,
        triggerKind: "time_stop_overlay",
        triggerMarkCents:
          input.direction === "long"
            ? exec.executionCents! - input.entryCents
            : input.entryCents - exec.executionCents!,
      },
      outcome: "time_stop_overlay",
      executionMs: exec.executionMs,
      executionCents: exec.executionCents,
      depthFeasible: exec.depthFeasible,
      feesObserved: input.observedFeesDollars,
      isActual: false,
      entryCents: input.entryCents,
      direction: input.direction,
      quantity: input.quantity,
      openedAtMs: input.openedAtMs,
      note: "exited_at_max_hold",
    });
  }

  // --- P1–P4 / P6 ---
  const passive = input.policy.kind === "passive_limit";
  const scan = scanTargetStop({
    direction: input.direction,
    entryCents: input.entryCents,
    quantity: input.quantity,
    startMs: input.openedAtMs,
    endMs: holdEndMs,
    targetCents: input.policy.targetCents,
    stopCents: passive ? null : input.policy.stopCents,
    passiveTradeThroughOnly: passive,
    quotes: input.quotes,
  });

  if (scan.structural) {
    return finish({
      base,
      outcome: "structurally_unreachable",
      executionMs: null,
      executionCents: null,
      depthFeasible: null,
      feesObserved: input.observedFeesDollars,
      isActual: false,
      entryCents: input.entryCents,
      direction: input.direction,
      quantity: input.quantity,
      openedAtMs: input.openedAtMs,
      note: scan.note,
    });
  }

  if (scan.ambiguous) {
    return finish({
      base,
      outcome: "ambiguous_equal_ts",
      executionMs: null,
      executionCents: null,
      depthFeasible: null,
      feesObserved: input.observedFeesDollars,
      isActual: false,
      entryCents: input.entryCents,
      direction: input.direction,
      quantity: input.quantity,
      openedAtMs: input.openedAtMs,
      note: scan.note,
    });
  }

  if (scan.hit) {
    const exec = executeAfterDelay({
      direction: input.direction,
      quantity: input.quantity,
      decisionMs: scan.hit.atMs,
      delayMs: input.delayMs,
      terminalMs: holdEndMs,
      quotes: input.quotes,
    });
    if (exec.outcomeExtra != null || exec.executionCents === null) {
      return finish({
        base: {
          ...base,
          triggerMs: scan.hit.atMs,
          triggerKind: scan.hit.kind,
          triggerMarkCents: scan.hit.markCents,
        },
        outcome: exec.outcomeExtra ?? "unresolved",
        executionMs: exec.executionMs,
        executionCents: null,
        depthFeasible: exec.depthFeasible,
        feesObserved: input.observedFeesDollars,
        isActual: false,
        entryCents: input.entryCents,
        direction: input.direction,
        quantity: input.quantity,
        openedAtMs: input.openedAtMs,
        note: exec.note,
      });
    }
    return finish({
      base: {
        ...base,
        triggerMs: scan.hit.atMs,
        triggerKind: scan.hit.kind,
        triggerMarkCents: scan.hit.markCents,
      },
      outcome: scan.hit.kind,
      executionMs: exec.executionMs,
      executionCents: exec.executionCents,
      depthFeasible: true,
      feesObserved: input.observedFeesDollars,
      isActual: false,
      entryCents: input.entryCents,
      direction: input.direction,
      quantity: input.quantity,
      openedAtMs: input.openedAtMs,
      // Stops do not execute at trigger — execution is delayed as-of book.
      note:
        scan.hit.kind === "stop"
          ? "stop_trigger_then_delayed_executable_exit"
          : null,
    });
  }

  // Terminal liquidation at close.
  const decisionMs = holdEndMs;
  const exec = executeAfterDelay({
    direction: input.direction,
    quantity: input.quantity,
    decisionMs,
    delayMs: 0, // terminal: liquidate at close as-of; delay already explored on triggers
    terminalMs: holdEndMs,
    quotes: input.quotes,
  });
  // Apply delay from close for sensitivity: decision at close - delay? Spec: delays after trigger.
  // For terminal, apply delay only if close - delay still in window; else use close as-of.
  const termDecision = Math.max(input.openedAtMs, holdEndMs - input.delayMs);
  const termExec = executeAfterDelay({
    direction: input.direction,
    quantity: input.quantity,
    decisionMs: termDecision,
    delayMs: input.delayMs,
    terminalMs: holdEndMs,
    quotes: input.quotes,
  });
  const use = input.delayMs > 0 ? termExec : exec;
  if (use.executionCents === null || use.outcomeExtra != null) {
    return finish({
      base: {
        ...base,
        triggerMs: decisionMs,
        triggerKind: "terminal_liq",
        triggerMarkCents: null,
      },
      outcome: use.outcomeExtra ?? "unresolved",
      executionMs: use.executionMs,
      executionCents: null,
      depthFeasible: use.depthFeasible,
      feesObserved: input.observedFeesDollars,
      isActual: false,
      entryCents: input.entryCents,
      direction: input.direction,
      quantity: input.quantity,
      openedAtMs: input.openedAtMs,
      note: use.note ?? "terminal_unresolved",
    });
  }
  return finish({
    base: {
      ...base,
      triggerMs: decisionMs,
      triggerKind: "terminal_liq",
      triggerMarkCents:
        input.direction === "long"
          ? use.executionCents - input.entryCents
          : input.entryCents - use.executionCents,
    },
    outcome: "terminal_liq",
    executionMs: use.executionMs,
    executionCents: use.executionCents,
    depthFeasible: true,
    feesObserved: input.observedFeesDollars,
    isActual: false,
    entryCents: input.entryCents,
    direction: input.direction,
    quantity: input.quantity,
    openedAtMs: input.openedAtMs,
    note: "terminal_executable_liquidation",
  });
}

// Re-export PathQuote helper types for tests.
export type { Direction, PathQuote };
