#!/usr/bin/env python3
"""Discretionary Entry Value & Timing Diagnostic v0 (private empirics).

Frozen before results. Studies A–C on Dec 6–11 SPENT single-entry joins.
Writes gitignored artifacts under data/local-private-out/discretionary-entry-diagnostic-v0/.
Never reads Nov holdout parquet paths.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pyarrow.compute as pc
import pyarrow.dataset as ds

ET = ZoneInfo("America/New_York")
ROOT = Path("data/local-private/manual-trade-hybrid-pilot")
PATH_CHAR = ROOT / "path-char-v0"
PARQUET = ROOT / "kalshi-eye" / "parquet"
OUT = Path("data/local-private-out/discretionary-entry-diagnostic-v0")

STUDY_ID = "discretionary-entry-diagnostic-v0"
LOOKBACKS_MS = [5_000, 15_000, 30_000, 60_000]
DELAYS_ENTRY_MS = [0, 5_000, 15_000, 30_000]
P3_DELAY_MS = 250
P3_TARGET = 10
P3_STOP = -5
PRIMARY_QTY = 1
MATCH_SEED = 0xDEC0E71
ASK_CALIPER = 2
REM_CALIPER_MS = 90_000
SPREAD_CALIPER = 2
SELF_EXCL_MS = 1_000
# Must match CONTROL_STRIDE_MS in discretionaryEntryDiagnostic/spec.ts
CONTROL_STRIDE_MS = 15_000
MEANINGFUL_CENTS = 2
FORBIDDEN_UTC = {
    "2026-11-21",
    "2026-11-22",
    "2026-11-23",
    "2026-11-24",
    "2026-11-25",
}
# Must match SPENT_WINDOW_UTC in discretionaryEntryDiagnostic/spec.ts
SPENT_START_MS = int(datetime(2026, 12, 6, tzinfo=timezone.utc).timestamp() * 1000)
SPENT_END_MS = int(datetime(2026, 12, 12, tzinfo=timezone.utc).timestamp() * 1000)
MONTHS = {
    "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
    "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
}
TICKER_RE = re.compile(
    r"^KXBTC15M-(\d{2})([A-Z]{3})(\d{2})(\d{2})(\d{2})-(\d{2})$"
)


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ticker_close_ms(ticker: str) -> int | None:
    m = TICKER_RE.match(ticker)
    if not m:
        return None
    yy, mon, dd, hh, mm, _ = m.groups()
    local = datetime(2000 + int(yy), MONTHS[mon], int(dd), int(hh), int(mm), tzinfo=ET)
    return int(local.astimezone(timezone.utc).timestamp() * 1000)


def ticker_dates(ticker: str) -> list[str]:
    m = TICKER_RE.match(ticker)
    if not m:
        return []
    yy, mon, dd, hh, mm, _ = m.groups()
    local = datetime(2000 + int(yy), MONTHS[mon], int(dd), int(hh), int(mm), tzinfo=ET)
    dates: set[str] = set()
    open_et = local - timedelta(minutes=15)
    for t in (local, open_et):
        for dh in (-6, 0, 6):
            dates.add((t.astimezone(timezone.utc) + timedelta(hours=dh)).date().isoformat())
        dates.add(t.astimezone(timezone.utc).date().isoformat())
        dates.add(t.date().isoformat())
    return sorted(dates)


def assert_not_holdout_paths(paths: list[Path]) -> None:
    for p in paths:
        for day in FORBIDDEN_UTC:
            if day in p.name:
                raise RuntimeError(f"Refusing holdout path: {p}")


def load_bbo(ticker: str) -> list[tuple]:
    out: list[tuple] = []
    paths = [PARQUET / f"bbo-KXBTC15M-{day}.parquet" for day in ticker_dates(ticker)]
    assert_not_holdout_paths(paths)
    for path in paths:
        if not path.exists():
            continue
        if any(d in path.name for d in FORBIDDEN_UTC):
            raise RuntimeError(f"Holdout parquet touched: {path}")
        table = ds.dataset(path, format="parquet").to_table(
            filter=pc.field("ticker") == ticker,
            columns=["ts_recv", "yes_bid", "yes_ask", "yes_bid_size", "yes_ask_size"],
        )
        for batch in table.to_batches():
            ts = batch.column("ts_recv")
            bid = batch.column("yes_bid")
            ask = batch.column("yes_ask")
            bs = batch.column("yes_bid_size")
            az = batch.column("yes_ask_size")
            for i in range(batch.num_rows):
                tsv = ts[i].as_py()
                tms = int(tsv.timestamp() * 1000)
                b = bid[i].as_py()
                a = ask[i].as_py()
                fail = b is None or a is None or (b > a)
                bc = int(round((b or 0) * 100))
                ac = int(round((a or 0) * 100))
                out.append(
                    (
                        tms,
                        bc,
                        ac,
                        float(bs[i].as_py() or 0),
                        float(az[i].as_py() or 0),
                        fail,
                    )
                )
    out.sort(key=lambda r: r[0])
    return out


def asof(quotes, tms):
    best = None
    for q in quotes:
        if q[0] <= tms:
            best = q
        else:
            break
    return best


def quotes_for_window(quotes, start_ms, end_ms):
    seed = asof(quotes, start_ms)
    out = []
    if seed is not None:
        out.append((start_ms, seed[1], seed[2], seed[3], seed[4], seed[5]))
    for q in quotes:
        if q[0] <= start_ms or q[0] > end_ms:
            continue
        if seed is not None and q[0] == seed[0] and q[0] == start_ms:
            continue
        out.append(q)
    return out


def signed_mark(direction, entry_cents, q):
    if q[5]:
        return None
    return (q[1] - entry_cents) if direction == "long" else (entry_cents - q[2])


def exec_px(direction, q):
    if q[5]:
        return None
    return q[1] if direction == "long" else q[2]


def exec_size(direction, q):
    return q[3] if direction == "long" else q[4]


def acq_px(direction, q):
    """Aggressive acquisition in YES-cents: long=ask, short=bid."""
    if q[5]:
        return None
    return q[2] if direction == "long" else q[1]


def acq_size(direction, q):
    return q[4] if direction == "long" else q[3]


def fav_cap(direction, entry_cents):
    return max(0, 100 - entry_cents) if direction == "long" else max(0, entry_cents)


def taker_fee_cents(qty: int, price_cents: float) -> int:
    # STANDARD taker: ceil(0.07 * C * P * (1-P) * 100) with P=price/100
    # = ceil(7 * C * price * (100-price) / 10000) wait: fee_dollars=0.07*C*P*(1-P)
    # fee_cents = ceil(100 * 0.07 * C * (price/100) * (1-price/100))
    #          = ceil(0.07 * C * price * (100-price) / 100)
    num = 7 * qty * price_cents * (100 - price_cents)
    return int(math.ceil(num / 10000.0)) if num > 0 else 0


def execute_after_delay(direction, qty, decision_ms, delay_ms, terminal_ms, quotes):
    exec_ms = decision_ms + delay_ms
    if exec_ms > terminal_ms:
        return None, None, None, "unresolved", "execution_after_terminal"
    q = asof(quotes, exec_ms)
    if q is None or q[5]:
        return exec_ms, None, False, "insufficient_depth", "fail_closed_or_missing_book_at_execution"
    px = exec_px(direction, q)
    depth = exec_size(direction, q)
    if px is None:
        return exec_ms, None, False, "insufficient_depth", "no_executable_exit"
    if depth + 1e-9 < qty:
        return exec_ms, px, False, "insufficient_depth", "displayed_size_lt_qty_no_invented_fill"
    return exec_ms, px, True, None, None


def scan_target_stop(direction, entry_cents, qty, start_ms, end_ms, quotes):
    if P3_TARGET > 0 and fav_cap(direction, entry_cents) < P3_TARGET:
        return None, False, True, "contract_cap_below_target"
    window = quotes_for_window(quotes, start_ms, end_ms)
    th = ts = None
    for q in window:
        mark = signed_mark(direction, entry_cents, q)
        if mark is None:
            continue
        depth_ok = exec_size(direction, q) + 1e-9 >= qty
        if th is None and mark >= P3_TARGET and depth_ok:
            th = ("target", q[0], mark)
        if ts is None and mark <= P3_STOP and depth_ok:
            ts = ("stop", q[0], mark)
        if th and ts:
            break
    if th and ts and th[1] == ts[1]:
        return None, True, False, "ambiguous_equal_timestamp"
    if th and ts:
        return (th if th[1] <= ts[1] else ts), False, False, None
    if th:
        return th, False, False, None
    if ts:
        return ts, False, False, None
    return None, False, False, "neither_reached"


def simulate_p3(direction, entry_cents, qty, opened_ms, close_ms, quotes, delay_ms=P3_DELAY_MS):
    hit, amb, structural, note = scan_target_stop(
        direction, entry_cents, qty, opened_ms, close_ms, quotes
    )
    if structural:
        return {"outcome": "structurally_unreachable", "cpc": None, "net": None, "note": note}
    if amb:
        return {"outcome": "ambiguous_equal_ts", "cpc": None, "net": None, "note": note}
    if hit:
        kind, at_ms, mark = hit
        exec_ms, exec_cents, depth_ok, extra, enote = execute_after_delay(
            direction, qty, at_ms, delay_ms, close_ms, quotes
        )
        if extra is not None or exec_cents is None:
            return {"outcome": extra or "unresolved", "cpc": None, "net": None, "note": enote}
        signed = (exec_cents - entry_cents) if direction == "long" else (entry_cents - exec_cents)
        fee_c = taker_fee_cents(qty, entry_cents) + taker_fee_cents(qty, exec_cents)
        net = (signed / 100.0) * qty - fee_c / 100.0
        # Gross signed ¢/contract — matches #150 simulatePolicyEpisode centsPerContract.
        return {
            "outcome": kind,
            "cpc": signed,
            "net": net,
            "note": None,
            "execCents": exec_cents,
        }
    term_decision = max(opened_ms, close_ms - delay_ms) if delay_ms > 0 else close_ms
    exec_ms, exec_cents, depth_ok, extra, enote = execute_after_delay(
        direction, qty, term_decision, delay_ms if delay_ms > 0 else 0, close_ms, quotes
    )
    if exec_cents is None or extra is not None:
        return {"outcome": extra or "unresolved", "cpc": None, "net": None, "note": enote}
    signed = (exec_cents - entry_cents) if direction == "long" else (entry_cents - exec_cents)
    fee_c = taker_fee_cents(qty, entry_cents) + taker_fee_cents(qty, exec_cents)
    net = (signed / 100.0) * qty - fee_c / 100.0
    return {
        "outcome": "terminal_liq",
        "cpc": signed,
        "net": net,
        "note": "terminal",
        "execCents": exec_cents,
    }


def settlement_cpc(direction, entry_cents, yes_settled: bool | None):
    if yes_settled is None:
        return None
    fee = taker_fee_cents(PRIMARY_QTY, entry_cents)
    if direction == "long":
        payout = 100 if yes_settled else 0
        return payout - entry_cents - fee
    cover = 100 if yes_settled else 0
    return entry_cents - cover - fee


def load_settlements() -> dict[str, bool]:
    out: dict[str, bool] = {}
    for path in sorted(PARQUET.glob("settlements-2026-12-*.parquet")):
        if any(d in path.name for d in FORBIDDEN_UTC):
            raise RuntimeError(f"Holdout settlement path: {path}")
        table = ds.dataset(path, format="parquet").to_table(
            filter=pc.field("series") == "KXBTC15M",
            columns=["ticker", "result", "settlement_value"],
        )
        for batch in table.to_batches():
            tickers = batch.column("ticker")
            results = batch.column("result")
            vals = batch.column("settlement_value")
            for i in range(batch.num_rows):
                t = tickers[i].as_py()
                r = (results[i].as_py() or "").lower()
                v = vals[i].as_py()
                if r == "yes" or v == 1.0:
                    out[t] = True
                elif r == "no" or v == 0.0:
                    out[t] = False
    return out


def mulberry32(seed: int):
    t = seed & 0xFFFFFFFF

    def rnd():
        nonlocal t
        t = (t + 0x6D2B79F5) & 0xFFFFFFFF
        r = ((t ^ (t >> 15)) * (1 | t)) & 0xFFFFFFFF
        r ^= (r + ((r ^ (r >> 7)) * (61 | r))) & 0xFFFFFFFF
        return ((r ^ (r >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return rnd


def hash32(s: str) -> int:
    h = 0x811C9DC5
    for ch in s.encode():
        h ^= ch
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def lodo_means(rows: list[tuple[str, float]]) -> list[dict]:
    days = sorted({d for d, _ in rows})
    out = []
    for day in days:
        kept = [v for d, v in rows if d != day]
        out.append({"leftOutDay": day, "mean": mean(kept), "n": len(kept)})
    return out


def lodo_all_pos(lodo: list[dict]) -> bool:
    return bool(lodo) and all((x["n"] or 0) > 0 and (x["mean"] or 0) > 0 for x in lodo)


def classify(
    timing_d,
    timing_ok,
    sel_d,
    sel_ok,
    abs_ev,
    abs_ok,
    dir_d,
    dir_ok,
    n_match,
    n_absolute,
    n_timing,
):
    if abs_ev is not None and abs_ev > 0 and abs_ok and n_absolute >= 30:
        return "D", "one_confirmation_protocol"
    if sel_d is not None and sel_d > 0 and sel_ok and n_match >= 30:
        return "B", "one_confirmation_protocol"
    if dir_d is not None and dir_d > 0 and dir_ok and n_match >= 30:
        return "C", "one_confirmation_protocol"
    if timing_d is not None and timing_d > 0 and timing_ok and n_timing >= 30:
        return "A", "stop"
    return "E", "stop"


def attempt_entry(direction, qty, decision_ms, close_ms, quotes):
    if decision_ms > close_ms:
        return "miss_closed", None, None, "decision_after_close"
    q = asof(quotes, decision_ms)
    if q is None or q[5]:
        return "miss_invalid_book", decision_ms, None, "fail_closed_or_missing"
    px = acq_px(direction, q)
    if px is None:
        return "miss_no_ask", decision_ms, None, "no_ask"
    if acq_size(direction, q) + 1e-9 < qty:
        return "miss_depth", decision_ms, px, "displayed_ask_lt_qty"
    return "filled", decision_ms, px, None


def forward_timing(direction, entry_cents, entry_ms, end_ms, quotes):
    window = quotes_for_window(quotes, entry_ms, end_ms)
    mfe = mae = None
    t_mean = None
    for q in window:
        mark = signed_mark(direction, entry_cents, q)
        if mark is None:
            continue
        if exec_size(direction, q) + 1e-9 < PRIMARY_QTY:
            continue
        mfe = mark if mfe is None or mark > mfe else mfe
        mae = mark if mae is None or mark < mae else mae
        if t_mean is None and abs(mark) >= MEANINGFUL_CENTS:
            t_mean = q[0] - entry_ms
    return {"mfeCents": mfe, "maeCents": mae, "timeToMeaningfulMoveMs": t_mean}


def build_controls_for_day(
    day_et: str,
    tickers: list[str],
    quote_cache: dict[str, list],
    settlements: dict[str, bool],
) -> list[dict]:
    """Predetermined 15s grid of eligible aggressive-entry opportunities."""
    controls: list[dict] = []
    for ticker in tickers:
        quotes = quote_cache.get(ticker) or []
        if not quotes:
            continue
        close_ms = ticker_close_ms(ticker)
        if close_ms is None:
            continue
        open_ms = close_ms - 15 * 60_000
        t = open_ms
        while t < close_ms:
            q = asof(quotes, t)
            if q is not None and not q[5]:
                for direction in ("long", "short"):
                    px = acq_px(direction, q)
                    if px is None:
                        continue
                    sz = acq_size(direction, q)
                    if sz + 1e-9 < 1:
                        continue
                    spread = q[2] - q[1]
                    rem = close_ms - t
                    cid = f"{ticker}|{direction}|{t}"
                    controls.append(
                        {
                            "candidateId": cid,
                            "marketTicker": ticker,
                            "side": direction,
                            "tradingDateEt": day_et,
                            "entryMs": t,
                            "closeMs": close_ms,
                            "askCents": px,
                            "askSize": sz,
                            "spreadCents": spread,
                            "remainingMs": rem,
                            "yesSettled": settlements.get(ticker),
                        }
                    )
            t += CONTROL_STRIDE_MS
    return controls


def match_pairs(treated: list[dict], controls: list[dict]) -> list[dict]:
    used: set[str] = set()
    # Process treated in seeded order
    rng = mulberry32(MATCH_SEED)
    order = list(range(len(treated)))
    # Fisher-Yates with mulberry
    for i in range(len(order) - 1, 0, -1):
        j = int(rng() * (i + 1))
        order[i], order[j] = order[j], order[i]

    by_id: dict[str, dict] = {}
    for idx in order:
        t = treated[idx]
        eligible = []
        for c in controls:
            if c["candidateId"] in used:
                continue
            if c["side"] != t["side"] or c["tradingDateEt"] != t["tradingDateEt"]:
                continue
            if c["askSize"] + 1e-9 < 1:
                continue
            ask_gap = abs(c["askCents"] - t["askCents"])
            if ask_gap > ASK_CALIPER:
                continue
            rem_gap = abs(c["remainingMs"] - t["remainingMs"])
            if rem_gap > REM_CALIPER_MS:
                continue
            spr_gap = abs(c["spreadCents"] - t["spreadCents"])
            if spr_gap > SPREAD_CALIPER:
                continue
            if (
                c["marketTicker"] == t["marketTicker"]
                and abs(c["entryMs"] - t["entryMs"]) <= SELF_EXCL_MS
            ):
                continue
            score = ask_gap + 0.01 * (rem_gap / 1000.0) + 0.5 * spr_gap
            if t["askSize"] > 0 and c["askSize"] > 0:
                size_ratio = abs(math.log(c["askSize"] / t["askSize"]))
                if size_ratio > 1:
                    score += 0.25
            eligible.append((score, c, ask_gap, rem_gap, spr_gap))
        if not eligible:
            by_id[t["episodeId"]] = {
                "treatedEpisodeId": t["episodeId"],
                "matched": False,
                "controlCandidateId": None,
                "unmatchedReason": "no_eligible_control",
            }
            continue
        # tie-break shuffle then lowest score
        local = mulberry32(MATCH_SEED ^ hash32(t["episodeId"]))
        el = eligible[:]
        for i in range(len(el) - 1, 0, -1):
            j = int(local() * (i + 1))
            el[i], el[j] = el[j], el[i]
        el.sort(key=lambda x: x[0])
        score, c, ask_gap, rem_gap, spr_gap = el[0]
        used.add(c["candidateId"])
        by_id[t["episodeId"]] = {
            "treatedEpisodeId": t["episodeId"],
            "matched": True,
            "controlCandidateId": c["candidateId"],
            "control": c,
            "score": score,
            "absAskGap": ask_gap,
            "absRemainingGapMs": rem_gap,
            "absSpreadGap": spr_gap,
            "unmatchedReason": None,
        }

    return [by_id[t["episodeId"]] for t in treated]


def render_html(summary: dict, out_path: Path) -> None:
    rows = []
    for k, v in summary.get("executive", {}).items():
        rows.append(f"<tr><td>{k}</td><td><code>{json.dumps(v)}</code></td></tr>")
    html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>{STUDY_ID}</title>
<style>
body{{font-family:ui-sans-serif,system-ui;margin:2rem;background:#0f1419;color:#e7ecf1}}
table{{border-collapse:collapse;width:100%}} td,th{{border:1px solid #334;padding:.4rem .6rem;text-align:left}}
h1,h2{{color:#9fcef5}} .warn{{color:#f0c674}}
</style></head><body>
<h1>Discretionary Entry Diagnostic v0</h1>
<p class="warn">Private — exploratory / do-not-promote. Relative ≠ absolute EV.</p>
<p>Primary class: <strong>{summary.get('interpretation',{}).get('primaryClass')}</strong>
 — {summary.get('interpretation',{}).get('stopVsConfirm')}</p>
<h2>Executive</h2>
<table>{''.join(rows)}</table>
<h2>Notes</h2>
<pre>{json.dumps(summary.get('notes', []), indent=2)}</pre>
</body></html>"""
    out_path.write_text(html)


def in_spent_window(opened_ms: int) -> bool:
    return SPENT_START_MS <= opened_ms < SPENT_END_MS


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    metrics = json.loads((PATH_CHAR / "per-episode-metrics.json").read_text())
    single = [
        e
        for e in metrics
        if e.get("cohortKind") == "single_entry"
        and e.get("coverageStatus") == "joined"
        and in_spent_window(int(e["openedAtMs"]))
    ]
    multi = [
        e
        for e in metrics
        if e.get("cohortKind") == "multi_entry"
        and e.get("coverageStatus") == "joined"
        and in_spent_window(int(e["openedAtMs"]))
    ]
    # Fail-closed: refuse if any joined path-char row touches holdout UTC days.
    for e in metrics:
        if e.get("coverageStatus") != "joined":
            continue
        day = datetime.fromtimestamp(int(e["openedAtMs"]) / 1000, tz=timezone.utc).date().isoformat()
        if day in FORBIDDEN_UTC:
            raise RuntimeError(
                f"Joined path-char episode {e.get('episodeId')} on holdout UTC day {day}"
            )
    settlements = load_settlements()

    # Quote cache for treated tickers
    tickers = sorted({e["marketTicker"] for e in single})
    quote_cache: dict[str, list] = {}
    for i, ticker in enumerate(tickers):
        quote_cache[ticker] = load_bbo(ticker)
        if (i + 1) % 10 == 0:
            print(f"  loaded BBO {i+1}/{len(tickers)}", flush=True)

    # --- Study A ---
    study_a = []
    timing_delta_rows = []  # (day, delay15_p3_cpc − delay0_p3_cpc)
    abs_ev_rows = []
    delay_paired = {d: [] for d in DELAYS_ENTRY_MS}

    for ep in single:
        ticker = ep["marketTicker"]
        quotes = quote_cache[ticker]
        direction = ep["direction"]
        opened = int(ep["openedAtMs"])
        close_ms = int(ep["closeMs"] or ticker_close_ms(ticker) or ep["closedAtMs"])
        entry = int(ep["entryCents"])
        day = ep["tradingDateEt"]
        yes_set = settlements.get(ticker)

        q0 = asof(quotes, opened)
        aggressive = acq_px(direction, q0) if q0 else None
        fill_gap = (entry - aggressive) if aggressive is not None else None

        lookbacks = []
        for lb in LOOKBACKS_MS:
            q = asof(quotes, opened - lb)
            if q is None or q[5]:
                lookbacks.append({"lookbackMs": lb, "failClosed": True})
                continue
            ask = acq_px(direction, q)
            lookbacks.append(
                {
                    "lookbackMs": lb,
                    "failClosed": False,
                    "askCents": ask,
                    "spreadCents": q[2] - q[1],
                    "askSize": acq_size(direction, q),
                    "sideAlignedAskMoveCents": (entry - ask) if ask is not None else None,
                }
            )

        fwd = forward_timing(direction, entry, opened, close_ms, quotes)

        # Absolute EV (Q1): actual-fill P3 @ 1 contract — not a timing baseline.
        base_p3 = simulate_p3(direction, entry, PRIMARY_QTY, opened, close_ms, quotes)
        delayed = []
        for d in DELAYS_ENTRY_MS:
            kind, ems, ask, note = attempt_entry(
                direction, PRIMARY_QTY, opened + d, close_ms, quotes
            )
            if kind != "filled" or ems is None or ask is None:
                delayed.append(
                    {
                        "delayMs": d,
                        "fillKind": kind,
                        "entryAskCents": ask,
                        "p3Cpc": None,
                        "settlementCpc": None,
                        "note": note,
                    }
                )
                continue
            p3 = simulate_p3(direction, ask, PRIMARY_QTY, ems, close_ms, quotes)
            sc = settlement_cpc(direction, ask, yes_set)
            delayed.append(
                {
                    "delayMs": d,
                    "fillKind": "filled",
                    "entryAskCents": ask,
                    "p3Cpc": p3["cpc"],
                    "p3Outcome": p3["outcome"],
                    "settlementCpc": sc,
                    "note": p3.get("note"),
                }
            )

        if base_p3["cpc"] is not None:
            abs_ev_rows.append((day, base_p3["cpc"]))
        # Timing (Q2): delay-Δ − delay-0, both aggressive asks (maker ≠ skill).
        d0 = next((x for x in delayed if x["delayMs"] == 0), None)
        d0_cpc = d0.get("p3Cpc") if d0 else None
        for row in delayed:
            if d0_cpc is not None and row.get("p3Cpc") is not None:
                delay_paired[row["delayMs"]].append(row["p3Cpc"] - d0_cpc)
        d15 = next((x for x in delayed if x["delayMs"] == 15_000), None)
        if (
            d0_cpc is not None
            and d15 is not None
            and d15.get("p3Cpc") is not None
        ):
            timing_delta_rows.append((day, d15["p3Cpc"] - d0_cpc))
        study_a.append(
            {
                "episodeId": ep["episodeId"],
                "direction": direction,
                "marketTicker": ticker,
                "tradingDateEt": day,
                "actualEntryCents": entry,
                "actualQty": ep["entryQty"],
                "actualNetDollars": ep.get("realizedNetDollars"),
                "actualFillVsAskCents": fill_gap,
                "remainingMsAtEntry": ep.get("remainingMsAtEntry"),
                "lookbacks": lookbacks,
                "forward": fwd,
                "baseP3": base_p3,
                "delayedEntries": delayed,
                "settlementCpc": settlement_cpc(direction, entry, yes_set),
                "yesSettled": yes_set,
            }
        )

    # --- Study B matching ---
    treated_cov = []
    for row in study_a:
        ep = metrics_by_id(metrics, row["episodeId"])
        opened = int(ep["openedAtMs"])
        close_ms = int(ep["closeMs"] or ticker_close_ms(row["marketTicker"]))
        qq = asof(quote_cache[row["marketTicker"]], opened)
        if qq is None or qq[5]:
            continue
        ask = acq_px(row["direction"], qq)
        if ask is None:
            continue
        treated_cov.append(
            {
                "episodeId": row["episodeId"],
                "side": row["direction"],
                "tradingDateEt": row["tradingDateEt"],
                "marketTicker": row["marketTicker"],
                "entryMs": opened,
                "closeMs": close_ms,
                "askCents": ask,
                "askSize": acq_size(row["direction"], qq),
                "spreadCents": qq[2] - qq[1],
                "remainingMs": close_ms - opened,
                "yesSettled": row["yesSettled"],
                "entryCentsActual": row["actualEntryCents"],
                "baseP3Cpc": row["baseP3"].get("cpc"),
            }
        )

    controls_by_day: dict[str, list] = {}
    for day in sorted({t["tradingDateEt"] for t in treated_cov}):
        day_tickers = sorted({t["marketTicker"] for t in treated_cov if t["tradingDateEt"] == day})
        # also include other single-entry tickers that day for across-market pool
        for ep in single:
            if ep["tradingDateEt"] == day:
                day_tickers.append(ep["marketTicker"])
        day_tickers = sorted(set(day_tickers))
        controls_by_day[day] = build_controls_for_day(
            day, day_tickers, quote_cache, settlements
        )
        print(f"  controls {day}: {len(controls_by_day[day])}", flush=True)

    all_controls = [c for cs in controls_by_day.values() for c in cs]
    pairs = match_pairs(treated_cov, all_controls)

    pair_econ = []
    sel_rows = []
    dir_treated = []
    dir_control = []
    for p, t in zip(pairs, treated_cov):
        if not p.get("matched"):
            pair_econ.append({**p, "economics": None})
            continue
        c = p["control"]
        # load control ticker quotes if needed
        if c["marketTicker"] not in quote_cache:
            quote_cache[c["marketTicker"]] = load_bbo(c["marketTicker"])
        cq = quote_cache[c["marketTicker"]]
        tq = quote_cache[t["marketTicker"]]
        # Treated P3 at aggressive ask (1c) for fair compare
        treated_p3 = simulate_p3(
            t["side"], t["askCents"], PRIMARY_QTY, t["entryMs"], t["closeMs"], tq
        )
        control_p3 = simulate_p3(
            c["side"], c["askCents"], PRIMARY_QTY, c["entryMs"], c["closeMs"], cq
        )
        t_settle = settlement_cpc(t["side"], t["askCents"], t["yesSettled"])
        c_settle = settlement_cpc(c["side"], c["askCents"], c["yesSettled"])
        paired = None
        if treated_p3["cpc"] is not None and control_p3["cpc"] is not None:
            paired = treated_p3["cpc"] - control_p3["cpc"]
            sel_rows.append((t["tradingDateEt"], paired))
        if t_settle is not None:
            dir_treated.append(
                {"direction": t["side"], "entryAskCents": t["askCents"], "yesSettled": t["yesSettled"], "ev": t_settle}
            )
        if c_settle is not None:
            dir_control.append(
                {"direction": c["side"], "entryAskCents": c["askCents"], "yesSettled": c["yesSettled"], "ev": c_settle}
            )
        pair_econ.append(
            {
                **{k: v for k, v in p.items() if k != "control"},
                "economics": {
                    "treatedP3Cpc": treated_p3["cpc"],
                    "controlP3Cpc": control_p3["cpc"],
                    "pairedDeltaP3Cpc": paired,
                    "treatedSettlementCpc": t_settle,
                    "controlSettlementCpc": c_settle,
                    "treatedOutcome": treated_p3["outcome"],
                    "controlOutcome": control_p3["outcome"],
                },
                "matchBalance": {
                    "absAskGap": p.get("absAskGap"),
                    "absRemainingGapMs": p.get("absRemainingGapMs"),
                    "absSpreadGap": p.get("absSpreadGap"),
                    "score": p.get("score"),
                },
            }
        )

    # Directional aggregates
    def dir_stats(rows):
        if not rows:
            return {"n": 0, "favFreq": None, "meanAsk": None, "meanEv": None}
        fav = 0
        for r in rows:
            ys = r["yesSettled"]
            if r["direction"] == "long":
                fav += 1 if ys else 0
            else:
                fav += 0 if ys else 1
        return {
            "n": len(rows),
            "favFreq": fav / len(rows),
            "meanAsk": mean([r["entryAskCents"] for r in rows]),
            "meanEv": mean([r["ev"] for r in rows]),
        }

    treated_dir = dir_stats(dir_treated)
    control_dir = dir_stats(dir_control)
    dir_delta = None
    if treated_dir["meanEv"] is not None and control_dir["meanEv"] is not None:
        dir_delta = treated_dir["meanEv"] - control_dir["meanEv"]

    # Day-level directional LODO on paired settlement deltas
    dir_pair_rows = []
    for p, t in zip(pair_econ, treated_cov):
        eco = p.get("economics") or {}
        ts = eco.get("treatedSettlementCpc")
        cs = eco.get("controlSettlementCpc")
        if ts is not None and cs is not None:
            dir_pair_rows.append((t["tradingDateEt"], ts - cs))

    timing_vals = [v for _, v in timing_delta_rows]
    timing_mean = mean(timing_vals)
    timing_lodo = lodo_means(timing_delta_rows)
    abs_vals = [v for _, v in abs_ev_rows]
    abs_mean = mean(abs_vals)
    abs_lodo = lodo_means(abs_ev_rows)
    sel_vals = [v for _, v in sel_rows]
    sel_mean = mean(sel_vals)
    sel_lodo = lodo_means(sel_rows)
    dir_lodo = lodo_means(dir_pair_rows)

    n_matched = sum(1 for p in pair_econ if p.get("matched"))
    n_unmatched = len(pair_econ) - n_matched

    primary_class, stop = classify(
        timing_mean,
        lodo_all_pos(timing_lodo),
        sel_mean,
        lodo_all_pos(sel_lodo),
        abs_mean,
        lodo_all_pos(abs_lodo),
        mean([v for _, v in dir_pair_rows]) if dir_pair_rows else None,
        lodo_all_pos(dir_lodo),
        n_matched,
        len(abs_ev_rows),
        len(timing_delta_rows),
    )

    delay_summary = {
        str(d): {
            "n": len(delay_paired[d]),
            "meanPairedDeltaCpcVsDelay0Aggressive": mean(delay_paired[d]),
        }
        for d in DELAYS_ENTRY_MS
    }

    match_quality = {
        "nTreated": len(treated_cov),
        "nMatched": n_matched,
        "nUnmatched": n_unmatched,
        "nControlsPool": len(all_controls),
        "nEff": n_matched,
        "meanAbsAskGap": mean([p["matchBalance"]["absAskGap"] for p in pair_econ if p.get("matched") and p.get("matchBalance")]),
        "meanAbsRemainingGapMs": mean([p["matchBalance"]["absRemainingGapMs"] for p in pair_econ if p.get("matched") and p.get("matchBalance")]),
        "meanAbsSpreadGap": mean([p["matchBalance"]["absSpreadGap"] for p in pair_econ if p.get("matched") and p.get("matchBalance")]),
    }

    # Actual-dollar diagnostic (secondary)
    actual_dollar = {
        "n": len(single),
        "sumNet": sum(float(e.get("realizedNetDollars") or 0) for e in single),
        "meanNet": mean([float(e.get("realizedNetDollars") or 0) for e in single]),
        "meanQty": mean([float(e.get("entryQty") or 0) for e in single]),
    }

    # Unresolved sensitivity: treat missing P3 as 0 vs exclude
    def unresolved_bounds(rows_cpc: list[float | None]):
        excl = [x for x in rows_cpc if x is not None]
        as_zero = [0.0 if x is None else x for x in rows_cpc]
        return {"excludeUnresolvedMean": mean(excl), "unresolvedAsZeroMean": mean(as_zero), "nExcl": len(excl), "nAll": len(rows_cpc)}

    summary = {
        "studyId": STUDY_ID,
        "frozen": True,
        "cohort": {
            "singleEntryJoined": len(single),
            "multiEntryJoinedDiagnosticOnly": len(multi),
            "windowUtc": {"startInclusive": "2026-12-06", "endExclusive": "2026-12-12"},
        },
        "executive": {
            "q1_absoluteEntryValueCpc": abs_mean,
            "q2_timingDelay15sMinusDelay0AggressiveCpc": timing_mean,
            "q3_selectionPairedDeltaP3Cpc": sel_mean,
            "q4_managementNote": "P3 vs actual already studied (#150/#156); this diagnostic isolates entry",
            "directionalDeltaSettlementCpc": mean([v for _, v in dir_pair_rows]) if dir_pair_rows else None,
            "primaryClass": primary_class,
            "stopVsConfirm": stop,
        },
        "interpretation": {
            "primaryClass": primary_class,
            "stopVsConfirm": stop,
            "classes": {
                "A": "Timing defect only",
                "B": "Relative selection skill; absolute EV≤0",
                "C": "Directional judgment without absolute +EV",
                "D": "Absolute economic entry value",
                "E": "Management-dominated / no entry skill",
            },
        },
        "studyA": {
            "delaySummary": delay_summary,
            "timingLodo": timing_lodo,
            "forward": {
                "medianMfe": median([r["forward"]["mfeCents"] for r in study_a if r["forward"]["mfeCents"] is not None]),
                "medianMae": median([r["forward"]["maeCents"] for r in study_a if r["forward"]["maeCents"] is not None]),
                "medianTimeToMeaningfulMs": median(
                    [r["forward"]["timeToMeaningfulMoveMs"] for r in study_a if r["forward"]["timeToMeaningfulMoveMs"] is not None]
                ),
            },
            "makerGapMean": mean([r["actualFillVsAskCents"] for r in study_a if r["actualFillVsAskCents"] is not None]),
        },
        "studyB": {
            "matchQuality": match_quality,
            "selectionMeanPairedDeltaP3Cpc": sel_mean,
            "selectionLodo": sel_lodo,
            "absoluteEvMeanCpc": abs_mean,
            "absoluteLodo": abs_lodo,
            "unresolvedBoundsAbs": unresolved_bounds([r["baseP3"].get("cpc") for r in study_a]),
        },
        "studyC": {
            "treated": treated_dir,
            "controls": control_dir,
            "pairedSettlementDeltaMean": mean([v for _, v in dir_pair_rows]) if dir_pair_rows else None,
            "directionalLodo": dir_lodo,
        },
        "actualDollarDiagnostic": actual_dollar,
        "notes": [
            "Maker improvement vs aggressive acquisition is not timing skill.",
            "Timing paired Δ is delay15 − delay0 (aggressive ask), not vs actual fill.",
            "P3 centsPerContract is gross signed ¢ (fees in netDollars only; #150 parity).",
            "Relative selection ≠ absolute EV.",
            "November holdout not used for entry hypotheses.",
            "Frozen P3 semantics unchanged (+10/−5 @ 250ms).",
            "1-contract primary; actual-dollar secondary.",
        ],
    }

    # Persist
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    (OUT / "study-a-per-episode.json").write_text(json.dumps(study_a, indent=2) + "\n")
    (OUT / "study-b-pairs.json").write_text(json.dumps(pair_econ, indent=2) + "\n")
    (OUT / "match-quality.json").write_text(json.dumps(match_quality, indent=2) + "\n")
    render_html(summary, OUT / "report.html")

    # Manifest of inputs (hashes of path-char only — not full parquet)
    manifest = {
        "studyId": STUDY_ID,
        "pathCharPerEpisodeSha256": sha256_file(PATH_CHAR / "per-episode-metrics.json"),
        "nSingle": len(single),
        "tickers": tickers,
        "matchSeed": MATCH_SEED,
        "forbiddenHoldoutUtc": sorted(FORBIDDEN_UTC),
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(summary["executive"], indent=2))
    print(f"Wrote {OUT}")


def metrics_by_id(metrics, eid):
    for e in metrics:
        if e["episodeId"] == eid:
            return e
    raise KeyError(eid)


def median(xs: list[float]) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    n = len(s)
    mid = n // 2
    if n % 2:
        return s[mid]
    return (s[mid - 1] + s[mid]) / 2


if __name__ == "__main__":
    main()
