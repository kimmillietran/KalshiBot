import {
  EXPLORATORY_PILOT_WINDOW_UTC,
  EXPLORATORY_TRADING_DATES_ET,
  FROZEN_HOLDOUT_TRADING_DATES_ET,
  FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS,
  PROPOSED_HOLDOUT_UTC_DAYS_PENDING_TV,
} from "./spec";

const EXPLORATORY_ET = new Set<string>(EXPLORATORY_TRADING_DATES_ET);
const FROZEN_HOLDOUT_ET = new Set<string>(FROZEN_HOLDOUT_TRADING_DATES_ET);
const FROZEN_HOLDOUT_UTC = new Set<string>(FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS);

export function isExploratoryTradingDateEt(dateEt: string): boolean {
  return EXPLORATORY_ET.has(dateEt);
}

/** Holdout-eligible ET date: not in exploratory trading-date set. */
export function isHoldoutEligibleTradingDateEt(dateEt: string): boolean {
  return !isExploratoryTradingDateEt(dateEt);
}

/** True when ET trading date is in the user-approved frozen holdout cohort. */
export function isFrozenHoldoutTradingDateEt(dateEt: string): boolean {
  return FROZEN_HOLDOUT_ET.has(dateEt);
}

/** True when UTC calendar day is in the frozen KE download day list. */
export function isFrozenHoldoutUtcDownloadDay(day: string): boolean {
  return FROZEN_HOLDOUT_UTC.has(day);
}

export function isInsideExploratoryPilotWindowUtc(isoUtc: string): boolean {
  const t = Date.parse(isoUtc);
  if (!Number.isFinite(t)) return false;
  const start = Date.parse(EXPLORATORY_PILOT_WINDOW_UTC.startInclusive);
  const end = Date.parse(EXPLORATORY_PILOT_WINDOW_UTC.endExclusive);
  return t >= start && t < end;
}

/**
 * Rejected primary-candidate UTC days (post-pilot; zero TV fills).
 * Prefer {@link frozenHoldoutUtcDownloadDays} for authorized downloads.
 */
export function proposedHoldoutUtcDays(): readonly string[] {
  return PROPOSED_HOLDOUT_UTC_DAYS_PENDING_TV;
}

/** User-approved frozen UTC download days (exactly five; do not widen silently). */
export function frozenHoldoutUtcDownloadDays(): readonly string[] {
  return FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS;
}

/** User-approved frozen ET trading dates for ITT holdout. */
export function frozenHoldoutTradingDatesEt(): readonly string[] {
  return FROZEN_HOLDOUT_TRADING_DATES_ET;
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
  if (!isFrozenHoldoutTradingDateEt(input.tradingDateEt)) {
    reasons.push("not_frozen_holdout_trading_date_et");
  }
  return { eligible: reasons.length === 0, reasons };
}
