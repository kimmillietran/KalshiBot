/**
 * Provider-neutral execution + episode types for the manual-trade hybrid pilot.
 * TradesViz journal IDs are scoped to account + snapshot — not Kalshi broker fill IDs.
 */

export const MANUAL_TRADE_HYBRID_PILOT_STUDY_ID =
  "manual-trade-hybrid-pilot-v0" as const;

export const MANUAL_TRADE_HYBRID_PILOT_WINDOW = {
  startInclusiveUtc: "2026-12-06T00:00:00.000Z",
  endExclusiveUtc: "2026-12-12T00:00:00.000Z",
} as const;

/** Observed fee from journal vs estimated taker formula vs unknown zero. */
export type FeeSource = "observed" | "estimated_taker" | "unknown_zero";

export type InventorySide = "long" | "short" | "flat";

export type ExecutionEvent = {
  /** Provider-scoped fill identity (e.g. TradesViz execution_id). */
  executionId: string;
  /** Parent episode/trade identity when the provider supplies one. */
  episodeId: string | null;
  provider: "tradesviz" | "synthetic";
  accountId: string | null;
  snapshotId: string | null;
  /** Opaque provider refs — not durable across rebuilds. */
  executionRef: string | null;
  tradeRef: string | null;
  symbolRaw: string;
  underlyingRaw: string | null;
  /** Mapped Kalshi ticker when symbol map succeeds. */
  marketTicker: string | null;
  symbolMapStatus: "mapped" | "unmapped" | "est_suffix" | "invalid";
  /** UTC ms at original reported precision (truncated to ms). */
  executedAtMs: number;
  executedAtRaw: string;
  /** Buy/sell of YES-priced inventory. */
  side: "buy" | "sell";
  quantity: number;
  nativePrice: number;
  /** Signed YES inventory delta: buy +, sell −. */
  signedQty: number;
  fees: number;
  commission: number;
  feeSource: FeeSource;
  isSettlementLike: boolean;
  assetType: string | null;
  nativeCurrency: string | null;
};

export type EpisodeAccountingFlag =
  | "qty_conservation_ok"
  | "qty_conservation_fail"
  | "cashflow_pnl_ok"
  | "cashflow_pnl_mismatch"
  | "same_timestamp_multi_fill"
  | "unresolved_inventory"
  | "settlement_close"
  | "scale_in_out"
  | "reentry_after_flat_sibling"
  | "symbol_unmapped";

export type PositionEpisode = {
  episodeId: string;
  provider: "tradesviz" | "synthetic";
  accountId: string | null;
  snapshotId: string | null;
  symbolRaw: string;
  marketTicker: string | null;
  /** Journal long/short when provided; else inferred from first fill. */
  direction: InventorySide;
  openedAtMs: number;
  closedAtMs: number | null;
  executions: readonly ExecutionEvent[];
  entryQty: number;
  exitQty: number;
  /** Ending signed inventory (0 when flat). */
  residualInventory: number;
  reportedFees: number;
  reportedCommission: number;
  reportedNetPnl: number | null;
  accountingNetPnl: number | null;
  flags: readonly EpisodeAccountingFlag[];
};

export type TradesVizMetaSemantics = {
  testOnlyConstTrue: boolean;
  dataSource: string | null;
  consistency: string | null;
  tradeRefsPolicy: string | null;
  interpretation: string;
};

export type QuoteClockNote = {
  recvClock: "ts_recv";
  venueClock: "ts_venue";
  decisionDefault: "ts_recv";
  limitation: string;
};
