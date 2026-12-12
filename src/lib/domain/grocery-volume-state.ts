import { unchecked, volumeInTeaspoons, type GroceryIntent, type GroceryState } from './groceries.ts';
import { add, quantity } from './quantities.ts';

type Demand = [string, number, number, string][];

function keyParts(key: string): string[] {
  try {
    const parts: unknown = JSON.parse(key);
    return Array.isArray(parts) && parts.every((part) => typeof part === 'string') ? parts : [];
  } catch { return []; }
}

export function currentGroceryKey(key: string): string {
  const parts = keyParts(key);
  if (parts[2] !== 'us-volume' && parts[2] !== 'metric-volume') return key;
  parts[2] = 'volume';
  return JSON.stringify(parts);
}

export function compatibleGroceryKeys(key: string): string[] {
  const parts = keyParts(key);
  return parts[2] === 'volume' ? [key, ...['us-volume', 'metric-volume'].map((unit) => JSON.stringify([parts[0], parts[1], unit, ...parts.slice(3)]))] : [key];
}

function signatureInTeaspoons(signature: string | null): string | null {
  if (signature === null) return null;
  try {
    const parts: Demand = JSON.parse(signature);
    return JSON.stringify(parts.map(([id, n, d, unit]) => {
      if (unit !== 'ml') return [id, n, d, unit];
      const amount = volumeInTeaspoons(quantity(n, d));
      return [id, amount.numerator, amount.denominator, 'tsp'];
    }));
  } catch { return null; }
}

function joinSignatures(first: string | null, second: string | null): string | null {
  if (!first || !second) return first ?? second;
  try {
    const parts: Demand = [...JSON.parse(first), ...JSON.parse(second)];
    return JSON.stringify(parts.sort(([a], [b]) => a.localeCompare(b)));
  } catch { return null; }
}

export function currentGroceryStates(saved: Record<string, GroceryState>): Record<string, GroceryState> {
  const states: Record<string, GroceryState> = {};
  for (const [key, old] of Object.entries(saved)) {
    const current = currentGroceryKey(key);
    if (key === current) { states[key] = old; continue; }
    if (saved[current]) continue;
    const previous = states[current] ?? unchecked;
    const metric = keyParts(key)[2] === 'metric-volume';
    try {
      const covered = metric && old.covered ? volumeInTeaspoons(old.covered) : old.covered;
      states[current] = {
        version: Math.max(previous.version, old.version),
        covered: previous.covered && covered ? add(previous.covered, covered) : previous.covered ?? covered,
        checkedSignature: joinSignatures(previous.checkedSignature, metric ? signatureInTeaspoons(old.checkedSignature) : old.checkedSignature),
        skippedSignature: joinSignatures(previous.skippedSignature, metric ? signatureInTeaspoons(old.skippedSignature) : old.skippedSignature)
      };
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause;
      states[current] = { ...previous, version: Math.max(previous.version, old.version) };
    }
  }
  return states;
}

export function currentGroceryDemand(key: string, signature: string): string | null {
  return keyParts(key)[2] === 'metric-volume' ? signatureInTeaspoons(signature) : signature;
}

export function currentGroceryIntent(key: string, intent: GroceryIntent): GroceryIntent | null {
  if (keyParts(key)[2] !== 'metric-volume') return intent;
  const demandSignature = currentGroceryDemand(key, intent.demandSignature);
  if (!demandSignature) return null;
  try {
    return { ...intent, demandSignature, amount: intent.amount ? volumeInTeaspoons(intent.amount) : null };
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
    return null;
  }
}
