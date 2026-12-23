import Svg, { Circle, Path } from 'react-native-svg';

/** Line icons for the Fujin style (same look as in the Fujin app). */
const ICONS = {
  scan: (c: string) => (
    <>
      <Path d="M4 8.5 V4.5 H8.5 M15.5 4.5 H20 V8.5 M20 15.5 V19.5 H15.5 M8.5 19.5 H4 V15.5" stroke={c} />
      <Path d="M7.5 12 H16.5" stroke={c} />
    </>
  ),
  settings: (c: string) => (
    <>
      <Circle cx="12" cy="12" r="3" stroke={c} />
      <Path
        d="M12 3 V5.5 M12 18.5 V21 M3 12 H5.5 M18.5 12 H21 M5.6 5.6 L7.4 7.4 M16.6 16.6 L18.4 18.4 M5.6 18.4 L7.4 16.6 M16.6 7.4 L18.4 5.6"
        stroke={c}
      />
    </>
  ),
  eye: (c: string) => (
    <>
      <Path d="M2.5 12 C5 7.5 8.3 5.5 12 5.5 C15.7 5.5 19 7.5 21.5 12 C19 16.5 15.7 18.5 12 18.5 C8.3 18.5 5 16.5 2.5 12 Z" stroke={c} />
      <Circle cx="12" cy="12" r="3" stroke={c} />
    </>
  ),
  copy: (c: string) => (
    <>
      <Path d="M9 9 H19 V20 H9 Z" stroke={c} />
      <Path d="M5 15.5 V4.5 H15" stroke={c} />
    </>
  ),
  share: (c: string) => (
    <>
      <Path d="M12 15 V3.5 M7.5 8 L12 3.5 L16.5 8" stroke={c} />
      <Path d="M5 12 V20 H19 V12" stroke={c} />
    </>
  ),
  check: (c: string) => <Path d="M5 12.5 L10 17.5 L19.5 7" stroke={c} />,
  eyeOff: (c: string) => (
    <>
      <Path d="M2.5 12 C5 7.5 8.3 5.5 12 5.5 C15.7 5.5 19 7.5 21.5 12 C19 16.5 15.7 18.5 12 18.5 C8.3 18.5 5 16.5 2.5 12 Z" stroke={c} />
      <Path d="M4 20 L20 4" stroke={c} />
    </>
  ),
  calculator: (c: string) => (
    <>
      <Path d="M6 3 H18 V21 H6 Z" stroke={c} />
      <Path d="M9 7 H15 M9 12 H9.01 M12 12 H12.01 M15 12 H15.01 M9 16 H9.01 M12 16 H12.01 M15 16 H15.01" stroke={c} />
    </>
  ),
  chart: (c: string) => <Path d="M3.5 17 L9 11 L13 14.5 L20.5 6.5 M15.5 6.5 H20.5 V11.5" stroke={c} />,
  flipBack: (c: string) => <Path d="M4.5 12 A7.5 7.5 0 1 0 7 6.4 M4.5 4.5 V8.5 H8.5" stroke={c} />,
} as const;

export function StyleIcon({ name, color, size = 24 }: { name: keyof typeof ICONS; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name](color)}
    </Svg>
  );
}
