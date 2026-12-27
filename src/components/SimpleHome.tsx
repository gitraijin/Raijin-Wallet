import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { Mono } from '@/components/ui';
import { useHaptics, useMotion } from '@/motion';
import { useCase, usePreferences } from '@/preferences/PreferencesContext';
import { MASK, useAmount } from '@/preferences/useAmount';
import { fonts, isPlain, makeStyles, space, useTheme } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

import { SimpleGestures, type SwipeDirection } from './gestures';
import { TransactionSheet } from './TransactionSheet';

/** How long the hints at the edges stay after a touch. */
const HINT_MS = 4000;

/**
 * Simple mode of the home screen: only the balance, everything else is a
 * gesture. Up: transactions, down: receive, left: send, right: menu; tap:
 * unit, double tap: hide amounts, hold: price chart.
 */
export function SimpleHome({ showSend, onMenu }: { showSend: boolean; onMenu: () => void }) {
  const styles = useStyles();
  const { colors, uiStyle } = useTheme();
  const plain = isPlain(uiStyle);
  const { t, unit, hidden, fiat: currency, update } = usePreferences();
  const { cap, lower } = useCase();
  const amount = useAmount();
  const motion = useMotion();
  const haptic = useHaptics();
  const { balanceSats, backend } = useWallet();
  const [armed, setArmed] = useState<SwipeDirection | null>(null);
  const [sheet, setSheet] = useState(false);
  const [touches, setTouches] = useState(0);
  const [hints, setHints] = useState(true);
  const [reader, setReader] = useState(false);
  const [ctl] = useState(() => new SimpleGestures(setArmed));
  const network = backend?.info.network ?? null;
  const fiat = amount.fiat(balanceSats);

  const go = useCallback(
    (direction: SwipeDirection) => {
      if (direction === 'up') setSheet(true);
      else if (direction === 'down') router.push('/receive');
      else if (direction === 'left') router.push('/send');
      else onMenu();
    },
    [onMenu],
  );

  useEffect(() => {
    ctl.configure({
      directions: showSend ? ['up', 'down', 'left', 'right'] : ['up', 'down', 'right'],
      onSwipe: go,
      onTap: () => update({ unit: unit === 'btc' ? 'sat' : unit === 'sat' ? 'satDot' : 'btc' }),
      onDoubleTap: () => {
        haptic('tap');
        update({ hidden: !hidden });
      },
      onHold: () => {
        // Without a currency there are no price requests.
        if (currency !== 'off') router.push('/chart');
      },
      onTouch: () => {
        setHints(true);
        setTouches((n) => n + 1);
      },
      haptic,
      motion,
    });
  }, [ctl, showSend, go, update, unit, hidden, currency, haptic, motion]);
  useEffect(() => () => ctl.dispose(), [ctl]);

  useEffect(() => {
    const timer = setTimeout(() => setHints(false), HINT_MS);
    return () => clearTimeout(timer);
  }, [touches]);

  // With a screen reader the hints stay: they are the buttons then.
  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReader, () => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);

  const visible = hints || reader;
  const hint = (direction: SwipeDirection, raw: string) => {
    // Section titles start with "// " in the terminal style.
    const text = raw.replace(/^\/\/ /, '');
    const on = armed === direction;
    const label = plain ? cap(text) : lower(text);
    const arrow = { up: '↑', down: '↓', left: '←', right: '→' }[direction];
    // Each hint sits where the finger is heading.
    return (
      <Pressable
        onPress={() => go(direction)}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={text}
        style={[styles.hint, styles[direction], { opacity: visible || on ? 1 : 0 }]}>
        <Mono style={[styles.hintText, on && { color: colors.accent }]}>{`${arrow} ${label}`}</Mono>
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <View style={[styles.area, noBrowserGestures]} {...ctl.responder.panHandlers}>
        <Animated.View style={[styles.center, { transform: [{ translateX: ctl.x }, { translateY: ctl.y }] }]}>
          {network && network !== 'mainnet' ? <Mono style={styles.network}>{network.toUpperCase()}</Mono> : null}
          <Mono style={styles.balance} adjustsFontSizeToFit numberOfLines={1}>
            {hidden ? MASK : amount.value(balanceSats)}
          </Mono>
          <Mono style={styles.unit}>{amount.unitLabel}</Mono>
          {fiat ? <Mono style={styles.fiat}>{hidden ? MASK : fiat}</Mono> : null}
        </Animated.View>
        <View style={StyleSheet.absoluteFill} pointerEvents={visible ? 'box-none' : 'none'}>
          {hint('up', t('home.transactions'))}
          {hint('down', t('home.receive'))}
          {showSend ? hint('left', t('home.send')) : null}
          {hint('right', t('simple.menu'))}
          <Mono style={[styles.legend, { opacity: visible ? 1 : 0 }]}>
            {currency === 'off' ? t('simple.legend') : `${t('simple.legend')}\n${t('simple.legendChart')}`}
          </Mono>
        </View>
      </View>
      <TransactionSheet open={sheet} onClose={() => setSheet(false)} />
    </View>
  );
}

/** On the web the browser would scroll, go back or select text instead. */
const noBrowserGestures = { touchAction: 'none', userSelect: 'none' } as ViewStyle;

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    root: { flex: 1 },
    area: { flex: 1, justifyContent: 'center' },
    center: { alignItems: 'center', gap: space.xs, paddingHorizontal: space.lg },
    network: { fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.5, color: colors.accent },
    // Room for digits that are taller than the line (Manrope).
    balance: { fontFamily: fonts.bold, fontSize: 54, lineHeight: 68, color: colors.primary, textAlign: 'center' },
    unit: { fontSize: 15, color: colors.textDim },
    fiat: { fontSize: 18, color: colors.textDim, marginTop: space.xs },
    hint: { position: 'absolute', alignItems: 'center' },
    hintText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textDim },
    up: { top: space.lg, left: 0, right: 0 },
    down: { bottom: space.lg, left: 0, right: 0 },
    left: { left: space.md, top: '30%' },
    right: { right: space.md, top: '30%' },
    legend: {
      position: 'absolute',
      left: space.lg,
      right: space.lg,
      bottom: '18%',
      fontSize: 12,
      lineHeight: 19,
      textAlign: 'center',
      color: colors.textFaint,
    },
  }),
);
