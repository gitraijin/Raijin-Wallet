import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useMotion } from '@/motion';
import { usePreferences } from '@/preferences/PreferencesContext';
import { mixHex, readableOn, useTheme } from '@/theme';

/**
 * The Raijin mascot: the little thunder god in pixels, on his cloud, with the
 * ring of drums he makes thunder with (Fujin Air has his brother with the bag
 * of winds). Drawn as rows of letters, one per pixel: P body, L light (drum
 * skin, belt), R drum rim, H horns, K dark, W glint and fangs, C cheeks,
 * S drumsticks, N cloud, Y lightning, O rim of a drum that was just hit.
 */
const COLS = 22;
const ROWS = 22;

const DRUM = ['.RR.', 'RLLR', 'RLLR', '.RR.'];
const DRUM_HIT = ['.OO.', 'OYYO', 'OYYO', '.OO.'];
/** Left to right; each is hit by the stick next to it. */
const DRUMS_AT: [x: number, y: number][] = [[0, 6], [4, 1], [9, 0], [14, 1], [18, 6]];
const RING = [
  '........R....R........',
  '........R....R........',
  '......................',
  '...R..............R...',
  '..R................R..',
];
const BODY = [
  '.......H......H.......',
  '.......HH....HH.......',
  '.......PPPPPPPP.......',
  '......PPPPPPPPPP......',
  '......PPPPPPPPPP......',
  '......PPPPPPPPPP......',
  '......PPPPPPPPPP......',
  '......PCCKKKKCCP......',
  '......PPPWPPWPPP......',
  '......LLKLLLLKLL......',
];
const EYES_OPEN = ['........KW..KW........', '........KK..KK........', '........KK..KK........'];
const EYES_SHUT = ['......................', '......................', '.......KKK..KKK.......'];
const LEFT_UP = ['.....S', '....S.', '....S.', '....P.', '.....P', '.....P'];
const LEFT_DOWN = ['......', '......', '......', '......', '......', '..S..P', '...SPP'];
const CLOUD = [
  '....NNNN......NNNN....',
  '..NNNNNNNNNNNNNNNNNN..',
  '.NNNNNNNNNNNNNNNNNNNN.',
  '..NNNNN.NNNNNNN.NNNN..',
];
const BOLTS_SIDES = [
  '....YY.........YY.....',
  '...YY.........YY......',
  '....Y..........Y......',
  '...Y..........Y.......',
];
const BOLT_MIDDLE = [
  '..........YY..........',
  '.........YY...........',
  '..........YY..........',
  '..........Y...........',
];

const mirrored = (rows: string[]) => rows.map((row) => [...row.padEnd(COLS, '.')].reverse().join(''));

type InkPath = { ink: string; d: string };

/** One path per color; neighbours in a row become one box, slightly taller so no seams show. */
function pathsOf(rows: string[], top: number, left = 0): InkPath[] {
  const paths = new Map<string, string>();
  rows.forEach((row, y) => {
    for (const run of row.matchAll(/([A-Z])\1*/g)) {
      const box = `M${left + run.index} ${top + y}h${run[0].length}v1.04h-${run[0].length}z`;
      paths.set(run[1], (paths.get(run[1]) ?? '') + box);
    }
  });
  return [...paths].map(([ink, d]) => ({ ink, d }));
}

const LAYERS = {
  drums: [...pathsOf(RING, 1), ...DRUMS_AT.flatMap(([x, y]) => pathsOf(DRUM, y, x))],
  body: pathsOf(BODY, 4),
  open: pathsOf(EYES_OPEN, 7),
  shut: pathsOf(EYES_SHUT, 7),
  leftUp: pathsOf(LEFT_UP, 5),
  leftDown: pathsOf(LEFT_DOWN, 5),
  rightUp: pathsOf(mirrored(LEFT_UP), 5),
  rightDown: pathsOf(mirrored(LEFT_DOWN), 5),
  cloud: pathsOf(CLOUD, 14),
  boltsSides: pathsOf(BOLTS_SIDES, 18),
  boltMiddle: pathsOf(BOLT_MIDDLE, 18),
};
const HITS = DRUMS_AT.map(([x, y]) => pathsOf(DRUM_HIT, y, x));

type Opacity = number | Animated.AnimatedInterpolation<number>;

function Layer({ paths, width, palette, opacity = 1 }: { paths: InkPath[]; width: number; palette: Record<string, string>; opacity?: Opacity }) {
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
      <Svg width={width} height={(width * ROWS) / COLS} viewBox={`0 0 ${COLS} ${ROWS}`}>
        {paths.map(({ ink, d }, i) => (
          <Path key={i} d={d} fill={palette[ink]} />
        ))}
      </Svg>
    </Animated.View>
  );
}

/** On between two points of a turn, without fading: pixel figures change in frames. */
const during = (v: Animated.Value, from: number, to: number) => {
  const e = 0.001;
  return from <= 0
    ? v.interpolate({ inputRange: [0, to - e, to, 1], outputRange: [1, 1, 0, 0] })
    : v.interpolate({ inputRange: [0, from - e, from, to - e, to, 1 + e], outputRange: [0, 0, 1, 1, 0, 0] });
};

/**
 * `running`: he drums, one arm after the other, and lightning comes out of
 * the cloud, for loading. `charge` (0 to 1), for pulling down: the drums
 * light up one after the other. His color is the chosen accent color, or the
 * theme's own while none is chosen, like the logo.
 */
export function Mascot({ width = 72, running = false, charge }: { width?: number; running?: boolean; charge?: Animated.AnimatedInterpolation<number> }) {
  const { colors } = useTheme();
  const motion = useMotion();
  const accent = colors.primary;
  const palette = useMemo(() => {
    // On a very dark accent (black) the face is drawn light instead.
    const night = readableOn(mixHex(accent, '#FFFFFF', 0.35)) === '#FFFFFF' && readableOn(mixHex(accent, '#FFFFFF', 0.6)) === '#FFFFFF';
    return {
      P: accent,
      L: mixHex(accent, '#FFFFFF', 0.6),
      R: mixHex(accent, night ? '#FFFFFF' : '#000000', 0.4),
      H: mixHex(accent, '#FFFFFF', 0.75),
      K: night ? '#F2F2F2' : mixHex(accent, '#000000', 0.86),
      W: night ? '#9A9A9A' : '#FFFFFF',
      C: mixHex(accent, '#FF7A9C', 0.75),
      S: '#C98A4B',
      N: mixHex(colors.textDim, colors.surface, 0.35),
      Y: '#FFE45C',
      O: '#F7931A',
    };
  }, [accent, colors.textDim, colors.surface]);

  const [beat] = useState(() => new Animated.Value(0));
  const [blink] = useState(() => new Animated.Value(0));
  const moving = running && motion;
  useEffect(() => {
    if (!moving) return;
    const turn = (v: Animated.Value, duration: number) =>
      Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
    beat.setValue(0);
    blink.setValue(0);
    const both = [turn(beat, 640), turn(blink, 2600)];
    both.forEach((a) => a.start());
    return () => both.forEach((a) => a.stop());
  }, [moving, beat, blink]);

  const px = width / COLS;
  const first = during(beat, 0, 0.5);
  const second = during(beat, 0.5, 1);
  const flashFirst = during(beat, 0, 0.28);
  const flashSecond = during(beat, 0.5, 0.78);
  const shut = during(blink, 0.9, 0.96);
  // The stick next to a drum hits it: left up + right down, then the other way round.
  const hit = (i: number): Opacity => {
    if (charge) {
      const at = (i + 1) / HITS.length;
      return charge.interpolate({ inputRange: [0, at - 0.02, at - 0.01, 1], outputRange: [0, 0, 1, 1] });
    }
    if (!moving) return 0;
    return i === 1 || i === 4 ? flashFirst : i === 0 || i === 3 ? flashSecond : during(beat, 0.28, 0.5);
  };
  const layer = { width, palette };
  return (
    <View
      style={{ width, height: px * ROWS }}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {moving ? (
        <>
          <Layer {...layer} paths={LAYERS.boltsSides} opacity={flashFirst} />
          <Layer {...layer} paths={LAYERS.boltMiddle} opacity={flashSecond} />
        </>
      ) : null}
      <Layer {...layer} paths={LAYERS.drums} />
      {charge || moving ? HITS.map((paths, i) => <Layer key={i} {...layer} paths={paths} opacity={hit(i)} />) : null}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          moving && {
            transform: [{ translateY: beat.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [px * 0.6, 0, px * 0.6, 0, px * 0.6] }) }],
          },
        ]}>
        <Layer {...layer} paths={LAYERS.body} />
        <Layer {...layer} paths={LAYERS.open} opacity={moving ? Animated.subtract(1, shut) : 1} />
        {moving ? (
          <>
            <Layer {...layer} paths={LAYERS.shut} opacity={shut} />
            <Layer {...layer} paths={LAYERS.leftUp} opacity={first} />
            <Layer {...layer} paths={LAYERS.rightDown} opacity={first} />
            <Layer {...layer} paths={LAYERS.leftDown} opacity={second} />
            <Layer {...layer} paths={LAYERS.rightUp} opacity={second} />
          </>
        ) : (
          <>
            <Layer {...layer} paths={LAYERS.leftUp} />
            <Layer {...layer} paths={LAYERS.rightUp} />
          </>
        )}
      </Animated.View>
      <Layer {...layer} paths={LAYERS.cloud} />
    </View>
  );
}

/** Loading a screen or list: the mascot drumming, or the system's spinner (mascot or animations off). */
export function Loading({ size = 72 }: { size?: number }) {
  const { colors } = useTheme();
  const { mascot } = usePreferences();
  const motion = useMotion();
  return (
    <View style={styles.loading} accessibilityRole="progressbar">
      {mascot && motion ? <Mascot width={size} running /> : <ActivityIndicator color={colors.accent} />}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', paddingVertical: 8 },
});
