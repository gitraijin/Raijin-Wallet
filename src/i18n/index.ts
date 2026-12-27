import { capitalize } from './case';
import { cs } from './cs';
import { de } from './de';
import { dePlain } from './de-plain';
import { el } from './el';
import { type Dict, en, type TKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { hi } from './hi';
import { hr } from './hr';
import { id } from './id';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { sv } from './sv';
import { tr } from './tr';
import { uk } from './uk';
import { vi } from './vi';
import { zh } from './zh';

export type { TKey } from './en';

export type Lang =
  | 'en'
  | 'de'
  | 'es'
  | 'fr'
  | 'it'
  | 'pt'
  | 'nl'
  | 'sv'
  | 'pl'
  | 'cs'
  | 'hr'
  | 'ru'
  | 'uk'
  | 'el'
  | 'tr'
  | 'id'
  | 'vi'
  | 'ja'
  | 'ko'
  | 'zh'
  | 'hi';

/** Languages in picker order, each named in its own language. */
export const LANGUAGES: { code: Lang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'sv', name: 'Svenska' },
  { code: 'pl', name: 'Polski' },
  { code: 'cs', name: 'Čeština' },
  { code: 'hr', name: 'Hrvatski' },
  { code: 'ru', name: 'Русский' },
  { code: 'uk', name: 'Українська' },
  { code: 'el', name: 'Ελληνικά' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh', name: '简体中文' },
  { code: 'hi', name: 'हिन्दी' },
];

const dictionaries: Record<Lang, Dict> = {
  en,
  de,
  es,
  fr,
  it,
  pt,
  nl,
  sv,
  pl,
  cs,
  hr,
  ru,
  uk,
  el,
  tr,
  id,
  vi,
  ja,
  ko,
  zh,
  hi,
};

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && value in dictionaries;
}

/** Device language if supported, otherwise English. */
export function resolveLang(preference: Lang | 'auto', deviceLanguage: string | null): Lang {
  if (preference !== 'auto') return preference;
  // Older Android versions still call Indonesian 'in'.
  const device = deviceLanguage === 'in' ? 'id' : deviceLanguage;
  return isLang(device) ? device : 'en';
}

export type TParams = Record<string, string | number>;
export type Translate = (key: TKey, params?: TParams) => string;

/** Abbreviations in the texts: the word after them stays lower case. */
const COMMON_ABBREVIATIONS = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|approx|ca|bzw|z\. ?b|d\. ?h|u\. ?a)$/i;
const ABBREVIATIONS: Partial<Record<Lang, RegExp>> = {
  nl: /(?:^|[\s(])(?:bijv|max|gem|eff|t\.o\.v)$/i,
  sv: /(?:^|[\s(])(?:t\.ex|max)$/i,
  pl: /(?:^|[\s(])(?:np|maks|śr|rzecz|\d+)$/i,
  cs: /(?:^|[\s(])(?:např|max|prům|skut|\d+)$/i,
  hr: /(?:^|[\s(])(?:npr|najv|prosj|\d+)$/i,
  uk: /(?:^|[\s(])(?:напр|макс|сер|факт)$/i,
  el: /(?:^|[\s(])(?:π\.χ|μέγ|πραγμ)$/i,
  tr: /(?:^|[\s(])(?:örn|ort|vb|\d+)$/i,
  id: /(?:^|[\s(])(?:mis|maks)$/i,
};

/**
 * Fujin style: turns Raijin's terminal texts into plain sentences.
 * "> no channels yet.\n> open one …" → "No channels yet. Open one …",
 * "[+] your node" → "• Your node", "a // b" → "a · b".
 */
export function plainText(text: string, lang: Lang): string {
  const cap = (s: string) => capitalize(s, lang);
  const abbreviation = ABBREVIATIONS[lang] ?? COMMON_ABBREVIATIONS;
  const lines = text
    .split('\n')
    .map((line) =>
      line
        .replace(/^> ?/, '')
        .replace(/^\[\+\] /, '• ')
        .replace(/^\/\/ /, '')
        .replace(/ \/\/ /g, ' · ')
        .trim(),
    )
    .filter(Boolean);
  // Sentences inside a line start with a capital too ("… undone. Check the address.").
  // Not after abbreviations ("e.g. foo", "z. b. …").
  const sentences = (l: string) =>
    l.replace(/([.!?]) (\p{Ll}\p{L}*)/gu, (m: string, p: string, word: string, at: number) =>
      p === '.' && abbreviation.test(l.slice(Math.max(0, at - 8), at)) ? m : `${p} ${cap(word)}`,
    );
  return lines.map((l) => sentences(l.startsWith('• ') ? '• ' + cap(l.slice(2)) : cap(l))).join(' ');
}

export function translator(lang: Lang, plain = false): Translate {
  const dict = dictionaries[lang];
  return (key, params) => {
    const raw = dict[key] ?? en[key];
    // German terminal texts are all lower case: the Fujin style uses properly cased ones.
    const text = plain ? ((lang === 'de' ? dePlain[key] : undefined) ?? plainText(raw, dict[key] ? lang : 'en')) : raw;
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  };
}
