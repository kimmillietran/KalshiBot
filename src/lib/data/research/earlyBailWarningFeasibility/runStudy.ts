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
import type { MinuteBar } from "@/lib/data/research/causalPathCharacterization/types";

import {
  findAdverseA5,
  findAdversePeakMinus10,
  findAdverseReturnToEntry,
  isContinuingWinnerWithinH,
  bidAtOrAfter,
} from "./adverse";
import {
  summarizePolicyEconomics,
  summarizeWarningDiagnostics,
} from "./analyze";
import { pairVsLiquidate, simulatePolicies } from "./economics";
import {
  EARLY_BAIL_ADVERSE_GIVEBACK_CENTS,
  EARLY_BAIL_ANALYSIS_VERSION,
  EARLY_BAIL_DELAY_MS,
  EARLY_BAIL_DISCLAIMER,
  EARLY_BAIL_EXPECTED,
  EARLY_BAIL_HORIZON_MS,
  EARLY_BAIL_POLICY_IDS,
  EARLY_BAIL_STUDY_ID,
} from "./spec";
import {
  buildRecommendation,
  renderReportMarkdown,
  renderVisualHtml,
  type ReportPayload,
} from "./serialize";
import {
  detectBtcWarning,
  detectLiquidityWarnings,
  landmarkLiquidityBaseline,
  recoveryWithin1s,
} from "./warnings";
import type {
  LandmarkDiagnostics,
  LandmarkOpp,
  PairedRow,
  PathPrint,
  PolicyOutcome,
} from "./types";

type LandmarkFileRow = {
  marketTicker: string;
  utcDayKey: string;
  side: "YES" | "NO";
  observationTimestampMs: number;
  closeTimeMs: number;
  referenceAskCents: number;
  landmarkTimestampMs: number;
  landmarkBidCents: number;
  timeToPlus5Ms: number;
  remainingTteMs: number;
  updatedEfficiency15: number | null;
  settlementResult: "yes" | "no" | null;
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
): PathPrint[] {
  const prints: PathPrint[] = [];
  for (const q of quotes) {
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

function loadDayBars(candleDir: string, utcDayKey: string): MinuteBar[] {
  const path = join(candleDir, `${utcDayKey}.jsonl`);
  if (!existsSync(path)) {
    throw new Error(`Missing candle file: ${path}`);
  }
  return loadJsonl<MinuteBar>(path);
}

export type RunEarlyBailInput = {
  matrixArtifactDir: string;
  causalArtifactDir: string;
  /** Read-only quote cache root (may point at another worktree). */
  quoteCacheParentDir: string;
  rawRoot: string;
  outDir: string;
  codeAuthoritySha: string;
  generatedAtUtc: string;
};

export async function runEarlyBailWarningFeasibilityStudy(
  input: RunEarlyBailInput,
): Promise<{ nLandmarks: number; reportPath: string }> {
  mkdirSync(input.outDir, { recursive: true });

  const landmarkPath = join(input.matrixArtifactDir, "landmarks.jsonl");
  const matrixReportPath = join(input.matrixArtifactDir, "report.json");
  const candleDir = join(input.causalArtifactDir, "coinbase-candles-1m");
  const candleMeta = join(input.causalArtifactDir, "coinbase-candles-meta.json");

  for (const p of [landmarkPath, matrixReportPath, candleMeta]) {
    if (!existsSync(p)) throw new Error(`Missing required artifact: ${p}`);
  }

  const landmarksIn = loadJsonl<LandmarkFileRow>(landmarkPath);
  if (landmarksIn.length !== EARLY_BAIL_EXPECTED.nLandmarks) {
    throw new Error(
      `Expected ${EARLY_BAIL_EXPECTED.nLandmarks} landmarks, got ${landmarksIn.length}`,
    );
  }

  const inputHashes = {
    landmarksJsonl: sha256FileSync(landmarkPath),
    matrixReport: sha256FileSync(matrixReportPath),
    candleMeta: sha256FileSync(candleMeta),
  };

  writeFileSync(
    join(input.outDir, "frozen-spec.json"),
    `${JSON.stringify({
      studyId: EARLY_BAIL_STUDY_ID,
      analysisVersion: EARLY_BAIL_ANALYSIS_VERSION,
      disclaimer: EARLY_BAIL_DISCLAIMER,
      generatedAtUtc: input.generatedAtUtc,
      codeAuthoritySha: input.codeAuthoritySha,
      horizonMs: EARLY_BAIL_HORIZON_MS,
      adverseGivebackCents: EARLY_BAIL_ADVERSE_GIVEBACK_CENTS,
      delaysMs: EARLY_BAIL_DELAY_MS,
      policies: EARLY_BAIL_POLICY_IDS,
      frozenBeforeOutcomes: true,
      inputHashes,
    }, null, 2)}\n`,
  );

  const byDay = new Map<string, LandmarkFileRow[]>();
  for (const lm of landmarksIn) {
    const list = byDay.get(lm.utcDayKey) ?? [];
    list.push(lm);
    byDay.set(lm.utcDayKey, list);
  }

  const cacheRoot = defaultCacheRoot(input.quoteCacheParentDir);
  const diagnostics: LandmarkDiagnostics[] = [];
  const pairs: PairedRow[] = [];
  const outcomesOut = join(input.outDir, "policy-outcomes.jsonl");
  const diagOut = join(input.outDir, "landmark-diagnostics.jsonl");
  writeFileSync(outcomesOut, "", "utf8");
  writeFileSync(diagOut, "", "utf8");

  let missingQuotePath = 0;

  for (const day of CAUSAL_PATH_UTC_DAYS) {
    const dayLms = byDay.get(day) ?? [];
    if (dayLms.length === 0) continue;
    const zipPath = join(input.rawRoot, `kalshi-btc-15m_${day}.zip`);
    if (!existsSync(zipPath)) {
      throw new Error(`Missing RAW zip for cache identity: ${zipPath}`);
    }
    console.log(`[early-bail] day ${day} landmarks=${dayLms.length}`);
    const bars = loadDayBars(candleDir, day);
    const kalshi = await ingestKalshiDayQuotes({
      utcDay: day,
      kalshiZipPath: zipPath,
      cacheRoot,
    });

    for (const row of dayLms) {
      const meta = kalshi.quotesByTickerPaths.get(row.marketTicker);
      if (!meta) {
        missingQuotePath += 1;
        continue;
      }
      const quotes: ExecutableQuote[] = [];
      for await (const q of readQuotes(meta.jsonlPath)) {
        if (q.timestampMs >= row.observationTimestampMs) quotes.push(q);
      }
      const prints = quotesToPrints(row.side, quotes);
      const landmark: LandmarkOpp = {
        marketTicker: row.marketTicker,
        utcDayKey: row.utcDayKey,
        side: row.side,
        observationTimestampMs: row.observationTimestampMs,
        closeTimeMs: row.closeTimeMs,
        referenceAskCents: row.referenceAskCents,
        landmarkTimestampMs: row.landmarkTimestampMs,
        landmarkBidCents: row.landmarkBidCents,
        timeToPlus5Ms: row.timeToPlus5Ms,
        remainingTteMs: row.remainingTteMs,
        updatedEfficiency15: row.updatedEfficiency15,
        settlementResult: row.settlementResult,
      };

      const baseline = landmarkLiquidityBaseline({ landmark, prints });
      if (baseline == null) {
        missingQuotePath += 1;
        continue;
      }

      const adverseStop =
        landmark.landmarkBidCents - EARLY_BAIL_ADVERSE_GIVEBACK_CENTS;
      const adverseA5 = findAdverseA5({ landmark, prints });
      const adversePeak10 = findAdversePeakMinus10({ landmark, prints });
      const adverseReturnEntry = findAdverseReturnToEntry({ landmark, prints });
      const liquidity = detectLiquidityWarnings({
        landmark,
        prints,
        landmarkBidSize: baseline.bidSize,
        landmarkSpreadCents: baseline.spreadCents,
        adverseStopBid: adverseStop,
      });
      const btc = detectBtcWarning({ landmark, bars, adverseA5 });

      const diag: LandmarkDiagnostics = {
        marketTicker: landmark.marketTicker,
        utcDayKey: landmark.utcDayKey,
        landmarkBidCents: landmark.landmarkBidCents,
        landmarkBidSize: baseline.bidSize,
        landmarkSpreadCents: baseline.spreadCents,
        adverseA5,
        adversePeak10,
        adverseReturnEntry,
        liquidity,
        btc,
        continuingWinnerWithinH: isContinuingWinnerWithinH({
          landmark,
          prints,
          adverseA5Occurred: adverseA5.timestampMs != null,
        }),
        warnIncidenceFirstSecond: {
          wLiq:
            liquidity.wLiq.timestampMs != null
            && liquidity.wLiq.timestampMs - landmark.landmarkTimestampMs
              <= 1000,
          wDepth:
            liquidity.wDepth.timestampMs != null
            && liquidity.wDepth.timestampMs - landmark.landmarkTimestampMs
              <= 1000,
          wSpread:
            liquidity.wSpread.timestampMs != null
            && liquidity.wSpread.timestampMs - landmark.landmarkTimestampMs
              <= 1000,
        },
        persistence: {
          depthRecoveredWithin1s: recoveryWithin1s({
            prints,
            warnTimestampMs: liquidity.wDepth.timestampMs,
            landmarkBidSize: baseline.bidSize,
            landmarkSpreadCents: baseline.spreadCents,
            kind: "depth",
            closeTimeMs: landmark.closeTimeMs,
          }),
          spreadRecoveredWithin1s: recoveryWithin1s({
            prints,
            warnTimestampMs: liquidity.wSpread.timestampMs,
            landmarkBidSize: baseline.bidSize,
            landmarkSpreadCents: baseline.spreadCents,
            kind: "spread",
            closeTimeMs: landmark.closeTimeMs,
          }),
          liqPersisted1s: liquidity.wLiqPersist1s.fired
            ? true
            : liquidity.wLiq.fired
              ? false
              : null,
        },
        postWarnBids: {
          atWarn: liquidity.wLiq.bidCents,
          after1s:
            liquidity.wLiq.timestampMs == null
              ? null
              : bidAtOrAfter({
                prints,
                fromTimestampMs: liquidity.wLiq.timestampMs + 1000,
                closeTimeMs: landmark.closeTimeMs,
              }),
          after3s:
            liquidity.wLiq.timestampMs == null
              ? null
              : bidAtOrAfter({
                prints,
                fromTimestampMs: liquidity.wLiq.timestampMs + 3000,
                closeTimeMs: landmark.closeTimeMs,
              }),
          after5s:
            liquidity.wLiq.timestampMs == null
              ? null
              : bidAtOrAfter({
                prints,
                fromTimestampMs: liquidity.wLiq.timestampMs + 5000,
                closeTimeMs: landmark.closeTimeMs,
              }),
        },
      };
      diagnostics.push(diag);
      appendFileSync(diagOut, `${JSON.stringify(diag)}\n`);

      for (const delayMs of EARLY_BAIL_DELAY_MS) {
        const outcomes: PolicyOutcome[] = simulatePolicies({
          landmark,
          prints,
          delayMs,
          adverseA5,
          wLiqTimestampMs: liquidity.wLiq.timestampMs,
          wBtcTimestampMs: btc.warningTimestampMs,
        });
        const liquidate = outcomes.find((o) => o.policyId === "liquidate")!;
        for (const o of outcomes) {
          appendFileSync(outcomesOut, `${JSON.stringify(o)}\n`);
          if (o.policyId === "liquidate") continue;
          pairs.push(pairVsLiquidate({ liquidate, policy: o }));
        }
      }
    }
  }

  const warningSummary = summarizeWarningDiagnostics(diagnostics);
  const policyEconomics = [];
  for (const policyId of EARLY_BAIL_POLICY_IDS) {
    if (policyId === "liquidate") continue;
    for (const delayMs of EARLY_BAIL_DELAY_MS) {
      policyEconomics.push(
        summarizePolicyEconomics(pairs, policyId, delayMs),
      );
    }
  }

  const { recommendation, practicalImplications } = buildRecommendation({
    warningSummary,
    policyEconomics,
  });

  const reportObj: ReportPayload = {
    studyId: EARLY_BAIL_STUDY_ID,
    analysisVersion: EARLY_BAIL_ANALYSIS_VERSION,
    disclaimer: EARLY_BAIL_DISCLAIMER,
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    parentVerification: {
      nLandmarksInput: landmarksIn.length,
      nDiagnostics: diagnostics.length,
      missingQuotePath,
      quoteCacheParentDir: input.quoteCacheParentDir,
      quoteCacheReadOnly: true,
      inputHashes,
      note:
        "PR #142 appendix omitted from this v0 ship; economics use local fee/delay helpers.",
    },
    warningSummary,
    policyEconomics,
    recommendation,
    practicalImplications,
    attestation: {
      purchaseOccurred: false,
      liveCaptureStarted: false,
      tradeOrOrderOccurred: false,
      sealedOutcomesOpened: false,
      exitPolicyFitted: false,
      thresholdSearchPerformed: false,
      quoteCacheReusedReadOnly: true,
      pr142AppendixIncluded: false,
    },
  };

  writeFileSync(
    join(input.outDir, "report.json"),
    `${JSON.stringify(reportObj, null, 2)}\n`,
  );
  writeFileSync(
    join(input.outDir, "report.md"),
    renderReportMarkdown(reportObj),
  );
  writeFileSync(
    join(input.outDir, "visual-report.html"),
    renderVisualHtml(reportObj),
  );

  const outcomesGz = `${outcomesOut}.gz`;
  await pipeline(
    createReadStream(outcomesOut),
    createGzip(),
    createWriteStream(outcomesGz),
  );
  unlinkSync(outcomesOut);

  writeFileSync(
    join(input.outDir, "reproduction.json"),
    `${JSON.stringify({
      command: "npm run research:early-bail-warning-feasibility",
      generatedAtUtc: input.generatedAtUtc,
      codeAuthoritySha: input.codeAuthoritySha,
      inputHashes,
      policyOutcomesGz: "policy-outcomes.jsonl.gz",
      reportSha256: createHash("sha256")
        .update(`${JSON.stringify(reportObj, null, 2)}\n`)
        .digest("hex"),
    }, null, 2)}\n`,
  );

  return {
    nLandmarks: diagnostics.length,
    reportPath: join(input.outDir, "report.md"),
  };
}
