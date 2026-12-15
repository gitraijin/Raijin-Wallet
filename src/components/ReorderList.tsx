import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { Mono } from '@/components/ui';

import { useHaptics, useMotion } from '@/motion';
import { fonts, makeStyles, shape } from '@/theme';

import { Reorderer } from './gestures';

export type ReorderItem<K extends string> = {
  key: K;
  node: ReactNode;
  /** Two buttons side by side: a ⇄ in the middle swaps them while arranging. */
  onSwap?: () => void;
  swapLabel?: string;
};

/**
 * Blocks in a column that can be moved by dragging while `editing` is on
 * (the home screen turns it on with a long press). The blocks wiggle gently,
 * the dragged one lifts and follows the finger, the others make room.
 */
export function ReorderList<K extends string>({
  items,
  editing,
  gap,
  onOrder,
  onDragging,
}: {
  items: ReorderItem<K>[];
  editing: boolean;
  gap: number;
  onOrder: (keys: K[]) => void;
  /** True while a block is held, so the parent can stop scrolling. */
  onDragging?: (dragging: boolean) => void;
}) {
  const styles = useStyles();
  const motion = useMotion();
  const haptic = useHaptics();
  const [drag, setDrag] = useState<K | null>(null);
  const [ctl] = useState(() => new Reorderer<K>());
  const order = items.map((i) => i.key).join();

  useEffect(() => {
    ctl.configure({ keys: order.split(',') as K[], gap, motion, haptic, onOrder, onDragging, setDrag });
  }, [ctl, order, gap, motion, haptic, onOrder, onDragging]);

  // After a drop the new order is rendered: the offsets go back to zero in the same frame.
  useLayoutEffect(() => {
    if (drag === null) ctl.reset();
  }, [ctl, drag, order]);

  return (
    <View style={{ gap }}>
      {items.map((item, index) => {
        const lifted = drag === item.key;
        return (
          <Animated.View
            key={item.key}
            onLayout={(e) => ctl.setHeight(item.key, e.nativeEvent.layout.height)}
            style={[
              lifted && styles.lifted,
              { transform: [{ translateY: lifted ? ctl.dragY : ctl.shiftOf(item.key) }, { scale: lifted ? 1.03 : 1 }] },
            ]}>
            <Wiggle on={editing && !lifted && motion} phase={index}>
              {item.node}
            </Wiggle>
            {editing ? (
              // Catches every touch while arranging, so buttons inside are not pressed.
              <View style={[StyleSheet.absoluteFill, styles.handle]} {...ctl.responderFor(item.key).panHandlers}>
                <View style={styles.grip}>
                  <View style={styles.gripLine} />
                  <View style={styles.gripLine} />
                </View>
              </View>
            ) : null}
            {editing && item.onSwap ? (
              // A sibling on top of the drag area, not inside it: otherwise the drag area takes
              // over at the first pixel a finger moves and the tap never arrives.
              <View style={styles.swapBox} pointerEvents="box-none">
                <Pressable
                  onPress={item.onSwap}
                  hitSlop={12}
                  pressRetentionOffset={24}
                  accessibilityRole="button"
                  accessibilityLabel={item.swapLabel}
                  style={({ pressed }) => [styles.swap, pressed && { opacity: 0.6, transform: [{ scale: 0.92 }] }]}>
                  <Mono style={styles.swapText}>⇄</Mono>
                </Pressable>
              </View>
            ) : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

/** Small back-and-forth tilt, a little out of step per block. */
function Wiggle({ on, phase, children }: { on: boolean; phase: number; children: ReactNode }) {
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on) {
      turn.stopAnimation();
      turn.setValue(0);
      return;
    }
    const half = 130 + (phase % 3) * 15;
    const ease = Easing.inOut(Easing.sin);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(turn, { toValue: 1, duration: half, easing: ease, useNativeDriver: true }),
        Animated.timing(turn, { toValue: -1, duration: half * 2, easing: ease, useNativeDriver: true }),
        Animated.timing(turn, { toValue: 0, duration: half, easing: ease, useNativeDriver: true }),
      ]),
    );
    const timer = setTimeout(() => loop.start(), (phase % 4) * 60);
    return () => {
      clearTimeout(timer);
      loop.stop();
    };
  }, [on, phase, turn]);
  const rotate = turn.interpolate({ inputRange: [-1, 1], outputRange: ['-0.7deg', '0.7deg'] });
  return <Animated.View style={{ transform: [{ rotate }] }}>{children}</Animated.View>;
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    lifted: {
      zIndex: 10,
      elevation: 8,
      shadowColor: '#000',
      shadowOpacity: 0.35,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      backgroundColor: colors.bg,
      borderRadius: shape.radius,
    },
    handle: {
      zIndex: 11,
      elevation: 11,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.borderStrong,
      borderRadius: Math.max(shape.radius, 4),
      alignItems: 'flex-end',
      justifyContent: 'center',
      paddingRight: 6,
    },
    grip: { gap: 3, padding: 4, opacity: 0.8 },
    // Android sorts touches by elevation: both layers must sit above elevated buttons in the block.
    swapBox: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 12,
      elevation: 12,
    },
    swap: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    swapText: { fontFamily: fonts.bold, fontSize: 18, color: colors.bg },
    gripLine: { width: 14, height: 2, borderRadius: 1, backgroundColor: colors.textDim },
  }),
);
