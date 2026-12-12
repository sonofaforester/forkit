import { add, compare, formatQuantity, multiply, quantity, subtract, type Quantity } from './quantities.ts';

export type Contribution = {
  id: string;
  name: string;
  ingredientId?: string;
  amount: Quantity | null;
  unit: string;
  storeId: string;
  aisle?: string;
  source: string;
};

export type GroceryRow = {
  key: string;
  name: string;
  storeId: string;
  aisle: string;
  amount: Quantity | null;
  unit: string;
  sources: Contribution[];
  sourceSignature: string;
  demandSignature: string;
};

type Unit = { family: string; canonical: string; factor: Quantity };
const millilitersPerTeaspoon = quantity(157_725_491, 32_000_000);
const teaspoonsPerMilliliter = quantity(32_000_000, 157_725_491);

const units: Record<string, Unit> = {
  tsp: { family: 'volume', canonical: 'tsp', factor: quantity(1) },
  tbsp: { family: 'volume', canonical: 'tsp', factor: quantity(3) },
  cup: { family: 'volume', canonical: 'tsp', factor: quantity(48) },
  ml: { family: 'volume', canonical: 'tsp', factor: teaspoonsPerMilliliter },
  l: { family: 'volume', canonical: 'tsp', factor: multiply(quantity(1000), teaspoonsPerMilliliter) },
  g: { family: 'weight', canonical: 'g', factor: quantity(1) },
  kg: { family: 'weight', canonical: 'g', factor: quantity(1000) },
  oz: { family: 'weight', canonical: 'g', factor: quantity(45_359_237, 1_600_000) },
  lb: { family: 'weight', canonical: 'g', factor: quantity(45_359_237, 100_000) }
};

const unitAliases: Record<string, string> = { teaspoon: 'tsp', teaspoons: 'tsp', tablespoon: 'tbsp', tablespoons: 'tbsp', cups: 'cup', gram: 'g', grams: 'g', ounces: 'oz', ounce: 'oz', pound: 'lb', pounds: 'lb', lbs: 'lb', milliliter: 'ml', milliliters: 'ml', liter: 'l', liters: 'l' };

export function volumeInTeaspoons(amount: Quantity): Quantity {
  return multiply(amount, teaspoonsPerMilliliter);
}

export function normalizeIngredient(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeUnit(unit: string): string {
  const name = normalizeIngredient(unit).replace(/\.$/, '');
  return unitAliases[name] ?? name;
}

export function projectGroceries(contributions: Contribution[]): GroceryRow[] {
  const grouped = new Map<string, GroceryRow>();
  for (const source of contributions) {
    const name = normalizeUnit(source.unit);
    const unit = units[name] ?? { family: name || 'count', canonical: name, factor: quantity(1) };
    const aisle = source.aisle ?? '';
    const key = JSON.stringify([source.storeId, source.ingredientId || normalizeIngredient(source.name), source.amount ? unit.family : 'unquantified', ...(aisle ? [aisle] : [])]);
    try {
      const amount = source.amount ? multiply(source.amount, unit.factor) : null;
      const canonicalSource = { ...source, amount, unit: amount ? unit.canonical : source.unit };
      const row = grouped.get(key);
      if (row) {
        if (row.amount && amount) row.amount = add(row.amount, amount);
        row.sources.push(canonicalSource);
      } else {
        grouped.set(key, { key, name: source.name, storeId: source.storeId, aisle, amount, unit: amount ? unit.canonical : '', sources: [canonicalSource], sourceSignature: '', demandSignature: '' });
      }
    } catch (cause) {
      if (unit.family !== 'volume' || !(cause instanceof RangeError)) throw cause;
      const separateKey = JSON.stringify([source.storeId, source.ingredientId || normalizeIngredient(source.name), 'volume-source', source.id, aisle]);
      grouped.set(separateKey, { key: separateKey, name: source.name, storeId: source.storeId, aisle, amount: source.amount,
        unit: source.unit, sources: [source], sourceSignature: '', demandSignature: '' });
    }
  }
  return [...grouped.values()].map((row) => {
    row.sources.sort((left, right) => left.id.localeCompare(right.id));
    row.sourceSignature = JSON.stringify(row.sources.map((source) => source.id));
    row.demandSignature = JSON.stringify(row.sources.map(({ id, amount, unit }) => [id, amount?.numerator, amount?.denominator, unit]));
    return row;
  }).sort((left, right) => left.name.localeCompare(right.name) || left.key.localeCompare(right.key));
}

export type GroceryState = {
  version: number;
  covered: Quantity | null;
  checkedSignature: string | null;
  skippedSignature: string | null;
};

export type GroceryIntent = {
  action: 'check' | 'uncheck' | 'skip';
  version: number;
  sourceSignature: string;
  demandSignature: string;
  amount: Quantity | null;
};

export const unchecked: GroceryState = { version: 0, covered: null, checkedSignature: null, skippedSignature: null };

export function applyGroceryIntent(row: GroceryRow | undefined, state: GroceryState, intent: GroceryIntent): GroceryState | null {
  if (!row || state.version !== intent.version || row.sourceSignature !== intent.sourceSignature) return null;
  if (intent.action === 'uncheck') return { ...unchecked, version: state.version + 1 };
  if (intent.action === 'skip') {
    if (row.demandSignature !== intent.demandSignature) return null;
    return { ...unchecked, version: state.version + 1, skippedSignature: row.demandSignature };
  }
  if (!row.amount || !intent.amount) {
    if (row.demandSignature !== intent.demandSignature) return null;
    return { ...unchecked, version: state.version + 1, checkedSignature: row.demandSignature };
  }
  const covered = compare(row.amount, intent.amount) < 0 ? row.amount : intent.amount;
  return { ...unchecked, version: state.version + 1, covered };
}

export function groceryStatus(row: GroceryRow, state: GroceryState = unchecked) {
  if (state.skippedSignature === row.demandSignature) return { status: 'skipped' as const, remaining: null };
  if (state.checkedSignature === row.demandSignature) return { status: 'checked' as const, remaining: null };
  if (row.amount && state.covered) {
    const remaining = subtract(row.amount, state.covered);
    if (remaining.numerator <= 0) return { status: 'checked' as const, remaining: null };
    return { status: 'partial' as const, remaining };
  }
  return { status: 'needed' as const, remaining: row.amount };
}

export function reassignGroceryStates(previous: GroceryRow[], next: GroceryRow[], saved: Record<string, GroceryState>): Map<string, GroceryState> {
  const previousByKey = new Map(previous.map((row) => [row.key, row]));
  const previousBySource = new Map(previous.flatMap((row) => row.sources.map((source) => [source.id, row] as const)));
  const nextByKey = new Map(next.map((row) => [row.key, row]));
  const changes = new Map<string, GroceryState>();

  for (const row of previous) {
    if (!nextByKey.has(row.key)) changes.set(row.key, { ...unchecked, version: (saved[row.key]?.version ?? 0) + 1 });
  }
  for (const row of next) {
    if (previousByKey.get(row.key)?.demandSignature === row.demandSignature) continue;
    const origins = new Map<GroceryRow, Quantity>();
    for (const source of row.sources) {
      const origin = previousBySource.get(source.id);
      if (origin) origins.set(origin, add(origins.get(origin) ?? quantity(0), source.amount ?? quantity(0)));
    }
    const version = [...origins.keys()].reduce((highest, origin) => Math.max(highest, saved[origin.key]?.version ?? 0), saved[row.key]?.version ?? 0) + 1;
    const [original] = origins.keys();
    if (origins.size === 1 && original.demandSignature === row.demandSignature) {
      changes.set(row.key, { ...(saved[original.key] ?? unchecked), version });
      continue;
    }

    let covered = quantity(0);
    for (const [origin, moved] of origins) {
      const purchased = saved[origin.key]?.covered;
      if (!purchased || !origin.amount) continue;
      const used = compare(purchased, origin.amount) < 0 ? purchased : origin.amount;
      // The purchased quantity could already cover demand that stayed elsewhere.
      const guaranteed = subtract(used, subtract(origin.amount, moved));
      if (guaranteed.numerator > 0) covered = add(covered, guaranteed);
    }
    changes.set(row.key, { ...unchecked, covered: covered.numerator ? covered : null, version });
  }
  return changes;
}

function metricMeasurement(amount: Quantity, rawUnit: string) {
  const unit = normalizeUnit(rawUnit);
  if (unit === 'ml') return { amount, unit };
  if (unit === 'l') return { amount: multiply(amount, quantity(1000)), unit: 'ml' };
  const definition = units[unit];
  if (!definition) return { amount, unit: rawUnit };
  const canonical = multiply(amount, definition.factor);
  if (definition.family === 'volume') return { amount: multiply(canonical, millilitersPerTeaspoon), unit: 'ml' };
  return { amount: canonical, unit: definition.canonical };
}

export function groceryMeasurement(amount: Quantity, unit: string, metric = false) {
  if (metric) {
    const measurement = metricMeasurement(amount, unit);
    if ((measurement.unit === 'ml' || measurement.unit === 'g') && compare(measurement.amount, quantity(1000)) >= 0) {
      return { amount: multiply(measurement.amount, quantity(1, 1000)), unit: measurement.unit === 'ml' ? 'l' : 'kg' };
    }
    return measurement;
  }
  if (unit === 'tsp') {
    if (compare(amount, quantity(24)) >= 0) return { amount: multiply(amount, quantity(1, 48)), unit: 'cup' };
    if (compare(amount, quantity(3)) >= 0) return { amount: multiply(amount, quantity(1, 3)), unit: 'tbsp' };
  }
  return { amount, unit };
}

export function displayGroceryAmount(amount: Quantity | null, unit: string, metric = false): string {
  if (!amount) return '';
  const measurement = groceryMeasurement(amount, unit, metric);
  return [formatQuantity(measurement.amount), measurement.unit].filter(Boolean).join(' ');
}

export function displayRecipeAmount(amount: Quantity, rawUnit: string, metric: boolean): string {
  const measurement = metric ? metricMeasurement(amount, rawUnit) : { amount, unit: rawUnit };
  return [formatQuantity(measurement.amount), measurement.unit].filter(Boolean).join(' ');
}
