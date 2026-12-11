/**
 * Post-+5¢ continuation matrix follow-up to causal-path-characterization-v0.
 * Bounded exploratory study — not exit-policy fitting.
 */

export const POST_PLUS5_STUDY_ID =
  "kalshi-kxbtc15m-post-plus5-continuation-matrix-v0" as const;

export const POST_PLUS5_ANALYSIS_VERSION =
  "post-plus5-continuation-matrix-v0.1" as const;

export const POST_PLUS5_DISCLAIMER =
  "Bounded exploratory post-+5¢ target-versus-giveback characterization on the "
  + "causal-path-characterization-v0 landmark cohort. Simulated executable bids "
  + "at observed quotes only. Not an exit-policy fit, not independent confirmation, "
  + "not demonstrated strategy profitability. Immediate liquidation at the observed "
  + "landmark bid is the comparison baseline. G≤8 day clusters remain fragile.";

/** Parent study artifact directory (relative to repo root). */
export const POST_PLUS5_PARENT_ARTIFACT_DIR =
  "data/research-results/external-kalshi-data-audit/causal-path-characterization-v0" as const;

export const POST_PLUS5_PARENT_STUDY_ID =
  "kalshi-kxbtc15m-causal-path-characterization-v0" as const;

export const POST_PLUS5_PARENT_MERGE_COMMIT =
  "723221d589867f2ee89b582854a77ef643437f4b" as const;

export const POST_PLUS5_PARENT_EXACT_HEAD =
  "36a3d7e86e4a6f192d8eb38db0217380e247a628" as const;

/** Total favorable targets relative to original entry ask A0. */
export const POST_PLUS5_TARGETS_VS_ENTRY_CENTS = [
  10, 15, 20, 25, 28, 30,
] as const;

/** Max permitted giveback relative to actual landmark bid. */
export const POST_PLUS5_LANDMARK_GIVEBACK_CENTS = [
  2, 3, 5, 8, 10, 15,
] as const;

/** Trailing giveback from running favorable bid peak (same grid). */
export const POST_PLUS5_TRAILING_GIVEBACK_CENTS = [
  2, 3, 5, 8, 10, 15,
] as const;

export const POST_PLUS5_EXPECTED_PARENT = {
  nObservations: 757,
  nLandmarks: 696,
  gDays: 8,
} as const;

/**
 * Why quote-cache enrichment is required:
 * parent path-events.jsonl.gz is subsampled and mostly pre-landmark; it cannot
 * support fine giveback/target first-passage after +5. We reuse the sparse BBO
 * JSONL quote cache produced by the parent ingest (same SPENT RAW lineage) —
 * not a new data purchase and not sealed-outcome access.
 */
export const POST_PLUS5_QUOTE_CACHE_ENRICHMENT_REASON =
  "Parent path-events.jsonl.gz retains subsampled BBO-change events and does not "
  + "reliably cover post-+5¢ paths (empirically ≪5 post-landmark executable prints "
  + "for most landmarks). Fine target/giveback first-passage requires the parent "
  + "sparse executable-quote JSONL cache (gitignored local reuse of #140 ingest).";

export type MatrixCellStatus =
  | "favorable-first"
  | "giveback-first"
  | "neither-by-close"
  | "unobservable-ordering"
  | "structurally-unreachable"
  | "already-satisfied-at-landmark";

export const POST_PLUS5_PRIMARY_CONTRASTS = [
  "updated-er-high-vs-low",
  "time-to-plus5-fast-vs-slow",
  "ask-band",
  "remaining-tte-band",
] as const;

export const POST_PLUS5_MATERIALITY = {
  reachabilityPp: 10,
  meanIncrementalCents: 3,
  minNForContrast: 20,
  minGForContrast: 4,
} as const;
