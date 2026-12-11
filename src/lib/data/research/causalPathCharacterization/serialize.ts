import { createHash } from "node:crypto";
import { createGzip } from "node:zlib";
import {
  createWriteStream,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { finished } from "node:stream/promises";

import type { ContrastResult, ContinuationAfterPlus5, ObservationRow, PathPoint, PathSummary, StudyFunnel } from "./types";
import {
  CAUSAL_PATH_ANALYSIS_VERSION,
  CAUSAL_PATH_CANDLE_INSTRUMENT,
  CAUSAL_PATH_DISCLAIMER,
  CAUSAL_PATH_RECONSTRUCTION_LIMITS,
  CAUSAL_PATH_STUDY_ID,
} from "./spec";

export function sha256OfUtf8(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function renderReportMarkdown(input: {
  generatedAtUtc: string;
  codeAuthoritySha: string;
  funnel: StudyFunnel;
  primaryContrasts: readonly ContrastResult[];
  conditionalContrasts: readonly ContrastResult[];
  continuationSummary: Record<string, unknown>;
  f3Cutpoints: { c1: number; c2: number } | null;
  inputHashes: Record<string, string>;
}): string {
  const lines: string[] = [];
  lines.push(`# ${CAUSAL_PATH_STUDY_ID}`);
  lines.push("");
  lines.push(CAUSAL_PATH_DISCLAIMER);
  lines.push("");
  lines.push(`- Generated: ${input.generatedAtUtc}`);
  lines.push(`- Code SHA: \`${input.codeAuthoritySha}\``);
  lines.push(`- Analysis version: \`${CAUSAL_PATH_ANALYSIS_VERSION}\``);
  lines.push(`- Candle instrument: ${CAUSAL_PATH_CANDLE_INSTRUMENT.productId} (${CAUSAL_PATH_CANDLE_INSTRUMENT.tradingViewNote})`);
  lines.push(`- F3 tertile cutpoints: ${input.f3Cutpoints ? JSON.stringify(input.f3Cutpoints) : "unavailable"}`);
  lines.push("");
  lines.push("## Funnel");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(input.funnel, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## Primary contrasts");
  lines.push("");
  lines.push("| contrast | stratum | metric | nA/nB | gA/gB | meanA | meanB | diff | class |");
  lines.push("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const c of input.primaryContrasts) {
    lines.push(
      `| ${c.contrastId} | ${c.stratum ?? "—"} | ${c.metric} | ${c.nA}/${c.nB} | ${c.gA}/${c.gB} | `
        + `${c.meanA?.toFixed?.(4) ?? c.meanA} | ${c.meanB?.toFixed?.(4) ?? c.meanB} | `
        + `${c.diff?.toFixed?.(4) ?? c.diff} | ${c.decisionClass} |`,
    );
  }
  lines.push("");
  lines.push("## Conditional ask×TTE contrasts (bounded)");
  lines.push("");
  for (const c of input.conditionalContrasts.slice(0, 40)) {
    lines.push(
      `- ${c.stratum}: ${c.groupA} vs ${c.groupB} ${c.metric} diff=${c.diff?.toFixed?.(3) ?? "n/a"} `
        + `(N ${c.nA}/${c.nB}, ${c.decisionClass})`,
    );
  }
  lines.push("");
  lines.push("## Continuation after +5¢ (conditional cohort)");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(input.continuationSummary, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## Reconstruction limits");
  lines.push("");
  lines.push("Can reconstruct:");
  for (const x of CAUSAL_PATH_RECONSTRUCTION_LIMITS.canReconstruct) lines.push(`- ${x}`);
  lines.push("");
  lines.push("Cannot reconstruct:");
  for (const x of CAUSAL_PATH_RECONSTRUCTION_LIMITS.cannotReconstruct) lines.push(`- ${x}`);
  lines.push("");
  lines.push("## Input hashes");
  lines.push("");
  for (const [k, v] of Object.entries(input.inputHashes)) {
    lines.push(`- ${k}: \`${v}\``);
  }
  // Single trailing newline only — avoid blank EOF line that fails `git diff --check`.
  return `${lines.join("\n")}\n`;
}

export function renderVisualHtml(input: {
  primaryContrasts: readonly ContrastResult[];
  continuationSummary: Record<string, unknown>;
  observations: readonly ObservationRow[];
  summaries: readonly PathSummary[];
  continuations: readonly ContinuationAfterPlus5[];
  representativePaths: ReadonlyArray<{
    marketTicker: string;
    side: string;
    mfeAskRefCents: number;
    maeAskRefCents: number;
    points: Array<{ tOffsetSec: number; bidExcAskRef: number; btcClose: number | null }>;
  }>;
}): string {
  const mfe = input.summaries.map((s) => s.mfeAskRefCents);
  const mae = input.summaries.map((s) => s.maeAskRefCents);
  const hist = (vals: number[], bins = 12) => {
    if (vals.length === 0) return [];
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const width = (hi - lo) / bins || 1;
    const counts = Array.from({ length: bins }, () => 0);
    for (const v of vals) {
      const idx = Math.min(bins - 1, Math.floor((v - lo) / width));
      counts[idx]! += 1;
    }
    return counts.map((c, i) => ({
      x0: lo + i * width,
      x1: lo + (i + 1) * width,
      n: c,
    }));
  };

  const reachHeat: Array<{ k: number; m: number; rate: number; n: number }> = [];
  for (const k of [5, 10, 15, 20, 30]) {
    for (const m of [5, 10, 15]) {
      let num = 0;
      let den = 0;
      for (const s of input.summaries) {
        const cell = s.firstPassages.find(
          (c) => c.favorableCents === k && c.adverseCents === m,
        );
        if (!cell) continue;
        if (
          cell.status === "structurally-unreachable"
          || cell.status === "unobservable-ordering"
        ) {
          continue;
        }
        den += 1;
        if (cell.status === "favorable-first") num += 1;
      }
      reachHeat.push({ k, m, rate: den ? num / den : 0, n: den });
    }
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Causal path characterization v0 — visual report</title>
<style>
  body { font-family: ui-sans-serif, system-ui, sans-serif; margin: 24px; color: #15202b; background: #f7f5f1; }
  h1,h2 { font-weight: 650; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .card { background: #fff; border: 1px solid #ddd4c8; border-radius: 8px; padding: 16px; }
  table { border-collapse: collapse; width: 100%; font-size: 13px; }
  th, td { border-bottom: 1px solid #eee; padding: 6px 8px; text-align: left; }
  .bar { height: 10px; background: #2f6f6a; display: inline-block; }
  .muted { color: #667; font-size: 13px; }
  svg { width: 100%; height: 180px; background: #fafafa; border-radius: 4px; }
  .note { max-width: 72rem; }
</style>
</head>
<body>
<h1>Causal path characterization — visual report</h1>
<p class="muted note">Exploratory SPENT associations only. Continuation probabilities are conditional on reaching +5¢. No strategy profitability claim.</p>
<div class="grid">
  <div class="card">
    <h2>MFE (ask-ref ¢)</h2>
    ${hist(mfe).map((b) => `<div><span class="muted">${b.x0.toFixed(1)}–${b.x1.toFixed(1)}</span> <span class="bar" style="width:${Math.max(2, b.n * 4)}px"></span> ${b.n}</div>`).join("")}
  </div>
  <div class="card">
    <h2>MAE (ask-ref ¢)</h2>
    ${hist(mae).map((b) => `<div><span class="muted">${b.x0.toFixed(1)}–${b.x1.toFixed(1)}</span> <span class="bar" style="width:${Math.max(2, b.n * 4)}px"></span> ${b.n}</div>`).join("")}
  </div>
  <div class="card">
    <h2>Target-before-adverse heatmap P(τ+k&lt;τ−m)</h2>
    <table><tr><th>k\\m</th><th>5</th><th>10</th><th>15</th></tr>
    ${[5, 10, 15, 20, 30].map((k) => {
      const cells = [5, 10, 15].map((m) => {
        const hit = reachHeat.find((r) => r.k === k && r.m === m)!;
        return `<td>${(hit.rate * 100).toFixed(1)}%<br/><span class="muted">n=${hit.n}</span></td>`;
      }).join("");
      return `<tr><th>+${k}</th>${cells}</tr>`;
    }).join("")}
    </table>
  </div>
  <div class="card">
    <h2>Continuation after +5¢</h2>
    <pre>${JSON.stringify(input.continuationSummary, null, 2)}</pre>
  </div>
</div>
<h2>Primary contrasts</h2>
<div class="card">
<table>
<tr><th>Id</th><th>Stratum</th><th>Metric</th><th>Diff</th><th>Class</th></tr>
${input.primaryContrasts.map((c) => `<tr><td>${c.contrastId}</td><td>${c.stratum ?? ""}</td><td>${c.metric}</td><td>${c.diff?.toFixed?.(3) ?? ""}</td><td>${c.decisionClass}</td></tr>`).join("\n")}
</table>
</div>
<h2>Representative paths (deterministic)</h2>
${input.representativePaths.map((p) => {
  const maxT = Math.max(1, ...p.points.map((x) => x.tOffsetSec));
  const poly = p.points.map((x, i) => {
    const px = (x.tOffsetSec / maxT) * 600 + 20;
    const py = 90 - x.bidExcAskRef * 2;
    return `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
  }).join(" ");
  return `<div class="card"><h3>${p.marketTicker} (${p.side}) MFE=${p.mfeAskRefCents.toFixed(1)} MAE=${p.maeAskRefCents.toFixed(1)}</h3>
  <svg viewBox="0 0 640 180"><path d="${poly}" fill="none" stroke="#2f6f6a" stroke-width="2"/></svg>
  <p class="muted">Synthetic 3-point sketch from entry spread, MFE time, and MAE time — not the full event path. BTC close is the observation snapshot only.</p></div>`;
}).join("\n")}
</body></html>
`;
}

export async function writeGzipJsonl(
  path: string,
  lines: readonly string[],
): Promise<void> {
  const gzip = createGzip();
  const out = createWriteStream(path);
  gzip.pipe(out);
  for (const line of lines) {
    gzip.write(`${line}\n`);
  }
  gzip.end();
  await finished(out);
}

export function ensureOutDir(outDir: string): void {
  mkdirSync(outDir, { recursive: true });
}

export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function compactPathEvent(input: {
  marketTicker: string;
  sequence: number;
  point: PathPoint;
  observationTimestampMs: number;
  remainingTteMs: number;
  btcClose: number | null;
}): Record<string, unknown> {
  return {
    marketTicker: input.marketTicker,
    seq: input.sequence,
    ts: input.point.timestampMs,
    dtMs: input.point.timestampMs - input.observationTimestampMs,
    tteMs: input.remainingTteMs,
    bid: input.point.executableBidCents,
    ask: input.point.sideAskCents,
    bidSize: input.point.bidSize,
    askSize: input.point.askSize,
    gap: input.point.gap,
    chainBreak: input.point.chainBreak,
    failClosed: input.point.failClosed,
    btcClose: input.btcClose,
  };
}
