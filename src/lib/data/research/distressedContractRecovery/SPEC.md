# Frozen spec pointer

Canonical frozen specification and data audit live in the Project Agent Store
(user-facing):

- `docs/distressed-contract-recovery-frozen-spec-v0.md`
- `docs/distressed-contract-recovery-data-audit-v0.md`

In-repo constants: `spec.ts` (must not drift from the frozen bands/delays/targets).

## Holdout fence (binding)

| Window | Role |
| --- | --- |
| SPENT empirics | UTC `[2026-12-06, 2026-12-12)` only |
| Frozen holdout (never read) | ET `2026-11-21`–`2026-11-24` / UTC `2026-11-21`–`2026-11-25` |

Constants: `FORBIDDEN_HOLDOUT_ET_DAYS`, `FORBIDDEN_HOLDOUT_UTC_DAYS` in `spec.ts`.
