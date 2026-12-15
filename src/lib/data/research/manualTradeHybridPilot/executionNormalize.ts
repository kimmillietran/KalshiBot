import { mapBtc15mSymbol } from "./symbolMap";
import type {
  EpisodeAccountingFlag,
  ExecutionEvent,
  FeeSource,
  InventorySide,
  PositionEpisode,
} from "./types";

const EPS = 1e-9;

export type TradesVizExecutionRecord = {
  execution_id: string;
  execution_ref?: string | null;
  execution_uid?: string | null;
  trade_id: string;
  trade_ref?: string | null;
  trade_uid?: string | null;
  account_id?: string | null;
  symbol: string;
  underlying?: string | null;
  side: string;
  quantity: string | number;
  native_price: string | number;
  base_price?: string | number | null;
  base_fees?: string | number | null;
  base_commission?: string | number | null;
  executed_at: string;
  asset_type?: string | null;
  native_currency?: string | null;
  is_simulated?: boolean | null;
};

export type TradesVizTradeRecord = {
  trade_id: string;
  trade_ref?: string | null;
  account_id?: string | null;
  symbol: string;
  underlying?: string | null;
  side?: string | null;
  opened_at: string;
  closed_at?: string | null;
  base_net_pnl?: string | number | null;
  base_fees?: string | number | null;
  base_commission?: string | number | null;
  total_quantity?: string | number | null;
  status?: string | null;
  asset_type?: string | null;
  native_currency?: string | null;
  extra_data?: Record<string, unknown> | null;
};

function num(v: string | number | null | undefined): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseMs(iso: string): number {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) {
    throw new Error(`Invalid timestamp: ${iso}`);
  }
  return t;
}

export function classifyFeeSource(fees: number, isSettlementLike: boolean): FeeSource {
  if (fees > EPS) return "observed";
  if (isSettlementLike) return "unknown_zero";
  // Zero fees on a non-settlement fill: do not infer maker.
  return "unknown_zero";
}

/**
 * Declared pilot rule for Kalshi-style binary event contracts:
 * settlement prices are exactly 0 or 1 (USD YES). Mid-session fills at those
 * exact prices are rare; this pilot treats them as settlement-like so winning
 * closes at 1 are not dropped from the settlement bucket.
 */
export function isBinaryEventSettlementPrice(nativePrice: number): boolean {
  return Math.abs(nativePrice) < EPS || Math.abs(nativePrice - 1) < EPS;
}

export function toExecutionEvent(
  raw: TradesVizExecutionRecord,
  opts: { snapshotId: string | null },
): ExecutionEvent {
  const side = String(raw.side).toLowerCase() === "sell" ? "sell" : "buy";
  const quantity = num(raw.quantity);
  const nativePrice = num(raw.native_price);
  const fees = num(raw.base_fees);
  const commission = num(raw.base_commission);
  const isSettlementLike = isBinaryEventSettlementPrice(nativePrice);
  const mapped = mapBtc15mSymbol(raw.symbol);
  const signedQty = side === "buy" ? quantity : -quantity;
  return {
    executionId: raw.execution_id,
    episodeId: raw.trade_id,
    provider: "tradesviz",
    accountId: raw.account_id ?? null,
    snapshotId: opts.snapshotId,
    executionRef: raw.execution_ref ?? null,
    tradeRef: raw.trade_ref ?? null,
    symbolRaw: raw.symbol,
    underlyingRaw: raw.underlying ?? null,
    marketTicker: mapped.marketTicker,
    symbolMapStatus: mapped.status,
    executedAtMs: parseMs(raw.executed_at),
    executedAtRaw: raw.executed_at,
    side,
    quantity,
    nativePrice,
    signedQty,
    fees,
    commission,
    feeSource: classifyFeeSource(fees, isSettlementLike),
    isSettlementLike,
    assetType: raw.asset_type ?? null,
    nativeCurrency: raw.native_currency ?? null,
  };
}

/**
 * YES-priced cashflow for one fill from the trader's perspective:
 * buy spends price*qty; sell receives price*qty; fees/commission reduce cash.
 */
export function fillCashflow(e: ExecutionEvent): number {
  const notional = e.nativePrice * e.quantity;
  const signedNotional = e.side === "buy" ? -notional : notional;
  return signedNotional - e.fees - e.commission;
}

export function buildPositionEpisode(
  trade: TradesVizTradeRecord,
  executions: readonly ExecutionEvent[],
): PositionEpisode {
  const sorted = [...executions].sort((a, b) => {
    if (a.executedAtMs !== b.executedAtMs) return a.executedAtMs - b.executedAtMs;
    // Stable tie-break: executionId (preserves distinct identical fills).
    return a.executionId.localeCompare(b.executionId);
  });

  const flags: EpisodeAccountingFlag[] = [];
  const tsCounts = new Map<number, number>();
  for (const e of sorted) {
    tsCounts.set(e.executedAtMs, (tsCounts.get(e.executedAtMs) ?? 0) + 1);
  }
  if ([...tsCounts.values()].some((n) => n > 1)) {
    flags.push("same_timestamp_multi_fill");
  }
  if (sorted.some((e) => e.isSettlementLike)) flags.push("settlement_close");
  if (sorted.length > 2) flags.push("scale_in_out");
  if (sorted.some((e) => e.symbolMapStatus !== "mapped")) flags.push("symbol_unmapped");

  let inventory = 0;
  let entryQty = 0;
  let exitQty = 0;
  let peakAbs = 0;
  for (const e of sorted) {
    const before = inventory;
    inventory += e.signedQty;
    // Entry adds to absolute exposure in the opening direction; exit reduces it.
    if (Math.abs(inventory) > Math.abs(before) + EPS) {
      entryQty += e.quantity;
    } else {
      exitQty += e.quantity;
    }
    peakAbs = Math.max(peakAbs, Math.abs(inventory));
  }

  const residual = inventory;
  if (Math.abs(residual) < EPS) {
    flags.push("qty_conservation_ok");
  } else {
    flags.push("qty_conservation_fail");
    flags.push("unresolved_inventory");
  }

  const accountingNet = sorted.reduce((s, e) => s + fillCashflow(e), 0);
  const reportedNet =
    trade.base_net_pnl === null || trade.base_net_pnl === undefined
      ? null
      : num(trade.base_net_pnl);
  if (reportedNet !== null && Math.abs(reportedNet - accountingNet) <= 0.02) {
    flags.push("cashflow_pnl_ok");
  } else if (reportedNet !== null) {
    flags.push("cashflow_pnl_mismatch");
  }

  const sideRaw = String(trade.side ?? "").toLowerCase();
  let direction: InventorySide =
    sideRaw === "long" || sideRaw === "short" ? (sideRaw as InventorySide) : "flat";
  if (direction === "flat" && sorted.length > 0) {
    direction = sorted[0]!.signedQty >= 0 ? "long" : "short";
  }

  return {
    episodeId: trade.trade_id,
    provider: "tradesviz",
    accountId: trade.account_id ?? sorted[0]?.accountId ?? null,
    snapshotId: sorted[0]?.snapshotId ?? null,
    symbolRaw: trade.symbol,
    marketTicker: sorted.find((e) => e.marketTicker)?.marketTicker
      ?? mapBtc15mSymbol(trade.symbol).marketTicker,
    direction,
    openedAtMs: parseMs(trade.opened_at),
    closedAtMs: trade.closed_at ? parseMs(trade.closed_at) : null,
    executions: sorted,
    entryQty,
    exitQty,
    residualInventory: residual,
    reportedFees: num(trade.base_fees),
    reportedCommission: num(trade.base_commission),
    reportedNetPnl: reportedNet,
    accountingNetPnl: accountingNet,
    flags,
  };
}

export function episodesFromTradesVizSnapshot(input: {
  snapshotId: string;
  trades: readonly TradesVizTradeRecord[];
  executionsByTradeId: ReadonlyMap<string, readonly TradesVizExecutionRecord[]>;
}): PositionEpisode[] {
  const out: PositionEpisode[] = [];
  for (const trade of input.trades) {
    const raws = input.executionsByTradeId.get(trade.trade_id) ?? [];
    const events = raws.map((r) =>
      toExecutionEvent(
        { ...r, account_id: r.account_id ?? trade.account_id ?? null },
        { snapshotId: input.snapshotId },
      ),
    );
    out.push(buildPositionEpisode(trade, events));
  }
  // Mark re-entry after flat when same symbol has multiple flat episodes ordered by open.
  const bySymbol = new Map<string, PositionEpisode[]>();
  for (const ep of out) {
    const list = bySymbol.get(ep.symbolRaw) ?? [];
    list.push(ep);
    bySymbol.set(ep.symbolRaw, list);
  }
  const reentryIds = new Set<string>();
  for (const list of bySymbol.values()) {
    const ordered = [...list].sort((a, b) => a.openedAtMs - b.openedAtMs);
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]!;
      const cur = ordered[i]!;
      if (
        Math.abs(prev.residualInventory) < EPS
        && prev.closedAtMs !== null
        && cur.openedAtMs >= prev.closedAtMs
      ) {
        reentryIds.add(cur.episodeId);
      }
    }
  }
  return out.map((ep) =>
    reentryIds.has(ep.episodeId)
      ? { ...ep, flags: [...ep.flags, "reentry_after_flat_sibling" as const] }
      : ep,
  );
}
