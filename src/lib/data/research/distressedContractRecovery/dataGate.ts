/**
 * Fail-closed private-data gate. Never invent KE parquet or TradesViz artifacts.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  DISTRESSED_RECOVERY_STUDY_ID,
  FORBIDDEN_HOLDOUT_UTC_DAYS,
  PRIVATE_OUT_DIR,
} from "./spec";
import { isForbiddenHoldoutUtcDay } from "./bands";

export type DataPlaneStatus =
  | "ready"
  | "insufficient_data"
  | "holdout_contamination_risk";

export type DistressedDataGateReport = {
  studyId: typeof DISTRESSED_RECOVERY_STUDY_ID;
  status: DataPlaneStatus;
  privateOutDir: typeof PRIVATE_OUT_DIR;
  kalshiEyeParquetDir: string;
  tradesVizReportsDir: string;
  keParquetPresent: boolean;
  tradesVizEpisodesPresent: boolean;
  tradesVizEnv: {
    apiKey: "present" | "absent";
    accountId: "present" | "absent";
  };
  forbiddenHoldoutDays: readonly string[];
  notes: string[];
};

const DEFAULT_KE =
  "data/local-private/manual-trade-hybrid-pilot/kalshi-eye/parquet";
const DEFAULT_TV_REPORTS =
  "data/local-private/manual-trade-hybrid-pilot/reports";

export function envSecretPresence(
  name: string,
): "present" | "absent" {
  const v = process.env[name];
  return v !== undefined && v !== "" ? "present" : "absent";
}

export function evaluateDistressedDataGate(input?: {
  root?: string;
  keParquetDir?: string;
  tradesVizReportsDir?: string;
}): DistressedDataGateReport {
  const root = input?.root ?? process.cwd();
  const keParquetDir = join(root, input?.keParquetDir ?? DEFAULT_KE);
  const tradesVizReportsDir = join(
    root,
    input?.tradesVizReportsDir ?? DEFAULT_TV_REPORTS,
  );
  const notes: string[] = [];

  const keParquetPresent = existsSync(keParquetDir);
  const episodesPath = join(tradesVizReportsDir, "episodes.json");
  const tradesVizEpisodesPresent = existsSync(episodesPath);

  if (!keParquetPresent) {
    notes.push(
      "Kalshi Eye parquet directory missing — Study A empirics blocked.",
    );
  }
  if (!tradesVizEpisodesPresent) {
    notes.push(
      "TradesViz episodes.json missing — Study B empirics blocked.",
    );
  }

  const tradesVizEnv = {
    apiKey: envSecretPresence("TRADESVIZ_API_KEY"),
    accountId: envSecretPresence("TRADESVIZ_ACCOUNT_ID"),
  };
  if (tradesVizEnv.apiKey === "absent" || tradesVizEnv.accountId === "absent") {
    notes.push(
      "TRADESVIZ_* absent in-process (Cloud env secrets may need a fresh VM). "
        + "CLI-only; do not use MCP auth. Values never logged.",
    );
  }

  // Refuse if any frozen-holdout-day named parquet is present under the KE dir
  // (cheap name check). Study A/B must never ingest ET 2026-11-21..24 /
  // UTC 2026-11-21..25. Empirics use Dec 6–11 SPENT only.
  if (keParquetPresent) {
    const holdoutPrefixes = [
      "bbo-KXBTC15M-",
      "markets-",
      "settlements-",
      "book_snap_1s-KXBTC15M-",
    ] as const;
    for (const day of FORBIDDEN_HOLDOUT_UTC_DAYS) {
      for (const prefix of holdoutPrefixes) {
        const holdoutFile = join(keParquetDir, `${prefix}${day}.parquet`);
        if (existsSync(holdoutFile)) {
          notes.push(
            `Frozen holdout parquet present locally (${holdoutFile}) — `
              + "must not be ingested by this study (ET 2026-11-21..24 / "
              + "UTC 2026-11-21..25).",
          );
          return {
            studyId: DISTRESSED_RECOVERY_STUDY_ID,
            status: "holdout_contamination_risk",
            privateOutDir: PRIVATE_OUT_DIR,
            kalshiEyeParquetDir: keParquetDir,
            tradesVizReportsDir,
            keParquetPresent,
            tradesVizEpisodesPresent,
            tradesVizEnv,
            forbiddenHoldoutDays: FORBIDDEN_HOLDOUT_UTC_DAYS,
            notes,
          };
        }
      }
    }
  }

  const ready = keParquetPresent && tradesVizEpisodesPresent;
  return {
    studyId: DISTRESSED_RECOVERY_STUDY_ID,
    status: ready ? "ready" : "insufficient_data",
    privateOutDir: PRIVATE_OUT_DIR,
    kalshiEyeParquetDir: keParquetDir,
    tradesVizReportsDir,
    keParquetPresent,
    tradesVizEpisodesPresent,
    tradesVizEnv,
    forbiddenHoldoutDays: FORBIDDEN_HOLDOUT_UTC_DAYS,
    notes,
  };
}

export function assertAllowedUtcDay(day: string): void {
  if (isForbiddenHoldoutUtcDay(day)) {
    throw new Error(
      `distressed-recovery: UTC day ${day} is reserved holdout — refuse`,
    );
  }
}
