# Discretionary Entry Value & Timing Diagnostic v0

**Status:** Exploratory / do-not-promote · **Verdict:** class **A** → **stop**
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

- Absolute P3 EV ≈ **−1.69 ¢/contract** gross signed CPC (1c primary; LODO all negative)
- Selection paired Δ vs matched controls ≈ **−1.82 ¢** (LODO all negative)
- Timing: delay-15s − delay-0 aggressive ≈ **+2.09 ¢** (LODO all positive) → class **A**; A-only still **stop**
- Maker gap ≠ skill; CPC fees only in net (#150 parity)
- **Stop** further discretionary-entry research on this cohort; no confirmation protocol (B/C/D only)
