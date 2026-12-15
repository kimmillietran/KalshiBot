#!/usr/bin/env python3
"""Actual Manual Trade Entry Quality Characterization v0.

Causal features at actual entry times vs path/exit outcomes.
Reads private path-char + KE parquet; writes data/local-private-out/entry-quality-char-v0/.
Exploratory only — no threshold search / live trading.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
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
EXIT_POLICY = Path("data/local-private-out/exit-policy-compare-v0")
OUT = Path("data/local-private-out/entry-quality-char-v0")
STUDY_ID = "actual-manual-trade-entry-quality-char-v0"
HORIZONS = [15_000, 30_000, 60_000, 120_000]
MONTHS = {
    "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
    "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
}
TICKER_RE = re.compile(
    r"^KXBTC15M-(\d{2})([A-Z]{3})(\d{2})(\d{2})(\d{2})-(\d{2})$"
)
DAYS = [f"2026-12-{d:02d}" for d in range(6, 12)]


def sha256_file(p: Path) -> str | None:
    if not p.exists():
        return None
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def median(xs: list[float]) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


def pearson(xs: list[float], ys: list[float]) -> float | None:
    if len(xs) != len(ys) or len(xs) < 3:
        return None
    mx, my = mean(xs), mean(ys)
    assert mx is not None and my is not None
    num = dx = dy = 0.0
    for a, b in zip(xs, ys):
        da, db = a - mx, b - my
        num += da * db
        dx += da * da
        dy += db * db
    if dx == 0 or dy == 0:
        return None
    return num / math.sqrt(dx * dy)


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
                if tsv is None:
                    continue
                tms = int(tsv.timestamp() * 1000)
                b = bid[i].as_py()
                a = ask[i].as_py()
                fail = b is None or a is None or not (0 <= b <= 1) or not (0 <= a <= 1) or a < b
                out.append(
                    (
                        tms,
                        None if b is None else int(round(b * 100)),
                        None if a is None else int(round(a * 100)),
                        float(bs[i].as_py() or 0),
                        float(az[i].as_py() or 0),
                        fail,
                    )
                )
    out.sort(key=lambda x: x[0])
    return out


def as_of_quote(quotes: list[tuple], tms: int):
    best = None
    for q in quotes:
        if q[0] <= tms:
            best = q
        else:
            break
    return best


def signed_mark(direction: str, entry_cents: int, q: tuple) -> float | None:
    if q[5] or q[1] is None or q[2] is None:
        return None
    if direction == "long":
        return q[1] - entry_cents
    return entry_cents - q[2]


def load_strikes() -> dict[str, float]:
    out: dict[str, float] = {}
    for day in DAYS:
        path = PARQUET / f"markets-{day}.parquet"
        if not path.exists():
            continue
        table = ds.dataset(path, format="parquet").to_table(
            filter=pc.field("series") == "KXBTC15M",
            columns=["ticker", "floor_strike"],
        )
        for batch in table.to_batches():
            tk = batch.column("ticker")
            fs = batch.column("floor_strike")
            for i in range(batch.num_rows):
                t = tk[i].as_py()
                v = fs[i].as_py()
                if t and v is not None and t not in out:
                    out[t] = float(v)
    return out


def build_coinbase_minute_bars() -> list[dict]:
    """Build contiguous 1m OHLC from coinbase mid ticks (UTC buckets)."""
    # Collect mid ticks
    ticks: list[tuple[int, float]] = []
    for day in DAYS:
        path = PARQUET / f"spot-BTC-{day}.parquet"
        if not path.exists():
            continue
        table = ds.dataset(path, format="parquet").to_table(
            filter=pc.field("source") == "coinbase",
            columns=["ts_recv", "mid"],
        )
        for batch in table.to_batches():
            ts = batch.column("ts_recv")
            mid = batch.column("mid")
            for i in range(batch.num_rows):
                tsv = ts[i].as_py()
                m = mid[i].as_py()
                if tsv is None or m is None:
                    continue
                ticks.append((int(tsv.timestamp() * 1000), float(m)))
    ticks.sort(key=lambda x: x[0])
    if not ticks:
        return []

    buckets: dict[int, list[float]] = defaultdict(list)
    for tms, mid in ticks:
        open_ms = (tms // 60_000) * 60_000
        buckets[open_ms].append(mid)

    bars = []
    for open_ms in sorted(buckets.keys()):
        xs = buckets[open_ms]
        bars.append(
            {
                "openTimeMs": open_ms,
                "closeTimeMs": open_ms + 60_000,
                "open": xs[0],
                "high": max(xs),
                "low": min(xs),
                "close": xs[-1],
                "volume": None,
            }
        )
    return bars


def load_brti_series() -> list[tuple[int, float]]:
    out: list[tuple[int, float]] = []
    for day in DAYS:
        path = PARQUET / f"cf_index-BTC-{day}.parquet"
        if not path.exists():
            continue
        table = ds.dataset(path, format="parquet").to_table(
            filter=(pc.field("index_id") == "BRTI") & (pc.field("channel") == "1hz"),
            columns=["ts_recv", "value"],
        )
        for batch in table.to_batches():
            ts = batch.column("ts_recv")
            val = batch.column("value")
            for i in range(batch.num_rows):
                tsv = ts[i].as_py()
                v = val[i].as_py()
                if tsv is None or v is None:
                    continue
                out.append((int(tsv.timestamp() * 1000), float(v)))
    out.sort(key=lambda x: x[0])
    return out


def as_of_series(series: list[tuple[int, float]], tms: int) -> float | None:
    best = None
    for t, v in series:
        if t <= tms:
            best = v
        else:
            break
    return best


def rightmost_completed(bars: list[dict], obs_ms: int) -> int:
    lo, hi, result = 0, len(bars) - 1, -1
    while lo <= hi:
        mid = (lo + hi) // 2
        if bars[mid]["closeTimeMs"] < obs_ms:
            result = mid
            lo = mid + 1
        else:
            hi = mid - 1
    return result


def ema_series(closes: list[float], period: int) -> list[float | None]:
    out: list[float | None] = [None] * len(closes)
    if len(closes) < period:
        return out
    ema = sum(closes[:period]) / period
    out[period - 1] = ema
    alpha = 2 / (period + 1)
    for i in range(period, len(closes)):
        ema = alpha * closes[i] + (1 - alpha) * ema
        out[i] = ema
    return out


def atr_series(bars: list[dict], period: int = 14) -> list[float | None]:
    out: list[float | None] = [None] * len(bars)
    if len(bars) < period:
        return out
    trs = []
    for i, b in enumerate(bars):
        prev = None if i == 0 else bars[i - 1]["close"]
        if prev is None:
            trs.append(b["high"] - b["low"])
        else:
            trs.append(
                max(b["high"] - b["low"], abs(b["high"] - prev), abs(b["low"] - prev))
            )
    atr = sum(trs[:period]) / period
    out[period - 1] = atr
    for i in range(period, len(bars)):
        atr = (atr * (period - 1) + trs[i]) / period
        out[i] = atr
    return out


def rsi_series(closes: list[float], period: int = 7) -> list[float | None]:
    out: list[float | None] = [None] * len(closes)
    if len(closes) <= period:
        return out
    avg_gain = avg_loss = 0.0
    for i in range(1, period + 1):
        d = closes[i] - closes[i - 1]
        if d >= 0:
            avg_gain += d
        else:
            avg_loss -= d
    avg_gain /= period
    avg_loss /= period

    def rsi(g: float, l: float) -> float:
        if l == 0:
            return 100.0
        return 100.0 - 100.0 / (1.0 + g / l)

    out[period] = rsi(avg_gain, avg_loss)
    for i in range(period + 1, len(closes)):
        d = closes[i] - closes[i - 1]
        gain = d if d > 0 else 0.0
        loss = -d if d < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        out[i] = rsi(avg_gain, avg_loss)
    return out


def bollinger(closes: list[float], end: int, period: int = 20, mult: float = 2.0):
    if end < period - 1:
        return None
    window = closes[end - period + 1 : end + 1]
    mid = sum(window) / period
    var = sum((x - mid) ** 2 for x in window) / period
    std = math.sqrt(var)
    upper, lower = mid + mult * std, mid - mult * std
    width = upper - lower
    return {
        "mid": mid,
        "upper": upper,
        "lower": lower,
        "bandwidth": (width / mid) if mid else 0.0,
        "percentB": ((closes[end] - lower) / width) if width else 0.5,
    }


def er_at(closes: list[float], end: int, count: int = 15) -> float | None:
    if end < count - 1:
        return None
    start = end - (count - 1)
    net = abs(closes[end] - closes[start])
    path = sum(abs(closes[i] - closes[i - 1]) for i in range(start + 1, end + 1))
    return 0.0 if path == 0 else net / path


def session_mean_typical(bars: list[dict], end: int, session_start: int) -> float | None:
    s = n = 0.0
    for i in range(0, end + 1):
        b = bars[i]
        if b["openTimeMs"] < session_start:
            continue
        s += (b["high"] + b["low"] + b["close"]) / 3
        n += 1
    return None if n == 0 else s / n


def utc_midnight(ms: int) -> int:
    d = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
    return int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp() * 1000)


def compute_btc_features(bars: list[dict], obs_ms: int) -> dict:
    missing: list[str] = []
    end = rightmost_completed(bars, obs_ms)
    if end < 0:
        return {"completedBarIndex": -1, "missing": ["no_completed_bar"]}
    closes = [b["close"] for b in bars]
    e9 = ema_series(closes, 9)
    e21 = ema_series(closes, 21)
    atrs = atr_series(bars, 14)
    rsis = rsi_series(closes, 7)
    bb = bollinger(closes, end)
    sess = session_mean_typical(bars, end, utc_midnight(obs_ms))
    ema9, ema21, atr = e9[end], e21[end], atrs[end]
    if ema9 is None:
        missing.append("ema9_warmup")
    if ema21 is None:
        missing.append("ema21_warmup")
    if atr is None:
        missing.append("atr_warmup")
    if rsis[end] is None:
        missing.append("rsi_warmup")
    if bb is None:
        missing.append("bb_warmup")
    sep = None if ema9 is None or ema21 is None else ema9 - ema21
    atr_change = None
    if atr is not None and end >= 5 and atrs[end - 5] and atrs[end - 5] > 0:
        atr_change = atr / atrs[end - 5] - 1
    momentum = None
    if end >= 5 and closes[end - 5]:
        momentum = closes[end] / closes[end - 5] - 1
    ema9_slope = None
    if end >= 3 and e9[end] is not None and e9[end - 3] is not None:
        ema9_slope = (e9[end] - e9[end - 3]) / 3
    ema21_slope = None
    if end >= 3 and e21[end] is not None and e21[end - 3] is not None:
        ema21_slope = (e21[end] - e21[end - 3]) / 3
    return {
        "completedBarIndex": end,
        "barCloseTimeMs": bars[end]["closeTimeMs"],
        "ema9": ema9,
        "ema21": ema21,
        "emaSeparation": sep,
        "emaSeparationAtr": (sep / atr) if sep is not None and atr and atr > 0 else None,
        "ema9Slope": ema9_slope,
        "ema21Slope": ema21_slope,
        "sessionMeanTypical": sess,
        "distanceFromSessionMean": (closes[end] - sess) if sess is not None else None,
        "distanceFromSessionMeanAtr": (
            (closes[end] - sess) / atr if sess is not None and atr and atr > 0 else None
        ),
        "sessionVwapAvailable": False,
        "bbMid": None if bb is None else bb["mid"],
        "bbUpper": None if bb is None else bb["upper"],
        "bbLower": None if bb is None else bb["lower"],
        "bbBandwidth": None if bb is None else bb["bandwidth"],
        "bbPercentB": None if bb is None else bb["percentB"],
        "rsi7": rsis[end],
        "atr14": atr,
        "atrChange": atr_change,
        "efficiencyRatio15": er_at(closes, end),
        "momentum5": momentum,
        "spotClose": closes[end],
        "spotSource": "coinbase",
        "missing": missing,
    }


def side_align(direction: str, ema9, ema21) -> int | None:
    if ema9 is None or ema21 is None:
        return None
    sep = ema9 - ema21
    if abs(sep) < 1e-12:
        return 0
    bullish = sep > 0
    if direction == "long":
        return 1 if bullish else -1
    return -1 if bullish else 1


def quotes_for_window(quotes: list[tuple], start_ms: int, end_ms: int) -> list[tuple]:
    """Prevailing as-of at start_ms plus in-window changes (same semantics as path-char)."""
    seed = as_of_quote(quotes, start_ms)
    out: list[tuple] = []
    if seed:
        out.append((start_ms, seed[1], seed[2], seed[3], seed[4], seed[5]))
    for q in quotes:
        if q[0] <= start_ms or q[0] > end_ms:
            continue
        out.append(q)
    return out


def forward_excursions(direction: str, entry_cents: int, entry_ms: int, hold_end: int, quotes: list[tuple]):
    out = {}
    for h in HORIZONS:
        end_ms = min(entry_ms + h, hold_end)
        censored = entry_ms + h > hold_end
        mfe = mae = end_mark = None
        valid = 0
        for q in quotes_for_window(quotes, entry_ms, end_ms):
            mark = signed_mark(direction, entry_cents, q)
            if mark is None:
                continue
            valid += 1
            mfe = mark if mfe is None or mark > mfe else mfe
            mae = mark if mae is None or mark < mae else mae
            end_mark = mark
        asof = as_of_quote(quotes, end_ms)
        if asof:
            mark = signed_mark(direction, entry_cents, asof)
            if mark is not None:
                end_mark = mark
                mfe = mark if mfe is None or mark > mfe else mfe
                mae = mark if mae is None or mark < mae else mae
        out[f"{h}ms"] = {
            "horizonMs": h,
            "mfeCents": mfe,
            "maeCents": mae,
            "endMarkCents": end_mark,
            "validQuoteCount": valid,
            "censoredByHoldEnd": censored,
        }
    return out


def fav_before(passages_fav, passages_adv, f_cents: int, a_cents: int) -> bool | None:
    """Use path-char passage lists when present."""
    if not isinstance(passages_fav, list) or not isinstance(passages_adv, list):
        return None
    ft = at = None
    for p in passages_fav:
        if p.get("thresholdCents") == f_cents and p.get("reached"):
            ft = p.get("firstPassageMs")
            break
    for p in passages_adv:
        if p.get("thresholdCents") == a_cents and p.get("reached"):
            at = p.get("firstPassageMs")
            break
    if ft is None and at is None:
        return None
    if ft is not None and (at is None or ft < at):
        return True
    if at is not None and (ft is None or at < ft):
        return False
    return None


def summarize(rows: list[dict], label: str) -> dict:
    nets = [r["outcomes"]["realizedNetDollars"] for r in rows if r["outcomes"]["realizedNetDollars"] is not None]
    cents = [
        r["outcomes"]["realizedCentsPerContract"]
        for r in rows
        if r["outcomes"]["realizedCentsPerContract"] is not None
    ]
    mfe = [r["outcomes"]["holdMfeCents"] for r in rows if r["outcomes"]["holdMfeCents"] is not None]
    mae = [r["outcomes"]["holdMaeCents"] for r in rows if r["outcomes"]["holdMaeCents"] is not None]
    wins = sum(1 for n in nets if n > 0)
    return {
        "label": label,
        "n": len(rows),
        "meanNet": mean(nets),
        "medianNet": median(nets),
        "meanCentsPerContract": mean(cents),
        "meanHoldMfe": mean(mfe),
        "meanHoldMae": mean(mae),
        "winRate": (wins / len(nets)) if nets else None,
    }


def tertiles(rows: list[dict], name: str, getter) -> list[dict]:
    paired = [(r, getter(r)) for r in rows]
    paired = [(r, v) for r, v in paired if v is not None and math.isfinite(v)]
    if len(paired) < 3:
        return [summarize([r for r, _ in paired], f"{name}:insufficient_n")]
    paired.sort(key=lambda x: x[1])
    n = len(paired)
    i1, i2 = n // 3, (2 * n) // 3
    groups = [paired[:i1], paired[i1:i2], paired[i2:]]
    return [summarize([r for r, _ in g], f"{name}:T{i+1}") for i, g in enumerate(groups)]


def html_escape(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    metrics = json.loads((PATH_CHAR / "per-episode-metrics.json").read_text())
    exit_rows = []
    if (EXIT_POLICY / "per-episode-policy-results.json").exists():
        exit_rows = json.loads((EXIT_POLICY / "per-episode-policy-results.json").read_text())
    exit_index = {
        (r["episodeId"], r["policyId"], r["delayMs"]): r
        for r in exit_rows
        if r.get("delayMs") == 0 and r.get("policyId") in ("P0", "P3")
    }

    print("Building coinbase 1m bars…")
    bars = build_coinbase_minute_bars()
    print(f"  bars={len(bars)}")
    print("Loading BRTI 1hz…")
    brti = load_brti_series()
    print(f"  brti={len(brti)}")
    strikes = load_strikes()

    # Precompute indicator series once
    closes = [b["close"] for b in bars]

    bbo_cache: dict[str, list[tuple]] = {}
    rows: list[dict] = []
    scale_in_diag: list[dict] = []

    for ep in metrics:
        if ep.get("coverageStatus") != "joined":
            continue
        ticker = ep["marketTicker"]
        if ticker not in bbo_cache:
            bbo_cache[ticker] = load_bbo(ticker)
        quotes = bbo_cache[ticker]
        direction = ep["direction"]
        entry_cents = int(ep["entryCents"])
        opened = int(ep["openedAtMs"])
        closed = int(ep["closedAtMs"])
        btc = compute_btc_features(bars, opened)
        missing = list(btc.pop("missing", []))
        # Spot at entry = last completed 1m close (causal); never unfinished candle.
        spot_at = btc.get("spotClose")
        brti_at = as_of_series(brti, opened)
        if brti_at is None:
            missing.append("brti_missing")
        floor = strikes.get(ticker)
        if floor is None:
            missing.append("strike_missing")
        q0 = as_of_quote(quotes, opened)
        qprev = as_of_quote(quotes, opened - 5_000)
        spread = None
        bid_sz = ask_sz = imb = move5 = liq5 = None
        if q0 and not q0[5] and q0[1] is not None and q0[2] is not None:
            spread = q0[2] - q0[1]
            bid_sz, ask_sz = q0[3], q0[4]
            den = bid_sz + ask_sz
            imb = (bid_sz - ask_sz) / den if den > 0 else None
        if q0 and qprev and not q0[5] and not qprev[5] and q0[1] is not None and qprev[1] is not None:
            mid0 = (q0[1] + q0[2]) / 2
            midp = (qprev[1] + qprev[2]) / 2
            move5 = mid0 - midp
            side0 = q0[3] if direction == "long" else q0[4]
            sidep = qprev[3] if direction == "long" else qprev[4]
            liq5 = side0 - sidep
        dist = (spot_at - floor) if spot_at is not None and floor is not None else None
        atr = btc.get("atr14")
        contract = {
            "entryCents": entry_cents,
            "remainingMsAtEntry": ep.get("remainingMsAtEntry"),
            "floorStrike": floor,
            "spotAtEntry": spot_at,
            "brtiAtEntry": brti_at,
            "distanceFromStrike": dist,
            "distanceFromStrikeAtr": (dist / atr) if dist is not None and atr and atr > 0 else None,
            "sideTrendAlignment": side_align(direction, btc.get("ema9"), btc.get("ema21")),
            "spreadCents": spread,
            "yesBidSize": bid_sz,
            "yesAskSize": ask_sz,
            "bookImbalance": imb,
            "quoteMove5sCents": move5,
            "liquidityChange5s": liq5,
        }
        hold = ep.get("hold") or {}
        p0 = exit_index.get((ep["episodeId"], "P0", 0))
        p3 = exit_index.get((ep["episodeId"], "P3", 0))
        outcomes = {
            "realizedNetDollars": ep.get("realizedNetDollars"),
            "realizedCentsPerContract": ep.get("realizedCentsPerContract"),
            "holdMfeCents": hold.get("mfeCents"),
            "holdMaeCents": hold.get("maeCents"),
            "favBeforeAdv5m3": fav_before(ep.get("favorablePassages"), ep.get("adversePassages"), 5, -3),
            "favBeforeAdv10m5": fav_before(ep.get("favorablePassages"), ep.get("adversePassages"), 10, -5),
            "forward": forward_excursions(direction, entry_cents, opened, closed, quotes),
            "exitPolicyP0Net": None if not p0 else p0.get("netDollars"),
            "exitPolicyP3Net": None if not p3 else p3.get("netDollars"),
            "exitPolicyP3PairedDelta": (
                None
                if not p0 or not p3 or p0.get("netDollars") is None or p3.get("netDollars") is None
                else p3["netDollars"] - p0["netDollars"]
            ),
        }
        role = "n/a" if ep["cohortKind"] == "single_entry" else "initial"
        rows.append(
            {
                "episodeId": ep["episodeId"],
                "cohortKind": ep["cohortKind"],
                "multiEntryRole": role,
                "marketTicker": ticker,
                "tradingDateEt": ep.get("tradingDateEt"),
                "direction": direction,
                "entryQty": ep.get("entryQty"),
                "sizeRegime": ep.get("sizeRegime"),
                "openedAtMs": opened,
                "btc": btc,
                "contract": contract,
                "outcomes": outcomes,
                "featureMissingness": missing,
            }
        )
        # Scale-in diagnostics for multi-entry
        if ep["cohortKind"] == "multi_entry":
            fills = ep.get("fills") or []
            entry_side = "buy" if direction == "long" else "sell"
            first = True
            for f in fills:
                if f.get("side") != entry_side:
                    continue
                if first:
                    first = False
                    continue
                t_in = int(f["executedAtMs"])
                btc_si = compute_btc_features(bars, t_in)
                btc_si.pop("missing", None)
                scale_in_diag.append(
                    {
                        "episodeId": ep["episodeId"],
                        "multiEntryRole": "scale_in",
                        "openedAtMs": t_in,
                        "entryPrice": f.get("price"),
                        "qty": f.get("qty"),
                        "btc": btc_si,
                    }
                )

    primary = [r for r in rows if r["cohortKind"] == "single_entry"]
    associations = {
        "all_joined": summarize(rows, "all_joined"),
        "single_entry": summarize(primary, "single_entry"),
        "multi_entry_initial": summarize(
            [r for r in rows if r["cohortKind"] == "multi_entry"], "multi_entry_initial"
        ),
        "trend_alignment": [
            summarize([r for r in primary if r["contract"]["sideTrendAlignment"] == 1], "aligned"),
            summarize([r for r in primary if r["contract"]["sideTrendAlignment"] == -1], "countertrend"),
        ],
        "tertiles": {
            "emaSeparationAtr": tertiles(primary, "emaSeparationAtr", lambda r: r["btc"].get("emaSeparationAtr")),
            "distanceFromStrikeAtr": tertiles(
                primary, "distanceFromStrikeAtr", lambda r: r["contract"].get("distanceFromStrikeAtr")
            ),
            "atr14": tertiles(primary, "atr14", lambda r: r["btc"].get("atr14")),
            "rsi7": tertiles(primary, "rsi7", lambda r: r["btc"].get("rsi7")),
            "bbPercentB": tertiles(primary, "bbPercentB", lambda r: r["btc"].get("bbPercentB")),
            "distanceFromSessionMeanAtr": tertiles(
                primary, "distanceFromSessionMeanAtr", lambda r: r["btc"].get("distanceFromSessionMeanAtr")
            ),
            "remainingMsAtEntry": tertiles(
                primary, "remainingMsAtEntry", lambda r: r["contract"].get("remainingMsAtEntry")
            ),
            "entryCents": tertiles(primary, "entryCents", lambda r: r["contract"].get("entryCents")),
            "entryQty": tertiles(primary, "entryQty", lambda r: r.get("entryQty")),
            "momentum5": tertiles(primary, "momentum5", lambda r: r["btc"].get("momentum5")),
        },
        "by_date": [
            summarize([r for r in primary if r.get("tradingDateEt") == d], d)
            for d in sorted({r.get("tradingDateEt") for r in primary if r.get("tradingDateEt")})
        ],
        "by_size": [
            summarize([r for r in primary if r.get("sizeRegime") == s], s)
            for s in sorted({r.get("sizeRegime") for r in primary if r.get("sizeRegime")})
        ],
    }

    feature_defs = [
        ("emaSeparationAtr", lambda r: r["btc"].get("emaSeparationAtr")),
        ("rsi7", lambda r: r["btc"].get("rsi7")),
        ("bbPercentB", lambda r: r["btc"].get("bbPercentB")),
        ("atr14", lambda r: r["btc"].get("atr14")),
        ("momentum5", lambda r: r["btc"].get("momentum5")),
        ("efficiencyRatio15", lambda r: r["btc"].get("efficiencyRatio15")),
        ("distanceFromStrikeAtr", lambda r: r["contract"].get("distanceFromStrikeAtr")),
        ("distanceFromSessionMeanAtr", lambda r: r["btc"].get("distanceFromSessionMeanAtr")),
        ("remainingMsAtEntry", lambda r: r["contract"].get("remainingMsAtEntry")),
        ("entryQty", lambda r: r.get("entryQty")),
        ("bookImbalance", lambda r: r["contract"].get("bookImbalance")),
        ("spreadCents", lambda r: r["contract"].get("spreadCents")),
    ]
    corrs = []
    for name, getter in feature_defs:
        xs, ys = [], []
        for r in primary:
            x, y = getter(r), r["outcomes"].get("realizedCentsPerContract")
            if x is None or y is None:
                continue
            if not (math.isfinite(x) and math.isfinite(y)):
                continue
            xs.append(float(x))
            ys.append(float(y))
        corrs.append({"feature": name, "n": len(xs), "pearsonVsCentsPerContract": pearson(xs, ys)})

    # Missingness
    miss_counts: dict[str, int] = defaultdict(int)
    for r in rows:
        for m in r["featureMissingness"]:
            miss_counts[m] += 1
        if r["btc"].get("ema9") is None:
            miss_counts["ema9_null"] += 1

    availability = {
        "studyId": STUDY_ID,
        "window": {
            "startInclusiveUtc": "2026-12-06T00:00:00.000Z",
            "endExclusiveUtc": "2026-12-12T00:00:00.000Z",
        },
        "inputs": {
            "path_char_metrics": {
                "present": (PATH_CHAR / "per-episode-metrics.json").exists(),
                "path": str(PATH_CHAR / "per-episode-metrics.json"),
                "sha256": sha256_file(PATH_CHAR / "per-episode-metrics.json"),
                "notes": f"n={len(metrics)} joined episodes",
            },
            "exit_policy_results": {
                "present": bool(exit_rows),
                "path": str(EXIT_POLICY / "per-episode-policy-results.json"),
                "sha256": sha256_file(EXIT_POLICY / "per-episode-policy-results.json"),
                "notes": "P0/P3 delay=0 join for single-entry",
            },
            "spot_btc_coinbase": {
                "present": all((PARQUET / f"spot-BTC-{d}.parquet").exists() for d in DAYS),
                "notes": f"coinbase 1m bars built; bar_count={len(bars)}",
            },
            "brti_cf_index": {
                "present": all((PARQUET / f"cf_index-BTC-{d}.parquet").exists() for d in DAYS),
                "notes": f"1hz points={len(brti)}; kept distinct from exchange spot",
            },
            "bbo": {"present": True, "notes": "change-by-change KE BBO"},
            "markets_strike": {"present": bool(strikes), "notes": f"strike map n={len(strikes)}"},
            "trade_volume_vwap": {
                "present": False,
                "notes": "No trade tape — session mean typical used instead of volume VWAP",
            },
        },
        "spotBarSource": {
            "preferredSource": "coinbase",
            "priceField": "mid",
            "note": "Not TradingView COINBASE:BTCUSD; mid ticks → 1m OHLC",
        },
        "tvParityNotes": [
            "EMA SMA-seed α=2/(n+1); ATR Wilder; RSI Wilder; BB SMA±2·population-stdev(N).",
            "Session VWAP unavailable; sessionMeanTypical = equal-weight (H+L+C)/3 since UTC midnight.",
            "Completed bars only: closeTimeMs < entryMs.",
            "BRTI reported separately from Coinbase spot.",
        ],
    }

    interpretation = {
        "disclaimer": (
            "Exploratory descriptive associations on an already-examined December cohort. "
            "Not an established edge; do not promote entry rules from these tables."
        ),
        "cohort": {
            "allJoined": len(rows),
            "singleEntryPrimary": len(primary),
            "multiEntry": sum(1 for r in rows if r["cohortKind"] == "multi_entry"),
            "scaleInDiagnostics": len(scale_in_diag),
        },
        "key_associations_primary": associations["tertiles"],
        "correlations_primary": corrs,
        "trend_alignment": associations["trend_alignment"],
        "date_sensitivity": associations["by_date"],
        "size_sensitivity": associations["by_size"],
        "missingness": dict(miss_counts),
        "answers": {
            "trend_vs_countertrend": (
                "Compare meanNet/winRate in trend_alignment slices; treat as exploratory."
            ),
            "near_vs_far_strike": "See tertiles.distanceFromStrikeAtr.",
            "vol_regime": "See tertiles.atr14.",
            "momentum_vs_exhaustion": "See tertiles.momentum5 and rsi7 (descriptive quantiles only).",
            "vwap_bb_boundaries": (
                "sessionMeanTypical + bbPercentB tertiles; true VWAP unavailable."
            ),
            "size_and_poor_entries": "See tertiles.entryQty and by_size vs outcomes.",
        },
        "recommendation": (
            "If any feature shows a stable monotone association with hold MFE/MAE or "
            "cents-per-contract across dates, preregister a held-out entry-quality experiment "
            "with frozen feature definitions — do not optimize thresholds on this cohort."
        ),
    }

    # Representative charts (synthetic SVG from features — no licensed series dump)
    def sparkline(vals: list[float], w=240, h=40) -> str:
        if len(vals) < 2:
            return ""
        mn, mx = min(vals), max(vals)
        span = (mx - mn) or 1.0
        pts = []
        for i, v in enumerate(vals):
            x = i / (len(vals) - 1) * (w - 4) + 2
            y = h - 2 - (v - mn) / span * (h - 4)
            pts.append(f"{x:.1f},{y:.1f}")
        return f'<polyline fill="none" stroke="#2563eb" stroke-width="1.5" points="{" ".join(pts)}" />'

    # pick a few primary episodes with full features
    reps = [r for r in primary if r["btc"].get("ema9") is not None][:6]
    chart_blocks = []
    for r in reps:
        end = r["btc"]["completedBarIndex"]
        window = closes[max(0, end - 40) : end + 1]
        chart_blocks.append(
            f"<section><h3>{html_escape(r['episodeId'])} · {html_escape(r['marketTicker'])} · "
            f"{r['direction']} @ {r['contract']['entryCents']}¢</h3>"
            f"<p>net={r['outcomes']['realizedNetDollars']} · "
            f"align={r['contract']['sideTrendAlignment']} · "
            f"emaSep/ATR={r['btc'].get('emaSeparationAtr')} · "
            f"rsi7={r['btc'].get('rsi7')}</p>"
            f'<svg width="240" height="40" viewBox="0 0 240 40">{sparkline(window)}</svg>'
            f"<p class='muted'>Completed Coinbase mid closes (≤40 bars before entry)</p></section>"
        )

    assoc_rows = []
    for name, slices in associations["tertiles"].items():
        for s in slices:
            assoc_rows.append(
                "<tr>"
                + "".join(
                    f"<td>{html_escape(str(s.get(k)))}</td>"
                    for k in (
                        "label",
                        "n",
                        "meanNet",
                        "medianNet",
                        "meanCentsPerContract",
                        "meanHoldMfe",
                        "meanHoldMae",
                        "winRate",
                    )
                )
                + "</tr>"
            )

    html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>{STUDY_ID}</title>
<style>
body{{font-family:ui-sans-serif,system-ui,sans-serif;margin:2rem;max-width:1100px;color:#111}}
.muted{{color:#666;font-size:0.9rem}}
table{{border-collapse:collapse;width:100%;font-size:0.85rem}}
th,td{{border:1px solid #ddd;padding:0.35rem 0.5rem;text-align:left}}
th{{background:#f6f6f6}}
.warn{{background:#fff7ed;padding:0.75rem 1rem;border-left:4px solid #f97316}}
</style></head><body>
<h1>Entry Quality Characterization v0</h1>
<p class="warn">{html_escape(interpretation['disclaimer'])}</p>
<p>Cohort: all_joined={len(rows)}, primary_single_entry={len(primary)},
scale_in_diagnostics={len(scale_in_diag)}. Spot=coinbase mid 1m; BRTI separate; session mean ≠ VWAP.</p>
<h2>Primary tertile associations (descriptive)</h2>
<table><thead><tr>
<th>slice</th><th>n</th><th>meanNet</th><th>medianNet</th><th>¢/contract</th><th>holdMFE</th><th>holdMAE</th><th>winRate</th>
</tr></thead><tbody>
{''.join(assoc_rows)}
</tbody></table>
<h2>Feature ↔ cents/contract correlations</h2>
<table><thead><tr><th>feature</th><th>n</th><th>pearson</th></tr></thead><tbody>
{''.join(f"<tr><td>{html_escape(c['feature'])}</td><td>{c['n']}</td><td>{c['pearsonVsCentsPerContract']}</td></tr>" for c in corrs)}
</tbody></table>
<h2>Representative entries</h2>
{''.join(chart_blocks)}
<h2>Recommendation</h2>
<p>{html_escape(interpretation['recommendation'])}</p>
</body></html>
"""

    (OUT / "availability-audit.json").write_text(json.dumps(availability, indent=2) + "\n")
    (OUT / "per-entry-features-outcomes.json").write_text(json.dumps(rows, indent=2) + "\n")
    (OUT / "scale-in-diagnostics.json").write_text(json.dumps(scale_in_diag, indent=2) + "\n")
    (OUT / "associations.json").write_text(json.dumps(associations, indent=2) + "\n")
    (OUT / "interpretation.json").write_text(json.dumps(interpretation, indent=2) + "\n")
    (OUT / "SPEC.snapshot.json").write_text(
        json.dumps(
            {
                "studyId": STUDY_ID,
                "indicators": {
                    "ema": [9, 21],
                    "rsi": 7,
                    "bollinger": [20, 2],
                    "atr": 14,
                    "er": 15,
                    "horizonsMs": HORIZONS,
                },
                "spotSource": "coinbase_mid_1m",
                "sessionVwap": "unavailable_use_session_mean_typical",
            },
            indent=2,
        )
        + "\n"
    )
    (OUT / "report.html").write_text(html)
    summary = {
        "study_id": STUDY_ID,
        "disclaimer": interpretation["disclaimer"],
        "cohort": interpretation["cohort"],
        "availability": availability["inputs"],
        "top_correlations": sorted(
            [c for c in corrs if c["pearsonVsCentsPerContract"] is not None],
            key=lambda c: abs(c["pearsonVsCentsPerContract"]),
            reverse=True,
        )[:8],
        "output_dir": str(OUT),
    }
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
