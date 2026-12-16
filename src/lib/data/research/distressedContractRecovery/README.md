# Distressed Contract Recovery & Bounded Averaging Down v0

Exploratory research harness. **Not** live-trading authorization.

Frozen Project-store docs (user-facing):

- `docs/distressed-contract-recovery-frozen-spec-v0.md` (Project Agent Store)
- `docs/distressed-contract-recovery-data-audit-v0.md` (Project Agent Store)

## What this module does

| Study | Question |
| --- | --- |
| **A** | Do deeply discounted YES/NO asks (≤1¢ / ≤2¢ / ≤5¢) show executable bid recoveries that justify small acquisition cost? |
| **B** | Conditional on an actual open manual position whose held-side bid first hits ≤2¢, does +1/+2 add improve incremental EV vs matched no-add? |

Lowering average entry alone is **not** the success criterion.

## Run

```bash
npm run research:distressed-contract-recovery
```

Requires private SPENT inputs under `data/local-private/manual-trade-hybrid-pilot/`
(KE change-BBO parquet + corrected TradesViz episode joins). Writes only to
`data/local-private-out/distressed-contract-recovery-v0/`.

Without private data the CLI **fail-closes** with
`Insufficient data or execution fidelity` and does not invent observations.

### Fences

- Allowed: exploratory Dec 6–11 / pilot UTC `[2026-12-06, 2026-12-12)`
- Forbidden: frozen retrospective holdout UTC `2026-11-21`–`2026-11-25`
  (ET trading Nov 21–24) and unused primary-candidate UTC `2026-12-12`–`2026-12-14`
- No new paid downloads; no live orders; M17 settlement-state stays paused
- Sub-cent prices preserved (do not use shared `Math.round` cents adapter)
- TradesViz: CLI only; never print secret values

## Tests

```bash
npx vitest run src/lib/data/research/distressedContractRecovery/distressedContractRecovery.test.ts
```
