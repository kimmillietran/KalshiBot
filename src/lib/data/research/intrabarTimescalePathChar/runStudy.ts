/**
 * Friday exploratory runner for intrabar timescale path characterization v0.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  ingestCoinbaseSparseBbo,
  ingestKalshiDayQuotes,
} from "@/lib/data/research/externalBtcDelayedRepricingPilot/ingestBounded";
import type { ExecutableQuote } from "@/lib/data/research/externalBtcDelayedRepricingPilot/types";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

import {
  btcTemporalOpportunity,
  continuousAssociations,
  emptyFunnel,
  evaluateAlignSensitivity,
  failureCheck,
  incrementalInfoByStrata,
  selectShapeRepresentatives,
  summarizeDiscreteWarn,
} from "./analysis";
import { buildCoinbaseDaySeries } from "./coinbaseSeries";
import { processMarketIntrabar } from "./processMarket";
import { buildReportMarkdown, buildVisualHtml } from "./serialize";
import {
  INTRABAR_ANALYSIS_VERSION,
  INTRABAR_COINBASE_ALIGN_SHIFT_MS,
  INTRABAR_DISCLAIMER,
  INTRABAR_STUDY_ID,
  INTRABAR_UTC_DAYS,
} from "./spec";
import type {
  FunnelCounts,
  MarketPathRow,
  OpportunityRow,
} from "./types";

type SettlementLabel = {
  marketTicker: string;
  result?: string | null;
  floorStrike?: number | null;
};

function loadLabels(path: string): Map<string, SettlementLabel> {
  const map = new Map<string, SettlementLabel>();
  const text = readFileSync(path, "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as SettlementLabel;
    if (row.marketTicker) map.set(row.marketTicker, row);
  }
  return map;
}

async function loadQuotes(jsonlPath: string): Promise<ExecutableQuote[]> {
  const out: ExecutableQuote[] = [];
  const rl = createInterface({
    input: createReadStream(jsonlPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    out.push(JSON.parse(line) as ExecutableQuote);
  }
  return out;
}

function bump(funnel: FunnelCounts, key: keyof FunnelCounts): void {
  funnel[key] += 1;
}

export async function runIntrabarTimescalePathCharStudy(input: {
  rawKalshiRoot: string;
  coinbaseRawRoot: string;
  labelsPath: string;
  /** Prefer intact pilot caches; rebuilds write here if needed. */
  quoteCacheRoot: string;
  outDir: string;
  codeAuthoritySha: string;
  generatedAtUtc: string;
  /** Optional day filter for smoke tests. */
  days?: readonly string[];
  /** Skip non-zero Coinbase align shifts (faster smoke). */
  skipAlignSensitivity?: boolean;
}): Promise<{ outDir: string; funnel: FunnelCounts }> {
  mkdirSync(input.outDir, { recursive: true });
  const cacheRoot = input.quoteCacheRoot;
  mkdirSync(cacheRoot, { recursive: true });

  const labels = loadLabels(input.labelsPath);
  const days = input.days ?? INTRABAR_UTC_DAYS;
  const funnel = emptyFunnel();

  const opportunities: OpportunityRow[] = [];
  const paths: MarketPathRow[] = [];

  const shiftedByMs = new Map<number, MarketPathRow[]>();
  for (const shift of INTRABAR_COINBASE_ALIGN_SHIFT_MS) {
    if (shift !== 0) shiftedByMs.set(shift, []);
  }

  const oppPath = join(input.outDir, "opportunities.jsonl");
  const pathPath = join(input.outDir, "market-paths.jsonl");
  writeFileSync(oppPath, "");
  writeFileSync(pathPath, "");

  for (const day of days) {
    console.log(`[intrabar] day ${day}`);
    const coinbaseTick = join(
      input.coinbaseRawRoot,
      `coinbase-BTC-USD-${day}.txt.zst`,
    );
    const kalshiZip = join(input.rawKalshiRoot, `kalshi-btc-15m_${day}.zip`);
    if (!existsSync(coinbaseTick) || !existsSync(kalshiZip)) {
      console.warn(`[intrabar] missing raw for ${day}, skip`);
      continue;
    }

    const coinbase = await ingestCoinbaseSparseBbo({
      utcDay: day,
      coinbaseTickPath: coinbaseTick,
      cacheRoot,
    });
    console.log(
      `[intrabar] coinbase ${day} quotes=${coinbase.quoteCount} reused=${coinbase.reused}`,
    );

    const series = await buildCoinbaseDaySeries({
      utcDayKey: day,
      jsonlPath: coinbase.jsonlPath,
    });
    console.log(
      `[intrabar] series ${day} bars=${series.bars.length} secMids=${series.midBySec.size}`,
    );

    const kalshi = await ingestKalshiDayQuotes({
      utcDay: day,
      kalshiZipPath: kalshiZip,
      cacheRoot,
    });
    console.log(
      `[intrabar] kalshi ${day} contracts=${kalshi.contracts.length} reused=${kalshi.quotesReused}`,
    );

    for (const contract of kalshi.contracts) {
      bump(funnel, "marketsScanned");
      const quoteMeta = kalshi.quotesByTickerPaths.get(contract.ticker);
      if (!quoteMeta) {
        bump(funnel, "missingQuotes");
        continue;
      }
      const label = labels.get(contract.ticker);
      if (label?.floorStrike == null || !Number.isFinite(label.floorStrike)) {
        bump(funnel, "missingFloorStrike");
        continue;
      }

      const quotes = await loadQuotes(quoteMeta.jsonlPath);
      const result = processMarketIntrabar({
        marketTicker: contract.ticker,
        utcDayKey: day,
        startMs: contract.startMs,
        expiryMs: contract.expiryMs,
        quotes,
        bars: series.bars,
        series,
        floorStrike: label.floorStrike,
        coinbaseAlignShiftMs: 0,
      });

      if ("skipReason" in result) {
        if (result.skipReason === "no-eligible-observation") {
          bump(funnel, "noEligibleOpportunity");
        } else if (result.skipReason.startsWith("insufficient-btc")) {
          bump(funnel, "insufficientBtcWarmup");
        }
        continue;
      }

      if (result.kind === "opportunity-only") {
        bump(funnel, "opportunities");
        opportunities.push(result.opportunity);
        appendFileSync(oppPath, `${JSON.stringify(result.opportunity)}\n`);
        continue;
      }

      bump(funnel, "opportunities");
      bump(funnel, "landmarkReached");
      opportunities.push(result.row.opportunity);
      appendFileSync(oppPath, `${JSON.stringify(result.row.opportunity)}\n`);
      paths.push(result.row);
      appendFileSync(pathPath, `${JSON.stringify(result.row)}\n`);

      if (result.row.adverse.status === "a5") bump(funnel, "a5");
      else if (result.row.adverse.status === "censored-horizon") {
        bump(funnel, "censoredHorizon");
      } else if (result.row.adverse.status === "censored-close") {
        bump(funnel, "censoredClose");
      } else bump(funnel, "censoredFailClosed");
      if (result.row.adverse.continuingWinner === true) {
        bump(funnel, "continuingWinners");
      }

      // Align sensitivity while series + quotes are hot (then drop quotes).
      if (!input.skipAlignSensitivity) {
        for (const shift of INTRABAR_COINBASE_ALIGN_SHIFT_MS) {
          if (shift === 0) continue;
          const shifted = processMarketIntrabar({
            marketTicker: contract.ticker,
            utcDayKey: day,
            startMs: contract.startMs,
            expiryMs: contract.expiryMs,
            quotes,
            bars: series.bars,
            series,
            floorStrike: label.floorStrike,
            coinbaseAlignShiftMs: shift,
          });
          if ("kind" in shifted && shifted.kind === "full") {
            shiftedByMs.get(shift)!.push(shifted.row);
          }
        }
      }
    }

    // Release day-local heavy structures before next day.
    series.midBySec.clear();
    console.log(`[intrabar] day ${day} complete landmarks_so_far=${funnel.landmarkReached}`);
  }

  const warnSummaries = {
    ema_sep_drop: summarizeDiscreteWarn(paths, "ema_sep_drop"),
    w_liq: summarizeDiscreteWarn(paths, "w_liq"),
    w_liq_persist_1s: summarizeDiscreteWarn(paths, "w_liq_persist_1s"),
    completed_1m_sep_drop: summarizeDiscreteWarn(paths, "completed_1m_sep_drop"),
  };
  const continuous = continuousAssociations(paths);
  const temporal = btcTemporalOpportunity(paths);
  const incremental = incrementalInfoByStrata(paths);
  const shapes = selectShapeRepresentatives(paths);

  const align = evaluateAlignSensitivity(paths, shiftedByMs);

  const failure = failureCheck({
    funnel,
    warnSummaries,
    align,
    temporal,
  });

  const reportMd = buildReportMarkdown({
    funnel,
    warnSummaries,
    continuous,
    temporal,
    incremental,
    align,
    shapes,
    failure,
    codeAuthoritySha: input.codeAuthoritySha,
    generatedAtUtc: input.generatedAtUtc,
  });
  writeFileSync(join(input.outDir, "report.md"), reportMd);

  const reportJson = {
    studyId: INTRABAR_STUDY_ID,
    analysisVersion: INTRABAR_ANALYSIS_VERSION,
    disclaimer: INTRABAR_DISCLAIMER,
    codeAuthoritySha: input.codeAuthoritySha,
    generatedAtUtc: input.generatedAtUtc,
    days,
    funnel,
    warnSummaries,
    continuous,
    temporal,
    incremental,
    align,
    shapes: Object.fromEntries(
      Object.entries(shapes).map(([k, v]) => [
        k,
        v
          ? {
              marketTicker: v.landmark.marketTicker,
              utcDayKey: v.landmark.utcDayKey,
              side: v.landmark.side,
              adverse: v.adverse.status,
              landmarkBidCents: v.landmark.landmarkBidCents,
              landmarkSepLive: v.landmark.landmarkSepLive,
              shapeScores: v.shapeScores,
            }
          : null,
      ]),
    ),
    failure,
  };
  writeFileSync(
    join(input.outDir, "report.json"),
    `${JSON.stringify(reportJson, null, 2)}\n`,
  );

  const html = buildVisualHtml({
    funnel,
    warnSummaries,
    shapes,
    continuous,
    align,
    failure,
  });
  writeFileSync(join(input.outDir, "visual-report.html"), html);

  writeFileSync(
    join(input.outDir, "reproduction.md"),
    [
      `# Reproduction — ${INTRABAR_STUDY_ID}`,
      "",
      "```bash",
      "npm run research:intrabar-timescale-path-char",
      "```",
      "",
      `- Code SHA: \`${input.codeAuthoritySha}\``,
      `- Generated: ${input.generatedAtUtc}`,
      `- Quote cache root: \`${cacheRoot}\``,
      `- Out: \`${input.outDir}\``,
      "",
      "Pilot sparse quote caches are reused when intact (same identity keys).",
      "Rebuilds write under this study cache root — pilot cache is not overwritten",
      "when a separate `--quote-cache-root` is supplied.",
      "",
    ].join("\n"),
  );

  writeFileSync(
    join(input.outDir, "frozen-spec.json"),
    `${JSON.stringify(
      {
        studyId: INTRABAR_STUDY_ID,
        analysisVersion: INTRABAR_ANALYSIS_VERSION,
        days: INTRABAR_UTC_DAYS,
        disclaimer: INTRABAR_DISCLAIMER,
        frozenAt: input.generatedAtUtc,
        codeAuthoritySha: input.codeAuthoritySha,
      },
      null,
      2,
    )}\n`,
  );

  console.log(
    `[intrabar] done opportunities=${funnel.opportunities} landmarks=${funnel.landmarkReached} a5=${funnel.a5}`,
  );
  return { outDir: input.outDir, funnel };
}
