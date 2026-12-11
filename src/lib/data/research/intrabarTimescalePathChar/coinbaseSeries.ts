/**
 * Build completed 1m bars + per-second last mid from Coinbase sparse BBO JSONL.
 */

import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

import type { CoinbaseDaySeries, MinuteBar } from "./types";

type SparseCoinbaseQuote = {
  timestampMs: number;
  adapterTimestampMs?: number;
  exchangeTimestampMs?: number | null;
  mid: number;
  failClosed?: boolean;
  chainBreak?: boolean;
};

const MINUTE_MS = 60_000;

export async function buildCoinbaseDaySeries(input: {
  utcDayKey: string;
  jsonlPath: string;
}): Promise<CoinbaseDaySeries> {
  const midBySec = new Map<number, number>();
  const barMap = new Map<number, MinuteBar>();
  let minTimestampMs = Number.POSITIVE_INFINITY;
  let maxTimestampMs = Number.NEGATIVE_INFINITY;

  const rl = createInterface({
    input: createReadStream(input.jsonlPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    if (!line.trim()) continue;
    const q = JSON.parse(line) as SparseCoinbaseQuote;
    if (!Number.isFinite(q.timestampMs) || !Number.isFinite(q.mid)) continue;
    if (q.failClosed || q.chainBreak) continue;

    const ts = q.timestampMs;
    minTimestampMs = Math.min(minTimestampMs, ts);
    maxTimestampMs = Math.max(maxTimestampMs, ts);

    const sec = Math.floor(ts / 1000);
    midBySec.set(sec, q.mid);

    const openTimeMs = Math.floor(ts / MINUTE_MS) * MINUTE_MS;
    const existing = barMap.get(openTimeMs);
    if (!existing) {
      barMap.set(openTimeMs, {
        openTimeMs,
        closeTimeMs: openTimeMs + MINUTE_MS,
        open: q.mid,
        high: q.mid,
        low: q.mid,
        close: q.mid,
        volume: null,
      });
    } else {
      existing.high = Math.max(existing.high, q.mid);
      existing.low = Math.min(existing.low, q.mid);
      existing.close = q.mid;
    }
  }

  const rawBars = [...barMap.values()].sort((a, b) => a.openTimeMs - b.openTimeMs);
  // Forward-fill missing minutes so EMA warmup stays contiguous (carry last close).
  const bars: MinuteBar[] = [];
  if (rawBars.length > 0) {
    let t = rawBars[0]!.openTimeMs;
    const end = rawBars[rawBars.length - 1]!.openTimeMs;
    let i = 0;
    let last = rawBars[0]!;
    while (t <= end) {
      if (i < rawBars.length && rawBars[i]!.openTimeMs === t) {
        last = rawBars[i]!;
        bars.push(last);
        i += 1;
      } else {
        bars.push({
          openTimeMs: t,
          closeTimeMs: t + MINUTE_MS,
          open: last.close,
          high: last.close,
          low: last.close,
          close: last.close,
          volume: null,
        });
      }
      t += MINUTE_MS;
    }
  }

  return {
    utcDayKey: input.utcDayKey,
    midBySec,
    bars,
    minTimestampMs: Number.isFinite(minTimestampMs) ? minTimestampMs : 0,
    maxTimestampMs: Number.isFinite(maxTimestampMs) ? maxTimestampMs : 0,
  };
}
