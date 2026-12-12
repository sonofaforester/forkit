import { projectGroceries, reassignGroceryStates, unchecked, type Contribution, type GroceryRow, type GroceryState } from './groceries.ts';
import { divide, multiply, quantity, type Quantity } from './quantities.ts';

export type GroceryItemEdit = { name: string; amount: Quantity | null; unit: string };
export type GroceryItemOverrides = Record<string, GroceryItemEdit & { original: string }>;

function measurement({ amount, unit }: GroceryItemEdit): string {
  return JSON.stringify([amount?.numerator, amount?.denominator, unit]);
}

function original(item: Contribution): string {
  return JSON.stringify([item.name, measurement(item)]);
}

export function projectGroceryItems(contributions: Contribution[], overrides: GroceryItemOverrides = {}): GroceryRow[] {
  return projectGroceries(contributions.map((item) => {
    const edit = overrides[item.id];
    if (!edit || edit.original !== original(item)) return item;
    return { ...item, name: edit.name, amount: edit.amount, unit: edit.unit, ingredientId: undefined };
  }));
}

export function reviseGroceryItem(contributions: Contribution[], overrides: GroceryItemOverrides, saved: Record<string, GroceryState>,
  expected: { rowKey: string; sourceSignature: string; demandSignature: string }, edit: GroceryItemEdit | null) {
  const previous = projectGroceryItems(contributions, overrides);
  const row = previous.find(({ key }) => key === expected.rowKey);
  if (!row || row.sourceSignature !== expected.sourceSignature || row.demandSignature !== expected.demandSignature) return;
  const raw = new Map(contributions.map((item) => [item.id, item]));
  const nextOverrides = Object.fromEntries(Object.entries(overrides).filter(([id, value]) => {
    const item = raw.get(id);
    return item && original(item) === value.original;
  }));
  try {
    for (const source of row.sources) {
      if (!edit) { delete nextOverrides[source.id]; continue; }
      const fraction = source.amount && row.amount?.numerator ? divide(source.amount, row.amount) : quantity(1, row.sources.length);
      const amount = edit.amount ? multiply(edit.amount, fraction) : null;
      nextOverrides[source.id] = { name: edit.name, amount, unit: amount ? edit.unit : '', original: original(raw.get(source.id)!) };
    }
    const next = projectGroceryItems(contributions, nextOverrides);
    const nextSources = new Map(next.flatMap(({ sources }) => sources.map((source) => [source.id, source] as const)));
    const measuredChange = row.sources.some((source) => measurement(source) !== measurement(nextSources.get(source.id)!));
    const states = measuredChange ? { ...saved, [row.key]: { ...unchecked, version: saved[row.key]?.version ?? 0 } } : saved;
    return { overrides: nextOverrides, states: reassignGroceryStates(previous, next, states) };
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
  }
}
