import type { PolicyId } from "./spec";
import type { AggregateSlice, PolicyEpisodeResult } from "./types";

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function mean(xs: number[]): number | null {
  if (!xs.length) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

const RESOLVED = new Set([
  "actual",
  "target",
  "stop",
  "terminal_liq",
  "passive_fill",
  "time_stop_overlay",
]);

export function isResolved(r: PolicyEpisodeResult): boolean {
  return RESOLVED.has(r.outcome) && r.netDollars !== null;
}

export function aggregateResults(
  rows: readonly PolicyEpisodeResult[],
  label: string,
  actualByEpisode?: Map<string, PolicyEpisodeResult>,
): AggregateSlice {
  const eligible = rows;
  const resolved = eligible.filter(isResolved);
  const nets = resolved.map((r) => r.netDollars!);
  const winners = nets.filter((n) => n > 0);
  const losers = nets.filter((n) => n < 0);
  const cents = resolved
    .map((r) => r.centsPerContract)
    .filter((c): c is number => c !== null);
  const holds = resolved
    .map((r) => r.holdingMs)
    .filter((h): h is number => h !== null);
  const fees = eligible.map((r) => r.fees.feesDollars);

  const pairedDeltas: number[] = [];
  if (actualByEpisode) {
    for (const r of resolved) {
      const a = actualByEpisode.get(r.episodeId);
      if (a && a.netDollars !== null && r.netDollars !== null) {
        pairedDeltas.push(r.netDollars - a.netDollars);
      }
    }
  }

  const boundNets: number[] = [];
  for (const r of eligible) {
    if (isResolved(r)) {
      boundNets.push(r.netDollars!);
    } else if (actualByEpisode) {
      const a = actualByEpisode.get(r.episodeId);
      if (a?.netDollars != null) boundNets.push(a.netDollars);
    }
  }

  const sumWin = winners.reduce((a, b) => a + b, 0);
  const sumLossAbs = Math.abs(losers.reduce((a, b) => a + b, 0));

  return {
    label,
    nEligible: eligible.length,
    nResolved: resolved.length,
    nUnresolved: eligible.length - resolved.length,
    nTarget: eligible.filter((r) => r.outcome === "target" || r.outcome === "passive_fill").length,
    nStop: eligible.filter((r) => r.outcome === "stop").length,
    nTerminal: eligible.filter((r) => r.outcome === "terminal_liq").length,
    nInsufficientDepth: eligible.filter((r) => r.outcome === "insufficient_depth").length,
    nAmbiguous: eligible.filter((r) => r.outcome === "ambiguous_equal_ts").length,
    sumNetResolved: nets.length ? nets.reduce((a, b) => a + b, 0) : null,
    meanNetResolved: mean(nets),
    medianNetResolved: median(nets),
    winRateResolved: nets.length ? winners.length / nets.length : null,
    avgWinner: mean(winners),
    avgLoser: mean(losers),
    profitFactor: sumLossAbs > 0 ? sumWin / sumLossAbs : sumWin > 0 ? Infinity : null,
    meanCentsPerContract: mean(cents),
    maxLoss: nets.length ? Math.min(...nets) : null,
    meanHoldingMs: mean(holds),
    sumFees: fees.length ? fees.reduce((a, b) => a + b, 0) : null,
    pairedMeanDeltaVsActual: mean(pairedDeltas),
    pairedN: pairedDeltas.length,
    meanNetBoundUsingActualForUnresolved: mean(boundNets),
  };
}

export function indexActual(
  rows: readonly PolicyEpisodeResult[],
  policyId: PolicyId = "P0",
  delayMs = 0,
): Map<string, PolicyEpisodeResult> {
  const m = new Map<string, PolicyEpisodeResult>();
  for (const r of rows) {
    if (r.policyId === policyId && r.delayMs === delayMs) {
      m.set(r.episodeId, r);
    }
  }
  return m;
}
