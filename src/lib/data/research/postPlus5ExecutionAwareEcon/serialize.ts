import {
  EXEC_AWARE_DISCLAIMER,
  EXEC_AWARE_POLICIES,
  EXEC_AWARE_POLICY_SELECTION_DISCLOSURE,
} from "./spec";
import type { PolicyAggregate, StratumAggregate } from "./types";

export type ReportPayload = {
  studyId: string;
  analysisVersion: string;
  disclaimer: string;
  generatedAtUtc: string;
  codeAuthoritySha: string;
  parentVerification: Record<string, unknown>;
  priorMatrixIncremental: unknown;
  feeContractIdentity: string;
  frozenTimeToPlus5CutMs: number;
  aggregates: PolicyAggregate[];
  strata: StratumAggregate[];
  recommendation: string;
  attestation: Record<string, boolean>;
};

function fmt(n: number | null | undefined, digits = 3): string {
  if (n == null || Number.isNaN(n)) return "n/a";
  return n.toFixed(digits);
}

export function renderReportMarkdown(report: ReportPayload): string {
  const lines: string[] = [];
  lines.push(`# ${report.studyId}`);
  lines.push("");
  lines.push(EXEC_AWARE_DISCLAIMER);
  lines.push("");
  lines.push(`- Generated: ${report.generatedAtUtc}`);
  lines.push(`- Code SHA: \`${report.codeAuthoritySha}\``);
  lines.push(`- Analysis: \`${report.analysisVersion}\``);
  lines.push(`- Fee contract: \`${report.feeContractIdentity}\``);
  lines.push(`- Frozen median time-to-+5 cut: ${report.frozenTimeToPlus5CutMs} ms`);
  lines.push("");
  lines.push("## Policy selection disclosure");
  lines.push("");
  lines.push(EXEC_AWARE_POLICY_SELECTION_DISCLOSURE);
  lines.push("");
  lines.push("## Parent verification");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(report.parentVerification, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## 1. Prior PR #141 incremental economics (fee-naive)");
  lines.push("");
  lines.push(
    "These are mean `(crossingBid − landmarkBid)` from the continuation matrix — "
    + "not fee-aware, not latency-aware, not paired net vs liquidation.",
  );
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(report.priorMatrixIncremental, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## 2. Execution-aware paired policy results (qty=1, delay=0)");
  lines.push("");
  lines.push(
    "| Policy | n | G | meanΔ¢ | medianΔ¢ | dayMeanΔ¢ | CI95 | pTarget | class |",
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |");
  for (const a of report.aggregates.filter(
    (x) => x.quantity === 1 && x.delayMs === 0 && x.policyId !== "liquidate",
  )) {
    const label =
      EXEC_AWARE_POLICIES.find((p) => p.id === a.policyId)?.label ?? a.policyId;
    const ci = a.dayClusteredCi95
      ? `[${fmt(a.dayClusteredCi95.low)}, ${fmt(a.dayClusteredCi95.high)}]`
      : "n/a";
    lines.push(
      `| ${label} | ${a.nCompletedPaired}/${a.n} | ${a.g} | ${fmt(a.meanIncrementalNetCents)} | ${fmt(a.medianIncrementalNetCents)} | ${fmt(a.dayClusteredMeanIncrementalCents)} | ${ci} | ${fmt(a.pTargetFirst, 3)} | ${a.decisionClass} |`,
    );
  }
  lines.push("");
  lines.push("## 3. Fee + latency sensitivity (qty=1 continuation policies)");
  lines.push("");
  lines.push("| Policy | delay | meanΔ¢ | dayMeanΔ¢ | CI95 | unresolved | class |");
  lines.push("| --- | ---: | ---: | ---: | --- | ---: | --- |");
  for (const a of report.aggregates.filter(
    (x) => x.quantity === 1 && x.policyId !== "liquidate",
  )) {
    const ci = a.dayClusteredCi95
      ? `[${fmt(a.dayClusteredCi95.low)}, ${fmt(a.dayClusteredCi95.high)}]`
      : "n/a";
    lines.push(
      `| ${a.policyId} | ${a.delayMs} | ${fmt(a.meanIncrementalNetCents)} | ${fmt(a.dayClusteredMeanIncrementalCents)} | ${ci} | ${a.nUnresolvedEither} | ${a.decisionClass} |`,
    );
  }
  lines.push("");
  lines.push("## 4. Five-contract depth sensitivity (delay=0)");
  lines.push("");
  lines.push("| Policy | n | meanΔ¢ | unresolved | class |");
  lines.push("| --- | ---: | ---: | ---: | --- |");
  for (const a of report.aggregates.filter(
    (x) => x.quantity === 5 && x.delayMs === 0 && x.policyId !== "liquidate",
  )) {
    lines.push(
      `| ${a.policyId} | ${a.nCompletedPaired}/${a.n} | ${fmt(a.meanIncrementalNetCents)} | ${a.nUnresolvedEither} | ${a.decisionClass} |`,
    );
  }
  lines.push("");
  lines.push("## 5. Distributions (primary +15/gb5 fixed, qty=1, delay=0)");
  lines.push("");
  {
    const a = report.aggregates.find(
      (x) =>
        x.policyId === "cont_p15_gb5_fixed"
        && x.quantity === 1
        && x.delayMs === 0,
    );
    if (a) {
      lines.push(
        `- Incremental: mean=${fmt(a.incrementalDistribution.mean)} `
        + `median=${fmt(a.incrementalDistribution.median)} `
        + `p10=${fmt(a.incrementalDistribution.p10)} `
        + `p90=${fmt(a.incrementalDistribution.p90)} `
        + `min=${fmt(a.incrementalDistribution.min)} `
        + `max=${fmt(a.incrementalDistribution.max)}`,
      );
      lines.push(
        `- Giveback exits: mean=${fmt(a.givebackDistribution.mean)} `
        + `median=${fmt(a.givebackDistribution.median)} `
        + `worst=${fmt(a.givebackDistribution.min)} `
        + `p10=${fmt(a.givebackDistribution.p10)}`,
      );
      lines.push(
        `- Hold ms: median=${fmt(a.holdMsDistribution.median, 0)} `
        + `p90=${fmt(a.holdMsDistribution.p90, 0)}`,
      );
      lines.push(
        `- Win/loss/tie: ${a.nIncrementalWins}/${a.nIncrementalLosses}/${a.nIncrementalTies}; `
        + `avg win=${fmt(a.meanWinnerIncrementalCents)} avg loss=${fmt(a.meanLoserIncrementalCents)}`,
      );
      lines.push(
        `- Full-position mean net: policy=${fmt(a.meanPolicyNetCents)} `
        + `liquidate=${fmt(a.meanLiquidateNetCents)}`,
      );
      lines.push(
        `- All-entry incremental bounds mean: `
        + `[${fmt(a.allEntryIncrementalLowerMeanCents)}, `
        + `${fmt(a.allEntryIncrementalUpperMeanCents)}]`,
      );
    }
  }
  lines.push("");
  lines.push("## 6. Conditional strata (+15/gb5 fixed, qty=1, delay=0)");
  lines.push("");
  lines.push("| Stratum | Group | n | G | meanΔ¢ | pTarget | note |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | --- |");
  for (const s of report.strata.filter(
    (x) =>
      x.policyId === "cont_p15_gb5_fixed"
      && x.quantity === 1
      && x.delayMs === 0,
  )) {
    lines.push(
      `| ${s.stratumId} | ${s.group} | ${s.n} | ${s.g} | ${fmt(s.meanIncrementalNetCents)} | ${fmt(s.pTargetFirst, 3)} | ${s.note} |`,
    );
  }
  lines.push("");
  lines.push("## 7. Recommendation");
  lines.push("");
  lines.push(report.recommendation);
  lines.push("");
  lines.push("## Caveats");
  lines.push("");
  lines.push("- Eight-day SPENT sample; day-cluster dependence.");
  lines.push("- Outcome-informed policy selection (not preregistered).");
  lines.push("- Zero-delay idealized; delayed fills use observability tolerance 250ms.");
  lines.push("- Unresolved exits retained via all-entry terminal-payout bounds.");
  lines.push("- Settlement used when fill missing and parent settlement label present.");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export function renderVisualHtml(report: ReportPayload): string {
  const primary = report.aggregates.filter(
    (x) => x.quantity === 1 && x.policyId !== "liquidate",
  );
  const rows = primary
    .map((a) => {
      const mean = a.meanIncrementalNetCents ?? 0;
      const width = Math.min(100, Math.abs(mean) * 8);
      const color = mean >= 0 ? "#2a9d8f" : "#e76f51";
      return `<tr>
        <td>${a.policyId}</td>
        <td>${a.delayMs}</td>
        <td>${fmt(a.meanIncrementalNetCents)}</td>
        <td>${fmt(a.dayClusteredMeanIncrementalCents)}</td>
        <td>${a.decisionClass}</td>
        <td><div style="height:12px;width:${width}%;background:${color}"></div></td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${report.studyId}</title>
  <style>
    body { font-family: ui-sans-serif, system-ui, sans-serif; margin: 2rem; color: #1b1b1b; background: #f7f5f2; }
    h1 { font-size: 1.4rem; }
    .muted { color: #555; max-width: 60rem; }
    table { border-collapse: collapse; width: 100%; max-width: 70rem; background: #fff; }
    th, td { border: 1px solid #ddd; padding: 0.4rem 0.55rem; font-size: 0.85rem; text-align: left; }
    th { background: #eee; }
  </style>
</head>
<body>
  <h1>${report.studyId}</h1>
  <p class="muted">${report.disclaimer}</p>
  <h2>Incremental vs liquidation (qty=1)</h2>
  <table>
    <thead>
      <tr><th>Policy</th><th>Delay ms</th><th>Mean Δ¢</th><th>Day-mean Δ¢</th><th>Class</th><th>Bar</th></tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  <h2>Recommendation</h2>
  <p class="muted">${report.recommendation}</p>
</body>
</html>
`;
}

export function buildRecommendation(
  aggregates: readonly PolicyAggregate[],
): string {
  const primary = aggregates.filter(
    (a) => a.quantity === 1 && a.delayMs === 0 && a.policyId !== "liquidate",
  );
  const anyConfirm = primary.some(
    (a) => a.decisionClass === "may-justify-future-independent-confirmation",
  );
  const allNeg = primary.every(
    (a) =>
      a.decisionClass === "economically-negative"
      || a.decisionClass === "insufficient-observability"
      || (a.meanIncrementalNetCents != null && a.meanIncrementalNetCents <= 0),
  );
  const anyFlip = primary.some(
    (a) => a.decisionClass === "results-sensitive-to-latency-or-fees",
  );

  if (allNeg) {
    return (
      "Primary zero-delay fee-aware paired incrementals do not show durable "
      + "advantage versus immediate landmark liquidation on this eight-day SPENT "
      + "cohort. Next bounded experiment should not expand the target/stop search; "
      + "prefer shelving continuation-after-+5 as a deployable exit family unless "
      + "an independently preregistered confirmation design is justified by a "
      + "different estimand (e.g. hold-to-settlement under a frozen entry rule)."
    );
  }
  if (anyFlip) {
    return (
      "At least one continuation policy flips sign under latency sensitivity. "
      + "Do not treat zero-delay positives as tradable. Next step: freeze a single "
      + "delay+fee scenario and preregister an independent confirmation sample — "
      + "or stop if no delay remains positive."
    );
  }
  if (anyConfirm) {
    return (
      "One or more policies show positive day-clustered incremental economics at "
      + "zero delay, but selection was outcome-informed on the same cohort. Next "
      + "bounded experiment: independently preregistered confirmation on a fresh "
      + "holdout with frozen policy/delay/fee — not further in-sample stop search."
    );
  }
  return (
    "Results are mixed / fragile (positive but below confirmation bar). "
    + "Do not fit a regime→exit policy. Next bounded experiment should either "
    + "preregister a single policy for out-of-sample confirmation or stop "
    + "continuation-after-+5 work and return to entry-rule research."
  );
}
