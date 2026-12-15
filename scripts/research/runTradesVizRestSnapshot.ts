/**
 * Deterministic read-only TradesViz REST snapshotter for the manual-trade hybrid pilot.
 *
 * Usage:
 *   TRADESVIZ_API_KEY=… npx tsx scripts/research/runTradesVizRestSnapshot.ts
 *
 * Writes under data/local-private/manual-trade-hybrid-pilot/tradesviz/ (gitignored).
 * Does not use TradesViz MCP. Does not mutate the journal.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

const ACCOUNT_ID = "8a0720ab-87fd-4fec-9b9f-0b6fa4cc35dc";
const SORT_START = "2026-12-05T12:00:00Z";
const SORT_END = "2026-12-12T12:00:00Z";
const OUT_ROOT = path.join(
  process.cwd(),
  "data/local-private/manual-trade-hybrid-pilot/tradesviz",
);

type Json = Record<string, unknown>;

async function apiGet(
  apiPath: string,
  params: Record<string, string | string[]>,
  key: string,
): Promise<{
  httpStatus: number;
  pulledAt: string;
  contentSha256: string;
  byteLength: number;
  body: Json;
}> {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) v.forEach((item) => usp.append(k, item));
    else usp.set(k, v);
  }
  const url = `https://www.tradesviz.com${apiPath}?${usp.toString()}`;
  const pulledAt = new Date().toISOString();
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": "KalshiBot-manual-trade-hybrid-pilot/0.1",
    },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  const contentSha256 = createHash("sha256").update(buf).digest("hex");
  const body = JSON.parse(buf.toString("utf8")) as Json;
  return {
    httpStatus: res.status,
    pulledAt,
    contentSha256,
    byteLength: buf.byteLength,
    body,
  };
}

async function main(): Promise<void> {
  const key = process.env.TRADESVIZ_API_KEY?.trim();
  if (!key) {
    console.error("TRADESVIZ_API_KEY is required");
    process.exit(1);
  }
  const snapshotId = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const snapDir = path.join(OUT_ROOT, `snapshot-${snapshotId}`);
  mkdirSync(snapDir, { recursive: true });

  const manifest: Json = {
    snapshot_id: snapshotId,
    account_id: ACCOUNT_ID,
    identity_scope: "tradesviz_journal_account_snapshot",
    sort_time_start: SORT_START,
    sort_time_end: SORT_END,
    pages: [] as Json[],
    warnings: [] as Json[],
    meta_semantics: {
      test_only:
        "OpenAPI const true on all responses — not a sandbox-account indicator",
      data_source_enum: ["configured_database", "capability_functions"],
      trade_refs: "const not_permanent",
    },
  };

  const trades: Json[] = [];
  let cursor: string | undefined;
  let page = 0;
  for (;;) {
    page += 1;
    const params: Record<string, string | string[]> = {
      account_ids: [ACCOUNT_ID],
      page_size: "100",
      sort_time_start: SORT_START,
      sort_time_end: SORT_END,
    };
    if (cursor) params.cursor = cursor;
    const rec = await apiGet("/api/v2/trades", params, key);
    const file = `trades-page-${String(page).padStart(4, "0")}.json`;
    writeFileSync(path.join(snapDir, file), JSON.stringify(rec, null, 2));
    (manifest.pages as Json[]).push({
      kind: "trades",
      page,
      file,
      http_status: rec.httpStatus,
      sha256: rec.contentSha256,
      meta: (rec.body as Json).meta ?? null,
      pagination: (rec.body as Json).pagination ?? null,
    });
    if (rec.httpStatus !== 200) {
      (manifest.warnings as Json[]).push({ trades_page: page, body: rec.body });
      break;
    }
    const data = ((rec.body as Json).data as Json[]) ?? [];
    trades.push(...data);
    const pag = (rec.body as Json).pagination as Json | undefined;
    if (!pag?.has_more) break;
    cursor = pag.next_cursor as string | undefined;
    if (!cursor) break;
  }

  const btc = trades.filter((t) => String(t.symbol ?? "").startsWith("BTC15M"));
  writeFileSync(
    path.join(snapDir, "btc15m-trades.json"),
    JSON.stringify(
      {
        trades: btc,
        content_sha256: createHash("sha256")
          .update(JSON.stringify(btc))
          .digest("hex"),
      },
      null,
      2,
    ),
  );

  const execIndex: Json[] = [];
  for (const t of btc) {
    const tradeRef = String(t.trade_ref);
    const tradeId = String(t.trade_id);
    const rec = await apiGet(
      "/api/v2/executions",
      { account_id: ACCOUNT_ID, trade_ref: tradeRef, page_size: "100" },
      key,
    );
    const executions = ((rec.body as Json).data as Json[]) ?? [];
    const payload = {
      trade_id: tradeId,
      trade_ref: tradeRef,
      symbol: t.symbol,
      pages: [rec],
      executions,
      executions_content_sha256: createHash("sha256")
        .update(JSON.stringify(executions))
        .digest("hex"),
    };
    const file = `executions-${tradeId}.json`;
    writeFileSync(path.join(snapDir, file), JSON.stringify(payload, null, 2));
    execIndex.push({
      trade_id: tradeId,
      symbol: t.symbol,
      n_executions: executions.length,
      file,
      executions_content_sha256: payload.executions_content_sha256,
      request_id: ((rec.body as Json).meta as Json | undefined)?.request_id ?? null,
    });
  }

  manifest.btc15m_trades = btc.length;
  manifest.execution_index = execIndex;
  manifest.completed_at = new Date().toISOString();
  writeFileSync(path.join(snapDir, "MANIFEST.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(path.join(OUT_ROOT, "LATEST"), `${snapshotId}\n`);
  console.log(`Wrote snapshot ${snapshotId} with ${btc.length} BTC15M trades → ${snapDir}`);
}

// Allow importing helpers in tests without running.
if (process.argv[1] && process.argv[1].endsWith("runTradesVizRestSnapshot.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

export function readLatestSnapshotId(root = OUT_ROOT): string | null {
  const p = path.join(root, "LATEST");
  if (!existsSync(p)) return null;
  return readFileSync(p, "utf8").trim() || null;
}
