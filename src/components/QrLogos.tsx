import Svg, { Circle, G, Path } from 'react-native-svg';

/**
 * Logos for the middle of a QR code. Drawn here (no image files): the
 * Bitcoin mark (public domain: orange disc, tilted ₿) and a Lightning bolt.
 */
export function BitcoinLogo({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Bitcoin">
      <Circle cx={32} cy={32} r={32} fill="#F7931A" />
      <G rotation={14} origin="32, 32" stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <Path d="M25 14 V50" />
        <Path d="M25 18 H35 C42 18 42 31 35 31 H25" />
        <Path d="M25 31 H37 C45 31 45 46 37 46 H25" />
        <Path d="M29 11 V17 M35 11 V17 M29 47 V53 M35 47 V53" />
      </G>
    </Svg>
  );
}

export function LightningLogo({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Lightning">
      <Circle cx={32} cy={32} r={32} fill="#7B2FF7" />
      <Path d="M36 8 L16 36 H30 L26 56 L48 26 H34 Z" fill="#FFD21F" stroke="#FFD21F" strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}
