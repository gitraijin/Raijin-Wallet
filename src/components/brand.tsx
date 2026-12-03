import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, type TextStyle, View } from 'react-native';

import { BrandMark } from '@/components/BrandMark';
import { Mono } from '@/components/ui';
import { useT, type WordmarkEffect } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, useTheme } from '@/theme';

/** Blinking terminal cursor. */
export function Cursor({ color }: { color?: string }) {
  const { colors, uiStyle } = useTheme();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (uiStyle !== 'terminal') return;
    const id = setInterval(() => setVisible((v) => !v), 530);
    return () => clearInterval(id);
  }, [uiStyle]);
  // A terminal detail: the Fujin style has no cursor.
  if (uiStyle !== 'terminal') return null;
  return <Mono style={{ color: color ?? colors.primary, opacity: visible ? 1 : 0 }}>_</Mono>;
}

const DEFAULT_WORDS = ['RAIJIN', 'BITCOIN', 'WALLET'];
const GLYPHS = 'ϟ₿#$%&*<>/\\|=+@§';
/** How long each word stays: the first long, the others briefly. */
const FIRST_HOLD_MS = 14_000;
const HOLD_MS = 4_500;
const FRAME_MS = 85;
const FRAMES = 20;

type Char = { ch: string; settled: boolean };

const settled = (word: string): Char[] => [...word].map((ch) => ({ ch, settled: true }));
const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

/** One frame of the decode effect from `from` to `to` at progress 0..1. */
function scramble(from: string, to: string, progress: number): Char[] {
  const length = Math.round(from.length + (to.length - from.length) * progress);
  const resolved = Math.floor(progress * length);
  return Array.from({ length }, (_, i) =>
    i < resolved ? { ch: to[i] ?? ' ', settled: true } : { ch: glyph(), settled: false },
  );
}

/** Typewriter: deletes `from` letter by letter, then types `to` (frames 0..from+to). */
function typewriter(from: string, to: string, frame: number): Char[] {
  const word = frame <= from.length ? from.slice(0, from.length - frame) : to.slice(0, frame - from.length);
  return [...settled(word), { ch: '_', settled: false }];
}

/** Glitch: a few letters flicker into symbols; halfway the word is swapped. */
function glitch(from: string, to: string, frame: number, frames: number): Char[] {
  const word = frame < frames / 2 ? from : to;
  return [...word].map((ch) => (Math.random() < 0.35 ? { ch: glyph(), settled: false } : { ch, settled: true }));
}

/** Words for the name top left: the user's own (one or two) or RAIJIN · BITCOIN · WALLET. */
export function wordmarkWords(own: readonly string[]): string[] {
  const words = own.filter((w) => w.length > 0);
  return words.length > 0 ? words : DEFAULT_WORDS;
}

/**
 * The name that changes between its words with an effect: symbols that
 * decode into the next word (default), a typewriter, a glitch, or static
 * (all words side by side). Static when the system asks to reduce motion.
 */
export function AnimatedWordmark({
  style,
  words = DEFAULT_WORDS,
  effect = 'decode',
}: {
  style?: TextStyle;
  words?: string[];
  effect?: WordmarkEffect;
}) {
  const key = words.join(' ');
  // New words or effect: start over from the first word.
  return <Wordmark key={`${effect}:${key}`} style={style} words={key} effect={effect} />;
}

function Wordmark({ style, words: key, effect }: { style?: TextStyle; words: string; effect: WordmarkEffect }) {
  const { colors } = useTheme();
  const [chars, setChars] = useState<Char[]>(() => settled(effect === 'static' ? key : key.split(' ')[0]));

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let index = 0;
    const list = key.split(' ');
    if (effect === 'static' || list.length < 2) return;

    const run = async () => {
      if (await AccessibilityInfo.isReduceMotionEnabled().catch(() => false)) return;
      const next = () => {
        if (cancelled) return;
        const from = list[index];
        index = (index + 1) % list.length;
        const to = list[index];
        const frames = effect === 'typewriter' ? from.length + to.length + 1 : effect === 'glitch' ? 8 : FRAMES;
        const frameMs = effect === 'typewriter' ? 70 : FRAME_MS;
        let frame = 0;
        const step = () => {
          if (cancelled) return;
          frame += 1;
          if (frame >= frames) {
            setChars(settled(to));
            timer = setTimeout(next, index === 0 ? FIRST_HOLD_MS : HOLD_MS);
            return;
          }
          setChars(
            effect === 'typewriter'
              ? typewriter(from, to, frame)
              : effect === 'glitch'
                ? glitch(from, to, frame, frames)
                : scramble(from, to, frame / frames),
          );
          timer = setTimeout(step, frameMs);
        };
        step();
      };
      timer = setTimeout(next, FIRST_HOLD_MS);
    };
    void run();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, effect]);

  return (
    <Mono style={style} accessibilityLabel={key} accessibilityRole="header" numberOfLines={1}>
      {chars.map((c, i) => (
        <Mono key={i} style={[style, !c.settled && { color: colors.accent }]}>
          {c.ch}
        </Mono>
      ))}
    </Mono>
  );
}

/** Logo: [ϟ] mark, animated wordmark and a terminal-style tagline. */
export function Logo({ tagline = true }: { tagline?: boolean }) {
  const styles = useStyles();
  const t = useT();
  const { mark } = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <BrandMark size={56} color={mark} />
        <AnimatedWordmark style={styles.wordmark} />
      </View>
      {tagline ? (
        <Mono style={styles.tagline}>
          {t('brand.tagline')}
          <Cursor />
        </Mono>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: 8 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    wordmark: {
      fontFamily: fonts.bold,
      fontSize: 36,
      letterSpacing: 8,
      color: colors.primary,
    },
    tagline: { color: colors.textDim, fontSize: 12 },
  }),
);
