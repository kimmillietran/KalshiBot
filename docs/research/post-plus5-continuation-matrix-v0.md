# Post-+5¢ continuation matrix v0

Follow-up to `causal-path-characterization-v0` (PR #140 merge `723221d`).

**Question:** After the first executable +5¢ landmark, what is the trade-off between
further favorable targets and giveback of accrued profit?

Not an exit-policy fit. Immediate liquidation at the observed landmark bid is the baseline.

## Dependency gate

- Requires PR #140 merged at exact reviewed head `36a3d7e` / merge `723221d`.
- Reuses parent artifacts; enriches post-landmark paths from parent sparse quote cache
  because subsampled `path-events.jsonl.gz` cannot support fine giveback grids.

## Run

```bash
npm run research:post-plus5-continuation-matrix
```

Artifacts: `data/research-results/external-kalshi-data-audit/post-plus5-continuation-matrix-v0/`
