/**
 * Normalize TradesViz snapshot → episodes, optional CSV reconcile, join ≤20
 * against local KE BBO JSONL extracts.
 *
 * Usage:
 *   npx tsx scripts/research/runManualTradeHybridPilot.ts
 *
 * Private I/O under data/local-private/manual-trade-hybrid-pilot/ only.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  bboRowToExecutableQuote,
  episodesFromTradesVizSnapshot,
  evaluateEpisodePathJoin,
  joinEpisodeToBboPath,
  MANUAL_TRADE_HYBRID_PILOT_STUDY_ID,
  MANUAL_TRADE_HYBRID_PILOT_WINDOW,
  selectPilotEpisodes,
  sortBboEventsStable,
  type AdaptedBboEvent,
  type KalshiEyeBboRow,
  type TradesVizExecutionRecord,
  type TradesVizTradeRecord,
} from "@/lib/data/research/manualTradeHybridPilot";

const ROOT = path.join(
  process.cwd(),
  "data/local-private/manual-trade-hybrid-pilot",
);

function loadSnapshot(): {
  snapshotId: string;
  trades: TradesVizTradeRecord[];
  executionsByTradeId: Map<string, TradesVizExecutionRecord[]>;
  manifest: Record<string, unknown>;
} {
  const latest = readFileSync(path.join(ROOT, "tradesviz/LATEST"), "utf8").trim();
  const snapDir = path.join(ROOT, "tradesviz", `snapshot-${latest}`);
  const tradesBundle = JSON.parse(
    readFileSync(path.join(snapDir, "btc15m-trades.json"), "utf8"),
  ) as { trades: TradesVizTradeRecord[] };
  const manifest = JSON.parse(
    readFileSync(path.join(snapDir, "MANIFEST.json"), "utf8"),
  ) as Record<string, unknown>;
  const executionsByTradeId = new Map<string, TradesVizExecutionRecord[]>();
  for (const f of readdirSync(snapDir)) {
    if (!f.startsWith("executions-") || !f.endsWith(".json")) continue;
    const payload = JSON.parse(readFileSync(path.join(snapDir, f), "utf8")) as {
      trade_id: string;
      executions: TradesVizExecutionRecord[];
    };
    executionsByTradeId.set(payload.trade_id, payload.executions);
  }
  return {
    snapshotId: latest,
    trades: tradesBundle.trades,
    executionsByTradeId,
    manifest,
  };
}

function reconcileCsv(
  trades: TradesVizTradeRecord[],
  executionsByTradeId: Map<string, TradesVizExecutionRecord[]>,
): Record<string, unknown> {
  const tradesCsvPath = process.env.TRADESVIZ_TRADES_CSV
    ?? path.join(process.env.HOME ?? "", "Downloads/export(8).csv");
  const execCsvPath = process.env.TRADESVIZ_EXECS_CSV
    ?? path.join(process.env.HOME ?? "", "Downloads/export(12).csv");
  if (!existsSync(tradesCsvPath) || !existsSync(execCsvPath)) {
    return {
      status: "skipped_csv_missing",
      tradesCsvPath,
      execCsvPath,
    };
  }
  // Minimal CSV parse (no deps): enough for pilot checksum.
  const tradeRows = parseCsv(readFileSync(tradesCsvPath, "utf8"));
  const execRows = parseCsv(readFileSync(execCsvPath, "utf8"));
  let matched = 0;
  let pnlOk = 0;
  let fillOk = 0;
  const samples: Record<string, unknown>[] = [];
  for (const t of trades) {
    const opened = String(t.opened_at).slice(0, 19);
    const csvTrade = tradeRows.find(
      (r) =>
        r.Symbol === t.symbol
        && String(r["Open Timestamp"] ?? "").includes(opened),
    );
    if (!csvTrade) continue;
    matched += 1;
    if (
      Math.abs(Number(csvTrade.PnL) - Number(t.base_net_pnl ?? 0)) <= 0.02
    ) {
      pnlOk += 1;
    }
    const apiExecs = executionsByTradeId.get(String(t.trade_id)) ?? [];
    let hits = 0;
    for (const e of apiExecs) {
      const ets = String(e.executed_at).replace("Z", "").slice(0, 19);
      const hit = execRows.find(
        (r) =>
          r.Symbol === t.symbol
          && String(r.Side).toLowerCase() === String(e.side).toLowerCase()
          && Math.abs(Number(r.Quantity) - Number(e.quantity)) < 1e-9
          && Math.abs(Number(r.Price) - Number(e.native_price)) < 1e-9
          && String(r.Date).replace("Z", "").replace("+00:00", "").slice(0, 19)
            === ets,
      );
      if (hit) hits += 1;
    }
    if (hits === apiExecs.length && apiExecs.length > 0) fillOk += 1;
    if (samples.length < 5) {
      samples.push({
        symbol: t.symbol,
        trade_id: t.trade_id,
        pnl_api: t.base_net_pnl,
        pnl_csv: csvTrade.PnL,
        fills_matched: `${hits}/${apiExecs.length}`,
      });
    }
  }
  return {
    status: "ok",
    trades_in_snapshot: trades.length,
    csv_trade_rows_matched_by_open: matched,
    pnl_within_2c: pnlOk,
    all_fills_matched: fillOk,
    samples,
  };
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return [];
  const headers = splitCsvLine(lines[0]!);
  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? "";
    });
    return row;
  });
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      inQ = !inQ;
      continue;
    }
    if (ch === "," && !inQ) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function loadBboJsonl(ticker: string): AdaptedBboEvent[] {
  const p = path.join(ROOT, "kalshi-eye/extracts", `${ticker}.bbo.jsonl`);
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean);
  const events: AdaptedBboEvent[] = [];
  lines.forEach((line, i) => {
    const row = JSON.parse(line) as KalshiEyeBboRow;
    events.push(bboRowToExecutableQuote(row, { sourceOrdinal: i }));
  });
  return sortBboEventsStable(events);
}

function main(): void {
  const reportsDir = path.join(ROOT, "reports");
  mkdirSync(reportsDir, { recursive: true });
  const { snapshotId, trades, executionsByTradeId, manifest } = loadSnapshot();
  const episodes = episodesFromTradesVizSnapshot({
    snapshotId,
    trades,
    executionsByTradeId,
  });

  const accounting = {
    episodes: episodes.length,
    qty_ok: episodes.filter((e) => e.flags.includes("qty_conservation_ok")).length,
    pnl_ok: episodes.filter((e) => e.flags.includes("cashflow_pnl_ok")).length,
    pnl_mismatch: episodes.filter((e) =>
      e.flags.includes("cashflow_pnl_mismatch")
    ).length,
    unresolved: episodes.filter((e) =>
      e.flags.includes("unresolved_inventory")
    ).length,
    settlement: episodes.filter((e) => e.flags.includes("settlement_close")).length,
    unmapped: episodes.filter((e) => e.flags.includes("symbol_unmapped")).length,
  };

  const csvReconcile = reconcileCsv(trades, executionsByTradeId);
  const { selected, buckets } = selectPilotEpisodes(episodes, 20);
  writeFileSync(
    path.join(reportsDir, "episodes.json"),
    JSON.stringify(
      episodes.map((e) => ({
        episodeId: e.episodeId,
        symbolRaw: e.symbolRaw,
        marketTicker: e.marketTicker,
        direction: e.direction,
        openedAtMs: e.openedAtMs,
        closedAtMs: e.closedAtMs,
        executionCount: e.executions.length,
        entryQty: e.entryQty,
        exitQty: e.exitQty,
        residualInventory: e.residualInventory,
        reportedNetPnl: e.reportedNetPnl,
        accountingNetPnl: e.accountingNetPnl,
        reportedFees: e.reportedFees,
        flags: e.flags,
        executionIds: e.executions.map((x) => x.executionId),
      })),
      null,
      2,
    ),
  );
  writeFileSync(
    path.join(reportsDir, "selected-episodes.json"),
    JSON.stringify(
      selected.map((e) => ({
        episodeId: e.episodeId,
        marketTicker: e.marketTicker,
        bucket: buckets[e.episodeId],
        openedAtMs: e.openedAtMs,
        closedAtMs: e.closedAtMs,
        executionCount: e.executions.length,
      })),
      null,
      2,
    ),
  );

  const keParquetDir = path.join(ROOT, "kalshi-eye/parquet");
  const keReady =
    existsSync(keParquetDir)
    && readdirSync(keParquetDir).some((f) => f.startsWith("bbo-") && f.endsWith(".parquet"));

  const joins = selected.map((ep) => {
    const pathEvents = ep.marketTicker ? loadBboJsonl(ep.marketTicker) : [];
    const join = joinEpisodeToBboPath(ep, pathEvents);
    // Avoid Math.min(...hugeArray) — BBO paths can be large enough to blow the stack.
    let pathFirstRecvMs: number | null = null;
    for (const event of pathEvents) {
      const ts = event.quote.timestampMs;
      if (pathFirstRecvMs === null || ts < pathFirstRecvMs) pathFirstRecvMs = ts;
    }
    const evaluation = evaluateEpisodePathJoin({
      join,
      keParquetPresent: keReady,
      pathFirstRecvMs,
    });
    return {
      ...join,
      selectionBucket: buckets[ep.episodeId],
      pathStatus: evaluation.pathStatus,
      join_evaluation: evaluation,
    };
  });

  const joinedCount = joins.filter((j) => j.pathStatus === "joined").length;
  const statusCounts = joins.reduce(
    (acc, j) => {
      acc[j.pathStatus] = (acc[j.pathStatus] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );
  const report = {
    study_id: MANUAL_TRADE_HYBRID_PILOT_STUDY_ID,
    window: MANUAL_TRADE_HYBRID_PILOT_WINDOW,
    snapshot_id: snapshotId,
    snapshot_meta_sample: (manifest.pages as unknown[])?.[0] ?? null,
    accounting,
    csv_reconcile: csvReconcile,
    selection: {
      n: selected.length,
      buckets,
      episode_ids: selected.map((e) => e.episodeId),
      window_enforced: true,
    },
    ke_parquet_present: keReady,
    join_initial_validation: {
      n: joins.length,
      joined: joinedCount,
      blocked: joins.filter((j) => j.pathStatus !== "joined").length,
      status_counts: statusCounts,
      // Extract presence alone never yields pass — every selected episode must
      // have genuine fill→quote temporal alignment and adequate path coverage.
      status:
        joinedCount === joins.length && joins.length > 0
          ? "pass"
          : !keReady
          ? "blocked-on-ke-research"
          : "join_alignment_incomplete",
    },
    joins,
    inputs_hash: createHash("sha256")
      .update(JSON.stringify({ snapshotId, episodeIds: episodes.map((e) => e.episodeId) }))
      .digest("hex"),
    next_counterfactual_recommendation:
      "After path joins pass for the 20-episode set, run a bounded post-entry exit experiment: "
      + "for each episode, measure first time the side-aligned executable bid reaches "
      + "entry_price ± {+5¢,+10¢} with displayed size ≥ remaining qty, using change-BBO "
      + "(not 1s snaps), reporting hit rate and time-to-hit only — no strategy P&L search.",
  };

  // Cohort coverage diagnostics (no path required)
  const cohort = {
    total_episodes: episodes.length,
    by_direction: {
      long: episodes.filter((e) => e.direction === "long").length,
      short: episodes.filter((e) => e.direction === "short").length,
    },
    multi_fill: episodes.filter((e) => e.executions.length > 2).length,
    settlement: accounting.settlement,
    mapped_tickers: new Set(
      episodes.map((e) => e.marketTicker).filter(Boolean),
    ).size,
  };
  (report as Record<string, unknown>).cohort_coverage = cohort;

  const outPath = path.join(reportsDir, "pilot-join-report.json");
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  // Public-safe summary without fill-level personal detail for stdout
  console.log(
    JSON.stringify(
      {
        study_id: report.study_id,
        snapshot_id: snapshotId,
        accounting,
        csv_reconcile_status: (csvReconcile as { status?: string }).status,
        join_status: report.join_initial_validation,
        cohort,
        report_path: outPath,
      },
      null,
      2,
    ),
  );
}

main();
