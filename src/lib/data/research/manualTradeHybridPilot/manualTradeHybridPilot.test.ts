import { describe, expect, it } from "vitest";
import {
  accumulateExecutionPages,
  asOfQuote,
  bboRowToExecutableQuote,
  buildPositionEpisode,
  classifyFeeSource,
  decidePublishLatest,
  episodeOpenedInsidePilotWindow,
  episodesFromTradesVizSnapshot,
  evaluateEpisodePathJoin,
  fillCashflow,
  isBinaryEventSettlementPrice,
  joinEpisodeToBboPath,
  loadLocalTradesVizConfig,
  MANUAL_TRADE_HYBRID_PILOT_WINDOW,
  mapBtc15mSymbol,
  selectPilotEpisodes,
  sortBboEventsStable,
  toExecutionEvent,
  TradesVizSnapshotError,
  type TradesVizExecutionRecord,
  type TradesVizTradeRecord,
} from "./index";

function exec(
  partial: Partial<TradesVizExecutionRecord> &
    Pick<TradesVizExecutionRecord, "execution_id" | "trade_id" | "executed_at" | "side" | "quantity" | "native_price">,
): TradesVizExecutionRecord {
  return {
    symbol: "BTC15M Dec 10, 2026 20:30 30",
    underlying: "BTC15M Dec 10, 2026 20:30 30",
    base_fees: "0",
    base_commission: "0",
    asset_type: "event_contract",
    native_currency: "USD",
    account_id: "acct-1",
    ...partial,
  };
}

describe("mapBtc15mSymbol", () => {
  it("maps standard symbols", () => {
    expect(mapBtc15mSymbol("BTC15M Dec 10, 2026 20:30 30")).toEqual({
      marketTicker: "KXBTC15M-26DEC102030-30",
      status: "mapped",
    });
  });

  it("flags EST-suffixed symbols", () => {
    expect(mapBtc15mSymbol("BTC15M Nov 01, 2026 01:30 EST 30").status).toBe("est_suffix");
  });
});

describe("execution normalize + accounting", () => {
  it("preserves distinct identical fills and settlement close", () => {
    const trade: TradesVizTradeRecord = {
      trade_id: "T1",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:20:55.206688Z",
      closed_at: "2026-12-11T01:30:05.488295Z",
      base_net_pnl: "-2.88",
      base_fees: "0",
      base_commission: "0",
      account_id: "acct-1",
    };
    const raws = [
      exec({
        execution_id: "E1",
        trade_id: "T1",
        executed_at: "2026-12-11T01:20:55.206688Z",
        side: "buy",
        quantity: "4",
        native_price: "0.72",
      }),
      exec({
        execution_id: "E2",
        trade_id: "T1",
        executed_at: "2026-12-11T01:30:05.488295Z",
        side: "sell",
        quantity: "4",
        native_price: "0",
      }),
    ];
    const events = raws.map((r) => toExecutionEvent(r, { snapshotId: "snap" }));
    expect(events[1]!.isSettlementLike).toBe(true);
    expect(classifyFeeSource(0, true)).toBe("unknown_zero");
    expect(classifyFeeSource(0.07, false)).toBe("observed");
    const ep = buildPositionEpisode(trade, events);
    expect(ep.flags).toContain("qty_conservation_ok");
    expect(ep.flags).toContain("settlement_close");
    expect(ep.flags).toContain("cashflow_pnl_ok");
    expect(ep.residualInventory).toBeCloseTo(0);
    expect(ep.executions).toHaveLength(2);
    expect(ep.executions[0]!.marketTicker).toBe("KXBTC15M-26DEC102030-30");
  });

  it("does not drop identical same-timestamp fills with distinct ids", () => {
    const trade: TradesVizTradeRecord = {
      trade_id: "T2",
      symbol: "BTC15M Dec 10, 2026 20:15 15",
      side: "short",
      opened_at: "2026-12-11T01:08:00.000Z",
      closed_at: "2026-12-11T01:09:00.000Z",
      base_net_pnl: "0.10",
      account_id: "acct-1",
    };
    const ts = "2026-12-11T01:08:00.000Z";
    const raws = [
      exec({
        execution_id: "A",
        trade_id: "T2",
        symbol: trade.symbol,
        executed_at: ts,
        side: "sell",
        quantity: "2",
        native_price: "0.42",
      }),
      exec({
        execution_id: "B",
        trade_id: "T2",
        symbol: trade.symbol,
        executed_at: ts,
        side: "sell",
        quantity: "2",
        native_price: "0.42",
      }),
      exec({
        execution_id: "C",
        trade_id: "T2",
        symbol: trade.symbol,
        executed_at: "2026-12-11T01:09:00.000Z",
        side: "buy",
        quantity: "4",
        native_price: "0.40",
      }),
    ];
    const ep = buildPositionEpisode(
      trade,
      raws.map((r) => toExecutionEvent(r, { snapshotId: "snap" })),
    );
    expect(ep.executions.map((e) => e.executionId)).toEqual(["A", "B", "C"]);
    expect(ep.flags).toContain("same_timestamp_multi_fill");
    expect(ep.flags).toContain("scale_in_out");
  });

  it("marks reentry after flat sibling", () => {
    const t1: TradesVizTradeRecord = {
      trade_id: "R1",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:00:00Z",
      closed_at: "2026-12-11T01:05:00Z",
      base_net_pnl: "0.1",
    };
    const t2: TradesVizTradeRecord = {
      trade_id: "R2",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:10:00Z",
      closed_at: "2026-12-11T01:15:00Z",
      base_net_pnl: "0.2",
    };
    const map = new Map<string, TradesVizExecutionRecord[]>([
      [
        "R1",
        [
          exec({
            execution_id: "r1a",
            trade_id: "R1",
            executed_at: "2026-12-11T01:00:00Z",
            side: "buy",
            quantity: "1",
            native_price: "0.5",
          }),
          exec({
            execution_id: "r1b",
            trade_id: "R1",
            executed_at: "2026-12-11T01:05:00Z",
            side: "sell",
            quantity: "1",
            native_price: "0.6",
          }),
        ],
      ],
      [
        "R2",
        [
          exec({
            execution_id: "r2a",
            trade_id: "R2",
            executed_at: "2026-12-11T01:10:00Z",
            side: "buy",
            quantity: "1",
            native_price: "0.4",
          }),
          exec({
            execution_id: "r2b",
            trade_id: "R2",
            executed_at: "2026-12-11T01:15:00Z",
            side: "sell",
            quantity: "1",
            native_price: "0.6",
          }),
        ],
      ],
    ]);
    const eps = episodesFromTradesVizSnapshot({
      snapshotId: "snap",
      trades: [t1, t2],
      executionsByTradeId: map,
    });
    expect(eps.find((e) => e.episodeId === "R2")?.flags).toContain(
      "reentry_after_flat_sibling",
    );
  });

  it("cashflow for buy/sell matches fillCashflow helper", () => {
    const buy = toExecutionEvent(
      exec({
        execution_id: "x",
        trade_id: "t",
        executed_at: "2026-12-11T01:00:00Z",
        side: "buy",
        quantity: "4",
        native_price: "0.5",
        base_fees: "0.07",
      }),
      { snapshotId: null },
    );
    expect(fillCashflow(buy)).toBeCloseTo(-(0.5 * 4) - 0.07);
  });
});

describe("BBO adapter", () => {
  it("maps YES BBO to ExecutableQuote and preserves equal-timestamp order", () => {
    const a = bboRowToExecutableQuote(
      {
        ts_recv: "2026-12-11T01:20:55.000Z",
        ts_venue: "2026-12-11T01:20:54.980Z",
        ticker: "KXBTC15M-26DEC102030-30",
        yes_bid: 0.71,
        yes_ask: 0.72,
        yes_bid_size: 10,
        yes_ask_size: 12,
      },
      { sourceOrdinal: 0 },
    );
    const b = bboRowToExecutableQuote(
      {
        ts_recv: "2026-12-11T01:20:55.000Z",
        ts_venue: "2026-12-11T01:20:54.990Z",
        ticker: "KXBTC15M-26DEC102030-30",
        yes_bid: 0.7,
        yes_ask: 0.72,
        yes_bid_size: 5,
        yes_ask_size: 12,
      },
      { sourceOrdinal: 1 },
    );
    expect(a.quote.yesBidCents).toBe(71);
    expect(a.quote.noAskCents).toBe(29);
    expect(a.invalidBook).toBe(false);
    const sorted = sortBboEventsStable([b, a]);
    expect(sorted.map((e) => e.sourceOrdinal)).toEqual([0, 1]);
    const asof = asOfQuote(sorted, Date.parse("2026-12-11T01:20:55.000Z"));
    expect(asof?.sourceOrdinal).toBe(1);
  });

  it("marks crossed books failClosed", () => {
    const crossed = bboRowToExecutableQuote(
      {
        ts_recv: "2026-12-11T01:20:55.000Z",
        ts_venue: null,
        ticker: "KXBTC15M-26DEC102030-30",
        yes_bid: 0.8,
        yes_ask: 0.7,
        yes_bid_size: 1,
        yes_ask_size: 1,
      },
      { sourceOrdinal: 0 },
    );
    expect(crossed.invalidBook).toBe(true);
    expect(crossed.quote.failClosed).toBe(true);
  });
});

describe("select + join", () => {
  it("selects ≤20 covering settlement and simple buckets", () => {
    const trades: TradesVizTradeRecord[] = [];
    const map = new Map<string, TradesVizExecutionRecord[]>();
    for (let i = 0; i < 6; i++) {
      const id = `S${i}`;
      // Distinct symbols so later rows stay simple_two_fill (not reentry siblings).
      const symbol = `BTC15M Dec 10, 2026 20:${String(30 - i).padStart(2, "0")} ${String(30 - i).padStart(2, "0")}`;
      trades.push({
        trade_id: id,
        symbol,
        side: "long",
        opened_at: `2026-12-11T01:0${i}:00Z`,
        closed_at: `2026-12-11T01:0${i}:30Z`,
        base_net_pnl: "-1",
      });
      map.set(id, [
        exec({
          execution_id: `${id}a`,
          trade_id: id,
          symbol,
          executed_at: `2026-12-11T01:0${i}:00Z`,
          side: "buy",
          quantity: "1",
          native_price: "0.5",
        }),
        exec({
          execution_id: `${id}b`,
          trade_id: id,
          symbol,
          executed_at: `2026-12-11T01:0${i}:30Z`,
          side: "sell",
          quantity: "1",
          native_price: i === 0 ? "0" : "0.4",
        }),
      ]);
    }
    const eps = episodesFromTradesVizSnapshot({
      snapshotId: "snap",
      trades,
      executionsByTradeId: map,
    });
    const { selected, buckets } = selectPilotEpisodes(eps, 20);
    expect(selected.length).toBeLessThanOrEqual(20);
    expect(Object.values(buckets)).toContain("settlement");
    expect(Object.values(buckets)).toContain("simple_two_fill");
  });

  it("joins fills to path without claiming counterfactual fillability", () => {
    const trade: TradesVizTradeRecord = {
      trade_id: "J1",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:20:55Z",
      closed_at: "2026-12-11T01:21:10Z",
      base_net_pnl: "0.04",
    };
    const ep = buildPositionEpisode(trade, [
      toExecutionEvent(
        exec({
          execution_id: "j1a",
          trade_id: "J1",
          executed_at: "2026-12-11T01:20:55Z",
          side: "buy",
          quantity: "1",
          native_price: "0.72",
        }),
        { snapshotId: "snap" },
      ),
      toExecutionEvent(
        exec({
          execution_id: "j1b",
          trade_id: "J1",
          executed_at: "2026-12-11T01:21:10Z",
          side: "sell",
          quantity: "1",
          native_price: "0.76",
        }),
        { snapshotId: "snap" },
      ),
    ]);
    const path = sortBboEventsStable([
      bboRowToExecutableQuote(
        {
          ts_recv: "2026-12-11T01:20:50Z",
          ts_venue: "2026-12-11T01:20:50Z",
          ticker: "KXBTC15M-26DEC102030-30",
          yes_bid: 0.71,
          yes_ask: 0.72,
          yes_bid_size: 10,
          yes_ask_size: 10,
        },
        { sourceOrdinal: 0 },
      ),
      bboRowToExecutableQuote(
        {
          ts_recv: "2026-12-11T01:21:15Z",
          ts_venue: "2026-12-11T01:21:15Z",
          ticker: "KXBTC15M-26DEC102030-30",
          yes_bid: 0.75,
          yes_ask: 0.76,
          yes_bid_size: 8,
          yes_ask_size: 8,
        },
        { sourceOrdinal: 1 },
      ),
    ]);
    const joined = joinEpisodeToBboPath(ep, path);
    expect(joined.pathAvailable).toBe(true);
    expect(joined.continuationAfterExit).toBe(true);
    expect(joined.fills[0]!.note).toBe("asof_ok");
    expect(joined.disclaimer).toMatch(/not proof/i);
    const evaluation = evaluateEpisodePathJoin({
      join: joined,
      keParquetPresent: true,
      pathFirstRecvMs: path[0]!.quote.timestampMs,
    });
    expect(evaluation.pathStatus).toBe("joined");
    expect(evaluation.asofOkFillCount).toBeGreaterThanOrEqual(1);
  });

  it("accepts a quiet book where one earlier quote covers multiple fills", () => {
    const trade: TradesVizTradeRecord = {
      trade_id: "QUIET",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:20:55Z",
      closed_at: "2026-12-11T01:21:10Z",
      base_net_pnl: "0.04",
    };
    const ep = buildPositionEpisode(trade, [
      toExecutionEvent(
        exec({
          execution_id: "q-a",
          trade_id: "QUIET",
          executed_at: "2026-12-11T01:20:55Z",
          side: "buy",
          quantity: "1",
          native_price: "0.72",
        }),
        { snapshotId: "snap" },
      ),
      toExecutionEvent(
        exec({
          execution_id: "q-b",
          trade_id: "QUIET",
          executed_at: "2026-12-11T01:21:10Z",
          side: "sell",
          quantity: "1",
          native_price: "0.72",
        }),
        { snapshotId: "snap" },
      ),
    ]);
    const quietPath = sortBboEventsStable([
      bboRowToExecutableQuote(
        {
          ts_recv: "2026-12-11T01:20:50Z",
          ts_venue: "2026-12-11T01:20:50Z",
          ticker: "KXBTC15M-26DEC102030-30",
          yes_bid: 0.71,
          yes_ask: 0.72,
          yes_bid_size: 10,
          yes_ask_size: 10,
        },
        { sourceOrdinal: 0 },
      ),
    ]);
    const join = joinEpisodeToBboPath(ep, quietPath);
    expect(join.pathEventCount).toBe(1);
    expect(join.fills).toHaveLength(2);
    expect(join.fills.every((f) => f.note === "asof_ok")).toBe(true);
    const evaluation = evaluateEpisodePathJoin({
      join,
      keParquetPresent: true,
      pathFirstRecvMs: quietPath[0]!.quote.timestampMs,
    });
    expect(evaluation.pathStatus).toBe("joined");
    expect(evaluation.pathCoversFirstFill).toBe(true);
  });

  it("does not pass join validation on extract presence alone", () => {
    const trade: TradesVizTradeRecord = {
      trade_id: "LATE",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:20:55Z",
      closed_at: "2026-12-11T01:21:10Z",
      base_net_pnl: "0.04",
    };
    const ep = buildPositionEpisode(trade, [
      toExecutionEvent(
        exec({
          execution_id: "late-a",
          trade_id: "LATE",
          executed_at: "2026-12-11T01:20:55Z",
          side: "buy",
          quantity: "1",
          native_price: "0.72",
        }),
        { snapshotId: "snap" },
      ),
      toExecutionEvent(
        exec({
          execution_id: "late-b",
          trade_id: "LATE",
          executed_at: "2026-12-11T01:21:10Z",
          side: "sell",
          quantity: "1",
          native_price: "0.76",
        }),
        { snapshotId: "snap" },
      ),
    ]);
    // Path exists but all quotes are after both fills → before_first_quote.
    const latePath = sortBboEventsStable([
      bboRowToExecutableQuote(
        {
          ts_recv: "2026-12-11T01:22:00Z",
          ts_venue: "2026-12-11T01:22:00Z",
          ticker: "KXBTC15M-26DEC102030-30",
          yes_bid: 0.75,
          yes_ask: 0.76,
          yes_bid_size: 8,
          yes_ask_size: 8,
        },
        { sourceOrdinal: 0 },
      ),
    ]);
    const join = joinEpisodeToBboPath(ep, latePath);
    expect(join.pathAvailable).toBe(true);
    expect(join.fills.every((f) => f.note === "before_first_quote")).toBe(true);
    const evaluation = evaluateEpisodePathJoin({
      join,
      keParquetPresent: true,
      pathFirstRecvMs: latePath[0]!.quote.timestampMs,
    });
    expect(evaluation.pathStatus).toBe("fills_unaligned");
  });

  it("rejects all-fail-closed alignment as inadequate coverage", () => {
    const trade: TradesVizTradeRecord = {
      trade_id: "FC",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:20:55Z",
      closed_at: "2026-12-11T01:21:10Z",
      base_net_pnl: "0",
    };
    const ep = buildPositionEpisode(trade, [
      toExecutionEvent(
        exec({
          execution_id: "fc-a",
          trade_id: "FC",
          executed_at: "2026-12-11T01:20:55Z",
          side: "buy",
          quantity: "1",
          native_price: "0.5",
        }),
        { snapshotId: "snap" },
      ),
    ]);
    const crossed = sortBboEventsStable([
      bboRowToExecutableQuote(
        {
          ts_recv: "2026-12-11T01:20:50Z",
          ts_venue: "2026-12-11T01:20:50Z",
          ticker: "KXBTC15M-26DEC102030-30",
          yes_bid: 0.8,
          yes_ask: 0.7,
          yes_bid_size: 1,
          yes_ask_size: 1,
        },
        { sourceOrdinal: 0 },
      ),
    ]);
    const join = joinEpisodeToBboPath(ep, crossed);
    expect(join.fills[0]!.note).toBe("asof_fail_closed");
    const evaluation = evaluateEpisodePathJoin({
      join,
      keParquetPresent: true,
      pathFirstRecvMs: crossed[0]!.quote.timestampMs,
    });
    expect(evaluation.pathStatus).toBe("inadequate_coverage");
  });

  it("enforces the declared UTC pilot window on selection", () => {
    expect(
      episodeOpenedInsidePilotWindow(
        Date.parse("2026-12-06T00:00:00.000Z"),
      ),
    ).toBe(true);
    expect(
      episodeOpenedInsidePilotWindow(
        Date.parse("2026-12-12T00:00:00.000Z"),
      ),
    ).toBe(false);
    expect(MANUAL_TRADE_HYBRID_PILOT_WINDOW.startInclusiveUtc).toBe(
      "2026-12-06T00:00:00.000Z",
    );

    const outside: TradesVizTradeRecord = {
      trade_id: "OUT",
      symbol: "BTC15M Dec 05, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-05T12:00:00Z",
      closed_at: "2026-12-05T12:10:00Z",
      base_net_pnl: "0.1",
    };
    const inside: TradesVizTradeRecord = {
      trade_id: "IN",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:00:00Z",
      closed_at: "2026-12-11T01:05:00Z",
      base_net_pnl: "0.1",
    };
    const map = new Map<string, TradesVizExecutionRecord[]>([
      [
        "OUT",
        [
          exec({
            execution_id: "o1",
            trade_id: "OUT",
            symbol: outside.symbol,
            executed_at: "2026-12-05T12:00:00Z",
            side: "buy",
            quantity: "1",
            native_price: "0.5",
          }),
          exec({
            execution_id: "o2",
            trade_id: "OUT",
            symbol: outside.symbol,
            executed_at: "2026-12-05T12:10:00Z",
            side: "sell",
            quantity: "1",
            native_price: "0.6",
          }),
        ],
      ],
      [
        "IN",
        [
          exec({
            execution_id: "i1",
            trade_id: "IN",
            executed_at: "2026-12-11T01:00:00Z",
            side: "buy",
            quantity: "1",
            native_price: "0.5",
          }),
          exec({
            execution_id: "i2",
            trade_id: "IN",
            executed_at: "2026-12-11T01:05:00Z",
            side: "sell",
            quantity: "1",
            native_price: "0.6",
          }),
        ],
      ],
    ]);
    const eps = episodesFromTradesVizSnapshot({
      snapshotId: "snap",
      trades: [outside, inside],
      executionsByTradeId: map,
    });
    const { selected } = selectPilotEpisodes(eps, 20);
    expect(selected.map((e) => e.episodeId)).toEqual(["IN"]);
  });
});

describe("settlement + missing sizes", () => {
  it("treats native price 0 and 1 as settlement-like", () => {
    expect(isBinaryEventSettlementPrice(0)).toBe(true);
    expect(isBinaryEventSettlementPrice(1)).toBe(true);
    expect(isBinaryEventSettlementPrice(0.5)).toBe(false);
    const win = toExecutionEvent(
      exec({
        execution_id: "win",
        trade_id: "W",
        executed_at: "2026-12-11T01:30:00Z",
        side: "sell",
        quantity: "1",
        native_price: "1",
      }),
      { snapshotId: "snap" },
    );
    expect(win.isSettlementLike).toBe(true);
  });

  it("flags missing BBO sizes instead of treating 0 as known empty", () => {
    const missing = bboRowToExecutableQuote(
      {
        ts_recv: "2026-12-11T01:20:55.000Z",
        ts_venue: "2026-12-11T01:20:55.000Z",
        ticker: "KXBTC15M-26DEC102030-30",
        yes_bid: 0.5,
        yes_ask: 0.51,
        yes_bid_size: null,
        yes_ask_size: null,
      },
      { sourceOrdinal: 0 },
    );
    expect(missing.bidSizeKnown).toBe(false);
    expect(missing.askSizeKnown).toBe(false);
    expect(missing.quote.yesBidSize).toBe(0);
    const trade: TradesVizTradeRecord = {
      trade_id: "SZ",
      symbol: "BTC15M Dec 10, 2026 20:30 30",
      side: "long",
      opened_at: "2026-12-11T01:20:55Z",
      closed_at: "2026-12-11T01:21:00Z",
      base_net_pnl: "0",
    };
    const ep = buildPositionEpisode(trade, [
      toExecutionEvent(
        exec({
          execution_id: "sz1",
          trade_id: "SZ",
          executed_at: "2026-12-11T01:20:56Z",
          side: "buy",
          quantity: "1",
          native_price: "0.5",
        }),
        { snapshotId: "snap" },
      ),
    ]);
    const join = joinEpisodeToBboPath(ep, [missing]);
    expect(join.fills[0]!.bidSizeKnown).toBe(false);
    expect(join.fills[0]!.displayedBidSize).toBeNull();
  });

  it("asOfQuote does not early-break on unsorted input", () => {
    const early = bboRowToExecutableQuote(
      {
        ts_recv: "2026-12-11T01:20:50Z",
        ts_venue: "2026-12-11T01:20:50Z",
        ticker: "T",
        yes_bid: 0.4,
        yes_ask: 0.41,
        yes_bid_size: 1,
        yes_ask_size: 1,
      },
      { sourceOrdinal: 0 },
    );
    const late = bboRowToExecutableQuote(
      {
        ts_recv: "2026-12-11T01:20:55Z",
        ts_venue: "2026-12-11T01:20:55Z",
        ticker: "T",
        yes_bid: 0.5,
        yes_ask: 0.51,
        yes_bid_size: 1,
        yes_ask_size: 1,
      },
      { sourceOrdinal: 1 },
    );
    const hit = asOfQuote([late, early], Date.parse("2026-12-11T01:20:54Z"));
    expect(hit?.sourceOrdinal).toBe(0);
    expect(hit?.quote.yesBidCents).toBe(40);
  });
});

describe("TradesViz snapshot fail-closed gate", () => {
  it("does not publish LATEST after trade-page or execution failures", () => {
    expect(
      decidePublishLatest({
        tradePageFailures: 1,
        executionFailures: 0,
        btc15mTradeCount: 1,
        executionIndex: [{ trade_id: "t1", n_executions: 2 }],
      }),
    ).toEqual({ ok: false, reason: "trade page HTTP/pagination failure" });

    expect(
      decidePublishLatest({
        tradePageFailures: 0,
        executionFailures: 1,
        btc15mTradeCount: 1,
        executionIndex: [{ trade_id: "t1", n_executions: 0 }],
      }),
    ).toEqual({
      ok: false,
      reason: "execution fetch failure or truncated pagination",
    });

    expect(
      decidePublishLatest({
        tradePageFailures: 0,
        executionFailures: 0,
        btc15mTradeCount: 1,
        executionIndex: [{ trade_id: "t1", n_executions: 0 }],
      }).ok,
    ).toBe(false);

    expect(
      decidePublishLatest({
        tradePageFailures: 0,
        executionFailures: 0,
        btc15mTradeCount: 1,
        executionIndex: [{ trade_id: "t1", n_executions: 3 }],
      }),
    ).toEqual({ ok: true });
  });

  it("fail-closes truncated execution pagination and non-200 pages", () => {
    expect(() =>
      accumulateExecutionPages([
        {
          httpStatus: 200,
          body: {
            data: [{ id: 1 }],
            pagination: { has_more: true, next_cursor: "c2" },
          },
        },
      ]),
    ).toThrow(TradesVizSnapshotError);

    expect(() =>
      accumulateExecutionPages([
        {
          httpStatus: 500,
          body: { data: [] },
        },
      ]),
    ).toThrow(/HTTP 200/);

    const rows = accumulateExecutionPages([
      {
        httpStatus: 200,
        body: {
          data: [{ id: 1 }],
          pagination: { has_more: true, next_cursor: "c2" },
        },
      },
      {
        httpStatus: 200,
        body: {
          data: [{ id: 2 }],
          pagination: { has_more: false, next_cursor: null },
        },
      },
    ]);
    expect(rows).toHaveLength(2);
  });

  it("requires accountId from local config", () => {
    expect(() => loadLocalTradesVizConfig({})).toThrow(/accountId/);
    expect(loadLocalTradesVizConfig({ accountId: "acct-local" }).accountId).toBe(
      "acct-local",
    );
  });
});
