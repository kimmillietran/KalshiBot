/**
 * Distressed Contract Recovery & Bounded Averaging Down v0 runner.
 * Fail-closed without private SPENT inputs — never invents KE/TV artifacts.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  DISTRESSED_DISCLAIMER,
  DISTRESSED_RECOVERY_STUDY_ID,
  DISTRESSED_SELECTION_NOTE,
  DISTRESSED_SPENT_WINDOW_UTC,
  FORBIDDEN_HOLDOUT_UTC_DAYS,
  PRIVATE_OUT_DIR,
  evaluateDistressedDataGate,
  insufficientDataVerdict,
} from "@/lib/data/research/distressedContractRecovery";

function main(): void {
  const gate = evaluateDistressedDataGate();
  const outDir = join(process.cwd(), PRIVATE_OUT_DIR);
  mkdirSync(outDir, { recursive: true });

  const verdict =
    gate.status === "ready"
      ? {
          // Empirics path reserved for authorized private runners; this Cloud
          // checkout ships harness-only until private data is mounted.
          verdict: "Insufficient data or execution fidelity" as const,
          note:
            "Gate reports ready only when private dirs exist; full empirics "
            + "must be executed on an authorized private-data host. This runner "
            + "does not invent parquet/TV rows.",
        }
      : insufficientDataVerdict();

  // Even if directories somehow exist, refuse to run empirics in this harness
  // revision without an explicit --run-empirics flag on a private host.
  const runEmpirics = process.argv.includes("--run-empirics");
  if (gate.status === "holdout_contamination_risk") {
    const report = {
      studyId: DISTRESSED_RECOVERY_STUDY_ID,
      disclaimer: DISTRESSED_DISCLAIMER,
      selectionNote: DISTRESSED_SELECTION_NOTE,
      spentWindow: DISTRESSED_SPENT_WINDOW_UTC,
      forbiddenHoldoutUtcDays: FORBIDDEN_HOLDOUT_UTC_DAYS,
      gate,
      verdict: "Insufficient data or execution fidelity" as const,
      claimClass: "insufficient_data_or_execution_fidelity" as const,
      empiricsExecuted: false,
      reason: "holdout_contamination_risk",
    };
    writeFileSync(join(outDir, "summary.json"), JSON.stringify(report, null, 2));
    console.error(JSON.stringify(report, null, 2));
    process.exit(2);
  }

  if (!runEmpirics || gate.status !== "ready") {
    const report = {
      studyId: DISTRESSED_RECOVERY_STUDY_ID,
      disclaimer: DISTRESSED_DISCLAIMER,
      selectionNote: DISTRESSED_SELECTION_NOTE,
      spentWindow: DISTRESSED_SPENT_WINDOW_UTC,
      forbiddenHoldoutUtcDays: FORBIDDEN_HOLDOUT_UTC_DAYS,
      gate,
      ...verdict,
      claimClass: "insufficient_data_or_execution_fidelity" as const,
      empiricsExecuted: false,
      reason:
        gate.status !== "ready"
          ? "private_spent_inputs_absent"
          : "empirics_flag_not_set_harness_only",
      nextStep:
        "Mount Dec 6–11 KE/TV private artifacts on an authorized runner "
        + "(e.g. MacBook), ensure holdout UTC days are unread, then "
        + "`npm run research:distressed-contract-recovery -- --run-empirics`.",
    };
    writeFileSync(join(outDir, "summary.json"), JSON.stringify(report, null, 2));
    writeFileSync(join(outDir, "data-gate.json"), JSON.stringify(gate, null, 2));
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  // Empirics implementation intentionally not auto-run from Cloud without data.
  // Private-host follow-up wires parquet/TV loaders against the frozen studyA/B APIs.
  const report = {
    studyId: DISTRESSED_RECOVERY_STUDY_ID,
    disclaimer: DISTRESSED_DISCLAIMER,
    gate,
    verdict: "Insufficient data or execution fidelity" as const,
    claimClass: "insufficient_data_or_execution_fidelity" as const,
    empiricsExecuted: false,
    reason: "empirics_loader_not_wired_in_this_pr_pending_private_host",
  };
  writeFileSync(join(outDir, "summary.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main();
