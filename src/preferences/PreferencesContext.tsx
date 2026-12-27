import { useLocales } from 'expo-localization';
import * as SecureStore from '@/lib/secure-store';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Platform } from 'react-native';

import { isLang, type Lang, resolveLang, type Translate, translator } from '@/i18n';
import { capitalize, lowerCase, upperCase } from '@/i18n/case';
import { isPlain, useTheme } from '@/theme';
import { BITCOIN_UNITS, type BitcoinUnit } from '@/lib/format';
import { setTorForAll } from '@/lightning/http';

const PREFS_KEY = 'raijin.prefs.v1';

/** Currencies with a price from mempool.space. */
export const FIAT_CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'CNY', 'HKD', 'TWD', 'RUB', 'BRL', 'MXN'] as const;
/** Currencies mempool.space prices directly; the others come from blockchain.info. */
export const MEMPOOL_CURRENCIES: readonly string[] = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'];
export type FiatCurrency = (typeof FIAT_CURRENCIES)[number];

/** How the name top left on the home screen moves between its words. */
export type WordmarkEffect = 'decode' | 'typewriter' | 'glitch' | 'static';
export const WORDMARK_EFFECTS: WordmarkEffect[] = ['decode', 'typewriter', 'glitch', 'static'];
/** Longest word for the name top left. */
export const WORDMARK_MAX = 12;

const cleanWord = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, '').slice(0, WORDMARK_MAX) : '');

export type Preferences = {
  language: Lang | 'auto';
  unit: BitcoinUnit;
  fiat: FiatCurrency | 'off';
  /** Balances and amounts masked on the home screen. */
  hidden: boolean;
  /** Route all HTTP traffic (nodes, LNURL, prices) over Tor. Onion hosts always use Tor. */
  torAll: boolean;
  /** Animations: follow the system's "reduce motion" (auto), always, or never. */
  motion: 'auto' | 'on' | 'off';
  /** The drumming mascot while reloading and loading; off = the system's spinner. */
  mascot: boolean;
  /** Home screen shows only the balance; everything else is a gesture. */
  simple: boolean;
  /** CRT scanline overlay in dark themes. */
  scanlines: boolean;
  /** Vibration feedback on payments and confirmations. */
  haptics: boolean;
  /** Shaking the phone hides/shows amounts (or opens/closes the calculator when that is on). */
  shakeToHide: boolean;
  /** Calculator disguise: a button under the eye, and shaking opens it instead of masking amounts. */
  calculator: boolean;
  /** The calculator currently covers the wallet (kept across restarts). */
  calculatorOpen: boolean;
  /** Own name top left on the home screen: two words; both empty = RAIJIN · BITCOIN · WALLET. */
  wordmark: [string, string];
  wordmarkEffect: WordmarkEffect;
  /** Shape of QR code modules (new installs: dots). */
  qrStyle: 'square' | 'rounded' | 'dots';
  /** System notification when a payment arrives. */
  notifications: boolean;
  /** Block screenshots/recording and hide the app switcher preview. */
  screenProtection: boolean;
  /**
   * Payments up to this many sats need no PIN/biometrics (hold-to-confirm
   * only). 'always' = every payment asks, 'never' = no extra check.
   */
  pinLimit: 'always' | '1000' | '10000' | '100000' | 'never';
  /** Balance also in gold: troy ounces or kilograms (needs a gold price, see PriceContext). */
  gold: GoldUnit;
  /** Gold next to every fiat amount (payments, ecash, send, receive), not only on the home screen. */
  goldEverywhere: boolean;
  /** Transactions listed on the home screen (the rest is under "all"). */
  homeTxCount: HomeTxCount;
  /** Two-button rows whose buttons are swapped (e.g. send left, receive right). */
  homeSwap: HomeBlock[];
  /** Order of the movable blocks on the home screen (long press to rearrange). */
  homeOrder: HomeBlock[];
  /** Per wallet (node id): home screen parts that are hidden, e.g. when strangers pay into it. */
  homeHide: Record<string, HiddenPart[]>;
};

export type GoldUnit = 'off' | 'oz' | 'kg';
export const HOME_TX_COUNTS = [0, 3, 5, 10, 20] as const;
export type HomeTxCount = (typeof HOME_TX_COUNTS)[number];

/** Movable blocks of the home screen. */
export type HomeBlock = 'balance' | 'actions' | 'cashu' | 'node' | 'transactions';
export const HOME_BLOCKS: HomeBlock[] = ['balance', 'actions', 'cashu', 'node', 'transactions'];
/** Parts of the home screen a wallet can hide. */
export type HiddenPart = 'send' | 'cashu' | 'channels';
export const HIDDEN_PARTS: HiddenPart[] = ['send', 'cashu', 'channels'];

/** Keeps known blocks once each and appends blocks a newer version added. */
function cleanOrder(v: unknown): HomeBlock[] | null {
  if (!Array.isArray(v)) return null;
  const known = v.filter((b, i): b is HomeBlock => HOME_BLOCKS.includes(b as HomeBlock) && v.indexOf(b) === i);
  return [...known, ...HOME_BLOCKS.filter((b) => !known.includes(b))];
}

function cleanHide(v: unknown): Record<string, HiddenPart[]> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, HiddenPart[]> = {};
  for (const [id, parts] of Object.entries(v as Record<string, unknown>)) {
    if (!Array.isArray(parts)) continue;
    const clean = HIDDEN_PARTS.filter((p) => parts.includes(p));
    if (clean.length) out[id] = clean;
  }
  return out;
}

type PreferencesContextValue = Preferences & {
  loaded: boolean;
  /** Language actually in use (resolved from 'auto'). */
  lang: Lang;
  t: Translate;
  update: (patch: Partial<Preferences>) => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function isFiat(value: unknown): value is FiatCurrency {
  return typeof value === 'string' && (FIAT_CURRENCIES as readonly string[]).includes(value);
}

/** Keeps only valid fields from whatever was stored. */
function sanitize(raw: unknown, fallback: Preferences): Preferences {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    language: v.language === 'auto' || isLang(v.language) ? v.language : fallback.language,
    unit: BITCOIN_UNITS.includes(v.unit as BitcoinUnit) ? (v.unit as BitcoinUnit) : fallback.unit,
    fiat: v.fiat === 'off' || isFiat(v.fiat) ? v.fiat : fallback.fiat,
    hidden: typeof v.hidden === 'boolean' ? v.hidden : fallback.hidden,
    torAll: typeof v.torAll === 'boolean' ? v.torAll : fallback.torAll,
    motion: v.motion === 'on' || v.motion === 'off' || v.motion === 'auto' ? v.motion : fallback.motion,
    mascot: typeof v.mascot === 'boolean' ? v.mascot : fallback.mascot,
    simple: typeof v.simple === 'boolean' ? v.simple : fallback.simple,
    scanlines: typeof v.scanlines === 'boolean' ? v.scanlines : fallback.scanlines,
    haptics: typeof v.haptics === 'boolean' ? v.haptics : fallback.haptics,
    shakeToHide: typeof v.shakeToHide === 'boolean' ? v.shakeToHide : fallback.shakeToHide,
    // 0.3.1 stored hideMode: 'calculator' for the same option.
    calculator:
      typeof v.calculator === 'boolean' ? v.calculator : v.hideMode === 'calculator' ? true : fallback.calculator,
    calculatorOpen: typeof v.calculatorOpen === 'boolean' ? v.calculatorOpen : fallback.calculatorOpen,
    wordmark: Array.isArray(v.wordmark) ? [cleanWord(v.wordmark[0]), cleanWord(v.wordmark[1])] : fallback.wordmark,
    wordmarkEffect: WORDMARK_EFFECTS.includes(v.wordmarkEffect as WordmarkEffect)
      ? (v.wordmarkEffect as WordmarkEffect)
      : fallback.wordmarkEffect,
    qrStyle: v.qrStyle === 'square' || v.qrStyle === 'rounded' || v.qrStyle === 'dots' ? v.qrStyle : fallback.qrStyle,
    notifications: typeof v.notifications === 'boolean' ? v.notifications : fallback.notifications,
    screenProtection: typeof v.screenProtection === 'boolean' ? v.screenProtection : fallback.screenProtection,
    pinLimit: (['always', '1000', '10000', '100000', 'never'] as const).includes(v.pinLimit as Preferences['pinLimit'])
      ? (v.pinLimit as Preferences['pinLimit'])
      : fallback.pinLimit,
    goldEverywhere: typeof v.goldEverywhere === 'boolean' ? v.goldEverywhere : fallback.goldEverywhere,
    homeTxCount: (HOME_TX_COUNTS as readonly unknown[]).includes(v.homeTxCount)
      ? (v.homeTxCount as HomeTxCount)
      : fallback.homeTxCount,
    gold: v.gold === 'oz' || v.gold === 'kg' || v.gold === 'off' ? v.gold : fallback.gold,
    homeOrder: cleanOrder(v.homeOrder) ?? fallback.homeOrder,
    homeSwap: Array.isArray(v.homeSwap)
      ? HOME_BLOCKS.filter((b) => (v.homeSwap as unknown[]).includes(b))
      : fallback.homeSwap,
    homeHide: cleanHide(v.homeHide) ?? fallback.homeHide,
  };
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { uiStyle } = useTheme();
  const locales = useLocales();
  const device = locales[0];
  const [prefs, setPrefs] = useState<Preferences | null>(null);

  useEffect(() => {
    const defaults: Preferences = {
      language: 'auto',
      unit: 'sat',
      fiat: isFiat(device?.currencyCode) ? device.currencyCode : 'USD',
      hidden: false,
      torAll: false,
      motion: 'auto',
      mascot: true,
      simple: false,
      scanlines: false,
      haptics: true,
      shakeToHide: true,
      calculator: false,
      calculatorOpen: false,
      wordmark: ['', ''],
      wordmarkEffect: 'decode',
      qrStyle: 'dots',
      notifications: true,
      screenProtection: true,
      pinLimit: '10000',
      gold: 'off',
      goldEverywhere: false,
      homeTxCount: 20,
      homeOrder: HOME_BLOCKS,
      homeSwap: [],
      homeHide: {},
    };
    // The network routing must be set before anything connects, so it is
    // applied here rather than in an effect (child effects run first).
    const apply = (next: Preferences) => {
      setTorForAll(next.torAll);
      setPrefs(next);
    };
    SecureStore.getItemAsync(PREFS_KEY)
      .then((saved) => apply(sanitize(saved ? JSON.parse(saved) : null, defaults)))
      .catch(() => apply(defaults));
    // Defaults only matter on first read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = useCallback((patch: Partial<Preferences>) => {
    setPrefs((current) => {
      if (!current) return current;
      const next = sanitize({ ...current, ...patch }, current);
      setTorForAll(next.torAll);
      SecureStore.setItemAsync(PREFS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const deviceLanguage = device?.languageCode ?? null;
  const value = useMemo<PreferencesContextValue>(() => {
    const current: Preferences = prefs ?? {
      language: 'auto',
      unit: 'sat',
      fiat: 'off',
      hidden: false,
      torAll: false,
      motion: 'auto',
      mascot: true,
      simple: false,
      scanlines: false,
      haptics: true,
      shakeToHide: true,
      calculator: false,
      calculatorOpen: false,
      wordmark: ['', ''],
      wordmarkEffect: 'decode',
      qrStyle: 'dots',
      notifications: true,
      screenProtection: true,
      pinLimit: '10000',
      gold: 'off',
      goldEverywhere: false,
      homeTxCount: 20,
      homeOrder: HOME_BLOCKS,
      homeSwap: [],
      homeHide: {},
    };
    const lang = resolveLang(current.language, deviceLanguage);
    // Fujin style: plain sentences instead of the terminal "> " texts.
    return { ...current, loaded: prefs !== null, lang, t: translator(lang, isPlain(uiStyle)), update };
  }, [prefs, deviceLanguage, update, uiStyle]);

  // Desktop app: the page language picks the right Korean, Japanese and Chinese letters.
  useEffect(() => {
    if (Platform.OS === 'web') document.documentElement.lang = value.lang === 'zh' ? 'zh-Hans' : value.lang;
  }, [value.lang]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside <PreferencesProvider>');
  return ctx;
}

/** Upper and lower case by the rules of the app language. */
export function useCase() {
  const { lang } = usePreferences();
  return {
    upper: (text: string) => upperCase(text, lang),
    lower: (text: string) => lowerCase(text, lang),
    cap: (text: string) => capitalize(text, lang),
  };
}

/** Shortcut for components that only need translations. */
export function useT(): Translate {
  return usePreferences().t;
}
