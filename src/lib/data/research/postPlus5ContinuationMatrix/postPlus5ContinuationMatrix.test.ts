/**
 * Hermetic tests for post-+5 target/giveback matrix semantics.
 */
import { describe, expect, it } from "vitest";

import {
  computeTargetGivebackMatrix,
  findPlus5Landmark,
  isStructurallyUnreachableTarget,
} from "./matrix";
import type { LandmarkRecord, PathPrint } from "./types";

function baseLandmark(over: Partial<LandmarkRecord> = {}): LandmarkRecord {
  return {
    marketTicker: "M",
    utcDayKey: "2026-08-17",
    side: "YES",
    observationTimestampMs: 1_000_000,
    closeTimeMs: 1_600_000,
    referenceAskCents: 47,
    referenceBidCents: 46,
    landmarkTimestampMs: 1_010_000,
    landmarkBidCents: 52,
    landmarkAskRefExcCents: 5,
    timeToPlus5Ms: 10_000,
    remainingTteMs: 590_000,
    entrySignedTrendSep: 0.5,
    entryEfficiency15: 0.4,
    entryVolLevel: 0.001,
    entryVolChange: 0,
    entryPullbackDepth: 0.2,
    entrySpreadCents: 1,
    entryMinBookSize: 10,
    entryAskBandId: "ask_40_to_60",
    entryTteBandId: "tte_360_600",
    entryF2: "mid",
    entryF1Class: "moderateFavorable",
    updatedSignedTrendSep: 0.5,
    updatedEfficiency15: 0.4,
    spreadAtLandmarkCents: 1,
    minBookSizeAtLandmark: 10,
    atrBufferEntry: 1,
    settlementResult: null,
    ...over,
  };
}

describe("postPlus5ContinuationMatrix", () => {
  it("retains overshoot landmark bid rather than assuming entry+5", () => {
    const prints: PathPrint[] = [
      {
        timestampMs: 1_005_000,
        executableBidCents: 54,
        spreadCents: 1,
        bidSize: 5,
        askSize: 5,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
    ];
    const lm = findPlus5Landmark({
      referenceAskCents: 47,
      observationTimestampMs: 1_000_000,
      prints,
    });
    expect(lm).toEqual({
      timestampMs: 1_005_000,
      bidCents: 54,
      askRefExcCents: 7,
    });
  });

  it("marks already-satisfied when landmark overshoots target", () => {
    const row = computeTargetGivebackMatrix({
      landmark: baseLandmark({ landmarkBidCents: 75, landmarkAskRefExcCents: 28 }),
      prints: [],
    });
    const cell = row.find(
      (c) =>
        c.mode === "landmark-fixed"
        && c.targetVsEntryCents === 20
        && c.givebackCents === 5,
    );
    expect(cell?.status).toBe("already-satisfied-at-landmark");
  });

  it("marks structurally unreachable +30 from 80¢ ask", () => {
    expect(isStructurallyUnreachableTarget(80, 30)).toBe(true);
    const row = computeTargetGivebackMatrix({
      landmark: baseLandmark({
        referenceAskCents: 80,
        landmarkBidCents: 85,
        landmarkAskRefExcCents: 5,
      }),
      prints: [],
    });
    const cell = row.find(
      (c) => c.targetVsEntryCents === 30 && c.mode === "landmark-fixed",
    );
    expect(cell?.status).toBe("structurally-unreachable");
  });

  it("distinguishes landmark-fixed giveback from trailing-peak giveback", () => {
    const prints: PathPrint[] = [
      {
        timestampMs: 1_020_000,
        executableBidCents: 60,
        spreadCents: 1,
        bidSize: 5,
        askSize: 5,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
      {
        timestampMs: 1_030_000,
        executableBidCents: 55,
        spreadCents: 1,
        bidSize: 5,
        askSize: 5,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
    ];
    // Landmark 52; peak 60; fixed 5¢ stop at 47; trailing 5¢ stop at 55 after peak.
    // At 55: fixed not hit (55>47); trailing hit (55<=55).
    const row = computeTargetGivebackMatrix({
      landmark: baseLandmark(),
      prints,
    });
    const fixed = row.find(
      (c) =>
        c.mode === "landmark-fixed"
        && c.targetVsEntryCents === 30
        && c.givebackCents === 5,
    );
    const trail = row.find(
      (c) =>
        c.mode === "trailing-peak"
        && c.targetVsEntryCents === 30
        && c.givebackCents === 5,
    );
    expect(fixed?.status).toBe("neither-by-close");
    expect(trail?.status).toBe("giveback-first");
    expect(trail?.crossingBidCents).toBe(55);
  });

  it("reports favorable-first with overshoot crossing bid", () => {
    const prints: PathPrint[] = [
      {
        timestampMs: 1_020_000,
        executableBidCents: 63,
        spreadCents: 1,
        bidSize: 4,
        askSize: 4,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
    ];
    // A0=47, target +15 → 62; print 63 overshoots.
    const row = computeTargetGivebackMatrix({
      landmark: baseLandmark(),
      prints,
    });
    const cell = row.find(
      (c) =>
        c.mode === "landmark-fixed"
        && c.targetVsEntryCents === 15
        && c.givebackCents === 5,
    );
    expect(cell?.status).toBe("favorable-first");
    expect(cell?.crossingBidCents).toBe(63);
    expect(cell?.incrementalVsLandmarkCents).toBe(11);
  });

  it("keeps giveback crossing bid when a later print also hits target", () => {
    // Landmark 52; gb5 stop at 47. Giveback at t+10s, then target +15 (62) at t+20s.
    const prints: PathPrint[] = [
      {
        timestampMs: 1_020_000,
        executableBidCents: 47,
        spreadCents: 1,
        bidSize: 5,
        askSize: 5,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
      {
        timestampMs: 1_030_000,
        executableBidCents: 70,
        spreadCents: 1,
        bidSize: 5,
        askSize: 5,
        gap: false,
        chainBreak: false,
        failClosed: false,
      },
    ];
    const row = computeTargetGivebackMatrix({
      landmark: baseLandmark(),
      prints,
    });
    const cell = row.find(
      (c) =>
        c.mode === "landmark-fixed"
        && c.targetVsEntryCents === 15
        && c.givebackCents === 5,
    );
    expect(cell?.status).toBe("giveback-first");
    expect(cell?.tauGivebackMs).toBe(10_000);
    expect(cell?.tauTargetMs).toBe(20_000);
    expect(cell?.crossingBidCents).toBe(47);
    expect(cell?.incrementalVsLandmarkCents).toBe(-5);
  });
});
