import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { useHaptics } from '@/motion';
import { usePreferences } from '@/preferences/PreferencesContext';

/** Acceleration (in g) that counts as a jolt; two jolts close together are a shake. */
const JOLT_G = 2.2;
const WINDOW_MS = 700;
const COOLDOWN_MS = 1500;

/**
 * Shake the phone to hide (or show) amounts, like the eye button on the
 * home screen. With the calculator turned on, a shake opens (or closes) the
 * calculator instead. Listens only while the app is in the foreground.
 */
export function ShakeBridge() {
  const { shakeToHide, hidden, calculator, calculatorOpen, update } = usePreferences();
  const haptic = useHaptics();
  const state = useRef({ hidden, calculator, calculatorOpen, jolts: [] as number[], last: 0 });
  useEffect(() => {
    state.current.hidden = hidden;
    state.current.calculator = calculator;
    state.current.calculatorOpen = calculatorOpen;
  }, [hidden, calculator, calculatorOpen]);

  useEffect(() => {
    if (!shakeToHide || Platform.OS === 'web') return;
    let sub: { remove: () => void } | null = null;
    const start = () => {
      if (sub) return;
      Accelerometer.setUpdateInterval(80);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        const g = Math.sqrt(x * x + y * y + z * z);
        if (g < JOLT_G) return;
        const now = Date.now();
        const s = state.current;
        s.jolts = s.jolts.filter((t) => now - t < WINDOW_MS);
        s.jolts.push(now);
        if (s.jolts.length >= 2 && now - s.last > COOLDOWN_MS) {
          s.last = now;
          s.jolts = [];
          update(s.calculator ? { calculatorOpen: !s.calculatorOpen } : { hidden: !s.hidden });
          haptic('heavy');
        }
      });
    };
    const stop = () => {
      sub?.remove();
      sub = null;
    };
    if (AppState.currentState === 'active') start();
    const app = AppState.addEventListener('change', (st) => (st === 'active' ? start() : stop()));
    return () => {
      app.remove();
      stop();
    };
  }, [shakeToHide, update, haptic]);

  return null;
}
