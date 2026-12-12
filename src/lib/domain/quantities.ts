export type Quantity = Readonly<{ numerator: number; denominator: number }>;

function reduce(numerator: bigint, denominator: bigint): Quantity {
  if (denominator <= 0n) throw new RangeError('Denominator must be positive');
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  const n = Number(numerator / a);
  const d = Number(denominator / a);
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) throw new RangeError('Quantity is too large');
  return { numerator: n, denominator: d };
}

export function quantity(numerator: number, denominator = 1): Quantity {
  return reduce(BigInt(numerator), BigInt(denominator));
}

export function add(left: Quantity, right: Quantity): Quantity {
  return reduce(BigInt(left.numerator) * BigInt(right.denominator) + BigInt(right.numerator) * BigInt(left.denominator), BigInt(left.denominator) * BigInt(right.denominator));
}

export function subtract(left: Quantity, right: Quantity): Quantity {
  return add(left, { ...right, numerator: -right.numerator });
}

export function multiply(left: Quantity, right: Quantity): Quantity {
  return reduce(BigInt(left.numerator) * BigInt(right.numerator), BigInt(left.denominator) * BigInt(right.denominator));
}

export function divide(left: Quantity, right: Quantity): Quantity {
  return multiply(left, quantity(right.denominator, right.numerator));
}

export function compare(left: Quantity, right: Quantity): number {
  return Math.sign(subtract(left, right).numerator);
}

export function parseQuantity(value: string): Quantity | null {
  const input = value.trim().replace(/⁄/g, '/');
  const fractions: Record<string, string> = { '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6' };
  const normalized = input.replace(/[¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚]/g, (character) => ` ${fractions[character]}`).trim();
  const fraction = /^(?:(\d{1,7})\s+)?(\d{1,6})\s*\/\s*([1-9]\d{0,5}|1000000)$/.exec(normalized);
  if (fraction) return add(quantity(Number(fraction[1] ?? 0)), quantity(Number(fraction[2]), Number(fraction[3])));
  if (!/^(?:\d{1,7}(?:\.\d{1,6})?|\.\d{1,6})$/.test(normalized)) return null;
  const [whole, decimal = ''] = normalized.split('.');
  return quantity(Number(`${whole}${decimal}`), 10 ** decimal.length);
}

export function formatExactQuantity(value: Quantity): string {
  if (value.denominator === 1) return String(value.numerator);
  const whole = Math.floor(value.numerator / value.denominator);
  const remainder = value.numerator % value.denominator;
  return `${whole ? `${whole} ` : ''}${remainder}/${value.denominator}`;
}

export function formatQuantity(value: Quantity): string {
  const decimal = value.numerator / value.denominator;
  return value.denominator > 16 && Math.abs(decimal) >= 0.005
    ? decimal.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : formatExactQuantity(value);
}
