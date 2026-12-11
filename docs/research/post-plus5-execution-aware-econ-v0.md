# Post-+5¢ execution-aware economic comparison v0

Follow-up to `post-plus5-continuation-matrix-v0` (PR #141 merge `504648c`).

**Question:** After the first executable +5¢ landmark, do selected continuation
policies add fee-aware, delay-sensitive incremental net value versus immediate
liquidation?

Policies are outcome-informed exploratory selections from the #141 matrix — not
independently preregistered hypotheses and not an exit-policy fit.

## Dependency gate

- Requires PR #141 merged (`504648c` / exact head `18e0825`).
- Reuses causal-path (#140) landmarks + sparse quote cache; reads #141 report for
  prior fee-naive incremental table.

## Run

```bash
npm run research:post-plus5-execution-aware-econ
```

Artifacts: `data/research-results/external-kalshi-data-audit/post-plus5-execution-aware-econ-v0/`
