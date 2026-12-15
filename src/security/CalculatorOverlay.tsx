import { useEffect, useMemo, useState } from 'react';
import { BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Mono } from '@/components/ui';
import { useHaptics } from '@/motion';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, useTheme } from '@/theme';

import { type Calc, press, show, START, valueOf } from './calculator';

/** Holding "=" this long leaves the calculator. */
const EXIT_HOLD_MS = 800;
const PAD = 18;
const GAP = 12;
const TAPE_MAX = 30;

/**
 * Memory and the tape outlive one opening, like a real calculator app that
 * stays in the background; both are gone when the app restarts.
 */
let savedMemory = 0;
let savedTape: string[] = [];

/** Small memory row above the keys. */
const MEMORY = ['MC', 'MR', 'M+', 'M−', '√'];
const ROWS = [
  ['AC', '⌫', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['±', '0', '.', '='],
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
  const [memory, setMemory] = useState(savedMemory);
  const [tape, setTape] = useState<string[]>(savedTape);
  const [tapeOpen, setTapeOpen] = useState(false);
  const { width, height } = useWindowDimensions();
  // Four round keys per row; small enough that the memory row and five rows leave room for the display.
  const size = Math.min((Math.min(width, 520) - 2 * PAD - 3 * GAP) / 4, (height * 0.58 - 5 * GAP) / 5.5);
  const small = (Math.min(width, 520) - 2 * PAD - 4 * GAP) / 5;

  // The back button stays inside the calculator (and closes the tape first).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setTapeOpen(false);
      return true;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    savedMemory = memory;
  }, [memory]);
  useEffect(() => {
    savedTape = tape;
  }, [tape]);

  const onKey = (key: string) => {
    if (key === 'MC') return setMemory(0);
    if (key === 'MR') return setCalc((c) => ({ ...c, display: show(memory), fresh: true }));
    if (key === 'M+' || key === 'M−') {
      const v = valueOf(calc);
      setMemory((m) => Number((key === 'M+' ? m + v : m - v).toPrecision(12)));
      return setCalc((c) => ({ ...c, fresh: true }));
    }
    const next = press(calc, key);
    // Finished calculations go onto the tape, newest first.
    const finished = (key === '=' && next.line.endsWith('=') && next !== calc) || key === '√';
    if (finished) setTape((list) => [`${next.line}${key === '√' ? ' =' : ''} ${next.display}`, ...list].slice(0, TAPE_MAX));
    setCalc(next);
  };

  // Swiping over the number deletes its last digit, as on most phone calculators.
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 24 && Math.abs(g.dy) < 16,
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dx) > 40) setCalc((c) => press(c, '⌫'));
        },
      }),
    [],
  );

  const pickResult = (entry: string) => {
    const result = entry.split(' ').pop() ?? '0';
    if (result !== 'Error') setCalc((c) => ({ ...c, display: result, fresh: true }));
    setTapeOpen(false);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.displayBox} {...swipe.panHandlers}>
        <Pressable
          onPress={() => setTapeOpen((o) => !o)}
          hitSlop={8}
          style={styles.tapeToggle}
          accessibilityRole="button"
          accessibilityLabel="History">
          <Mono style={styles.tapeIcon}>{tapeOpen ? '✕' : '☰'}</Mono>
        </Pressable>
        {tapeOpen ? (
          <ScrollView style={styles.tape} contentContainerStyle={styles.tapeContent}>
            {tape.length === 0 ? <Mono style={styles.tapeEmpty}>—</Mono> : null}
            {tape.map((entry, i) => (
              <Pressable key={`${i}-${entry}`} onPress={() => pickResult(entry)} hitSlop={4}>
                <Mono style={styles.tapeLine} numberOfLines={1}>
                  {entry}
                </Mono>
              </Pressable>
            ))}
            {tape.length > 0 ? (
              <Pressable onPress={() => setTape([])} hitSlop={8}>
                <Mono style={styles.tapeClear}>AC</Mono>
              </Pressable>
            ) : null}
          </ScrollView>
        ) : null}
        <View style={styles.marks}>
          {memory !== 0 ? <Mono style={styles.op}>M</Mono> : null}
          <Mono style={styles.line} numberOfLines={1}>
            {calc.line}
          </Mono>
        </View>
        <Mono style={styles.display} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4}>
          {calc.display}
        </Mono>
      </View>
      <View style={styles.pad}>
        <View style={styles.row}>
          {MEMORY.map((key) => (
            <Pressable
              key={key}
              onPress={() => onKey(key)}
              accessibilityRole="button"
              accessibilityLabel={key}
              style={({ pressed }) => [
                styles.key,
                styles.memKey,
                { width: small, height: Math.max(36, size * 0.5), borderRadius: size / 4 },
                pressed && styles.pressed,
              ]}>
              <Mono style={styles.memLabel}>{key}</Mono>
            </Pressable>
          ))}
        </View>
        {ROWS.map((row) => (
          <View key={row.join()} style={styles.row}>
            {row.map((key) => {
              const isOp = ['÷', '×', '−', '+', '='].includes(key);
              const isFn = ['AC', '⌫', '%'].includes(key);
              const selected = calc.op === key && calc.fresh;
              const label = key === 'AC' && calc.display !== '0' && !calc.fresh ? 'C' : key;
              return (
                <Pressable
                  key={key}
                  onPress={() => onKey(key)}
                  onLongPress={
                    key === '='
                      ? () => {
                          haptic('heavy');
                          update({ calculatorOpen: false });
                        }
                      : key === '⌫'
                        ? () => setCalc((c) => ({ ...c, display: '0', fresh: true }))
                        : undefined
                  }
                  delayLongPress={EXIT_HOLD_MS}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  style={({ pressed }) => [
                    styles.key,
                    { width: size, height: size, borderRadius: size / 2 },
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
                    {label}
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
    displayBox: { flex: 1, alignSelf: 'stretch', justifyContent: 'flex-end', alignItems: 'flex-end', paddingHorizontal: 8, paddingBottom: 12 },
    op: { color: colors.textDim, fontSize: 16, fontFamily: fonts.medium },
    marks: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch', justifyContent: 'flex-end' },
    line: { color: colors.textDim, fontSize: 20, fontFamily: fonts.regular, flexShrink: 1 },
    tapeToggle: { position: 'absolute', top: 8, left: 8, padding: 6, zIndex: 2 },
    tapeIcon: { color: colors.textDim, fontSize: 22 },
    tape: { alignSelf: 'stretch', flexGrow: 0, maxHeight: '70%', marginTop: 48, marginBottom: 8 },
    tapeContent: { alignItems: 'flex-end', gap: 6 },
    tapeLine: { color: colors.textDim, fontSize: 17, fontFamily: fonts.regular },
    tapeEmpty: { color: colors.textFaint, fontSize: 17 },
    tapeClear: { color: colors.primary, fontSize: 14, fontFamily: fonts.bold, marginTop: 4 },
    memKey: { backgroundColor: 'transparent' },
    memLabel: { color: colors.textDim, fontSize: 15, fontFamily: fonts.medium },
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
