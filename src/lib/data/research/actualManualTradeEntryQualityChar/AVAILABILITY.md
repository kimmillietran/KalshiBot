# Causal feature availability audit (v0)

Audited against `data/local-private/manual-trade-hybrid-pilot/` — no new paid downloads.

| Input | Present Dec 6–11 | Notes |
| --- | --- | --- |
| Path-char-v0 per-episode metrics | Yes | 152 joined; 93 single / 59 multi |
| TradesViz snapshot / episodes.json | Yes | Entry times, qty, PnL |
| KE change-BBO | Yes | Contract state + forward marks |
| KE markets (floor_strike) | Yes | Strike distance |
| KE spot-BTC (coinbase/kraken/bitstamp mid) | Yes | Primary 1m OHLC source: **coinbase** mid |
| KE cf_index BRTI 1hz | Yes | Reported separately from exchange spot |
| Coinbase 1m JSONL research cache | No for Dec | Not required — spot parquet covers days |
| Exchange trade tape (volume) | No | True session VWAP unavailable |
| Exit-policy-compare-v0 | Yes (local-private-out) | P0/P3 join for single-entry |

## Implementation identities

- Indicators: `actualManualTradeEntryQualityChar/indicators.ts` (+ causal EMA/ATR/ER reuse)
- Runner: `scripts/research/runActualManualTradeEntryQualityChar.py`
- Study id: `actual-manual-trade-entry-quality-char-v0`
