#!/usr/bin/env python3
"""Actual Manual Trade Exit-Policy Comparison v0.

Reads corrected path-char-v0 metrics + KE change-BBO under data/local-private/.
Writes private JSON/HTML under data/local-private-out/exit-policy-compare-v0/.

Frozen policies P0–P6; delays 0/250/1000/3000 ms. Exploratory only.
"""
from __future__ import annotations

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
OUT = Path("data/local-private-out/exit-policy-compare-v0")
DELAYS = [0, 250, 1000, 3000]
POLICIES = [
    {"id": "P0", "kind": "actual", "target": None, "stop": None, "max_hold": None, "passive": False},
    {"id": "P1", "kind": "target_stop", "target": 5, "stop": -5, "max_hold": None, "passive": False},
    {"id": "P2", "kind": "target_stop", "target": 5, "stop": -10, "max_hold": None, "passive": False},
    {"id": "P3", "kind": "target_stop", "target": 10, "stop": -5, "max_hold": None, "passive": False},
    {"id": "P4", "kind": "target_stop", "target": 10, "stop": -10, "max_hold": None, "passive": False},
    {"id": "P5", "kind": "overlay", "target": None, "stop": None, "max_hold": 60_000, "passive": False},
    {"id": "P6", "kind": "passive", "target": 10, "stop": None, "max_hold": None, "passive": True},
]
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
    dates = set()
    open_et = local - timedelta(minutes=15)
    for t in (local, open_et):
        for dh in (-6, 0, 6):
            dates.add((t.astimezone(timezone.utc) + timedelta(hours=dh)).date().isoformat())
        dates.add(t.astimezone(timezone.utc).date().isoformat())
        dates.add(t.date().isoformat())
    return sorted(dates)


def load_bbo(ticker: str) -> list[tuple]:
    """Return sorted (tms, bid_c, ask_c, bid_sz, ask_sz, fail) — same schema as path-char."""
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
    tms, bc, ac, bs, az, fail = q
    if fail:
        return None
    return (bc - entry_cents) if direction == "long" else (entry_cents - ac)


def exec_px(direction, q):
    if q[5]:
        return None
    return q[1] if direction == "long" else q[2]


def exec_size(direction, q):
    return q[3] if direction == "long" else q[4]


def fav_cap(direction, entry_cents):
    return max(0, 100 - entry_cents) if direction == "long" else max(0, entry_cents)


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


def scan_target_stop(direction, entry_cents, qty, start_ms, end_ms, target, stop, passive, quotes):
    if target is not None and target > 0 and fav_cap(direction, entry_cents) < target:
        return None, False, True, "contract_cap_below_target"
    window = quotes_for_window(quotes, start_ms, end_ms)
    th = ts = None
    for q in window:
        mark = signed_mark(direction, entry_cents, q)
        if mark is None:
            continue
        depth_ok = exec_size(direction, q) + 1e-9 >= qty
        if target is not None and th is None:
            hit = mark > target if passive else mark >= target
            if hit and depth_ok:
                th = ("passive_fill" if passive else "target", q[0], mark)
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


def pnl(direction, entry_cents, exit_cents, qty, fees):
    signed = (exit_cents - entry_cents) if direction == "long" else (entry_cents - exit_cents)
    gross = (signed / 100.0) * qty
    return gross, gross - fees, signed


def fee_model(is_actual, observed):
    if not (observed > 0):
        return {"feesDollars": 0.0, "source": "unknown_zero"}
    return {
        "feesDollars": float(observed),
        "source": "observed" if is_actual else "modeled_split_roundtrip",
    }


def simulate(ep, quotes, policy, delay_ms):
    direction = ep["direction"]
    entry = int(ep["entryCents"])
    qty = float(ep["entryQty"])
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
        "quantity": qty,
        "tradingDateEt": ep.get("tradingDateEt"),
        "sizeRegime": ep.get("sizeRegime"),
        "entryPriceRegime": ep.get("entryPriceRegime"),
        "remainingMsAtEntry": ep.get("remainingMsAtEntry"),
        "marketTicker": ep.get("marketTicker"),
    }

    def finish(outcome, exec_ms, exec_cents, depth_ok, trigger_ms, trigger_kind, trigger_mark, note, is_actual):
        fees = fee_model(is_actual, fees_obs)
        gross = net = cents = None
        if exec_cents is not None:
            gross, net, cents = pnl(direction, entry, exec_cents, qty, fees["feesDollars"])
        return {
            **base,
            "triggerMs": trigger_ms,
            "triggerKind": trigger_kind,
            "triggerMarkCents": trigger_mark,
            "executionMs": exec_ms,
            "executionCents": exec_cents,
            "depthFeasible": depth_ok,
            "outcome": outcome,
            "grossDollars": gross,
            "netDollars": net,
            "centsPerContract": cents,
            "fees": fees,
            "holdingMs": (exec_ms - opened) if exec_ms is not None else None,
            "note": note,
            "actualNetDollars": float(ep.get("realizedNetDollars") or 0),
        }

    if policy["kind"] == "actual":
        return finish("actual", closed, actual_exit, True, closed, "actual", actual_exit - entry, "observed_exit", True)

    if policy["kind"] == "overlay":
        decision = min(closed, opened + int(policy["max_hold"]))
        overlay = decision < closed
        exec_ms, exec_cents, depth_ok, extra, note = execute_after_delay(
            direction, qty, decision, delay_ms, hold_end, quotes
        )
        if overlay and (extra is not None or exec_cents is None):
            return finish("insufficient_depth", exec_ms, None, depth_ok, decision, "time_stop_overlay", None, note, False)
        if not overlay:
            return finish("actual", closed, actual_exit, True, decision, "actual", actual_exit - entry, "actual_before_max_hold", True)
        mark = (exec_cents - entry) if direction == "long" else (entry - exec_cents)
        return finish("time_stop_overlay", exec_ms, exec_cents, True, decision, "time_stop_overlay", mark, "exited_at_max_hold", False)

    hit, amb, structural, note = scan_target_stop(
        direction, entry, qty, opened, hold_end,
        policy["target"], policy["stop"], policy["passive"], quotes,
    )
    if structural:
        return finish("structurally_unreachable", None, None, None, None, None, None, note, False)
    if amb:
        return finish("ambiguous_equal_ts", None, None, None, None, None, None, note, False)
    if hit:
        kind, at_ms, mark = hit
        exec_ms, exec_cents, depth_ok, extra, enote = execute_after_delay(
            direction, qty, at_ms, delay_ms, hold_end, quotes
        )
        if extra is not None or exec_cents is None:
            return finish(extra or "unresolved", exec_ms, None, depth_ok, at_ms, kind, mark, enote, False)
        sn = "stop_trigger_then_delayed_executable_exit" if kind == "stop" else None
        return finish(kind, exec_ms, exec_cents, True, at_ms, kind, mark, sn, False)

    # terminal
    term_decision = max(opened, hold_end - delay_ms) if delay_ms > 0 else hold_end
    exec_ms, exec_cents, depth_ok, extra, enote = execute_after_delay(
        direction, qty, term_decision, delay_ms if delay_ms > 0 else 0, hold_end, quotes
    )
    if exec_cents is None or extra is not None:
        return finish(extra or "unresolved", exec_ms, None, depth_ok, hold_end, "terminal_liq", None, enote or "terminal_unresolved", False)
    mark = (exec_cents - entry) if direction == "long" else (entry - exec_cents)
    return finish("terminal_liq", exec_ms, exec_cents, True, hold_end, "terminal_liq", mark, "terminal_executable_liquidation", False)


def mean(xs):
    return sum(xs) / len(xs) if xs else None


def median(xs):
    if not xs:
        return None
    s = sorted(xs)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


RESOLVED = {"actual", "target", "stop", "terminal_liq", "passive_fill", "time_stop_overlay"}


def aggregate(rows, label, actual_map=None):
    resolved = [r for r in rows if r["outcome"] in RESOLVED and r["netDollars"] is not None]
    nets = [r["netDollars"] for r in resolved]
    winners = [n for n in nets if n > 0]
    losers = [n for n in nets if n < 0]
    cents = [r["centsPerContract"] for r in resolved if r["centsPerContract"] is not None]
    holds = [r["holdingMs"] for r in resolved if r["holdingMs"] is not None]
    paired = []
    if actual_map:
        for r in resolved:
            a = actual_map.get(r["episodeId"])
            if a and a.get("netDollars") is not None:
                paired.append(r["netDollars"] - a["netDollars"])
    bound = []
    for r in rows:
        if r["outcome"] in RESOLVED and r["netDollars"] is not None:
            bound.append(r["netDollars"])
        elif actual_map and actual_map.get(r["episodeId"], {}).get("netDollars") is not None:
            bound.append(actual_map[r["episodeId"]]["netDollars"])
    sum_win = sum(winners)
    sum_loss = abs(sum(losers))
    return {
        "label": label,
        "nEligible": len(rows),
        "nResolved": len(resolved),
        "nUnresolved": len(rows) - len(resolved),
        "nTarget": sum(1 for r in rows if r["outcome"] in ("target", "passive_fill")),
        "nStop": sum(1 for r in rows if r["outcome"] == "stop"),
        "nTerminal": sum(1 for r in rows if r["outcome"] == "terminal_liq"),
        "nInsufficientDepth": sum(1 for r in rows if r["outcome"] == "insufficient_depth"),
        "nAmbiguous": sum(1 for r in rows if r["outcome"] == "ambiguous_equal_ts"),
        "sumNetResolved": sum(nets) if nets else None,
        "meanNetResolved": mean(nets),
        "medianNetResolved": median(nets),
        "winRateResolved": (len(winners) / len(nets)) if nets else None,
        "avgWinner": mean(winners),
        "avgLoser": mean(losers),
        "profitFactor": (sum_win / sum_loss) if sum_loss > 0 else (math.inf if sum_win > 0 else None),
        "meanCentsPerContract": mean(cents),
        "maxLoss": min(nets) if nets else None,
        "meanHoldingMs": mean(holds),
        "sumFees": sum(r["fees"]["feesDollars"] for r in rows),
        "pairedMeanDeltaVsActual": mean(paired),
        "pairedN": len(paired),
        "meanNetBoundUsingActualForUnresolved": mean(bound),
        # equal-contract normalized
        "meanCentsPerContractAllResolved": mean(cents),
    }


def build_html(summary, interpretation) -> str:
    rows = []
    for key, agg in (summary.get("byPolicyDelay") or {}).items():
        if ":0" not in key and not key.endswith(":0"):
            continue
        rows.append(
            f"<tr><td>{key}</td><td>{agg['nResolved']}/{agg['nEligible']}</td>"
            f"<td>{agg['meanNetResolved']}</td><td>{agg['pairedMeanDeltaVsActual']}</td>"
            f"<td>{agg['nStop']}</td><td>{agg['nTarget']}</td><td>{agg['nTerminal']}</td></tr>"
        )
    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>Exit-policy compare v0</title>
<style>
body{{font-family:ui-sans-serif,system-ui;margin:2rem;background:#0b1020;color:#e8ecf7}}
table{{border-collapse:collapse;width:100%;margin:1rem 0}}
th,td{{border:1px solid #334;padding:.4rem .6rem;font-size:13px}}
th{{background:#1a2240;text-align:left}}
.note{{opacity:.8;max-width:72ch}}
h1{{font-size:1.4rem}}
</style></head><body>
<h1>Exit-policy comparison v0 (exploratory)</h1>
<p class="note">{summary.get('disclaimer','')}</p>
<h2>Policy × delay=0 (resolved mean net vs actual paired Δ)</h2>
<table><thead><tr><th>Policy</th><th>Resolved</th><th>Mean net</th><th>Paired Δ vs P0</th><th>Stops</th><th>Targets</th><th>Terminal</th></tr></thead>
<tbody>{''.join(rows)}</tbody></table>
<h2>Interpretation</h2>
<pre style="white-space:pre-wrap">{json.dumps(interpretation, indent=2)}</pre>
</body></html>"""


def interpret(summary, by_date) -> dict:
    p0 = summary["byPolicyDelay"].get("P0:0", {})
    p1 = summary["byPolicyDelay"].get("P1:0", {})
    p3 = summary["byPolicyDelay"].get("P3:0", {})
    p4 = summary["byPolicyDelay"].get("P4:0", {})
    # delay sensitivity for P3
    delay_sens = {d: summary["byPolicyDelay"].get(f"P3:{d}") for d in DELAYS}
    dec8 = (by_date.get("P3:0") or {}).get("2026-12-08")
    return {
        "q1_stops_prevent_largest_losses": {
            "p1_maxLoss": p1.get("maxLoss"),
            "p0_maxLoss": p0.get("maxLoss"),
            "answer": (
                "Compare maxLoss and stop counts; stops may cut left-tail only when depth-feasible delayed exits succeed."
            ),
        },
        "q2_premature_exit_of_winners": {
            "note": "See per-episode where policy stop/target and actualNetDollars > 0 with paired delta < 0.",
        },
        "q3_plus5_vs_plus10": {
            "p1_pairedDelta": p1.get("pairedMeanDeltaVsActual"),
            "p3_pairedDelta": p3.get("pairedMeanDeltaVsActual"),
            "p4_pairedDelta": p4.get("pairedMeanDeltaVsActual"),
        },
        "q4_survives_fees_and_delays": {
            "p3_delay_sensitivity": {
                str(d): (delay_sens[d] or {}).get("pairedMeanDeltaVsActual") for d in DELAYS
            },
            "fee_note": "CF fees modeled_split_roundtrip equal observed total when observed > 0.",
        },
        "q5_dominated_by_dec8_or_few_trades": {
            "dec8_p3": dec8,
            "note": "Inspect by_date and largest absolute paired deltas in per-episode file.",
        },
        "q6_size_normalized": {
            "p3_meanCents": p3.get("meanCentsPerContract"),
            "p0_meanCents": p0.get("meanCentsPerContract"),
        },
        "q7_limitations": [
            "Displayed BBO ≠ guaranteed fill; depth filter is necessary but not sufficient.",
            "Zero delay is optimistic reference only.",
            "Dec 6–11 cohort already examined — exploratory, not independent validation.",
            "Repeated trades in one market are not independent evidence.",
            "Shared local-private inputs are RO by convention; outputs are worktree-local.",
            "Do not promote a policy or optimize thresholds on these results.",
        ],
        "recommendation": (
            "If any policy shows stable paired improvement across delays and date strata "
            "after size normalization, the next step is a preregistered validation on a "
            "held-out period — not production promotion."
        ),
    }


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

    # group by ticker for BBO load
    by_ticker: dict[str, list] = defaultdict(list)
    for e in single:
        by_ticker[e["marketTicker"]].append(e)

    results = []
    quote_cache: dict[str, list] = {}
    n_tick = len(by_ticker)
    for i, (ticker, eps) in enumerate(sorted(by_ticker.items()), 1):
        print(f"Loading BBO {i}/{n_tick} {ticker} ({len(eps)} eps)…")
        quotes = load_bbo(ticker)
        quote_cache[ticker] = quotes
        print(f"  rows={len(quotes)}")
        for ep in eps:
            if not ep.get("closeMs"):
                ep = {**ep, "closeMs": ticker_close_ms(ticker)}
            for pol in POLICIES:
                for d in DELAYS:
                    results.append(simulate(ep, quotes, pol, d))

    actual_map = {
        r["episodeId"]: r for r in results if r["policyId"] == "P0" and r["delayMs"] == 0
    }

    by_policy_delay = {}
    for pol in POLICIES:
        for d in DELAYS:
            key = f"{pol['id']}:{d}"
            subset = [r for r in results if r["policyId"] == pol["id"] and r["delayMs"] == d]
            by_policy_delay[key] = aggregate(subset, key, actual_map)

    by_date = {}
    for pol_id in ("P0", "P1", "P3", "P5"):
        key = f"{pol_id}:0"
        subset = [r for r in results if r["policyId"] == pol_id and r["delayMs"] == 0]
        dates = sorted({r["tradingDateEt"] for r in subset if r.get("tradingDateEt")})
        by_date[key] = {
            dt: aggregate([r for r in subset if r["tradingDateEt"] == dt], f"{key}:{dt}", actual_map)
            for dt in dates
        }

    by_size = {}
    for pol_id in ("P0", "P3"):
        key = f"{pol_id}:0"
        subset = [r for r in results if r["policyId"] == pol_id and r["delayMs"] == 0]
        regimes = sorted({r.get("sizeRegime") for r in subset if r.get("sizeRegime")})
        by_size[key] = {
            rg: aggregate([r for r in subset if r.get("sizeRegime") == rg], f"{key}:{rg}", actual_map)
            for rg in regimes
        }

    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        commit = None

    per_ep_path = PATH_CHAR / "per-episode-metrics.json"
    summary = {
        "study_id": "actual-manual-trade-exit-policy-compare-v0",
        "disclaimer": (
            "Counterfactual exits on actual entries vs historical displayed BBO. "
            "Exploratory Dec cohort — not an established edge."
        ),
        "cohort": {
            "singleEntryEligible": len(single),
            "multiEntryDiagnosticsOnly": len(multi),
            "selection": "intent_to_treat_all_joined_single_entry",
        },
        "byPolicyDelay": by_policy_delay,
        "byDate": by_date,
        "bySizeRegime": by_size,
        "inputManifest": {
            "implementationCommit": commit,
            "pathCharSummary": path_summary.get("inputManifest"),
            "perEpisodeMetricsSha256": sha256_file(per_ep_path),
            "policies": POLICIES,
            "delaysMs": DELAYS,
        },
        "coverageMultiEntry": {
            "n": len(multi),
            "note": "Excluded from policy P&L; listed for coverage only.",
            "episodeIds": [e["episodeId"] for e in multi],
        },
    }
    interpretation = interpret(summary, by_date)
    summary["interpretation"] = interpretation

    (OUT / "per-episode-policy-results.json").write_text(json.dumps(results, indent=2))
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    (OUT / "interpretation.json").write_text(json.dumps(interpretation, indent=2))
    (OUT / "report.html").write_text(build_html(summary, interpretation))
    (OUT / "SPEC.snapshot.json").write_text(json.dumps({
        "study_id": summary["study_id"],
        "policies": POLICIES,
        "delaysMs": DELAYS,
        "terminal_rule": "executable_liq_at_close_or_unresolved",
        "passive_rule": "trade_through_mark_gt_limit_and_depth",
    }, indent=2))

    print(json.dumps({
        "wrote": str(OUT),
        "nResults": len(results),
        "singleEntry": len(single),
        "P3:0": by_policy_delay.get("P3:0"),
        "P0:0": by_policy_delay.get("P0:0"),
    }, indent=2, default=str))


if __name__ == "__main__":
    main()
