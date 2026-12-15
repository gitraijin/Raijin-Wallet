import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { requestJson } from '@/lightning/http';

import { MEMPOOL_CURRENCIES, usePreferences } from './PreferencesContext';

const REFRESH_MS = 5 * 60_000;
const GOLD_REFRESH_MS = 30 * 60_000;
const MEMPOOL_PRICES_URL = 'https://mempool.space/api/v1/prices';
const BLOCKCHAIN_TICKER_URL = 'https://blockchain.info/ticker';
const COINGECKO_GOLD_URL = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=xau';
const KRAKEN_TICKER_URL = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD,PAXGUSD';
/** Grams in one troy ounce. */
export const GRAMS_PER_TROY_OUNCE = 31.1034768;

export type PriceSource = 'mempool.space' | 'blockchain.info';

type PriceState = {
  /** Price of 1 BTC per currency code, e.g. { EUR: 61234.5 }. */
  rates: Record<string, number> | null;
  source: PriceSource | null;
  updatedAt: Date | null;
};

export type GoldPrice = {
  /** Price of 1 BTC in troy ounces of gold. */
  ozPerBtc: number;
  source: 'coingecko.com' | 'kraken.com';
  updatedAt: Date;
};

type PriceValue = PriceState & { gold: GoldPrice | null };

const PriceContext = createContext<PriceValue>({ rates: null, source: null, updatedAt: null, gold: null });

/**
 * Bitcoin in troy ounces of gold: CoinGecko's XAU rate, or else Kraken's
 * BTC/USD divided by PAXG/USD (a token backed by one troy ounce each).
 */
export async function fetchGold(): Promise<GoldPrice> {
  try {
    const data = await requestJson<{ bitcoin?: { xau?: number } }>(COINGECKO_GOLD_URL);
    const oz = data.bitcoin?.xau;
    if (typeof oz === 'number' && oz > 0) return { ozPerBtc: oz, source: 'coingecko.com', updatedAt: new Date() };
  } catch {
    // fall through to Kraken
  }
  type Ticker = { result?: Record<string, { c?: [string, string] }> };
  const data = await requestJson<Ticker>(KRAKEN_TICKER_URL);
  const last = (key: string) => Number(Object.entries(data.result ?? {}).find(([k]) => k.includes(key))?.[1].c?.[0]);
  const btc = last('XBT');
  const paxg = last('PAXG');
  if (!(btc > 0) || !(paxg > 0)) throw new Error('No gold price');
  return { ozPerBtc: btc / paxg, source: 'kraken.com', updatedAt: new Date() };
}

async function fetchMempool(): Promise<Record<string, number>> {
  const data = await requestJson<Record<string, number>>(MEMPOOL_PRICES_URL);
  const rates: Record<string, number> = {};
  for (const [code, value] of Object.entries(data)) {
    if (code !== 'time' && typeof value === 'number' && value > 0) rates[code] = value;
  }
  return rates;
}

/** Prices for currencies mempool.space does not have (CNY, RUB, BRL, …). */
export async function fetchBlockchainTicker(): Promise<Record<string, number>> {
  const data = await requestJson<Record<string, { last?: number }>>(BLOCKCHAIN_TICKER_URL);
  const rates: Record<string, number> = {};
  for (const [code, value] of Object.entries(data)) {
    if (typeof value?.last === 'number' && value.last > 0) rates[code] = value.last;
  }
  return rates;
}

/**
 * Bitcoin price for the selected display currency: mempool.space for the
 * currencies it has, blockchain.info only for the others (asked only then). Refreshes every
 * few minutes while the app is in the foreground; does nothing when fiat is off.
 */
export function PriceProvider({ children }: { children: ReactNode }) {
  const { fiat, gold: goldUnit } = usePreferences();
  const [gold, setGold] = useState<GoldPrice | null>(null);
  const goldOn = goldUnit !== 'off';
  const fromMempool = MEMPOOL_CURRENCIES.includes(fiat);
  const [state, setState] = useState<PriceState>({ rates: null, source: null, updatedAt: null });
  const enabled = fiat !== 'off';

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let lastFetch = 0;

    const load = async () => {
      lastFetch = Date.now();
      const rates = await (fromMempool ? fetchMempool() : fetchBlockchainTicker()).catch(() => null);
      if (!cancelled && rates) setState({ rates, source: fromMempool ? 'mempool.space' : 'blockchain.info', updatedAt: new Date() });
    };

    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && Date.now() - lastFetch > REFRESH_MS) void load();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [enabled, fromMempool]);

  // Gold price only while the gold line is on; it moves slowly, so every 30 minutes is plenty.
  useEffect(() => {
    if (!goldOn) return;
    let cancelled = false;
    let lastFetch = 0;
    const load = async () => {
      lastFetch = Date.now();
      const next = await fetchGold().catch(() => null);
      if (!cancelled && next) setGold(next);
    };
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, GOLD_REFRESH_MS);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && Date.now() - lastFetch > GOLD_REFRESH_MS) void load();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [goldOn]);

  const value = useMemo(() => ({ ...state, gold: goldOn ? gold : null }), [state, gold, goldOn]);
  return <PriceContext.Provider value={value}>{children}</PriceContext.Provider>;
}

export function usePrice(): PriceValue {
  return useContext(PriceContext);
}
