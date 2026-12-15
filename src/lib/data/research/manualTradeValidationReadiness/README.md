# manualTradeValidationReadiness

Closes the exploratory December manual-trade research phase and freezes holdout
eligibility helpers. Empirics live in docs under `docs/research/manual-trade-*-v0.md`.

## Docs

- [Closeout memo](../../../../../docs/research/manual-trade-december-closeout-v0.md)
- [Holdout spec](../../../../../docs/research/manual-trade-retrospective-holdout-spec-v0.md)
- [Download inventory](../../../../../docs/research/manual-trade-holdout-download-inventory-v0.md)
- [Prospective session review](../../../../../docs/research/manual-trade-prospective-session-review-v0.md)

## Tests

```bash
npx vitest run src/lib/data/research/manualTradeValidationReadiness
```
