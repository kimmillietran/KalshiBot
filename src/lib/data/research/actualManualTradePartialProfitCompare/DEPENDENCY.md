# Dependency & compatibility assessment

## Parallel experiment

| Artifact | Location | Role |
| --- | --- | --- |
| Exit-policy compare v0 | Sibling worktree `kalshi-builder1-exit-policy-v0` (unmerged at study start) | Full-liquidation baselines P2/P4 |
| Path-char v0 | `main` + private `path-char-v0/` metrics | Cohort + entry/exit facts |
| Hybrid pilot | `main` | Episode normalization / extracts |
| `pathMetrics` | `actualManualTradePathChar` on `main` | Marks, depth, as-of, windows |

## What we reuse from `main`

- Cohort definition (single_entry ∩ joined).
- `signedMarkCents`, `executableExitCents`, `displayedExitSize`, `asOfQuote`, `quotesForWindow`.

## What we mirror (not import) from exit-policy-v0

Unmerged module — importing would couple worktrees. We **mirror**:

- Delay set `{0,250,1000,3000}` and “trigger then delayed as-of executable” (stops ≠ trigger px).
- Terminal liquidation / insufficient-depth / ambiguous equal-timestamp outcomes.
- Fee label `modeled_split_roundtrip` when observed > 0; `unknown_zero` otherwise.
- No invented fills; no interpolation across fail-closed books.

Baselines B1/B2 are recomputed in this study as full-qty target/stop policies equivalent
to exit-policy P2/P4. If that PR later publishes private aggregates with matching
semantics SHA, a follow-up may swap in paired reuse without changing this frozen spec.

## Gated integration

Only **optional** reuse of exit-policy private aggregate files is gated on their presence
and a semantics fingerprint check. Spec, integer qty, inventory tests, and empirics that
recompute baselines proceed independently.

## Non-interference

This worktree does not edit `kalshi-builder1-exit-policy-v0` or its `local-private-out`.
Mutable outs: `data/local-private-out/partial-profit-compare-v0/` only.

## Post-run compatibility note

Empirics recomputed B1/B2 locally (full +5/−10 and +10/−10). No import of sibling
private aggregates was required. Fee/delay/terminal/depth behavior follows the same
family as exit-policy-v0 (`modeled_split_roundtrip`, trigger-then-delayed executable,
fail-closed depth, equal-ts ambiguity, terminal executable liquidation).

Cross-check against sibling private outs (when present): B1↔P2 and B2↔P4 episode
outcomes/nets match on the shared cohort after equal-timestamp scan semantics are
preserved (window-row depth at trigger; as-of depth at execution).
