import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Animated, RefreshControl, ScrollView, type ScrollViewProps, StyleSheet, View } from 'react-native';

import { usePreferences } from '@/preferences/PreferencesContext';
import { useTheme } from '@/theme';

import { RaijinPullView } from '../../modules/raijin-pull';

import { Mascot } from './Mascot';

/** The list follows the finger at half its way, up to this far (dp). */
const DRAG = 0.5;
const MAX_PULL = 130;
/** Pulled this far, letting go refreshes; the list then rests here meanwhile. */
const TRIGGER = 88;
/** Even a very quick answer shows the mascot drumming this long. */
const MIN_RUN_MS = 900;
/** A node that never answers does not keep the list down for good. */
const MAX_RUN_MS = 20_000;
const MASCOT_WIDTH = 68;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type RefreshHandle = { refresh: () => void };

/**
 * A scrolling screen that reloads when pulled down. With the mascot on, he
 * stands behind the top of the list: his drums light up while it is pulled,
 * and he drums while it loads. With the mascot off (Settings), or where the
 * native pull view is missing (iOS), pulling shows the system's refresh control.
 * `refresh()` on the ref starts the same without pulling, e.g. on the desktop.
 */
export function RefreshScroll({
  onRefresh,
  active = true,
  ref,
  children,
  ...props
}: ScrollViewProps & {
  onRefresh: () => Promise<unknown>;
  /** Off: the list cannot be pulled (e.g. while blocks are being dragged). */
  active?: boolean;
  ref?: Ref<RefreshHandle>;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const { mascot } = usePreferences();
  const [pull] = useState(() => new Animated.Value(0));
  const [phase, setPhase] = useState<'idle' | 'pull' | 'run'>('idle');
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const back = () =>
    Animated.timing(pull, { toValue: 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
      if (finished && alive.current) setPhase('idle');
    });
  const refresh = async () => {
    if (running.current) return;
    running.current = true;
    setPhase('run');
    if (mascot) Animated.timing(pull, { toValue: TRIGGER, duration: 160, useNativeDriver: true }).start();
    await Promise.allSettled([Promise.race([onRefresh(), wait(MAX_RUN_MS)]), wait(mascot ? MIN_RUN_MS : 0)]);
    running.current = false;
    if (alive.current) back();
  };
  useImperativeHandle(ref, () => ({ refresh: () => void refresh() }));

  const ownPull = mascot && RaijinPullView !== null;
  const list = (
    <ScrollView
      {...props}
      refreshControl={
        ownPull ? undefined : (
          <RefreshControl refreshing={!mascot && phase === 'run'} onRefresh={() => void refresh()} tintColor={colors.accent} />
        )
      }>
      {children}
    </ScrollView>
  );
  const moved = <Animated.View style={[styles.fill, { transform: [{ translateY: pull }] }]}>{list}</Animated.View>;
  const charge = pull.interpolate({ inputRange: [TRIGGER * 0.3, TRIGGER], outputRange: [0, 1], extrapolate: 'clamp' });

  return (
    <View style={styles.fill}>
      {mascot && phase !== 'idle' ? (
        <Animated.View
          style={[
            styles.mascot,
            {
              opacity: pull.interpolate({ inputRange: [TRIGGER * 0.3, TRIGGER * 0.7], outputRange: [0, 1], extrapolate: 'clamp' }),
              // Stays in the middle of the gap the list leaves.
              transform: [{ translateY: Animated.divide(Animated.subtract(pull, TRIGGER), 2) }],
            },
          ]}>
          <Mascot width={MASCOT_WIDTH} running={phase === 'run'} charge={phase === 'run' ? undefined : charge} />
        </Animated.View>
      ) : null}
      {ownPull && RaijinPullView ? (
        <RaijinPullView
          style={styles.fill}
          active={active && phase !== 'run'}
          onPull={(e) => {
            if (running.current) return;
            if (phase === 'idle') setPhase('pull');
            pull.setValue(Math.max(0, Math.min(MAX_PULL, e.nativeEvent.distance * DRAG)));
          }}
          onRelease={(e) => {
            if (running.current) return;
            if (e.nativeEvent.distance * DRAG >= TRIGGER) void refresh();
            else back();
          }}>
          {moved}
        </RaijinPullView>
      ) : (
        moved
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  mascot: { position: 'absolute', top: 0, left: 0, right: 0, height: TRIGGER, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
});
