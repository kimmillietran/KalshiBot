#!/usr/bin/env python3
"""Extract change-by-change BBO JSONL for selected KXBTC15M tickers from local Parquet.

Reads: data/local-private/manual-trade-hybrid-pilot/kalshi-eye/parquet/bbo-*.parquet
Writes: data/local-private/.../kalshi-eye/extracts/<TICKER>.bbo.jsonl

Does not download. Requires pyarrow.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.parquet as pq

ROOT = Path("data/local-private/manual-trade-hybrid-pilot")
PARQUET = ROOT / "kalshi-eye" / "parquet"
OUT = ROOT / "kalshi-eye" / "extracts"
REPORTS = ROOT / "reports"


def tickers_from_selection() -> list[str]:
    selected = REPORTS / "selected-episodes.json"
    if selected.exists():
        rows = json.loads(selected.read_text())
        tickers = [r["marketTicker"] for r in rows if r.get("marketTicker")]
        if tickers:
            return sorted(set(tickers))
    report = REPORTS / "pilot-join-report.json"
    if report.exists():
        data = json.loads(report.read_text())
        tickers = []
        for j in data.get("joins", []):
            t = j.get("marketTicker")
            if t:
                tickers.append(t)
        if tickers:
            return sorted(set(tickers))
    ep = REPORTS / "episodes.json"
    if ep.exists():
        rows = json.loads(ep.read_text())
        return sorted({r["marketTicker"] for r in rows if r.get("marketTicker")})
    raise SystemExit("No ticker list — run runManualTradeHybridPilot.ts first or pass tickers")


def extract_ticker(ticker: str, files: list[Path]) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    out_path = OUT / f"{ticker}.bbo.jsonl"
    n = 0
    with out_path.open("w", encoding="utf-8") as fh:
        for f in files:
            table = ds.dataset(f, format="parquet").to_table(
                filter=pc.field("ticker") == ticker,
                columns=[
                    "ts_recv",
                    "ts_venue",
                    "ticker",
                    "series",
                    "yes_bid",
                    "yes_ask",
                    "yes_bid_size",
                    "yes_ask_size",
                ],
            )
            # Preserve file order + row order; do not drop equal timestamps.
            for batch in table.to_batches():
                cols = {name: batch.column(name) for name in batch.schema.names}
                for i in range(batch.num_rows):
                    row = {
                        "ts_recv": str(cols["ts_recv"][i].as_py()),
                        "ts_venue": str(cols["ts_venue"][i].as_py())
                        if cols["ts_venue"][i].as_py() is not None
                        else None,
                        "ticker": cols["ticker"][i].as_py(),
                        "series": cols["series"][i].as_py() if "series" in cols else None,
                        "yes_bid": cols["yes_bid"][i].as_py(),
                        "yes_ask": cols["yes_ask"][i].as_py(),
                        "yes_bid_size": cols["yes_bid_size"][i].as_py(),
                        "yes_ask_size": cols["yes_ask_size"][i].as_py(),
                    }
                    fh.write(json.dumps(row, separators=(",", ":")) + "\n")
                    n += 1
    return n


def main() -> None:
    tickers = sys.argv[1:] if len(sys.argv) > 1 else tickers_from_selection()
    files = sorted(PARQUET.glob("bbo-KXBTC15M-*.parquet"))
    if not files:
        raise SystemExit(f"No BBO parquet under {PARQUET}")
    summary = []
    for t in tickers:
        n = extract_ticker(t, files)
        summary.append({"ticker": t, "rows": n})
        print(f"{t}: {n} rows")
    (OUT / "extract-summary.json").write_text(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
