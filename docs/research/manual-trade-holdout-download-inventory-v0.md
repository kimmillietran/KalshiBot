# Download inventory — retrospective holdout

**Status:** Stage 0 day list **frozen** — **do not download** until Stage 1/2 are
explicitly authorized. See [holdout spec](manual-trade-retrospective-holdout-spec-v0.md).

## Authorization stages

| Stage | Action | Paid? |
| --- | --- | --- |
| **0 — Day list (done)** | Freeze ET Nov 21–24 / UTC Nov 21–25; reject Dec 12–14 (zero TV fills) | — |
| **1 — Confirm overlap** | Map frozen ET dates → KE catalog / recording status | Free catalog queries |
| **2 — Market data pull** | Download KE parquet for frozen UTC days only | Kalshi Eye Research plan (quota) |
| **3 — Run studies** | Path-char → exit-policy compare on holdout; private outs only | Compute local |

No Stage 2/3 without human authorization. Do not invent credentials or widen the day list.

## Frozen KE day list (do not widen silently)

UTC download days (`FROZEN_HOLDOUT_UTC_DOWNLOAD_DAYS`):

1. `2026-11-21`
2. `2026-11-22`
3. `2026-11-23`
4. `2026-11-24`
5. `2026-11-25`

ET trading dates (`FROZEN_HOLDOUT_TRADING_DATES_ET`): `2026-11-21` … `2026-11-24`.

Rejected (documentation only): `2026-12-12`, `2026-12-13`, `2026-12-14`.

For **each** authorized UTC day `D`, propose these datasets (mirror pilot):

| Dataset id | Series / asset | Purpose |
| --- | --- | --- |
| `bbo` | `KXBTC15M` | Change-BBO execution model |
| `markets` | (day file) | Strikes / close times |
| `settlements` | (day file) | Terminal outcomes |
| `incidents` | (day file) | Coverage caveats |
| `spot` | `BTC` | Entry-quality optional / spot context |
| `cf_index` | `BTC` | BRTI separate from exchange spot |
| `book_snap_1s` | `KXBTC15M` | Optional diagnostics only |

**Not required for #150-style holdout:** full L2 `book_l2`, Coinbase/Kraken full books, Polymarket, etc.

## Volume / quota estimate (order of magnitude)

Pilot Dec extract used ~6 UTC days of `bbo` + markets/settlements/incidents/spot/cf_index.
Frozen holdout = **5 UTC days** → roughly **~0.8×** the pilot day-count for the same dataset mix.

Exact byte sizes vary by session activity; treat Stage 2 as a **small Research-plan pull**
relative to a full-history backfill. Prefer downloading **only** the frozen day list.

## TradesViz census (Stage 0 — complete for day list)

Frozen ET Nov 21–24 was selected from the private census (zero fills on Dec 12–14).
Further TV metadata pulls are optional diagnostics only — do not reopen day-list selection
via P&L. Store under `data/local-private/` (gitignored); never commit.

```bash
# Optional re-census after authorization — do not filter by P&L
npm run research:manual-trade-hybrid-tv-snapshot -- --help
```

## Explicit non-goals

- No sealed-outcome opens from other studies.
- No failed-lineage rescue downloads.
- No “download everything since Oct 12.”
- No purchases beyond the authorized day list.
