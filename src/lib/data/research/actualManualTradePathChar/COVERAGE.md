# Full-cohort coverage notes (path-char v0)

Machine-readable coverage lives in the private artifact:

`data/local-private/manual-trade-hybrid-pilot/path-char-v0/coverage.json`

## Expected private outcomes (Dec 6–11 snapshot + local KE BBO)

| Metric | Meaning |
| --- | --- |
| `joined` | Episode has mapped ticker + ≥1 BBO row in local parquet |
| `entryQuoteCoverage` / `exitQuoteCoverage` | As-of executable quote exists at/before fill time |
| `postExitThroughClose` | ≥1 BBO event after exit and at/before ticker close |
| `medianEntryQuoteLagMs` / `medianExitQuoteLagMs` | Execution time − last prior quote `ts_recv` |
| `invalidBookIntervalsTouched` | Count of episodes with ≥1 fail-closed TOB sample in entry→close (null/crossed book); common near open/settlement lifecycle |
| `scaleInOut` / `settlement` / `sameTimestampAmbiguity` | Accounting flags from the hybrid pilot |
| `singleEntry` vs `multiEntry` | Clean two-fill vs scale-in/out cohorts |

Personal trading data and licensed Kalshi Eye parquet remain gitignored. Re-run:

```bash
npm run research:actual-manual-trade-path-char
```
