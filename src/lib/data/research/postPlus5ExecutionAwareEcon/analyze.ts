import {
  EXEC_AWARE_MATERIALITY,
  type ExecAwareDelayMs,
  type ExecAwarePolicyId,
  type ExecAwareQuantity,
} from "./spec";
import type {
  LandmarkOpportunity,
  PairedIncremental,
  PolicyAggregate,
  QuantileSummary,
  StratumAggregate,
} from "./types";

function mean(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  const w = pos - lo;
  return sorted[lo]! * (1 - w) + sorted[hi]! * w;
}

export function summarizeQuantiles(xs: readonly number[]): QuantileSummary {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    n: sorted.length,
    mean: mean(sorted),
    median: quantile(sorted, 0.5),
    p10: quantile(sorted, 0.1),
    p25: quantile(sorted, 0.25),
    p75: quantile(sorted, 0.75),
    p90: quantile(sorted, 0.9),
    min: sorted.length ? sorted[0]! : null,
    max: sorted.length ? sorted[sorted.length - 1]! : null,
  };
}

/** Student-t critical approx for 95% two-sided; df>=1. */
function tCrit95(df: number): number {
  if (df <= 1) return 12.706;
  if (df === 2) return 4.303;
  if (df === 3) return 3.182;
  if (df === 4) return 2.776;
  if (df === 5) return 2.571;
  if (df === 6) return 2.447;
  if (df === 7) return 2.365;
  if (df === 8) return 2.306;
  if (df <= 10) return 2.228;
  if (df <= 20) return 2.086;
  return 1.96;
}

function dayClusterStats(rows: readonly PairedIncremental[]): {
  daily: Array<{ utcDayKey: string; n: number; mean: number }>;
  dayMean: number | null;
  se: number | null;
  ci95: { low: number; high: number } | null;
  g: number;
} {
  const byDay = new Map<string, number[]>();
  for (const r of rows) {
    if (r.incrementalNetCents == null) continue;
    const list = byDay.get(r.utcDayKey) ?? [];
    list.push(r.incrementalNetCents);
    byDay.set(r.utcDayKey, list);
  }
  const daily = [...byDay.entries()]
    .map(([utcDayKey, vals]) => ({
      utcDayKey,
      n: vals.length,
      mean: mean(vals)!,
    }))
    .sort((a, b) => a.utcDayKey.localeCompare(b.utcDayKey));
  const g = daily.length;
  if (g === 0) {
    return { daily, dayMean: null, se: null, ci95: null, g: 0 };
  }
  const means = daily.map((d) => d.mean);
  const dayMean = mean(means)!;
  if (g === 1) {
    return { daily, dayMean, se: null, ci95: null, g };
  }
  const v =
    means.reduce((acc, m) => acc + (m - dayMean) ** 2, 0) / (g - 1);
  const se = Math.sqrt(v / g);
  const half = tCrit95(g - 1) * se;
  return {
    daily,
    dayMean,
    se,
    ci95: { low: dayMean - half, high: dayMean + half },
    g,
  };
}

function classify(input: {
  meanInc: number | null;
  ci: { low: number; high: number } | null;
  g: number;
  nUnresolved: number;
  n: number;
  delaySensitiveFlip: boolean;
}): { decisionClass: string; decisionNote: string } {
  if (input.n === 0) {
    return {
      decisionClass: "insufficient-observability",
      decisionNote: "No paired opportunities.",
    };
  }
  if (input.nUnresolved / input.n > 0.25) {
    return {
      decisionClass: "insufficient-observability",
      decisionNote:
        `Unresolved share ${(100 * input.nUnresolved / input.n).toFixed(1)}% `
        + "> 25%; interpret completed means cautiously; use all-entry bounds.",
    };
  }
  if (input.delaySensitiveFlip) {
    return {
      decisionClass: "results-sensitive-to-latency-or-fees",
      decisionNote:
        "Sign of mean incremental vs liquidation flips across delay grid.",
    };
  }
  if (input.meanInc == null) {
    return {
      decisionClass: "insufficient-observability",
      decisionNote: "No completed paired incrementals.",
    };
  }
  if (input.meanInc <= 0) {
    return {
      decisionClass: "economically-negative",
      decisionNote:
        `Mean incremental ${input.meanInc.toFixed(3)}¢ ≤ 0 vs immediate `
        + "liquidation (fee-aware completed pairs).",
    };
  }
  if (
    input.meanInc >= EXEC_AWARE_MATERIALITY.meanIncrementalCents
    && input.g >= EXEC_AWARE_MATERIALITY.minGForContrast
    && (input.ci == null || input.ci.low > 0)
  ) {
    return {
      decisionClass: "may-justify-future-independent-confirmation",
      decisionNote:
        `Positive mean incremental ${input.meanInc.toFixed(3)}¢ with `
        + "day-clustered CI excluding 0 (or single-day exploratory). "
        + "Still outcome-informed / G≤8 fragile — not confirmation.",
    };
  }
  return {
    decisionClass: "positive-but-fragile-exploratory",
    decisionNote:
      `Positive mean incremental ${input.meanInc.toFixed(3)}¢ but below `
      + "materiality / CI-excludes-zero bar, or G fragility (≤8).",
  };
}

export function aggregatePolicy(input: {
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  pairs: readonly PairedIncremental[];
  delaySensitiveFlip: boolean;
}): PolicyAggregate {
  const pairs = input.pairs.filter(
    (p) =>
      p.policyId === input.policyId
      && p.delayMs === input.delayMs
      && p.quantity === input.quantity,
  );
  const completed = pairs.filter((p) => p.bothCompleted);
  const incs = completed
    .map((p) => p.incrementalNetCents)
    .filter((v): v is number => v != null);
  const wins = incs.filter((x) => x > 0);
  const losses = incs.filter((x) => x < 0);
  const ties = incs.filter((x) => x === 0);
  const policyNets = completed
    .map((p) => p.policyNetCents)
    .filter((v): v is number => v != null);
  const liqNets = completed
    .map((p) => p.liquidateNetCents)
    .filter((v): v is number => v != null);
  const targetRows = pairs.filter((p) => p.targetFirst != null);
  const pTargetFirst = targetRows.length
    ? targetRows.filter((p) => p.targetFirst).length / targetRows.length
    : null;
  const givebacks = pairs
    .filter((p) => p.triggerKind === "giveback-stop")
    .map((p) => p.realizedGivebackVsLandmarkCents)
    .filter((v): v is number => v != null);
  const holds = pairs
    .map((p) => p.holdMsFromLandmark)
    .filter((v): v is number => v != null);
  const cluster = dayClusterStats(pairs);
  const nUnresolved = pairs.filter((p) => !p.bothCompleted).length;
  const decision = classify({
    meanInc: mean(incs),
    ci: cluster.ci95,
    g: cluster.g,
    nUnresolved,
    n: pairs.length,
    delaySensitiveFlip: input.delaySensitiveFlip,
  });

  return {
    policyId: input.policyId,
    delayMs: input.delayMs,
    quantity: input.quantity,
    n: pairs.length,
    g: new Set(pairs.map((p) => p.utcDayKey)).size,
    nCompletedPaired: completed.length,
    nUnresolvedEither: nUnresolved,
    meanIncrementalNetCents: mean(incs),
    medianIncrementalNetCents: summarizeQuantiles(incs).median,
    meanPolicyNetCents: mean(policyNets),
    meanLiquidateNetCents: mean(liqNets),
    meanWinnerIncrementalCents: mean(wins),
    meanLoserIncrementalCents: mean(losses),
    nIncrementalWins: wins.length,
    nIncrementalLosses: losses.length,
    nIncrementalTies: ties.length,
    pTargetFirst,
    givebackDistribution: summarizeQuantiles(givebacks),
    incrementalDistribution: summarizeQuantiles(incs),
    holdMsDistribution: summarizeQuantiles(holds),
    dayClusteredMeanIncrementalCents: cluster.dayMean,
    dayClusteredSeCents: cluster.se,
    dayClusteredCi95: cluster.ci95,
    dailyMeanIncrementalCents: cluster.daily,
    allEntryIncrementalLowerMeanCents: mean(
      pairs.map((p) => p.incrementalLowerBoundCents),
    ),
    allEntryIncrementalUpperMeanCents: mean(
      pairs.map((p) => p.incrementalUpperBoundCents),
    ),
    decisionClass: decision.decisionClass,
    decisionNote: decision.decisionNote,
  };
}

export function detectDelaySignFlip(input: {
  policyId: ExecAwarePolicyId;
  quantity: ExecAwareQuantity;
  pairs: readonly PairedIncremental[];
  delays: readonly ExecAwareDelayMs[];
}): boolean {
  const signs: number[] = [];
  for (const d of input.delays) {
    const incs = input.pairs
      .filter(
        (p) =>
          p.policyId === input.policyId
          && p.quantity === input.quantity
          && p.delayMs === d
          && p.incrementalNetCents != null,
      )
      .map((p) => p.incrementalNetCents!);
    const m = mean(incs);
    if (m == null) continue;
    signs.push(Math.sign(m));
  }
  return signs.includes(1) && signs.includes(-1);
}

/** Predeclared exploratory strata — cutpoints frozen, not optimized. */
export function runStrata(input: {
  landmarks: readonly LandmarkOpportunity[];
  pairs: readonly PairedIncremental[];
  policyId: ExecAwarePolicyId;
  delayMs: ExecAwareDelayMs;
  quantity: ExecAwareQuantity;
  timeToPlus5CutMs: number;
}): StratumAggregate[] {
  const lmByTicker = new Map(
    input.landmarks.map((l) => [l.marketTicker, l]),
  );
  const pairs = input.pairs.filter(
    (p) =>
      p.policyId === input.policyId
      && p.delayMs === input.delayMs
      && p.quantity === input.quantity,
  );

  const defs: Array<{
    stratumId: string;
    group: string;
    keep: (lm: LandmarkOpportunity) => boolean;
  }> = [
    {
      stratumId: "entry-ask-band",
      group: "ask_le_40",
      keep: (lm) => lm.referenceAskCents <= 40,
    },
    {
      stratumId: "entry-ask-band",
      group: "ask_40_to_60",
      keep: (lm) => lm.referenceAskCents > 40 && lm.referenceAskCents <= 60,
    },
    {
      stratumId: "entry-ask-band",
      group: "ask_gt_60",
      keep: (lm) => lm.referenceAskCents > 60,
    },
    {
      stratumId: "landmark-bid-band",
      group: "landmark_le_55",
      keep: (lm) => lm.landmarkBidCents <= 55,
    },
    {
      stratumId: "landmark-bid-band",
      group: "landmark_56_70",
      keep: (lm) => lm.landmarkBidCents >= 56 && lm.landmarkBidCents <= 70,
    },
    {
      stratumId: "landmark-bid-band",
      group: "landmark_gt_70",
      keep: (lm) => lm.landmarkBidCents > 70,
    },
    {
      stratumId: "remaining-tte",
      group: "tte_ge_360s",
      keep: (lm) => lm.remainingTteMs >= 360_000,
    },
    {
      stratumId: "remaining-tte",
      group: "tte_lt_360s",
      keep: (lm) => lm.remainingTteMs < 360_000,
    },
    {
      stratumId: "updated-er",
      group: "updatedER_ge_0.55",
      keep: (lm) =>
        lm.updatedEfficiency15 != null && lm.updatedEfficiency15 >= 0.55,
    },
    {
      stratumId: "updated-er",
      group: "updatedER_lt_0.35",
      keep: (lm) =>
        lm.updatedEfficiency15 != null && lm.updatedEfficiency15 < 0.35,
    },
    {
      stratumId: "time-to-plus5",
      group: "fast_le_median",
      keep: (lm) => lm.timeToPlus5Ms <= input.timeToPlus5CutMs,
    },
    {
      stratumId: "time-to-plus5",
      group: "slow_gt_median",
      keep: (lm) => lm.timeToPlus5Ms > input.timeToPlus5CutMs,
    },
  ];

  const out: StratumAggregate[] = [];
  for (const d of defs) {
    const subset = pairs.filter((p) => {
      const lm = lmByTicker.get(p.marketTicker);
      return lm != null && d.keep(lm);
    });
    const incs = subset
      .filter((p) => p.incrementalNetCents != null)
      .map((p) => p.incrementalNetCents!);
    const targetRows = subset.filter((p) => p.targetFirst != null);
    const thin =
      subset.length < EXEC_AWARE_MATERIALITY.minNForContrast
      || new Set(subset.map((p) => p.utcDayKey)).size
        < EXEC_AWARE_MATERIALITY.minGForContrast;
    out.push({
      stratumId: d.stratumId,
      group: d.group,
      policyId: input.policyId,
      delayMs: input.delayMs,
      quantity: input.quantity,
      n: subset.length,
      g: new Set(subset.map((p) => p.utcDayKey)).size,
      meanIncrementalNetCents: mean(incs),
      pTargetFirst: targetRows.length
        ? targetRows.filter((p) => p.targetFirst).length / targetRows.length
        : null,
      note: thin
        ? "Below N/G floor — exploratory only; not a subgroup winner selection."
        : "Predeclared stratum; cutpoints not optimized.",
    });
  }
  return out;
}

export function medianTimeToPlus5Ms(
  landmarks: readonly LandmarkOpportunity[],
): number {
  const xs = [...landmarks.map((l) => l.timeToPlus5Ms)].sort((a, b) => a - b);
  if (xs.length === 0) return 0;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 === 0
    ? Math.round((xs[mid - 1]! + xs[mid]!) / 2)
    : xs[mid]!;
}
