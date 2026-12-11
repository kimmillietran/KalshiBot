export function renderReportMarkdown(report: {
  studyId: string;
  analysisVersion: string;
  disclaimer: string;
  generatedAtUtc: string;
  codeAuthoritySha: string;
  parentVerification: Record<string, unknown>;
  frozenTimeToPlus5CutMs: number;
  aggregates: Array<Record<string, unknown>>;
  contrasts: Array<Record<string, unknown>>;
  representative: Array<Record<string, unknown>>;
}): string {
  const lines: string[] = [];
  lines.push(`# ${report.studyId}`);
  lines.push("");
  lines.push(report.disclaimer);
  lines.push("");
  lines.push(`- Generated: ${report.generatedAtUtc}`);
  lines.push(`- Code SHA: \`${report.codeAuthoritySha}\``);
  lines.push(`- Analysis: \`${report.analysisVersion}\``);
  lines.push(`- Frozen median time-to-+5 cut: ${report.frozenTimeToPlus5CutMs} ms`);
  lines.push("");
  lines.push("## Parent verification (PR #140)");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(report.parentVerification, null, 2));
  lines.push("```");
  lines.push("");
  lines.push("## Landmark-fixed matrix (excerpt: target×giveback → P(fav-first) among evaluable)");
  lines.push("");
  lines.push("| target | gb | n | pFav | pGB | meanInc¢ | class counts unreachable/already |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const a of report.aggregates) {
    if (a.mode !== "landmark-fixed") continue;
    if (![10, 15, 20, 30].includes(a.targetVsEntryCents as number)) continue;
    if (![3, 5, 10].includes(a.givebackCents as number)) continue;
    lines.push(
      `| +${a.targetVsEntryCents} | ${a.givebackCents} | ${a.n} | `
        + `${fmt(a.pFavorableFirst)} | ${fmt(a.pGivebackFirst)} | `
        + `${fmt(a.meanIncrementalVsLandmarkCents)} | `
        + `U${a.nUnreachable}/A${a.nAlreadySatisfied} |`,
    );
  }
  lines.push("");
  lines.push("## Trailing-peak matrix (same excerpt)");
  lines.push("");
  lines.push("| target | gb | n | pFav | pGB | meanInc¢ |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const a of report.aggregates) {
    if (a.mode !== "trailing-peak") continue;
    if (![10, 15, 20, 30].includes(a.targetVsEntryCents as number)) continue;
    if (![3, 5, 10].includes(a.givebackCents as number)) continue;
    lines.push(
      `| +${a.targetVsEntryCents} | ${a.givebackCents} | ${a.n} | `
        + `${fmt(a.pFavorableFirst)} | ${fmt(a.pGivebackFirst)} | `
        + `${fmt(a.meanIncrementalVsLandmarkCents)} |`,
    );
  }
  lines.push("");
  lines.push("## Predeclared landmark-state contrasts (+15 / gb5 landmark-fixed)");
  lines.push("");
  for (const c of report.contrasts) {
    lines.push(
      `- **${c.contrastId}** ${c.groupA} vs ${c.groupB}: `
        + `Δpp=${fmt(c.diffPp)} (n ${c.nA}/${c.nB}) → \`${c.decisionClass}\` — ${c.note}`,
    );
  }
  lines.push("");
  lines.push("## Representative paths (deterministic quantiles of incremental ¢)");
  lines.push("");
  for (const r of report.representative) {
    lines.push(`- ${JSON.stringify(r)}`);
  }
  lines.push("");
  lines.push("## Limitations");
  lines.push("");
  lines.push("- SPENT / G≤8; no CI excluding zero claimed for contrasts.");
  lines.push("- Immediate liquidation baseline ignores fees unless noted in appendix.");
  lines.push("- Crossing bids include overshoot; stops are not fillable at exact levels.");
  lines.push("- Parent path-events insufficient; quote-cache enrichment required (documented).");
  lines.push("- Not an authorization to deploy an exit policy.");
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function fmt(v: unknown): string {
  if (v == null || typeof v !== "number" || !Number.isFinite(v)) return "n/a";
  return v.toFixed(3);
}

export function renderVisualHtml(report: {
  studyId: string;
  disclaimer: string;
  aggregates: Array<Record<string, unknown>>;
  contrasts: Array<Record<string, unknown>>;
  frozenTimeToPlus5CutMs: number;
  representative: Array<Record<string, unknown>>;
}): string {
  const targets = [10, 15, 20, 25, 28, 30];
  const gbs = [2, 3, 5, 8, 10, 15];
  const heat = (mode: string) => {
    const rows = targets.map((t) => {
      const cells = gbs.map((g) => {
        const a = report.aggregates.find(
          (x) =>
            x.mode === mode
            && x.targetVsEntryCents === t
            && x.givebackCents === g,
        );
        const p = a?.pFavorableFirst;
        const pct = typeof p === "number" ? (p * 100).toFixed(0) : "—";
        const bg =
          typeof p === "number"
            ? `rgba(47,111,106,${Math.max(0.1, p)})`
            : "#eee";
        return `<td style="background:${bg};text-align:center">${pct}%</td>`;
      }).join("");
      return `<tr><th>+${t}</th>${cells}</tr>`;
    }).join("\n");
    return `<table><tr><th>tgt\\gb</th>${gbs.map((g) => `<th>${g}</th>`).join("")}</tr>${rows}</table>`;
  };

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<title>${report.studyId}</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;margin:24px;background:#f7f5f1;color:#15202b}
.card{background:#fff;border:1px solid #ddd4c8;border-radius:8px;padding:16px;margin:12px 0}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{border:1px solid #e6e0d8;padding:6px}
.muted{color:#667;font-size:13px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
</style></head><body>
<h1>Post-+5¢ continuation matrix</h1>
<p class="muted">${report.disclaimer}</p>
<p class="muted">Frozen median time-to-+5 cut: ${report.frozenTimeToPlus5CutMs} ms</p>
<div class="grid">
<div class="card"><h2>Landmark-fixed P(target before giveback)</h2>${heat("landmark-fixed")}</div>
<div class="card"><h2>Trailing-peak P(target before giveback)</h2>${heat("trailing-peak")}</div>
</div>
<div class="card"><h2>Predeclared contrasts</h2>
<ul>${report.contrasts.map((c) => `<li><b>${c.contrastId}</b> ${c.groupA} vs ${c.groupB}: Δpp=${fmt(c.diffPp)} <code>${c.decisionClass}</code></li>`).join("")}</ul>
</div>
<div class="card"><h2>Representative (deterministic)</h2>
<pre>${JSON.stringify(report.representative, null, 2)}</pre></div>
</body></html>`;
}
