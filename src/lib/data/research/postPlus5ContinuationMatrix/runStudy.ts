import { createReadStream, existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { createHash } from "node:crypto";

import { ingestKalshiDayQuotes } from "@/lib/data/research/externalBtcDelayedRepricingPilot/ingestBounded";
import { defaultCacheRoot } from "@/lib/data/research/externalBtcDelayedRepricingPilot/checkpoint";
import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";
import { CAUSAL_PATH_UTC_DAYS } from "@/lib/data/research/causalPathCharacterization/spec";
import {
  sideAskBidCents,
  sideSizes,
} from "@/lib/data/research/causalPathCharacterization/features";

import {
  aggregateMatrix,
  medianTimeToPlus5Ms,
  runLandmarkStateContrasts,
} from "./analysis";
import { computeTargetGivebackMatrix, findPlus5Landmark } from "./matrix";
import {
  POST_PLUS5_ANALYSIS_VERSION,
  POST_PLUS5_DISCLAIMER,
  POST_PLUS5_EXPECTED_PARENT,
  POST_PLUS5_PARENT_EXACT_HEAD,
  POST_PLUS5_PARENT_MERGE_COMMIT,
  POST_PLUS5_PARENT_STUDY_ID,
  POST_PLUS5_QUOTE_CACHE_ENRICHMENT_REASON,
  POST_PLUS5_STUDY_ID,
} from "./spec";
import type { LandmarkMatrixRow, LandmarkRecord, PathPrint } from "./types";
import { renderReportMarkdown, renderVisualHtml } from "./serialize";

type ObsRow = {
  marketTicker: string;
  utcDayKey: string;
  observationTimestampMs: number;
  closeTimeMs: number;
  side: "YES" | "NO";
  features: {
    referenceAskCents: number;
    referenceBidCents: number;
    signedTrendSep: number | null;
    efficiency15: number | null;
    volLevel: number | null;
    volChange: number | null;
    pullbackDepth: number | null;
    spreadCents: number;
    minBookSize: number;
    atrBuffer: number | null;
  };
  buckets: { f1Class: string; f2: string };
  askBandId: string;
  tteBandId: string;
  settlementResult: "yes" | "no" | null;
};

type ContRow = {
  marketTicker: string;
  utcDayKey: string;
  landmarkTimestampMs: number;
  remainingTteMs: number;
  updatedSignedTrendSep: number | null;
  updatedEfficiency15: number | null;
  spreadAtLandmarkCents: number | null;
  minBookSizeAtLandmark: number | null;
};

function sha256FileSync(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function loadJsonl<T>(path: string): T[] {
  const out: T[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    out.push(JSON.parse(line) as T);
  }
  return out;
}

async function* readQuotes(path: string): AsyncGenerator<ExecutableQuote> {
  const rl = createInterface({
    input: createReadStream(path, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    yield JSON.parse(line) as ExecutableQuote;
  }
}

function quotesToPrints(
  side: "YES" | "NO",
  quotes: readonly ExecutableQuote[],
  fromTs: number,
): PathPrint[] {
  const prints: PathPrint[] = [];
  for (const q of quotes) {
    if (q.timestampMs < fromTs) continue;
    const { askCents, bidCents, spreadCents } = sideAskBidCents({
      side,
      yesBidCents: q.yesBidCents,
      yesAskCents: q.yesAskCents,
    });
    const sizes = sideSizes({
      side,
      yesBidSize: q.yesBidSize,
      yesAskSize: q.yesAskSize,
    });
    prints.push({
      timestampMs: q.timestampMs,
      executableBidCents: sizes.bidSize >= 1 ? bidCents : null,
      spreadCents,
      bidSize: sizes.bidSize,
      askSize: sizes.askSize,
      gap: sizes.bidSize < 1,
      chainBreak: q.chainBreak,
      failClosed: q.failClosed,
    });
    void askCents;
  }
  return prints;
}

export type RunPostPlus5Input = {
  parentArtifactDir: string;
  rawRoot: string;
  /** Parent study quote cache root (…/causal-path-characterization-v0). */
  parentOutDirForCache: string;
  outDir: string;
  codeAuthoritySha: string;
  generatedAtUtc: string;
};

export async function runPostPlus5ContinuationMatrixStudy(
  input: RunPostPlus5Input,
): Promise<{ nLandmarks: number; reportPath: string }> {
  mkdirSync(input.outDir, { recursive: true });

  const obsPath = join(input.parentArtifactDir, "observation.jsonl");
  const contPath = join(input.parentArtifactDir, "continuation-after-plus5.jsonl");
  const frozenPath = join(input.parentArtifactDir, "frozen-spec.json");
  const reportPathParent = join(input.parentArtifactDir, "report.json");

  for (const p of [obsPath, contPath, frozenPath, reportPathParent]) {
    if (!existsSync(p)) {
      throw new Error(`Missing parent artifact: ${p}`);
    }
  }

  const observations = loadJsonl<ObsRow>(obsPath);
  const continuations = loadJsonl<ContRow>(contPath);
  const parentReport = JSON.parse(readFileSync(reportPathParent, "utf8")) as {
    funnel: { marketsSelected: number; continuationLandmarks: number };
  };

  if (observations.length !== POST_PLUS5_EXPECTED_PARENT.nObservations) {
    throw new Error(
      `Parent observation count ${observations.length} != `
        + `${POST_PLUS5_EXPECTED_PARENT.nObservations}`,
    );
  }
  if (continuations.length !== POST_PLUS5_EXPECTED_PARENT.nLandmarks) {
    throw new Error(
      `Parent landmark count ${continuations.length} != `
        + `${POST_PLUS5_EXPECTED_PARENT.nLandmarks}`,
    );
  }
  if (
    parentReport.funnel.marketsSelected !== POST_PLUS5_EXPECTED_PARENT.nObservations
    || parentReport.funnel.continuationLandmarks
      !== POST_PLUS5_EXPECTED_PARENT.nLandmarks
  ) {
    throw new Error("Parent report funnel does not match expected 757/696.");
  }

  const inputHashes = {
    observationJsonl: sha256FileSync(obsPath),
    continuationJsonl: sha256FileSync(contPath),
    frozenSpec: sha256FileSync(frozenPath),
    parentReport: sha256FileSync(reportPathParent),
  };

  writeFileSync(
    join(input.outDir, "frozen-followup-spec.json"),
    `${JSON.stringify({
      studyId: POST_PLUS5_STUDY_ID,
      analysisVersion: POST_PLUS5_ANALYSIS_VERSION,
      disclaimer: POST_PLUS5_DISCLAIMER,
      generatedAtUtc: input.generatedAtUtc,
      codeAuthoritySha: input.codeAuthoritySha,
      parent: {
        studyId: POST_PLUS5_PARENT_STUDY_ID,
        mergeCommit: POST_PLUS5_PARENT_MERGE_COMMIT,
        exactHead: POST_PLUS5_PARENT_EXACT_HEAD,
        expectedN: POST_PLUS5_EXPECTED_PARENT,
        artifactHashes: inputHashes,
      },
      quoteCacheEnrichmentReason: POST_PLUS5_QUOTE_CACHE_ENRICHMENT_REASON,
      frozenBeforeMatrices: true,
    }, null, 2)}\n`,
    "utf8",
  );

  const obsByTicker = new Map(observations.map((o) => [o.marketTicker, o]));
  const contByDay = new Map<string, ContRow[]>();
  for (const c of continuations) {
    const list = contByDay.get(c.utcDayKey) ?? [];
    list.push(c);
    contByDay.set(c.utcDayKey, list);
  }

  const landmarks: LandmarkRecord[] = [];
  const matrices: LandmarkMatrixRow[] = [];
  const cacheRoot = defaultCacheRoot(input.parentOutDirForCache);
  let rebuiltFromQuoteCache = 0;
  let missingQuotePath = 0;

  const landmarkOut = join(input.outDir, "landmarks.jsonl");
  const matrixOut = join(input.outDir, "matrix-rows.jsonl");
  writeFileSync(landmarkOut, "", "utf8");
  writeFileSync(matrixOut, "", "utf8");

  for (const day of CAUSAL_PATH_UTC_DAYS) {
    const dayCont = contByDay.get(day) ?? [];
    if (dayCont.length === 0) continue;
    const zipPath = join(input.rawRoot, `kalshi-btc-15m_${day}.zip`);
    if (!existsSync(zipPath)) {
      throw new Error(`Missing RAW zip for cache identity: ${zipPath}`);
    }
    console.log(`[post+5] quote-cache day ${day} landmarks=${dayCont.length}`);
    const kalshi = await ingestKalshiDayQuotes({
      utcDay: day,
      kalshiZipPath: zipPath,
      cacheRoot,
    });

    for (const c of dayCont) {
      const obs = obsByTicker.get(c.marketTicker);
      if (!obs) continue;
      const meta = kalshi.quotesByTickerPaths.get(c.marketTicker);
      if (!meta) {
        missingQuotePath += 1;
        continue;
      }
      const quotes: ExecutableQuote[] = [];
      for await (const q of readQuotes(meta.jsonlPath)) {
        if (q.timestampMs >= obs.observationTimestampMs) quotes.push(q);
      }
      const prints = quotesToPrints(obs.side, quotes, obs.observationTimestampMs);
      const found = findPlus5Landmark({
        referenceAskCents: obs.features.referenceAskCents,
        observationTimestampMs: obs.observationTimestampMs,
        prints,
      });
      if (!found) continue;
      rebuiltFromQuoteCache += 1;

      const landmark: LandmarkRecord = {
        marketTicker: c.marketTicker,
        utcDayKey: c.utcDayKey,
        side: obs.side,
        observationTimestampMs: obs.observationTimestampMs,
        closeTimeMs: obs.closeTimeMs,
        referenceAskCents: obs.features.referenceAskCents,
        referenceBidCents: obs.features.referenceBidCents,
        landmarkTimestampMs: found.timestampMs,
        landmarkBidCents: found.bidCents,
        landmarkAskRefExcCents: found.askRefExcCents,
        timeToPlus5Ms: found.timestampMs - obs.observationTimestampMs,
        remainingTteMs: Math.max(0, obs.closeTimeMs - found.timestampMs),
        entrySignedTrendSep: obs.features.signedTrendSep,
        entryEfficiency15: obs.features.efficiency15,
        entryVolLevel: obs.features.volLevel,
        entryVolChange: obs.features.volChange,
        entryPullbackDepth: obs.features.pullbackDepth,
        entrySpreadCents: obs.features.spreadCents,
        entryMinBookSize: obs.features.minBookSize,
        entryAskBandId: obs.askBandId,
        entryTteBandId: obs.tteBandId,
        entryF2: obs.buckets.f2,
        entryF1Class: obs.buckets.f1Class,
        updatedSignedTrendSep: c.updatedSignedTrendSep,
        updatedEfficiency15: c.updatedEfficiency15,
        spreadAtLandmarkCents: c.spreadAtLandmarkCents,
        minBookSizeAtLandmark: c.minBookSizeAtLandmark,
        atrBufferEntry: obs.features.atrBuffer,
        settlementResult: obs.settlementResult,
      };
      const cells = computeTargetGivebackMatrix({ landmark, prints });
      const matrixRow: LandmarkMatrixRow = {
        marketTicker: landmark.marketTicker,
        utcDayKey: landmark.utcDayKey,
        landmarkBidCents: landmark.landmarkBidCents,
        referenceAskCents: landmark.referenceAskCents,
        cells,
      };
      landmarks.push(landmark);
      matrices.push(matrixRow);
      appendFileSync(landmarkOut, `${JSON.stringify(landmark)}\n`);
      appendFileSync(matrixOut, `${JSON.stringify(matrixRow)}\n`);
    }
  }

  // Freeze time-to-+5 cut from landmark cohort before contrast interpretation
  const timeCut = medianTimeToPlus5Ms(landmarks);
  writeFileSync(
    join(input.outDir, "frozen-time-to-plus5-cut.json"),
    `${JSON.stringify({
      medianTimeToPlus5Ms: timeCut,
      n: landmarks.length,
      frozenBeforeContrastInterpretation: true,
    }, null, 2)}\n`,
  );

  const aggregates = aggregateMatrix(matrices);
  const contrasts = runLandmarkStateContrasts({
    landmarks,
    matrices,
    timeToPlus5CutMs: timeCut,
  });

  // Deterministic representative paths: median incremental for +15/gb5 landmark-fixed
  const reps = [...matrices]
    .map((m) => {
      const cell = m.cells.find(
        (c) =>
          c.mode === "landmark-fixed"
          && c.targetVsEntryCents === 15
          && c.givebackCents === 5,
      );
      return { m, cell };
    })
    .filter((x) => x.cell?.incrementalVsLandmarkCents != null)
    .sort(
      (a, b) =>
        (a.cell!.incrementalVsLandmarkCents ?? 0)
        - (b.cell!.incrementalVsLandmarkCents ?? 0),
    );
  const representative = [];
  if (reps.length > 0) {
    for (const idx of [
      0,
      Math.floor(reps.length / 4),
      Math.floor(reps.length / 2),
      Math.floor((3 * reps.length) / 4),
      reps.length - 1,
    ]) {
      const r = reps[idx]!;
      const lm = landmarks.find((l) => l.marketTicker === r.m.marketTicker)!;
      representative.push({
        marketTicker: r.m.marketTicker,
        side: lm.side,
        referenceAskCents: lm.referenceAskCents,
        landmarkBidCents: lm.landmarkBidCents,
        status: r.cell!.status,
        incrementalVsLandmarkCents: r.cell!.incrementalVsLandmarkCents,
        timeToPlus5Ms: lm.timeToPlus5Ms,
        updatedEfficiency15: lm.updatedEfficiency15,
      });
    }
  }

  const reportObj = {
    studyId: POST_PLUS5_STUDY_ID,
    analysisVersion: POST_PLUS5_ANALYSIS_VERSION,
    disclaimer: POST_PLUS5_DISCLAIMER,
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    parentVerification: {
      mergeCommit: POST_PLUS5_PARENT_MERGE_COMMIT,
      exactHead: POST_PLUS5_PARENT_EXACT_HEAD,
      nObservations: observations.length,
      nParentLandmarks: continuations.length,
      nRebuiltLandmarks: landmarks.length,
      rebuiltFromQuoteCache,
      missingQuotePath,
      terminologyNote:
        "PR #140 review relabeled material contrasts without CI to "
        + "material-but-uncertain-exploratory. Meeting N/G + materiality is not "
        + "statistical evidence excluding zero.",
      quoteCacheEnrichmentReason: POST_PLUS5_QUOTE_CACHE_ENRICHMENT_REASON,
      inputHashes,
    },
    frozenTimeToPlus5CutMs: timeCut,
    aggregates,
    contrasts,
    representative,
    attestation: {
      purchaseOccurred: false,
      liveCaptureStarted: false,
      tradeOrOrderOccurred: false,
      sealedOutcomesOpened: false,
      exitPolicyFitted: false,
      rawZipFullyReplayed: false,
      quoteCacheReusedFromParent: true,
    },
  };

  writeFileSync(
    join(input.outDir, "report.json"),
    `${JSON.stringify(reportObj, null, 2)}\n`,
  );
  const md = renderReportMarkdown(reportObj);
  writeFileSync(join(input.outDir, "report.md"), md);
  writeFileSync(
    join(input.outDir, "visual-report.html"),
    renderVisualHtml(reportObj),
  );
  writeFileSync(
    join(input.outDir, "reproduction.json"),
    `${JSON.stringify({
      command: "npm run research:post-plus5-continuation-matrix",
      generatedAtUtc: input.generatedAtUtc,
      codeAuthoritySha: input.codeAuthoritySha,
      parentMergeCommit: POST_PLUS5_PARENT_MERGE_COMMIT,
      inputHashes,
      reportSha256: createHash("sha256")
        .update(`${JSON.stringify(reportObj, null, 2)}\n`)
        .digest("hex"),
    }, null, 2)}\n`,
  );

  return {
    nLandmarks: landmarks.length,
    reportPath: join(input.outDir, "report.md"),
  };
}
