# Discretionary Entry Value & Timing Diagnostic v0

Exploratory Studies A–C on Dec 6–11 SPENT actual manual KXBTC15M entries.
Frozen before empirics — see `SPEC.md` and Project store frozen spec.

## Run (private Mac)

```bash
npm run research:discretionary-entry-diagnostic
```

Writes gitignored artifacts under `data/local-private-out/discretionary-entry-diagnostic-v0/`.

## Boundaries

- Reuses TV/KE/path-char/P3 — does **not** invent indicators
- November holdout paths must not be read for entry hypotheses
- Relative skill ≠ absolute EV
