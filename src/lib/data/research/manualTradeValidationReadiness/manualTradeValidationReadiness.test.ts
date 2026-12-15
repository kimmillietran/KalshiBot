import { describe, expect, it } from "vitest";
import {
  EXPLORATORY_TRADING_DATES_ET,
  HOLDOUT_FROZEN_POLICY_IDS,
  HOLDOUT_EXECUTION_DELAYS_MS,
  classifyHoldoutEpisodeEligibility,
  isHoldoutEligibleTradingDateEt,
  isInsideExploratoryPilotWindowUtc,
  proposedHoldoutUtcDays,
} from "./index";

describe("manualTradeValidationReadiness", () => {
  it("marks Dec exploratory ET dates ineligible for holdout", () => {
    for (const d of EXPLORATORY_TRADING_DATES_ET) {
      expect(isHoldoutEligibleTradingDateEt(d)).toBe(false);
    }
    expect(isHoldoutEligibleTradingDateEt("2026-12-12")).toBe(true);
    expect(isHoldoutEligibleTradingDateEt("2026-11-20")).toBe(true);
  });

  it("detects exploratory pilot UTC window bounds", () => {
    expect(isInsideExploratoryPilotWindowUtc("2026-12-06T00:00:00.000Z")).toBe(true);
    expect(isInsideExploratoryPilotWindowUtc("2026-12-11T23:59:59.000Z")).toBe(true);
    expect(isInsideExploratoryPilotWindowUtc("2026-12-12T00:00:00.000Z")).toBe(false);
    expect(isInsideExploratoryPilotWindowUtc("2026-12-05T23:59:59.000Z")).toBe(false);
  });

  it("freezes #150 policy ids and delays", () => {
    expect([...HOLDOUT_FROZEN_POLICY_IDS]).toEqual([
      "P0", "P1", "P2", "P3", "P4", "P5", "P6",
    ]);
    expect([...HOLDOUT_EXECUTION_DELAYS_MS]).toEqual([0, 250, 1000, 3000]);
  });

  it("classifies ITT single-entry holdout eligibility without outcomes", () => {
    expect(
      classifyHoldoutEpisodeEligibility({
        coverageStatus: "joined",
        cohortKind: "single_entry",
        tradingDateEt: "2026-12-13",
      }).eligible,
    ).toBe(true);

    const bad = classifyHoldoutEpisodeEligibility({
      coverageStatus: "joined",
      cohortKind: "multi_entry",
      tradingDateEt: "2026-12-08",
    });
    expect(bad.eligible).toBe(false);
    expect(bad.reasons).toContain("not_single_entry");
    expect(bad.reasons).toContain("exploratory_trading_date_et");
  });

  it("proposes post-pilot UTC days pending TradesViz confirmation", () => {
    const days = proposedHoldoutUtcDays();
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) {
      expect(isInsideExploratoryPilotWindowUtc(`${d}T12:00:00.000Z`)).toBe(false);
    }
  });
});
