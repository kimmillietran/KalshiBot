import type { PolicyId } from "./spec";
import type { AggregateSlice, PolicyEpisodeResult } from "./types";

const RESOLVED = new Set([
  "actual",
  "target",
  "stop",
  "partial_target",
  "remainder_target",
  "remainder_stop",
  "terminal_liq",
  "fallback_full",
]);

function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function aggregatePolicyResults(
  label: string,
  rows: readonly PolicyEpisodeResult[],
  baselines?: {
    actualByEpisode?: Map<string, number>;
    b1ByEpisode?: Map<string, number>;
    b2ByEpisode?: Map<string, number>;
  },
): AggregateSlice {
  const resolved = rows.filter(
    (r) => r.netDollars !== null && RESOLVED.has(r.outcome),
  );
  const nets = resolved.map((r) => r.netDollars!);
  const winners = nets.filter((n) => n > 0);
  const losers = nets.filter((n) => n < 0);
  const fees = rows.map((r) => r.feesTotal.feesDollars);

  let pairedN = 0;
  const pairedVsActual: number[] = [];
  const pairedVsB1: number[] = [];
  const pairedVsB2: number[] = [];
  for (const r of resolved) {
    const a = baselines?.actualByEpisode?.get(r.episodeId);
    if (a != null && r.netDollars != null) {
      pairedVsActual.push(r.netDollars - a);
      pairedN += 1;
    }
    const b1 = baselines?.b1ByEpisode?.get(r.episodeId);
    if (b1 != null && r.netDollars != null) pairedVsB1.push(r.netDollars - b1);
    const b2 = baselines?.b2ByEpisode?.get(r.episodeId);
    if (b2 != null && r.netDollars != null) pairedVsB2.push(r.netDollars - b2);
  }

  return {
    label,
    nEligible: rows.length,
    nResolved: resolved.length,
    nUnresolved: rows.length - resolved.length,
    nFallbackFull: rows.filter((r) => r.fallbackFullLiquidation).length,
    nFirstPartial: rows.filter((r) => r.firstPartialExecuted).length,
    nRemainderTarget: rows.filter((r) => r.remainderTargetHit).length,
    nRemainderStop: rows.filter((r) => r.remainderStopHit).length,
    nTerminal: rows.filter((r) => r.outcome === "terminal_liq").length,
    nInsufficientDepth: rows.filter((r) => r.outcome === "insufficient_depth").length,
    nAmbiguous: rows.filter((r) => r.outcome === "ambiguous_equal_ts").length,
    sumNetResolved: nets.length ? nets.reduce((a, b) => a + b, 0) : null,
    meanNetResolved: mean(nets),
    pairedMeanDeltaVsActual: mean(pairedVsActual),
    pairedMeanDeltaVsB1: mean(pairedVsB1),
    pairedMeanDeltaVsB2: mean(pairedVsB2),
    pairedN,
    avgWinner: mean(winners),
    avgLoser: mean(losers),
    maxLoss: nets.length ? Math.min(...nets) : null,
    meanHoldingMs: mean(
      rows.filter((r) => r.holdingMs != null).map((r) => r.holdingMs!),
    ),
    sumFees: fees.reduce((a, b) => a + b, 0),
    meanExitActions: mean(rows.map((r) => r.exitActionCount)),
  };
}

export function indexNetByEpisode(
  rows: readonly PolicyEpisodeResult[],
  policyId: PolicyId,
  delayMs: number,
): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (r.policyId !== policyId || r.delayMs !== delayMs) continue;
    if (r.netDollars == null) continue;
    m.set(r.episodeId, r.netDollars);
  }
  return m;
}
