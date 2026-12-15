import type { EarlyBailDelayMs, EarlyBailPolicyId } from "./spec";
import type {
  LandmarkDiagnostics,
  PairedRow,
} from "./types";

function mean(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function tCrit95(df: number): number {
  if (df <= 1) return 12.706;
  if (df === 2) return 4.303;
  if (df === 3) return 3.182;
  if (df === 4) return 2.776;
  if (df === 5) return 2.571;
  if (df === 6) return 2.447;
  if (df === 7) return 2.365;
  if (df === 8) return 2.306;
  return 1.96;
}

function dayCluster(xs: readonly { utcDayKey: string; value: number }[]): {
  dayMean: number | null;
  ci95: { low: number; high: number } | null;
  g: number;
} {
  const by = new Map<string, number[]>();
  for (const x of xs) {
    const list = by.get(x.utcDayKey) ?? [];
    list.push(x.value);
    by.set(x.utcDayKey, list);
  }
  const means = [...by.values()].map((v) => mean(v)!);
  const g = means.length;
  if (g === 0) return { dayMean: null, ci95: null, g: 0 };
  const dayMean = mean(means)!;
  if (g === 1) return { dayMean, ci95: null, g };
  const v = means.reduce((a, m) => a + (m - dayMean) ** 2, 0) / (g - 1);
  const se = Math.sqrt(v / g);
  const half = tCrit95(g - 1) * se;
  return { dayMean, ci95: { low: dayMean - half, high: dayMean + half }, g };
}

export function summarizeWarningDiagnostics(
  rows: readonly LandmarkDiagnostics[],
) {
  const n = rows.length;
  const a5 = rows.filter((r) => r.adverseA5.timestampMs != null);
  const nA5 = a5.length;

  const lead = (warnTs: number | null, advTs: number | null) =>
    warnTs != null && advTs != null && warnTs < advTs
      ? advTs - warnTs
      : null;

  function warnStats(
    pick: (r: LandmarkDiagnostics) => {
      fired: boolean;
      timestampMs: number | null;
    },
  ) {
    const fired = rows.filter((r) => pick(r).fired);
    const precedes = a5.filter((r) => {
      const w = pick(r).timestampMs;
      return w != null && w < r.adverseA5.timestampMs!;
    });
    const leads = precedes
      .map((r) => lead(pick(r).timestampMs, r.adverseA5.timestampMs))
      .filter((x): x is number => x != null);
    const nonA5 = rows.filter((r) => r.adverseA5.timestampMs == null);
    const continuing = nonA5.filter((r) => r.continuingWinnerWithinH);
    const fp = continuing.filter((r) => pick(r).fired);
    return {
      incidence: fired.length / n,
      nFired: fired.length,
      hitRateGivenA5: nA5 ? precedes.length / nA5 : null,
      nPrecedesA5: precedes.length,
      meanLeadMs: mean(leads),
      medianLeadMs:
        leads.length === 0
          ? null
          : [...leads].sort((a, b) => a - b)[Math.floor(leads.length / 2)]!,
      falsePositiveAmongContinuingWinners: continuing.length
        ? fp.length / continuing.length
        : null,
      nContinuingWinners: continuing.length,
      nFpContinuing: fp.length,
    };
  }

  const within1s = {
    wLiq: rows.filter((r) => r.warnIncidenceFirstSecond.wLiq).length / n,
    wDepth: rows.filter((r) => r.warnIncidenceFirstSecond.wDepth).length / n,
    wSpread: rows.filter((r) => r.warnIncidenceFirstSecond.wSpread).length / n,
  };

  const firstComponentCounts = {
    depth: rows.filter((r) => r.liquidity.firstComponent === "depth").length,
    spread: rows.filter((r) => r.liquidity.firstComponent === "spread").length,
    both: rows.filter((r) => r.liquidity.firstComponent === "both").length,
    neither: rows.filter((r) => r.liquidity.firstComponent === "neither").length,
  };

  const persist = {
    nObservable: rows.filter((r) => r.liquidity.wLiqPersist1s.observable).length,
    nFired: rows.filter((r) => r.liquidity.wLiqPersist1s.fired).length,
    rateAmongWLiq: (() => {
      const base = rows.filter((r) => r.liquidity.wLiq.fired);
      if (base.length === 0) return null;
      return (
        base.filter((r) => r.liquidity.wLiqPersist1s.fired).length / base.length
      );
    })(),
    depthRecoveredWithin1sRate: (() => {
      const xs = rows
        .map((r) => r.persistence.depthRecoveredWithin1s)
        .filter((x): x is boolean => x != null);
      return xs.length ? xs.filter(Boolean).length / xs.length : null;
    })(),
    spreadRecoveredWithin1sRate: (() => {
      const xs = rows
        .map((r) => r.persistence.spreadRecoveredWithin1s)
        .filter((x): x is boolean => x != null);
      return xs.length ? xs.filter(Boolean).length / xs.length : null;
    })(),
  };

  const btcFunnel: Record<string, number> = {};
  for (const r of rows) {
    btcFunnel[r.btc.temporalClass] = (btcFunnel[r.btc.temporalClass] ?? 0) + 1;
  }
  const a5BeforeCandle = a5.filter((r) => {
    const next = r.btc.nextCompletedCandleCloseTimeMs;
    return (
      next != null
      && r.adverseA5.timestampMs != null
      && r.adverseA5.timestampMs < next
    );
  });

  const postWarn = {
    meanBidAtWarn: mean(
      rows
        .map((r) => r.postWarnBids.atWarn)
        .filter((x): x is number => x != null),
    ),
    meanBidAfter1s: mean(
      rows
        .map((r) => r.postWarnBids.after1s)
        .filter((x): x is number => x != null),
    ),
    meanBidAfter3s: mean(
      rows
        .map((r) => r.postWarnBids.after3s)
        .filter((x): x is number => x != null),
    ),
    meanBidAfter5s: mean(
      rows
        .map((r) => r.postWarnBids.after5s)
        .filter((x): x is number => x != null),
    ),
  };

  return {
    n,
    g: new Set(rows.map((r) => r.utcDayKey)).size,
    nA5,
    pA5: nA5 / n,
    wLiq: warnStats((r) => r.liquidity.wLiq),
    wDepth: warnStats((r) => r.liquidity.wDepth),
    wSpread: warnStats((r) => r.liquidity.wSpread),
    wLiqPersist1s: warnStats((r) => r.liquidity.wLiqPersist1s),
    withinFirstSecond: within1s,
    firstComponentCounts,
    persistence: persist,
    btcFunnel,
    meanMsLandmarkToNextCandle: mean(
      rows
        .map((r) => r.btc.msLandmarkToNextCandle)
        .filter((x): x is number => x != null),
    ),
    pA5BeforeNextCompletedCandle: nA5 ? a5BeforeCandle.length / nA5 : null,
    postWarnBids: postWarn,
  };
}

export function summarizePolicyEconomics(
  pairs: readonly PairedRow[],
  policyId: EarlyBailPolicyId,
  delayMs: EarlyBailDelayMs,
) {
  const rows = pairs.filter(
    (p) => p.policyId === policyId && p.delayMs === delayMs,
  );
  const completed = rows.filter((p) => p.bothCompleted);
  const incs = completed
    .map((p) => p.incrementalVsLiquidateCents)
    .filter((v): v is number => v != null);
  const cluster = dayCluster(
    completed
      .filter((p) => p.incrementalVsLiquidateCents != null)
      .map((p) => ({
        utcDayKey: p.utcDayKey,
        value: p.incrementalVsLiquidateCents!,
      })),
  );
  return {
    policyId,
    delayMs,
    n: rows.length,
    nCompleted: completed.length,
    nUnresolved: rows.length - completed.length,
    meanIncrementalVsLiquidateCents: mean(incs),
    medianIncrementalVsLiquidateCents:
      incs.length === 0
        ? null
        : [...incs].sort((a, b) => a - b)[Math.floor(incs.length / 2)]!,
    meanPolicyNetCents: mean(
      completed
        .map((p) => p.policyNetCents)
        .filter((v): v is number => v != null),
    ),
    meanLiquidateNetCents: mean(
      completed
        .map((p) => p.liquidateNetCents)
        .filter((v): v is number => v != null),
    ),
    dayClusteredMeanIncrementalCents: cluster.dayMean,
    dayClusteredCi95: cluster.ci95,
    decisionKindCounts: completed.reduce<Record<string, number>>((acc, p) => {
      acc[p.decisionKind] = (acc[p.decisionKind] ?? 0) + 1;
      return acc;
    }, {}),
  };
}
