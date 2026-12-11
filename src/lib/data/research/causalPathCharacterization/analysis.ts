import {
  CAUSAL_PATH_ASK_BANDS,
  CAUSAL_PATH_MATERIALITY,
  CAUSAL_PATH_TTE_BANDS,
  type DecisionClass,
} from "./spec";
import type {
  ContrastResult,
  ContinuationAfterPlus5,
  ObservationRow,
  PathSummary,
} from "./types";

export function askBandId(referenceAskCents: number): string {
  if (referenceAskCents <= 40) return "ask_le_40";
  if (referenceAskCents <= 60) return "ask_40_to_60";
  return "ask_gt_60";
}

export function tteBandId(tteMs: number): string {
  if (tteMs < 360_000) return "tte_180_360";
  return "tte_360_600";
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function dayCount(rows: readonly { utcDayKey: string }[]): number {
  return new Set(rows.map((r) => r.utcDayKey)).size;
}

function classifyContrast(input: {
  nA: number;
  nB: number;
  gA: number;
  gB: number;
  diff: number | null;
  materialThreshold: number;
  /** If true, larger |diff| with CI-style support would upgrade — here we use G/N only. */
  statisticallySupported: boolean;
}): { decisionClass: DecisionClass; descriptiveOnly: boolean; note: string } {
  const descriptiveOnly =
    input.nA < CAUSAL_PATH_MATERIALITY.minNForContrast
    || input.nB < CAUSAL_PATH_MATERIALITY.minNForContrast
    || input.gA < CAUSAL_PATH_MATERIALITY.minGForContrast
    || input.gB < CAUSAL_PATH_MATERIALITY.minGForContrast;

  if (descriptiveOnly) {
    return {
      decisionClass: "insufficient-observability-or-sample",
      descriptiveOnly: true,
      note: `N/G below contrast floor (need N≥${CAUSAL_PATH_MATERIALITY.minNForContrast}, G≥${CAUSAL_PATH_MATERIALITY.minGForContrast} per arm).`,
    };
  }
  if (input.diff == null || !Number.isFinite(input.diff)) {
    return {
      decisionClass: "insufficient-observability-or-sample",
      descriptiveOnly: false,
      note: "Diff unavailable.",
    };
  }
  const material = Math.abs(input.diff) >= input.materialThreshold;
  if (material && input.statisticallySupported) {
    return {
      decisionClass: "material-with-statistical-support",
      descriptiveOnly: false,
      note: "Material |diff| with both arms meeting N/G floor (fragile G≤8; not confirmation).",
    };
  }
  if (material) {
    return {
      decisionClass: "material-but-uncertain-exploratory",
      descriptiveOnly: false,
      note: "Material |diff| but uncertain under day-cluster fragility / multiple comparisons.",
    };
  }
  return {
    decisionClass: "evidence-against-material-association",
    descriptiveOnly: false,
    note: `|diff| below materiality reference (${input.materialThreshold}).`,
  };
}

function pairedRows(
  observations: readonly ObservationRow[],
  summaries: readonly PathSummary[],
): Array<ObservationRow & { summary: PathSummary }> {
  const byTicker = new Map(summaries.map((s) => [s.marketTicker, s]));
  const out: Array<ObservationRow & { summary: PathSummary }> = [];
  for (const o of observations) {
    const s = byTicker.get(o.marketTicker);
    if (s) out.push({ ...o, summary: s });
  }
  return out;
}

function reachRatePlus15BeforeMinus10(
  rows: readonly (ObservationRow & { summary: PathSummary })[],
): { rate: number | null; n: number } {
  let num = 0;
  let den = 0;
  for (const r of rows) {
    const cell = r.summary.firstPassages.find(
      (c) => c.favorableCents === 15 && c.adverseCents === 10,
    );
    if (!cell) continue;
    if (cell.status === "structurally-unreachable") continue;
    if (cell.status === "unobservable-ordering") continue;
    den += 1;
    if (cell.status === "favorable-first") num += 1;
  }
  return { rate: den === 0 ? null : num / den, n: den };
}

function contrastArms(input: {
  contrastId: string;
  stratum: string | null;
  groupA: string;
  groupB: string;
  rowsA: readonly (ObservationRow & { summary: PathSummary })[];
  rowsB: readonly (ObservationRow & { summary: PathSummary })[];
}): ContrastResult[] {
  const results: ContrastResult[] = [];
  const reachA = reachRatePlus15BeforeMinus10(input.rowsA);
  const reachB = reachRatePlus15BeforeMinus10(input.rowsB);
  const reachDiff =
    reachA.rate != null && reachB.rate != null
      ? (reachA.rate - reachB.rate) * 100
      : null;
  const reachClass = classifyContrast({
    nA: reachA.n,
    nB: reachB.n,
    gA: dayCount(input.rowsA),
    gB: dayCount(input.rowsB),
    diff: reachDiff,
    materialThreshold: CAUSAL_PATH_MATERIALITY.reachabilityPp,
    // With G≤8 we treat N/G floor as "support" but flag fragility in note.
    statisticallySupported:
      reachA.n >= CAUSAL_PATH_MATERIALITY.minNForContrast
      && reachB.n >= CAUSAL_PATH_MATERIALITY.minNForContrast
      && dayCount(input.rowsA) >= CAUSAL_PATH_MATERIALITY.minGForContrast
      && dayCount(input.rowsB) >= CAUSAL_PATH_MATERIALITY.minGForContrast
      && reachDiff != null
      && Math.abs(reachDiff) >= CAUSAL_PATH_MATERIALITY.reachabilityPp,
  });
  results.push({
    contrastId: input.contrastId,
    stratum: input.stratum,
    groupA: input.groupA,
    groupB: input.groupB,
    metric: "P(tau_+15 < tau_-10) pp diff (excl unreachable/unobservable)",
    nA: reachA.n,
    nB: reachB.n,
    gA: dayCount(input.rowsA),
    gB: dayCount(input.rowsB),
    meanA: reachA.rate,
    meanB: reachB.rate,
    diff: reachDiff,
    decisionClass: reachClass.decisionClass,
    note: reachClass.note,
    descriptiveOnly: reachClass.descriptiveOnly,
  });

  const mfeA = mean(input.rowsA.map((r) => r.summary.mfeAskRefCents));
  const mfeB = mean(input.rowsB.map((r) => r.summary.mfeAskRefCents));
  const mfeDiff =
    mfeA != null && mfeB != null ? mfeA - mfeB : null;
  const mfeClass = classifyContrast({
    nA: input.rowsA.length,
    nB: input.rowsB.length,
    gA: dayCount(input.rowsA),
    gB: dayCount(input.rowsB),
    diff: mfeDiff,
    materialThreshold: CAUSAL_PATH_MATERIALITY.meanMfeCents,
    statisticallySupported:
      input.rowsA.length >= CAUSAL_PATH_MATERIALITY.minNForContrast
      && input.rowsB.length >= CAUSAL_PATH_MATERIALITY.minNForContrast
      && dayCount(input.rowsA) >= CAUSAL_PATH_MATERIALITY.minGForContrast
      && dayCount(input.rowsB) >= CAUSAL_PATH_MATERIALITY.minGForContrast
      && mfeDiff != null
      && Math.abs(mfeDiff) >= CAUSAL_PATH_MATERIALITY.meanMfeCents,
  });
  results.push({
    contrastId: input.contrastId,
    stratum: input.stratum,
    groupA: input.groupA,
    groupB: input.groupB,
    metric: "mean MFE ask-ref ¢ diff",
    nA: input.rowsA.length,
    nB: input.rowsB.length,
    gA: dayCount(input.rowsA),
    gB: dayCount(input.rowsB),
    meanA: mfeA,
    meanB: mfeB,
    diff: mfeDiff,
    decisionClass: mfeClass.decisionClass,
    note: mfeClass.note,
    descriptiveOnly: mfeClass.descriptiveOnly,
  });
  return results;
}

export function runPrimaryContrasts(input: {
  observations: readonly ObservationRow[];
  summaries: readonly PathSummary[];
}): ContrastResult[] {
  const rows = pairedRows(input.observations, input.summaries);
  const out: ContrastResult[] = [];

  out.push(
    ...contrastArms({
      contrastId: "high-vs-low-er",
      stratum: null,
      groupA: "f2=high",
      groupB: "f2=low",
      rowsA: rows.filter((r) => r.buckets.f2 === "high"),
      rowsB: rows.filter((r) => r.buckets.f2 === "low"),
    }),
  );

  out.push(
    ...contrastArms({
      contrastId: "strongFavorable-vs-weak-f1",
      stratum: null,
      groupA: "f1=strongFavorable",
      groupB: "f1=weak",
      rowsA: rows.filter((r) => r.buckets.f1Class === "strongFavorable"),
      rowsB: rows.filter((r) => r.buckets.f1Class === "weak"),
    }),
  );

  out.push(
    ...contrastArms({
      contrastId: "compress-vs-expand",
      stratum: null,
      groupA: "f4=compressing",
      groupB: "f4=expanding",
      rowsA: rows.filter((r) => r.buckets.f4 === "compressing"),
      rowsB: rows.filter((r) => r.buckets.f4 === "expanding"),
    }),
  );

  out.push(
    ...contrastArms({
      contrastId: "tight-vs-nontight-book",
      stratum: null,
      groupA: "f6=tight",
      groupB: "f6=nontight",
      rowsA: rows.filter((r) => r.buckets.f6 === "tight"),
      rowsB: rows.filter((r) => r.buckets.f6 === "nontight"),
    }),
  );

  for (const f1 of ["strongFavorable", "weak"] as const) {
    const stratumRows = rows.filter((r) => r.buckets.f1Class === f1);
    out.push(
      ...contrastArms({
        contrastId: "high-vs-low-er-within-f1-strata",
        stratum: `f1=${f1}`,
        groupA: "f2=high",
        groupB: "f2=low",
        rowsA: stratumRows.filter((r) => r.buckets.f2 === "high"),
        rowsB: stratumRows.filter((r) => r.buckets.f2 === "low"),
      }),
    );
  }

  for (const f2 of ["high", "low"] as const) {
    const stratumRows = rows.filter((r) => r.buckets.f2 === f2);
    out.push(
      ...contrastArms({
        contrastId: "compress-vs-expand-within-er-strata",
        stratum: `f2=${f2}`,
        groupA: "f4=compressing",
        groupB: "f4=expanding",
        rowsA: stratumRows.filter((r) => r.buckets.f4 === "compressing"),
        rowsB: stratumRows.filter((r) => r.buckets.f4 === "expanding"),
      }),
    );
  }

  return out;
}

/** Bounded conditional slices: same primary contrasts within ask×tte bands (descriptive when thin). */
export function runConditionalContrasts(input: {
  observations: readonly ObservationRow[];
  summaries: readonly PathSummary[];
}): ContrastResult[] {
  const rows = pairedRows(input.observations, input.summaries);
  const out: ContrastResult[] = [];
  for (const ask of CAUSAL_PATH_ASK_BANDS) {
    for (const tte of CAUSAL_PATH_TTE_BANDS) {
      const slice = rows.filter(
        (r) => r.askBandId === ask.id && r.tteBandId === tte.id,
      );
      out.push(
        ...contrastArms({
          contrastId: "high-vs-low-er",
          stratum: `${ask.id}×${tte.id}`,
          groupA: "f2=high",
          groupB: "f2=low",
          rowsA: slice.filter((r) => r.buckets.f2 === "high"),
          rowsB: slice.filter((r) => r.buckets.f2 === "low"),
        }),
      );
    }
  }
  return out;
}

export function summarizeContinuation(
  rows: readonly ContinuationAfterPlus5[],
): Record<string, unknown> {
  const n = rows.length;
  if (n === 0) {
    return { n: 0, note: "No +5¢ landmarks." };
  }
  const rate = (key: "10" | "15" | "20" | "30") =>
    rows.filter((r) => r.reached[key]).length / n;
  return {
    n,
    g: dayCount(rows),
    conditionalNote:
      "Probabilities are conditional on having reached +5¢ ask-ref — not unconditional entry rates.",
    pReach10: rate("10"),
    pReach15: rate("15"),
    pReach20: rate("20"),
    pReach30: rate("30"),
    meanGivebackFromLandmarkCents: mean(
      rows.map((r) => r.maxGivebackFromLandmarkCents),
    ),
    meanGivebackFromPeakCents: mean(rows.map((r) => r.maxGivebackFromPeakCents)),
    meanRemainingTteMs: mean(rows.map((r) => r.remainingTteMs)),
  };
}

export { CAUSAL_PATH_ASK_BANDS, CAUSAL_PATH_TTE_BANDS };
