import Svg, { Path } from 'react-native-svg';

import { brand } from '@/theme';

import { MARK_FACE, MARK_HORNS } from './brand-mark-paths';

/**
 * The Raijin mark: a horned oni head with a lightning-bolt face, in Bitcoin
 * orange unless a theme sets its own `mark` color. Geometry in brand-mark-paths.ts, shared with the widget and icons.
 */
export function BrandMark({ size = 40, color = brand.mark }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Raijin Wallet logo">
      {MARK_HORNS.map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
      <Path d={MARK_FACE} fill={color} fillRule="evenodd" />
    </Svg>
  );
}
