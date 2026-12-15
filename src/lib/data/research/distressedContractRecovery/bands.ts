import {
  PRICE_BANDS,
  REMAINING_TIME_BUCKETS,
  type PriceBandId,
  type RemainingTimeBucketId,
} from "./spec";

export function classifyPriceBand(askCents: number): PriceBandId | null {
  if (!Number.isFinite(askCents) || askCents < 0) return null;
  for (const band of PRICE_BANDS) {
    if (askCents > band.minExclusive && askCents <= band.maxInclusive) {
      return band.id;
    }
  }
  return null;
}

export function classifyRemainingTime(
  remainingMs: number,
): RemainingTimeBucketId | null {
  if (!Number.isFinite(remainingMs) || remainingMs < 0) return null;
  for (const b of REMAINING_TIME_BUCKETS) {
    if (remainingMs >= b.minMsInclusive && remainingMs < b.maxMsExclusive) {
      return b.id;
    }
  }
  return null;
}

/** Forbidden holdout calendar day (UTC YYYY-MM-DD). */
export function isForbiddenHoldoutUtcDay(day: string): boolean {
  return (
    day === "2026-12-12" || day === "2026-12-13" || day === "2026-12-14"
  );
}

export function utcDayFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function assertNotHoldoutDay(ms: number): void {
  const day = utcDayFromMs(ms);
  if (isForbiddenHoldoutUtcDay(day)) {
    throw new Error(
      `distressed-recovery: refusing holdout UTC day ${day}`,
    );
  }
}
