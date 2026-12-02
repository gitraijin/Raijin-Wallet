import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

/**
 * Logos for the middle of a QR code, drawn here (no image files): a gold
 * coin with a white ₿ (Bitcoin) or a white bolt (Lightning).
 */
function Coin({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <>
      <Defs>
        <LinearGradient id={`${id}-face`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFD54A" />
          <Stop offset="1" stopColor="#F5A623" />
        </LinearGradient>
        <LinearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE58A" />
          <Stop offset="1" stopColor="#D98A0B" />
        </LinearGradient>
      </Defs>
      <Circle cx={32} cy={32} r={32} fill={`url(#${id}-rim)`} />
      <Circle cx={32} cy={32} r={27} fill={`url(#${id}-face)`} />
      {children}
    </>
  );
}

export function BitcoinLogo({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Bitcoin">
      <Coin id="btc">
        <G rotation={12} origin="32, 32" stroke="#FFFFFF" strokeWidth={4.6} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <Path d="M25.5 17 V47" />
          <Path d="M25.5 20 H34.5 C40.5 20 40.5 31.5 34.5 31.5 H25.5" />
          <Path d="M25.5 31.5 H36 C43 31.5 43 44.5 36 44.5 H25.5" />
          <Path d="M29.5 14 V19 M34.5 14 V19 M29.5 45.5 V50 M34.5 45.5 V50" />
        </G>
      </Coin>
    </Svg>
  );
}

export function LightningLogo({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Lightning">
      <Coin id="ln">
        <Path d="M35.5 13 L20 35 H31 L27.5 51 L44 28 H33 Z" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth={1.5} strokeLinejoin="round" />
      </Coin>
    </Svg>
  );
}
