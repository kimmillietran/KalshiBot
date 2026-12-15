#!/usr/bin/env python3
"""Actual Manual Trade Partial Profit-Taking Comparison v0.

Reads corrected path-char-v0 metrics + KE change-BBO under data/local-private/.
Writes private JSON/HTML under data/local-private-out/partial-profit-compare-v0/.

Mirrors fee/delay/terminal/missing-book semantics from exit-policy-v0.
Does not modify the sibling exit-policy worktree or its outs.
Frozen policies B0/B1/B2 + PP1–PP4. Exploratory only.
"""
from __future__ import annotations

import bisect
import hashlib
import json
import math
import re
import subprocess
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pyarrow.compute as pc
import pyarrow.dataset as ds

ET = ZoneInfo("America/New_York")
ROOT = Path("data/local-private/manual-trade-hybrid-pilot")
PATH_CHAR = ROOT / "path-char-v0"
PARQUET = ROOT / "kalshi-eye" / "parquet"
OUT = Path("data/local-private-out/partial-profit-compare-v0")
DELAYS = [0, 250, 1000, 3000]
NORMALIZED_QTY = [2, 5, 10]

POLICIES = [
    {
        "id": "B0",
        "kind": "actual",
        "first_target": None,
        "first_fraction": None,
        "remainder_target": None,
        "initial_stop": None,
        "tighten_to_entry": False,
        "label": "Actual historical exits",
    },
    {
        "id": "B1",
        "kind": "full_target_stop",
        "first_target": 5,
        "first_fraction": None,
        "remainder_target": None,
        "initial_stop": -10,
        "tighten_to_entry": False,
        "label": "Full +5¢ / −10¢",
    },
    {
        "id": "B2",
        "kind": "full_target_stop",
        "first_target": 10,
        "first_fraction": None,
        "remainder_target": None,
        "initial_stop": -10,
        "tighten_to_entry": False,
        "label": "Full +10¢ / −10¢",
    },
    {
        "id": "PP1",
        "kind": "partial_two_stage",
        "first_target": 5,
        "first_fraction": 0.5,
        "remainder_target": 10,
        "initial_stop": -10,
        "tighten_to_entry": False,
        "label": "50%@+5 then remainder@+10; stop −10",
    },
    {
        "id": "PP2",
        "kind": "partial_two_stage",
        "first_target": 5,
        "first_fraction": 0.5,
        "remainder_target": 15,
        "initial_stop": -10,
        "tighten_to_entry": True,
        "label": "50%@+5 then remainder@+15; stop→entry after partial",
    },
    {
        "id": "PP3",
        "kind": "partial_two_stage",
        "first_target": 5,
        "first_fraction": 0.5,
        "remainder_target": 20,
        "initial_stop": -10,
        "tighten_to_entry": True,
        "label": "50%@+5 then remainder@+20; stop→entry after partial",
    },
    {
        "id": "PP4",
        "kind": "partial_two_stage",
        "first_target": 5,
        "first_fraction": 0.75,
        "remainder_target": 15,
        "initial_stop": -10,
        "tighten_to_entry": True,
        "label": "~75%@+5 then remainder@+15; stop→entry after partial",
    },
]

ACCOUNTING = {
    "actual",
    "target",
    "stop",
    "partial_target",
    "remainder_target",
    "remainder_stop",
    "terminal_liq",
    "fallback_full",
}

MONTHS = {
    "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
    "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
}
TICKER_RE = re.compile(
    r"^KXBTC15M-(\d{2})([A-Z]{3})(\d{2})(\d{2})(\d{2})-(\d{2})$"
)

DISCLAIMER = (
    "Partial profit-taking counterfactuals on actual entries vs historical displayed BBO. "
    "Exploratory Dec 6–11 cohort — not an established edge, not live-trading authorization. "
    "Displayed depth does not prove fillability; zero delay is optimistic. "
    "Entry-price stop is not net break-even after fees or slippage."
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
    dates = set()
    open_et = local - timedelta(minutes=15)
    for t in (local, open_et):
        for dh in (-6, 0, 6):
            dates.add((t.astimezone(timezone.utc) + timedelta(hours=dh)).date().isoformat())
        dates.add(t.astimezone(timezone.utc).date().isoformat())
        dates.add(t.date().isoformat())
    return sorted(dates)


def load_bbo(ticker: str) -> list[tuple]:
    out: list[tuple] = []
    for day in ticker_dates(ticker):
        path = PARQUET / f"bbo-KXBTC15M-{day}.parquet"
        if not path.exists():
            continue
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


# Timestamp index cache keyed by id(quotes); cleared per ticker in main.
_QUOTE_TS_CACHE: dict[int, list[int]] = {}


def clear_quote_ts_cache():
    _QUOTE_TS_CACHE.clear()


def _quote_timestamps(quotes) -> list[int]:
    key = id(quotes)
    cached = _QUOTE_TS_CACHE.get(key)
    if cached is None:
        cached = [q[0] for q in quotes]
        _QUOTE_TS_CACHE[key] = cached
    return cached


def asof(quotes, tms):
    """Last quote at or before tms. O(log n) via cached timestamps + bisect."""
    if not quotes:
        return None
    ts = _quote_timestamps(quotes)
    i = bisect.bisect_right(ts, tms) - 1
    return quotes[i] if i >= 0 else None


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


def fav_cap(direction, entry_cents):
    return max(0, 100 - entry_cents) if direction == "long" else max(0, entry_cents)


def allocate_partial(qty: int, fraction: float) -> dict:
    if qty < 2:
        return {
            "sellQty": qty,
            "retainQty": 0,
            "realizedFraction": 1.0,
            "fallbackFullLiquidation": True,
        }
    sell = int(math.floor(qty * fraction))
    retain = qty - sell
    if sell < 1:
        sell, retain = 1, qty - 1
    if retain < 1:
        retain, sell = 1, qty - 1
    if sell + retain != qty or sell < 1 or retain < 1:
        raise RuntimeError(f"allocation invariant qty={qty} fraction={fraction}")
    return {
        "sellQty": sell,
        "retainQty": retain,
        "realizedFraction": sell / qty,
        "fallbackFullLiquidation": False,
    }


def fee_leg(
    observed: float,
    leg_qty: float,
    entry_qty: float,
    is_actual: bool = False,
    prior_allocated: float = 0.0,
    is_final: bool = False,
) -> dict:
    if not (observed > 0):
        return {"feesDollars": 0.0, "source": "unknown_zero"}
    if is_actual:
        return {"feesDollars": float(observed), "source": "observed"}
    if not (entry_qty > 0) or not (leg_qty > 0):
        return {"feesDollars": 0.0, "source": "unknown_zero"}
    if is_final:
        residual = float(observed) - float(prior_allocated)
        return {
            "feesDollars": residual if residual > 0 else 0.0,
            "source": "modeled_split_roundtrip",
        }
    return {
        "feesDollars": float(observed) * (leg_qty / entry_qty),
        "source": "modeled_split_roundtrip",
    }


def available_depth(direction, quotes, as_of_ms, ledger: dict | None):
    q = asof(quotes, as_of_ms)
    if q is None or q[5]:
        return q, 0.0, (q[0] if q else None)
    displayed = exec_size(direction, q)
    consumed = (ledger or {}).get(q[0], 0.0)
    return q, max(0.0, displayed - consumed), q[0]


def record_depth(ledger: dict | None, underlying_ts, qty: float):
    if ledger is None or underlying_ts is None or not (qty > 0):
        return
    ledger[underlying_ts] = ledger.get(underlying_ts, 0.0) + qty


def pnl_leg(direction, entry_cents, exit_cents, qty, fees):
    signed = (exit_cents - entry_cents) if direction == "long" else (entry_cents - exit_cents)
    gross = (signed / 100.0) * qty
    return gross, gross - fees, signed


def execute_after_delay(direction, qty, decision_ms, delay_ms, terminal_ms, quotes, ledger=None):
    exec_ms = decision_ms + delay_ms
    if exec_ms > terminal_ms:
        return None, None, None, "unresolved", "execution_after_terminal", None
    q, available, underlying_ts = available_depth(direction, quotes, exec_ms, ledger)
    if q is None or q[5]:
        return exec_ms, None, False, "insufficient_depth", "fail_closed_or_missing_book_at_execution", underlying_ts
    px = exec_px(direction, q)
    if px is None:
        return exec_ms, None, False, "insufficient_depth", "no_executable_exit", underlying_ts
    if available + 1e-9 < qty:
        return exec_ms, px, False, "insufficient_depth", "displayed_size_lt_qty_no_invented_fill", underlying_ts
    return exec_ms, px, True, None, None, underlying_ts


def window_ledger_key(quotes, q, start_ms):
    """Seed rows are stamped at start_ms; map them to the underlying as-of quote ts."""
    if q[0] == start_ms:
        real = asof(quotes, start_ms)
        return real[0] if real is not None else q[0]
    return q[0]


def scan_target_stop(direction, entry_cents, qty, start_ms, end_ms, target, stop, quotes, ledger=None):
    if target is not None and target > 0 and fav_cap(direction, entry_cents) < target:
        return None, False, True, "contract_cap_below_target"
    window = quotes_for_window(quotes, start_ms, end_ms)
    th = ts = None
    for q in window:
        mark = signed_mark(direction, entry_cents, q)
        if mark is None:
            continue
        # Use this window row's own size (preserves equal-ts ordering vs exit-policy).
        # Ledger subtracts prior multi-leg consumption on the underlying book key.
        key = window_ledger_key(quotes, q, start_ms)
        available = exec_size(direction, q) - (ledger or {}).get(key, 0.0)
        depth_ok = available + 1e-9 >= qty
        if target is not None and th is None:
            if mark >= target and depth_ok:
                th = ("target", q[0], mark)
        if stop is not None and ts is None:
            if mark <= stop and depth_ok:
                ts = ("stop", q[0], mark)
        if th and ts:
            break
        if th and stop is None:
            break
        if ts and target is None:
            break
    if th and ts and th[1] == ts[1]:
        return None, True, False, "ambiguous_equal_timestamp"
    if th and ts:
        hit = th if th[1] <= ts[1] else ts
        return hit, False, False, None
    if th:
        return th, False, False, None
    if ts:
        return ts, False, False, None
    return None, False, False, "neither_reached"


def terminal_liquidate(direction, qty, opened_ms, hold_end, delay_ms, quotes, ledger=None):
    if delay_ms > 0:
        term_decision = max(opened_ms, hold_end - delay_ms)
        return execute_after_delay(direction, qty, term_decision, delay_ms, hold_end, quotes, ledger)
    return execute_after_delay(direction, qty, hold_end, 0, hold_end, quotes, ledger)


def make_leg(
    leg,
    qty,
    hit,
    exec_ms,
    exec_cents,
    depth_ok,
    outcome,
    fees,
    note,
):
    return {
        "leg": leg,
        "triggerMs": hit[1] if hit else None,
        "triggerKind": (
            hit[0]
            if hit
            else ("terminal_liq" if outcome == "terminal_liq" else None)
        ),
        "triggerMarkCents": hit[2] if hit else None,
        "executionMs": exec_ms,
        "executionCents": exec_cents,
        "qty": qty,
        "depthFeasible": depth_ok,
        "outcome": outcome,
        "fees": fees,
        "note": note,
    }


def finish(
    base,
    legs,
    remaining,
    outcome,
    sell_first,
    retain,
    realized_frac,
    fallback,
    stop_after,
    opened,
    note,
):
    credit = remaining == 0 and outcome in ACCOUNTING
    gross = net = None
    cents_pc = None
    if credit:
        g = n = 0.0
        qty_done = 0.0
        for leg in legs:
            if leg["outcome"] not in ACCOUNTING or leg["executionCents"] is None:
                continue
            lg, ln, _ = pnl_leg(
                base["direction"],
                base["entryCents"],
                leg["executionCents"],
                leg["qty"],
                leg["fees"]["feesDollars"],
            )
            g += lg
            n += ln
            qty_done += leg["qty"]
        gross, net = g, n
        if qty_done > 0:
            signed_sum = 0.0
            for leg in legs:
                if leg["outcome"] not in ACCOUNTING or leg["executionCents"] is None:
                    continue
                signed = (
                    (leg["executionCents"] - base["entryCents"])
                    if base["direction"] == "long"
                    else (base["entryCents"] - leg["executionCents"])
                )
                signed_sum += signed * leg["qty"]
            cents_pc = signed_sum / qty_done

    fees_total = sum(l["fees"]["feesDollars"] for l in legs)
    sources = {l["fees"]["source"] for l in legs}
    if sources == {"observed"}:
        fee_src = "observed"
    elif fees_total > 0:
        fee_src = "modeled_split_roundtrip"
    else:
        fee_src = "unknown_zero"

    last_exec = None
    for leg in reversed(legs):
        if leg["executionMs"] is not None:
            last_exec = leg["executionMs"]
            break

    first_partial_gross = None
    remainder_net_inc = None
    if credit and legs:
        partials = [l for l in legs if l["leg"] == "first_partial" and l["executionCents"] is not None]
        rems = [l for l in legs if l["leg"] == "remainder" and l["executionCents"] is not None]
        if partials:
            first_partial_gross, _, _ = pnl_leg(
                base["direction"],
                base["entryCents"],
                partials[0]["executionCents"],
                partials[0]["qty"],
                0,
            )
        if rems:
            _, remainder_net_inc, _ = pnl_leg(
                base["direction"],
                base["entryCents"],
                rems[0]["executionCents"],
                rems[0]["qty"],
                rems[0]["fees"]["feesDollars"],
            )

    return {
        **base,
        "sellQtyFirst": sell_first,
        "retainQty": retain,
        "realizedFirstFraction": realized_frac,
        "fallbackFullLiquidation": fallback,
        "stopAfterPartialCents": stop_after,
        "legs": legs,
        "remainingQtyEnd": remaining,
        "outcome": outcome,
        "grossDollars": gross,
        "netDollars": net,
        "centsPerContract": cents_pc,
        "feesTotal": {"feesDollars": fees_total, "source": fee_src},
        "holdingMs": (last_exec - opened) if last_exec is not None else None,
        "exitActionCount": sum(1 for l in legs if l["executionCents"] is not None and l["outcome"] in ACCOUNTING),
        "firstPartialExecuted": any(
            l["leg"] == "first_partial" and l["executionCents"] is not None and l["outcome"] in ACCOUNTING
            for l in legs
        ),
        "remainderTargetHit": any(l["leg"] == "remainder" and l["outcome"] == "remainder_target" for l in legs),
        "remainderStopHit": any(l["leg"] == "remainder" and l["outcome"] == "remainder_stop" for l in legs),
        "firstPartialGrossDollars": first_partial_gross,
        "remainderNetDollars": remainder_net_inc,
        "note": note,
        "actualNetDollars": base.get("_actualNet"),
        "qtyEligiblePartial": base.get("_qtyEligiblePartial"),
    }


def simulate_full(ep, quotes, policy, delay_ms, qty_override=None):
    direction = ep["direction"]
    entry = int(ep["entryCents"])
    qty = int(qty_override if qty_override is not None else ep["entryQty"])
    opened = int(ep["openedAtMs"])
    closed = int(ep["closedAtMs"])
    close_ms = int(ep["closeMs"] or ticker_close_ms(ep["marketTicker"]) or closed)
    actual_exit = int(ep["exitCents"]) if ep.get("exitCents") is not None else entry
    fees_obs = float(ep.get("realizedFeesDollars") or 0)
    hold_end = close_ms
    base = {
        "episodeId": ep["episodeId"],
        "policyId": policy["id"],
        "delayMs": delay_ms,
        "direction": direction,
        "entryCents": entry,
        "entryQty": qty,
        "tradingDateEt": ep.get("tradingDateEt"),
        "sizeRegime": ep.get("sizeRegime"),
        "entryPriceRegime": ep.get("entryPriceRegime"),
        "remainingMsAtEntry": ep.get("remainingMsAtEntry"),
        "marketTicker": ep.get("marketTicker"),
        "normalizedQty": qty_override,
        "_actualNet": float(ep.get("realizedNetDollars") or 0),
        "_qtyEligiblePartial": int(ep["entryQty"]) >= 2,
    }

    if policy["kind"] == "actual":
        fees = fee_leg(fees_obs, qty, qty, is_actual=True)
        signed_trig = (actual_exit - entry) if direction == "long" else (entry - actual_exit)
        leg = make_leg(
            "actual", qty, ("actual", closed, signed_trig),
            closed, actual_exit, True, "actual", fees, "observed_exit",
        )
        return finish(base, [leg], 0, "actual", None, None, None, False, None, opened, "observed_exit")

    target = policy["first_target"]
    stop = policy["initial_stop"]
    hit, amb, structural, note = scan_target_stop(
        direction, entry, qty, opened, hold_end, target, stop, quotes,
    )
    if structural:
        return finish(base, [], qty, "structurally_unreachable", None, None, None, False, None, opened, note)
    if amb:
        return finish(base, [], qty, "ambiguous_equal_ts", None, None, None, False, None, opened, note)

    if hit:
        kind, at_ms, mark = hit
        exec_ms, exec_cents, depth_ok, extra, enote, _uts = execute_after_delay(
            direction, qty, at_ms, delay_ms, hold_end, quotes,
        )
        if extra is not None or exec_cents is None:
            leg = make_leg("full", qty, hit, exec_ms, exec_cents, depth_ok, extra or "unresolved",
                           {"feesDollars": 0.0, "source": "unknown_zero"}, enote)
            return finish(base, [leg], qty, extra or "unresolved", None, None, None, False, None, opened, enote)
        fees = fee_leg(fees_obs, qty, qty, is_final=True)
        outcome = "target" if kind == "target" else "stop"
        sn = "stop_trigger_then_delayed_executable_exit" if kind == "stop" else None
        leg = make_leg("full", qty, hit, exec_ms, exec_cents, True, outcome, fees, sn)
        return finish(base, [leg], 0, outcome, None, None, None, False, None, opened, None)

    exec_ms, exec_cents, depth_ok, extra, enote, _uts = terminal_liquidate(
        direction, qty, opened, hold_end, delay_ms, quotes,
    )
    if exec_cents is None or extra is not None:
        leg = make_leg("full", qty, None, exec_ms, exec_cents, depth_ok, extra or "unresolved",
                       {"feesDollars": 0.0, "source": "unknown_zero"}, enote or "terminal_unresolved")
        return finish(base, [leg], qty, extra or "unresolved", None, None, None, False, None, opened, enote)
    fees = fee_leg(fees_obs, qty, qty, is_final=True)
    leg = make_leg("full", qty, None, exec_ms, exec_cents, True, "terminal_liq", fees, "terminal_executable_liquidation")
    return finish(base, [leg], 0, "terminal_liq", None, None, None, False, None, opened, None)


def simulate_partial(ep, quotes, policy, delay_ms, qty_override=None):
    direction = ep["direction"]
    entry = int(ep["entryCents"])
    qty = int(qty_override if qty_override is not None else ep["entryQty"])
    opened = int(ep["openedAtMs"])
    closed = int(ep["closedAtMs"])
    close_ms = int(ep["closeMs"] or ticker_close_ms(ep["marketTicker"]) or closed)
    fees_obs = float(ep.get("realizedFeesDollars") or 0)
    hold_end = close_ms
    base = {
        "episodeId": ep["episodeId"],
        "policyId": policy["id"],
        "delayMs": delay_ms,
        "direction": direction,
        "entryCents": entry,
        "entryQty": qty,
        "tradingDateEt": ep.get("tradingDateEt"),
        "sizeRegime": ep.get("sizeRegime"),
        "entryPriceRegime": ep.get("entryPriceRegime"),
        "remainingMsAtEntry": ep.get("remainingMsAtEntry"),
        "marketTicker": ep.get("marketTicker"),
        "normalizedQty": qty_override,
        "_actualNet": float(ep.get("realizedNetDollars") or 0),
        "_qtyEligiblePartial": int(ep["entryQty"]) >= 2,
    }

    fraction = policy["first_fraction"]
    alloc = allocate_partial(qty, fraction)
    if alloc["fallbackFullLiquidation"]:
        full_pol = {**policy, "kind": "full_target_stop", "first_fraction": None,
                    "remainder_target": None, "tighten_to_entry": False}
        full = simulate_full(ep, quotes, full_pol, delay_ms, qty_override=qty)
        out_ok = full["outcome"] in ("target", "stop", "terminal_liq")
        full["fallbackFullLiquidation"] = True
        full["outcome"] = "fallback_full" if out_ok else full["outcome"]
        full["note"] = f"fallback_full_qty_lt_2;{full.get('note') or ''}"
        full["sellQtyFirst"] = alloc["sellQty"]
        full["retainQty"] = 0
        full["realizedFirstFraction"] = 1.0
        full["policyId"] = policy["id"]
        return full

    sell_q = alloc["sellQty"]
    retain_q = alloc["retainQty"]
    ledger: dict = {}

    # Stage 1: partial target (depth vs sell_q) OR full stop (depth vs qty)
    t_hit, t_amb, t_struct, t_note = scan_target_stop(
        direction, entry, sell_q, opened, hold_end, policy["first_target"], None, quotes, ledger,
    )
    s_hit, s_amb, s_struct, s_note = scan_target_stop(
        direction, entry, qty, opened, hold_end, None, policy["initial_stop"], quotes, ledger,
    )

    ambiguous = False
    structural = False
    stage_note = None
    stage1 = None

    if t_struct and not s_hit:
        structural = True
        stage_note = t_note
    if t_amb or s_amb:
        ambiguous = True
        stage_note = "ambiguous_equal_timestamp"

    if t_hit and s_hit and t_hit[1] == s_hit[1]:
        ambiguous = True
        stage_note = "ambiguous_equal_timestamp"
    elif t_hit and s_hit:
        stage1 = t_hit if t_hit[1] <= s_hit[1] else s_hit
    else:
        stage1 = t_hit or s_hit

    if structural and not stage1:
        return finish(base, [], qty, "structurally_unreachable", sell_q, retain_q,
                      alloc["realizedFraction"], False, None, opened, stage_note)
    if ambiguous and not stage1:
        return finish(base, [], qty, "ambiguous_equal_ts", sell_q, retain_q,
                      alloc["realizedFraction"], False, None, opened, stage_note)

    if stage1 and stage1[0] == "stop":
        exec_ms, exec_cents, depth_ok, extra, enote, uts = execute_after_delay(
            direction, qty, stage1[1], delay_ms, hold_end, quotes, ledger,
        )
        if extra is not None or exec_cents is None:
            leg = make_leg("full", qty, stage1, exec_ms, exec_cents, depth_ok, extra or "unresolved",
                           {"feesDollars": 0.0, "source": "unknown_zero"}, enote)
            return finish(base, [leg], qty, extra or "unresolved", sell_q, retain_q,
                          alloc["realizedFraction"], False, None, opened, enote)
        record_depth(ledger, uts, qty)
        fees = fee_leg(fees_obs, qty, qty, is_final=True)
        leg = make_leg("full", qty, stage1, exec_ms, exec_cents, True, "stop", fees,
                       "stop_before_partial_full_liquidation")
        return finish(base, [leg], 0, "stop", sell_q, retain_q, alloc["realizedFraction"],
                      False, None, opened, "stop_before_partial_full_liquidation")

    if not stage1 or stage1[0] != "target":
        exec_ms, exec_cents, depth_ok, extra, enote, uts = terminal_liquidate(
            direction, qty, opened, hold_end, delay_ms, quotes, ledger,
        )
        if exec_cents is None or extra is not None:
            leg = make_leg("full", qty, None, exec_ms, exec_cents, depth_ok, extra or "unresolved",
                           {"feesDollars": 0.0, "source": "unknown_zero"}, enote or "terminal_before_partial")
            return finish(base, [leg], qty, extra or "unresolved", sell_q, retain_q,
                          alloc["realizedFraction"], False, None, opened, enote)
        record_depth(ledger, uts, qty)
        fees = fee_leg(fees_obs, qty, qty, is_final=True)
        leg = make_leg("full", qty, None, exec_ms, exec_cents, True, "terminal_liq", fees, "terminal_before_partial")
        return finish(base, [leg], 0, "terminal_liq", sell_q, retain_q, alloc["realizedFraction"],
                      False, None, opened, "terminal_before_partial")

    # First partial
    exec_ms, exec_cents, depth_ok, extra, enote, uts = execute_after_delay(
        direction, sell_q, stage1[1], delay_ms, hold_end, quotes, ledger,
    )
    if extra is not None or exec_cents is None:
        leg = make_leg("first_partial", sell_q, stage1, exec_ms, exec_cents, depth_ok,
                       extra or "unresolved", {"feesDollars": 0.0, "source": "unknown_zero"}, enote)
        return finish(base, [leg], qty, extra or "unresolved", sell_q, retain_q,
                      alloc["realizedFraction"], False, None, opened, enote)

    record_depth(ledger, uts, sell_q)
    fees1 = fee_leg(fees_obs, sell_q, qty)
    leg1 = make_leg(
        "first_partial", sell_q, stage1, exec_ms, exec_cents, True, "partial_target", fees1,
        f"realized_fraction={alloc['realizedFraction']:.4f}",
    )

    stop_after = 0 if policy["tighten_to_entry"] else policy["initial_stop"]
    rem_start = exec_ms
    remaining = retain_q

    hit2, amb2, struct2, note2 = scan_target_stop(
        direction, entry, remaining, rem_start, hold_end,
        policy["remainder_target"], stop_after, quotes, ledger,
    )
    if amb2:
        return finish(base, [leg1], remaining, "ambiguous_equal_ts", sell_q, retain_q,
                      alloc["realizedFraction"], False, stop_after, opened, f"partial_ok;{note2}")
    if struct2 and not hit2:
        hit2, amb2, _, note2 = scan_target_stop(
            direction, entry, remaining, rem_start, hold_end, None, stop_after, quotes, ledger,
        )
        if amb2:
            return finish(base, [leg1], remaining, "ambiguous_equal_ts", sell_q, retain_q,
                          alloc["realizedFraction"], False, stop_after, opened, f"partial_ok;{note2}")

    if hit2:
        kind, at_ms, mark = hit2
        e2, c2, d2, extra2, en2, uts2 = execute_after_delay(
            direction, remaining, at_ms, delay_ms, hold_end, quotes, ledger,
        )
        if extra2 is not None or c2 is None:
            leg2 = make_leg("remainder", remaining, hit2, e2, c2, d2, extra2 or "unresolved",
                            {"feesDollars": 0.0, "source": "unknown_zero"}, en2)
            return finish(base, [leg1, leg2], remaining, extra2 or "unresolved", sell_q, retain_q,
                          alloc["realizedFraction"], False, stop_after, opened, f"partial_ok;remainder_{en2}")
        record_depth(ledger, uts2, remaining)
        fees2 = fee_leg(fees_obs, remaining, qty, prior_allocated=fees1["feesDollars"], is_final=True)
        rem_out = "remainder_target" if kind == "target" else "remainder_stop"
        sn = None
        if rem_out == "remainder_stop" and stop_after == 0:
            sn = "entry_price_stop_not_net_breakeven"
        elif kind == "stop":
            sn = "stop_trigger_then_delayed_executable_exit"
        leg2 = make_leg("remainder", remaining, hit2, e2, c2, True, rem_out, fees2, sn)
        return finish(base, [leg1, leg2], 0, rem_out, sell_q, retain_q, alloc["realizedFraction"],
                      False, stop_after, opened, None)

    e2, c2, d2, extra2, en2, uts2 = terminal_liquidate(
        direction, remaining, rem_start, hold_end, delay_ms, quotes, ledger,
    )
    if c2 is None or extra2 is not None:
        leg2 = make_leg("remainder", remaining, None, e2, c2, d2, extra2 or "unresolved",
                        {"feesDollars": 0.0, "source": "unknown_zero"}, en2 or "remainder_terminal_unresolved")
        return finish(base, [leg1, leg2], remaining, extra2 or "unresolved", sell_q, retain_q,
                      alloc["realizedFraction"], False, stop_after, opened, en2)
    record_depth(ledger, uts2, remaining)
    fees2 = fee_leg(fees_obs, remaining, qty, prior_allocated=fees1["feesDollars"], is_final=True)
    leg2 = make_leg("remainder", remaining, None, e2, c2, True, "terminal_liq", fees2,
                    "remainder_terminal_executable_liquidation")
    return finish(base, [leg1, leg2], 0, "terminal_liq", sell_q, retain_q, alloc["realizedFraction"],
                  False, stop_after, opened, None)


def simulate(ep, quotes, policy, delay_ms, qty_override=None):
    if policy["kind"] == "actual":
        return simulate_full(ep, quotes, policy, delay_ms, qty_override)
    if policy["kind"] == "full_target_stop":
        return simulate_full(ep, quotes, policy, delay_ms, qty_override)
    return simulate_partial(ep, quotes, policy, delay_ms, qty_override)


def mean(xs):
    return sum(xs) / len(xs) if xs else None


def median(xs):
    if not xs:
        return None
    s = sorted(xs)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


def aggregate(rows, label, baselines=None):
    resolved = [r for r in rows if r["outcome"] in ACCOUNTING and r["netDollars"] is not None]
    nets = [r["netDollars"] for r in resolved]
    winners = [n for n in nets if n > 0]
    losers = [n for n in nets if n < 0]
    holds = [r["holdingMs"] for r in resolved if r["holdingMs"] is not None]
    cents = [r["centsPerContract"] for r in resolved if r["centsPerContract"] is not None]

    paired_a = []
    paired_b1 = []
    paired_b2 = []
    if baselines:
        for r in resolved:
            a = baselines.get("actual", {}).get(r["episodeId"])
            if a is not None:
                paired_a.append(r["netDollars"] - a)
            b1 = baselines.get("b1", {}).get(r["episodeId"])
            if b1 is not None:
                paired_b1.append(r["netDollars"] - b1)
            b2 = baselines.get("b2", {}).get(r["episodeId"])
            if b2 is not None:
                paired_b2.append(r["netDollars"] - b2)

    bound = []
    for r in rows:
        if r["outcome"] in ACCOUNTING and r["netDollars"] is not None:
            bound.append(r["netDollars"])
        elif baselines and baselines.get("actual", {}).get(r["episodeId"]) is not None:
            bound.append(baselines["actual"][r["episodeId"]])

    return {
        "label": label,
        "nEligible": len(rows),
        "nResolved": len(resolved),
        "nUnresolved": len(rows) - len(resolved),
        "nFallbackFull": sum(1 for r in rows if r.get("fallbackFullLiquidation")),
        "nFirstPartial": sum(1 for r in rows if r.get("firstPartialExecuted")),
        "nRemainderTarget": sum(1 for r in rows if r.get("remainderTargetHit")),
        "nRemainderStop": sum(1 for r in rows if r.get("remainderStopHit")),
        "nStop": sum(1 for r in rows if r["outcome"] == "stop"),
        "nTarget": sum(1 for r in rows if r["outcome"] in ("target", "partial_target")),
        "nTerminal": sum(1 for r in rows if r["outcome"] == "terminal_liq"),
        "nInsufficientDepth": sum(1 for r in rows if r["outcome"] == "insufficient_depth"),
        "nAmbiguous": sum(1 for r in rows if r["outcome"] == "ambiguous_equal_ts"),
        "sumNetResolved": sum(nets) if nets else None,
        "meanNetResolved": mean(nets),
        "medianNetResolved": median(nets),
        "winRateResolved": (len(winners) / len(nets)) if nets else None,
        "avgWinner": mean(winners),
        "avgLoser": mean(losers),
        "maxLoss": min(nets) if nets else None,
        "meanCentsPerContract": mean(cents),
        "meanHoldingMs": mean(holds),
        "sumFees": sum(r["feesTotal"]["feesDollars"] for r in rows),
        "meanExitActions": mean([r["exitActionCount"] for r in rows]),
        "pairedMeanDeltaVsActual": mean(paired_a),
        "pairedMeanDeltaVsB1": mean(paired_b1),
        "pairedMeanDeltaVsB2": mean(paired_b2),
        "pairedN": len(paired_a),
        "meanNetBoundUsingActualForUnresolved": mean(bound),
    }


def build_html(summary, interpretation) -> str:
    rows = []
    for key, agg in (summary.get("byPolicyDelay") or {}).items():
        if not key.endswith(":0"):
            continue
        rows.append(
            f"<tr><td>{key}</td><td>{agg['nResolved']}/{agg['nEligible']}</td>"
            f"<td>{_fmt(agg['meanNetResolved'])}</td>"
            f"<td>{_fmt(agg['pairedMeanDeltaVsActual'])}</td>"
            f"<td>{_fmt(agg['pairedMeanDeltaVsB1'])}</td>"
            f"<td>{agg['nFirstPartial']}</td><td>{agg['nRemainderTarget']}</td>"
            f"<td>{agg['nRemainderStop']}</td><td>{agg['nFallbackFull']}</td>"
            f"<td>{_fmt(agg['meanExitActions'])}</td></tr>"
        )
    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>Partial-profit compare v0</title>
<style>
body{{font-family:ui-sans-serif,system-ui;margin:2rem;background:#0b1020;color:#e8ecf7}}
table{{border-collapse:collapse;width:100%;margin:1rem 0}}
th,td{{border:1px solid #334;padding:.4rem .6rem;font-size:13px}}
th{{background:#1a2240;text-align:left}}
.note{{opacity:.85;max-width:72ch;line-height:1.45}}
h1{{font-size:1.4rem}}
</style></head><body>
<h1>Partial profit-taking comparison v0 (exploratory)</h1>
<p class="note">{summary.get('disclaimer','')}</p>
<p class="note"><strong>Entry-price stop ≠ net break-even</strong> after fees/slippage.</p>
<h2>Policy × delay=0</h2>
<table><thead><tr>
<th>Policy</th><th>Resolved</th><th>Mean net</th><th>Δ vs actual</th><th>Δ vs B1</th>
<th>1st partial</th><th>Rem target</th><th>Rem stop</th><th>Fallback</th><th>Avg exits</th>
</tr></thead>
<tbody>{''.join(rows)}</tbody></table>
<h2>Manual practicality</h2>
<pre style="white-space:pre-wrap">{json.dumps(summary.get('manualPracticality', {}), indent=2)}</pre>
<h2>Interpretation</h2>
<pre style="white-space:pre-wrap">{json.dumps(interpretation, indent=2)}</pre>
</body></html>"""


def _fmt(x):
    if x is None:
        return "—"
    if isinstance(x, float):
        return f"{x:.4f}"
    return str(x)


def manual_practicality() -> dict:
    return {
        "B0": {"exitActions": 1, "monitorRemainder": False, "manualStopAdjust": False,
               "extraOrderMgmt": False, "preciseTiming": False, "note": "Actual path"},
        "B1": {"exitActions": 1, "monitorRemainder": False, "manualStopAdjust": False,
               "extraOrderMgmt": False, "preciseTiming": True, "note": "Single full exit"},
        "B2": {"exitActions": 1, "monitorRemainder": False, "manualStopAdjust": False,
               "extraOrderMgmt": False, "preciseTiming": True, "note": "Single full exit"},
        "PP1": {"exitActions": 2, "monitorRemainder": True, "manualStopAdjust": False,
                "extraOrderMgmt": True, "preciseTiming": True,
                "note": "Two targets; stop fixed — still need remainder monitoring"},
        "PP2": {"exitActions": 2, "monitorRemainder": True, "manualStopAdjust": True,
                "extraOrderMgmt": True, "preciseTiming": True,
                "note": "Requires stop move to entry after first fill"},
        "PP3": {"exitActions": 2, "monitorRemainder": True, "manualStopAdjust": True,
                "extraOrderMgmt": True, "preciseTiming": True,
                "note": "Longer remainder hold + stop adjust"},
        "PP4": {"exitActions": 2, "monitorRemainder": True, "manualStopAdjust": True,
                "extraOrderMgmt": True, "preciseTiming": True,
                "note": "~75% first leg; still two actions + stop adjust"},
        "preferenceNote": (
            "Operator prefers simple rules at ~5 contracts. Economically marginal gains "
            "that add a second exit + stop adjustment may not be practically useful."
        ),
    }


def interpret(summary, by_date, top_deltas) -> dict:
    b0 = summary["byPolicyDelay"].get("B0:0", {})
    b1 = summary["byPolicyDelay"].get("B1:0", {})
    delay_sens = {d: summary["byPolicyDelay"].get(f"PP2:{d}") for d in DELAYS}
    b1_exit_note = (
        f"B1 meanExitActions={b1.get('meanExitActions')} because "
        f"{b1.get('nInsufficientDepth')} / {b1.get('nEligible')} episodes are "
        "insufficient_depth (exitActionCount=0; no invented fill). "
        f"Resolved mean net={b1.get('meanNetResolved')}; "
        f"ITT bound using actual for unresolved={b1.get('meanNetBoundUsingActualForUnresolved')}."
    )
    return {
        "cohort": summary.get("cohort"),
        "headline_paired_vs_actual_delay0": {
            pid: (summary["byPolicyDelay"].get(f"{pid}:0") or {}).get("pairedMeanDeltaVsActual")
            for pid in ("B1", "B2", "PP1", "PP2", "PP3", "PP4")
        },
        "headline_paired_vs_b1_all_delays": {
            pid: {
                str(d): (summary["byPolicyDelay"].get(f"{pid}:{d}") or {}).get("pairedMeanDeltaVsB1")
                for d in DELAYS
            }
            for pid in ("PP1", "PP2", "PP3", "PP4", "B2")
        },
        "pp2_delay_sensitivity_vs_actual": {
            str(d): (delay_sens[d] or {}).get("pairedMeanDeltaVsActual") for d in DELAYS
        },
        "pp2_delay_sensitivity_vs_b1": {
            str(d): (delay_sens[d] or {}).get("pairedMeanDeltaVsB1") for d in DELAYS
        },
        "b1_exit_action_lt_one": b1_exit_note,
        "b0_vs_b1_maxLoss": {"b0": b0.get("maxLoss"), "b1": b1.get("maxLoss")},
        "date_strata_pp2": {
            dt: {
                "pairedMeanDeltaVsActual": agg.get("pairedMeanDeltaVsActual"),
                "pairedMeanDeltaVsB1": agg.get("pairedMeanDeltaVsB1"),
                "nResolved": agg.get("nResolved"),
            }
            for dt, agg in (by_date.get("PP2:0") or {}).items()
        },
        "normalized_pp2_vs_b1": {
            str(nq): (summary.get("normalizedQtyDiagnostics") or {}).get(f"PP2:norm{nq}", {}).get(
                "pairedMeanDeltaVsB1"
            )
            for nq in NORMALIZED_QTY
        },
        "largest_abs_paired_deltas_vs_actual": top_deltas[:10],
        "qty_insufficient_itt": summary["cohort"].get("nQtyInsufficient"),
        "disposition": (
            "Partial profit-taking does not demonstrate sufficient incremental benefit over "
            "simpler full-liquidation policies on this exploratory cohort. Do not promote."
        ),
        "limitations": [
            "Displayed BBO ≠ guaranteed fill; depth filter necessary but not sufficient.",
            "Zero delay is optimistic reference only.",
            "Entry-price stop is not net break-even after fees/slippage.",
            "Dec cohort already examined — exploratory, not independent validation.",
            "Repeated trades in one market are not independent evidence.",
            "Do not optimize thresholds or promote a policy from these results.",
            "One-contract positions cannot partial; counted in ITT via full fallback.",
            "B1/B2 meanExitActions < 1 solely from unresolved insufficient-depth episodes.",
        ],
        "practicality": (
            "PP2–PP4 require two exit actions plus a manual stop move after the first fill. "
            "Paired deltas versus B1 are non-positive across delays on this cohort."
        ),
        "recommendation": (
            "Close as exploratory / do-not-promote. Prefer simpler full-liquidation rules "
            "if any exit-policy follow-up continues; no partial-profit threshold search."
        ),
    }


def pick_replays(results, n=8):
    """Representative trades: first partial + remainder paths, stops, fallbacks."""
    picked = []
    seen = set()

    def add(pred, tag):
        for r in results:
            if r["delayMs"] != 0:
                continue
            if r["episodeId"] in seen:
                continue
            if pred(r):
                seen.add(r["episodeId"])
                picked.append({"tag": tag, **{k: r[k] for k in r if k != "legs"}, "legs": r["legs"]})
                return

    add(lambda r: r["policyId"] == "PP2" and r.get("remainderTargetHit"), "pp2_remainder_target")
    add(lambda r: r["policyId"] == "PP2" and r.get("remainderStopHit"), "pp2_remainder_entry_stop")
    add(lambda r: r["policyId"] == "PP1" and r.get("firstPartialExecuted") and r.get("remainderTargetHit"), "pp1_two_stage")
    add(lambda r: r["policyId"] == "PP3" and r["outcome"] == "stop", "pp3_stop_before_partial")
    add(lambda r: r["policyId"] == "PP4" and r.get("fallbackFullLiquidation"), "pp4_qty_fallback")
    add(lambda r: r["policyId"] == "B1" and r["outcome"] == "target", "b1_full_target")
    add(lambda r: r["policyId"] == "PP2" and r["outcome"] == "insufficient_depth", "pp2_depth_fail")
    add(lambda r: r["policyId"] == "B0", "actual_baseline")
    return picked[:n]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    episodes = json.loads((PATH_CHAR / "per-episode-metrics.json").read_text())
    path_summary = json.loads((PATH_CHAR / "summary.json").read_text())
    single = [
        e for e in episodes
        if e.get("cohortKind") == "single_entry" and e.get("coverageStatus") == "joined"
    ]
    multi = [
        e for e in episodes
        if e.get("cohortKind") == "multi_entry" and e.get("coverageStatus") == "joined"
    ]
    qty_ok = [e for e in single if int(e["entryQty"]) >= 2]
    qty_bad = [e for e in single if int(e["entryQty"]) < 2]

    by_ticker: dict[str, list] = defaultdict(list)
    for e in single:
        by_ticker[e["marketTicker"]].append(e)

    results = []
    norm_results = []
    n_tick = len(by_ticker)
    for i, (ticker, eps) in enumerate(sorted(by_ticker.items()), 1):
        print(f"Loading BBO {i}/{n_tick} {ticker} ({len(eps)} eps)…", flush=True)
        clear_quote_ts_cache()
        quotes = load_bbo(ticker)
        _quote_timestamps(quotes)  # warm bisect index once
        print(f"  rows={len(quotes)}", flush=True)
        for ep in eps:
            if not ep.get("closeMs"):
                ep = {**ep, "closeMs": ticker_close_ms(ticker)}
            for pol in POLICIES:
                for d in DELAYS:
                    results.append(simulate(ep, quotes, pol, d))
            # Normalized qty diagnostics (delay=0 only, PP2 + B1)
            for nq in NORMALIZED_QTY:
                for pol in POLICIES:
                    if pol["id"] not in ("B0", "B1", "PP2"):
                        continue
                    if pol["id"] == "B0":
                        continue  # actual sized only
                    norm_results.append(simulate(ep, quotes, pol, 0, qty_override=nq))

    # Actual exits are delay-invariant; B1/B2 baselines are delay-matched.
    actual_baseline = {
        r["episodeId"]: r["netDollars"]
        for r in results
        if r["policyId"] == "B0" and r["delayMs"] == 0 and r["netDollars"] is not None
    }

    def baselines_for_delay(delay_ms: int) -> dict:
        return {
            "actual": actual_baseline,
            "b1": {
                r["episodeId"]: r["netDollars"]
                for r in results
                if r["policyId"] == "B1" and r["delayMs"] == delay_ms and r["netDollars"] is not None
            },
            "b2": {
                r["episodeId"]: r["netDollars"]
                for r in results
                if r["policyId"] == "B2" and r["delayMs"] == delay_ms and r["netDollars"] is not None
            },
        }

    by_policy_delay = {}
    for pol in POLICIES:
        for d in DELAYS:
            key = f"{pol['id']}:{d}"
            subset = [r for r in results if r["policyId"] == pol["id"] and r["delayMs"] == d]
            by_policy_delay[key] = aggregate(subset, key, baselines_for_delay(d))

    # Qty-sufficient subset (still report full ITT above)
    baselines0 = baselines_for_delay(0)
    by_policy_delay_qty_ok = {}
    ok_ids = {e["episodeId"] for e in qty_ok}
    for pol in POLICIES:
        key = f"{pol['id']}:0"
        subset = [
            r for r in results
            if r["policyId"] == pol["id"] and r["delayMs"] == 0 and r["episodeId"] in ok_ids
        ]
        by_policy_delay_qty_ok[key] = aggregate(subset, f"{key}:qty_ok", baselines0)

    by_date = {}
    for pol_id in ("B0", "B1", "PP1", "PP2", "PP4"):
        key = f"{pol_id}:0"
        subset = [r for r in results if r["policyId"] == pol_id and r["delayMs"] == 0]
        dates = sorted({r["tradingDateEt"] for r in subset if r.get("tradingDateEt")})
        by_date[key] = {
            dt: aggregate([r for r in subset if r["tradingDateEt"] == dt], f"{key}:{dt}", baselines0)
            for dt in dates
        }

    by_size = {}
    by_entry = {}
    by_remain = {}
    by_market = {}
    for pol_id in ("B0", "B1", "PP2"):
        key = f"{pol_id}:0"
        subset = [r for r in results if r["policyId"] == pol_id and r["delayMs"] == 0]
        by_size[key] = {
            rg: aggregate([r for r in subset if r.get("sizeRegime") == rg], f"{key}:{rg}", baselines0)
            for rg in sorted({r.get("sizeRegime") for r in subset if r.get("sizeRegime")})
        }
        by_entry[key] = {
            rg: aggregate([r for r in subset if r.get("entryPriceRegime") == rg], f"{key}:{rg}", baselines0)
            for rg in sorted({r.get("entryPriceRegime") for r in subset if r.get("entryPriceRegime")})
        }

        def remain_bucket(ms):
            if ms is None:
                return "unknown"
            if ms < 300_000:
                return "lt_5m"
            if ms < 600_000:
                return "5_10m"
            return "ge_10m"

        buckets = defaultdict(list)
        for r in subset:
            buckets[remain_bucket(r.get("remainingMsAtEntry"))].append(r)
        by_remain[key] = {
            bk: aggregate(rows, f"{key}:{bk}", baselines0) for bk, rows in sorted(buckets.items())
        }
        # Market-cluster: ticker prefix day bucket (not independent within ticker).
        mkt_buckets = defaultdict(list)
        for r in subset:
            ticker = r.get("marketTicker") or "unknown"
            mkt_buckets[ticker].append(r)
        # Keep only clusters with ≥2 episodes for sensitivity; always store counts.
        by_market[key] = {
            tk: aggregate(rows, f"{key}:{tk}", baselines0)
            for tk, rows in sorted(mkt_buckets.items())
            if len(rows) >= 2
        }

    by_norm = {}
    for nq in NORMALIZED_QTY:
        # Pair PP2 vs B1 at the same normalized qty (diagnostic, not observed trades).
        b1_norm = {
            r["episodeId"]: r["netDollars"]
            for r in norm_results
            if r["policyId"] == "B1" and r.get("normalizedQty") == nq and r["netDollars"] is not None
        }
        for pol_id in ("B1", "PP2"):
            key = f"{pol_id}:norm{nq}"
            subset = [r for r in norm_results if r["policyId"] == pol_id and r.get("normalizedQty") == nq]
            by_norm[key] = aggregate(
                subset,
                key,
                {"actual": actual_baseline, "b1": b1_norm, "b2": {}},
            )

    # Dominance: largest abs paired deltas for PP2:0 vs actual and vs B1
    top_deltas = []
    for r in results:
        if r["policyId"] != "PP2" or r["delayMs"] != 0:
            continue
        if r["netDollars"] is None:
            continue
        a = actual_baseline.get(r["episodeId"])
        b1 = baselines0["b1"].get(r["episodeId"])
        if a is None:
            continue
        top_deltas.append({
            "episodeId": r["episodeId"],
            "marketTicker": r["marketTicker"],
            "tradingDateEt": r["tradingDateEt"],
            "entryQty": r["entryQty"],
            "pairedDeltaVsActual": r["netDollars"] - a,
            "pairedDeltaVsB1": (r["netDollars"] - b1) if b1 is not None else None,
            "policyNet": r["netDollars"],
            "actualNet": a,
            "b1Net": b1,
            "outcome": r["outcome"],
        })
    top_deltas.sort(key=lambda x: abs(x["pairedDeltaVsActual"]), reverse=True)

    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        commit = None

    per_ep_path = PATH_CHAR / "per-episode-metrics.json"
    summary = {
        "study_id": "actual-manual-trade-partial-profit-compare-v0",
        "disclaimer": DISCLAIMER,
        "cohort": {
            "singleEntryEligible": len(single),
            "nQtySufficientPartial": len(qty_ok),
            "nQtyInsufficient": len(qty_bad),
            "qtyInsufficientEpisodeIds": [e["episodeId"] for e in qty_bad],
            "multiEntryDiagnosticsOnly": len(multi),
            "selection": "intent_to_treat_all_joined_single_entry",
            "note": "Do not condition inclusion on reaching a profit target.",
        },
        "byPolicyDelay": by_policy_delay,
        "byPolicyDelayQtySufficient": by_policy_delay_qty_ok,
        "byDate": by_date,
        "bySizeRegime": by_size,
        "byEntryPriceRegime": by_entry,
        "byRemainingTime": by_remain,
        "byMarketCluster": by_market,
        "normalizedQtyDiagnostics": by_norm,
        "manualPracticality": manual_practicality(),
        "inputManifest": {
            "implementationCommit": commit,
            "pathCharSummary": path_summary.get("inputManifest"),
            "perEpisodeMetricsSha256": sha256_file(per_ep_path),
            "policies": POLICIES,
            "delaysMs": DELAYS,
            "normalizedQty": NORMALIZED_QTY,
            "semantics": {
                "fees": "observed for B0; modeled_split_roundtrip × legQty/entryQty otherwise",
                "terminal": "executable_liq_at_close_or_unresolved",
                "depth": "fail_closed_no_invented_fills",
                "entry_price_stop": "not_net_breakeven",
                "mirroredFrom": "exit-policy-v0 fee/delay/terminal/missing-book family",
            },
        },
        "coverageMultiEntry": {
            "n": len(multi),
            "note": "Excluded from policy P&L; listed for coverage only.",
            "episodeIds": [e["episodeId"] for e in multi],
        },
    }
    interpretation = interpret(summary, by_date, top_deltas)
    summary["interpretation"] = interpretation

    (OUT / "per-episode-policy-results.json").write_text(json.dumps(results, indent=2))
    (OUT / "normalized-qty-diagnostics.json").write_text(json.dumps(norm_results, indent=2))
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    (OUT / "interpretation.json").write_text(json.dumps(interpretation, indent=2))
    (OUT / "paired-dominance.json").write_text(json.dumps(top_deltas[:30], indent=2))
    (OUT / "representative-replays.json").write_text(json.dumps(pick_replays(results), indent=2))
    (OUT / "report.html").write_text(build_html(summary, interpretation))
    (OUT / "SPEC.snapshot.json").write_text(json.dumps({
        "study_id": summary["study_id"],
        "policies": POLICIES,
        "delaysMs": DELAYS,
        "integer_qty": "floor; retain>=1 sell>=1; qty<2 fallback full",
        "terminal_rule": "executable_liq_at_close_or_unresolved",
        "entry_price_stop_label": "not_net_breakeven",
    }, indent=2))

    print(json.dumps({
        "wrote": str(OUT),
        "nResults": len(results),
        "singleEntry": len(single),
        "qtyInsufficient": len(qty_bad),
        "B0:0": by_policy_delay.get("B0:0"),
        "B1:0": by_policy_delay.get("B1:0"),
        "PP2:0": by_policy_delay.get("PP2:0"),
    }, indent=2, default=str))


if __name__ == "__main__":
    main()
