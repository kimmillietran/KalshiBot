import {
  POST_PLUS5_MATERIALITY,
  POST_PLUS5_LANDMARK_GIVEBACK_CENTS,
  POST_PLUS5_TARGETS_VS_ENTRY_CENTS,
  type MatrixCellStatus,
} from "./spec";
import type {
  LandmarkMatrixRow,
  LandmarkRecord,
  MatrixAggregateCell,
} from "./types";

function mean(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function dayG(rows: readonly { utcDayKey: string }[]): number {
  return new Set(rows.map((r) => r.utcDayKey)).size;
}

export function aggregateMatrix(
  rows: readonly LandmarkMatrixRow[],
): MatrixAggregateCell[] {
  const out: MatrixAggregateCell[] = [];
  for (const mode of ["landmark-fixed", "trailing-peak"] as const) {
    for (const target of POST_PLUS5_TARGETS_VS_ENTRY_CENTS) {
      for (const gb of POST_PLUS5_LANDMARK_GIVEBACK_CENTS) {
        const cells = rows.flatMap((r) =>
          r.cells.filter(
            (c) =>
              c.mode === mode
              && c.targetVsEntryCents === target
              && c.givebackCents === gb,
          ).map((c) => ({ ...c, utcDayKey: r.utcDayKey })),
        );
        const counts: Record<MatrixCellStatus, number> = {
          "favorable-first": 0,
          "giveback-first": 0,
          "neither-by-close": 0,
          "unobservable-ordering": 0,
          "structurally-unreachable": 0,
          "already-satisfied-at-landmark": 0,
        };
        for (const c of cells) counts[c.status] += 1;
        const evaluable = cells.filter(
          (c) =>
            c.status === "favorable-first"
            || c.status === "giveback-first"
            || c.status === "neither-by-close",
        );
        const fav = cells.filter((c) => c.status === "favorable-first");
        const gbFirst = cells.filter((c) => c.status === "giveback-first");
        const nEval = evaluable.length;
        out.push({
          targetVsEntryCents: target,
          givebackCents: gb,
          mode,
          n: cells.length,
          g: dayG(cells),
          nFavorableFirst: counts["favorable-first"],
          nGivebackFirst: counts["giveback-first"],
          nNeither: counts["neither-by-close"],
          nUnobservable: counts["unobservable-ordering"],
          nUnreachable: counts["structurally-unreachable"],
          nAlreadySatisfied: counts["already-satisfied-at-landmark"],
          pFavorableFirst: nEval ? fav.length / nEval : null,
          pGivebackFirst: nEval ? gbFirst.length / nEval : null,
          meanIncrementalVsLandmarkCents: mean(
            cells
              .map((c) => c.incrementalVsLandmarkCents)
              .filter((v): v is number => v != null),
          ),
          meanTimeToTargetMs: mean(
            fav.map((c) => c.tauTargetMs).filter((v): v is number => v != null),
          ),
          meanTimeToGivebackMs: mean(
            gbFirst
              .map((c) => c.tauGivebackMs)
              .filter((v): v is number => v != null),
          ),
        });
      }
    }
  }
  return out;
}

export type ContrastSlice = {
  contrastId: string;
  groupA: string;
  groupB: string;
  nA: number;
  nB: number;
  gA: number;
  gB: number;
  /** P(favorable-first) for target=+15 giveback=5 landmark-fixed among evaluable */
  pFavA: number | null;
  pFavB: number | null;
  diffPp: number | null;
  meanIncA: number | null;
  meanIncB: number | null;
  decisionClass: string;
  note: string;
};

function cellMetric(
  rows: readonly LandmarkMatrixRow[],
  target = 15,
  gb = 5,
): { pFav: number | null; meanInc: number | null; n: number; g: number } {
  const cells = rows.flatMap((r) =>
    r.cells
      .filter(
        (c) =>
          c.mode === "landmark-fixed"
          && c.targetVsEntryCents === target
          && c.givebackCents === gb,
      )
      .map((c) => ({ ...c, utcDayKey: r.utcDayKey })),
  );
  const evaluable = cells.filter(
    (c) =>
      c.status === "favorable-first"
      || c.status === "giveback-first"
      || c.status === "neither-by-close",
  );
  const fav = evaluable.filter((c) => c.status === "favorable-first");
  return {
    pFav: evaluable.length ? fav.length / evaluable.length : null,
    meanInc: mean(
      cells
        .map((c) => c.incrementalVsLandmarkCents)
        .filter((v): v is number => v != null),
    ),
    n: evaluable.length,
    g: dayG(cells),
  };
}

function classify(
  nA: number,
  nB: number,
  gA: number,
  gB: number,
  diffPp: number | null,
): { decisionClass: string; note: string } {
  if (
    nA < POST_PLUS5_MATERIALITY.minNForContrast
    || nB < POST_PLUS5_MATERIALITY.minNForContrast
    || gA < POST_PLUS5_MATERIALITY.minGForContrast
    || gB < POST_PLUS5_MATERIALITY.minGForContrast
  ) {
    return {
      decisionClass: "insufficient-observability-or-sample",
      note: "Below N/G contrast floor.",
    };
  }
  if (diffPp == null) {
    return {
      decisionClass: "insufficient-observability-or-sample",
      note: "Diff unavailable.",
    };
  }
  if (Math.abs(diffPp) >= POST_PLUS5_MATERIALITY.reachabilityPp) {
    return {
      decisionClass: "material-but-uncertain-exploratory",
      note:
        "Material |pp| difference under G≤8 fragility; no CI excluding zero claimed.",
    };
  }
  return {
    decisionClass: "evidence-against-material-association",
    note: "|pp| below 10pp materiality reference.",
  };
}

export function runLandmarkStateContrasts(input: {
  landmarks: readonly LandmarkRecord[];
  matrices: readonly LandmarkMatrixRow[];
  timeToPlus5CutMs: number;
}): ContrastSlice[] {
  const byTicker = new Map(input.matrices.map((m) => [m.marketTicker, m]));
  const paired = input.landmarks
    .map((l) => ({ landmark: l, matrix: byTicker.get(l.marketTicker) }))
    .filter((x): x is { landmark: LandmarkRecord; matrix: LandmarkMatrixRow } =>
      Boolean(x.matrix)
    );

  const slices: ContrastSlice[] = [];

  const make = (
    contrastId: string,
    groupA: string,
    groupB: string,
    a: typeof paired,
    b: typeof paired,
  ) => {
    const mA = cellMetric(a.map((x) => x.matrix));
    const mB = cellMetric(b.map((x) => x.matrix));
    const diffPp =
      mA.pFav != null && mB.pFav != null ? (mA.pFav - mB.pFav) * 100 : null;
    const cls = classify(mA.n, mB.n, mA.g, mB.g, diffPp);
    slices.push({
      contrastId,
      groupA,
      groupB,
      nA: mA.n,
      nB: mB.n,
      gA: mA.g,
      gB: mB.g,
      pFavA: mA.pFav,
      pFavB: mB.pFav,
      diffPp,
      meanIncA: mA.meanInc,
      meanIncB: mB.meanInc,
      decisionClass: cls.decisionClass,
      note: cls.note,
    });
  };

  make(
    "updated-er-high-vs-low",
    "updatedER≥0.55",
    "updatedER<0.35",
    paired.filter(
      (x) =>
        x.landmark.updatedEfficiency15 != null
        && x.landmark.updatedEfficiency15 >= 0.55,
    ),
    paired.filter(
      (x) =>
        x.landmark.updatedEfficiency15 != null
        && x.landmark.updatedEfficiency15 < 0.35,
    ),
  );

  make(
    "time-to-plus5-fast-vs-slow",
    `timeTo+5≤${input.timeToPlus5CutMs}ms`,
    `timeTo+5>${input.timeToPlus5CutMs}ms`,
    paired.filter((x) => x.landmark.timeToPlus5Ms <= input.timeToPlus5CutMs),
    paired.filter((x) => x.landmark.timeToPlus5Ms > input.timeToPlus5CutMs),
  );

  for (const band of ["ask_le_40", "ask_40_to_60", "ask_gt_60"]) {
    const inBand = paired.filter((x) => x.landmark.entryAskBandId === band);
    make(
      "ask-band-er-within",
      `${band}|updatedER≥0.55`,
      `${band}|updatedER<0.35`,
      inBand.filter(
        (x) =>
          x.landmark.updatedEfficiency15 != null
          && x.landmark.updatedEfficiency15 >= 0.55,
      ),
      inBand.filter(
        (x) =>
          x.landmark.updatedEfficiency15 != null
          && x.landmark.updatedEfficiency15 < 0.35,
      ),
    );
  }

  make(
    "remaining-tte-band",
    "tte_360_600",
    "tte_180_360",
    paired.filter((x) => x.landmark.remainingTteMs >= 360_000),
    paired.filter((x) => x.landmark.remainingTteMs < 360_000),
  );

  return slices;
}

/** Freeze median time-to-+5 before outcome matrices are interpreted. */
export function medianTimeToPlus5Ms(
  landmarks: readonly LandmarkRecord[],
): number {
  const xs = [...landmarks.map((l) => l.timeToPlus5Ms)].sort((a, b) => a - b);
  if (xs.length === 0) return 0;
  return xs[Math.floor(xs.length / 2)]!;
}
