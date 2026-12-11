import {
  appendFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";

import { ingestKalshiDayQuotes } from "@/lib/data/research/externalBtcDelayedRepricingPilot/ingestBounded";
import { defaultCacheRoot } from "@/lib/data/research/externalBtcDelayedRepricingPilot/checkpoint";
import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";
import { CAUSAL_PATH_UTC_DAYS } from "@/lib/data/research/causalPathCharacterization/spec";
import {
  sideAskBidCents,
  sideSizes,
} from "@/lib/data/research/causalPathCharacterization/features";
import { findPlus5Landmark } from "@/lib/data/research/postPlus5ContinuationMatrix/matrix";
import type { PathPrint as MatrixPathPrint } from "@/lib/data/research/postPlus5ContinuationMatrix/types";

import {
  aggregatePolicy,
  detectDelaySignFlip,
  medianTimeToPlus5Ms,
  runStrata,
} from "./analyze";
import { feeContractIdentity } from "./fees";
import { pairIncremental, simulatePolicy } from "./policies";
import {
  EXEC_AWARE_ANALYSIS_VERSION,
  EXEC_AWARE_CAUSAL_PARENT_ARTIFACT_DIR,
  EXEC_AWARE_DELAY_MS,
  EXEC_AWARE_DISCLAIMER,
  EXEC_AWARE_EXPECTED_PARENT,
  EXEC_AWARE_MATRIX_PARENT_EXACT_HEAD,
  EXEC_AWARE_MATRIX_PARENT_MERGE_COMMIT,
  EXEC_AWARE_MATRIX_PARENT_STUDY_ID,
  EXEC_AWARE_OBSERVABILITY_TOLERANCE_MS,
  EXEC_AWARE_POLICIES,
  EXEC_AWARE_POLICY_SELECTION_DISCLOSURE,
  EXEC_AWARE_QUANTITIES,
  EXEC_AWARE_QUOTE_CACHE_ENRICHMENT_REASON,
  EXEC_AWARE_STUDY_ID,
  type ExecAwarePolicyId,
} from "./spec";
import {
  buildRecommendation,
  renderReportMarkdown,
  renderVisualHtml,
  type ReportPayload,
} from "./serialize";
import type {
  LandmarkOpportunity,
  PairedIncremental,
  PathPrint,
  PolicyAggregate,
} from "./types";

type ObsRow = {
  marketTicker: string;
  utcDayKey: string;
  observationTimestampMs: number;
  closeTimeMs: number;
  side: "YES" | "NO";
  features: {
    referenceAskCents: number;
    referenceBidCents: number;
  };
  askBandId: string;
  tteBandId: string;
  settlementResult: "yes" | "no" | null;
};

type ContRow = {
  marketTicker: string;
  utcDayKey: string;
  remainingTteMs: number;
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
    const { bidCents, spreadCents } = sideAskBidCents({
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
  }
  return prints;
}

function extractPriorMatrixIncremental(matrixReportPath: string): unknown {
  if (!existsSync(matrixReportPath)) return null;
  const r = JSON.parse(readFileSync(matrixReportPath, "utf8")) as {
    aggregates?: Array<{
      mode: string;
      targetVsEntryCents: number;
      givebackCents: number;
      meanIncrementalVsLandmarkCents: number | null;
      pFavorableFirst: number | null;
      pGivebackFirst: number | null;
      n: number;
    }>;
  };
  const want = [
    { mode: "landmark-fixed", target: 10, gb: 3 },
    { mode: "landmark-fixed", target: 15, gb: 5 },
    { mode: "landmark-fixed", target: 20, gb: 5 },
    { mode: "landmark-fixed", target: 30, gb: 10 },
    { mode: "trailing-peak", target: 15, gb: 5 },
  ];
  return (r.aggregates ?? [])
    .filter((a) =>
      want.some(
        (w) =>
          a.mode === w.mode
          && a.targetVsEntryCents === w.target
          && a.givebackCents === w.gb,
      )
    )
    .map((a) => ({
      mode: a.mode,
      targetVsEntryCents: a.targetVsEntryCents,
      givebackCents: a.givebackCents,
      meanIncrementalVsLandmarkCents: a.meanIncrementalVsLandmarkCents,
      pFavorableFirst: a.pFavorableFirst,
      pGivebackFirst: a.pGivebackFirst,
      n: a.n,
      note: "fee-naive crossingBid−landmarkBid; not paired net P&L",
    }));
}

export type RunExecAwareInput = {
  causalArtifactDir: string;
  matrixArtifactDir: string;
  rawRoot: string;
  outDir: string;
  codeAuthoritySha: string;
  generatedAtUtc: string;
};

export async function runPostPlus5ExecutionAwareEconStudy(
  input: RunExecAwareInput,
): Promise<{ nLandmarks: number; reportPath: string }> {
  mkdirSync(input.outDir, { recursive: true });

  const obsPath = join(input.causalArtifactDir, "observation.jsonl");
  const contPath = join(input.causalArtifactDir, "continuation-after-plus5.jsonl");
  const frozenPath = join(input.causalArtifactDir, "frozen-spec.json");
  const causalReportPath = join(input.causalArtifactDir, "report.json");
  const matrixReportPath = join(input.matrixArtifactDir, "report.json");

  for (const p of [obsPath, contPath, frozenPath, causalReportPath]) {
    if (!existsSync(p)) throw new Error(`Missing causal artifact: ${p}`);
  }

  const observations = loadJsonl<ObsRow>(obsPath);
  const continuations = loadJsonl<ContRow>(contPath);
  const causalReport = JSON.parse(readFileSync(causalReportPath, "utf8")) as {
    funnel: { marketsSelected: number; continuationLandmarks: number };
  };

  if (observations.length !== EXEC_AWARE_EXPECTED_PARENT.nObservations) {
    throw new Error(
      `Parent observation count ${observations.length} != `
        + `${EXEC_AWARE_EXPECTED_PARENT.nObservations}`,
    );
  }
  if (continuations.length !== EXEC_AWARE_EXPECTED_PARENT.nLandmarks) {
    throw new Error(
      `Parent landmark count ${continuations.length} != `
        + `${EXEC_AWARE_EXPECTED_PARENT.nLandmarks}`,
    );
  }
  if (
    causalReport.funnel.marketsSelected !== EXEC_AWARE_EXPECTED_PARENT.nObservations
    || causalReport.funnel.continuationLandmarks
      !== EXEC_AWARE_EXPECTED_PARENT.nLandmarks
  ) {
    throw new Error("Causal report funnel does not match expected 757/696.");
  }

  const inputHashes = {
    observationJsonl: sha256FileSync(obsPath),
    continuationJsonl: sha256FileSync(contPath),
    frozenSpec: sha256FileSync(frozenPath),
    causalReport: sha256FileSync(causalReportPath),
    matrixReport: existsSync(matrixReportPath)
      ? sha256FileSync(matrixReportPath)
      : null,
  };

  writeFileSync(
    join(input.outDir, "frozen-followup-spec.json"),
    `${JSON.stringify({
      studyId: EXEC_AWARE_STUDY_ID,
      analysisVersion: EXEC_AWARE_ANALYSIS_VERSION,
      disclaimer: EXEC_AWARE_DISCLAIMER,
      policySelectionDisclosure: EXEC_AWARE_POLICY_SELECTION_DISCLOSURE,
      generatedAtUtc: input.generatedAtUtc,
      codeAuthoritySha: input.codeAuthoritySha,
      policies: EXEC_AWARE_POLICIES,
      delaysMs: EXEC_AWARE_DELAY_MS,
      quantities: EXEC_AWARE_QUANTITIES,
      observabilityToleranceMs: EXEC_AWARE_OBSERVABILITY_TOLERANCE_MS,
      feeContractIdentity: feeContractIdentity(),
      matrixParent: {
        studyId: EXEC_AWARE_MATRIX_PARENT_STUDY_ID,
        mergeCommit: EXEC_AWARE_MATRIX_PARENT_MERGE_COMMIT,
        exactHead: EXEC_AWARE_MATRIX_PARENT_EXACT_HEAD,
      },
      causalParentDir: EXEC_AWARE_CAUSAL_PARENT_ARTIFACT_DIR,
      expectedN: EXEC_AWARE_EXPECTED_PARENT,
      artifactHashes: inputHashes,
      quoteCacheEnrichmentReason: EXEC_AWARE_QUOTE_CACHE_ENRICHMENT_REASON,
      frozenBeforeSimulation: true,
    }, null, 2)}\n`,
  );

  const obsByTicker = new Map(observations.map((o) => [o.marketTicker, o]));
  const contByDay = new Map<string, ContRow[]>();
  for (const c of continuations) {
    const list = contByDay.get(c.utcDayKey) ?? [];
    list.push(c);
    contByDay.set(c.utcDayKey, list);
  }

  const landmarks: LandmarkOpportunity[] = [];
  const pairs: PairedIncremental[] = [];
  const cacheRoot = defaultCacheRoot(input.causalArtifactDir);
  let rebuiltFromQuoteCache = 0;
  let missingQuotePath = 0;

  const landmarkOut = join(input.outDir, "landmarks.jsonl");
  const pairsOut = join(input.outDir, "paired-outcomes.jsonl");
  writeFileSync(landmarkOut, "", "utf8");
  writeFileSync(pairsOut, "", "utf8");

  const continuationIds = EXEC_AWARE_POLICIES
    .filter((p) => p.kind === "continuation")
    .map((p) => p.id);

  for (const day of CAUSAL_PATH_UTC_DAYS) {
    const dayCont = contByDay.get(day) ?? [];
    if (dayCont.length === 0) continue;
    const zipPath = join(input.rawRoot, `kalshi-btc-15m_${day}.zip`);
    if (!existsSync(zipPath)) {
      throw new Error(`Missing RAW zip for cache identity: ${zipPath}`);
    }
    console.log(`[exec-aware] quote-cache day ${day} landmarks=${dayCont.length}`);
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
        prints: prints as MatrixPathPrint[],
      });
      if (!found) continue;
      rebuiltFromQuoteCache += 1;

      const landmark: LandmarkOpportunity = {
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
        entryAskBandId: obs.askBandId,
        entryTteBandId: obs.tteBandId,
        updatedEfficiency15: c.updatedEfficiency15,
        settlementResult: obs.settlementResult,
      };
      landmarks.push(landmark);
      appendFileSync(landmarkOut, `${JSON.stringify(landmark)}\n`);

      for (const delayMs of EXEC_AWARE_DELAY_MS) {
        for (const quantity of EXEC_AWARE_QUANTITIES) {
          const liquidate = simulatePolicy({
            landmark,
            prints,
            policyId: "liquidate",
            delayMs,
            quantity,
          });
          for (const policyId of continuationIds) {
            const policy = simulatePolicy({
              landmark,
              prints,
              policyId: policyId as ExecAwarePolicyId,
              delayMs,
              quantity,
            });
            const paired = pairIncremental({ liquidate, policy });
            pairs.push(paired);
            appendFileSync(pairsOut, `${JSON.stringify(paired)}\n`);
          }
        }
      }
    }
  }

  const timeCut = medianTimeToPlus5Ms(landmarks);
  writeFileSync(
    join(input.outDir, "frozen-time-to-plus5-cut.json"),
    `${JSON.stringify({
      medianTimeToPlus5Ms: timeCut,
      n: landmarks.length,
      frozenBeforeStratumInterpretation: true,
    }, null, 2)}\n`,
  );

  const aggregates: PolicyAggregate[] = [];
  for (const policyId of continuationIds) {
    for (const quantity of EXEC_AWARE_QUANTITIES) {
      const flip = detectDelaySignFlip({
        policyId: policyId as ExecAwarePolicyId,
        quantity,
        pairs,
        delays: EXEC_AWARE_DELAY_MS,
      });
      for (const delayMs of EXEC_AWARE_DELAY_MS) {
        aggregates.push(
          aggregatePolicy({
            policyId: policyId as ExecAwarePolicyId,
            delayMs,
            quantity,
            pairs,
            delaySensitiveFlip: flip,
          }),
        );
      }
    }
  }

  const strata = runStrata({
    landmarks,
    pairs,
    policyId: "cont_p15_gb5_fixed",
    delayMs: 0,
    quantity: 1,
    timeToPlus5CutMs: timeCut,
  });

  const recommendation = buildRecommendation(aggregates);
  const reportObj: ReportPayload = {
    studyId: EXEC_AWARE_STUDY_ID,
    analysisVersion: EXEC_AWARE_ANALYSIS_VERSION,
    disclaimer: EXEC_AWARE_DISCLAIMER,
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    parentVerification: {
      matrixMergeCommit: EXEC_AWARE_MATRIX_PARENT_MERGE_COMMIT,
      matrixExactHead: EXEC_AWARE_MATRIX_PARENT_EXACT_HEAD,
      nObservations: observations.length,
      nParentLandmarks: continuations.length,
      nRebuiltLandmarks: landmarks.length,
      rebuiltFromQuoteCache,
      missingQuotePath,
      quoteCacheEnrichmentReason: EXEC_AWARE_QUOTE_CACHE_ENRICHMENT_REASON,
      inputHashes,
      policySelectionDisclosure: EXEC_AWARE_POLICY_SELECTION_DISCLOSURE,
    },
    priorMatrixIncremental: extractPriorMatrixIncremental(matrixReportPath),
    feeContractIdentity: feeContractIdentity(),
    frozenTimeToPlus5CutMs: timeCut,
    aggregates,
    strata,
    recommendation,
    attestation: {
      purchaseOccurred: false,
      liveCaptureStarted: false,
      tradeOrOrderOccurred: false,
      sealedOutcomesOpened: false,
      exitPolicyFitted: false,
      rawZipFullyReplayed: false,
      quoteCacheReusedFromParent: true,
      outcomeInformedPolicySelection: true,
    },
  };

  writeFileSync(
    join(input.outDir, "report.json"),
    `${JSON.stringify(reportObj, null, 2)}\n`,
  );
  writeFileSync(join(input.outDir, "report.md"), renderReportMarkdown(reportObj));
  writeFileSync(
    join(input.outDir, "visual-report.html"),
    renderVisualHtml(reportObj),
  );
  // Compress bulky paired row dump for audit retention
  const pairsGz = `${pairsOut}.gz`;
  await pipeline(
    createReadStream(pairsOut),
    createGzip(),
    createWriteStream(pairsGz),
  );
  unlinkSync(pairsOut);

  writeFileSync(
    join(input.outDir, "reproduction.json"),
    `${JSON.stringify({
      command: "npm run research:post-plus5-execution-aware-econ",
      generatedAtUtc: input.generatedAtUtc,
      codeAuthoritySha: input.codeAuthoritySha,
      matrixParentMergeCommit: EXEC_AWARE_MATRIX_PARENT_MERGE_COMMIT,
      inputHashes,
      pairedOutcomesGz: "paired-outcomes.jsonl.gz",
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
