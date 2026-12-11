/**
 * Early-bail warning feasibility v0 (independent of #142 appendix).
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runEarlyBailWarningFeasibilityStudy } from "@/lib/data/research/earlyBailWarningFeasibility";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "../.."));

const DEFAULT_MATRIX = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/post-plus5-continuation-matrix-v0",
);
const DEFAULT_CAUSAL = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0",
);
/** Prefer sibling builder2 warm cache (read-only) when present. */
const SIBLING_CACHE_PARENT =
  "/Users/builder/Desktop/kalshi-builder2/data/research-results/external-kalshi-data-audit/causal-path-characterization-v0";
const DEFAULT_RAW =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/raw";
const DEFAULT_OUT = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/early-bail-warning-feasibility-v0",
);

function parseArgs(argv: string[]) {
  let matrixArtifactDir = DEFAULT_MATRIX;
  let causalArtifactDir = DEFAULT_CAUSAL;
  let quoteCacheParentDir = existsSync(join(SIBLING_CACHE_PARENT, "cache"))
    ? SIBLING_CACHE_PARENT
    : DEFAULT_CAUSAL;
  let rawRoot = DEFAULT_RAW;
  let outDir = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--matrix-dir" && argv[i + 1]) matrixArtifactDir = resolve(argv[++i]!);
    else if (a === "--causal-dir" && argv[i + 1]) causalArtifactDir = resolve(argv[++i]!);
    else if (a === "--quote-cache-parent" && argv[i + 1]) {
      quoteCacheParentDir = resolve(argv[++i]!);
    } else if (a === "--raw-root" && argv[i + 1]) rawRoot = resolve(argv[++i]!);
    else if (a === "--out-dir" && argv[i + 1]) outDir = resolve(argv[++i]!);
  }
  if (!existsSync(rawRoot)) {
    const alt = join(ROOT, "data/external-samples/cryptostruct/m16-er/raw");
    if (existsSync(alt)) rawRoot = alt;
  }
  return {
    matrixArtifactDir,
    causalArtifactDir,
    quoteCacheParentDir,
    rawRoot,
    outDir,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  for (const [label, p] of [
    ["matrix", args.matrixArtifactDir],
    ["causal", args.causalArtifactDir],
  ] as const) {
    if (!existsSync(p)) {
      console.error(`Missing ${label} artifacts: ${p}`);
      process.exitCode = 2;
      return;
    }
  }
  console.log(`[early-bail] quote-cache-parent=${args.quoteCacheParentDir}`);
  const codeAuthoritySha = execSync("git rev-parse HEAD", {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
  const result = await runEarlyBailWarningFeasibilityStudy({
    ...args,
    codeAuthoritySha,
    generatedAtUtc: new Date().toISOString(),
  });
  console.log(`landmarks=${result.nLandmarks}`);
  console.log(`report: ${result.reportPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
