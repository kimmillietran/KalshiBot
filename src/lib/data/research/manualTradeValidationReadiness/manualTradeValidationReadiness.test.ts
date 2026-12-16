import { describe, expect, it } from "vitest";
import {
  EXPLORATORY_TRADING_DATES_ET,
  FROZEN_HOLDOUT_TRADING_DATES_ET,
  FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS,
  HOLDOUT_FROZEN_POLICY_IDS,
  HOLDOUT_EXECUTION_DELAYS_MS,
  classifyHoldoutEpisodeEligibility,
  frozenHoldoutTradingDatesEt,
  frozenHoldoutUtcDownloadDays,
  isFrozenHoldoutTradingDateEt,
  isFrozenHoldoutUtcDownloadDay,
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

  it("locks frozen holdout ET + UTC download days", () => {
    expect([...frozenHoldoutTradingDatesEt()]).toEqual([
      ...FROZEN_HOLDOUT_TRADING_DATES_ET,
    ]);
    expect([...frozenHoldoutUtcDownloadDays()]).toEqual([
      ...FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS,
    ]);
    expect(frozenHoldoutUtcDownloadDays()).toHaveLength(5);
    expect(isFrozenHoldoutTradingDateEt("2026-11-21")).toBe(true);
    expect(isFrozenHoldoutTradingDateEt("2026-11-25")).toBe(false);
    expect(isFrozenHoldoutUtcDownloadDay("2026-11-25")).toBe(true);
    expect(isFrozenHoldoutUtcDownloadDay("2026-11-26")).toBe(false);
  });

  it("classifies ITT single-entry holdout eligibility without outcomes", () => {
    expect(
      classifyHoldoutEpisodeEligibility({
        coverageStatus: "joined",
        cohortKind: "single_entry",
        tradingDateEt: "2026-11-22",
      }).eligible,
    ).toBe(true);

    const rejectedDec = classifyHoldoutEpisodeEligibility({
      coverageStatus: "joined",
      cohortKind: "single_entry",
      tradingDateEt: "2026-12-13",
    });
    expect(rejectedDec.eligible).toBe(false);
    expect(rejectedDec.reasons).toContain("not_frozen_holdout_trading_date_et");

    const bad = classifyHoldoutEpisodeEligibility({
      coverageStatus: "joined",
      cohortKind: "multi_entry",
      tradingDateEt: "2026-12-08",
    });
    expect(bad.eligible).toBe(false);
    expect(bad.reasons).toContain("not_single_entry");
    expect(bad.reasons).toContain("exploratory_trading_date_et");
    expect(bad.reasons).toContain("not_frozen_holdout_trading_date_et");
  });

  it("retains rejected primary-candidate UTC days for documentation", () => {
    const days = proposedHoldoutUtcDays();
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) {
      expect(isInsideExploratoryPilotWindowUtc(`${d}T12:00:00.000Z`)).toBe(false);
      expect(isFrozenHoldoutUtcDownloadDay(d)).toBe(false);
    }
  });

  it("keeps frozen UTC days aligned with distressed-recovery forbidden fence", async () => {
    const { FORBIDDEN_HOLDOUT_UTC_DAYS, FORBIDDEN_HOLDOUT_ET_DAYS } = await import(
      "@/lib/data/research/distressedContractRecovery"
    );
    expect([...FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS]).toEqual([
      ...FORBIDDEN_HOLDOUT_UTC_DAYS,
    ]);
    expect([...FROZEN_HOLDOUT_TRADING_DATES_ET]).toEqual([
      ...FORBIDDEN_HOLDOUT_ET_DAYS,
    ]);
  });
});
