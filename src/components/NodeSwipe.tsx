import { type ReactNode, useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { Mono } from '@/components/ui';
import { useHaptics, useMotion } from '@/motion';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, shape, space, useTheme } from '@/theme';
import type { NodeEntry } from '@/wallet/WalletContext';

import { type SwitchUi, type TouchGate, WalletSwitcher } from './gestures';

/** How long the finger has to stay after swiping before a switch happens: a new connection is costly. */
export const SWITCH_HOLD_MS = 1000;
/** Swipe distance that arms the switch. */
const ARM_DX = 56;

/**
 * Swipe the balance sideways and hold it for a second to switch to the next
 * (left) or previous (right) wallet. Letting go earlier springs back without
 * reconnecting.
 */
export function NodeSwipe({
  nodes,
  activeId,
  enabled,
  onSwitch,
  gate,
  children,
}: {
  nodes: NodeEntry[];
  activeId: string | null;
  enabled: boolean;
  onSwitch: (id: string) => void;
  /** Told while a finger is down here, so the home screen's menu swipe leaves this area alone. */
  gate: TouchGate;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const motion = useMotion();
  const haptic = useHaptics();
  const [ui, setUi] = useState<SwitchUi>({ target: null, ready: false, forward: true });
  const [ctl] = useState(() => new WalletSwitcher(setUi));

  useEffect(() => {
    ctl.configure({ nodes, activeId, onSwitch, haptic, motion, holdMs: SWITCH_HOLD_MS, armDx: ARM_DX });
  }, [ctl, nodes, activeId, onSwitch, haptic, motion]);

  const width = ctl.progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const active = enabled && nodes.length > 1;
  const { target, ready, forward } = ui;

  return (
    <View
      onTouchStart={() => gate.setBalance(true)}
      onTouchEnd={() => gate.setBalance(false)}
      onTouchCancel={() => gate.setBalance(false)}
      {...(active ? ctl.responder.panHandlers : {})}>
      <Animated.View style={{ transform: [{ translateX: ctl.x }] }}>{children}</Animated.View>
      {target ? (
        <View style={styles.hint} pointerEvents="none">
          <Mono style={[styles.hintText, ready && { color: colors.accent }]} numberOfLines={1}>
            {ready
              ? t('nodes.swipeRelease', { name: target.name })
              : forward
                ? `${t('nodes.swipeHold')}  ⌁ ${target.name} →`
                : `← ⌁ ${target.name}  ${t('nodes.swipeHold')}`}
          </Mono>
          <View style={styles.track}>
            <Animated.View style={[styles.fill, { width, backgroundColor: ready ? colors.accent : colors.primary }]} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    hint: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: -space.sm,
      gap: 4,
      paddingHorizontal: space.sm,
      paddingVertical: 6,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: shape.radius,
    },
    hintText: { fontFamily: fonts.medium, fontSize: 12, color: colors.text, textAlign: 'center' },
    track: { height: 3, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
    fill: { height: '100%' },
  }),
);
