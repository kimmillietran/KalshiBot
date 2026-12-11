/**
 * Public Coinbase Exchange BTC-USD 1m candles for causal-path characterization.
 * Unauthenticated; stops on paywall / credentials / access limits.
 * Fetches each study day plus prior calendar day for ≥200-bar warmup.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CoinbaseHistoricalHttpAdapter } from "@/lib/data/importers/btc/coinbase/CoinbaseHistoricalHttpAdapter";
import { createCoinbaseHistoricalImporter } from "@/lib/data/importers/btc/coinbase/CoinbaseHistoricalImporter";
import { BtcHistoricalInterval } from "@/lib/data/importers/btc/btcHistoricalImporterTypes";
import {
  CAUSAL_PATH_CANDLE_INSTRUMENT,
  CAUSAL_PATH_UTC_DAYS,
} from "@/lib/data/research/causalPathCharacterization/spec";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "../.."));

const OUT_DIR = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0/coinbase-candles-1m",
);

const META_PATH = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0/coinbase-candles-meta.json",
);

function dayBoundsWithWarmup(utcDayKey: string): { start: string; end: string } {
  const dayStart = Date.parse(`${utcDayKey}T00:00:00.000Z`);
  // Prior full UTC day covers ≥200 bars before any intraday observation.
  const startMs = dayStart - 24 * 60 * 60 * 1000;
  const endMs = dayStart + 24 * 60 * 60 * 1000;
  return {
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
  };
}

function countGaps(openTimeMsSorted: number[]): number {
  let gaps = 0;
  for (let i = 1; i < openTimeMsSorted.length; i += 1) {
    if (openTimeMsSorted[i]! - openTimeMsSorted[i - 1]! !== 60_000) gaps += 1;
  }
  return gaps;
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const adapter = new CoinbaseHistoricalHttpAdapter({ fetchImpl: fetch });
  try {
    await adapter.fetchCandles({
      productId: "BTC-USD",
      granularity: 60,
      startTime: new Date(Date.now() - 5 * 60_000).toISOString(),
      endTime: new Date().toISOString(),
    });
  } catch (error) {
    const status =
      error && typeof error === "object" && "status" in error
        ? Number((error as { status?: number }).status)
        : undefined;
    writeFileSync(
      META_PATH,
      `${JSON.stringify({
        attempted: true,
        usableWithoutCost: false,
        blocker:
          `Coinbase probe failed (status=${status}): `
          + (error instanceof Error ? error.message : String(error)),
        instrument: CAUSAL_PATH_CANDLE_INSTRUMENT,
      }, null, 2)}\n`,
      "utf8",
    );
    console.error("Coinbase candle probe failed — refusing to continue.");
    process.exitCode = 2;
    return;
  }

  const importer = createCoinbaseHistoricalImporter({ httpClient: adapter });
  const dayMetas: Array<Record<string, unknown>> = [];
  let totalCandles = 0;

  for (const utcDayKey of CAUSAL_PATH_UTC_DAYS) {
    const outPath = join(OUT_DIR, `${utcDayKey}.jsonl`);
    if (existsSync(outPath)) {
      const opens: number[] = [];
      for (const line of readFileSync(outPath, "utf8").split("\n")) {
        if (!line.trim()) continue;
        opens.push((JSON.parse(line) as { openTimeMs: number }).openTimeMs);
      }
      opens.sort((a, b) => a - b);
      const sha = createHash("sha256").update(readFileSync(outPath)).digest("hex");
      dayMetas.push({
        utcDayKey,
        candleCount: opens.length,
        gapCount: countGaps(opens),
        sha256: sha,
        localPath: relative(ROOT, outPath),
        skippedExisting: true,
      });
      totalCandles += opens.length;
      console.log(`${utcDayKey}: reuse existing (${opens.length})`);
      continue;
    }

    const bounds = dayBoundsWithWarmup(utcDayKey);
    console.log(`${utcDayKey}: fetch ${bounds.start} → ${bounds.end}`);
    const bars = await importer.getHistoricalBars({
      symbol: "BTC-USD",
      interval: BtcHistoricalInterval.ONE_MINUTE,
      startTime: bounds.start,
      endTime: bounds.end,
    });
    const lines: string[] = [];
    const opens: number[] = [];
    for (const bar of bars) {
      const openTimeMs = Date.parse(bar.openTime);
      opens.push(openTimeMs);
      lines.push(
        JSON.stringify({
          openTimeMs,
          closeTimeMs: Date.parse(bar.closeTime),
          open: bar.openUsd,
          high: bar.highUsd,
          low: bar.lowUsd,
          close: bar.closeUsd,
          volume: bar.volume ?? null,
          provider: "coinbase-exchange",
          productId: "BTC-USD",
        }),
      );
    }
    opens.sort((a, b) => a - b);
    writeFileSync(outPath, `${lines.join("\n")}${lines.length ? "\n" : ""}`, "utf8");
    const sha = createHash("sha256").update(readFileSync(outPath)).digest("hex");
    dayMetas.push({
      utcDayKey,
      candleCount: opens.length,
      gapCount: countGaps(opens),
      firstOpenTimeMs: opens[0] ?? null,
      lastOpenTimeMs: opens[opens.length - 1] ?? null,
      sha256: sha,
      localPath: relative(ROOT, outPath),
      skippedExisting: false,
    });
    totalCandles += opens.length;
    console.log(`${utcDayKey}: wrote ${opens.length} sha=${sha.slice(0, 12)}`);
  }

  writeFileSync(
    META_PATH,
    `${JSON.stringify({
      attempted: true,
      usableWithoutCost: true,
      authenticationRequired: false,
      purchaseOrSubscriptionEncountered: false,
      blocker: null,
      instrument: CAUSAL_PATH_CANDLE_INSTRUMENT,
      timestampConvention:
        "exchange-bucket-start-open; close=open+59999ms (frozen research)",
      retrievedUtcDays: dayMetas.length,
      totalCandles,
      days: dayMetas,
    }, null, 2)}\n`,
    "utf8",
  );
  console.log(`meta → ${META_PATH} (totalCandles=${totalCandles})`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
