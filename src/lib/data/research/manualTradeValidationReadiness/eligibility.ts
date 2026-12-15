import {
  EXPLORATORY_PILOT_WINDOW_UTC,
  EXPLORATORY_TRADING_DATES_ET,
  PROPOSED_HOLDOUT_UTC_DAYS_PENDING_TV,
} from "./spec";

const EXPLORATORY_ET = new Set<string>(EXPLORATORY_TRADING_DATES_ET);

export function isExploratoryTradingDateEt(dateEt: string): boolean {
  return EXPLORATORY_ET.has(dateEt);
}

/** Holdout-eligible ET date: not in exploratory trading-date set. */
export function isHoldoutEligibleTradingDateEt(dateEt: string): boolean {
  return !isExploratoryTradingDateEt(dateEt);
}

export function isInsideExploratoryPilotWindowUtc(isoUtc: string): boolean {
  const t = Date.parse(isoUtc);
  if (!Number.isFinite(t)) return false;
  const start = Date.parse(EXPLORATORY_PILOT_WINDOW_UTC.startInclusive);
  const end = Date.parse(EXPLORATORY_PILOT_WINDOW_UTC.endExclusive);
  return t >= start && t < end;
}

/**
 * Propose UTC download days for a candidate holdout window.
 * Does not assert TradesViz trade presence.
 */
export function proposedHoldoutUtcDays(): readonly string[] {
  return PROPOSED_HOLDOUT_UTC_DAYS_PENDING_TV;
}

export type EpisodeEligibility = {
  eligible: boolean;
  reasons: string[];
};

/**
 * Intent-to-treat single-entry join eligibility for holdout (mirrors #150/#147).
 * Outcomes must not be used to select inclusion.
 */
export function classifyHoldoutEpisodeEligibility(input: {
  coverageStatus: string;
  cohortKind: string;
  tradingDateEt: string;
}): EpisodeEligibility {
  const reasons: string[] = [];
  if (input.coverageStatus !== "joined") {
    reasons.push("coverage_not_joined");
  }
  if (input.cohortKind !== "single_entry") {
    reasons.push("not_single_entry");
  }
  if (!isHoldoutEligibleTradingDateEt(input.tradingDateEt)) {
    reasons.push("exploratory_trading_date_et");
  }
  return { eligible: reasons.length === 0, reasons };
}
