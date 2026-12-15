# Frozen spec — Actual Manual Trade Partial Profit-Taking Comparison v0

Study id: `actual-manual-trade-partial-profit-compare-v0`

## Research question

Would taking partial profits (then managing the remainder) have improved outcomes of
**actual** BTC15M entries, accounting for fees, depth, delay, and manual complexity?
Entries stay fixed. Exploratory Dec 6–11 cohort — not validation, not live trading.

## Cohort (intent-to-treat)

- Same single-entry joined path-char-v0 cohort (n≈93).
- Do **not** condition on reaching a profit target.
- Report separately: all eligible; qty-sufficient for split; qty-insufficient; ambiguous/unresolved.
- Qty 1 cannot be partially liquidated — keep in ITT; use full-liquidation fallback.

## Baselines

| Id | Rule |
| --- | --- |
| B0 | Actual historical exits |
| B1 | Full liquidation at +5¢ / −10¢ stop |
| B2 | Full liquidation at +10¢ / −10¢ stop |

Reuse fixed exit-policy P2/P4 results when available **and** semantics match; otherwise
recompute with identical fee/delay/terminal rules (mirrored).

## Partial policies (frozen — no extra variants)

| Id | First leg | Remainder | Initial stop | After first partial |
| --- | --- | --- | --- | --- |
| PP1 | 50% @ +5¢ | @ +10¢ | −10¢ | stop unchanged (−10¢) |
| PP2 | 50% @ +5¢ | @ +15¢ | −10¢ | stop → **entry price** (not net breakeven) |
| PP3 | 50% @ +5¢ | @ +20¢ | −10¢ | stop → entry price |
| PP4 | ~75% @ +5¢ | @ +15¢ | −10¢ | stop → entry price |

All thresholds relative to actual entry. Delays: {0, 250, 1000, 3000} ms after each trigger.
Change-BBO only; no passive queue / guaranteed target fills.

## Integer qty

Deterministic before outcomes (see `integerQty.ts`). Example qty=5: 50%→sell 2 keep 3;
75%→sell 3 keep 2. Each valid split keeps ≥1 contract. Too-small → full fallback.

## Terminal / missing book

If neither remainder target nor stop fires by ticker close → side-aligned executable
terminal liquidation (same family as exit-policy-v0). Insufficient depth → unresolved
(no invented fills). No interpolation across fail-closed books. Equal-ts target+stop → ambiguous.

## Fees

- B0: observed.
- Counterfactual legs: allocate observed round-trip fees by liquidated qty / entry qty
  (`modeled_split_roundtrip`); total matches observed when fully liquidated.
- Observed 0 → `unknown_zero` (do not invent taker schedules).

## Outputs

Private only: `data/local-private-out/partial-profit-compare-v0/`.

## Disposition (frozen closeout)

Partial profit-taking does not demonstrate sufficient incremental benefit over simpler
full-liquidation policies on this exploratory cohort. **Do not promote.** No additional
threshold or allocation variants.

## Dependency

Parallel to exit-policy-v0. Mirrors its fee/delay/terminal/missing-book semantics; does not
modify that branch. Shared path-char + `pathMetrics` from `main`. See `DEPENDENCY.md`.
