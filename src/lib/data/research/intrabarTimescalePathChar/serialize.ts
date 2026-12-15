import {
  INTRABAR_ANALYSIS_VERSION,
  INTRABAR_DISCLAIMER,
  INTRABAR_STUDY_ID,
  INTRABAR_UTC_DAYS,
} from "./spec";
import type {
  AlignShiftResult,
  FunnelCounts,
  MarketPathRow,
} from "./types";

function fmt(n: number | null | undefined, digits = 3): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  return n.toFixed(digits);
}

function pct(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "n/a";
  return `${(n * 100).toFixed(1)}%`;
}

export function buildReportMarkdown(input: {
  funnel: FunnelCounts;
  warnSummaries: Record<string, Record<string, unknown>>;
  continuous: Record<string, unknown>;
  temporal: Record<string, unknown>;
  incremental: Record<string, unknown>;
  align: AlignShiftResult[];
  shapes: Record<string, MarketPathRow | null>;
  failure: { failed: boolean; reasons: string[] };
  codeAuthoritySha: string;
  generatedAtUtc: string;
}): string {
  const lines: string[] = [];
  lines.push(`# Intrabar timescale path characterization v0`);
  lines.push("");
  lines.push(`- Study: \`${INTRABAR_STUDY_ID}\``);
  lines.push(`- Analysis: \`${INTRABAR_ANALYSIS_VERSION}\``);
  lines.push(`- Generated: ${input.generatedAtUtc}`);
  lines.push(`- Code SHA: \`${input.codeAuthoritySha}\``);
  lines.push(`- Days (G=${INTRABAR_UTC_DAYS.length}): ${INTRABAR_UTC_DAYS.join(", ")}`);
  lines.push("");
  lines.push("## Disclaimer");
  lines.push("");
  lines.push(INTRABAR_DISCLAIMER);
  lines.push("");
  lines.push("## Distinction from related work");
  lines.push("");
  lines.push(
    "- **Not delayed-repricing (#M17 pilot):** no entry triggers, delays-as-fees, or P&L grids. "
      + "Cohort is #140 opportunity-sampler analog on Fridays, then +5 landmark funnel — "
      + "not the delayed-BTC entry cohort.",
  );
  lines.push(
    "- **Relation to provisional #143:** motivation only (instant W_liq ubiquitous / persist rare / "
      + "1m BTC often late). This study does not edit #143 and does not transfer weekday landmark IDs. "
      + "Primary EMA is **provisional 1m** (α·mid+(1−α)·EMA_completed), not 1s-fed EMA.",
  );
  lines.push("");
  lines.push("## Opportunity → landmark funnel");
  lines.push("");
  const f = input.funnel;
  lines.push(`| Stage | N |`);
  lines.push(`| --- | ---: |`);
  lines.push(`| Markets scanned | ${f.marketsScanned} |`);
  lines.push(`| Missing floor strike | ${f.missingFloorStrike} |`);
  lines.push(`| Missing quotes | ${f.missingQuotes} |`);
  lines.push(`| No eligible opportunity | ${f.noEligibleOpportunity} |`);
  lines.push(`| Insufficient BTC warmup | ${f.insufficientBtcWarmup} |`);
  lines.push(`| **Opportunities** | **${f.opportunities}** |`);
  lines.push(`| **Landmark (+5)** | **${f.landmarkReached}** |`);
  lines.push(`| A5 | ${f.a5} |`);
  lines.push(`| Censored horizon | ${f.censoredHorizon} |`);
  lines.push(`| Censored close | ${f.censoredClose} |`);
  lines.push(`| Censored fail-closed | ${f.censoredFailClosed} |`);
  lines.push(`| Continuing winners (non-A5) | ${f.continuingWinners} |`);
  lines.push("");
  lines.push("## Discrete warnings (lead-time eligible)");
  lines.push("");
  lines.push(
    "Only EMA-sep-drop, W_liq, W_liq_persist≥1s, and completed-1m sep-drop define "
      + "causal warn→A5 clocks. Hit|A5 requires strict precede (warn timestamp before A5). "
      + "Efficiency / momentum remain continuous (next section).",
  );
  lines.push("");
  for (const [kind, raw] of Object.entries(input.warnSummaries)) {
    const w = raw as {
      incidence?: { overall: number | null; g: number };
      hitRateGivenA5?: number | null;
      fpAmongContinuingWinners?: number | null;
      medianLeadToA5Ms?: number | null;
      stillPrecedesAfterDelay?: Record<string, number | null>;
    };
    lines.push(`### ${kind}`);
    lines.push(
      `- Incidence: ${pct(w.incidence?.overall)} (G=${w.incidence?.g ?? "n/a"})`,
    );
    lines.push(`- Hit | A5: ${pct(w.hitRateGivenA5)}`);
    lines.push(`- FP among continuing winners: ${pct(w.fpAmongContinuingWinners)}`);
    lines.push(`- Median lead→A5 (ms): ${fmt(w.medianLeadToA5Ms, 0)}`);
    if (w.stillPrecedesAfterDelay) {
      lines.push(
        `- Still precedes after delay: `
          + Object.entries(w.stillPrecedesAfterDelay)
            .map(([k, v]) => `${k}=${pct(v)}`)
            .join(", "),
      );
    }
    lines.push("");
  }

  lines.push("## Continuous BTC features (no discrete lead clock)");
  lines.push("");
  const c = input.continuous as {
    efficiency15?: { meanA5: number | null; meanNonA5: number | null };
    efficiency30?: { meanA5: number | null; meanNonA5: number | null };
    momDeterioration?: { meanA5: number | null; meanNonA5: number | null };
    sepDropFromLandmark?: { meanA5: number | null; meanNonA5: number | null };
    note?: string;
  };
  lines.push(c.note ?? "");
  lines.push("");
  lines.push(`| Feature @+15s | Mean A5 | Mean non-A5 |`);
  lines.push(`| --- | ---: | ---: |`);
  lines.push(
    `| ER15 | ${fmt(c.efficiency15?.meanA5)} | ${fmt(c.efficiency15?.meanNonA5)} |`,
  );
  lines.push(
    `| ER30 | ${fmt(c.efficiency30?.meanA5)} | ${fmt(c.efficiency30?.meanNonA5)} |`,
  );
  lines.push(
    `| Mom det (5s−30s) | ${fmt(c.momDeterioration?.meanA5)} | ${fmt(c.momDeterioration?.meanNonA5)} |`,
  );
  lines.push(
    `| Sep drop from L | ${fmt(c.sepDropFromLandmark?.meanA5)} | ${fmt(c.sepDropFromLandmark?.meanNonA5)} |`,
  );
  lines.push("");

  lines.push("## BTC temporal opportunity");
  lines.push("");
  const t = input.temporal as {
    nA5?: number;
    fractionA5BeforeBoundary?: Record<string, number | null>;
  };
  lines.push(`A5 events: ${t.nA5 ?? 0}`);
  for (const [k, v] of Object.entries(t.fractionA5BeforeBoundary ?? {})) {
    lines.push(`- ${k}: ${pct(v)}`);
  }
  lines.push("");

  lines.push("## Coinbase alignment sensitivity (±1s / ±3s hypothetical)");
  lines.push("");
  lines.push(
    "Shifts are **not** verified sync bounds. Reaction-delay sensitivity is separate.",
  );
  lines.push("");
  lines.push(`| Shift ms | EMA-sep hit\\|A5 | FP cont. | Timing-sensitive |`);
  lines.push(`| ---: | ---: | ---: | --- |`);
  for (const a of input.align) {
    lines.push(
      `| ${a.shiftMs} | ${pct(a.emaSepWarnHitGivenA5)} | ${pct(a.emaSepWarnFpContinuing)} | ${a.timingSensitive} |`,
    );
  }
  lines.push("");

  lines.push("## Incremental info (contract-state strata)");
  lines.push("");
  lines.push(
    "See `report.json` → `incremental` for full per-stratum tables. Strata are "
      + "predeclared TTE strata at landmark (v0 omits bid-distance at first +5 touch).",
  );
  lines.push("");

  lines.push("## Market-shape representatives");
  lines.push("");
  for (const [name, row] of Object.entries(input.shapes)) {
    if (!row) {
      lines.push(`- **${name}:** none`);
      continue;
    }
    lines.push(
      `- **${name}:** ${row.landmark.marketTicker} @ ${row.landmark.utcDayKey} `
        + `(side=${row.landmark.side}, A5=${row.adverse.status === "a5"})`,
    );
  }
  lines.push("");

  lines.push("## Failure / promotion gate");
  lines.push("");
  lines.push(`Result: **${input.failure.failed ? "FAIL / do-not-promote" : "cleared frozen failure gates"}**`);
  for (const r of input.failure.reasons) {
    lines.push(`- ${r}`);
  }
  if (input.failure.reasons.length === 0) {
    lines.push("- No frozen failure criteria tripped (still exploratory; G≤5).");
  }
  // Single trailing newline only — blank line at EOF fails `git diff --check`.
  return `${lines.join("\n")}\n`;
}

export function buildVisualHtml(input: {
  funnel: FunnelCounts;
  warnSummaries: Record<string, Record<string, unknown>>;
  shapes: Record<string, MarketPathRow | null>;
  continuous: Record<string, unknown>;
  align: AlignShiftResult[];
  failure: { failed: boolean; reasons: string[] };
}): string {
  const shapeBlocks = Object.entries(input.shapes)
    .map(([name, row]) => {
      if (!row) {
        return `<section class="shape"><h3>${name}</h3><p class="muted">none</p></section>`;
      }
      const marks = row.btcMarks
        .map(
          (m) =>
            `<li>+${m.markOffsetMs / 1000}s mid=${fmt(m.mid, 2)} er30=${fmt(m.efficiency30)} `
            + `momDet=${fmt(m.momDeterioration)} sep=${fmt(m.provisionalSep)} `
            + `warn=${m.emaSepWarn}</li>`,
        )
        .join("");
      return `<section class="shape">
  <h3>${name}</h3>
  <p><strong>${row.landmark.marketTicker}</strong> · ${row.landmark.utcDayKey} ·
     side=${row.landmark.side} · adverse=${row.adverse.status}</p>
  <p class="muted">Landmark bid ${row.landmark.landmarkBidCents}¢ ·
     provisional EMA sep@L ${fmt(row.landmark.landmarkSepLive)} ·
     W_liq=${row.liquidity.wLiq.fired} persist=${row.liquidity.wLiqPersist1s.fired}</p>
  <ol>${marks}</ol>
</section>`;
    })
    .join("\n");

  const warnRows = Object.entries(input.warnSummaries)
    .map(([kind, raw]) => {
      const w = raw as {
        hitRateGivenA5?: number | null;
        fpAmongContinuingWinners?: number | null;
        medianLeadToA5Ms?: number | null;
        incidence?: { overall: number | null };
      };
      return `<tr><td>${kind}</td><td>${pct(w.incidence?.overall)}</td>
        <td>${pct(w.hitRateGivenA5)}</td><td>${pct(w.fpAmongContinuingWinners)}</td>
        <td>${fmt(w.medianLeadToA5Ms, 0)}</td></tr>`;
    })
    .join("");

  const alignRows = input.align
    .map(
      (a) =>
        `<tr><td>${a.shiftMs}</td><td>${pct(a.emaSepWarnHitGivenA5)}</td>
         <td>${pct(a.emaSepWarnFpContinuing)}</td><td>${a.timingSensitive}</td></tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Intrabar timescale path char v0</title>
<style>
  :root { color-scheme: light; --ink:#1a1a1a; --muted:#666; --line:#ddd; --bg:#f7f5f1; --card:#fff; }
  body { font-family: "IBM Plex Sans", "Source Sans 3", system-ui, sans-serif; margin:0; background:var(--bg); color:var(--ink); }
  header { padding:2rem 1.5rem; background:linear-gradient(160deg,#e8efe9,#f7f5f1 55%,#efe8e0); border-bottom:1px solid var(--line); }
  h1 { font-family:"IBM Plex Serif","Source Serif 4",Georgia,serif; font-weight:600; margin:0 0 .5rem; font-size:1.75rem; }
  main { max-width:960px; margin:0 auto; padding:1.5rem; }
  .muted { color:var(--muted); }
  table { width:100%; border-collapse:collapse; background:var(--card); margin:1rem 0; }
  th,td { border:1px solid var(--line); padding:.4rem .6rem; text-align:left; font-size:.9rem; }
  .shape { background:var(--card); border:1px solid var(--line); padding:1rem; margin:1rem 0; }
  .banner { padding:.75rem 1rem; border:1px solid var(--line); background:#fff; margin:1rem 0; }
  .fail { border-color:#b33; }
</style>
</head>
<body>
<header>
  <h1>Intrabar timescale path characterization</h1>
  <p class="muted">${INTRABAR_STUDY_ID} · ${INTRABAR_ANALYSIS_VERSION}</p>
  <p>${INTRABAR_DISCLAIMER}</p>
</header>
<main>
  <div class="banner ${input.failure.failed ? "fail" : ""}">
    <strong>${input.failure.failed ? "FAIL / do-not-promote" : "Frozen failure gates cleared"}</strong>
    <ul>${input.failure.reasons.map((r) => `<li>${r}</li>`).join("") || "<li>None tripped (still exploratory).</li>"}</ul>
  </div>

  <h2>Funnel</h2>
  <table>
    <tr><th>Stage</th><th>N</th></tr>
    <tr><td>Markets scanned</td><td>${input.funnel.marketsScanned}</td></tr>
    <tr><td>Opportunities</td><td>${input.funnel.opportunities}</td></tr>
    <tr><td>Landmarks</td><td>${input.funnel.landmarkReached}</td></tr>
    <tr><td>A5</td><td>${input.funnel.a5}</td></tr>
    <tr><td>Continuing winners</td><td>${input.funnel.continuingWinners}</td></tr>
  </table>

  <h2>Discrete warnings</h2>
  <table>
    <tr><th>Kind</th><th>Incidence</th><th>Hit|A5</th><th>FP cont.</th><th>Median lead ms</th></tr>
    ${warnRows}
  </table>

  <h2>Alignment sensitivity</h2>
  <table>
    <tr><th>Shift ms</th><th>EMA hit|A5</th><th>FP</th><th>Sensitive</th></tr>
    ${alignRows}
  </table>

  <h2>Market-shape representatives</h2>
  <p class="muted">Deterministic picks by continuous scores — not exclusive regimes.
  Shows clock marks with provisional 1m EMA sep (not 1s-fed).</p>
  ${shapeBlocks}
</main>
</body>
</html>
`;
}
