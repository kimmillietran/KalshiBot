/**
 * Post-+5¢ execution-aware economic comparison (follow-up to PR #141).
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runPostPlus5ExecutionAwareEconStudy } from "@/lib/data/research/postPlus5ExecutionAwareEcon";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "../.."));

const DEFAULT_CAUSAL = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0",
);
const DEFAULT_MATRIX = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/post-plus5-continuation-matrix-v0",
);
const DEFAULT_RAW =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/raw";
const DEFAULT_OUT = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/post-plus5-execution-aware-econ-v0",
);

function parseArgs(argv: string[]) {
  let causalArtifactDir = DEFAULT_CAUSAL;
  let matrixArtifactDir = DEFAULT_MATRIX;
  let rawRoot = DEFAULT_RAW;
  let outDir = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--causal-dir" && argv[i + 1]) causalArtifactDir = resolve(argv[++i]!);
    else if (a === "--matrix-dir" && argv[i + 1]) matrixArtifactDir = resolve(argv[++i]!);
    else if (a === "--raw-root" && argv[i + 1]) rawRoot = resolve(argv[++i]!);
    else if (a === "--out-dir" && argv[i + 1]) outDir = resolve(argv[++i]!);
  }
  return { causalArtifactDir, matrixArtifactDir, rawRoot, outDir };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(args.causalArtifactDir)) {
    console.error(`Missing causal artifacts: ${args.causalArtifactDir}`);
    process.exitCode = 2;
    return;
  }
  if (!existsSync(args.matrixArtifactDir)) {
    console.error(`Missing matrix artifacts: ${args.matrixArtifactDir}`);
    process.exitCode = 2;
    return;
  }
  // Prefer Desktop raw mirror if Developer path missing
  let rawRoot = args.rawRoot;
  if (!existsSync(rawRoot)) {
    const alt = join(
      ROOT,
      "data/external-samples/cryptostruct/m16-er/raw",
    );
    if (existsSync(alt)) rawRoot = alt;
  }

  const codeAuthoritySha = execSync("git rev-parse HEAD", {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();

  const result = await runPostPlus5ExecutionAwareEconStudy({
    causalArtifactDir: args.causalArtifactDir,
    matrixArtifactDir: args.matrixArtifactDir,
    rawRoot,
    outDir: args.outDir,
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
