/**
 * Fail-closed validation for TradesViz REST snapshot pages.
 * Incomplete or non-200 pages must not publish LATEST.
 */

export type TradesVizPagination = {
  has_more?: boolean | null;
  next_cursor?: string | null;
};

export type TradesVizHttpPage = {
  httpStatus: number;
  body: {
    data?: unknown;
    pagination?: TradesVizPagination | null;
    meta?: unknown;
  };
};

export class TradesVizSnapshotError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "TradesVizSnapshotError";
    this.code = code;
  }
}

export function assertHttpOk(
  page: Pick<TradesVizHttpPage, "httpStatus">,
  context: string,
): void {
  if (page.httpStatus !== 200) {
    throw new TradesVizSnapshotError(
      "http_not_ok",
      `${context}: expected HTTP 200, received ${page.httpStatus}`,
    );
  }
}

export function readPageData(page: TradesVizHttpPage, context: string): unknown[] {
  assertHttpOk(page, context);
  const data = page.body.data;
  if (!Array.isArray(data)) {
    throw new TradesVizSnapshotError(
      "malformed_data",
      `${context}: response data must be an array`,
    );
  }
  return data;
}

export function readPagination(
  page: TradesVizHttpPage,
): { hasMore: boolean; nextCursor: string | null } {
  const pagination = page.body.pagination ?? null;
  if (pagination == null) {
    return { hasMore: false, nextCursor: null };
  }
  const hasMore = pagination.has_more === true;
  const nextCursor =
    typeof pagination.next_cursor === "string" && pagination.next_cursor.trim().length > 0
      ? pagination.next_cursor
      : null;
  if (hasMore && nextCursor == null) {
    throw new TradesVizSnapshotError(
      "pagination_incomplete",
      "pagination.has_more is true but next_cursor is missing",
    );
  }
  return { hasMore, nextCursor };
}

export type ExecutionFetchPage = {
  httpStatus: number;
  body: {
    data?: unknown;
    pagination?: TradesVizPagination | null;
  };
};

/**
 * Accumulate all execution pages for one trade_ref.
 * Fail closed on non-200, malformed data, or truncated pagination.
 */
export function accumulateExecutionPages(
  pages: readonly ExecutionFetchPage[],
): unknown[] {
  if (pages.length === 0) {
    throw new TradesVizSnapshotError(
      "executions_missing",
      "execution fetch produced zero pages",
    );
  }
  const out: unknown[] = [];
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]!;
    const rows = readPageData(page, `executions page ${index + 1}`);
    out.push(...rows);
    const { hasMore } = readPagination(page);
    const isLast = index === pages.length - 1;
    if (hasMore && isLast) {
      throw new TradesVizSnapshotError(
        "executions_truncated",
        "execution pagination ended while has_more=true",
      );
    }
    if (!hasMore && !isLast) {
      throw new TradesVizSnapshotError(
        "executions_pagination_inconsistent",
        "execution page reported has_more=false before the final fetched page",
      );
    }
  }
  return out;
}

export type SnapshotPublishDecision =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Publish LATEST only when the snapshot completed without warnings and every
 * BTC15M trade has a non-empty execution list (or an explicit empty-allowed mark).
 */
export function decidePublishLatest(input: {
  tradePageFailures: number;
  executionFailures: number;
  btc15mTradeCount: number;
  executionIndex: readonly { trade_id: string; n_executions: number }[];
  allowEmptyExecutions?: boolean;
}): SnapshotPublishDecision {
  if (input.tradePageFailures > 0) {
    return { ok: false, reason: "trade page HTTP/pagination failure" };
  }
  if (input.executionFailures > 0) {
    return { ok: false, reason: "execution fetch failure or truncated pagination" };
  }
  if (input.executionIndex.length !== input.btc15mTradeCount) {
    return {
      ok: false,
      reason: `execution index size ${input.executionIndex.length} != btc15m trade count ${input.btc15mTradeCount}`,
    };
  }
  if (!input.allowEmptyExecutions) {
    const empty = input.executionIndex.filter((row) => row.n_executions <= 0);
    if (empty.length > 0) {
      return {
        ok: false,
        reason: `${empty.length} BTC15M trade(s) have zero executions`,
      };
    }
  }
  return { ok: true };
}

export type LocalTradesVizConfig = {
  accountId: string;
  sortTimeStart?: string;
  sortTimeEnd?: string;
};

export function loadLocalTradesVizConfig(raw: unknown): LocalTradesVizConfig {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TradesVizSnapshotError(
      "config_invalid",
      "local TradesViz config must be a JSON object",
    );
  }
  const record = raw as Record<string, unknown>;
  const accountId =
    typeof record.accountId === "string"
      ? record.accountId.trim()
      : typeof record.account_id === "string"
        ? record.account_id.trim()
        : "";
  if (!accountId) {
    throw new TradesVizSnapshotError(
      "config_missing_account",
      "local config requires accountId (journal account identifier)",
    );
  }
  return {
    accountId,
    sortTimeStart:
      typeof record.sortTimeStart === "string"
        ? record.sortTimeStart
        : typeof record.sort_time_start === "string"
          ? record.sort_time_start
          : undefined,
    sortTimeEnd:
      typeof record.sortTimeEnd === "string"
        ? record.sortTimeEnd
        : typeof record.sort_time_end === "string"
          ? record.sort_time_end
          : undefined,
  };
}
