import { type ReactNode, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useHaptics, useMotion } from '@/motion';

const HALF_MS = 170;

/**
 * A card that turns over around its vertical axis when tapped. Only the side
 * facing the user is mounted: it is swapped while the card stands edge-on.
 * Buttons inside keep their own taps; `front` and `back` also get `flip` for a
 * button of their own, because screen readers do not see the card as one.
 */
export function FlipCard({
  front,
  back,
  onLongPress,
}: {
  front: (flip: () => void) => ReactNode;
  /** `minHeight` is the height of the front, so the page below does not jump. */
  back: (flip: () => void, minHeight: number) => ReactNode;
  onLongPress?: () => void;
}) {
  const motion = useMotion();
  const haptic = useHaptics();
  const [flipped, setFlipped] = useState(false);
  const [turning, setTurning] = useState(false);
  const [frontHeight, setFrontHeight] = useState(0);
  const angle = useSharedValue(0);

  const settle = () => setTurning(false);
  const swap = () => {
    setFlipped(!flipped);
    angle.value = flipped ? 90 : -90;
    angle.value = withTiming(0, { duration: HALF_MS, easing: Easing.out(Easing.quad) }, () => scheduleOnRN(settle));
  };

  const flip = () => {
    if (turning) return;
    haptic('tap');
    if (!motion) {
      setFlipped(!flipped);
      return;
    }
    setTurning(true);
    angle.value = withTiming(flipped ? -90 : 90, { duration: HALF_MS, easing: Easing.in(Easing.quad) }, () =>
      scheduleOnRN(swap),
    );
  };

  const turn = useAnimatedStyle(() => ({ transform: [{ perspective: 1000 }, { rotateY: `${angle.value}deg` }] }));

  return (
    <Pressable onPress={flip} onLongPress={onLongPress} delayLongPress={500} accessible={false}>
      <Animated.View style={turn}>
        {flipped ? (
          back(flip, frontHeight)
        ) : (
          <View onLayout={(e) => setFrontHeight(e.nativeEvent.layout.height)}>{front(flip)}</View>
        )}
      </Animated.View>
    </Pressable>
  );
}
