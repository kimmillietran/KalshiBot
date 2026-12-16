# Distressed Contract Recovery & Bounded Averaging Down v0

**Status:** Exploratory / do-not-promote
**Study id:** `distressed-contract-recovery-v0`
**Command:** `npm run research:distressed-contract-recovery`

## Question

Do deeply discounted KXBTC15M YES/NO asks show **executable bid recoveries** that
justify a small incremental acquisition cost? Separately: does +1/+2 averaging-down
when an actual open position’s held-side bid first hits ≤2¢ improve **incremental EV**
vs matched no-add?

Lowering average entry alone is **not** the success criterion.

## Implementation

- Module: `src/lib/data/research/distressedContractRecovery/`
- Private outs: `data/local-private-out/distressed-contract-recovery-v0/` (gitignored)
- Hermetic tests cover sub-cent arithmetic and STANDARD taker fee ceil-rounding

## Fences

- SPENT exploratory Dec 6–11 / pilot UTC `[2026-12-06, 2026-12-12)` only
- Forbidden frozen holdout: ET `2026-11-21`–`2026-11-24` / UTC `2026-11-21`–`2026-11-25`
- No new paid downloads; no live orders; M17 settlement-state remains paused
- Study-local quotes preserve fractional cents (do not use shared `Math.round` cents map)
- Fail-closed without private KE/TV artifacts — do not invent observations

## Cloud / no-private-data verdict

**Insufficient data or execution fidelity**

Canonical frozen spec + data audit + verdict live in the Project Agent Store `docs/`
(not duplicated here in full).
