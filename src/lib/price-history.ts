import { requestJson } from '@/lightning/http';

/** Time spans of the price chart. */
export const CHART_RANGES = ['day', 'week', 'month', 'year', 'max'] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

export type PricePoint = { time: number; price: number };

/** Kraken's candle length in minutes and how many of them a span shows (720 is the most it returns). */
const CANDLES: Record<ChartRange, { interval: number; count: number }> = {
  day: { interval: 15, count: 96 },
  week: { interval: 60, count: 168 },
  month: { interval: 240, count: 180 },
  year: { interval: 1440, count: 365 },
  max: { interval: 10080, count: 720 },
};

/** Currencies Kraken trades bitcoin in; the chart is in US dollars for all others. */
const KRAKEN_CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'];

export const HISTORY_FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; points: PricePoint[] }>();

export function chartCurrency(fiat: string): string {
  return KRAKEN_CURRENCIES.includes(fiat) ? fiat : 'USD';
}

/** Closing prices of 1 BTC, oldest first, from Kraken's public API. Kept for five minutes. */
export async function fetchPriceHistory(currency: string, range: ChartRange): Promise<PricePoint[]> {
  const key = `${currency}/${range}`;
  const known = cache.get(key);
  if (known && Date.now() - known.at < HISTORY_FRESH_MS) return known.points;

  const { interval, count } = CANDLES[range];
  // "result" holds the candles under Kraken's own pair name, next to "last" (a number).
  const data = await requestJson<{ result?: Record<string, unknown> }>(
    `https://api.kraken.com/0/public/OHLC?pair=XBT${currency}&interval=${interval}`,
  );
  const rows = Object.values(data.result ?? {}).find(Array.isArray) as [number, ...string[]][] | undefined;
  const points = (rows ?? [])
    .slice(-count)
    .map((row) => ({ time: Number(row[0]), price: Number(row[4]) }))
    .filter((p) => p.time > 0 && p.price > 0);
  if (points.length < 2) throw new Error('No price history');
  cache.set(key, { at: Date.now(), points });
  return points;
}
