import type { AdaptedBboEvent } from "./kalshiEyeBboAdapter";
import { asOfQuote, KALSHI_EYE_CLOCK_NOTE } from "./kalshiEyeBboAdapter";
import type { ExecutionEvent, PositionEpisode } from "./types";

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
  priceVsBidCents: number | null;
  priceVsAskCents: number | null;
  bookFailClosed: boolean | null;
  note: string;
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
      priceVsBidCents: null,
      priceVsAskCents: null,
      bookFailClosed: null,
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
      priceVsBidCents: null,
      priceVsAskCents: null,
      bookFailClosed: null,
      note: "before_first_quote",
    };
  }
  const bid = hit.quote.yesBidCents / 100;
  const ask = hit.quote.yesAskCents / 100;
  return {
    executionId: e.executionId,
    executedAtMs: e.executedAtMs,
    side: e.side,
    quantity: e.quantity,
    actualPrice: e.nativePrice,
    asOfRecvMs: hit.quote.timestampMs,
    displayedBid: bid,
    displayedAsk: ask,
    displayedBidSize: hit.quote.yesBidSize,
    displayedAskSize: hit.quote.yesAskSize,
    priceVsBidCents: Math.round(e.nativePrice * 100) - hit.quote.yesBidCents,
    priceVsAskCents: Math.round(e.nativePrice * 100) - hit.quote.yesAskCents,
    bookFailClosed: hit.quote.failClosed,
    note: hit.quote.failClosed ? "asof_fail_closed" : "asof_ok",
  };
}
