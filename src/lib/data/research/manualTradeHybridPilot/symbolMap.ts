const MONTHS: Record<string, string> = {
  jan: "JAN",
  feb: "FEB",
  mar: "MAR",
  apr: "APR",
  may: "MAY",
  jun: "JUN",
  jul: "JUL",
  aug: "AUG",
  sep: "SEP",
  oct: "OCT",
  nov: "NOV",
  dec: "DEC",
};

/**
 * Map TradesViz BTC15M human symbols to Kalshi tickers.
 * Examples:
 *   BTC15M Dec 10, 2026 20:30 30 → KXBTC15M-26DEC102030-30
 *   BTC15M Nov 01, 2026 01:30 EST 30 → est_suffix (needs explicit handling)
 */
export function mapBtc15mSymbol(symbolRaw: string): {
  marketTicker: string | null;
  status: "mapped" | "unmapped" | "est_suffix" | "invalid";
} {
  const s = symbolRaw.trim();
  if (/EST/i.test(s)) {
    return { marketTicker: null, status: "est_suffix" };
  }
  const m = /^BTC15M\s+([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})\s+(\d{1,2}):(\d{2})\s+(\d{2})$/i.exec(
    s,
  );
  if (!m) {
    return { marketTicker: null, status: s.startsWith("BTC15M") ? "invalid" : "unmapped" };
  }
  const [, monRaw, day, year, hh, mm, strike] = m;
  const mon = MONTHS[monRaw.toLowerCase()];
  if (!mon) return { marketTicker: null, status: "invalid" };
  const yy = year.slice(2);
  const dd = day.padStart(2, "0");
  const hour = hh.padStart(2, "0");
  const marketTicker = `KXBTC15M-${yy}${mon}${dd}${hour}${mm}-${strike}`;
  return { marketTicker, status: "mapped" };
}
