import type { AssociationSlice, EntryQualityRow } from "./types";

function mean(xs: number[]): number | null {
  if (!xs.length) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function summarizeSlice(
  rows: readonly EntryQualityRow[],
  label: string,
): AssociationSlice {
  const nets = rows
    .map((r) => r.outcomes.realizedNetDollars)
    .filter((n): n is number => n != null);
  const cents = rows
    .map((r) => r.outcomes.realizedCentsPerContract)
    .filter((n): n is number => n != null);
  const mfe = rows
    .map((r) => r.outcomes.holdMfeCents)
    .filter((n): n is number => n != null);
  const mae = rows
    .map((r) => r.outcomes.holdMaeCents)
    .filter((n): n is number => n != null);
  const wins = nets.filter((n) => n > 0).length;
  return {
    label,
    n: rows.length,
    meanNet: mean(nets),
    medianNet: median(nets),
    meanCentsPerContract: mean(cents),
    meanHoldMfe: mean(mfe),
    meanHoldMae: mean(mae),
    winRate: nets.length ? wins / nets.length : null,
  };
}

/** Continuous tertile split on a numeric feature (descriptive only — not threshold search). */
export function tertileSlices(
  rows: readonly EntryQualityRow[],
  featureName: string,
  getValue: (r: EntryQualityRow) => number | null,
): AssociationSlice[] {
  const withVal = rows
    .map((r) => ({ r, v: getValue(r) }))
    .filter((x): x is { r: EntryQualityRow; v: number } => x.v != null && Number.isFinite(x.v));
  if (withVal.length < 3) {
    return [summarizeSlice(withVal.map((x) => x.r), `${featureName}:insufficient_n`)];
  }
  const sorted = [...withVal].sort((a, b) => a.v - b.v);
  const n = sorted.length;
  const i1 = Math.floor(n / 3);
  const i2 = Math.floor((2 * n) / 3);
  const groups = [
    sorted.slice(0, i1),
    sorted.slice(i1, i2),
    sorted.slice(i2),
  ];
  return groups.map((g, idx) =>
    summarizeSlice(
      g.map((x) => x.r),
      `${featureName}:T${idx + 1}`,
    ),
  );
}

export function binarySlices(
  rows: readonly EntryQualityRow[],
  featureName: string,
  pred: (r: EntryQualityRow) => boolean | null,
): AssociationSlice[] {
  const yes: EntryQualityRow[] = [];
  const no: EntryQualityRow[] = [];
  const unk: EntryQualityRow[] = [];
  for (const r of rows) {
    const p = pred(r);
    if (p === true) yes.push(r);
    else if (p === false) no.push(r);
    else unk.push(r);
  }
  return [
    summarizeSlice(yes, `${featureName}:true`),
    summarizeSlice(no, `${featureName}:false`),
    ...(unk.length ? [summarizeSlice(unk, `${featureName}:unknown`)] : []),
  ];
}

/** Pearson correlation; returns null if insufficient finite pairs. */
export function pearson(
  xs: readonly number[],
  ys: readonly number[],
): number | null {
  if (xs.length !== ys.length || xs.length < 3) return null;
  const mx = mean([...xs]);
  const my = mean([...ys]);
  if (mx == null || my == null) return null;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i += 1) {
    const a = xs[i]! - mx;
    const b = ys[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx === 0 || dy === 0) return null;
  return num / Math.sqrt(dx * dy);
}

export function featureOutcomeCorrelations(
  rows: readonly EntryQualityRow[],
  features: ReadonlyArray<{ name: string; get: (r: EntryQualityRow) => number | null }>,
  outcomeGet: (r: EntryQualityRow) => number | null = (r) =>
    r.outcomes.realizedCentsPerContract,
): Array<{ feature: string; n: number; pearson: number | null }> {
  return features.map(({ name, get }) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of rows) {
      const x = get(r);
      const y = outcomeGet(r);
      if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      xs.push(x);
      ys.push(y);
    }
    return { feature: name, n: xs.length, pearson: pearson(xs, ys) };
  });
}
