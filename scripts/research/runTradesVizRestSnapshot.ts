/**
 * Deterministic read-only TradesViz REST snapshotter for the manual-trade hybrid pilot.
 *
 * Usage:
 *   TRADESVIZ_API_KEY=… npx tsx scripts/research/runTradesVizRestSnapshot.ts
 *
 * Account id comes from local config (never hardcoded):
 *   data/local-private/manual-trade-hybrid-pilot/tradesviz/local-config.json
 *   or TRADESVIZ_ACCOUNT_ID / TRADESVIZ_LOCAL_CONFIG
 *
 * Writes under data/local-private/manual-trade-hybrid-pilot/tradesviz/ (gitignored).
 * Publishes LATEST only after successful fail-closed validation.
 * Does not use TradesViz MCP. Does not mutate the journal.
 */
import { createHash } from "node:crypto";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import path from "node:path";
import {
  accumulateExecutionPages,
  decidePublishLatest,
  loadLocalTradesVizConfig,
  readPageData,
  readPagination,
  TradesVizSnapshotError,
  type LocalTradesVizConfig,
} from "@/lib/data/research/manualTradeHybridPilot/tradesVizSnapshotGate";
import { MANUAL_TRADE_HYBRID_PILOT_WINDOW } from "@/lib/data/research/manualTradeHybridPilot/types";

const OUT_ROOT = path.join(
  process.cwd(),
  "data/local-private/manual-trade-hybrid-pilot/tradesviz",
);

const DEFAULT_SORT_START = "2026-12-05T12:00:00Z";
const DEFAULT_SORT_END = "2026-12-12T12:00:00Z";

type Json = Record<string, unknown>;

export function resolveLocalTradesVizConfig(opts?: {
  env?: NodeJS.ProcessEnv;
  root?: string;
}): LocalTradesVizConfig {
  const env = opts?.env ?? process.env;
  const root = opts?.root ?? OUT_ROOT;
  const envAccount = env.TRADESVIZ_ACCOUNT_ID?.trim();
  const configPath =
    env.TRADESVIZ_LOCAL_CONFIG?.trim()
    || path.join(root, "local-config.json");

  if (existsSync(configPath)) {
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as unknown;
    const loaded = loadLocalTradesVizConfig(raw);
    return {
      accountId: envAccount || loaded.accountId,
      sortTimeStart: loaded.sortTimeStart ?? DEFAULT_SORT_START,
      sortTimeEnd: loaded.sortTimeEnd ?? DEFAULT_SORT_END,
    };
  }
  if (envAccount) {
    return {
      accountId: envAccount,
      sortTimeStart: DEFAULT_SORT_START,
      sortTimeEnd: DEFAULT_SORT_END,
    };
  }
  throw new TradesVizSnapshotError(
    "config_missing",
    `Missing TradesViz account config. Create ${path.join(root, "local-config.json")} `
      + `with {"accountId":"…"} or set TRADESVIZ_ACCOUNT_ID.`,
  );
}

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

async function fetchAllTradePages(input: {
  accountId: string;
  sortStart: string;
  sortEnd: string;
  key: string;
  snapDir: string;
  manifest: Json;
}): Promise<{ trades: Json[]; tradePageFailures: number }> {
  const trades: Json[] = [];
  let cursor: string | undefined;
  let page = 0;
  let tradePageFailures = 0;
  for (;;) {
    page += 1;
    const params: Record<string, string | string[]> = {
      account_ids: [input.accountId],
      page_size: "100",
      sort_time_start: input.sortStart,
      sort_time_end: input.sortEnd,
    };
    if (cursor) params.cursor = cursor;
    const rec = await apiGet("/api/v2/trades", params, input.key);
    const file = `trades-page-${String(page).padStart(4, "0")}.json`;
    writeFileSync(path.join(input.snapDir, file), JSON.stringify(rec, null, 2));
    (input.manifest.pages as Json[]).push({
      kind: "trades",
      page,
      file,
      http_status: rec.httpStatus,
      sha256: rec.contentSha256,
      meta: (rec.body as Json).meta ?? null,
      pagination: (rec.body as Json).pagination ?? null,
    });
    try {
      const data = readPageData(rec, `trades page ${page}`) as Json[];
      trades.push(...data);
      const { hasMore, nextCursor } = readPagination(rec);
      if (!hasMore) break;
      if (!nextCursor) {
        throw new TradesVizSnapshotError(
          "pagination_incomplete",
          `trades page ${page}: has_more without next_cursor`,
        );
      }
      cursor = nextCursor;
    } catch (err) {
      tradePageFailures += 1;
      (input.manifest.warnings as Json[]).push({
        trades_page: page,
        error: err instanceof Error ? err.message : String(err),
        body: rec.body,
      });
      break;
    }
  }
  return { trades, tradePageFailures };
}

async function fetchExecutionsForTrade(input: {
  accountId: string;
  tradeRef: string;
  tradeId: string;
  symbol: unknown;
  key: string;
  snapDir: string;
}): Promise<{
  payload: Json;
  nExecutions: number;
  failure: boolean;
  failureReason: string | null;
}> {
  const pages: Awaited<ReturnType<typeof apiGet>>[] = [];
  let cursor: string | undefined;
  let failure = false;
  let failureReason: string | null = null;
  let executions: unknown[] = [];
  try {
    for (;;) {
      const params: Record<string, string | string[]> = {
        account_id: input.accountId,
        trade_ref: input.tradeRef,
        page_size: "100",
      };
      if (cursor) params.cursor = cursor;
      const rec = await apiGet("/api/v2/executions", params, input.key);
      pages.push(rec);
      const { hasMore, nextCursor } = readPagination(rec);
      if (!hasMore) break;
      if (!nextCursor) {
        throw new TradesVizSnapshotError(
          "pagination_incomplete",
          `executions for ${input.tradeId}: has_more without next_cursor`,
        );
      }
      cursor = nextCursor;
    }
    executions = accumulateExecutionPages(pages);
  } catch (err) {
    failure = true;
    failureReason = err instanceof Error ? err.message : String(err);
    // Keep raw pages for forensics; do not treat as a valid execution list.
    if (pages.length > 0) {
      try {
        executions = ((pages[0]!.body as Json).data as unknown[]) ?? [];
      } catch {
        executions = [];
      }
    }
  }

  const payload = {
    trade_id: input.tradeId,
    trade_ref: input.tradeRef,
    symbol: input.symbol,
    pages,
    executions: failure ? [] : executions,
    executions_content_sha256: createHash("sha256")
      .update(JSON.stringify(failure ? [] : executions))
      .digest("hex"),
    fetch_ok: !failure,
    failure_reason: failureReason,
  };
  return {
    payload,
    nExecutions: failure ? 0 : executions.length,
    failure,
    failureReason,
  };
}

async function main(): Promise<void> {
  const key = process.env.TRADESVIZ_API_KEY?.trim();
  if (!key) {
    console.error("TRADESVIZ_API_KEY is required");
    process.exit(1);
  }

  const config = resolveLocalTradesVizConfig();
  const sortStart = config.sortTimeStart ?? DEFAULT_SORT_START;
  const sortEnd = config.sortTimeEnd ?? DEFAULT_SORT_END;

  const snapshotId = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const snapDir = path.join(OUT_ROOT, `snapshot-${snapshotId}`);
  mkdirSync(snapDir, { recursive: true });

  const manifest: Json = {
    snapshot_id: snapshotId,
    account_id: config.accountId,
    identity_scope: "tradesviz_journal_account_snapshot",
    sort_time_start: sortStart,
    sort_time_end: sortEnd,
    pilot_window: MANUAL_TRADE_HYBRID_PILOT_WINDOW,
    pages: [] as Json[],
    warnings: [] as Json[],
    meta_semantics: {
      test_only:
        "OpenAPI const true on all responses — not a sandbox-account indicator",
      data_source_enum: ["configured_database", "capability_functions"],
      trade_refs: "const not_permanent",
    },
  };

  const { trades, tradePageFailures } = await fetchAllTradePages({
    accountId: config.accountId,
    sortStart,
    sortEnd,
    key,
    snapDir,
    manifest,
  });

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
  let executionFailures = 0;
  for (const t of btc) {
    const tradeRef = String(t.trade_ref);
    const tradeId = String(t.trade_id);
    const result = await fetchExecutionsForTrade({
      accountId: config.accountId,
      tradeRef,
      tradeId,
      symbol: t.symbol,
      key,
      snapDir,
    });
    if (result.failure) {
      executionFailures += 1;
      (manifest.warnings as Json[]).push({
        executions_trade_id: tradeId,
        error: result.failureReason,
      });
    }
    const file = `executions-${tradeId}.json`;
    writeFileSync(path.join(snapDir, file), JSON.stringify(result.payload, null, 2));
    execIndex.push({
      trade_id: tradeId,
      symbol: t.symbol,
      n_executions: result.nExecutions,
      file,
      executions_content_sha256: (result.payload as { executions_content_sha256: string })
        .executions_content_sha256,
      fetch_ok: !result.failure,
      request_id:
        result.payload.pages
        && Array.isArray(result.payload.pages)
        && result.payload.pages[0]
          ? (((result.payload.pages[0] as { body?: Json }).body?.meta as Json | undefined)
            ?.request_id ?? null)
          : null,
    });
  }

  const publish = decidePublishLatest({
    tradePageFailures,
    executionFailures,
    btc15mTradeCount: btc.length,
    executionIndex: execIndex.map((row) => ({
      trade_id: String(row.trade_id),
      n_executions: Number(row.n_executions),
    })),
  });

  manifest.btc15m_trades = btc.length;
  manifest.execution_index = execIndex;
  manifest.trade_page_failures = tradePageFailures;
  manifest.execution_failures = executionFailures;
  manifest.publish_latest = publish;
  manifest.completed_at = new Date().toISOString();
  writeFileSync(path.join(snapDir, "MANIFEST.json"), JSON.stringify(manifest, null, 2));

  if (publish.ok) {
    writeFileSync(path.join(OUT_ROOT, "LATEST"), `${snapshotId}\n`);
    console.log(
      `Wrote snapshot ${snapshotId} with ${btc.length} BTC15M trades → ${snapDir} (LATEST published)`,
    );
  } else {
    console.error(
      `Snapshot ${snapshotId} written under ${snapDir} but LATEST was NOT published: ${publish.reason}`,
    );
    process.exitCode = 2;
  }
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
