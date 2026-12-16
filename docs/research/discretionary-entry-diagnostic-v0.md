# Discretionary Entry Value & Timing Diagnostic v0

**Status:** Exploratory / do-not-promote · **Verdict:** class **E** → **stop** (provisional pending private re-run after LRM timing/CPC fixes)
**Study id:** `discretionary-entry-diagnostic-v0`

Canonical frozen spec, empirics, and executive verdict live in the Project Agent Store:

- `docs/discretionary-entry-diagnostic-frozen-spec-v0.md`
- `docs/discretionary-entry-diagnostic-prior-reconciliation-v0.md`
- `docs/discretionary-entry-diagnostic-empirics-v0.md`
- `docs/discretionary-entry-diagnostic-verdict-v0.md`

## Impl

- `src/lib/data/research/discretionaryEntryDiagnostic/`
- `npm run research:discretionary-entry-diagnostic`
- Private outs: `data/local-private-out/discretionary-entry-diagnostic-v0/`

## Headline (Dec SPENT single-entry)

> Pre-fix private run (actual-fill timing baseline / fee-adjusted CPC). **Re-run required**
> on private Mac after LRM fixes before treating numbers as binding.

- Absolute P3 EV ≈ **−5.6 ¢/contract** (1c primary; re-run may shift with gross CPC)
- Selection paired Δ vs matched controls ≈ **−1.9 ¢** (LODO all negative)
- Timing delay contrast not LODO-robust; maker gap ≠ skill (post-fix: delay15−delay0)
- **Stop** further discretionary-entry research on this cohort; no confirmation protocol warranted (pending re-run confirmation)
