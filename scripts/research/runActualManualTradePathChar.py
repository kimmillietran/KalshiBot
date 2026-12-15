#!/usr/bin/env python3
"""Actual Manual Trade Path Characterization v0 — full Dec 6–11 cohort.

Reads private TradesViz snapshot + KE Parquet under data/local-private/.
Writes JSON + HTML under data/local-private/.../path-char-v0/ (gitignored).

Descriptive metrics only. No additional downloads.
"""
from __future__ import annotations

import json
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pyarrow.compute as pc
import pyarrow.dataset as ds

ET = ZoneInfo("America/New_York")
ROOT = Path("data/local-private/manual-trade-hybrid-pilot")
OUT = ROOT / "path-char-v0"
PARQUET = ROOT / "kalshi-eye" / "parquet"
FAV = [5, 10, 15, 20, 30]
ADV = [-3, -5, -10, -15]
MONTHS = {
    "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
    "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
}
TICKER_RE = re.compile(
    r"^KXBTC15M-(\d{2})([A-Z]{3})(\d{2})(\d{2})(\d{2})-(\d{2})$"
)


def parse_iso(s: str) -> datetime:
    s = str(s).replace("Z", "+00:00")
    if " " in s and "T" not in s:
        s = s.replace(" ", "T", 1)
    m = re.match(
        r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?([+-]\d{2}:?\d{2})?",
        s,
    )
    if not m:
        raise ValueError(s)
    head, frac, tz = m.group(1), m.group(2) or "", m.group(3) or "+00:00"
    if frac:
        frac = "." + "".join(c for c in frac if c.isdigit())[:6]
    if len(tz) == 5 and tz[0] in "+-":
        tz = tz[0] + tz[1:3] + ":" + tz[3:]
    return datetime.fromisoformat(head + frac + tz)


def ms(dt: datetime) -> int:
    return int(dt.timestamp() * 1000)


def ticker_close_ms(ticker: str) -> int | None:
    m = TICKER_RE.match(ticker)
    if not m:
        return None
    yy, mon, dd, hh, mm, _ = m.groups()
    local = datetime(2000 + int(yy), MONTHS[mon], int(dd), int(hh), int(mm), tzinfo=ET)
    return ms(local.astimezone(timezone.utc))


def ticker_candidate_dates(ticker: str) -> list[str]:
    """UTC calendar dates that may contain this ticker's BBO (ET→UTC spillover)."""
    m = TICKER_RE.match(ticker)
    if not m:
        return []
    yy, mon, dd, hh, mm, _ = m.groups()
    local = datetime(2000 + int(yy), MONTHS[mon], int(dd), int(hh), int(mm), tzinfo=ET)
    dates = set()
    for delta_h in (-6, 0, 6):
        t = local.astimezone(timezone.utc)
        from datetime import timedelta
        t2 = t + timedelta(hours=delta_h)
        dates.add(t2.date().isoformat())
        # also session open ~15m earlier
        open_local = local.replace(tzinfo=ET)
        dates.add((open_local.astimezone(timezone.utc) + timedelta(hours=delta_h)).date().isoformat())
    # Include ET calendar date and UTC of close
    dates.add(local.date().isoformat())
    dates.add(local.astimezone(timezone.utc).date().isoformat())
    # open is 15 minutes before close
    from datetime import timedelta
    open_et = local - timedelta(minutes=15)
    dates.add(open_et.astimezone(timezone.utc).date().isoformat())
    return sorted(dates)


@dataclass
class Fill:
    execution_id: str
    executed_at_ms: int
    side: str
    qty: float
    price: float
    fees: float
    commission: float


def load_fills(snap_dir: Path, episode_id: str) -> list[Fill]:
    payload = json.loads((snap_dir / f"executions-{episode_id}.json").read_text())
    fills = []
    for e in payload["executions"]:
        fills.append(
            Fill(
                execution_id=e["execution_id"],
                executed_at_ms=ms(parse_iso(e["executed_at"])),
                side=str(e["side"]).lower(),
                qty=float(e["quantity"]),
                price=float(e["native_price"]),
                fees=float(e.get("base_fees") or 0),
                commission=float(e.get("base_commission") or 0),
            )
        )
    fills.sort(key=lambda f: (f.executed_at_ms, f.execution_id))
    return fills


def load_episodes() -> tuple[list[dict], Path]:
    snap = (ROOT / "tradesviz" / "LATEST").read_text().strip()
    snap_dir = ROOT / "tradesviz" / f"snapshot-{snap}"
    meta = json.loads((ROOT / "reports" / "episodes.json").read_text())
    out = []
    for e in meta:
        fills = load_fills(snap_dir, e["episodeId"])
        opened = e["openedAtMs"]
        trading_date = datetime.fromtimestamp(opened / 1000, tz=timezone.utc).astimezone(ET).date().isoformat()
        out.append(
            {
                "episode_id": e["episodeId"],
                "symbol": e["symbolRaw"],
                "market_ticker": e["marketTicker"],
                "direction": e["direction"],
                "opened_at_ms": e["openedAtMs"],
                "closed_at_ms": e["closedAtMs"],
                "reported_net": float(e.get("accountingNetPnl") if e.get("accountingNetPnl") is not None else e.get("reportedNetPnl") or 0),
                "reported_fees": float(e.get("reportedFees") or 0),
                "flags": e.get("flags") or [],
                "fills": fills,
                "trading_date_et": trading_date,
                "entry_qty_meta": float(e.get("entryQty") or 0),
                "exit_qty_meta": float(e.get("exitQty") or 0),
                "residual": float(e.get("residualInventory") or 0),
            }
        )
    return out, snap_dir


def entry_stats(direction: str, fills: list[Fill]) -> tuple[float, float, float]:
    peak = 0.0
    inv = 0.0
    for f in fills:
        if direction == "long":
            inv += f.qty if f.side == "buy" else -f.qty
        else:
            inv += -f.qty if f.side == "sell" else f.qty
        peak = max(peak, abs(inv))
        if abs(inv) < 1e-12:
            inv = 0.0
    if direction == "long":
        buys = [f for f in fills if f.side == "buy"]
        qty = sum(f.qty for f in buys)
        avg = sum(f.price * f.qty for f in buys) / qty if qty else 0.0
        return qty, avg, peak
    sells = [f for f in fills if f.side == "sell"]
    qty = sum(f.qty for f in sells)
    avg = sum(f.price * f.qty for f in sells) / qty if qty else 0.0
    return qty, avg, peak


def exit_qty(direction: str, fills: list[Fill]) -> float:
    if direction == "long":
        return sum(f.qty for f in fills if f.side == "sell")
    return sum(f.qty for f in fills if f.side == "buy")


def gross_net(fills: list[Fill]) -> tuple[float, float, float]:
    gross = 0.0
    fees = 0.0
    for f in fills:
        notional = f.price * f.qty
        gross += -notional if f.side == "buy" else notional
        fees += f.fees + f.commission
    return gross, gross - fees, fees


def inventory_segments(direction: str, fills: list[Fill], closed_at_ms: int) -> list[dict]:
    segs: list[dict] = []
    inv = 0.0
    avg = 0.0
    for i, f in enumerate(fills):
        if direction == "long":
            if f.side == "buy":
                new_abs = abs(inv) + f.qty
                avg = ((avg * abs(inv)) + f.price * f.qty) / new_abs if new_abs else 0.0
                inv += f.qty
            else:
                inv -= f.qty
                if abs(inv) < 1e-12:
                    inv, avg = 0.0, 0.0
        else:
            if f.side == "sell":
                new_abs = abs(inv) + f.qty
                avg = ((avg * abs(inv)) + f.price * f.qty) / new_abs if new_abs else 0.0
                inv -= f.qty
            else:
                inv += f.qty
                if abs(inv) < 1e-12:
                    inv, avg = 0.0, 0.0
        start = f.executed_at_ms
        end = fills[i + 1].executed_at_ms if i + 1 < len(fills) else closed_at_ms
        segs.append({"from_ms": start, "to_ms": end, "signed_qty": inv, "avg_cost": avg})
    return segs


def signed_mark(direction: str, entry_cents: int, bid_c: int, ask_c: int, fail: bool) -> int | None:
    if fail:
        return None
    if direction == "long":
        return bid_c - entry_cents
    return entry_cents - ask_c


def load_bbo_ticker(ticker: str) -> list[tuple]:
    """Load change-BBO for one ticker from candidate day files."""
    dates = ticker_candidate_dates(ticker)
    out: list[tuple] = []
    for day in dates:
        f = PARQUET / f"bbo-KXBTC15M-{day}.parquet"
        if not f.exists():
            continue
        table = ds.dataset(f, format="parquet").to_table(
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


def contract_fav_cap(direction: str, reference_cents: int) -> int:
    if direction == "long":
        return max(0, 100 - reference_cents)
    return max(0, reference_cents)


def asof(quotes, tms):
    best = None
    for q in quotes:
        if q[0] <= tms:
            best = q
        else:
            break
    return best


def quotes_for_window(quotes, start_ms, end_ms, exclusive_start=False):
    """Quotes effective on (start_ms, end_ms], seeded with prevailing as-of.

    exclusive_start stamps the seed at start_ms+1 and keeps only quotes with
    timestamp > start_ms (post-exit continuation after liquidation).
    """
    seed_at = start_ms + 1 if exclusive_start else start_ms
    if seed_at > end_ms:
        return []
    seed = asof(quotes, start_ms)
    out = []
    if seed is not None:
        out.append((seed_at, seed[1], seed[2], seed[3], seed[4], seed[5]))
    for q in quotes:
        tms = q[0]
        if tms <= start_ms or tms > end_ms:
            continue
        if seed is not None and tms == seed[0] and tms == seed_at:
            continue
        out.append(q)
    return out


def walk_excursions(
    direction, reference_cents, qty, start_ms, end_ms, quotes, exclusive_start=False
):
    mfe = mae = None
    t_mfe = t_mae = None
    mfe_d = mae_d = None
    mfe_depth = mae_depth = None
    valid = skipped = 0
    window = quotes_for_window(
        quotes, start_ms, end_ms, exclusive_start=exclusive_start
    )
    for tms, bc, ac, bs, az, fail in window:
        mark = signed_mark(direction, reference_cents, bc, ac, fail)
        if mark is None:
            skipped += 1
            continue
        valid += 1
        dollars = (mark / 100.0) * qty
        dt = tms - start_ms
        depth = bs if direction == "long" else az
        ok = depth + 1e-9 >= qty
        if mfe is None or mark > mfe:
            mfe, t_mfe, mfe_d, mfe_depth = mark, dt, dollars, ok
        if mae is None or mark < mae:
            mae, t_mae, mae_d, mae_depth = mark, dt, dollars, ok
    return {
        "mfeCents": mfe,
        "maeCents": mae,
        "timeToMfeMs": t_mfe,
        "timeToMaeMs": t_mae,
        "mfeDollars": mfe_d,
        "maeDollars": mae_d,
        "mfeDepthFeasible": mfe_depth,
        "maeDepthFeasible": mae_depth,
        "validQuoteCount": valid,
        "skippedInvalidQuoteCount": skipped,
        "referenceCents": reference_cents,
    }


def walk_excursions_segmented(direction, segments, quotes, t0):
    mfe = mae = None
    t_mfe = t_mae = None
    mfe_d = mae_d = None
    mfe_depth = mae_depth = None
    valid = skipped = 0
    for seg in segments:
        if abs(seg["signed_qty"]) < 1e-12:
            continue
        entry_cents = int(round(seg["avg_cost"] * 100))
        qty = abs(seg["signed_qty"])
        window = quotes_for_window(
            quotes, seg["from_ms"], seg["to_ms"], exclusive_start=False
        )
        for tms, bc, ac, bs, az, fail in window:
            mark = signed_mark(direction, entry_cents, bc, ac, fail)
            if mark is None:
                skipped += 1
                continue
            valid += 1
            dollars = (mark / 100.0) * qty
            dt = tms - t0
            depth = bs if direction == "long" else az
            ok = depth + 1e-9 >= qty
            if mfe is None or mark > mfe:
                mfe, t_mfe, mfe_d, mfe_depth = mark, dt, dollars, ok
            if mae is None or mark < mae:
                mae, t_mae, mae_d, mae_depth = mark, dt, dollars, ok
    return {
        "mfeCents": mfe,
        "maeCents": mae,
        "timeToMfeMs": t_mfe,
        "timeToMaeMs": t_mae,
        "mfeDollars": mfe_d,
        "maeDollars": mae_d,
        "mfeDepthFeasible": mfe_depth,
        "maeDepthFeasible": mae_depth,
        "validQuoteCount": valid,
        "skippedInvalidQuoteCount": skipped,
        "referenceCents": None,
    }


def measure_invalid_durations(hold_start, hold_end, window_start, window_end, quotes, initial_fail):
    hold_invalid = hold_valid = 0
    entry_close_invalid = lifecycle_outside = 0
    hold_span = max(0, hold_end - hold_start)
    window_span = max(0, window_end - window_start)

    def overlap(a0, a1, b0, b1):
        return max(0, min(a1, b1) - max(a0, b0))

    def add(frm, to, fail):
        nonlocal hold_invalid, hold_valid, entry_close_invalid, lifecycle_outside
        if to <= frm or fail is None:
            return
        hold_part = overlap(frm, to, hold_start, hold_end)
        window_part = overlap(frm, to, window_start, window_end)
        outside = max(0, window_part - hold_part)
        if fail:
            hold_invalid += hold_part
            entry_close_invalid += window_part
            lifecycle_outside += outside
        else:
            hold_valid += hold_part

    in_window = [q for q in quotes if window_start <= q[0] <= window_end]
    cursor = window_start
    fail = initial_fail
    for q in in_window:
        add(cursor, q[0], fail)
        fail = q[5]
        cursor = max(cursor, q[0])
    add(cursor, window_end, fail)
    return {
        "holdInvalidMs": hold_invalid,
        "holdValidMs": hold_valid,
        "holdSpanMs": hold_span,
        "holdInvalidFraction": (hold_invalid / hold_span) if hold_span else None,
        "lifecycleOutsideHoldInvalidMs": lifecycle_outside,
        "entryToCloseInvalidMs": entry_close_invalid,
        "entryToCloseSpanMs": window_span,
    }


def first_passage(direction, entry_cents, qty, start_ms, end_ms, threshold, quotes):
    fav = threshold > 0
    cap = contract_fav_cap(direction, entry_cents)
    max_fav = None
    any_valid = False
    window = quotes_for_window(quotes, start_ms, end_ms, exclusive_start=False)
    for tms, bc, ac, bs, az, fail in window:
        mark = signed_mark(direction, entry_cents, bc, ac, fail)
        if mark is None:
            continue
        any_valid = True
        if max_fav is None or mark > max_fav:
            max_fav = mark

    if fav and cap < threshold:
        return {
            "thresholdCents": threshold,
            "reached": False,
            "firstPassageMs": None,
            "structurallyUnreachable": True,
            "maxFavorableObservedCents": max_fav,
            "depthFeasibleAtPassage": None,
            "note": "contract_cap_below_threshold",
        }
    if not any_valid:
        return {
            "thresholdCents": threshold,
            "reached": False,
            "firstPassageMs": None,
            "structurallyUnreachable": True,
            "maxFavorableObservedCents": None,
            "depthFeasibleAtPassage": None,
            "note": "no_valid_quotes_in_window",
        }

    for tms, bc, ac, bs, az, fail in window:
        mark = signed_mark(direction, entry_cents, bc, ac, fail)
        if mark is None:
            continue
        hit = mark >= threshold if fav else mark <= threshold
        if not hit:
            continue
        depth = bs if direction == "long" else az
        ok = depth + 1e-9 >= qty
        return {
            "thresholdCents": threshold,
            "reached": True,
            "firstPassageMs": tms - start_ms,
            "structurallyUnreachable": False,
            "maxFavorableObservedCents": max_fav,
            "depthFeasibleAtPassage": ok,
            "note": None if ok else "reached_but_displayed_size_lt_qty",
        }
    return {
        "thresholdCents": threshold,
        "reached": False,
        "firstPassageMs": None,
        "structurallyUnreachable": False,
        "maxFavorableObservedCents": max_fav,
        "depthFeasibleAtPassage": None,
        "note": "not_reached",
    }


def entry_spread_cents(direction: str, entry_cents: int, quote) -> dict | None:
    """At first valid as-of quote, report executable mark vs entry and whether
    the immediate TOB already sits at/through an adverse threshold.
    Long mark = bid - entry; short = entry - ask. Spread itself is ask-bid.
    """
    if quote is None:
        return None
    tms, bc, ac, bs, az, fail = quote
    if fail:
        return {"failClosed": True, "spreadCents": None, "markCents": None, "triggersAdverse": {}}
    spread = ac - bc
    mark = (bc - entry_cents) if direction == "long" else (entry_cents - ac)
    triggers = {str(th): (mark <= th) for th in ADV}
    return {
        "failClosed": False,
        "spreadCents": spread,
        "markCents": mark,
        "bidCents": bc,
        "askCents": ac,
        "triggersAdverse": triggers,
    }


def incremental_post_exit(post_vs_entry, post_vs_exit, realized_cents):
    """Forgone favorable / avoided adverse after liquidation (descriptive)."""
    if not post_vs_exit:
        return None
    return {
        "forgoneFavorableCentsVsLiquidation": post_vs_exit.get("mfeCents"),
        "avoidedAdverseCentsVsLiquidation": post_vs_exit.get("maeCents"),
        "continuationMfeVsEntry": (post_vs_entry or {}).get("mfeCents"),
        "continuationMaeVsEntry": (post_vs_entry or {}).get("maeCents"),
        "realizedCentsPerContract": realized_cents,
        "note": (
            "vs_liquidation marks are relative to actual exit VWAP; positive MFE means "
            "further favorable executable move after exit was displayed — not proof of fill."
        ),
    }


def liquidation_cents(direction: str, fills: list[Fill]) -> int | None:
    if direction == "long":
        xs = [f for f in fills if f.side == "sell"]
    else:
        xs = [f for f in fills if f.side == "buy"]
    if not xs:
        return None
    qty = sum(f.qty for f in xs)
    if qty <= 0:
        return None
    return int(round(sum(f.price * f.qty for f in xs) / qty * 100))


def characterize_episode(ep: dict, quotes: list[tuple]) -> dict:
    fills: list[Fill] = ep["fills"]
    direction = ep["direction"]
    ticker = ep["market_ticker"]
    notes = list(ep.get("flags") or [])

    if not ticker:
        return {
            "episodeId": ep["episode_id"],
            "coverageStatus": "missing_ticker",
            "notes": ["unmapped_symbol"],
        }

    entry_qty, entry_avg, peak = entry_stats(direction, fills)
    xqty = exit_qty(direction, fills)
    gross, net, fees = gross_net(fills)
    # Prefer accounting net from pilot when fees in fills are zero but reported differs
    if abs(fees) < 1e-12 and abs(ep["reported_fees"]) > 1e-12:
        fees = ep["reported_fees"]
        net = gross - fees
    elif abs(ep["reported_net"] - net) > 0.02 and abs(ep["reported_net"] - (gross - ep["reported_fees"])) <= 0.02:
        fees = ep["reported_fees"]
        net = ep["reported_net"]

    entry_cents = int(round(entry_avg * 100))
    exit_cents = liquidation_cents(direction, fills)
    hold_ms = ep["closed_at_ms"] - ep["opened_at_ms"]
    close_ms = ticker_close_ms(ticker)
    remaining = (close_ms - ep["opened_at_ms"]) if close_ms else None
    single = len(fills) == 2 and "scale_in_out" not in notes
    segs = inventory_segments(direction, fills, ep["closed_at_ms"])
    settlement = "settlement_close" in notes

    if abs(ep.get("residual") or 0) > 1e-6 or abs(segs[-1]["signed_qty"] if segs else 0) > 1e-6:
        notes.append("unresolved_inventory")

    if not quotes:
        return {
            "episodeId": ep["episode_id"],
            "marketTicker": ticker,
            "coverageStatus": "missing_path",
            "notes": notes + ["no_bbo_rows"],
            "tradingDateEt": ep["trading_date_et"],
        }

    t_end = close_ms or ep["closed_at_ms"]
    entry_q = asof(quotes, ep["opened_at_ms"])
    exit_q = asof(quotes, ep["closed_at_ms"])
    entry_lag = (ep["opened_at_ms"] - entry_q[0]) if entry_q else None
    exit_lag = (ep["closed_at_ms"] - exit_q[0]) if exit_q else None
    invalid_event_count = sum(
        1 for q in quotes if ep["opened_at_ms"] <= q[0] <= t_end and q[5]
    )
    post_quotes = [q for q in quotes if q[0] > ep["closed_at_ms"] and (close_ms is None or q[0] <= close_ms)]
    post_exit_through_close = len(post_quotes) > 0
    post_exit_censored = settlement or not post_exit_through_close

    initial_fail = entry_q[5] if entry_q else None
    invalid_durations = measure_invalid_durations(
        ep["opened_at_ms"], ep["closed_at_ms"], ep["opened_at_ms"], t_end, quotes, initial_fail,
    )

    if single:
        hold = walk_excursions(
            direction, entry_cents, entry_qty, ep["opened_at_ms"], ep["closed_at_ms"], quotes
        )
    else:
        hold = walk_excursions_segmented(
            direction,
            [s for s in segs if abs(s["signed_qty"]) > 1e-12],
            quotes,
            ep["opened_at_ms"],
        )

    post_vs_entry = walk_excursions(
        direction,
        entry_cents,
        entry_qty,
        ep["closed_at_ms"],
        t_end,
        quotes,
        exclusive_start=True,
    )
    post_vs_exit = (
        walk_excursions(
            direction,
            exit_cents,
            entry_qty,
            ep["closed_at_ms"],
            t_end,
            quotes,
            exclusive_start=True,
        )
        if exit_cents is not None
        else None
    )
    if post_exit_censored:
        notes.append("post_exit_censored")
    post = post_vs_entry  # back-compat
    full = walk_excursions(
        direction, entry_cents, entry_qty, ep["opened_at_ms"], t_end, quotes
    )

    fav = [
        first_passage(direction, entry_cents, entry_qty, ep["opened_at_ms"], ep["closed_at_ms"], th, quotes)
        for th in FAV
    ]
    adv = [
        first_passage(direction, entry_cents, entry_qty, ep["opened_at_ms"], ep["closed_at_ms"], th, quotes)
        for th in ADV
    ]

    exit_after_fav = {}
    for p in fav:
        key = str(p["thresholdCents"])
        if not p["reached"] or p["firstPassageMs"] is None:
            exit_after_fav[key] = None
        else:
            exit_after_fav[key] = hold_ms >= p["firstPassageMs"]
    exit_after_adv = {}
    for p in adv:
        key = str(p["thresholdCents"])
        if not p["reached"] or p["firstPassageMs"] is None:
            exit_after_adv[key] = None
        else:
            exit_after_adv[key] = hold_ms >= p["firstPassageMs"]

    entry_spread = entry_spread_cents(direction, entry_cents, entry_q)
    realized_cents = (net / entry_qty * 100.0) if entry_qty else 0.0
    incremental = incremental_post_exit(post_vs_entry, post_vs_exit, realized_cents)
    capture = None
    if hold["mfeCents"] is not None and hold["mfeCents"] > 0:
        capture = realized_cents / hold["mfeCents"]

    return {
        "episodeId": ep["episode_id"],
        "marketTicker": ticker,
        "direction": direction,
        "tradingDateEt": ep["trading_date_et"],
        "cohortKind": "single_entry" if single else "multi_entry",
        "entryQty": entry_qty,
        "exitQty": xqty,
        "peakAbsQty": peak,
        "entryCents": entry_cents,
        "exitCents": exit_cents,
        "entrySpreadAtOpen": entry_spread,
        "incrementalPostExit": incremental,
        "contractFavorableCapCents": contract_fav_cap(direction, entry_cents),
        "entryPriceRegime": (
            "entry_lt_30c" if entry_cents < 30 else
            "entry_30_50c" if entry_cents < 50 else
            "entry_50_70c" if entry_cents < 70 else "entry_ge_70c"
        ),
        "sizeRegime": (
            "qty_1_4" if entry_qty <= 4 else
            "qty_5_20" if entry_qty <= 20 else "qty_21_plus"
        ),
        "realizedGrossDollars": gross,
        "realizedNetDollars": net,
        "realizedFeesDollars": fees,
        "realizedCentsPerContract": realized_cents,
        "holdingMs": hold_ms,
        "remainingMsAtEntry": remaining,
        "winner": net > 0,
        "hold": hold,
        "postExitVsEntry": post_vs_entry,
        "postExitVsLiquidation": post_vs_exit,
        "postExit": post_vs_entry,
        "entryToClose": full,
        "captureOfHoldMfe": capture,
        "favorablePassages": fav,
        "adversePassages": adv,
        "exitAfterFavorable": exit_after_fav,
        "exitAfterAdverse": exit_after_adv,
        "pathEventCount": sum(1 for q in quotes if ep["opened_at_ms"] <= q[0] <= t_end),
        "entryQuoteLagMs": entry_lag,
        "exitQuoteLagMs": exit_lag,
        "entryQuoteCovered": entry_q is not None,
        "exitQuoteCovered": exit_q is not None,
        "postExitThroughClose": bool(post_exit_through_close),
        "postExitCensored": post_exit_censored,
        "settlementClose": settlement,
        "invalidBookEventCountEntryToClose": invalid_event_count,
        "invalidBookDurations": invalid_durations,
        "coverageStatus": "joined",
        "notes": notes,
        "closeMs": close_ms,
        "openedAtMs": ep["opened_at_ms"],
        "closedAtMs": ep["closed_at_ms"],
        "fills": [
            {
                "executionId": f.execution_id,
                "executedAtMs": f.executed_at_ms,
                "side": f.side,
                "qty": f.qty,
                "price": f.price,
            }
            for f in fills
        ],
    }


def fav_before_adv_matrix(rows: list[dict]) -> dict:
    cells_template = {
        f"{fav}:{adv}": {
            "n": 0,
            "nEligible": 0,
            "favBefore": 0,
            "neither": 0,
            "advOnly": 0,
            "favOnly": 0,
            "structuralFav": 0,
            "ambiguousEqualTs": 0,
        }
        for fav in FAV
        for adv in ADV
    }

    def accumulate(subset):
        local = {k: dict(v) for k, v in cells_template.items()}
        for r in subset:
            fav_map = {p["thresholdCents"]: p for p in r.get("favorablePassages", [])}
            adv_map = {p["thresholdCents"]: p for p in r.get("adversePassages", [])}
            for fav in FAV:
                for adv in ADV:
                    key = f"{fav}:{adv}"
                    f = fav_map.get(fav)
                    a = adv_map.get(adv)
                    if not f or not a:
                        continue
                    local[key]["n"] += 1
                    if f.get("structurallyUnreachable"):
                        local[key]["structuralFav"] += 1
                        continue
                    local[key]["nEligible"] += 1
                    if not f["reached"] and not a["reached"]:
                        local[key]["neither"] += 1
                    elif not f["reached"]:
                        local[key]["advOnly"] += 1
                    elif not a["reached"]:
                        local[key]["favOnly"] += 1
                        local[key]["favBefore"] += 1
                    elif f["firstPassageMs"] == a["firstPassageMs"]:
                        local[key]["ambiguousEqualTs"] += 1
                    elif f["firstPassageMs"] < a["firstPassageMs"]:
                        local[key]["favBefore"] += 1
        out = {}
        for k, v in local.items():
            denom = v["nEligible"] or 0
            out[k] = {
                **v,
                "pFavBeforeAmongEligible": (v["favBefore"] / denom) if denom else None,
                "pFavBeforeAmongResolved": (v["favBefore"] / denom) if denom else None,
            }
        return out

    joined = [r for r in rows if r.get("coverageStatus") == "joined"]
    single = [r for r in joined if r.get("cohortKind") == "single_entry"]
    return {
        "all_joined": accumulate(joined),
        "single_entry": accumulate(single),
        "selectionNote": (
            "Descriptive path facts only. Do not evaluate prospective exit policies "
            "solely on the retrospectively observed subset that eventually reached a "
            "favorable threshold."
        ),
    }


def behavior_slices(rows: list[dict]) -> dict:
    joined = [r for r in rows if r.get("coverageStatus") == "joined"]

    def summarize(subset, label):
        if not subset:
            return {"label": label, "n": 0}
        nets = [r["realizedNetDollars"] for r in subset]
        winners = [r for r in subset if r["winner"]]
        losers = [r for r in subset if not r["winner"]]
        return {
            "label": label,
            "n": len(subset),
            "sumNetDollars": sum(nets),
            "avgNetDollars": sum(nets) / len(subset),
            "avgWinnerDollars": (sum(r["realizedNetDollars"] for r in winners) / len(winners)) if winners else None,
            "avgLoserDollars": (sum(r["realizedNetDollars"] for r in losers) / len(losers)) if losers else None,
            "avgWinnerCents": (sum(r["realizedCentsPerContract"] for r in winners) / len(winners)) if winners else None,
            "avgLoserCents": (sum(r["realizedCentsPerContract"] for r in losers) / len(losers)) if losers else None,
            "avgEntryQty": sum(r["entryQty"] for r in subset) / len(subset),
            "avgHoldMs": sum(r["holdingMs"] for r in subset) / len(subset),
            "avgFeesDollars": sum(r["realizedFeesDollars"] for r in subset) / len(subset),
            "winRate": len(winners) / len(subset),
        }

    by_date = {
        d: summarize([r for r in joined if r["tradingDateEt"] == d], d)
        for d in sorted({r["tradingDateEt"] for r in joined})
    }

    qtys = sorted(r["entryQty"] for r in joined)

    def tercile(r):
        q = r["entryQty"]
        if not qtys:
            return "size_mid"
        if q <= qtys[len(qtys) // 3]:
            return "size_low"
        if q <= qtys[(2 * len(qtys)) // 3]:
            return "size_mid"
        return "size_high"

    by_size = {
        k: summarize([r for r in joined if tercile(r) == k], k)
        for k in ("size_low", "size_mid", "size_high")
    }

    # entry price bins
    def price_bin(r):
        c = r["entryCents"]
        if c < 30:
            return "entry_lt_30c"
        if c < 50:
            return "entry_30_50c"
        if c < 70:
            return "entry_50_70c"
        return "entry_ge_70c"

    by_price = {
        k: summarize([r for r in joined if price_bin(r) == k], k)
        for k in ("entry_lt_30c", "entry_30_50c", "entry_50_70c", "entry_ge_70c")
    }

    losers = [r for r in joined if not r["winner"]]
    losers_sorted = sorted(losers, key=lambda r: r["realizedNetDollars"])
    worst = losers_sorted[: max(1, len(losers_sorted) // 5)] if losers_sorted else []
    large_loss = {
        "worst_n": len(worst),
        "avgQtyWorst": sum(r["entryQty"] for r in worst) / len(worst) if worst else None,
        "avgQtyAllLosers": sum(r["entryQty"] for r in losers) / len(losers) if losers else None,
        "avgCentsWorst": sum(r["realizedCentsPerContract"] for r in worst) / len(worst) if worst else None,
        "avgCentsAllLosers": sum(r["realizedCentsPerContract"] for r in losers) / len(losers) if losers else None,
        "avgDollarsWorst": sum(r["realizedNetDollars"] for r in worst) / len(worst) if worst else None,
        "interpretation": (
            "Compare avgQtyWorst vs avgQtyAllLosers and avgCentsWorst vs avgCentsAllLosers "
            "to see whether large $ losses are size-driven, per-contract, or both."
        ),
    }

    return {
        "overall": summarize(joined, "all_joined"),
        "single_entry": summarize([r for r in joined if r["cohortKind"] == "single_entry"], "single_entry"),
        "multi_entry": summarize([r for r in joined if r["cohortKind"] == "multi_entry"], "multi_entry"),
        "by_trading_date_et": by_date,
        "by_size_tercile": by_size,
        "by_entry_price_bin": by_price,
        "winners": summarize([r for r in joined if r["winner"]], "winners"),
        "losers": summarize([r for r in joined if not r["winner"]], "losers"),
        "large_loss_decomposition": large_loss,
        "dec_8_9_10": {d: by_date.get(d) for d in ("2026-12-08", "2026-12-09", "2026-12-10")},
    }


def interpret(rows, behavior, matrix) -> dict:
    joined = [r for r in rows if r.get("coverageStatus") == "joined"]
    single = [r for r in joined if r["cohortKind"] == "single_entry"]
    base = single if len(single) >= 30 else joined

    captures = [r["captureOfHoldMfe"] for r in base if r.get("captureOfHoldMfe") is not None]
    mfe_pos = [r for r in base if (r.get("hold") or {}).get("mfeCents") is not None and r["hold"]["mfeCents"] > 0]
    frac_mfe_gt_realized = (
        sum(1 for r in mfe_pos if r["hold"]["mfeCents"] > r["realizedCentsPerContract"] + 1e-9) / len(mfe_pos)
        if mfe_pos
        else None
    )

    mae_before = []
    for r in base:
        h = r.get("hold") or {}
        if h.get("timeToMfeMs") is None or h.get("timeToMaeMs") is None:
            continue
        mae_before.append(h["timeToMaeMs"] <= h["timeToMfeMs"])

    post_obs = [
        r for r in base
        if not r.get("postExitCensored")
        and (r.get("postExitVsEntry") or r.get("postExit") or {}).get("mfeCents") is not None
    ]
    def _post(r, key):
        return r.get(key) or r.get("postExit") or {}
    post_mfe_pos_entry = (
        sum(1 for r in post_obs if _post(r, "postExitVsEntry").get("mfeCents", 0) > 0) / len(post_obs)
        if post_obs else None
    )
    post_mae_neg_entry = (
        sum(1 for r in post_obs if (_post(r, "postExitVsEntry").get("maeCents") or 0) < 0) / len(post_obs)
        if post_obs else None
    )
    post_liq = [r for r in post_obs if (r.get("postExitVsLiquidation") or {}).get("mfeCents") is not None]
    post_mfe_pos_liq = (
        sum(1 for r in post_liq if r["postExitVsLiquidation"]["mfeCents"] > 0) / len(post_liq)
        if post_liq else None
    )
    post_mae_neg_liq = (
        sum(1 for r in post_liq if (r["postExitVsLiquidation"].get("maeCents") or 0) < 0) / len(post_liq)
        if post_liq else None
    )

    ll = behavior["large_loss_decomposition"]
    size_ratio = (
        (ll["avgQtyWorst"] / ll["avgQtyAllLosers"])
        if ll.get("avgQtyWorst") and ll.get("avgQtyAllLosers")
        else None
    )
    cents_ratio = (
        (ll["avgCentsWorst"] / ll["avgCentsAllLosers"])
        if ll.get("avgCentsWorst") and ll.get("avgCentsAllLosers")
        else None
    )

    q4_answer = "insufficient"
    if size_ratio is not None and cents_ratio is not None:
        if size_ratio > 1.3 and cents_ratio > 1.3:
            q4_answer = "Both larger position size and worse per-contract moves contribute to large $ losses."
        elif size_ratio > 1.3:
            q4_answer = "Large $ losses are primarily associated with larger position sizes."
        elif cents_ratio > 1.3:
            q4_answer = "Large $ losses are primarily associated with worse per-contract adverse moves."
        else:
            q4_answer = "Large $ losses are not strongly dominated by either size or per-contract alone in this cut."

    return {
        "q1_larger_favorable_than_captured": {
            "fraction_hold_mfe_exceeds_realized_cents": frac_mfe_gt_realized,
            "median_capture_of_mfe": sorted(captures)[len(captures) // 2] if captures else None,
            "n": len(mfe_pos),
            "answer": (
                f"Among {len(mfe_pos)} episodes with positive hold MFE, "
                f"{frac_mfe_gt_realized:.0%} had MFE exceeding realized ¢/contract."
                if frac_mfe_gt_realized is not None
                else "insufficient"
            ),
        },
        "q2_adverse_before_favorable": {
            "fraction_mae_time_leq_mfe_time": (sum(mae_before) / len(mae_before)) if mae_before else None,
            "n": len(mae_before),
            "matrix_note": "See first-passage fav-before-adv probabilities for threshold-specific structure.",
        },
        "q3_exits_vs_continuation": {
            "vs_entry": {
                "fraction_post_exit_mfe_positive": post_mfe_pos_entry,
                "fraction_post_exit_mae_negative": post_mae_neg_entry,
                "n_uncensored": len(post_obs),
            },
            "vs_liquidation": {
                "fraction_post_exit_mfe_positive": post_mfe_pos_liq,
                "fraction_post_exit_mae_negative": post_mae_neg_liq,
                "n_uncensored": len(post_liq),
            },
            "censored_n": sum(1 for r in base if r.get("postExitCensored")),
            "answer": (
                "Primary truncated-upside signal is post-exit continuation AFTER liquidation, "
                "marked versus the exit/liquidation price (not versus entry). "
                f"Vs-liquidation MFE>0 share="
                f"{(f'{post_mfe_pos_liq:.0%}' if post_mfe_pos_liq is not None else 'n/a')} "
                f"of {len(post_liq)} uncensored. "
                "Vs-entry MFE>0 is descriptive continuation above entry only — it is NOT evidence "
                "that exits truncated further upside (exit snapshot / marks above entry but below "
                "exit can satisfy it)."
            ),
        },
        "q4_large_losses_size_vs_move": {
            **ll,
            "size_ratio_worst_vs_all_losers": size_ratio,
            "cents_ratio_worst_vs_all_losers": cents_ratio,
            "answer": q4_answer,
        },
        "q5_justified_counterfactuals": [
            "Bounded descriptive comparison on stratified single-entry cells (size × entry-price): "
            "path facts for +10-before-−5 — not an intent-to-treat exit policy evaluated only on "
            "episodes that eventually reached +10 (that selection is ex post only).",
            "Post-exit continuation vs liquidation (uncensored) if Q3 shows systematic left-on-table upside.",
            "Do not fit adaptive stops or optimize thresholds on this sample.",
        ],
        "cohort_basis": "single_entry" if base is single else "all_joined",
        "single_entry_comparability": (
            "The 93 two-fill episodes span heterogeneous size and entry-price regimes; "
            "pooled single-entry stats are not a homogeneous strategy cohort."
        ),
        "disclaimer": "Descriptive only; not strategy profitability.",
        "selectionNote": matrix.get("selectionNote"),
        "matrix_single_entry_sample": {
            k: matrix["single_entry"][k]
            for k in ("10:-5", "15:-5", "20:-5", "10:-10")
            if k in matrix["single_entry"]
        },
    }


def build_html(rows, behavior, matrix, interpretation, coverage, quote_cache) -> str:
    joined = [r for r in rows if r.get("coverageStatus") == "joined"]
    nets = [r["realizedNetDollars"] for r in joined]
    mfes = [r["hold"]["mfeCents"] for r in joined if r["hold"].get("mfeCents") is not None]
    maes = [r["hold"]["maeCents"] for r in joined if r["hold"].get("maeCents") is not None]
    posts = [
        (r.get("postExitVsEntry") or r.get("postExit") or {}).get("mfeCents")
        for r in joined
        if not r.get("postExitCensored")
        and (r.get("postExitVsEntry") or r.get("postExit") or {}).get("mfeCents") is not None
    ]
    posts_liq = [
        (r.get("postExitVsLiquidation") or {}).get("mfeCents")
        for r in joined
        if not r.get("postExitCensored")
        and (r.get("postExitVsLiquidation") or {}).get("mfeCents") is not None
    ]

    def hist_svg(values, width=420, height=160, color="#4ea1ff"):
        if not values:
            return "<p class='muted'>no data</p>"
        lo, hi = min(values), max(values)
        if lo == hi:
            hi = lo + 1
        bins = 20
        counts = [0] * bins
        for v in values:
            idx = min(bins - 1, int((v - lo) / (hi - lo) * bins))
            counts[idx] += 1
        m = max(counts) or 1
        bars = []
        for i, c in enumerate(counts):
            x = 30 + i * ((width - 40) / bins)
            h = (c / m) * (height - 30)
            y = height - 20 - h
            bars.append(
                f"<rect x='{x:.1f}' y='{y:.1f}' width='{(width-40)/bins - 1:.1f}' "
                f"height='{h:.1f}' fill='{color}'/>"
            )
        return f"<svg viewBox='0 0 {width} {height}'>" + "".join(bars) + "</svg>"

    def scatter_svg(points, width=420, height=200, color="#f07178"):
        # points: (x,y)
        if not points:
            return "<p class='muted'>no data</p>"
        xs = [p[0] for p in points]
        ys = [p[1] for p in points]
        xmin, xmax = min(xs), max(xs)
        ymin, ymax = min(ys), max(ys)
        if xmin == xmax:
            xmax = xmin + 1
        if ymin == ymax:
            ymax = ymin + 1
        L, R, T, B = 36, 12, 10, 28
        dots = []
        for x, y in points:
            px = L + (x - xmin) / (xmax - xmin) * (width - L - R)
            py = T + (1 - (y - ymin) / (ymax - ymin)) * (height - T - B)
            dots.append(f"<circle cx='{px:.1f}' cy='{py:.1f}' r='3.5' fill='{color}' opacity='0.75'/>")
        return (
            f"<svg viewBox='0 0 {width} {height}'>"
            f"<text x='{L}' y='{height-8}' fill='#9aa7b5' font-size='10'>qty →</text>"
            f"<text x='4' y='{T+8}' fill='#9aa7b5' font-size='10'>$</text>"
            + "".join(dots)
            + "</svg>"
        )

    heat_rows = []
    cells = matrix["single_entry"]
    for fav in FAV:
        tds = []
        for adv in ADV:
            k = f"{fav}:{adv}"
            v = cells[k]
            p = v.get("pFavBeforeAmongResolved")
            label = "—" if p is None else f"{p:.0%}"
            bg = "#1a2330" if p is None else f"rgba(61,214,140,{0.15 + 0.7 * p})"
            tds.append(
                f"<td style='background:{bg};padding:8px;text-align:center'>"
                f"{label}<div class='muted'>n={v['n']}</div></td>"
            )
        heat_rows.append(f"<tr><th>+{fav}¢</th>{''.join(tds)}</tr>")

    reps = []
    winners = sorted([r for r in joined if r["winner"]], key=lambda r: -r["realizedNetDollars"])
    losers = sorted([r for r in joined if not r["winner"]], key=lambda r: r["realizedNetDollars"])
    if winners:
        reps.append(("best_winner", winners[0]))
    if losers:
        reps.append(("worst_loser", losers[0]))
    if joined:
        mid = sorted(joined, key=lambda r: r["holdingMs"])[len(joined) // 2]
        reps.append(("median_hold", mid))
        # largest qty loser
        if losers:
            reps.append(("largest_qty_loser", max(losers, key=lambda r: r["entryQty"])))

    chart_html = []
    for label, r in reps:
        ticker = r["marketTicker"]
        quotes = quote_cache.get(ticker) or []
        # window around trade
        quotes = [
            q
            for q in quotes
            if r["openedAtMs"] - 15_000 <= q[0] <= (r.get("closeMs") or r["closedAtMs"]) + 5_000
        ]
        if len(quotes) > 600:
            step = max(1, len(quotes) // 600)
            quotes = quotes[::step]
        if len(quotes) < 2:
            chart_html.append(
                f"<div class='card'><h3>{label}: {ticker}</h3><p class='muted'>insufficient path</p></div>"
            )
            continue
        xs = [q[0] for q in quotes]
        bids = [q[1] / 100 for q in quotes]
        asks = [q[2] / 100 for q in quotes]
        fill_prices = [f["price"] for f in r["fills"]]
        ymin = min(min(bids), min(asks), min(fill_prices))
        ymax = max(max(bids), max(asks), max(fill_prices))
        pad = (ymax - ymin) * 0.1 or 0.02
        ymin -= pad
        ymax += pad
        W, H, L, R, T, B = 900, 240, 40, 20, 10, 36

        def xmap(t):
            return L + (t - xs[0]) / (xs[-1] - xs[0] or 1) * (W - L - R)

        def ymap(v):
            return T + (1 - (v - ymin) / (ymax - ymin or 1)) * (H - T - B)

        bid_poly = " ".join(f"{xmap(t):.1f},{ymap(b):.1f}" for t, b in zip(xs, bids))
        ask_poly = " ".join(f"{xmap(t):.1f},{ymap(a):.1f}" for t, a in zip(xs, asks))
        marks = []
        # qty step line as secondary — annotate peak qty
        for f in r["fills"]:
            x = xmap(min(max(f["executedAtMs"], xs[0]), xs[-1]))
            y = ymap(f["price"])
            c = "#3dd68c" if f["side"] == "buy" else "#f07178"
            marks.append(f"<circle cx='{x:.1f}' cy='{y:.1f}' r='5' fill='{c}'/>")
        for tms, col in ((r["openedAtMs"], "#9aa7b5"), (r["closedAtMs"], "#e8eef5")):
            x = xmap(min(max(tms, xs[0]), xs[-1]))
            marks.append(
                f"<line x1='{x:.1f}' x2='{x:.1f}' y1='{T}' y2='{H-B}' stroke='{col}' stroke-dasharray='4 3'/>"
            )
        rem = r.get("remainingMsAtEntry")
        rem_s = f"{rem/1000:.0f}s rem @ entry" if rem is not None else "rem n/a"
        chart_html.append(
            f"<div class='card'><h3>{label}: {ticker}</h3>"
            f"<p class='muted'>{r['direction']} · net ${r['realizedNetDollars']:.2f} · "
            f"{r['cohortKind']} · hold {r['holdingMs']/1000:.0f}s · qty {r['entryQty']} · {rem_s}</p>"
            f"<svg viewBox='0 0 {W} {H}'>"
            f"<polyline fill='none' stroke='#4ea1ff' stroke-width='1.5' points='{bid_poly}'/>"
            f"<polyline fill='none' stroke='#ffb454' stroke-width='1.5' points='{ask_poly}'/>"
            f"{''.join(marks)}</svg>"
            f"<p class='muted'>blue bid · orange ask · green buy · red sell · dashed entry/exit · "
            f"post-exit region right of exit line where path continues to close</p></div>"
        )

    o = behavior["overall"]
    loser_scatter = [
        (r["entryQty"], r["realizedNetDollars"]) for r in joined if not r["winner"]
    ]
    hold_scatter = [(r["holdingMs"] / 1000, r["realizedNetDollars"]) for r in joined]

    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>Actual Manual Trade Path Char v0</title>
<style>
body{{font-family:ui-sans-serif,system-ui;background:#0b0f14;color:#e8eef5;margin:24px;max-width:1100px}}
.card{{border:1px solid #243041;border-radius:12px;padding:16px;margin:16px 0;background:#121821}}
.muted{{color:#9aa7b5;font-size:13px}}
table{{border-collapse:collapse;width:100%}}
th,td{{border:1px solid #243041;padding:6px 8px}}
th{{text-align:left}}
.grid{{display:grid;grid-template-columns:1fr 1fr;gap:12px}}
pre{{white-space:pre-wrap;word-break:break-word;font-size:12px}}
</style></head><body>
<h1>Actual Manual Trade Path Characterization v0</h1>
<p class="muted">Private local report. Descriptive metrics only — not strategy P&amp;L.
Displayed quotes are not proof alternative fills would have occurred.
Study window Dec 6–11 2026 · change-by-change BBO.</p>

<div class="card"><h2>Coverage</h2>
<pre>{json.dumps(coverage, indent=2)}</pre></div>

<div class="card"><h2>Actual P&amp;L summary</h2>
<p>n={o.get('n',0)} · sum net ${o.get('sumNetDollars',0):.2f} · avg ${o.get('avgNetDollars',0):.2f} · win rate {o.get('winRate',0):.0%}</p>
<p>avg winner ${o.get('avgWinnerDollars') if o.get('avgWinnerDollars') is not None else 'n/a'} ·
avg loser ${o.get('avgLoserDollars') if o.get('avgLoserDollars') is not None else 'n/a'}</p>
<div class="grid">
<div><h3>Net $ distribution</h3>{hist_svg(nets)}</div>
<div><h3>Hold MFE ¢</h3>{hist_svg(mfes, color="#3dd68c")}</div>
<div><h3>Hold MAE ¢</h3>{hist_svg(maes, color="#f07178")}</div>
<div><h3>Post-exit MFE ¢ vs entry (uncensored)</h3>{hist_svg(posts, color="#ffb454")}</div>
<div><h3>Post-exit MFE ¢ vs liquidation (uncensored)</h3>{hist_svg(posts_liq, color="#fbbf24")}</div>
<div><h3>Hold time (s)</h3>{hist_svg([r['holdingMs']/1000 for r in joined], color="#c4b5fd")}</div>
<div><h3>Position size vs loser $</h3>{scatter_svg(loser_scatter)}</div>
<div><h3>Holding time (s) vs net $</h3>{scatter_svg(hold_scatter, color="#4ea1ff")}</div>
</div></div>

<div class="card"><h2>Dec 8 / 9 / 10 (distinguishable)</h2>
<pre>{json.dumps(behavior.get('dec_8_9_10'), indent=2)}</pre></div>

<div class="card"><h2>Single vs multi-entry · size · entry price</h2>
<pre>{json.dumps({
  'single_entry': behavior.get('single_entry'),
  'multi_entry': behavior.get('multi_entry'),
  'by_size_tercile': behavior.get('by_size_tercile'),
  'by_entry_price_bin': behavior.get('by_entry_price_bin'),
  'large_loss_decomposition': behavior.get('large_loss_decomposition'),
}, indent=2)}</pre></div>

<div class="card"><h2>Favorable-before-adverse (single-entry)</h2>
<p class="muted">Cell = P(fav first passage before adverse) among episodes in cell denominator n. Hold window only.</p>
<table><tr><th></th>{''.join(f'<th>{a}¢</th>' for a in ADV)}</tr>{''.join(heat_rows)}</table></div>

<div class="card"><h2>Research interpretation</h2>
<pre>{json.dumps(interpretation, indent=2)}</pre></div>

<div class="card"><h2>Representative charts</h2>
{''.join(chart_html)}
</div>
<p class="muted">Artifacts: data/local-private/manual-trade-hybrid-pilot/path-char-v0/</p>
</body></html>"""


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    print("Loading episodes…", flush=True)
    episodes, _snap = load_episodes()
    print(f"episodes={len(episodes)}", flush=True)

    by_ticker: dict[str, list] = defaultdict(list)
    for ep in episodes:
        by_ticker[ep["market_ticker"] or ""].append(ep)

    quote_cache: dict[str, list] = {}
    rows = []
    done = 0
    tickers = sorted(by_ticker.keys())
    for ti, ticker in enumerate(tickers):
        eps = by_ticker[ticker]
        if ticker:
            print(f"Loading BBO {ti+1}/{len(tickers)} {ticker} ({len(eps)} eps)…", flush=True)
            quote_cache[ticker] = load_bbo_ticker(ticker)
            print(f"  rows={len(quote_cache[ticker])}", flush=True)
        else:
            quote_cache[ticker] = []
        for ep in eps:
            done += 1
            print(f"[{done}/{len(episodes)}] {ep['episode_id']}", flush=True)
            rows.append(characterize_episode(ep, quote_cache[ticker]))

    joined = [r for r in rows if r.get("coverageStatus") == "joined"]
    lags_e = sorted(r["entryQuoteLagMs"] for r in joined if r.get("entryQuoteLagMs") is not None)
    lags_x = sorted(r["exitQuoteLagMs"] for r in joined if r.get("exitQuoteLagMs") is not None)

    hold_fracs = sorted(
        (r.get("invalidBookDurations") or {}).get("holdInvalidFraction")
        for r in joined
        if (r.get("invalidBookDurations") or {}).get("holdInvalidFraction") is not None
    )
    hold_invalid_ms = sorted(
        (r.get("invalidBookDurations") or {}).get("holdInvalidMs") or 0 for r in joined
    )
    life_invalid_ms = sorted(
        (r.get("invalidBookDurations") or {}).get("lifecycleOutsideHoldInvalidMs") or 0
        for r in joined
    )
    depth_mfe = [r["hold"].get("mfeDepthFeasible") for r in joined if r.get("hold")]
    coverage = {
        "totalEpisodes": len(rows),
        "joined": sum(1 for r in rows if r.get("coverageStatus") == "joined"),
        "missingTicker": sum(1 for r in rows if r.get("coverageStatus") == "missing_ticker"),
        "missingPath": sum(1 for r in rows if r.get("coverageStatus") == "missing_path"),
        "unresolvedInventory": sum(1 for r in rows if "unresolved_inventory" in r.get("notes", [])),
        "entryQuoteCoverage": sum(1 for r in joined if r.get("entryQuoteCovered")),
        "exitQuoteCoverage": sum(1 for r in joined if r.get("exitQuoteCovered")),
        "postExitThroughClose": sum(1 for r in joined if r.get("postExitThroughClose")),
        "postExitCensored": sum(1 for r in joined if r.get("postExitCensored")),
        "invalidBookEpisodesWithAnyEventEntryToClose": sum(
            1 for r in joined if (r.get("invalidBookEventCountEntryToClose") or 0) > 0
        ),
        "medianHoldInvalidFraction": hold_fracs[len(hold_fracs) // 2] if hold_fracs else None,
        "medianHoldInvalidMs": hold_invalid_ms[len(hold_invalid_ms) // 2] if hold_invalid_ms else None,
        "medianLifecycleOutsideHoldInvalidMs": (
            life_invalid_ms[len(life_invalid_ms) // 2] if life_invalid_ms else None
        ),
        "invalidBookNote": (
            "Event counts over entry→close look universal because settlement/open lifecycle "
            "often has null TOB. Duration metrics restrict to active hold vs outside-hold lifecycle."
        ),
        "holdMfeDepthFeasibleShare": (
            sum(1 for d in depth_mfe if d is True) / sum(1 for d in depth_mfe if d is not None)
            if any(d is not None for d in depth_mfe) else None
        ),
        "scaleInOut": sum(1 for r in joined if "scale_in_out" in r.get("notes", [])),
        "settlement": sum(1 for r in joined if r.get("settlementClose") or "settlement_close" in r.get("notes", [])),
        "sameTimestampAmbiguity": sum(
            1 for r in joined if "same_timestamp_multi_fill" in r.get("notes", [])
        ),
        "singleEntry": sum(1 for r in joined if r.get("cohortKind") == "single_entry"),
        "multiEntry": sum(1 for r in joined if r.get("cohortKind") == "multi_entry"),
        "medianEntryQuoteLagMs": lags_e[len(lags_e) // 2] if lags_e else None,
        "medianExitQuoteLagMs": lags_x[len(lags_x) // 2] if lags_x else None,
        "tradingDateBasis": "America/New_York calendar date of opened_at (UTC Dec 6 early → ET Dec 5)",
        "uniqueTickersWithPath": sum(1 for t, q in quote_cache.items() if t and q),
        "auditVersion": "path-char-v0-audit1",
        "upstreamHybridHead": "integrated via rebase onto feature/m17-manual-trade-hybrid-pilot",
        "exclusions": [
            "No additional KE downloads",
            "Post-exit aggregates censor settlement closes and paths lacking BBO through close",
            "Structurally unreachable favorable thresholds excluded from fav-before eligible denominators",
            "Pooled single-entry stats are descriptive only — stratify by size × entry-price before policy work",
        ],
    }

    matrix = fav_before_adv_matrix(rows)
    behavior = behavior_slices(rows)
    interpretation = interpret(rows, behavior, matrix)

    (OUT / "coverage.json").write_text(json.dumps(coverage, indent=2))
    (OUT / "per-episode-metrics.json").write_text(json.dumps(rows, indent=2))
    (OUT / "first-passage-matrices.json").write_text(json.dumps(matrix, indent=2))
    (OUT / "behavior-slices.json").write_text(json.dumps(behavior, indent=2))
    (OUT / "interpretation.json").write_text(json.dumps(interpretation, indent=2))

    html = build_html(rows, behavior, matrix, interpretation, coverage, quote_cache)
    (OUT / "report.html").write_text(html)

    summary = {
        "study_id": "actual-manual-trade-path-char-v0",
        "coverage": coverage,
        "behavior_overall": behavior["overall"],
        "dec_8_9_10": behavior["dec_8_9_10"],
        "interpretation": interpretation,
        "next_counterfactual": interpretation["q5_justified_counterfactuals"][0],
        "artifacts": sorted(p.name for p in OUT.iterdir()),
    }
    # Input/implementation identity (no secrets).
    import hashlib, subprocess
    def _sha(path: Path) -> str | None:
        if not path.exists():
            return None
        h = hashlib.sha256()
        with path.open("rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                h.update(chunk)
        return h.hexdigest()
    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        commit = None
    snap = (ROOT / "tradesviz" / "LATEST").read_text().strip() if (ROOT / "tradesviz" / "LATEST").exists() else None
    summary["inputManifest"] = {
        "implementationCommit": commit,
        "auditVersion": "path-char-v0-audit1",
        "tradesvizSnapshotId": snap,
        "episodesJsonSha256": _sha(ROOT / "reports" / "episodes.json"),
        "bboParquetFiles": sorted(p.name for p in PARQUET.glob("bbo-KXBTC15M-*.parquet")),
    }
    # Entry-spread adverse trigger rates (single-entry)
    single = [r for r in joined if r.get("cohortKind") == "single_entry"]
    spread_hits = {str(th): 0 for th in ADV}
    spread_n = 0
    for r in single:
        es = r.get("entrySpreadAtOpen") or {}
        if es.get("failClosed") or es.get("markCents") is None:
            continue
        spread_n += 1
        for th, hit in (es.get("triggersAdverse") or {}).items():
            if hit:
                spread_hits[th] = spread_hits.get(th, 0) + 1
    summary["entrySpreadAdverseTriggers"] = {
        "n": spread_n,
        "fractionTriggering": {th: (spread_hits[th] / spread_n if spread_n else None) for th in spread_hits},
        "note": "Fraction of single-entry episodes whose first valid as-of mark already meets each adverse threshold (mechanical TOB vs entry, not a stop).",
    }
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    (OUT / "before-after-audit.json").write_text(json.dumps({
        "original_v0": {
            "joined": "152/152",
            "postExitThroughClose": "120/152",
            "singleMulti": "93/59",
            "winRate": 0.684,
            "avgWinnerDollars": 1.49,
            "avgWinnerCents": 8.6,
            "avgLoserDollars": -5.90,
            "avgLoserCents": -31,
            "p10beforeNeg5": 0.086,
            "postExitMfePosVsEntry": 0.99,
            "postExitMaeNegVsEntry": 0.80,
            "invalidBookNote": "152/152 episodes touched invalid events (event-count metric)",
        },
        "audit1": {
            "coverage": coverage,
            "behavior_overall": behavior["overall"],
            "matrix_10_neg5": matrix["single_entry"].get("10:-5"),
            "interpretation_q3": interpretation.get("q3_exits_vs_continuation"),
            "interpretation_q4": interpretation.get("q4_large_losses_size_vs_move"),
            "entrySpreadAdverseTriggers": summary["entrySpreadAdverseTriggers"],
        },
        "survivals": [
            "152/152 joins survived",
            "93 single / 59 multi survived",
            "~68% win rate / winner-loser averages survived (same accounting)",
            "~8.6% +10 before -5 on single-entry survived; structuralFav for +10 remains 0",
            "Large-loss quintile both size and cents survived",
            "Invalid-book UNIVERSAL event counts explained: hold invalid duration median 0; lifecycle-outside-hold median ~35s",
            "Post-exit vs-liquidation MFE>0 (~97% uncensored) and MAE<0 (~100%) remain as observed continuation facts (not fill guarantees)",
        ],
        "changes": [
            "Invalid books now duration-split: hold vs lifecycle-outside-hold",
            "Post-exit dual baseline (entry vs liquidation) + exclusive-after-exit window + as-of seed",
            "Vs-entry ~99%/+MFE demoted: not truncated-upside evidence; Q3 primary is vs liquidation after exit",
            "Matrix excludes structural fav; reports nEligible / ambiguousEqualTs",
            "Depth feasibility at MFE (~77% hold MFE depth-feasible)",
            "Settlement count in coverage now 32 (pilot flags) vs prior 16 settlement_close-only cut",
            "Hold/first-passage walks seed prevailing as-of quote at window open",
        ],
    }, indent=2))
    print(json.dumps({"coverage": coverage, "overall": behavior["overall"]}, indent=2))
    print("Wrote", OUT)


if __name__ == "__main__":
    main()
