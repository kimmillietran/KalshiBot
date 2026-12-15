import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const PY = resolve(process.cwd(), "scripts/research/runIntrabarRisksetErCloseout.py");

function pyEval(code: string): string {
  const bootstrap = `
import importlib.util, json
spec = importlib.util.spec_from_file_location('riskset', ${JSON.stringify(PY)})
m = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(m)
${code}
`;
  const r = spawnSync("python3", ["-c", bootstrap], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || "python failed");
  }
  return (r.stdout || "").trim();
}

describe("runIntrabarRisksetErCloseout helpers", () => {
  it("pins PR #144 artifact SHA and closeout study id", () => {
    const out = pyEval(
      "print(json.dumps({'sha': m.PINNED_SHA, 'study': m.STUDY_ID, 'times': list(m.DECISION_TIMES_MS)}))",
    );
    const j = JSON.parse(out) as {
      sha: string;
      study: string;
      times: number[];
    };
    expect(j.sha).toBe("9af190dbf33d5e0599c473919d2a794babc9427e");
    expect(j.study).toBe("kalshi-kxbtc15m-intrabar-riskset-er-closeout-v0");
    expect(j.times).toEqual([5_000, 15_000, 30_000]);
  });

  it("excludes A5-at-or-before-t and classifies forward/landmark outcomes", () => {
    const out = pyEval(`
def row(status, lead=None, close_from_lm=600_000):
    lm = 1_700_000_000_000
    return {
        'adverse': {'status': status, 'leadMsFromLandmark': lead},
        'landmark': {
            'closeTimeMs': lm + close_from_lm,
            'landmarkTimestampMs': lm,
            'tteAtLandmarkMs': close_from_lm,
            'utcDayKey': '2026-08-14',
        },
        'btcMarks': [{
            'markOffsetMs': 5000,
            'efficiency15': 0.5,
            'efficiency30': 0.6,
            'momShort': 0.0,
            'momLong': 0.0,
            'momDeterioration': 0.0,
        }],
        'contractAtLandmark': {
            'tteStratum': 'tte_180_360',
            'bidDistStratum': 'dist_0_2',
        },
    }

checks = []
ok, reason = m.risk_set_gate(row('a5', lead=5000), 5000)
checks.append([ok, reason])
ok, reason = m.risk_set_gate(row('a5', lead=5001), 5000)
checks.append([ok, reason])
checks.append(list(m.classify_landmark_horizon(row('a5', lead=40000), 5000)))
checks.append(list(m.classify_landmark_horizon(row('censored-horizon'), 5000)))
checks.append(list(m.classify_forward_30(row('a5', lead=20000), 5000)))
checks.append(list(m.classify_forward_30(row('a5', lead=50000), 5000)))
checks.append(list(m.classify_forward_30(row('censored-close', close_from_lm=20000), 5000)))
print(json.dumps(checks))
`);
    const checks = JSON.parse(out) as Array<[boolean | string, string | null]>;
    expect(checks[0]).toEqual([false, "a5_at_or_before_t"]);
    expect(checks[1]).toEqual([true, null]);
    expect(checks[2][0]).toBe("event");
    expect(checks[3][0]).toBe("non_event");
    expect(checks[4][0]).toBe("event");
    expect(checks[5][0]).toBe("non_event");
    expect(checks[6]).toEqual(["unresolved", "closed_before_forward_window_end"]);
  });

  it("keeps disclaimer free of trade recommendations and order placement", () => {
    const text = pyEval("print(m.DISCLAIMER)");
    expect(text.toLowerCase()).not.toMatch(/guaranteed|arbitrage|place order|live trading/);
    expect(text).toMatch(/No threshold optimization, exit rule, or fee P&L/);
  });
});
