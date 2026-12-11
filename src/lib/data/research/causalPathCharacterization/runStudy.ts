import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";

import { ingestKalshiDayQuotes } from "@/lib/data/research/externalBtcDelayedRepricingPilot/ingestBounded";
import { defaultCacheRoot } from "@/lib/data/research/externalBtcDelayedRepricingPilot/checkpoint";
import { hashFileSha256 } from "@/lib/data/research/externalBtcDelayedRepricingPilot/streamCryptostructTick";
import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";

import {
  runConditionalContrasts,
  runPrimaryContrasts,
  summarizeContinuation,
} from "./analysis";
import {
  CAUSAL_PATH_ANALYSIS_VERSION,
  CAUSAL_PATH_BTC_WARMUP_BARS,
  CAUSAL_PATH_DISCLAIMER,
  CAUSAL_PATH_LABELS_SHA256,
  CAUSAL_PATH_STUDY_ID,
  CAUSAL_PATH_UTC_DAYS,
} from "./spec";
import { computeAtrSeries, rightmostCompletedBarIndex, tertileCutpoints } from "./indicators";
import {
  processMarketOpportunity,
  readQuotes,
  type SettlementLabel,
} from "./processMarket";
import {
  compactPathEvent,
  ensureOutDir,
  renderReportMarkdown,
  renderVisualHtml,
  sha256OfUtf8,
  writeGzipJsonl,
  writeJson,
} from "./serialize";
import type {
  ContinuationAfterPlus5,
  ContrastResult,
  MinuteBar,
  ObservationRow,
  PathSummary,
  StudyFunnel,
} from "./types";

function loadBars(path: string): MinuteBar[] {
  const bars: MinuteBar[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    bars.push(JSON.parse(line) as MinuteBar);
  }
  bars.sort((a, b) => a.openTimeMs - b.openTimeMs);
  return bars;
}

function loadLabels(path: string): Map<string, SettlementLabel> {
  const map = new Map<string, SettlementLabel>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as SettlementLabel;
    if (row.marketTicker) map.set(row.marketTicker, row);
  }
  return map;
}

function normalizeSettlement(
  result: string | null | undefined,
): "yes" | "no" | null {
  if (!result) return null;
  const r = result.toLowerCase();
  if (r === "yes") return "yes";
  if (r === "no") return "no";
  return null;
}

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

/** Stream quotes; keep only those at/after the earliest eligible observation. */
async function loadQuotesFromEligibleForward(input: {
  jsonlPath: string;
  startMs: number;
  expiryMs: number;
}): Promise<ExecutableQuote[]> {
  const { isEligibleQuote } = await import("./features");
  let observationTs: number | null = null;
  const kept: ExecutableQuote[] = [];
  for await (const q of readQuotes(input.jsonlPath)) {
    if (q.timestampMs < input.startMs || q.timestampMs >= input.expiryMs) continue;
    if (observationTs == null) {
      const tteMs = input.expiryMs - q.timestampMs;
      const elig = isEligibleQuote({
        yesBidCents: q.yesBidCents,
        yesAskCents: q.yesAskCents,
        yesBidSize: q.yesBidSize,
        yesAskSize: q.yesAskSize,
        tteMs,
        failClosed: q.failClosed,
        chainBreak: q.chainBreak,
      });
      if (!elig.ok) continue;
      observationTs = q.timestampMs;
      kept.push(q);
      continue;
    }
    if (q.timestampMs >= observationTs) kept.push(q);
  }
  return kept;
}

export type RunCausalPathInput = {
  rawRoot: string;
  labelsPath: string;
  candleDir: string;
  outDir: string;
  codeAuthoritySha: string;
  generatedAtUtc: string;
};

export async function runCausalPathCharacterizationStudy(
  input: RunCausalPathInput,
): Promise<{
  funnel: StudyFunnel;
  primaryContrasts: ContrastResult[];
  reportPath: string;
}> {
  ensureOutDir(input.outDir);
  const labelsSha = await hashFileSha256(input.labelsPath);
  if (labelsSha !== CAUSAL_PATH_LABELS_SHA256) {
    throw new Error(
      `Settlement labels SHA mismatch: ${labelsSha} != ${CAUSAL_PATH_LABELS_SHA256}`,
    );
  }
  const labels = loadLabels(input.labelsPath);

  const barsByDay = new Map<string, MinuteBar[]>();
  const candleHashes: Record<string, string> = {};
  const volLevelsForF3: number[] = [];
  let daysBtcBlocked = 0;

  for (const day of CAUSAL_PATH_UTC_DAYS) {
    const candlePath = join(input.candleDir, `${day}.jsonl`);
    if (!existsSync(candlePath)) {
      daysBtcBlocked += 1;
      continue;
    }
    candleHashes[day] = await hashFileSha256(candlePath);
    const bars = loadBars(candlePath);
    barsByDay.set(day, bars);
  }

  for (const bars of barsByDay.values()) {
    if (bars.length < CAUSAL_PATH_BTC_WARMUP_BARS + 20) continue;
    const closes = bars.map((b) => b.close);
    const atrs = computeAtrSeries(bars);
    for (let i = CAUSAL_PATH_BTC_WARMUP_BARS; i < bars.length; i += 30) {
      const atr = atrs[i];
      const close = closes[i]!;
      if (atr != null && close > 0) volLevelsForF3.push(atr / close);
    }
  }
  const f3Cutpoints = tertileCutpoints(volLevelsForF3);

  writeJson(join(input.outDir, "frozen-spec.json"), {
    studyId: CAUSAL_PATH_STUDY_ID,
    analysisVersion: CAUSAL_PATH_ANALYSIS_VERSION,
    disclaimer: CAUSAL_PATH_DISCLAIMER,
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    utcDays: CAUSAL_PATH_UTC_DAYS,
    labelsSha256: labelsSha,
    candleHashes,
    f3TertileCutpoints: f3Cutpoints,
    warmupBars: CAUSAL_PATH_BTC_WARMUP_BARS,
    frozenBeforePathMetrics: true,
  });

  const observations: ObservationRow[] = [];
  const summaries: PathSummary[] = [];
  const continuations: ContinuationAfterPlus5[] = [];
  const exclusionCounts: Record<string, number> = {};
  let marketsScanned = 0;
  let marketsSelected = 0;
  let marketsInsufficientWarmup = 0;
  let marketsIneligible = 0;
  let marketsPathComputed = 0;
  const pathEventLines: string[] = [];
  const zipHashes: Record<string, string> = {};
  const cacheRoot = defaultCacheRoot(input.outDir);

  const obsPath = join(input.outDir, "observation.jsonl");
  const sumPath = join(input.outDir, "path-summaries.jsonl");
  const contPath = join(input.outDir, "continuation-after-plus5.jsonl");
  writeFileSync(obsPath, "", "utf8");
  writeFileSync(sumPath, "", "utf8");
  writeFileSync(contPath, "", "utf8");

  for (const day of CAUSAL_PATH_UTC_DAYS) {
    const bars = barsByDay.get(day);
    if (!bars) {
      bump(exclusionCounts, "btc-regime-blocked");
      continue;
    }
    const zipPath = join(input.rawRoot, `kalshi-btc-15m_${day}.zip`);
    if (!existsSync(zipPath)) {
      bump(exclusionCounts, "missing-raw-zip");
      continue;
    }
    console.log(`[causal-path] ingest ${day}`);
    const kalshi = await ingestKalshiDayQuotes({
      utcDay: day,
      kalshiZipPath: zipPath,
      cacheRoot,
    });
    zipHashes[day] = kalshi.zipSha256;
    // Drop other days' bars from memory while processing this day heavily.
    console.log(
      `[causal-path] process ${day} contracts=${kalshi.contracts.length}`,
    );

    for (const contract of kalshi.contracts) {
      marketsScanned += 1;
      const quoteMeta = kalshi.quotesByTickerPaths.get(contract.ticker);
      if (!quoteMeta) {
        bump(exclusionCounts, "missing-quote-cache");
        marketsIneligible += 1;
        continue;
      }
      const label = labels.get(contract.ticker);
      if (label?.floorStrike == null || !Number.isFinite(label.floorStrike)) {
        bump(exclusionCounts, "missing-floor-strike");
        marketsIneligible += 1;
        continue;
      }

      const quotes = await loadQuotesFromEligibleForward({
        jsonlPath: quoteMeta.jsonlPath,
        startMs: contract.startMs,
        expiryMs: contract.expiryMs,
      });
      if (quotes.length === 0) {
        bump(exclusionCounts, "no-eligible-observation");
        marketsIneligible += 1;
        continue;
      }

      const result = processMarketOpportunity({
        marketTicker: contract.ticker,
        utcDayKey: day,
        startMs: contract.startMs,
        expiryMs: contract.expiryMs,
        quotes,
        bars,
        floorStrike: label.floorStrike,
        settlementResult: normalizeSettlement(label.result),
        f3Cutpoints,
      });
      if ("skipReason" in result) {
        bump(exclusionCounts, result.skipReason);
        if (result.skipReason.startsWith("insufficient-btc")) {
          marketsInsufficientWarmup += 1;
        } else if (result.skipReason === "no-eligible-observation") {
          marketsIneligible += 1;
        }
        continue;
      }
      marketsSelected += 1;
      marketsPathComputed += 1;
      observations.push(result.observation);
      summaries.push(result.summary);
      appendFileSync(obsPath, `${JSON.stringify(result.observation)}\n`);
      appendFileSync(sumPath, `${JSON.stringify(result.summary)}\n`);
      if (result.continuation) {
        continuations.push(result.continuation);
        appendFileSync(contPath, `${JSON.stringify(result.continuation)}\n`);
      }

      let seq = 0;
      let written = 0;
      for (const p of result.pathPoints) {
        if (p.timestampMs < result.observation.observationTimestampMs) continue;
        seq += 1;
        const keep =
          written < 8
          || p.gap
          || p.chainBreak
          || p.failClosed
          || seq % 10 === 0
          || p.timestampMs === result.continuation?.landmarkTimestampMs;
        if (!keep) continue;
        written += 1;
        if (written > 80) break;
        const endIdx = rightmostCompletedBarIndex(bars, p.timestampMs);
        pathEventLines.push(
          JSON.stringify(
            compactPathEvent({
              marketTicker: contract.ticker,
              sequence: seq,
              point: p,
              observationTimestampMs: result.observation.observationTimestampMs,
              remainingTteMs: Math.max(0, contract.expiryMs - p.timestampMs),
              btcClose: endIdx >= 0 ? bars[endIdx]!.close : null,
            }),
          ),
        );
      }
      // Cap path-event RAM: flush periodically to gzip-less temp then concat at end.
      if (pathEventLines.length > 50_000) {
        appendFileSync(
          join(input.outDir, "path-events.jsonl"),
          `${pathEventLines.join("\n")}\n`,
        );
        pathEventLines.length = 0;
      }
    }
    // Encourage GC between days
    if (global.gc) global.gc();
    console.log(
      `[causal-path] done ${day} selectedSoFar=${marketsSelected}`,
    );
  }

  if (pathEventLines.length > 0) {
    appendFileSync(
      join(input.outDir, "path-events.jsonl"),
      `${pathEventLines.join("\n")}\n`,
    );
    pathEventLines.length = 0;
  }
  const eventsPlain = join(input.outDir, "path-events.jsonl");
  if (existsSync(eventsPlain)) {
    const lines = readFileSync(eventsPlain, "utf8")
      .split("\n")
      .filter((l) => l.trim());
    await writeGzipJsonl(join(input.outDir, "path-events.jsonl.gz"), lines);
  } else {
    await writeGzipJsonl(join(input.outDir, "path-events.jsonl.gz"), []);
  }

  const primaryContrasts = runPrimaryContrasts({ observations, summaries });
  const conditionalContrasts = runConditionalContrasts({
    observations,
    summaries,
  });
  const continuationSummary = summarizeContinuation(continuations);

  const byDay = new Map<string, PathSummary[]>();
  for (const s of summaries) {
    const list = byDay.get(s.utcDayKey) ?? [];
    list.push(s);
    byDay.set(s.utcDayKey, list);
  }
  const representativePaths: Array<{
    marketTicker: string;
    side: string;
    mfeAskRefCents: number;
    maeAskRefCents: number;
    points: Array<{ tOffsetSec: number; bidExcAskRef: number; btcClose: number | null }>;
  }> = [];
  for (const day of [...byDay.keys()].sort()) {
    const list = [...byDay.get(day)!].sort(
      (a, b) => a.mfeAskRefCents - b.mfeAskRefCents,
    );
    if (list.length === 0) continue;
    const mid = list[Math.floor(list.length / 2)]!;
    const obs = observations.find((o) => o.marketTicker === mid.marketTicker);
    if (!obs) continue;
    representativePaths.push({
      marketTicker: mid.marketTicker,
      side: mid.side,
      mfeAskRefCents: mid.mfeAskRefCents,
      maeAskRefCents: mid.maeAskRefCents,
      points: [
        {
          tOffsetSec: 0,
          bidExcAskRef: mid.referenceBidCents - mid.referenceAskCents,
          btcClose: obs.features.btcClose,
        },
        {
          tOffsetSec: Math.max(1, (mid.timeToMfeMs ?? 60_000) / 1000),
          bidExcAskRef: mid.mfeAskRefCents,
          btcClose: obs.features.btcClose,
        },
        {
          tOffsetSec: Math.max(
            2,
            ((mid.timeToMaeMs ?? mid.timeToMfeMs ?? 120_000) / 1000),
          ),
          bidExcAskRef: -mid.maeAskRefCents,
          btcClose: obs.features.btcClose,
        },
      ],
    });
    if (representativePaths.length >= 12) break;
  }

  const funnel: StudyFunnel = {
    daysScheduled: CAUSAL_PATH_UTC_DAYS.length,
    daysBtcBlocked,
    marketsScanned,
    marketsSelected,
    marketsInsufficientWarmup,
    marketsIneligible,
    marketsPathComputed,
    continuationLandmarks: continuations.length,
    exclusionCounts,
  };

  const reportObj = {
    studyId: CAUSAL_PATH_STUDY_ID,
    analysisVersion: CAUSAL_PATH_ANALYSIS_VERSION,
    disclaimer: CAUSAL_PATH_DISCLAIMER,
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    funnel,
    f3TertileCutpoints: f3Cutpoints,
    primaryContrasts,
    conditionalContrasts,
    continuationSummary,
    reconstructionLimits: {
      can: [
        "Executable bid/ask events after t",
        "First-passage matrix and MFE/MAE",
        "Conditional +5 continuation",
      ],
      cannot: [
        "Full L2 depth",
        "Maker fills",
        "TV BTCUSDC parity",
      ],
    },
    attestation: {
      purchaseOccurred: false,
      subscriptionOccurred: false,
      tradeOrOrderOccurred: false,
      liveCaptureStarted: false,
      sealedOutcomesOpened: false,
      regimeToExitOptimized: false,
      simulatedPathsAtObservedQuotes: true,
    },
  };

  writeJson(join(input.outDir, "report.json"), reportObj);
  const reportMd = renderReportMarkdown({
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    funnel,
    primaryContrasts,
    conditionalContrasts,
    continuationSummary,
    f3Cutpoints,
    inputHashes: {
      labels: labelsSha,
      ...Object.fromEntries(
        Object.entries(candleHashes).map(([d, h]) => [`candle:${d}`, h]),
      ),
      ...Object.fromEntries(
        Object.entries(zipHashes).map(([d, h]) => [`zip:${d}`, h]),
      ),
    },
  });
  writeFileSync(join(input.outDir, "report.md"), reportMd, "utf8");
  writeFileSync(
    join(input.outDir, "visual-report.html"),
    renderVisualHtml({
      primaryContrasts,
      continuationSummary,
      observations,
      summaries,
      continuations,
      representativePaths,
    }),
    "utf8",
  );

  writeJson(join(input.outDir, "reproduction.json"), {
    command: "npm run research:causal-path-characterization",
    studyId: CAUSAL_PATH_STUDY_ID,
    generatedAtUtc: input.generatedAtUtc,
    codeAuthoritySha: input.codeAuthoritySha,
    labelsSha256: labelsSha,
    candleHashes,
    zipHashes,
    outputHashes: {
      "report.json": sha256OfUtf8(`${JSON.stringify(reportObj, null, 2)}\n`),
      "report.md": sha256OfUtf8(reportMd),
    },
  });

  return {
    funnel,
    primaryContrasts,
    reportPath: join(input.outDir, "report.md"),
  };
}
