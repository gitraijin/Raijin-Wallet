import { useEffect, useState } from 'react';
import { type GestureResponderEvent, PanResponder, type PanResponderInstance, StyleSheet, View } from 'react-native';

import { useHaptics } from '@/motion';
import { makeStyles, useTheme } from '@/theme';

const THUMB = 26;

type SliderConfig = {
  max: number;
  curve: 'linear' | 'square';
  round: (value: number) => number;
  onChange: (value: number) => void;
  tick: () => void;
};

/** Touch handling outside the component, so nothing is read from refs during render. */
class SliderGesture {
  readonly responder: PanResponderInstance;
  private width = 1;
  private startX = 0;
  private last = -1;
  private config: SliderConfig | null = null;

  constructor() {
    this.responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e: GestureResponderEvent) => {
        this.startX = e.nativeEvent.locationX;
        this.set(this.startX);
      },
      onPanResponderMove: (_, g) => this.set(this.startX + g.dx),
    });
  }

  configure(config: SliderConfig) {
    this.config = config;
  }

  setWidth(width: number) {
    this.width = Math.max(1, width - THUMB);
  }

  private set(x: number) {
    const c = this.config;
    if (!c) return;
    const p = Math.max(0, Math.min(1, (x - THUMB / 2) / this.width));
    const value = c.round(c.curve === 'square' ? c.max * p * p : c.max * p);
    if (value === this.last) return;
    this.last = value;
    c.tick();
    c.onChange(value);
  }
}

/**
 * Horizontal slider. With curve "square" the left half covers the low values
 * finely (fee rates: most sit below a few hundred ppm). `mark` shows a
 * suggested value as a small tick on the track.
 */
export function Slider({
  value,
  max,
  onChange,
  curve = 'linear',
  round = Math.round,
  mark,
  disabled = false,
  label,
}: {
  value: number;
  max: number;
  onChange: (value: number) => void;
  curve?: 'linear' | 'square';
  round?: (value: number) => number;
  mark?: number | null;
  disabled?: boolean;
  label: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const haptic = useHaptics();
  const [gesture] = useState(() => new SliderGesture());
  const [width, setWidth] = useState(0);

  useEffect(() => {
    gesture.configure({ max, curve, round, onChange, tick: () => haptic('tap') });
  }, [gesture, max, curve, round, onChange, haptic]);

  const position = (v: number) => {
    const p = Math.max(0, Math.min(1, v / max));
    return (curve === 'square' ? Math.sqrt(p) : p) * Math.max(0, width - THUMB);
  };
  const x = position(value);

  return (
    <View
      style={[styles.box, disabled && styles.disabled]}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
        gesture.setWidth(e.nativeEvent.layout.width);
      }}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: value }}
      onAccessibilityAction={(e) => {
        const step = Math.max(1, round(max / 100));
        if (e.nativeEvent.actionName === 'increment') onChange(Math.min(max, round(value + step)));
        if (e.nativeEvent.actionName === 'decrement') onChange(Math.max(0, round(value - step)));
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      {...(disabled ? {} : gesture.responder.panHandlers)}>
      <View style={styles.track} pointerEvents="none">
        <View style={[styles.fill, { width: x + THUMB / 2, backgroundColor: colors.primary }]} />
      </View>
      {mark !== null && mark !== undefined && width > 0 ? (
        <View pointerEvents="none" style={[styles.mark, { left: position(mark) + THUMB / 2 - 1, backgroundColor: colors.accent }]} />
      ) : null}
      {width > 0 ? (
        <View pointerEvents="none" style={[styles.thumb, { left: x, borderColor: colors.primary }]} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    box: { height: 40, justifyContent: 'center' },
    disabled: { opacity: 0.4 },
    track: {
      height: 6,
      borderRadius: 3,
      marginHorizontal: THUMB / 2,
      backgroundColor: colors.border,
      overflow: 'hidden',
    },
    fill: { height: '100%', marginLeft: -THUMB / 2 },
    mark: { position: 'absolute', width: 3, height: 18, borderRadius: 2, top: 11 },
    thumb: {
      position: 'absolute',
      top: 7,
      width: THUMB,
      height: THUMB,
      borderRadius: THUMB / 2,
      borderWidth: 3,
      backgroundColor: colors.bg,
    },
  }),
);
