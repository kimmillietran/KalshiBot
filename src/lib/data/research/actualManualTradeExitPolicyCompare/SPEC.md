# Frozen spec — Actual Manual Trade Exit-Policy Comparison v0

Study id: `actual-manual-trade-exit-policy-compare-v0`

## Research question

Would alternative exit management have improved outcomes of actual BTC15M entries,
accounting for execution feasibility, fees, and risk? Entries stay fixed.

## Cohort

- Eligible: all **single-entry** episodes from path-char-v0 with `coverageStatus=joined`
  (n≈93). Intent-to-treat — no selection on future favorable moves.
- Multi-entry: coverage diagnostics only (not policy P&L).
- Stratify by: tradingDateEt, sizeRegime, entryPriceRegime, remainingMsAtEntry terciles.

## Policies (frozen)

| Id | Rule |
| --- | --- |
| P0 | Actual historical exits |
| P1 | +5¢ / −5¢ first hit |
| P2 | +5¢ / −10¢ |
| P3 | +10¢ / −5¢ |
| P4 | +10¢ / −10¢ |
| P5 | Overlay: min(actual exit, entry+60s) — **not** standalone. If actual ≤ 60s, keep observed fill (no delay reprice); as-of mark+delay only when forcing exit at +60s. |
| P6 | Passive +10¢; fill only on **trade-through** (mark > +10) with depth ≥ qty |

**Terminal rule:** if no target/stop by ticker close → side-aligned executable liquidation
at close as-of (with delay sensitivity). Insufficient depth → unresolved (no invented fills).

## Execution

- Change-BBO; long exit = YES bid; short exit = YES ask.
- As-of seed at window open; delays {0,250,1000,3000} ms after trigger.
- 0 ms delay = optimistic reference only.
- Stops do **not** fill at trigger price — delayed as-of executable.
- Fees: P0 observed; CF = modeled_split_roundtrip (same total as observed when >0); else unknown_zero.

## Outputs

Private only under `data/local-private-out/exit-policy-compare-v0/` (gitignored).

## Non-goals

No threshold search, adaptive policies, live trading, paid downloads, or promotion to edge.
