# Preregistered retrospective holdout — manual-trade exit policies

**Study id:** `manual-trade-retrospective-holdout-v0` (not yet executed)  
**Parent closeout:** [manual-trade-december-closeout-v0.md](manual-trade-december-closeout-v0.md)  
**Status:** **SPEC ONLY** — no empirical evaluation, no downloads until authorized.

## Purpose

Independently check whether the exploratory #150 finding — frozen fixed target/stop
policies improve mean paired net vs actual exits after fees/depth/delay — **replicates**
on actual fills outside the examined December window.

This is outcome-blind with respect to holdout path results until the spec is locked and
data authorization is granted.

## Local inventory (existing records only)

| Source | Finding |
| --- | --- |
| TradesViz snapshot `20261215T011343Z` | 152 BTC15M trades; ET opened_at dates **2026-12-05 … 2026-12-10 only** |
| Outside exploratory ET dates on disk | **None** |
| Local KE parquet | UTC 2026-12-06 … 2026-12-11 (pilot extract) |
| KE catalog (metadata) | Kalshi BBO from **2026-10-12**; spot + CF/BRTI from **2026-11-11**; last published at closeout **2026-12-14** |

Private census (gitignored): `data/local-private-out/manual-trade-validation-readiness-v0/tradesviz-date-census.json`.

**Gate:** Exact holdout trading dates cannot be finalized from on-disk TradesViz alone.
Step 0 after authorization: metadata-only TradesViz BTC15M trade list (opened_at dates +
counts; **no** P&L sorting for selection).

## Exact proposed validation dates (pending TV confirmation)

### Primary candidate (post-exploratory)

| Field | Value |
| --- | --- |
| Proposed UTC days | **2026-12-12, 2026-12-13, 2026-12-14** |
| Rationale | After pilot `endExclusive` 2026-12-12; KE published/complete in catalog; not used in #147/#150/#151/#152 empirics |
| Contingent on | ≥1 joined single-entry BTC15M episode with TradesViz fills whose ET trading date is **not** in {2026-12-05 … 2026-12-10} |
| Selection rule | Calendar + KE availability only — **not** historical P&L |

### Secondary expansion (if primary has insufficient n)

- Contiguous UTC days with KE BBO + markets + settlements + spot + `cf_index`, and
  TradesViz fills, preferring **after** 2026-12-14 as days publish, else
  **2026-11-11 … 2026-12-04** (pre-exploratory, spot/BRTI available).
- Still exclude exploratory ET dates above.
- Do not cherry-pick high-P&L days.

### Explicit exclusions

- All exploratory ET trading dates: 2026-12-05 … 2026-12-10.
- Any episode already present in path-char-v0 / exit-policy Dec artifacts.
- Multi-entry episodes (diagnostics only, as in #150).

## Eligibility rules (ITT)

1. TradesViz BTC15M episode with successful join to KE change-BBO (`coverageStatus=joined`).
2. `cohortKind=single_entry` (two-fill flat episodes), same definition as path-char-v0.
3. `tradingDateEt` holdout-eligible per `manualTradeValidationReadiness` helpers.
4. Include unsuccessful trades, structurally unreachable targets, insufficient-depth, and
   unresolved paths in the appropriate denominators (no outcome-based dropping).
5. Do **not** condition inclusion on favorable future movement or profitable actual P&L.

Code: `classifyHoldoutEpisodeEligibility` in
`src/lib/data/research/manualTradeValidationReadiness/`.

## Frozen policies (from #150 — no edits)

| Id | Rule |
| --- | --- |
| P0 | Actual historical exits |
| P1 | +5¢ / −5¢ |
| P2 | +5¢ / −10¢ |
| P3 | +10¢ / −5¢ |
| P4 | +10¢ / −10¢ |
| P5 | Actual exit ∩ 60s max-hold overlay |
| P6 | Passive +10¢ under conservative trade-through |

Terminal treatment: same as #150 (terminal liquidation at close/settlement; insufficient
depth → unresolved; equal-timestamp target/stop → ambiguous).

**No** partial-profit variants (#151 closed as insufficient). **No** new thresholds.

## Execution / fee / depth assumptions (frozen)

- Change-by-change BBO; side-aligned executable prices; as-of seeding; no invented fills.
- Delays: **0, 250, 1000, 3000 ms** (0 = optimistic reference only).
- Fees: observed for actual; modeled split round-trip for counterfactuals (same as #150).
- Insufficient displayed size at execution → unresolved.
- Stops do not assume fill at trigger price.

## Primary and secondary metrics

**Primary (pre-registered):**

1. Paired mean net Δ (policy − actual) for **P3** at delay **250 ms** on resolved ITT paths.
2. Same for P3 at 0 / 1000 / 3000 ms (sensitivity; 0 not decisive).

**Secondary:**

- Max realized loss; win rate; mean/median net; ¢/contract; profit factor.
- Target/stop/terminal/unresolved counts; depth-feasible exit counts.
- Bound: mean net using actual for unresolved.
- Equal-contract normalized nets.
- Date- and market-cluster slices; size-regime slices.
- Share of paired improvement from loss truncation vs extra winners (descriptive).

## Success / failure criteria (preregistered)

Interpret on the holdout **before** opening path outcomes:

| Result | Criterion |
| --- | --- |
| **Replicate (weak)** | P3 paired mean Δ vs actual > 0 at 250 ms **and** at ≥2 of {0,1000,3000} ms on resolved ITT; max loss strictly better (less negative) than P0 |
| **Fail to replicate** | P3 paired mean Δ ≤ 0 at 250 ms, **or** sign flips across delay grid, **or** improvement confined to one date/market cluster with n&lt;10 resolved |
| **Inconclusive** | n_resolved &lt; 30 single-entry joined; or unresolved fraction &gt; 25% of eligible |
| **Never success** | Any threshold retune; excluding losers; promoting live trading |

Failure or weak replicate → **do not promote**; optional prospective paper/manual review only.

## Date / market-cluster sensitivity (required report)

- Per ET trading date paired Δ.
- Per marketTicker concentration (repeated trades ≠ independent).
- Size regimes `qty_1_4` / `qty_5_20` / `qty_21_plus`.
- Do not pool as one strategy without these tables.

## What this spec does not authorize

- Paid or unpaid KE/TradesViz downloads (see inventory doc for the ask).
- Empirical holdout run.
- Indicator/entry-rule validation (#152 stays descriptive).
- Live order placement.
