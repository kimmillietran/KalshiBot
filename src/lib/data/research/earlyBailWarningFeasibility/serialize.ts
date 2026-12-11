import { EARLY_BAIL_DISCLAIMER, EARLY_BAIL_FAILURE_CRITERIA } from "./spec";

export type ReportPayload = {
  studyId: string;
  analysisVersion: string;
  disclaimer: string;
  generatedAtUtc: string;
  codeAuthoritySha: string;
  parentVerification: Record<string, unknown>;
  warningSummary: Record<string, unknown>;
  policyEconomics: unknown[];
  recommendation: string;
  practicalImplications: string[];
  attestation: Record<string, boolean | string>;
};

function fmt(n: number | null | undefined, d = 3): string {
  if (n == null || Number.isNaN(n)) return "n/a";
  return n.toFixed(d);
}

export function renderReportMarkdown(report: ReportPayload): string {
  const w = report.warningSummary as {
    n: number;
    g: number;
    nA5: number;
    pA5: number;
    wLiq: Record<string, number | null>;
    wDepth: Record<string, number | null>;
    wSpread: Record<string, number | null>;
    wLiqPersist1s: Record<string, number | null>;
    withinFirstSecond: Record<string, number>;
    firstComponentCounts: Record<string, number>;
    persistence: Record<string, number | null>;
    btcFunnel: Record<string, number>;
    meanMsLandmarkToNextCandle: number | null;
    pA5BeforeNextCompletedCandle: number | null;
    postWarnBids: Record<string, number | null>;
  };

  const lines: string[] = [];
  lines.push(`# ${report.studyId}`);
  lines.push("");
  lines.push(EARLY_BAIL_DISCLAIMER);
  lines.push("");
  lines.push(`- Generated: ${report.generatedAtUtc}`);
  lines.push(`- Code SHA: \`${report.codeAuthoritySha}\``);
  lines.push(`- Analysis: \`${report.analysisVersion}\``);
  lines.push("");
  lines.push("## Parent verification");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(report.parentVerification, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## Warning incidence & lead times (H=180s, A5=landmark−5¢)");
  lines.push("");
  lines.push(
    `| Signal | incidence | hit\\|A5 | mean lead ms | FP\\|continuing |`,
  );
  lines.push("| --- | ---: | ---: | ---: | ---: |");
  for (const [name, s] of [
    ["W_liq", w.wLiq],
    ["W_depth", w.wDepth],
    ["W_spread", w.wSpread],
    ["W_liq persist≥1s", w.wLiqPersist1s],
  ] as const) {
    lines.push(
      `| ${name} | ${fmt(s.incidence as number, 3)} | ${fmt(s.hitRateGivenA5 as number, 3)} | ${fmt(s.meanLeadMs as number, 0)} | ${fmt(s.falsePositiveAmongContinuingWinners as number, 3)} |`,
    );
  }
  lines.push("");
  lines.push(
    `- Cohort n=${w.n} G=${w.g}; A5 rate=${fmt(w.pA5, 3)} (${w.nA5}).`,
  );
  lines.push(
    `- First component among all landmarks: depth=${w.firstComponentCounts.depth}, `
      + `spread=${w.firstComponentCounts.spread}, both=${w.firstComponentCounts.both}, `
      + `neither=${w.firstComponentCounts.neither}.`,
  );
  lines.push(
    `- Within first second: W_liq=${fmt(w.withinFirstSecond.wLiq, 3)}, `
      + `W_depth=${fmt(w.withinFirstSecond.wDepth, 3)}, `
      + `W_spread=${fmt(w.withinFirstSecond.wSpread, 3)}.`,
  );
  lines.push("");
  lines.push("## Persistence / transient diagnostics");
  lines.push("");
  lines.push(
    `- Persist≥1s fires among W_liq: ${fmt(w.persistence.rateAmongWLiq, 3)} `
      + `(observable rows=${w.persistence.nObservable}).`,
  );
  lines.push(
    `- Depth recovered within 1s: ${fmt(w.persistence.depthRecoveredWithin1sRate, 3)}; `
      + `spread recovered within 1s: ${fmt(w.persistence.spreadRecoveredWithin1sRate, 3)}.`,
  );
  lines.push(
    `- Mean bid at W_liq / +1s / +3s / +5s: `
      + `${fmt(w.postWarnBids.meanBidAtWarn)} / `
      + `${fmt(w.postWarnBids.meanBidAfter1s)} / `
      + `${fmt(w.postWarnBids.meanBidAfter3s)} / `
      + `${fmt(w.postWarnBids.meanBidAfter5s)}.`,
  );
  lines.push("");
  lines.push("## BTC temporal-opportunity funnel");
  lines.push("");
  lines.push("| Class | n |");
  lines.push("| --- | ---: |");
  for (const [k, v] of Object.entries(w.btcFunnel).sort()) {
    lines.push(`| ${k} | ${v} |`);
  }
  lines.push("");
  lines.push(
    `- Mean landmark→next completed candle: ${fmt(w.meanMsLandmarkToNextCandle, 0)} ms.`,
  );
  lines.push(
    `- P(A5 before next completed candle | A5): ${fmt(w.pA5BeforeNextCompletedCandle, 3)}.`,
  );
  lines.push(
    "- Lack of a completed candle before A5 is **not** ordinary signal failure "
      + "(insufficient temporal opportunity).",
  );
  lines.push("");
  lines.push("## Complete paired policy economics vs liquidate (qty=1)");
  lines.push("");
  lines.push(
    "| Policy | delay | nDone | meanΔ¢ | medianΔ¢ | dayMeanΔ¢ | CI95 |",
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const a of report.policyEconomics as Array<Record<string, unknown>>) {
    const ci = a.dayClusteredCi95 as { low: number; high: number } | null;
    lines.push(
      `| ${a.policyId} | ${a.delayMs} | ${a.nCompleted}/${a.n} | `
        + `${fmt(a.meanIncrementalVsLiquidateCents as number)} | `
        + `${fmt(a.medianIncrementalVsLiquidateCents as number)} | `
        + `${fmt(a.dayClusteredMeanIncrementalCents as number)} | `
        + `${ci ? `[${fmt(ci.low)}, ${fmt(ci.high)}]` : "n/a"} |`,
    );
  }
  lines.push("");
  lines.push("## Recommendation");
  lines.push("");
  lines.push(report.recommendation);
  lines.push("");
  lines.push("## Practical implications (manual vs automated)");
  lines.push("");
  for (const p of report.practicalImplications) lines.push(`- ${p}`);
  lines.push("");
  lines.push("## Failure criteria (predeclared)");
  lines.push("");
  lines.push(EARLY_BAIL_FAILURE_CRITERIA.note);
  // Single trailing newline only — Quality Gates fail on blank line at EOF.
  return `${lines.join("\n")}\n`;
}

export function renderVisualHtml(report: ReportPayload): string {
  const w = report.warningSummary as {
    wLiq: { incidence: number; hitRateGivenA5: number | null };
    wDepth: { incidence: number };
    wSpread: { incidence: number };
    btcFunnel: Record<string, number>;
  };
  const funnelRows = Object.entries(w.btcFunnel)
    .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`)
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<title>${report.studyId}</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;margin:2rem;background:#f7f5f2;color:#1b1b1b}
.muted{color:#555;max-width:60rem} table{border-collapse:collapse;background:#fff}
th,td{border:1px solid #ddd;padding:.4rem .55rem;font-size:.85rem}
th{background:#eee}
</style></head><body>
<h1>${report.studyId}</h1>
<p class="muted">${report.disclaimer}</p>
<h2>Liquidity warning incidence</h2>
<p>W_liq=${(w.wLiq.incidence * 100).toFixed(1)}% · W_depth=${(w.wDepth.incidence * 100).toFixed(1)}% · W_spread=${(w.wSpread.incidence * 100).toFixed(1)}% · hit|A5=${w.wLiq.hitRateGivenA5 == null ? "n/a" : (w.wLiq.hitRateGivenA5 * 100).toFixed(1)}%</p>
<h2>BTC temporal funnel</h2>
<table><thead><tr><th>Class</th><th>n</th></tr></thead><tbody>
${funnelRows}
</tbody></table>
<h2>Recommendation</h2>
<p class="muted">${report.recommendation}</p>
</body></html>`;
}

export function buildRecommendation(input: {
  warningSummary: ReturnType<
    typeof import("./analyze").summarizeWarningDiagnostics
  >;
  policyEconomics: Array<{
    policyId: string;
    delayMs: number;
    meanIncrementalVsLiquidateCents: number | null;
  }>;
}): { recommendation: string; practicalImplications: string[] } {
  const w = input.warningSummary;
  const btcNoOpp = w.btcFunnel["no-completed-candle-before-adverse"] ?? 0;
  const btcShare = w.nA5 ? btcNoOpp / w.nA5 : 0;
  const liqHit = w.wLiq.hitRateGivenA5 ?? 0;
  const persistRate = w.persistence.rateAmongWLiq ?? 0;
  const liqFp = w.wLiq.falsePositiveAmongContinuingWinners ?? 0;
  const liqTransientOrNoisy =
    persistRate < 0.25 || liqFp > EARLY_BAIL_FAILURE_CRITERIA.maxFalsePositiveAmongContinuingWinners;
  const delaySensitive = input.policyEconomics
    .filter((p) => p.policyId === "warn_liq_then_a5")
    .some((p) => (p.meanIncrementalVsLiquidateCents ?? 0) <= 0 && p.delayMs >= 1000);

  let recommendation: string;
  if (btcShare >= 0.5) {
    recommendation =
      "BTC completed-bar arm lacks temporal opportunity for most A5 events "
      + `(P(A5 before next candle)≈${(w.pA5BeforeNextCompletedCandle ?? 0).toFixed(2)}). `
      + "Label BTC 1m early-bail `insufficient-temporal-resolution`; do not infer "
      + "live intrabar indicator behavior.";
    if (liqTransientOrNoisy) {
      recommendation +=
        ` Instantaneous W_liq is near-ubiquitous but not promoteable here `
        + `(persist≥1s≈${persistRate.toFixed(2)}; FP|continuing≈${liqFp.toFixed(2)}). `
        + "Prefer the persist≥1s diagnostic (or low-latency automation with delay realism) "
        + "before further liquidity-warning work; tick BTC only if second-level timing is required.";
    } else {
      recommendation +=
        " Focus remaining work on liquidity warnings or acquire overlapping tick BTC "
        + "if second-level timing is required.";
    }
  } else if (liqHit < EARLY_BAIL_FAILURE_CRITERIA.minHitRateGivenAdverse) {
    recommendation =
      "Liquidity warnings do not clear the predeclared hit-rate floor versus A5. "
      + "Do not promote to confirmation; do not search thresholds.";
  } else if (liqFp > EARLY_BAIL_FAILURE_CRITERIA.maxFalsePositiveAmongContinuingWinners) {
    recommendation =
      "Liquidity warnings clear hit-rate versus A5 but fail the predeclared continuing-winner "
      + `FP ceiling (FP≈${liqFp.toFixed(2)}). Do not promote instantaneous W_liq; `
      + "evaluate persist≥1s separately before any confirmation design.";
  } else if (persistRate < 0.25) {
    recommendation =
      "Instantaneous W_liq fires often but rarely persists ≥1s — consistent with "
      + "transient BBO flicker. Prefer the persistence diagnostic (or automated "
      + "sub-second reaction) before treating W_liq as actionable for humans.";
  } else if (delaySensitive) {
    recommendation =
      "Liquidity-warning exits look fragile under ≥1s delay versus liquidation. "
      + "Useful only for automated low-latency reaction; not for manual discretionary exits.";
  } else {
    recommendation =
      "Liquidity early-bail shows exploratory promise versus A5/liquidation on this "
      + "fragile G≤8 cohort. Next step would be independently preregistered confirmation "
      + "with frozen W_liq(+persist) — not threshold search. BTC 1m remains secondary.";
  }

  const practicalImplications = [
    "Manual discretionary traders cannot reliably act on sub-second BBO flicker; "
      + "use persist≥1s diagnostic as the human-relevant liquidity signal.",
    "Automated systems could react to instantaneous W_liq, but must model delay "
      + "fills (1–5s) and fee drag; zero-delay is idealized.",
    "Completed 1m BTC sep contraction is usually too late for A5 within ~30–60s; "
      + "do not treat TradingView live EMA slopes as validated by this study.",
    "Friday Coinbase ticks do not overlap this weekday landmark cohort — no "
      + "second-level BTC lead claim from retained ticks.",
  ];
  return { recommendation, practicalImplications };
}
