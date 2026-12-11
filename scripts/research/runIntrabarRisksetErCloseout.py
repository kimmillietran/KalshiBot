#!/usr/bin/env python3
"""
Prospective risk-set ER closeout diagnostic on pinned PR #144 artifact 9af190d.

Read-only over market-paths.jsonl. No RAW, no threshold search, no P&L.
"""

from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PINNED_SHA = "9af190dbf33d5e0599c473919d2a794babc9427e"
STUDY_ID = "kalshi-kxbtc15m-intrabar-riskset-er-closeout-v0"
ANALYSIS_VERSION = "intrabar-riskset-er-closeout-v0.1"
LANDMARK_HORIZON_MS = 120_000
FORWARD_WINDOW_MS = 30_000
DECISION_TIMES_MS = (5_000, 15_000, 30_000)

DISCLAIMER = (
    "Exploratory Friday-only (G≤5 SPENT) closeout diagnostic on retained "
    "PR #144 market-path artifacts (pinned 9af190d). Prospective risk-set "
    "ER15/ER30 at t∈{5s,15s,30s}. Adapter-clock; cross-venue sync unverified. "
    "Contemporaneous executable contract bid is NOT in the retained artifact — "
    "this cannot establish incremental information beyond contract-price movement. "
    "No threshold optimization, exit rule, or fee P&L."
)


def mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def finite(x: Any) -> bool:
    return isinstance(x, (int, float)) and math.isfinite(float(x))


def a5_lead_ms(row: dict) -> int | None:
    if row["adverse"]["status"] != "a5":
        return None
    lead = row["adverse"].get("leadMsFromLandmark")
    return int(lead) if lead is not None else None


def time_to_close_ms(row: dict) -> int:
    return int(row["landmark"]["closeTimeMs"] - row["landmark"]["landmarkTimestampMs"])


def market_open_at(row: dict, offset_ms: int) -> bool:
    """Strict: decision instant must be before close."""
    return offset_ms < time_to_close_ms(row)


def mark_at(row: dict, t_ms: int) -> dict | None:
    for m in row.get("btcMarks") or []:
        if m.get("markOffsetMs") == t_ms:
            return m
    return None


def feature_valid(mark: dict | None) -> bool:
    if mark is None:
        return False
    return finite(mark.get("efficiency15")) and finite(mark.get("efficiency30"))


def risk_set_gate(row: dict, t_ms: int) -> tuple[bool, str | None]:
    lead = a5_lead_ms(row)
    if lead is not None and lead <= t_ms:
        return False, "a5_at_or_before_t"
    if not market_open_at(row, t_ms):
        return False, "market_not_open_at_t"
    # Fail-closed timestamp not retained; cannot verify observability through t.
    if row["adverse"]["status"] == "censored-fail-closed":
        return False, "fail_closed_time_unknown"
    mark = mark_at(row, t_ms)
    if mark is None:
        return False, "missing_btc_mark"
    if not feature_valid(mark):
        return False, "invalid_btc_feature"
    return True, None


def landmark_h_end_ms(row: dict) -> int:
    return min(LANDMARK_HORIZON_MS, time_to_close_ms(row))


def classify_landmark_horizon(row: dict, t_ms: int) -> tuple[str, str | None]:
    """
    Outcome from t through original landmark-relative horizon end.
    event / non_event / unresolved
    """
    h_end = landmark_h_end_ms(row)
    if h_end <= t_ms:
        return "unresolved", "no_remaining_landmark_horizon"
    lead = a5_lead_ms(row)
    if lead is not None and t_ms < lead <= h_end:
        return "event", None
    # Need clean survival through h_end without A5 in (t, h_end].
    if row["adverse"]["status"] == "censored-fail-closed":
        return "unresolved", "fail_closed_before_horizon_end"
    if lead is not None and lead > h_end:
        # Should not occur for study-labeled A5 inside H; treat unresolved.
        return "unresolved", "a5_after_horizon_end_unexpected"
    if row["adverse"]["status"] == "a5":
        # A5 at/before t excluded from risk set; any other a5 should be event.
        return "unresolved", "a5_status_outside_forward_window"
    # censored-horizon / censored-close: observed through h_end without A5.
    if row["adverse"]["status"] in ("censored-horizon", "censored-close"):
        return "non_event", None
    return "unresolved", f"unknown_status:{row['adverse']['status']}"


def classify_forward_30(row: dict, t_ms: int) -> tuple[str, str | None]:
    """
    Outcome from t through fixed +30s forward window.
    Requires observability through window end for non_event.
    """
    window_end = t_ms + FORWARD_WINDOW_MS
    ttc = time_to_close_ms(row)
    lead = a5_lead_ms(row)

    if lead is not None and t_ms < lead <= window_end and lead < ttc:
        return "event", None

    # Window truncated by close → cannot classify clean non-event.
    if window_end >= ttc:
        if lead is not None and t_ms < lead < ttc:
            return "event", None
        return "unresolved", "closed_before_forward_window_end"

    if row["adverse"]["status"] == "censored-fail-closed":
        return "unresolved", "fail_closed_time_unknown"

    # Observable through window_end; no A5 in (t, window_end].
    if lead is not None and lead <= t_ms:
        return "unresolved", "a5_at_or_before_t_in_outcome"
    if lead is not None and t_ms < lead <= window_end:
        return "event", None
    # A5 after window_end, or never A5 — observed non-event for this window.
    return "non_event", None


def day_clustered_means(
    rows_feat: list[tuple[str, float, str]],
) -> dict[str, Any]:
    """rows_feat: (day, er_value, outcome_class) for event/non_event only."""
    by_day: dict[str, dict[str, list[float]]] = defaultdict(
        lambda: {"event": [], "non_event": []}
    )
    for day, val, cls in rows_feat:
        if cls in ("event", "non_event"):
            by_day[day][cls].append(val)
    per_day = {}
    diffs = []
    for day in sorted(by_day):
        me = mean(by_day[day]["event"])
        mn = mean(by_day[day]["non_event"])
        per_day[day] = {
            "meanEvent": me,
            "meanNonEvent": mn,
            "nEvent": len(by_day[day]["event"]),
            "nNonEvent": len(by_day[day]["non_event"]),
            "diffEventMinusNonEvent": (
                None if me is None or mn is None else me - mn
            ),
        }
        if me is not None and mn is not None:
            diffs.append(me - mn)
    return {
        "perDay": per_day,
        "gWithBothArms": len(diffs),
        "meanDayDiffEventMinusNonEvent": mean(diffs),
        "dayDiffs": diffs,
    }


def strata_breakdown(
    eligible: list[dict],
    t_ms: int,
    outcome_key: str,
    feature_key: str,
) -> dict[str, Any]:
    out: dict[str, Any] = {}
    groups: dict[str, list[dict]] = defaultdict(list)
    for item in eligible:
        row = item["row"]
        cs = row.get("contractAtLandmark") or {}
        key = f"{cs.get('tteStratum')}|{cs.get('bidDistStratum')}"
        groups[key].append(item)
    for key, items in sorted(groups.items()):
        ev = [
            i["mark"][feature_key]
            for i in items
            if i[outcome_key][0] == "event" and finite(i["mark"][feature_key])
        ]
        ne = [
            i["mark"][feature_key]
            for i in items
            if i[outcome_key][0] == "non_event" and finite(i["mark"][feature_key])
        ]
        out[key] = {
            "nEligible": len(items),
            "nEvent": len(ev),
            "nNonEvent": len(ne),
            "meanFeatureEvent": mean(ev),
            "meanFeatureNonEvent": mean(ne),
            "diff": None if not ev or not ne else mean(ev) - mean(ne),
        }
    return out


def analyze(rows: list[dict]) -> dict[str, Any]:
    exclusion_counts_global = defaultdict(int)
    decision_blocks: dict[str, Any] = {}

    for t_ms in DECISION_TIMES_MS:
        excl: dict[str, int] = defaultdict(int)
        eligible_items: list[dict] = []
        for row in rows:
            ok, reason = risk_set_gate(row, t_ms)
            if not ok:
                excl[reason or "unknown"] += 1
                exclusion_counts_global[f"t{t_ms}:{reason}"] += 1
                continue
            mark = mark_at(row, t_ms)
            assert mark is not None
            o_h = classify_landmark_horizon(row, t_ms)
            o_30 = classify_forward_30(row, t_ms)
            rem_tte = int(row["landmark"]["tteAtLandmarkMs"]) - t_ms
            eligible_items.append(
                {
                    "row": row,
                    "mark": mark,
                    "outcomeHorizon": o_h,
                    "outcomeForward30": o_30,
                    "remainingTteMs": rem_tte,
                    "day": row["landmark"]["utcDayKey"],
                }
            )

        def summarize(outcome_field: str) -> dict[str, Any]:
            classes = defaultdict(int)
            unresolved_reasons: dict[str, int] = defaultdict(int)
            for it in eligible_items:
                cls, reason = it[outcome_field]
                classes[cls] += 1
                if cls == "unresolved" and reason:
                    unresolved_reasons[reason] += 1

            def arm(feature: str, cls: str) -> list[float]:
                return [
                    float(it["mark"][feature])
                    for it in eligible_items
                    if it[outcome_field][0] == cls and finite(it["mark"].get(feature))
                ]

            features = {}
            for feat in (
                "efficiency15",
                "efficiency30",
                "momShort",
                "momLong",
                "momDeterioration",
            ):
                ev = arm(feat, "event")
                ne = arm(feat, "non_event")
                feat_rows = [
                    (it["day"], float(it["mark"][feat]), it[outcome_field][0])
                    for it in eligible_items
                    if it[outcome_field][0] in ("event", "non_event")
                    and finite(it["mark"].get(feat))
                ]
                features[feat] = {
                    "meanEvent": mean(ev),
                    "meanNonEvent": mean(ne),
                    "nEvent": len(ev),
                    "nNonEvent": len(ne),
                    "diffEventMinusNonEvent": (
                        None if not ev or not ne else mean(ev) - mean(ne)
                    ),
                    "dayClustered": day_clustered_means(feat_rows),
                }

            rem_ev = [
                it["remainingTteMs"]
                for it in eligible_items
                if it[outcome_field][0] == "event"
            ]
            rem_ne = [
                it["remainingTteMs"]
                for it in eligible_items
                if it[outcome_field][0] == "non_event"
            ]
            return {
                "outcomeCounts": dict(classes),
                "unresolvedReasons": dict(unresolved_reasons),
                "features": features,
                "remainingTteMs": {
                    "meanEvent": mean(rem_ev),
                    "meanNonEvent": mean(rem_ne),
                    "nEvent": len(rem_ev),
                    "nNonEvent": len(rem_ne),
                },
                "landmarkContractStrata_ER30": strata_breakdown(
                    eligible_items, t_ms, outcome_field, "efficiency30"
                ),
            }

        days = sorted({it["day"] for it in eligible_items})
        decision_blocks[str(t_ms)] = {
            "decisionOffsetMs": t_ms,
            "nInputPaths": len(rows),
            "nExcluded": sum(excl.values()),
            "exclusionReasons": dict(excl),
            "nRiskSet": len(eligible_items),
            "g": len(days),
            "days": days,
            "landmarkHorizon120s": summarize("outcomeHorizon"),
            "forwardWindow30s": summarize("outcomeForward30"),
        }

    return {
        "studyId": STUDY_ID,
        "analysisVersion": ANALYSIS_VERSION,
        "disclaimer": DISCLAIMER,
        "pinnedArtifactSha": PINNED_SHA,
        "nMarketPaths": len(rows),
        "decisionTimesMs": list(DECISION_TIMES_MS),
        "methods": {
            "riskSet": [
                "no A5 at or before t",
                "market open at t (landmark+t < close)",
                "not fail-closed with unknown timing",
                "btcMarks@t present with finite ER15 and ER30",
            ],
            "outcomes": {
                "landmarkHorizon120s": (
                    "A5 with t < lead ≤ min(120s, time-to-close); "
                    "non_event = censored-horizon/close survival; else unresolved"
                ),
                "forwardWindow30s": (
                    "A5 with t < lead ≤ t+30s while open; "
                    "non_event requires observability through t+30s; "
                    "close before t+30s → unresolved"
                ),
            },
            "unavailable": [
                "contemporaneous executable contract bid / live distance from landmark"
            ],
        },
        "decisions": decision_blocks,
    }


def verdict(results: dict[str, Any]) -> dict[str, Any]:
    """Closeout classification — qualitative, predeclared rubric."""
    # Focus on forward-30s ER30 at 5/15/30 to separate horizon-length effects.
    diffs = []
    day_sign_consistency = []
    for t in DECISION_TIMES_MS:
        block = results["decisions"][str(t)]["forwardWindow30s"]["features"][
            "efficiency30"
        ]
        d = block["diffEventMinusNonEvent"]
        diffs.append({"tMs": t, "diff": d, "nEvent": block["nEvent"], "nNonEvent": block["nNonEvent"]})
        day_diffs = block["dayClustered"].get("dayDiffs") or []
        if day_diffs:
            neg = sum(1 for x in day_diffs if x < 0)
            day_sign_consistency.append(neg / len(day_diffs))

    abs_diffs = [abs(d["diff"]) for d in diffs if d["diff"] is not None]
    max_abs = max(abs_diffs) if abs_diffs else 0.0
    d5 = next(d for d in diffs if d["tMs"] == 5_000)["diff"]
    d15 = next(d for d in diffs if d["tMs"] == 15_000)["diff"]
    d30 = next(d for d in diffs if d["tMs"] == 30_000)["diff"]

    # Primary closeout question: was the *reported pooled* ER30 gap contamination?
    # t=5s is the earliest retained mark and the cleanest check.
    pooled_gap_mostly_contamination = d5 is not None and abs(d5) < 0.05
    residual_later = any(
        d is not None and abs(d) >= 0.12 for d in (d15, d30)
    )

    if pooled_gap_mostly_contamination and not residual_later:
        label = "primarily_explained_by_temporal_contamination"
        detail = (
            "At t=5s forward-30s, ER30 event−non_event Δ≈0 after risk-set "
            "filtering; the pooled +15s report gap (0.438 vs 0.606) was largely "
            "post-adverse contamination."
        )
        recommend = "close_research_branch"
    elif pooled_gap_mostly_contamination and residual_later:
        # Honest dual finding: contamination explains the audited pooled table;
        # survivor windows at 15–30s still show a gap that is not actionable here.
        label = "primarily_explained_by_temporal_contamination"
        detail = (
            "The audited pooled ER30@+15s association is primarily temporal "
            "contamination (90 pre-+15s A5 paths; at t=5s risk-set forward-30s "
            f"Δ={d5:.3f}). Residual lower ER30 among later survivors "
            f"(forward-30s Δ@15s={None if d15 is None else round(d15, 3)}, "
            f"Δ@30s={None if d30 is None else round(d30, 3)}) is "
            "material-but-uncertain under G≤5 without contemporaneous bid — "
            "not a basis for another cycle."
        )
        recommend = "close_research_branch"
    elif max_abs >= 0.15 and (mean(day_sign_consistency) or 0) >= 0.8:
        label = "material_but_uncertain"
        detail = (
            "Forward-window ER30 gaps are material and mostly same-signed across "
            "days, but G≤5 SPENT and missing live contract bid leave uncertainty."
        )
        recommend = "close_research_branch"
    elif max_abs < 0.08 or (mean(day_sign_consistency) or 0) < 0.6:
        label = "weak_or_inconsistent"
        detail = (
            "Remaining prospective ER30 associations are small and/or "
            "inconsistent across Friday day clusters."
        )
        recommend = "close_research_branch"
    else:
        label = "material_but_uncertain"
        detail = (
            "Some prospective ER gap remains after risk-set filtering, but "
            "G≤5 and no contemporaneous bid preclude promotion."
        )
        recommend = "close_research_branch"

    # Observability check
    for t in DECISION_TIMES_MS:
        fw = results["decisions"][str(t)]["forwardWindow30s"]["outcomeCounts"]
        unresolved = fw.get("unresolved", 0)
        usable = fw.get("event", 0) + fw.get("non_event", 0)
        if usable < 50 and unresolved > usable:
            label = "insufficiently_observable"
            detail = (
                f"At t={t}ms forward-30s, unresolved outcomes dominate usable "
                f"event/non_event counts (usable={usable}, unresolved={unresolved})."
            )
            recommend = "close_research_branch"
            break

    return {
        "label": label,
        "detail": detail,
        "recommend": recommend,
        "forward30_ER30_diffs": diffs,
        "unresolvedQuestionWorthFurtherWork": None,
        "note": (
            "No further investigation automatically justified: live contract bid "
            "absent from artifact; adding it would be a new data dependency, not "
            "a continuation of this closeout."
        ),
    }


def render_memo(results: dict[str, Any], verdict_obj: dict[str, Any]) -> str:
    lines: list[str] = []
    lines.append("# Intrabar risk-set ER closeout diagnostic")
    lines.append("")
    lines.append(f"- Study: `{STUDY_ID}`")
    lines.append(f"- Analysis: `{ANALYSIS_VERSION}`")
    lines.append(f"- Pinned paths artifact: `{PINNED_SHA}` (PR #144)")
    lines.append(f"- Generated: {results['generatedAtUtc']}")
    lines.append("")
    lines.append("## Disclaimer")
    lines.append("")
    lines.append(DISCLAIMER)
    lines.append("")
    lines.append("## Question")
    lines.append("")
    lines.append(
        "After excluding paths already past A5 (and requiring observability + "
        "valid BTC features), does ER15/ER30 at t∈{5s,15s,30s} still associate "
        "with *subsequent* A5 — or was the reported 0.438 vs 0.606 ER30 gap "
        "mostly temporal contamination?"
    )
    lines.append("")
    lines.append("## Risk-set rules")
    lines.append("")
    for r in results["methods"]["riskSet"]:
        lines.append(f"- {r}")
    lines.append("")
    lines.append(
        "**Unavailable:** contemporaneous executable contract bid / live "
        "distance from landmark (artifact has landmark-only `contractAtLandmark`)."
    )
    lines.append("")
    lines.append("## Results by decision time")
    lines.append("")

    for t in DECISION_TIMES_MS:
        b = results["decisions"][str(t)]
        lines.append(f"### t = +{t // 1000}s")
        lines.append("")
        lines.append(
            f"- Risk set N={b['nRiskSet']} (G={b['g']}); "
            f"excluded {b['nExcluded']}: `{b['exclusionReasons']}`"
        )
        for name, key in (
            ("Landmark-relative horizon (through min(120s, close))", "landmarkHorizon120s"),
            ("Fixed +30s forward window", "forwardWindow30s"),
        ):
            block = b[key]
            oc = block["outcomeCounts"]
            er30 = block["features"]["efficiency30"]
            er15 = block["features"]["efficiency15"]
            mom = block["features"]["momShort"]
            lines.append(f"- **{name}**")
            lines.append(
                f"  - Outcomes: event={oc.get('event', 0)}, "
                f"non_event={oc.get('non_event', 0)}, "
                f"unresolved={oc.get('unresolved', 0)} "
                f"`{block.get('unresolvedReasons')}`"
            )
            lines.append(
                f"  - ER30 mean event/non_event: "
                f"{_fmt(er30['meanEvent'])} / {_fmt(er30['meanNonEvent'])} "
                f"(Δ={_fmt(er30['diffEventMinusNonEvent'])}; "
                f"n={er30['nEvent']}/{er30['nNonEvent']})"
            )
            lines.append(
                f"  - ER15 Δ={_fmt(er15['diffEventMinusNonEvent'])}; "
                f"momShort Δ={_fmt(mom['diffEventMinusNonEvent'])}"
            )
            lines.append(
                f"  - Remaining TTE mean event/non_event: "
                f"{_fmt(block['remainingTteMs']['meanEvent'], 0)} / "
                f"{_fmt(block['remainingTteMs']['meanNonEvent'], 0)} ms"
            )
            dc = er30["dayClustered"]
            lines.append(
                f"  - Day-clustered ER30 mean Δ (event−non_event): "
                f"{_fmt(dc['meanDayDiffEventMinusNonEvent'])} "
                f"(G_both={dc['gWithBothArms']}; diffs={[_fmt(x) for x in dc['dayDiffs']]})"
            )
        lines.append("")

    lines.append("## Interpretation")
    lines.append("")
    lines.append(
        "Pooled PR #144 continuousAssociations ER30 (0.438 vs 0.606) included "
        "90/224 A5 paths that had already experienced A5 before +15s. "
        "This risk-set pass removes that contamination."
    )
    lines.append("")
    lines.append(
        "Landmark-only contract strata and remaining TTE are reported in "
        "`results.json`. They are **not** contemporaneous bid controls."
    )
    lines.append("")
    lines.append("## Closeout verdict")
    lines.append("")
    lines.append(f"- **Label:** `{verdict_obj['label']}`")
    lines.append(f"- **Detail:** {verdict_obj['detail']}")
    lines.append(f"- **Recommend:** `{verdict_obj['recommend']}`")
    lines.append(f"- **Further work:** {verdict_obj['unresolvedQuestionWorthFurtherWork']}")
    lines.append(f"- {verdict_obj['note']}")
    lines.append("")
    return "\n".join(lines)


def _fmt(x: float | None, digits: int = 3) -> str:
    if x is None or not math.isfinite(x):
        return "n/a"
    return f"{x:.{digits}f}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--paths-jsonl",
        required=True,
        help="Pinned market-paths.jsonl from 9af190d",
    )
    parser.add_argument("--out-dir", required=True)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    rows = [
        json.loads(line)
        for line in Path(args.paths_jsonl).read_text().splitlines()
        if line.strip()
    ]
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    results = analyze(rows)
    results["generatedAtUtc"] = generated
    # Keep the caller path as given (often a git-show temp file). Do not embed
    # machine-local absolute builder paths in committed artifacts.
    results["sourcePathsJsonl"] = str(args.paths_jsonl)
    results["sourcePathsProvenance"] = (
        f"git show {PINNED_SHA}:data/research-results/external-kalshi-data-audit/"
        "intrabar-timescale-path-char-v0/market-paths.jsonl"
    )
    verdict_obj = verdict(results)
    results["verdict"] = verdict_obj

    memo = render_memo(results, verdict_obj)
    (out_dir / "memo.md").write_text(memo)
    (out_dir / "results.json").write_text(json.dumps(results, indent=2) + "\n")
    (out_dir / "reproduction.md").write_text(
        "\n".join(
            [
                f"# Reproduction — {STUDY_ID}",
                "",
                "Pinned input: PR #144 `market-paths.jsonl` at "
                f"`{PINNED_SHA}`.",
                "",
                "```bash",
                f"git show {PINNED_SHA}:data/research-results/external-kalshi-data-audit/"
                "intrabar-timescale-path-char-v0/market-paths.jsonl > /tmp/paths.jsonl",
                "python3 scripts/research/runIntrabarRisksetErCloseout.py \\",
                "  --paths-jsonl /tmp/paths.jsonl \\",
                "  --out-dir data/research-results/external-kalshi-data-audit/"
                "intrabar-riskset-er-closeout-v0",
                "```",
                "",
                "No RAW reconstruction. Does not modify PR #144.",
                "",
            ]
        )
    )
    print(f"[riskset-er] wrote {out_dir}")
    print(f"[riskset-er] verdict={verdict_obj['label']} recommend={verdict_obj['recommend']}")


if __name__ == "__main__":
    main()
