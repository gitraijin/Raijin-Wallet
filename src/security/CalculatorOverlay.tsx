import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Mono } from '@/components/ui';
import { useHaptics } from '@/motion';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, useTheme } from '@/theme';

type Op = '+' | '−' | '×' | '÷';
type Calc = { display: string; acc: number | null; op: Op | null; fresh: boolean };

const START: Calc = { display: '0', acc: null, op: null, fresh: true };
/** Holding "=" this long leaves the calculator. */
const EXIT_HOLD_MS = 800;
const PAD = 18;
const GAP = 14;

function apply(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? NaN : a / b;
  }
}

/** Up to 10 significant digits, no float noise ("0.1 + 0.2" → "0.3"). */
function show(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  const text = String(Number(n.toPrecision(10)));
  return text.length > 12 ? n.toExponential(5) : text;
}

function press(c: Calc, key: string): Calc {
  const value = Number(c.display);
  if (/^\d$/.test(key)) {
    if (c.fresh || c.display === '0' || c.display === 'Error') return { ...c, display: key, fresh: false };
    if (c.display.replace(/[-.]/g, '').length >= 10) return c;
    return { ...c, display: c.display + key };
  }
  switch (key) {
    case '.':
      if (c.fresh || c.display === 'Error') return { ...c, display: '0.', fresh: false };
      return c.display.includes('.') ? c : { ...c, display: c.display + '.' };
    case 'AC':
      return START;
    case '±':
      return c.display === '0' || c.display === 'Error' ? c : { ...c, display: show(-value) };
    case '%':
      return { ...c, display: show(value / 100), fresh: true };
    case '=':
      if (c.op === null || c.acc === null) return { ...c, fresh: true };
      return { display: show(apply(c.acc, value, c.op)), acc: null, op: null, fresh: true };
    default: {
      // + − × ÷: chain like a pocket calculator (2 + 3 × → 5 ×).
      const op = key as Op;
      if (c.op !== null && c.acc !== null && !c.fresh) {
        const result = apply(c.acc, value, c.op);
        return { display: show(result), acc: result, op, fresh: true };
      }
      return { ...c, acc: value, op, fresh: true };
    }
  }
}

const ROWS = [
  ['AC', '±', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['0', '.', '='],
];

/**
 * Privacy option: with the calculator turned on, the calculator button under
 * the eye or a shake covers the whole wallet with a working calculator.
 * Shaking again or holding "=" brings the wallet back.
 */
export function CalculatorOverlay() {
  const { calculator, calculatorOpen } = usePreferences();
  // Mounted only while shown, so it starts at 0 every time.
  return calculator && calculatorOpen ? <Calculator /> : null;
}

function Calculator() {
  const { update } = usePreferences();
  const styles = useStyles();
  const { colors } = useTheme();
  const haptic = useHaptics();
  const [calc, setCalc] = useState<Calc>(START);
  const { width, height } = useWindowDimensions();
  // Four round keys per row; small enough that five rows leave room for the display.
  const size = Math.min((Math.min(width, 520) - 2 * PAD - 3 * GAP) / 4, (height * 0.62 - 4 * GAP) / 5);

  // The back button stays inside the calculator.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.displayBox}>
        {calc.op ? <Mono style={styles.op}>{calc.op}</Mono> : null}
        <Mono style={styles.display} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4}>
          {calc.display}
        </Mono>
      </View>
      <View style={styles.pad}>
        {ROWS.map((row) => (
          <View key={row.join()} style={styles.row}>
            {row.map((key) => {
              const isOp = ['÷', '×', '−', '+', '='].includes(key);
              const isFn = ['AC', '±', '%'].includes(key);
              const selected = calc.op === key && calc.fresh;
              return (
                <Pressable
                  key={key}
                  onPress={() => setCalc((c) => press(c, key))}
                  onLongPress={
                    key === '='
                      ? () => {
                          haptic('heavy');
                          update({ calculatorOpen: false });
                        }
                      : undefined
                  }
                  delayLongPress={EXIT_HOLD_MS}
                  accessibilityRole="button"
                  accessibilityLabel={key}
                  style={({ pressed }) => [
                    styles.key,
                    { width: size, height: size, borderRadius: size / 2 },
                    key === '0' && { width: size * 2 + GAP, alignItems: 'flex-start', paddingLeft: size * 0.36 },
                    isOp && { backgroundColor: selected ? colors.text : colors.primary },
                    isFn && styles.keyFn,
                    pressed && styles.pressed,
                  ]}>
                  <Mono
                    style={[
                      styles.keyLabel,
                      isOp && { color: selected ? colors.bg : colors.onPrimary },
                      isFn && styles.keyFnLabel,
                    ]}>
                    {key}
                  </Mono>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    screen: {
      ...StyleSheet.absoluteFill,
      zIndex: 900,
      elevation: 900,
      backgroundColor: colors.bg,
      justifyContent: 'flex-end',
      alignItems: 'center',
      paddingHorizontal: PAD,
      paddingBottom: PAD,
    },
    displayBox: { flex: 1, alignSelf: 'stretch', justifyContent: 'flex-end', alignItems: 'flex-end', paddingHorizontal: 8, paddingBottom: 16 },
    op: { color: colors.textDim, fontSize: 22, fontFamily: fonts.medium },
    display: { color: colors.text, fontSize: 84, fontFamily: fonts.regular, textAlign: 'right' },
    pad: { gap: GAP },
    row: { flexDirection: 'row', gap: GAP },
    key: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    keyFn: { backgroundColor: colors.borderStrong, borderColor: colors.borderStrong },
    keyFnLabel: { color: colors.text },
    keyLabel: { color: colors.text, fontSize: 30, fontFamily: fonts.medium },
    pressed: { opacity: 0.6 },
  }),
);
