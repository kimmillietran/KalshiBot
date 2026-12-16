import {
  FORBIDDEN_HOLDOUT_UTC_DAYS,
  SPENT_WINDOW_UTC,
} from "./spec";

export function utcDayFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isForbiddenHoldoutUtcDay(day: string): boolean {
  return (FORBIDDEN_HOLDOUT_UTC_DAYS as readonly string[]).includes(day);
}

export function assertNotHoldoutUtcDay(day: string): void {
  if (isForbiddenHoldoutUtcDay(day)) {
    throw new Error(
      `Holdout UTC day ${day} is forbidden for discretionary-entry v0 empirics`,
    );
  }
}

export function isWithinSpentWindowMs(ms: number): boolean {
  const t = new Date(ms).toISOString();
  return t >= SPENT_WINDOW_UTC.startInclusive && t < SPENT_WINDOW_UTC.endExclusive;
}

export function evaluateDataGate(input: {
  utcDaysTouched: readonly string[];
  parquetPaths: readonly string[];
}): {
  ok: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  for (const day of input.utcDaysTouched) {
    if (isForbiddenHoldoutUtcDay(day)) {
      reasons.push(`forbidden_holdout_day:${day}`);
    }
  }
  for (const p of input.parquetPaths) {
    if (/2026-11-2[1-5]/.test(p)) {
      reasons.push(`forbidden_holdout_path:${p}`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}
