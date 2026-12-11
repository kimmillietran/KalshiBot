/**
 * Run causal path characterization v0 on eight SPENT RAW days.
 * Offline simulated paths at observed quotes. Public Coinbase candles required.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runCausalPathCharacterizationStudy } from "@/lib/data/research/causalPathCharacterization";
import { CAUSAL_PATH_UTC_DAYS } from "@/lib/data/research/causalPathCharacterization/spec";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "../.."));

const DEFAULT_RAW =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/raw";
const DEFAULT_LABELS =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/work/settlement-friction-label-backfill/settlement-labels.jsonl";
const DEFAULT_CANDLES = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0/coinbase-candles-1m",
);
const DEFAULT_OUT = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0",
);

function parseArgs(argv: string[]) {
  let rawRoot = DEFAULT_RAW;
  let labels = DEFAULT_LABELS;
  let candleDir = DEFAULT_CANDLES;
  let outDir = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--raw-root" && argv[i + 1]) rawRoot = resolve(argv[++i]!);
    else if (a === "--labels" && argv[i + 1]) labels = resolve(argv[++i]!);
    else if (a === "--candle-dir" && argv[i + 1]) candleDir = resolve(argv[++i]!);
    else if (a === "--out-dir" && argv[i + 1]) outDir = resolve(argv[++i]!);
  }
  return { rawRoot, labels, candleDir, outDir };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  for (const day of CAUSAL_PATH_UTC_DAYS) {
    const zip = join(args.rawRoot, `kalshi-btc-15m_${day}.zip`);
    if (!existsSync(zip)) {
      console.error(`Missing RAW zip for ${day}: ${zip}`);
      process.exitCode = 2;
      return;
    }
  }
  if (!existsSync(args.labels)) {
    console.error(`Missing labels: ${args.labels}`);
    process.exitCode = 2;
    return;
  }
  if (!existsSync(args.candleDir)) {
    console.error(
      `Missing candles dir: ${args.candleDir}\n`
        + "Run: npm run research:causal-path-characterization-fetch-candles",
    );
    process.exitCode = 2;
    return;
  }

  const codeAuthoritySha = execSync("git rev-parse HEAD", {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();

  const result = await runCausalPathCharacterizationStudy({
    rawRoot: args.rawRoot,
    labelsPath: args.labels,
    candleDir: args.candleDir,
    outDir: args.outDir,
    codeAuthoritySha,
    generatedAtUtc: new Date().toISOString(),
  });

  console.log(
    `selected=${result.funnel.marketsSelected} path=${result.funnel.marketsPathComputed} `
      + `+5landmarks=${result.funnel.continuationLandmarks} `
      + `contrasts=${result.primaryContrasts.length}`,
  );
  console.log(`report: ${result.reportPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
