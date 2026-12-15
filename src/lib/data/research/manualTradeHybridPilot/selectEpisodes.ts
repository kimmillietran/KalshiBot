import {
  MANUAL_TRADE_HYBRID_PILOT_WINDOW,
  type PositionEpisode,
} from "./types";

export type EpisodeSelectionBucket =
  | "simple_two_fill"
  | "multi_execution"
  | "reentry"
  | "settlement";

export function episodeOpenedInsidePilotWindow(
  openedAtMs: number,
  window: {
    startInclusiveUtc: string;
    endExclusiveUtc: string;
  } = MANUAL_TRADE_HYBRID_PILOT_WINDOW,
): boolean {
  const startMs = Date.parse(window.startInclusiveUtc);
  const endMs = Date.parse(window.endExclusiveUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error("Invalid pilot window bounds");
  }
  return openedAtMs >= startMs && openedAtMs < endMs;
}

/**
 * Deterministic selection of ≤ maxN episodes covering required buckets.
 * Enforces MANUAL_TRADE_HYBRID_PILOT_WINDOW on openedAtMs (UTC).
 * Stable order: bucket priority, then openedAtMs, then episodeId.
 * multi_execution covers partial exits / scale-ins/outs (>2 fills).
 */
export function selectPilotEpisodes(
  episodes: readonly PositionEpisode[],
  maxN = 20,
  window: {
    startInclusiveUtc: string;
    endExclusiveUtc: string;
  } = MANUAL_TRADE_HYBRID_PILOT_WINDOW,
): { selected: PositionEpisode[]; buckets: Record<string, EpisodeSelectionBucket> } {
  const inWindow = episodes.filter((ep) =>
    episodeOpenedInsidePilotWindow(ep.openedAtMs, window),
  );
  const classified = inWindow.map((ep) => ({
    ep,
    bucket: classifyBucket(ep),
  }));

  const priority: EpisodeSelectionBucket[] = [
    "settlement",
    "reentry",
    "multi_execution",
    "simple_two_fill",
  ];

  const selected: PositionEpisode[] = [];
  const buckets: Record<string, EpisodeSelectionBucket> = {};
  const used = new Set<string>();

  for (const bucket of priority) {
    const candidates = classified
      .filter((c) => c.bucket === bucket && !used.has(c.ep.episodeId))
      .sort(
        (a, b) =>
          a.ep.openedAtMs - b.ep.openedAtMs
          || a.ep.episodeId.localeCompare(b.ep.episodeId),
      );
    // Take up to 4 per bucket until maxN.
    for (const c of candidates.slice(0, 4)) {
      if (selected.length >= maxN) break;
      selected.push(c.ep);
      buckets[c.ep.episodeId] = bucket;
      used.add(c.ep.episodeId);
    }
  }

  // Fill remainder with earliest remaining for coverage breadth.
  if (selected.length < maxN) {
    const rest = classified
      .filter((c) => !used.has(c.ep.episodeId))
      .sort(
        (a, b) =>
          a.ep.openedAtMs - b.ep.openedAtMs
          || a.ep.episodeId.localeCompare(b.ep.episodeId),
      );
    for (const c of rest) {
      if (selected.length >= maxN) break;
      selected.push(c.ep);
      buckets[c.ep.episodeId] = c.bucket;
      used.add(c.ep.episodeId);
    }
  }

  selected.sort(
    (a, b) => a.openedAtMs - b.openedAtMs || a.episodeId.localeCompare(b.episodeId),
  );
  return { selected, buckets };
}

function classifyBucket(ep: PositionEpisode): EpisodeSelectionBucket {
  if (ep.flags.includes("settlement_close")) return "settlement";
  if (ep.flags.includes("reentry_after_flat_sibling")) return "reentry";
  if (ep.executions.length > 2 || ep.flags.includes("scale_in_out")) {
    return "multi_execution";
  }
  return "simple_two_fill";
}
