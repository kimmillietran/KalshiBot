import type { AdaptedBboEvent } from "./kalshiEyeBboAdapter";
import { asOfQuote, KALSHI_EYE_CLOCK_NOTE } from "./kalshiEyeBboAdapter";
import type { ExecutionEvent, PositionEpisode } from "./types";

export type FillPathAlignNote =
  | "no_path"
  | "before_first_quote"
  | "asof_ok"
  | "asof_fail_closed";

export type FillPathAlign = {
  executionId: string;
  executedAtMs: number;
  side: "buy" | "sell";
  quantity: number;
  actualPrice: number;
  asOfRecvMs: number | null;
  displayedBid: number | null;
  displayedAsk: number | null;
  displayedBidSize: number | null;
  displayedAskSize: number | null;
  bidSizeKnown: boolean | null;
  askSizeKnown: boolean | null;
  priceVsBidCents: number | null;
  priceVsAskCents: number | null;
  bookFailClosed: boolean | null;
  venueLagMs: number | null;
  note: FillPathAlignNote;
};

export type EpisodePathJoin = {
  episodeId: string;
  marketTicker: string | null;
  direction: PositionEpisode["direction"];
  entryQty: number;
  exitQty: number;
  residualInventory: number;
  reportedNetPnl: number | null;
  accountingNetPnl: number | null;
  reportedFees: number;
  pathAvailable: boolean;
  pathEventCount: number;
  continuationAfterExit: boolean | null;
  fills: FillPathAlign[];
  clockNote: typeof KALSHI_EYE_CLOCK_NOTE.limitation;
  disclaimer: string;
};

/** Join outcome for pilot validation — extract presence alone is never enough. */
export type EpisodePathJoinStatus =
  | "joined"
  | "extract_missing"
  | "fills_unaligned"
  | "inadequate_coverage"
  | "blocked-on-ke-research-or-extract";

export type EpisodePathJoinEvaluation = {
  pathStatus: EpisodePathJoinStatus;
  temporallyAlignedFillCount: number;
  unalignedFillCount: number;
  asofOkFillCount: number;
  failClosedFillCount: number;
  pathCoversFirstFill: boolean;
  reason: string;
};

const DISCLAIMER =
  "Actual fills are observed journal records. Historical displayed quotes are not proof "
  + "that alternative fills would have occurred at those prices or sizes.";

export function joinEpisodeToBboPath(
  episode: PositionEpisode,
  path: readonly AdaptedBboEvent[],
): EpisodePathJoin {
  const fills: FillPathAlign[] = episode.executions.map((e) => alignFill(e, path));
  const lastExitMs = episode.closedAtMs
    ?? (episode.executions.length
      ? episode.executions[episode.executions.length - 1]!.executedAtMs
      : null);
  let continuationAfterExit: boolean | null = null;
  if (lastExitMs !== null && path.length > 0) {
    continuationAfterExit = path.some((p) => p.quote.timestampMs > lastExitMs);
  }
  return {
    episodeId: episode.episodeId,
    marketTicker: episode.marketTicker,
    direction: episode.direction,
    entryQty: episode.entryQty,
    exitQty: episode.exitQty,
    residualInventory: episode.residualInventory,
    reportedNetPnl: episode.reportedNetPnl,
    accountingNetPnl: episode.accountingNetPnl,
    reportedFees: episode.reportedFees,
    pathAvailable: path.length > 0,
    pathEventCount: path.length,
    continuationAfterExit,
    fills,
    clockNote: KALSHI_EYE_CLOCK_NOTE.limitation,
    disclaimer: DISCLAIMER,
  };
}

function alignFill(
  e: ExecutionEvent,
  path: readonly AdaptedBboEvent[],
): FillPathAlign {
  if (path.length === 0) {
    return {
      executionId: e.executionId,
      executedAtMs: e.executedAtMs,
      side: e.side,
      quantity: e.quantity,
      actualPrice: e.nativePrice,
      asOfRecvMs: null,
      displayedBid: null,
      displayedAsk: null,
      displayedBidSize: null,
      displayedAskSize: null,
      bidSizeKnown: null,
      askSizeKnown: null,
      priceVsBidCents: null,
      priceVsAskCents: null,
      bookFailClosed: null,
      venueLagMs: null,
      note: "no_path",
    };
  }
  const hit = asOfQuote(path, e.executedAtMs);
  if (!hit) {
    return {
      executionId: e.executionId,
      executedAtMs: e.executedAtMs,
      side: e.side,
      quantity: e.quantity,
      actualPrice: e.nativePrice,
      asOfRecvMs: null,
      displayedBid: null,
      displayedAsk: null,
      displayedBidSize: null,
      displayedAskSize: null,
      bidSizeKnown: null,
      askSizeKnown: null,
      priceVsBidCents: null,
      priceVsAskCents: null,
      bookFailClosed: null,
      venueLagMs: null,
      note: "before_first_quote",
    };
  }
  const bid = hit.quote.yesBidCents / 100;
  const ask = hit.quote.yesAskCents / 100;
  const venueLagMs =
    hit.quote.exchangeTimestampMs !== null
      ? hit.quote.adapterTimestampMs - hit.quote.exchangeTimestampMs
      : null;
  return {
    executionId: e.executionId,
    executedAtMs: e.executedAtMs,
    side: e.side,
    quantity: e.quantity,
    actualPrice: e.nativePrice,
    asOfRecvMs: hit.quote.timestampMs,
    displayedBid: bid,
    displayedAsk: ask,
    displayedBidSize: hit.bidSizeKnown ? hit.quote.yesBidSize : null,
    displayedAskSize: hit.askSizeKnown ? hit.quote.yesAskSize : null,
    bidSizeKnown: hit.bidSizeKnown,
    askSizeKnown: hit.askSizeKnown,
    priceVsBidCents: Math.round(e.nativePrice * 100) - hit.quote.yesBidCents,
    priceVsAskCents: Math.round(e.nativePrice * 100) - hit.quote.yesAskCents,
    bookFailClosed: hit.quote.failClosed,
    venueLagMs,
    note: hit.quote.failClosed ? "asof_fail_closed" : "asof_ok",
  };
}

/**
 * Join success requires genuine fill→path temporal alignment and coverage.
 * Extract presence alone never yields `joined`.
 */
export function evaluateEpisodePathJoin(input: {
  join: EpisodePathJoin;
  keParquetPresent: boolean;
  pathFirstRecvMs: number | null;
}): EpisodePathJoinEvaluation {
  if (!input.keParquetPresent) {
    return {
      pathStatus: "blocked-on-ke-research-or-extract",
      temporallyAlignedFillCount: 0,
      unalignedFillCount: input.join.fills.length,
      asofOkFillCount: 0,
      failClosedFillCount: 0,
      pathCoversFirstFill: false,
      reason: "Kalshi Eye parquet/extract not ready",
    };
  }
  if (!input.join.pathAvailable || input.join.pathEventCount <= 0) {
    return {
      pathStatus: "extract_missing",
      temporallyAlignedFillCount: 0,
      unalignedFillCount: input.join.fills.length,
      asofOkFillCount: 0,
      failClosedFillCount: 0,
      pathCoversFirstFill: false,
      reason: "BBO extract missing or empty for ticker",
    };
  }

  const asofOkFillCount = input.join.fills.filter((f) => f.note === "asof_ok").length;
  const failClosedFillCount = input.join.fills.filter((f) => f.note === "asof_fail_closed").length;
  const temporallyAlignedFillCount = asofOkFillCount + failClosedFillCount;
  const unalignedFillCount = input.join.fills.length - temporallyAlignedFillCount;

  const firstFillMs =
    input.join.fills.length > 0
      ? Math.min(...input.join.fills.map((f) => f.executedAtMs))
      : null;
  const pathCoversFirstFill =
    firstFillMs !== null
    && input.pathFirstRecvMs !== null
    && input.pathFirstRecvMs <= firstFillMs;

  if (unalignedFillCount > 0) {
    return {
      pathStatus: "fills_unaligned",
      temporallyAlignedFillCount,
      unalignedFillCount,
      asofOkFillCount,
      failClosedFillCount,
      pathCoversFirstFill,
      reason: `${unalignedFillCount} fill(s) lack as-of path alignment (before_first_quote/no_path)`,
    };
  }

  // Change-by-change BBO only emits a row when the book changes, so one earlier
  // quote can correctly cover several later fills. Coverage is temporal
  // (path starts at/before first fill + every fill as-of aligned), not row-count.
  if (!pathCoversFirstFill) {
    return {
      pathStatus: "inadequate_coverage",
      temporallyAlignedFillCount,
      unalignedFillCount,
      asofOkFillCount,
      failClosedFillCount,
      pathCoversFirstFill,
      reason: "path does not cover the episode fill span (first quote after first fill)",
    };
  }

  if (asofOkFillCount < 1) {
    return {
      pathStatus: "inadequate_coverage",
      temporallyAlignedFillCount,
      unalignedFillCount,
      asofOkFillCount,
      failClosedFillCount,
      pathCoversFirstFill,
      reason: "all aligned fills are fail-closed books; no usable asof_ok quote",
    };
  }

  return {
    pathStatus: "joined",
    temporallyAlignedFillCount,
    unalignedFillCount,
    asofOkFillCount,
    failClosedFillCount,
    pathCoversFirstFill,
    reason: "all fills temporally aligned with usable asof_ok coverage",
  };
}
