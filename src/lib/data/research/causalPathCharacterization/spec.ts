/**
 * Frozen experiment specification for causal path characterization v0.
 * Written before path outcomes. Do not retune after seeing results.
 */

export const CAUSAL_PATH_STUDY_ID =
  "kalshi-kxbtc15m-causal-path-characterization-v0" as const;

export const CAUSAL_PATH_ANALYSIS_VERSION =
  "causal-path-characterization-v0.1" as const;

export const CAUSAL_PATH_DISCLAIMER =
  "Exploratory SPENT state→path characterization on eight weekday M16-ER days. "
  + "Simulated executable-bid paths at observed quotes only. Not entry alpha, "
  + "not a fitted regime→exit map, not demonstrated strategy profitability. "
  + "Coinbase Exchange BTC-USD 1m ≠ TradingView COINBASE:BTCUSDC; no TV parity. "
  + "CIs / contrasts do not remove SPENT selection or multiple-comparison fragility "
  + "(G≤8 day clusters).";

/** Weekday SPENT days avoiding delayed-repricing Fridays. */
export const CAUSAL_PATH_UTC_DAYS = [
  "2026-08-17",
  "2026-08-18",
  "2026-08-19",
  "2026-08-25",
  "2026-08-26",
  "2026-09-01",
  "2026-09-02",
  "2026-09-10",
] as const;

export const CAUSAL_PATH_LABELS_SHA256 =
  "7c869cd12d1e3189437db5ec3c3781cee3d988eb36421ef5f9043caddf2cfec7" as const;

export const CAUSAL_PATH_CANDLE_INSTRUMENT = {
  exchange: "coinbase-exchange",
  productId: "BTC-USD",
  interval: "1m",
  openConvention: "exchange-bucket-start-open",
  closeConvention: "close=open+59999ms",
  tradingViewNote:
    "Research candles are Coinbase Exchange BTC-USD. TradingView COINBASE:BTCUSDC "
    + "is a different instrument; no parity claim.",
} as const;

/** Minimum contiguous completed 1m bars before first eligible observation. */
export const CAUSAL_PATH_BTC_WARMUP_BARS = 200 as const;

export const CAUSAL_PATH_ELIGIBILITY = {
  tteMsMinInclusive: 180_000,
  tteMsMaxInclusive: 600_000,
  spreadCentsMaxInclusive: 2,
  yesMidMinExclusive: 0.1,
  yesMidMaxExclusive: 0.9,
  minBidSize: 1,
  minAskSize: 1,
} as const;

export const CAUSAL_PATH_FAVORABLE_THRESHOLDS_CENTS = [5, 10, 15, 20, 30] as const;
export const CAUSAL_PATH_ADVERSE_THRESHOLDS_CENTS = [5, 10, 15] as const;

/** Fixed F1 magnitude thresholds — not tertiles. */
export const CAUSAL_PATH_F1_BUCKETS = {
  weakMaxExclusive: 0.25,
  moderateMaxExclusive: 0.75,
  /** |x| ≥ 0.75 = strong */
} as const;

export const CAUSAL_PATH_F2_BUCKETS = {
  lowMaxExclusive: 0.35,
  highMinInclusive: 0.55,
} as const;

export const CAUSAL_PATH_F4_BUCKETS = {
  compressMaxExclusive: -0.1,
  expandMinExclusive: 0.1,
} as const;

export const CAUSAL_PATH_F5_BUCKETS = {
  shallowMaxExclusive: 0.3,
  deepMinInclusive: 0.7,
} as const;

export const CAUSAL_PATH_F6_TIGHT_SPREAD_MAX_INCLUSIVE = 1 as const;

export const CAUSAL_PATH_INDICATOR = {
  emaFastPeriod: 9,
  emaSlowPeriod: 21,
  atrPeriod: 14,
  erCloseCount: 15,
  erIncrementCount: 14,
  volChangeLookbackBars: 15,
  pullbackLookbackBars: 30,
  atrZeroEpsilon: 1e-12,
} as const;

export const CAUSAL_PATH_ASK_BANDS = [
  { id: "ask_le_40", maxInclusive: 40 },
  { id: "ask_40_to_60", minExclusive: 40, maxInclusive: 60 },
  { id: "ask_gt_60", minExclusive: 60 },
] as const;

export const CAUSAL_PATH_TTE_BANDS = [
  { id: "tte_180_360", minInclusive: 180_000, maxExclusive: 360_000 },
  { id: "tte_360_600", minInclusive: 360_000, maxInclusive: 600_000 },
] as const;

export const CAUSAL_PATH_MATERIALITY = {
  reachabilityPp: 10,
  meanMfeCents: 3,
  minNForContrast: 20,
  minGForContrast: 4,
} as const;

export const CAUSAL_PATH_CONTINUATION_TARGETS_CENTS = [10, 15, 20, 30] as const;

export const CAUSAL_PATH_PRIMARY_CONTRAST_IDS = [
  "high-vs-low-er",
  "strongFavorable-vs-weak-f1",
  "compress-vs-expand",
  "tight-vs-nontight-book",
  "high-vs-low-er-within-f1-strata",
  "compress-vs-expand-within-er-strata",
] as const;

export type FirstPassageStatus =
  | "favorable-first"
  | "adverse-first"
  | "neither-by-close"
  | "unobservable-ordering"
  | "structurally-unreachable";

export type F1SignedClass =
  | "strongFavorable"
  | "moderateFavorable"
  | "weak"
  | "moderateAgainst"
  | "strongAgainst";

export type F2Bucket = "low" | "mid" | "high";
export type F4Bucket = "compressing" | "stable" | "expanding";
export type F5Bucket = "shallow" | "medium" | "deep" | "unavailable";
export type F6Bucket = "tight" | "nontight";

export type DecisionClass =
  | "material-with-statistical-support"
  | "material-but-uncertain-exploratory"
  | "insufficient-observability-or-sample"
  | "evidence-against-material-association";

export const CAUSAL_PATH_RECONSTRUCTION_LIMITS = {
  canReconstruct: [
    "Executable side bid/ask and displayed TOB sizes at BBO-change events after t",
    "Quote validity, size gaps, chain-break / failClosed censor markers",
    "Ask-referenced and bid-to-bid excursions; first-passage matrix statuses",
    "Causal BTC feature snapshots at observation and at +5 landmark (completed bars only)",
    "Settlement result as a separate terminal field when labels join",
  ],
  cannotReconstruct: [
    "Full L2 depth away from best bid/ask",
    "Maker queue position or fill probability",
    "Quote age / exchange-vs-receive latency beyond retained dual timestamps",
    "TradingView BTCUSDC path (different instrument)",
    "Live HUD signals or fitted exit policies",
  ],
} as const;
