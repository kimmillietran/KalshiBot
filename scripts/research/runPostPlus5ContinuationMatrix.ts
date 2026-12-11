/**
 * Post-+5¢ target-versus-giveback continuation matrix (follow-up to PR #140).
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runPostPlus5ContinuationMatrixStudy } from "@/lib/data/research/postPlus5ContinuationMatrix";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "../.."));

const DEFAULT_PARENT = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0",
);
const DEFAULT_RAW =
  "/Users/builder/Developer/kalshi-builder2/data/external-samples/cryptostruct/m16-er/raw";
const DEFAULT_OUT = join(
  ROOT,
  "data/research-results/external-kalshi-data-audit/post-plus5-continuation-matrix-v0",
);

function parseArgs(argv: string[]) {
  let parentArtifactDir = DEFAULT_PARENT;
  let rawRoot = DEFAULT_RAW;
  let outDir = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--parent-dir" && argv[i + 1]) parentArtifactDir = resolve(argv[++i]!);
    else if (a === "--raw-root" && argv[i + 1]) rawRoot = resolve(argv[++i]!);
    else if (a === "--out-dir" && argv[i + 1]) outDir = resolve(argv[++i]!);
  }
  return { parentArtifactDir, rawRoot, outDir };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(args.parentArtifactDir)) {
    console.error(`Missing parent artifacts: ${args.parentArtifactDir}`);
    process.exitCode = 2;
    return;
  }
  const codeAuthoritySha = execSync("git rev-parse HEAD", {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();

  const result = await runPostPlus5ContinuationMatrixStudy({
    parentArtifactDir: args.parentArtifactDir,
    rawRoot: args.rawRoot,
    parentOutDirForCache: args.parentArtifactDir,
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
