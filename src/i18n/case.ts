import type { Lang } from './index';

/**
 * Upper and lower case by app language. The engine's own functions follow the
 * phone's language at best, and Hermes ignores a locale argument.
 *
 * Turkish has two letters i (i/İ and ı/I). Names and short forms keep the
 * plain one: "BITCOIN", not "BİTCOİN".
 */
const PLAIN_I = new Set(
  'bitcoin lightning mint raijin raijinhub fujin wi fi wifi chain silent payjoin pin id gif ip mainnet signet testnet'.split(' '),
);

function turkish(text: string, change: (word: string) => string): string {
  return text.replace(/\p{L}+/gu, (word) => (PLAIN_I.has(word.toLowerCase()) ? word : change(word)));
}

export function upperCase(text: string, lang: Lang): string {
  if (lang === 'tr') return turkish(text, (w) => w.replace(/i/g, 'İ')).toUpperCase();
  // Greek capitals carry no accent: "Κλείσιμο" → "ΚΛΕΙΣΙΜΟ".
  if (lang === 'el') return text.normalize('NFD').replace(/\u0301/g, '').normalize('NFC').toUpperCase();
  return text.toUpperCase();
}

export function lowerCase(text: string, lang: Lang): string {
  if (lang === 'tr') return turkish(text, (w) => w.replace(/I/g, 'ı').replace(/İ/g, 'i')).toLowerCase();
  return text.toLowerCase();
}

/** First letter upper case, the rest as it is. Greek keeps its accent here. */
export function capitalize(text: string, lang: Lang): string {
  if (lang === 'tr' && text.startsWith('i')) {
    const word = text.match(/^\p{L}+/u)?.[0] ?? '';
    if (!PLAIN_I.has(word.toLowerCase())) return 'İ' + text.slice(1);
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}
