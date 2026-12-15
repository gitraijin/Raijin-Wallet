/** Pocket calculator logic for the calculator disguise (pure, testable). */

export type Op = '+' | '−' | '×' | '÷';
export type Calc = {
  display: string;
  acc: number | null;
  op: Op | null;
  fresh: boolean;
  /** What is being calculated, shown small above the number ("12 × 3 ="). */
  line: string;
  /** Last operand and operator, so "=" again repeats the step (5 + 2 = = → 9). */
  repeat: { op: Op; value: number } | null;
};

export const START: Calc = { display: '0', acc: null, op: null, fresh: true, line: '', repeat: null };

function apply(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? NaN : a / b;
  }
}

/** Up to 10 significant digits, no float noise ("0.1 + 0.2" → "0.3"). */
export function show(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  const text = String(Number(n.toPrecision(10)));
  return text.length > 12 ? n.toExponential(5) : text;
}

export const valueOf = (c: Calc) => (c.display === 'Error' ? 0 : Number(c.display));

export function press(c: Calc, key: string): Calc {
  const value = valueOf(c);
  if (/^\d$/.test(key)) {
    if (c.fresh || c.display === '0' || c.display === 'Error') {
      // A digit right after "=" starts a new calculation.
      const restart = c.op === null && c.fresh;
      return { ...c, display: key, fresh: false, ...(restart ? { line: '', repeat: null, acc: null } : {}) };
    }
    if (c.display.replace(/[-.]/g, '').length >= 10) return c;
    return { ...c, display: c.display + key };
  }
  switch (key) {
    case '.':
      if (c.fresh || c.display === 'Error') return { ...c, display: '0.', fresh: false };
      return c.display.includes('.') ? c : { ...c, display: c.display + '.' };
    case 'AC':
      // First press clears the entry, a second one everything (C → AC).
      return c.display !== '0' && !c.fresh ? { ...c, display: '0', fresh: true } : START;
    case '⌫': {
      if (c.fresh || c.display === 'Error') return c;
      const shorter = c.display.slice(0, -1);
      return { ...c, display: shorter === '' || shorter === '-' ? '0' : shorter, fresh: shorter === '' || shorter === '-' };
    }
    case '±':
      return c.display === '0' || c.display === 'Error' ? c : { ...c, display: show(-value) };
    case '√':
      return { ...c, display: show(value < 0 ? NaN : Math.sqrt(value)), line: `√(${show(value)})`, fresh: true };
    case '%': {
      // Like a pocket calculator: 200 + 10 % → 220 after "=", 200 × 10 % → 20.
      if (c.acc !== null && (c.op === '+' || c.op === '−')) return { ...c, display: show((c.acc * value) / 100), fresh: true };
      return { ...c, display: show(value / 100), fresh: true };
    }
    case '=': {
      if (c.op !== null && c.acc !== null) {
        const result = apply(c.acc, value, c.op);
        return {
          display: show(result),
          acc: null,
          op: null,
          fresh: true,
          line: `${show(c.acc)} ${c.op} ${show(value)} =`,
          repeat: { op: c.op, value },
        };
      }
      if (c.repeat) {
        const result = apply(value, c.repeat.value, c.repeat.op);
        return { ...c, display: show(result), fresh: true, line: `${show(value)} ${c.repeat.op} ${show(c.repeat.value)} =` };
      }
      return { ...c, fresh: true };
    }
    default: {
      // + − × ÷: chain like a pocket calculator (2 + 3 × → 5 ×).
      const op = key as Op;
      if (c.op !== null && c.acc !== null && !c.fresh) {
        const result = apply(c.acc, value, c.op);
        return { ...c, display: show(result), acc: result, op, fresh: true, line: `${show(result)} ${op}` };
      }
      return { ...c, acc: value, op, fresh: true, line: `${show(value)} ${op}` };
    }
  }
}
