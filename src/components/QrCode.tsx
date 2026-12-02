import { useMemo } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import QRCodeLib from 'qrcode';

export type QrStyle = 'square' | 'rounded' | 'dots';

/**
 * QR code drawn from the raw matrix, so the modules can take different
 * shapes: classic squares, rounded squares or dots. The three finder
 * patterns (corners) are drawn as a whole in the same style. All modules go
 * into one path: fast even for long invoices. Error correction H, so a logo
 * in the middle keeps it readable.
 */
export function QrCode({
  value,
  size,
  style,
  color,
  background,
  clearCenter = 0,
}: {
  value: string;
  size: number;
  style: QrStyle;
  color: string;
  background: string;
  /** Diameter of the round area kept free for a logo, as a fraction of the width (0–0.3). */
  clearCenter?: number;
}) {
  const { n, modules, finders } = useMemo(() => {
    const qr = QRCodeLib.create(value, { errorCorrectionLevel: 'H' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const inFinder = (x: number, y: number) =>
      (x < 7 && y < 7) || (x >= count - 7 && y < 7) || (x < 7 && y >= count - 7);
    const free = (clearCenter * count) / 2;
    const c = count / 2;
    const cells: [number, number][] = [];
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (!data[y * count + x] || inFinder(x, y)) continue;
        // Round cut-out for the logo: drop modules whose centre lies in the circle.
        if (free > 0 && (x + 0.5 - c) ** 2 + (y + 0.5 - c) ** 2 < free * free) continue;
        cells.push([x, y]);
      }
    }
    return { n: count, modules: cells, finders: [[0, 0], [count - 7, 0], [0, count - 7]] as [number, number][] };
  }, [value, clearCenter]);

  const d = useMemo(() => {
    let p = '';
    for (const [x, y] of modules) {
      if (style === 'square') p += `M${x} ${y}h1v1h-1z`;
      else if (style === 'dots') p += `M${x + 0.5} ${y + 0.08}a0.42 0.42 0 1 1 0 0.84a0.42 0.42 0 1 1 0-0.84z`;
      else {
        // rounded square, corner radius 0.3
        p += `M${x + 0.3} ${y}h0.4a0.3 0.3 0 0 1 0.3 0.3v0.4a0.3 0.3 0 0 1-0.3 0.3h-0.4a0.3 0.3 0 0 1-0.3-0.3v-0.4a0.3 0.3 0 0 1 0.3-0.3z`;
      }
    }
    return p;
  }, [modules, style]);

  const outerR = style === 'square' ? 0 : style === 'dots' ? 3.5 : 2;
  const innerR = style === 'square' ? 0 : style === 'dots' ? 1.5 : 0.9;

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityLabel="QR code">
      <Rect x={0} y={0} width={n} height={n} fill={background} />
      <Path d={d} fill={color} />
      {finders.map(([fx, fy]) => (
        <FinderPattern key={`${fx}-${fy}`} x={fx} y={fy} outerR={outerR} innerR={innerR} color={color} background={background} />
      ))}
    </Svg>
  );
}

function FinderPattern({
  x,
  y,
  outerR,
  innerR,
  color,
  background,
}: {
  x: number;
  y: number;
  outerR: number;
  innerR: number;
  color: string;
  background: string;
}) {
  return (
    <>
      <Rect x={x} y={y} width={7} height={7} rx={outerR} fill={color} />
      <Rect x={x + 1} y={y + 1} width={5} height={5} rx={Math.max(0, outerR - 1)} fill={background} />
      <Rect x={x + 2} y={y + 2} width={3} height={3} rx={innerR} fill={color} />
    </>
  );
}
