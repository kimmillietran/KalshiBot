# Proposed download inventory — retrospective holdout

**Status:** proposal only — **do not download** until this inventory and the
[holdout spec](manual-trade-retrospective-holdout-spec-v0.md) are reviewed and authorized.

## Authorization stages

| Stage | Action | Paid? |
| --- | --- | --- |
| **0 — Metadata (recommended first)** | TradesViz REST trades list for BTC15M outside exploratory window (opened_at, symbol, qty; **omit P&L from selection logic**) | TradesViz account API (existing) |
| **1 — Confirm overlap** | Map candidate ET dates → UTC days; check KE `list_files` / recording status (catalog already shows coverage) | Free catalog queries |
| **2 — Market data pull** | Download KE parquet for authorized UTC days only | Kalshi Eye Research plan (quota) |
| **3 — Run studies** | Path-char → exit-policy compare on holdout; private outs only | Compute local |

No Stage 2/3 without Stage 0 date census and human authorization of the day list.

## Exact proposed KE day list (pending TV)

Primary candidate UTC days (post-pilot):

1. `2026-12-12`
2. `2026-12-13`
3. `2026-12-14`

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
Primary holdout = **3 UTC days** → roughly **~0.5×** the pilot day-count for the same dataset mix.

Exact byte sizes vary by session activity; treat Stage 2 as a **small Research-plan pull**
relative to a full-history backfill. Prefer downloading **only** the authorized day list.

Secondary expansion (Nov 11–Dec 4 or post-Dec 14) multiplies day count linearly — authorize
day caps before pull (suggested cap: ≤7 UTC days for first holdout attempt).

## TradesViz pull (Stage 0)

Reuse existing command pattern:

```bash
# After authorization — widen window; do not filter by P&L
npm run research:manual-trade-hybrid-tv-snapshot -- --help
```

Requirements for the metadata census:

- Include trades with `opened_at` **outside** exploratory ET dates.
- Record per-day counts only for eligibility sizing.
- Store under `data/local-private/` (gitignored); never commit.

## Explicit non-goals

- No sealed-outcome opens from other studies.
- No failed-lineage rescue downloads.
- No “download everything since Oct 12.”
- No purchases beyond the authorized day list.
