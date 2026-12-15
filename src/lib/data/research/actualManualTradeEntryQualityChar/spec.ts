/**
 * Frozen experiment specification — Actual Manual Trade Entry Quality Characterization v0.
 * Descriptive associations only. Do not search thresholds or fit classifiers on this cohort.
 */

export const ENTRY_QUALITY_CHAR_STUDY_ID =
  "actual-manual-trade-entry-quality-char-v0" as const;

export const ENTRY_QUALITY_CHAR_WINDOW = {
  startInclusiveUtc: "2026-12-06T00:00:00.000Z",
  endExclusiveUtc: "2026-12-12T00:00:00.000Z",
} as const;

/** Primary clean cohort: single-entry joined episodes (~93). */
export const ENTRY_QUALITY_PRIMARY_COHORT = "single_entry" as const;

/** Full characterization cohort: all joined episodes (~152). */
export const ENTRY_QUALITY_FULL_COHORT = "all_joined" as const;

/** Forward contract-mark horizons (ms) after entry. */
export const FORWARD_HORIZONS_MS = [15_000, 30_000, 60_000, 120_000] as const;

/** Frozen indicator parameters (completed 1m bars). */
export const ENTRY_QUALITY_INDICATORS = {
  emaFastPeriod: 9,
  emaSlowPeriod: 21,
  /** EMA slope lookback in completed bars. */
  emaSlopeBars: 3,
  rsiPeriod: 7,
  bollingerPeriod: 20,
  bollingerStdMult: 2,
  atrPeriod: 14,
  /** Recent ATR change: ATR_t / ATR_{t-k} - 1. */
  atrChangeLookbackBars: 5,
  erCloseCount: 15,
  /** Momentum: close[t] / close[t-k] - 1. */
  momentumBars: 5,
  /** Session mean uses completed bars since UTC midnight of entry day. */
  sessionBoundary: "utc_midnight" as const,
} as const;

/**
 * Spot bar construction for Dec cohort (no new downloads).
 * Prefer Coinbase mid from Kalshi Eye spot-BTC parquet; BRTI kept separate.
 */
export const ENTRY_QUALITY_SPOT_BAR_SOURCE = {
  parquetGlob: "spot-BTC-YYYY-MM-DD.parquet",
  preferredSource: "coinbase",
  priceField: "mid",
  fallbackSources: ["kraken", "bitstamp"] as const,
  note:
    "1m OHLC from exchange mid ticks already on disk. Not TradingView COINBASE:BTCUSD. "
    + "No trade volume → session mean of typical price, not volume VWAP.",
} as const;

export const ENTRY_QUALITY_DISCLAIMER =
  "Descriptive entry-context associations on an already-examined December cohort. "
  + "Not entry-rule optimization, not an established edge, not live-trading authorization. "
  + "Do not infer subjective entry rationale from indicators alone.";

export const ENTRY_QUALITY_TV_PARITY_NOTES = [
  "Bars: Coinbase Exchange mid from Kalshi Eye spot-BTC (preferred), 1m UTC buckets; TradingView often uses last trade / different symbol.",
  "EMA: SMA seed then α=2/(n+1) — matches common TV EMA; warmup differs if TV uses different history length.",
  "ATR14: Wilder/RMA seed SMA of first 14 TRs — matches TV ATR(RMA).",
  "RSI7: Wilder average gain/loss — matches TV RSI.",
  "Bollinger(20,2): SMA ± 2·population-stdev of closes (N denominator) — TV often uses sample stdev (N-1); document if diverging.",
  "Session VWAP: unavailable without trade volume; report equal-weight session mean of typical (H+L+C)/3 instead, labeled distinctly.",
  "BRTI (cf_index) is reported separately from exchange spot; never mixed into the same price series.",
  "Features use only bars with closeTimeMs < entryMs (completed candles). Unfinished candle close is never used.",
] as const;
