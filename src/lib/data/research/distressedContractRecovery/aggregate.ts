import type { StudyAPathMetrics } from "./studyA";
import type { StudyBArmResult } from "./studyB";
import { RECOVERY_TARGETS_CENTS } from "./spec";

export type StudyAAggregate = {
  nOpportunities: number;
  nMarkets: number;
  nSettlementWin: number;
  nSettlementLose: number;
  nUnresolved: number;
  recoveryHitRates: Record<string, number>;
  meanSettlementNet: number | null;
  claimClass:
    | "lower_average_cost_only"
    | "higher_potential_payout_only"
    | "greater_chance_recover_original_only"
    | "positive_incremental_ev"
    | "no_economically_useful_evidence"
    | "insufficient_data_or_execution_fidelity"
    | "exploratory_promise_warranting_independent_confirmation";
};

export function aggregateStudyA(
  rows: readonly StudyAPathMetrics[],
): StudyAAggregate {
  const markets = new Set(rows.map((r) => r.opportunity.marketTicker));
  let win = 0;
  let lose = 0;
  let unresolved = 0;
  let settleSum = 0;
  let settleN = 0;
  const hits: Record<string, number> = {};
  for (const t of RECOVERY_TARGETS_CENTS) hits[String(t)] = 0;

  for (const r of rows) {
    if (r.settlement === "win") win += 1;
    else if (r.settlement === "lose") lose += 1;
    else unresolved += 1;
    if (r.settlementPnlDollars !== null) {
      settleSum += r.settlementPnlDollars;
      settleN += 1;
    }
    for (const rec of r.recoveries) {
      // Hit rates are executable recoveries only (first-passage + depth).
      if (rec.reached && rec.depthFeasible === true) {
        hits[String(rec.targetCents)] += 1;
      }
    }
  }

  const n = rows.length;
  const recoveryHitRates: Record<string, number> = {};
  for (const t of RECOVERY_TARGETS_CENTS) {
    recoveryHitRates[String(t)] = n > 0 ? hits[String(t)] / n : 0;
  }

  return {
    nOpportunities: n,
    nMarkets: markets.size,
    nSettlementWin: win,
    nSettlementLose: lose,
    nUnresolved: unresolved,
    recoveryHitRates,
    meanSettlementNet: settleN > 0 ? settleSum / settleN : null,
    // Empirics decide; default for empty / pre-empiric runs:
    claimClass:
      n === 0
        ? "insufficient_data_or_execution_fidelity"
        : "no_economically_useful_evidence",
  };
}

export type StudyBAggregate = {
  nEpisodes: number;
  meanPairedDeltaA1: number | null;
  meanPairedDeltaA2: number | null;
  nWorthlessAddsA1: number;
  nWorthlessAddsA2: number;
  claimClass: StudyAAggregate["claimClass"];
};

export function aggregateStudyB(
  episodeArmRows: readonly (readonly StudyBArmResult[])[],
): StudyBAggregate {
  const n = episodeArmRows.length;
  let sumA1 = 0;
  let sumA2 = 0;
  let nA1 = 0;
  let nA2 = 0;
  let worthlessA1 = 0;
  let worthlessA2 = 0;
  for (const arms of episodeArmRows) {
    for (const a of arms) {
      // Require a marked add-leg net so failed exits do not bias Δ toward 0.
      if (a.armId === "A1" && a.addFilled && a.addNetDollars !== null) {
        sumA1 += a.pairedDeltaVsB0;
        nA1 += 1;
        if (a.worthlessAdd) worthlessA1 += 1;
      }
      if (a.armId === "A2" && a.addFilled && a.addNetDollars !== null) {
        sumA2 += a.pairedDeltaVsB0;
        nA2 += 1;
        if (a.worthlessAdd) worthlessA2 += 1;
      }
    }
  }
  return {
    nEpisodes: n,
    meanPairedDeltaA1: nA1 > 0 ? sumA1 / nA1 : null,
    meanPairedDeltaA2: nA2 > 0 ? sumA2 / nA2 : null,
    nWorthlessAddsA1: worthlessA1,
    nWorthlessAddsA2: worthlessA2,
    claimClass:
      n === 0
        ? "insufficient_data_or_execution_fidelity"
        : "no_economically_useful_evidence",
  };
}

/** Explicit Cloud / no-private-data verdict helper. */
export function insufficientDataVerdict(): {
  verdict: "Insufficient data or execution fidelity";
  claimClass: StudyAAggregate["claimClass"];
} {
  return {
    verdict: "Insufficient data or execution fidelity",
    claimClass: "insufficient_data_or_execution_fidelity",
  };
}
