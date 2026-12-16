import { MATCH_CALIPERS, MATCH_SEED } from "./spec";
import { hashString32, seededShuffle } from "./rng";
import type { ControlCandidate, MatchCovariates, MatchedPair } from "./types";

export function matchScore(
  treated: MatchCovariates,
  control: ControlCandidate,
): number | null {
  if (control.side !== treated.side) return null;
  if (control.tradingDateEt !== treated.tradingDateEt) return null;
  if (control.askSize + 1e-9 < MATCH_CALIPERS.minAskSize) return null;

  const askGap = Math.abs(control.askCents - treated.askCents);
  if (askGap > MATCH_CALIPERS.askCents) return null;

  const remGap = Math.abs(control.remainingMs - treated.remainingMs);
  if (remGap > MATCH_CALIPERS.remainingMs) return null;

  const spreadGap = Math.abs(control.spreadCents - treated.spreadCents);
  if (spreadGap > MATCH_CALIPERS.spreadCents) return null;

  // Self-match exclusion: same ticker within ±1s.
  if (
    control.marketTicker === treated.marketTicker
    && Math.abs(control.entryMs - treated.entryMs)
      <= MATCH_CALIPERS.selfMatchExclusionMs
  ) {
    return null;
  }

  return askGap + 0.01 * (remGap / 1000) + 0.5 * spreadGap;
}

/**
 * 1:1 matching without replacement within date when possible.
 * Tie-break: lower score, then seeded shuffle order of candidates.
 */
export function matchTreatedToControls(input: {
  treated: Array<MatchCovariates & { episodeId: string }>;
  controls: readonly ControlCandidate[];
  seed?: number;
}): {
  pairs: MatchedPair[];
  nMatched: number;
  nUnmatched: number;
  usedControlIds: Set<string>;
} {
  const seed = input.seed ?? MATCH_SEED;
  const used = new Set<string>();
  const pairs: MatchedPair[] = [];

  // Process treated in seeded order for fairness across ids.
  const order = seededShuffle(
    input.treated.map((t, i) => ({ t, i })),
    seed,
  );

  for (const { t } of order) {
    const eligible: Array<{ c: ControlCandidate; score: number }> = [];
    for (const c of input.controls) {
      if (used.has(c.candidateId)) continue;
      const score = matchScore(t, c);
      if (score === null) continue;
      // Soft prefer similar size.
      const sizeRatio =
        t.askSize > 0 && c.askSize > 0
          ? Math.abs(Math.log(c.askSize / t.askSize))
          : 0;
      const adj =
        sizeRatio <= MATCH_CALIPERS.logSizePrefer ? score : score + 0.25;
      eligible.push({ c, score: adj });
    }

    if (eligible.length === 0) {
      pairs.push({
        treatedEpisodeId: t.episodeId,
        controlCandidateId: null,
        matched: false,
        score: null,
        absAskGap: null,
        absRemainingGapMs: null,
        absSpreadGap: null,
        unmatchedReason: "no_eligible_control",
      });
      continue;
    }

    const shuffled = seededShuffle(
      eligible,
      seed ^ hashString32(t.episodeId),
    );
    shuffled.sort((a, b) => a.score - b.score);
    const best = shuffled[0]!;
    used.add(best.c.candidateId);
    pairs.push({
      treatedEpisodeId: t.episodeId,
      controlCandidateId: best.c.candidateId,
      matched: true,
      score: best.score,
      absAskGap: Math.abs(best.c.askCents - t.askCents),
      absRemainingGapMs: Math.abs(best.c.remainingMs - t.remainingMs),
      absSpreadGap: Math.abs(best.c.spreadCents - t.spreadCents),
      unmatchedReason: null,
    });
  }

  // Restore treated order for stable reporting.
  const byId = new Map(pairs.map((p) => [p.treatedEpisodeId, p]));
  const ordered = input.treated.map(
    (t) =>
      byId.get(t.episodeId) ?? {
        treatedEpisodeId: t.episodeId,
        controlCandidateId: null,
        matched: false,
        score: null,
        absAskGap: null,
        absRemainingGapMs: null,
        absSpreadGap: null,
        unmatchedReason: "missing",
      },
  );

  return {
    pairs: ordered,
    nMatched: ordered.filter((p) => p.matched).length,
    nUnmatched: ordered.filter((p) => !p.matched).length,
    usedControlIds: used,
  };
}
