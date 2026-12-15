# Actual Manual Trade Partial Profit-Taking Comparison v0

Exploratory counterfactual study: would predetermined partial-profit rules have
improved outcomes of **actual** BTC15M entries?

Entries stay fixed. Policies B0/B1/B2 and PP1–PP4 are frozen in `spec.ts` /
`SPEC.md` before outcomes. Integer allocation rules live in `integerQty.ts`.

## Run (private)

```bash
npm run research:actual-manual-trade-partial-profit-compare
```

Reads corrected path-char-v0 metrics + KE change-BBO under `data/local-private/`
(shared RO). Writes only to `data/local-private-out/partial-profit-compare-v0/`.

## Parallelism

Runs independently of exit-policy-v0. Mirrors fee/delay/terminal/missing-book
semantics; recomputes B1/B2 rather than importing the sibling branch. See
`DEPENDENCY.md`.

## Not in scope

Threshold search, adaptive policies, live trading, new downloads, sealed-outcome
opens, or promoting a policy from this exploratory Dec cohort.
