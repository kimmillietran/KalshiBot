# Prospective session-review workflow (manual / paper)

Reuse existing hybrid-pilot + path-char + exit-policy + entry-quality commands.
**Do not** build another journal, dashboard, or research engine.

Goal: after a trading session, review paths, frozen #150 exits, and sizing — privately.

## Prerequisites

```bash
export KALSHI_AGENT_ID=<unique>
cd <dedicated-builder-worktree>
npm run worktree:preflight -- --expect-root "$PWD" --expect-branch <feature/...> --require-owner
npm run worktree:private-layout   # if needed; outs → data/local-private-out/
```

Credentials for TradesViz REST and Kalshi Eye stay in local env / private config — never commit.

## 1. Ingest a new session (TradesViz)

Snapshot fills for the session window (UTC), then normalize episodes:

```bash
npm run research:manual-trade-hybrid-tv-snapshot
npm run research:manual-trade-hybrid-pilot
```

Confirm private outputs under `data/local-private/manual-trade-hybrid-pilot/`
(`tradesviz/snapshot-*`, `reports/episodes.json`). Spot-check episode counts and dates;
do not commit.

## 2. Obtain required market data (Kalshi Eye)

For the UTC days covering the session (and adjacent if markets span midnight):

```bash
npm run research:manual-trade-hybrid-extract-bbo
```

Pull at least: `bbo` (KXBTC15M), `markets`, `settlements`, `incidents`.
For entry-context review also: `spot` (BTC), `cf_index` (BTC).

Keep parquet under the pilot `kalshi-eye/parquet/` tree (gitignored). Prefer the smallest
day set that covers all episode tickers.

## 3. Path characterization

```bash
npm run research:actual-manual-trade-path-char
```

Review private `path-char-v0/` (or session-tagged out dir if you copy the runner config):
coverage, MFE/MAE, first-passage, size of losers. Descriptive only.

## 4. Frozen exit policies (#150)

```bash
npm run research:actual-manual-trade-exit-policy-compare
```

Compare P0–P6 at delays 0/250/1000/3000 ms. Focus on:

- Paired Δ vs actual for P3 (and whether stops cut left tail).
- Unresolved / insufficient-depth share.
- Date and size strata — do not over-read a single session.

Outputs: `data/local-private-out/exit-policy-compare-v0/` (gitignored).

Skip partial-profit compare (#151 disposition: insufficient incremental benefit) unless
explicitly re-opened as a new milestone.

## 5. Position sizing and rule adherence

```bash
npm run research:actual-manual-trade-entry-quality-char
```

Use for **sizing / context** review (qty tertiles, remaining time, strike distance) —
not for inventing entry indicators. Check whether large losses again coincide with large qty.

Optional checklist (manual):

- [ ] Single-entry vs scale-ins labeled
- [ ] Max qty vs pre-stated personal risk cap
- [ ] Stops/targets if any were intended — vs frozen P1–P4 counterfactuals
- [ ] No live automation enabled

## 6. What not to do

- No threshold search on the new session.
- No promoting a policy from one session.
- No committing private journals, account ids, or KE parquet.
- No live order placement from these reports.

## When further research is justified

Only if: (a) the [holdout spec](manual-trade-retrospective-holdout-spec-v0.md) is authorized
and executed, **and** (b) holdout meets its preregistered replicate criteria, **and**
(c) a new milestone explicitly requests the next question. Otherwise prefer repeating this
session-review loop over expanding the research surface.
