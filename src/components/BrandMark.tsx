import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme';

import { MARK_FACE, MARK_HORNS } from './brand-mark-paths';

/**
 * The Raijin mark: a horned oni head with a lightning-bolt face, in the
 * chosen accent color, or the theme's own while none is chosen (like the mascot).
 * Geometry in brand-mark-paths.ts, shared with the widget and icons.
 */
export function BrandMark({ size = 40, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const fill = color ?? colors.primary;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Raijin Wallet logo">
      {MARK_HORNS.map((d) => (
        <Path key={d} d={d} fill={fill} />
      ))}
      <Path d={MARK_FACE} fill={fill} fillRule="evenodd" />
    </Svg>
  );
}
