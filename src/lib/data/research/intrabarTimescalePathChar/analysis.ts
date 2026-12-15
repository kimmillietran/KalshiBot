/**
 * Aggregations: warn metrics, continuous associations, timing sensitivity,
 * incremental-info strata, BTC opportunity funnel, market-shape reps.
 */

import { meanAtMark } from "./btcFeatures";
import {
  INTRABAR_BTC_BOUNDARY_MS,
  INTRABAR_COINBASE_ALIGN_SHIFT_MS,
  INTRABAR_FAILURE_CRITERIA,
  INTRABAR_REACTION_DELAY_MS,
} from "./spec";
import type {
  AlignShiftResult,
  FunnelCounts,
  MarketPathRow,
} from "./types";

function rate(num: number, den: number): number | null {
  if (den <= 0) return null;
  return num / den;
}

function dayClusteredRate(
  rows: readonly { utcDayKey: string; hit: boolean }[],
): { overall: number | null; byDay: Record<string, number | null>; g: number } {
  const byDay: Record<string, { n: number; h: number }> = {};
  for (const r of rows) {
    const b = byDay[r.utcDayKey] ?? { n: 0, h: 0 };
    b.n += 1;
    if (r.hit) b.h += 1;
    byDay[r.utcDayKey] = b;
  }
  const days = Object.keys(byDay);
  const overall = rate(
    rows.filter((r) => r.hit).length,
    rows.length,
  );
  const out: Record<string, number | null> = {};
  for (const d of days) {
    out[d] = rate(byDay[d]!.h, byDay[d]!.n);
  }
  return { overall, byDay: out, g: days.length };
}

export function summarizeDiscreteWarn(
  rows: readonly MarketPathRow[],
  kind: "ema_sep_drop" | "w_liq" | "w_liq_persist_1s" | "completed_1m_sep_drop",
): Record<string, unknown> {
  const a5Rows = rows.filter((r) => r.adverse.status === "a5");
  const cont = rows.filter((r) => r.adverse.continuingWinner === true);
  let hit = 0;
  let fp = 0;
  const leads: number[] = [];
  const delayStill: Record<string, { n: number; h: number }> = {};
  for (const d of INTRABAR_REACTION_DELAY_MS) {
    delayStill[`delay_${d}`] = { n: 0, h: 0 };
  }

  for (const r of rows) {
    const w = r.discreteWarns.find((x) => x.kind === kind);
    if (!w) continue;
    // Strict precede: hit only when warn fires before A5 (leadToA5Ms > 0).
    // Post-A5 / same-ms fires must not inflate Hit|A5 for lead-time tables.
    const precedesA5 =
      w.fired
      && w.leadToA5Ms != null
      && w.leadToA5Ms > 0;
    if (r.adverse.status === "a5" && precedesA5) hit += 1;
    if (r.adverse.continuingWinner === true && w.fired) fp += 1;
    if (r.adverse.status === "a5" && precedesA5) {
      leads.push(w.leadToA5Ms!);
    }
    if (r.adverse.status === "a5" && precedesA5) {
      for (const d of INTRABAR_REACTION_DELAY_MS) {
        const key = `delay_${d}`;
        const ok = w.precedesA5AfterDelay[key];
        if (ok == null) continue;
        delayStill[key]!.n += 1;
        if (ok) delayStill[key]!.h += 1;
      }
    }
  }

  leads.sort((a, b) => a - b);
  const medianLead =
    leads.length === 0
      ? null
      : leads.length % 2 === 1
        ? leads[(leads.length - 1) / 2]!
        : (leads[leads.length / 2 - 1]! + leads[leads.length / 2]!) / 2;

  const incidenceRows = rows.map((r) => ({
    utcDayKey: r.landmark.utcDayKey,
    hit: r.discreteWarns.find((x) => x.kind === kind)?.fired === true,
  }));

  return {
    kind,
    incidence: dayClusteredRate(incidenceRows),
    hitRateGivenA5: rate(hit, a5Rows.length),
    fpAmongContinuingWinners: rate(fp, cont.length),
    medianLeadToA5Ms: medianLead,
    nLeadObservable: leads.length,
    stillPrecedesAfterDelay: Object.fromEntries(
      Object.entries(delayStill).map(([k, v]) => [k, rate(v.h, v.n)]),
    ),
  };
}

export function continuousAssociations(rows: readonly MarketPathRow[]): Record<string, unknown> {
  const at15 = rows.map((r) => {
    const m = r.btcMarks.find((x) => x.markOffsetMs === 15_000);
    return {
      a5: r.adverse.status === "a5",
      er15: m?.efficiency15 ?? null,
      er30: m?.efficiency30 ?? null,
      momDet: m?.momDeterioration ?? null,
      sepDrop: m?.sepDropFromLandmark ?? null,
    };
  });
  return {
    cadence: "5s clock marks; associations reported at +15s mark",
    note:
      "Continuous features — not discrete lead-time events. Compare conditional "
      + "means among A5 vs non-A5; no warn threshold for ER/mom in v0.",
    efficiency15: meanAtMark(at15.map((x) => ({ a5: x.a5, value: x.er15 }))),
    efficiency30: meanAtMark(at15.map((x) => ({ a5: x.a5, value: x.er30 }))),
    momDeterioration: meanAtMark(at15.map((x) => ({ a5: x.a5, value: x.momDet }))),
    sepDropFromLandmark: meanAtMark(
      at15.map((x) => ({ a5: x.a5, value: x.sepDrop })),
    ),
  };
}

export function btcTemporalOpportunity(rows: readonly MarketPathRow[]): Record<string, unknown> {
  const a5 = rows.filter((r) => r.adverse.status === "a5" && r.adverse.leadMsFromLandmark != null);
  const out: Record<string, number | null> = {};
  for (const b of INTRABAR_BTC_BOUNDARY_MS) {
    const before = a5.filter((r) => (r.adverse.leadMsFromLandmark ?? Infinity) < b).length;
    out[`a5_before_${b}ms`] = rate(before, a5.length);
  }
  return {
    nA5: a5.length,
    fractionA5BeforeBoundary: out,
    note:
      "Fraction of A5 events occurring before the next clock boundary — "
      + "temporal opportunity for BTC features to fire first.",
  };
}

export function incrementalInfoByStrata(rows: readonly MarketPathRow[]): Record<string, unknown> {
  const strata = new Map<string, MarketPathRow[]>();
  for (const r of rows) {
    const key = r.contractAtLandmark.tteStratum;
    const list = strata.get(key) ?? [];
    list.push(r);
    strata.set(key, list);
  }
  const out: Record<string, unknown> = {};
  for (const [key, list] of strata) {
    out[key] = {
      n: list.length,
      emaSep: summarizeDiscreteWarn(list, "ema_sep_drop"),
      wLiqPersist: summarizeDiscreteWarn(list, "w_liq_persist_1s"),
      continuous: continuousAssociations(list),
    };
  }
  return {
    note:
      "Predeclared TTE contract-state strata at landmark (v0: bid-distance at first "
      + "+5 crossing is degenerate and omitted). Assess whether BTC features retain "
      + "association within TTE — incremental vs contract state.",
    strata: out,
  };
}

export function evaluateAlignSensitivity(
  baseRows: readonly MarketPathRow[],
  shiftedByMs: ReadonlyMap<number, readonly MarketPathRow[]>,
): AlignShiftResult[] {
  const baseEma = summarizeDiscreteWarn(baseRows, "ema_sep_drop") as {
    hitRateGivenA5: number | null;
    fpAmongContinuingWinners: number | null;
  };
  const results: AlignShiftResult[] = [];
  for (const shift of INTRABAR_COINBASE_ALIGN_SHIFT_MS) {
    const rows = shift === 0 ? baseRows : (shiftedByMs.get(shift) ?? baseRows);
    const ema = summarizeDiscreteWarn(rows, "ema_sep_drop") as {
      hitRateGivenA5: number | null;
      fpAmongContinuingWinners: number | null;
    };
    const baseHit = baseEma.hitRateGivenA5;
    const hit = ema.hitRateGivenA5;
    const timingSensitive =
      baseHit != null
      && hit != null
      && Math.abs(baseHit - hit) >= 0.15;
    results.push({
      shiftMs: shift,
      emaSepWarnHitGivenA5: hit,
      emaSepWarnFpContinuing: ema.fpAmongContinuingWinners,
      timingSensitive,
    });
  }
  return results;
}

export function selectShapeRepresentatives(
  rows: readonly MarketPathRow[],
): Record<string, MarketPathRow | null> {
  const pickMax = (
    score: (r: MarketPathRow) => number | null,
  ): MarketPathRow | null => {
    let best: MarketPathRow | null = null;
    let bestScore = -Infinity;
    for (const r of rows) {
      const s = score(r);
      if (s == null || !Number.isFinite(s)) continue;
      if (s > bestScore) {
        bestScore = s;
        best = r;
      }
    }
    return best;
  };
  const pickMin = (
    score: (r: MarketPathRow) => number | null,
  ): MarketPathRow | null => {
    let best: MarketPathRow | null = null;
    let bestScore = Infinity;
    for (const r of rows) {
      const s = score(r);
      if (s == null || !Number.isFinite(s)) continue;
      if (s < bestScore) {
        bestScore = s;
        best = r;
      }
    }
    return best;
  };

  return {
    efficientDirectional: pickMax((r) => r.shapeScores.efficiency30At15s),
    inefficientOscillation: pickMin((r) => r.shapeScores.efficiency30At15s),
    momentumDeterioration: pickMin((r) => r.shapeScores.momDeteriorationAt15s),
    directionalRecovery: pickMax((r) => r.shapeScores.momDeteriorationAt15s),
    sustainedLiquidity: rows.find((r) => r.shapeScores.liqPersistFired) ?? null,
    transientLiquidity: rows.find((r) => r.shapeScores.liqInstantOnly) ?? null,
  };
}

export function failureCheck(input: {
  funnel: FunnelCounts;
  warnSummaries: Record<string, Record<string, unknown>>;
  align: AlignShiftResult[];
  temporal: Record<string, unknown>;
}): { failed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (input.funnel.landmarkReached < INTRABAR_FAILURE_CRITERIA.minLandmarks) {
    reasons.push(
      `landmarks ${input.funnel.landmarkReached} < min ${INTRABAR_FAILURE_CRITERIA.minLandmarks}`,
    );
  }
  const persist = input.warnSummaries.w_liq_persist_1s as {
    hitRateGivenA5: number | null;
    fpAmongContinuingWinners: number | null;
  } | undefined;
  const instant = input.warnSummaries.w_liq as {
    hitRateGivenA5: number | null;
    fpAmongContinuingWinners: number | null;
  } | undefined;
  if (
    persist?.hitRateGivenA5 != null
    && instant?.hitRateGivenA5 != null
    && persist.hitRateGivenA5
      < instant.hitRateGivenA5
        + INTRABAR_FAILURE_CRITERIA.minHitRateLiftVsInstantWLiq
  ) {
    // Instant W_liq is near-ubiquitous; persist must beat it on hit *or* show
    // materially lower FP among continuing winners to clear this gate.
    const fpOk =
      persist.fpAmongContinuingWinners != null
      && instant.fpAmongContinuingWinners != null
      && persist.fpAmongContinuingWinners
        <= instant.fpAmongContinuingWinners - 0.25;
    if (!fpOk) {
      reasons.push(
        "persist W_liq does not improve hit vs instantaneous W_liq "
          + "(and lacks large FP reduction among continuing winners)",
      );
    }
  }
  if (
    (instant?.fpAmongContinuingWinners ?? 0)
      > INTRABAR_FAILURE_CRITERIA.maxFpAmongContinuingWinners
  ) {
    reasons.push(
      `instantaneous W_liq FP among continuing winners `
        + `${instant?.fpAmongContinuingWinners} > `
        + `${INTRABAR_FAILURE_CRITERIA.maxFpAmongContinuingWinners}`,
    );
  }
  if (input.align.some((a) => a.shiftMs !== 0 && a.timingSensitive)) {
    reasons.push("EMA sep warn relationship timing-sensitive under ±1s/±3s Coinbase shifts");
  }
  const frac = input.temporal.fractionA5BeforeBoundary as
    | Record<string, number | null>
    | undefined;
  if (frac && (frac.a5_before_15000ms ?? 0) > 0.7) {
    reasons.push(
      "majority of A5 occurs before +15s boundary — limited BTC 15–30s opportunity",
    );
  }
  return { failed: reasons.length > 0, reasons };
}

export function emptyFunnel(): FunnelCounts {
  return {
    marketsScanned: 0,
    missingFloorStrike: 0,
    missingQuotes: 0,
    noEligibleOpportunity: 0,
    insufficientBtcWarmup: 0,
    opportunities: 0,
    landmarkReached: 0,
    a5: 0,
    censoredHorizon: 0,
    censoredClose: 0,
    censoredFailClosed: 0,
    continuingWinners: 0,
  };
}
