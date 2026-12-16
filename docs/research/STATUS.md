# Research status (canonical)

Last reconciled against `main` including merges of **PR #144** (intrabar timescale path-char),
**PR #146** (manual-trade hybrid pilot), **PR #147** (actual path-char), **PR #148**
(worktree isolation), **PR #150** (exit-policy compare), **PR #151** (partial profit),
**PR #152** (entry-quality char), and **PR #153** (manual-trade validation readiness).
Open PRs are noted separately and are **not** shipped capabilities until merged.

This file is the living index. Frozen memos under `docs/research/*.md` and historical
`docs/prs/*` remain evidence — do not rewrite their empirics; add superseded notices instead.

## How to read statuses

| Status | Meaning |
| --- | --- |
| **Active** | Further work may proceed under an explicit milestone |
| **Exploratory / do-not-promote** | Descriptive; failure gates or weak incremental info |
| **Stopped / rejected** | Spec closed for the tested claim |
| **Paused / blocked** | Waiting on data, binding, or human decision |
| **Available on main** | Code/docs merged; still may be exploratory |
| **Pending PR** | Implemented on a branch; not yet `main` |

## Research modality distinction

| Modality | Question | Notes |
| --- | --- | --- |
| Generic simulated-entry | If we entered at observed quotes under rule X… | Dominant older harness / atlas / fade family work |
| Actual manual-trade path char | What did the book do around **real** fills? | Hybrid pilot on `main`; deeper cohorts may be pending |
| Execution-aware counterfactual exit | After an entry mark, when did executable bids/asks move? | Must not claim fills would have occurred |
| Independent / prospective validation | Outcome-blind confirmation | Required before promotion language |

**Current direction:** December exploratory manual-trade phase is **closed** (see
[manual-trade-december-closeout-v0.md](manual-trade-december-closeout-v0.md)). Next work,
if any, is preregistered holdout validation or prospective session review — not new
indicators/exits on the Dec cohort. Do not imply profitability.

### Discretionary entry value & timing diagnostic v0 — **Pending PR** (exploratory / do-not-promote)

- **Question:** Do actual Dec 6–11 manual KXBTC15M entries have measurable economic value?
  Timing vs selection vs direction vs management (frozen P3)?
- **Impl:** `src/lib/data/research/discretionaryEntryDiagnostic/`,
  `npm run research:discretionary-entry-diagnostic`
- **Outputs:** `data/local-private-out/discretionary-entry-diagnostic-v0/` (gitignored)
- **Disposition (private empirics):** Interpretation class **E** — stop (provisional until
  private re-run after LRM timing baseline + P3 CPC parity fixes). Absolute P3 EV
  negative; treated underperform matched controls; timing not LODO-robust. See
  [discretionary-entry-diagnostic-v0.md](discretionary-entry-diagnostic-v0.md).
- **Limits:** SPENT Dec only; no Nov holdout entry hypotheses; no new indicators;
  relative ≠ absolute EV; frozen P3 unchanged; timing Δ = delay15−delay0 (not vs fill)

## Landmark lineages (summary)

### Manual-trade hybrid pilot — **Available on main** (exploratory harness)

- **Question:** Can we normalize TradesViz journal fills and join ≤20 in-window episodes to
  Kalshi Eye change-BBO with fail-closed snapshot/join gates?
- **Impl:** `src/lib/data/research/manualTradeHybridPilot/`,
  `npm run research:manual-trade-hybrid-*`
- **Docs:** module README; [../data-sources.md](../data-sources.md)
- **Limits:** Private local data; cross-clock alignment approximate; no live trading;
  extract presence ≠ join; quiet books allowed when temporally covered
- **Further work:** Explicit milestones only (e.g. larger cohorts / path metrics PRs)

### Actual manual-trade path characterization v0 — **Available on main** (exploratory)

- **Question:** What did change-BBO do around actual Dec 6–11 fills (MFE/MAE, first passage, post-exit)?
- **Impl:** `src/lib/data/research/actualManualTradePathChar/`,
  `npm run research:actual-manual-trade-path-char`
- **Limits:** Descriptive only; private artifacts; not live trading

### Actual manual-trade exit-policy comparison v0 — **Available on main** (exploratory / do-not-promote)

- **Question:** Would frozen exit policies (targets/stops/overlays) have changed outcomes vs actual exits?
- **Impl:** `src/lib/data/research/actualManualTradeExitPolicyCompare/`,
  `npm run research:actual-manual-trade-exit-policy-compare`
- **Outputs:** `data/local-private-out/exit-policy-compare-v0/` (gitignored)
- **Limits:** Intent-to-treat single-entry; no threshold search; not an established edge.
  Stops truncate left-tail losses but cut many eventual winners — do-not-promote.

### Actual manual-trade entry quality characterization v0 — **Available on main** (exploratory / do-not-promote)

- **Question:** Are observable technical/market conditions at actual entries associated with
  different subsequent paths and outcomes?
- **Impl:** `src/lib/data/research/actualManualTradeEntryQualityChar/`,
  `npm run research:actual-manual-trade-entry-quality-char`
- **Outputs:** `data/local-private-out/entry-quality-char-v0/` (gitignored)
- **Limits:** Descriptive tertiles/correlations only; completed 1m Coinbase mid bars;
  session mean ≠ VWAP; December cohort already examined — not independent validation

### Actual manual-trade partial profit-taking comparison v0 — **Available on main** (exploratory / do-not-promote)

- **Question:** Would frozen partial-profit rules (PP1–PP4) improve outcomes of actual
  BTC15M entries vs actual exits and full-liquidation baselines, after fees/depth/delay?
- **Impl:** `src/lib/data/research/actualManualTradePartialProfitCompare/`,
  `npm run research:actual-manual-trade-partial-profit-compare`
- **Disposition:** Insufficient incremental benefit vs simpler exits on this cohort.
  **Do not promote.** Phase closed for further PP variants.

### Manual-trade validation readiness v0 — **Available on main** (closeout / spec only)

- **Question:** Close Dec exploratory work; preregister holdout + session-review workflow
  without new empirics or downloads.
- **Impl:** `src/lib/data/research/manualTradeValidationReadiness/`,
  docs `manual-trade-december-closeout-v0.md`,
  `manual-trade-retrospective-holdout-spec-v0.md`,
  `manual-trade-holdout-download-inventory-v0.md`,
  `manual-trade-prospective-session-review-v0.md`
- **Limits:** Frozen holdout ET Nov 21–24 / UTC Nov 21–25 locked in helpers; Dec 12–14
  rejected (zero TV fills); no holdout evaluation / Stage 2 downloads yet; no purchases

### Distressed contract recovery & bounded averaging-down v0 — **Available on main** (exploratory / do-not-promote)

- **Question:** Do deeply discounted YES/NO asks exhibit executable bid recoveries that
  justify small incremental acquisition cost? Does +1/+2 averaging-down on actual open
  positions at held-side bid ≤2¢ improve incremental EV vs matched no-add?
- **Impl:** `src/lib/data/research/distressedContractRecovery/`,
  `npm run research:distressed-contract-recovery`
- **Frozen docs (Project store):** `distressed-contract-recovery-frozen-spec-v0.md`,
  `distressed-contract-recovery-data-audit-v0.md`
- **Outs:** private `data/local-private-out/distressed-contract-recovery-v0/` only
- **Cloud verdict (no private mount):** **Insufficient data or execution fidelity**
- **Limits:** SPENT Dec 6–11 only; frozen holdout ET Nov 21–24 / UTC Nov 21–25
  forbidden (never read); sub-cent preserved in study-local quotes (shared `Math.round`
  cents adapter not used); no threshold search; M17 settlement-state stays paused;
  lowering average entry alone is not success

### Intrabar timescale path characterization v0 — **Available on main** (do-not-promote)

- **Question:** On Friday G≤5 SPENT paths, do provisional EMA-sep / W_liq warnings precede A5?
- **Impl:** `src/lib/data/research/intrabarTimescalePathChar/`,
  `npm run research:intrabar-timescale-path-char`
- **Status:** Exploratory **FAIL / do-not-promote** (instant W_liq FP among continuing winners);
  v0 incremental strata are **TTE-only** (bid-distance at first +5 touch demoted as degenerate)
- **Closeout:** Risk-set ER closeout on pinned artifacts → research branch close recommendation
  (`npm run research:intrabar-riskset-er-closeout`)

### Early-bail warning feasibility — **Available on main** (exploratory)

- See `docs/research/early-bail-warning-feasibility-v0.md` and
  `npm run research:early-bail-warning-feasibility`.

### External BTC delayed-repricing pilot — **Available on main** (pilot / memory-sensitive)

- Docs: `m17-external-btc-delayed-repricing-pilot.md`, memory-repair notes
- Command: `npm run research:external-btc-delayed-repricing-pilot`
- Treat as execution-aware / path study infrastructure; watch local resource limits

### Post-+5 continuation / execution-aware econ — **Available on main** (exploratory)

- Docs: `post-plus5-continuation-matrix-v0.md`, `post-plus5-execution-aware-econ-v0.md`
- Commands: `research:post-plus5-continuation-matrix`, `research:post-plus5-execution-aware-econ`

### Causal path characterization — **Available on main** (exploratory)

- Doc: `causal-path-characterization-v0.md`
- Command: `research:causal-path-characterization`

### Calibration-fade v2 SPENT grid HTS — **Stopped** (tested NO-grid spec)

- Decision: stop pursuing grid-entry CF-v2 NO fade under the tested specification
  (`evidence-against-positive-mean` on the frozen cohort).
- Preserve YES-mirror diagnostic as accounting/execution diagnostic — **not** a new mechanism claim.
- See `docs/research/m17-next-experiment-queue.md` §1–2.

### M17 settlement-state / O6 / BRTI binding — **Paused / blocked**

- O6: `blocked-needs-prospective-evidence`; do not wire `avg_60s_data` into gates without
  explicit human decision.
- Acquisition / path memos: `m17-data-acquisition-feasibility.md`, `m17-path-recommendation.md`,
  `m17-entry-rule-decision-memo.md`, O6 fidelity docs.
- Settlement-state entry remains **paused** pending binding data or a separate human freeze.

### Microstructure / momentum families (M13–M16 era) — **Mostly closed or gated**

- TOB momentum, spread/liquidity microstructure, M15 taker cost floor, M16 side-invariant
  reversal / evidence contracts: see respective `docs/research/m14-*`, `m15-*`, `m16-*` and
  `package.json` scripts. Do not reopen without reading the family verdict / evidence contract.

### Older atlas / harness / hypothesis factory (M6–M11) — **Historical platform**

- Mispricing atlas, lead-lag, harness, candidate promotion, expansion import, etc. remain as
  tooling. Many ROI / promotion claims are **not** active trading recommendations.
- Prefer `docs/prs/` for provenance; treat dashboards as research UX, not live alpha.

## Open PRs (not on `main` at last check)

| PR | Topic | Doc rule |
| --- | --- | --- |
| **#154** | Distressed contract recovery & bounded averaging-down v0 | Do not document as shipped until merged; Cloud verdict = insufficient data |

Re-check with `gh pr view` / forge tools before asserting availability.

## Authorized vs merely proposed

- **Authorized:** work described by an explicit human/milestone request and not contradicted
  by a stop decision in this file or a frozen memo.
- **Proposed only:** “next experiment” bullets in queues and path recommendations — need a
  new explicit go-ahead.

## Related

- [../architecture.md](../architecture.md)
- [../data-sources.md](../data-sources.md)
- [m17-next-experiment-queue.md](m17-next-experiment-queue.md)
- [m17-path-recommendation.md](m17-path-recommendation.md)
