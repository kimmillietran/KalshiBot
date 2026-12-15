/**
 * Run Friday intrabar timescale path characterization v0.
 * Read-only exploratory; no purchases / P&L / #143 edits.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runIntrabarTimescalePathCharStudy } from "@/lib/data/research/intrabarTimescalePathChar";
import { INTRABAR_UTC_DAYS } from "@/lib/data/research/intrabarTimescalePathChar/spec";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "../.."));

const DEFAULT_KALSHI_RAW =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/raw";
const DEFAULT_COINBASE_RAW =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/coinbase-btc-usd/raw";
const DEFAULT_LABELS =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/work/settlement-friction-label-backfill/settlement-labels.jsonl";
/**
 * Prefer intact pilot caches (read/reuse). Absolute path — pilot artifacts live on
 * the shared desktop tree, not necessarily this worktree's data/.
 * Use --use-study-cache or --quote-cache-root to force study-local rebuilds.
 */
const DEFAULT_QUOTE_CACHE =
  "/Users/builder/Desktop/kalshi-builder2/data/research-results/external-kalshi-data-audit/external-btc-delayed-repricing-pilot/cache";
const DEFAULT_STUDY_CACHE = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/intrabar-timescale-path-char-v0/cache",
);
const DEFAULT_OUT = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/intrabar-timescale-path-char-v0",
);

function parseArgs(argv: string[]) {
  let kalshiRaw = DEFAULT_KALSHI_RAW;
  let coinbaseRaw = DEFAULT_COINBASE_RAW;
  let labels = DEFAULT_LABELS;
  let quoteCacheRoot = DEFAULT_QUOTE_CACHE;
  let outDir = DEFAULT_OUT;
  let days: string[] | undefined;
  let skipAlign = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--kalshi-raw" && argv[i + 1]) kalshiRaw = resolve(argv[++i]!);
    else if (a === "--coinbase-raw" && argv[i + 1]) {
      coinbaseRaw = resolve(argv[++i]!);
    } else if (a === "--labels" && argv[i + 1]) labels = resolve(argv[++i]!);
    else if (a === "--quote-cache-root" && argv[i + 1]) {
      quoteCacheRoot = resolve(argv[++i]!);
    } else if (a === "--out-dir" && argv[i + 1]) outDir = resolve(argv[++i]!);
    else if (a === "--days" && argv[i + 1]) {
      days = argv[++i]!.split(",").map((d) => d.trim()).filter(Boolean);
    } else if (a === "--skip-align-sensitivity") skipAlign = true;
    else if (a === "--use-study-cache") quoteCacheRoot = DEFAULT_STUDY_CACHE;
  }
  return {
    kalshiRaw,
    coinbaseRaw,
    labels,
    quoteCacheRoot,
    outDir,
    days,
    skipAlign,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const days = args.days ?? [...INTRABAR_UTC_DAYS];

  for (const day of days) {
    const zip = join(args.kalshiRaw, `kalshi-btc-15m_${day}.zip`);
    const cb = join(args.coinbaseRaw, `coinbase-BTC-USD-${day}.txt.zst`);
    if (!existsSync(zip)) {
      console.error(`Missing Kalshi RAW for ${day}: ${zip}`);
      process.exitCode = 2;
      return;
    }
    if (!existsSync(cb)) {
      console.error(`Missing Coinbase RAW for ${day}: ${cb}`);
      process.exitCode = 2;
      return;
    }
  }
  if (!existsSync(args.labels)) {
    console.error(`Missing labels: ${args.labels}`);
    process.exitCode = 2;
    return;
  }

  // If pilot cache missing, fall back to study-local cache (never invent writes into void).
  let quoteCacheRoot = args.quoteCacheRoot;
  if (!existsSync(quoteCacheRoot)) {
    console.warn(
      `[intrabar] quote cache root missing (${quoteCacheRoot}); using study cache`,
    );
    quoteCacheRoot = DEFAULT_STUDY_CACHE;
  }

  const codeAuthoritySha = execSync("git rev-parse HEAD", {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();

  const result = await runIntrabarTimescalePathCharStudy({
    rawKalshiRoot: args.kalshiRaw,
    coinbaseRawRoot: args.coinbaseRaw,
    labelsPath: args.labels,
    quoteCacheRoot,
    outDir: args.outDir,
    codeAuthoritySha,
    generatedAtUtc: new Date().toISOString(),
    days,
    skipAlignSensitivity: args.skipAlign,
  });

  console.log(`[intrabar] artifacts → ${result.outDir}`);
  console.log(
    `[intrabar] funnel opportunities=${result.funnel.opportunities} `
      + `landmarks=${result.funnel.landmarkReached} a5=${result.funnel.a5}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
