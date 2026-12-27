import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, type GestureResponderEvent, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { Mono } from '@/components/ui';
import {
  CHART_RANGES,
  chartCurrency,
  type ChartRange,
  fetchPriceHistory,
  HISTORY_FRESH_MS,
  type PricePoint,
} from '@/lib/price-history';
import { useCase, usePreferences } from '@/preferences/PreferencesContext';
import { fonts, isPlain, makeStyles, shape, space, useTheme } from '@/theme';

/** Room above and below the line, so its stroke is not cut off. */
const PAD = 6;

type Loaded = { key: string; points: PricePoint[] | null };

/**
 * Bitcoin price over time: current price, change, line and the span to show.
 * Touching the line shows price and time of that moment. In the card a second
 * tap calls `onExpand`; full screen (`full`) the finger can slide along the line.
 */
export function PriceChart({
  full = false,
  initialRange = 'day',
  onExpand,
  onLongPress,
}: {
  full?: boolean;
  initialRange?: ChartRange;
  onExpand?: (range: ChartRange) => void;
  onLongPress?: () => void;
}) {
  const styles = useStyles();
  const { colors, uiStyle } = useTheme();
  const plain = isPlain(uiStyle);
  const { t, fiat, lang } = usePreferences();
  const { upper } = useCase();
  const [range, setRange] = useState<ChartRange>(initialRange);
  const [size, setSize] = useState({ width: 0, height: 0 });
  /** Touched moment (unix seconds), or null. A time, not an index: a refresh shifts the points. */
  const [marked, setMarked] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const currency = chartCurrency(fiat);
  const key = `${currency}/${range}`;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const points = await fetchPriceHistory(currency, range).catch(() => null);
      if (cancelled) return;
      // A failed refresh keeps the line that is already there.
      setLoaded((old) => (points === null && old?.key === key && old.points ? old : { key, points }));
    };
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, HISTORY_FRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [currency, range, key, attempt]);

  const current = loaded?.key === key ? loaded : null;
  const points = current?.points ?? null;
  const money = (value: number) => {
    try {
      return new Intl.NumberFormat(lang, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
    } catch {
      return `${Math.round(value)} ${currency}`;
    }
  };

  const percent = (value: number) => {
    const digits = value >= 1000 ? 0 : 2;
    return value.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };

  const first = points?.[0].price ?? 0;
  const last = points?.[points.length - 1].price ?? 0;
  const change = first > 0 ? ((last - first) / first) * 100 : 0;
  const prices = points?.map((p) => p.price) ?? [];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const point = points && marked !== null ? nearest(points, marked) : null;
  const when = point
    ? new Date(point.time * 1000).toLocaleString(lang, {
        dateStyle: 'medium',
        // Daily and weekly candles have no meaningful time of day.
        ...(range === 'year' || range === 'max' ? { timeZone: 'UTC' } : { timeStyle: 'short' }),
      })
    : null;
  const mark = (x: number) => {
    if (!points || size.width <= 0) return;
    const start = points[0].time;
    const ratio = Math.min(1, Math.max(0, x / size.width));
    setMarked(nearest(points, start + ratio * (points[points.length - 1].time - start)).time);
  };
  const tap = (e: GestureResponderEvent) => {
    if (!points) return;
    if (point && onExpand) {
      setMarked(null);
      onExpand(range);
    } else {
      mark(touchX(e));
    }
  };
  const line = points && size.width > 0 ? linePath(points, low, high, size.width, size.height) : null;

  const place = (p: PricePoint) => position(p, points ?? [p], low, high, size.width, size.height);
  const drawing = line ? (
    <Svg width={size.width} height={size.height} pointerEvents="none">
      <Defs>
        <LinearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.primary} stopOpacity={0.3} />
          <Stop offset="1" stopColor={colors.primary} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={`${line} L${size.width} ${size.height} L0 ${size.height} Z`} fill="url(#priceFill)" />
      <Path d={line} fill="none" stroke={colors.primary} strokeWidth={2} strokeLinejoin="round" />
      {point ? (
        <>
          <Line
            x1={place(point).x}
            x2={place(point).x}
            y1={0}
            y2={size.height}
            stroke={colors.textDim}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          <Circle cx={place(point).x} cy={place(point).y} r={4.5} fill={colors.primary} stroke={colors.surface} strokeWidth={2} />
        </>
      ) : null}
    </Svg>
  ) : null;

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Mono style={[styles.price, full && styles.priceFull]} numberOfLines={1}>
          {points ? money(point?.price ?? last) : '—'}
        </Mono>
        {when ? (
          <Mono style={styles.when} numberOfLines={1}>
            {when}
          </Mono>
        ) : points ? (
          <Mono style={[styles.change, { color: change < 0 ? colors.danger : colors.success }]}>
            {`${change < 0 ? '▼' : '▲'} ${percent(Math.abs(change))} %`}
          </Mono>
        ) : null}
      </View>

      <View
        style={styles.chart}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
        }}>
        {line ? (
          full ? (
            // Follows the finger, also while it slides.
            <View
              style={[StyleSheet.absoluteFill, styles.slide]}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => mark(touchX(e))}
              onResponderMove={(e) => mark(touchX(e))}
              onResponderRelease={(e) => mark(touchX(e))}>
              {drawing}
            </View>
          ) : (
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={tap}
              onLongPress={onLongPress}
              delayLongPress={500}
              accessibilityRole="button"
              accessibilityLabel={t('chart.full')}
              // A screen reader cannot aim at a point: it opens the full screen at once.
              accessibilityActions={[{ name: 'activate' }]}
              onAccessibilityAction={() => onExpand?.(range)}>
              {drawing}
            </Pressable>
          )
        ) : current ? (
          <Pressable
            onPress={() => {
              setLoaded(null);
              setAttempt((n) => n + 1);
            }}
            onLongPress={onLongPress}
            hitSlop={8}
            accessibilityRole="button">
            <Mono style={styles.missing}>{`${t('settings.priceMissing')} ↻`}</Mono>
          </Pressable>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>

      <Mono style={styles.bounds} numberOfLines={1}>
        {points ? `↓ ${money(low)}   ↑ ${money(high)}` : ' '}
      </Mono>

      <View style={styles.ranges}>
        {CHART_RANGES.map((r) => {
          const label = t(`chart.${r}`);
          const on = r === range;
          return (
            <Pressable
              key={r}
              onPress={() => {
                setRange(r);
                setMarked(null);
              }}
              onLongPress={onLongPress}
              delayLongPress={500}
              hitSlop={{ top: 8, bottom: 8 }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.range, on && styles.rangeOn]}>
              <Mono style={[styles.rangeText, on && styles.rangeTextOn]}>{plain ? label : upper(label)}</Mono>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Where a point sits in the box: time left to right, highest price on top. */
function position(p: PricePoint, points: PricePoint[], low: number, high: number, width: number, height: number) {
  const start = points[0].time;
  const span = points[points.length - 1].time - start || 1;
  return {
    x: ((p.time - start) / span) * width,
    y: PAD + (1 - (p.price - low) / (high - low || 1)) * (height - 2 * PAD),
  };
}

/** SVG path through all points. */
function linePath(points: PricePoint[], low: number, high: number, width: number, height: number): string {
  return points
    .map((p, i) => {
      const { x, y } = position(p, points, low, high, width, height);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

function nearest(points: PricePoint[], time: number): PricePoint {
  return points.reduce((best, p) => (Math.abs(p.time - time) < Math.abs(best.time - time) ? p : best));
}

/** Touch position inside the chart; a mouse click on the web only has offsetX. */
function touchX(e: GestureResponderEvent): number {
  const native = e.nativeEvent as { locationX?: number; offsetX?: number };
  return native.locationX ?? native.offsetX ?? 0;
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    root: { flexGrow: 1, gap: space.sm },
    head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
    price: { fontFamily: fonts.bold, fontSize: 22, color: colors.primary, flexShrink: 1 },
    priceFull: { fontSize: 32 },
    when: { fontSize: 12, color: colors.text, flexShrink: 0 },
    change: { fontFamily: fonts.medium, fontSize: 13 },
    chart: { flexGrow: 1, minHeight: 96, justifyContent: 'center', alignItems: 'center' },
    // touchAction: on the web the browser would take a sideways drag for scrolling or "back".
    slide: { touchAction: 'none' } as ViewStyle,
    missing: { fontSize: 12, color: colors.textDim, textAlign: 'center' },
    bounds: { fontSize: 11, color: colors.textDim },
    ranges: { flexDirection: 'row', gap: space.xs },
    range: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: shape.radius },
    rangeOn: { backgroundColor: colors.border },
    rangeText: { fontFamily: fonts.medium, fontSize: 12, color: colors.textDim },
    rangeTextOn: { color: colors.text },
  }),
);
