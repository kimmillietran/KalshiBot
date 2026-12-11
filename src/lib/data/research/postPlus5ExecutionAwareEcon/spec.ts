/**
 * Post-+5¢ execution-aware economic comparison (follow-up to PR #141).
 * Outcome-informed exploratory policy set — not exit-policy fitting /
 * not independently preregistered hypotheses.
 */

import { RESPONSE_MATCH_TOLERANCE_MS } from "@/lib/data/research/kalshiTobMomentumFamily";
import {
  POST_PLUS5_EXPECTED_PARENT,
  POST_PLUS5_PARENT_ARTIFACT_DIR,
  POST_PLUS5_QUOTE_CACHE_ENRICHMENT_REASON,
} from "@/lib/data/research/postPlus5ContinuationMatrix/spec";

export const EXEC_AWARE_STUDY_ID =
  "kalshi-kxbtc15m-post-plus5-execution-aware-econ-v0" as const;

export const EXEC_AWARE_ANALYSIS_VERSION =
  "post-plus5-execution-aware-econ-v0.1" as const;

export const EXEC_AWARE_DISCLAIMER =
  "Bounded exploratory execution-aware comparison of a small outcome-informed "
  + "target/giveback policy set versus immediate liquidation at the first "
  + "executable +5¢ landmark (PR #141 cohort). Policies were selected after "
  + "seeing the continuation matrix — not independently preregistered. "
  + "Simulated executable bids with STANDARD taker fees and delay sensitivity; "
  + "zero-delay is an idealized reference, not proof of tradability. "
  + "Not an exit-policy fit, not independent confirmation, not demonstrated "
  + "strategy profitability. G≤8 day clusters remain fragile.";

/** Matrix parent (PR #141). */
export const EXEC_AWARE_MATRIX_PARENT_ARTIFACT_DIR =
  "data/research-results/external-kalshi-data-audit/post-plus5-continuation-matrix-v0" as const;

export const EXEC_AWARE_MATRIX_PARENT_STUDY_ID =
  "kalshi-kxbtc15m-post-plus5-continuation-matrix-v0" as const;

export const EXEC_AWARE_MATRIX_PARENT_MERGE_COMMIT =
  "504648c35afeeca73324badb3082eaf066071893" as const;

export const EXEC_AWARE_MATRIX_PARENT_EXACT_HEAD =
  "18e082573a677a122be126bfb9ce43489e8b7d1e" as const;

/** Causal-path artifacts + quote cache (PR #140). */
export const EXEC_AWARE_CAUSAL_PARENT_ARTIFACT_DIR =
  POST_PLUS5_PARENT_ARTIFACT_DIR;

export const EXEC_AWARE_EXPECTED_PARENT = POST_PLUS5_EXPECTED_PARENT;

export const EXEC_AWARE_QUOTE_CACHE_ENRICHMENT_REASON =
  POST_PLUS5_QUOTE_CACHE_ENRICHMENT_REASON;

/**
 * Outcome-informed exploratory policies (disclose: selected after #141 matrix).
 * Targets relative to original reference entry ask; fixed givebacks relative
 * to actual landmark bid (overshoot retained).
 */
export const EXEC_AWARE_POLICIES = [
  {
    id: "liquidate",
    label: "Immediate liquidation at landmark",
    kind: "liquidate",
    targetVsEntryCents: null,
    givebackCents: null,
    mode: null,
  },
  {
    id: "cont_p10_gb3_fixed",
    label: "Continue to +10¢ / fixed 3¢ landmark giveback",
    kind: "continuation",
    targetVsEntryCents: 10,
    givebackCents: 3,
    mode: "landmark-fixed",
  },
  {
    id: "cont_p15_gb5_fixed",
    label: "Continue to +15¢ / fixed 5¢ landmark giveback",
    kind: "continuation",
    targetVsEntryCents: 15,
    givebackCents: 5,
    mode: "landmark-fixed",
  },
  {
    id: "cont_p20_gb5_fixed",
    label: "Continue to +20¢ / fixed 5¢ landmark giveback",
    kind: "continuation",
    targetVsEntryCents: 20,
    givebackCents: 5,
    mode: "landmark-fixed",
  },
  {
    id: "cont_p30_gb10_fixed",
    label: "Continue to +30¢ / fixed 10¢ landmark giveback",
    kind: "continuation",
    targetVsEntryCents: 30,
    givebackCents: 10,
    mode: "landmark-fixed",
  },
  {
    id: "cont_p15_gb5_trail",
    label: "Continue to +15¢ / 5¢ running-peak trailing giveback",
    kind: "continuation",
    targetVsEntryCents: 15,
    givebackCents: 5,
    mode: "trailing-peak",
  },
] as const;

export type ExecAwarePolicyId = (typeof EXEC_AWARE_POLICIES)[number]["id"];

export const EXEC_AWARE_DELAY_MS = [0, 1000, 3000, 5000] as const;
export type ExecAwareDelayMs = (typeof EXEC_AWARE_DELAY_MS)[number];

/** Primary one-contract; five-contract displayed-depth sensitivity. */
export const EXEC_AWARE_QUANTITIES = [1, 5] as const;
export type ExecAwareQuantity = (typeof EXEC_AWARE_QUANTITIES)[number];

/** Reuse M15/M16 response match tolerance for delayed-fill observability. */
export const EXEC_AWARE_OBSERVABILITY_TOLERANCE_MS =
  RESPONSE_MATCH_TOLERANCE_MS;

export const EXEC_AWARE_MATERIALITY = {
  meanIncrementalCents: 3,
  minNForContrast: 20,
  minGForContrast: 4,
} as const;

export const EXEC_AWARE_POLICY_SELECTION_DISCLOSURE =
  "Candidate continuation policies were chosen after inspecting the PR #141 "
  + "target×giveback matrix (outcome-informed exploratory selections). They are "
  + "not independently preregistered hypotheses. Do not search additional "
  + "target/stop combinations to rescue disappointing results.";
