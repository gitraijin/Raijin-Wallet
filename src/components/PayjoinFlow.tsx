import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useMotion } from '@/motion';

import { Mono } from '@/components/ui';
import { useT } from '@/preferences/PreferencesContext';
import { useAmount } from '@/preferences/useAmount';
import { makeStyles, shape, space, useTheme } from '@/theme';

export type Flow = { yours: bigint; theirs: bigint; toReceiver: bigint; change: bigint; fee: bigint };

const H = 150;
/** Longer than any of the curves: dash length for the draw-in effect. */
const DASH = 260;
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * How a payjoin moved the money: your coins and the receiver's coin go into
 * one transaction (the node in the middle) and come out as the payment and
 * your change. The crossing lines are the point: from outside, inputs and
 * outputs no longer tell who paid whom.
 */
export function PayjoinFlow({ flow }: { flow: Flow }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const btc = useAmount();
  const [w, setW] = useState(0);
  const motion = useMotion();
  // 0 → 1: inputs flow in, 1 → 2: the transaction closes, 2 → 3: outputs flow out.
  const [t3] = useState(() => new Animated.Value(motion ? 0 : 3));
  useEffect(() => {
    if (!motion || w === 0) return;
    t3.setValue(0);
    Animated.timing(t3, { toValue: 3, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: false }).start();
  }, [motion, w, t3]);
  const inOffset = t3.interpolate({ inputRange: [0, 1], outputRange: [DASH, 0], extrapolate: 'clamp' });
  const outOffset = t3.interpolate({ inputRange: [2, 3], outputRange: [DASH, 0], extrapolate: 'clamp' });
  const nodeOpacity = t3.interpolate({ inputRange: [0.8, 1.6], outputRange: [0, 1], extrapolate: 'clamp' });
  const dash = { strokeDasharray: [DASH, DASH] };

  // Line ends: inputs at the top corners, outputs at the bottom corners.
  const x1 = w * 0.22;
  const x2 = w * 0.78;
  const cx = w / 2;
  const cy = H / 2;
  const r = 18;
  const curve = (fromX: number, fromY: number, toX: number, toY: number) =>
    `M ${fromX} ${fromY} C ${fromX} ${(fromY + toY) / 2}, ${toX} ${(fromY + toY) / 2}, ${toX} ${toY}`;
  const you = colors.primary;
  const them = colors.accent;

  return (
    <View style={styles.box} accessibilityLabel={t('pj.a11y', {
      yours: btc.format(flow.yours),
      theirs: btc.format(flow.theirs),
      receiver: btc.format(flow.toReceiver),
      change: btc.format(flow.change),
    })}>
      <View style={styles.row}>
        <Pill label={t('pj.you')} value={btc.format(flow.yours)} color={you} />
        <Pill label={t('pj.receiver')} value={btc.format(flow.theirs)} color={them} />
      </View>
      <View style={{ height: H }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? (
          <Svg width={w} height={H}>
            {/* in: you (left) and receiver (right) into the transaction */}
            <AnimatedPath d={curve(x1, 0, cx - r * 0.7, cy - r * 0.7)} stroke={you} strokeWidth={3} fill="none" strokeLinecap="round" {...dash} strokeDashoffset={inOffset} />
            <AnimatedPath d={curve(x2, 0, cx + r * 0.7, cy - r * 0.7)} stroke={them} strokeWidth={3} fill="none" strokeLinecap="round" {...dash} strokeDashoffset={inOffset} />
            {/* out: payment (left, receiver's color) and your change (right): the lines cross */}
            <AnimatedPath d={curve(cx - r * 0.7, cy + r * 0.7, x1, H)} stroke={them} strokeWidth={3} fill="none" strokeLinecap="round" {...dash} strokeDashoffset={outOffset} />
            <AnimatedPath d={curve(cx + r * 0.7, cy + r * 0.7, x2, H)} stroke={you} strokeWidth={3} fill="none" strokeLinecap="round" {...dash} strokeDashoffset={outOffset} />
            <AnimatedCircle cx={cx} cy={cy} r={r} fill={colors.surface} stroke={colors.success} strokeWidth={2} opacity={nodeOpacity} />
            <AnimatedPath
              opacity={nodeOpacity}
              d={`M ${cx - 7} ${cy} L ${cx - 2} ${cy + 5} L ${cx + 8} ${cy - 6}`}
              stroke={colors.success}
              strokeWidth={3}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        ) : null}
      </View>
      <View style={styles.row}>
        <Out label={t('pj.toReceiver')} value={btc.format(flow.toReceiver)} color={them} />
        <Out label={t('pj.change')} value={btc.format(flow.change)} color={you} />
      </View>
      <Mono style={styles.fee}>{t('pj.fee', { amount: btc.format(flow.fee) })}</Mono>
    </View>
  );
}

function Pill({ label, value, color }: { label: string; value: string; color: string }) {
  const styles = useStyles();
  return (
    <View style={styles.col}>
      <Mono style={styles.label}>{label}</Mono>
      <View style={[styles.pill, { borderColor: color }]}>
        <Mono style={[styles.pillText, { color }]} numberOfLines={1}>
          {value}
        </Mono>
      </View>
    </View>
  );
}

function Out({ label, value, color }: { label: string; value: string; color: string }) {
  const styles = useStyles();
  return (
    <View style={styles.col}>
      <Mono style={[styles.outValue, { color }]} numberOfLines={1}>
        {value}
      </Mono>
      <Mono style={styles.label}>{label}</Mono>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    box: {
      borderWidth: shape.soft ? 0 : 1,
      borderRadius: shape.radius,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: space.md,
      gap: space.xs,
    },
    row: { flexDirection: 'row', justifyContent: 'space-between' },
    col: { width: '44%', alignItems: 'center', gap: 4 },
    label: { fontSize: 11, color: colors.textDim, textAlign: 'center' },
    pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: space.sm, paddingVertical: 3 },
    pillText: { fontSize: 12 },
    outValue: { fontSize: 14, fontWeight: '700' },
    fee: { fontSize: 11, color: colors.textDim, textAlign: 'center', marginTop: space.xs },
  }),
);
