import { groceryStatus, normalizeUnit, type GroceryRow } from '../domain/groceries.ts';
import type { GroceryList } from '../domain/model.ts';
import type { Quantity } from '../domain/quantities.ts';

const units = new Set(['each', 'tsp', 'tablespoon', 'cup', 'ml', 'l', 'g', 'kg', 'oz', 'lb', 'can', 'package']);
const unitAliases = new Map([
  ['', 'each'],
  ['tbsp', 'tablespoon'],
  ['kilogram', 'kg'],
  ['kilograms', 'kg'],
  ['millilitre', 'ml'],
  ['millilitres', 'ml'],
  ['litre', 'l'],
  ['litres', 'l']
]);

function lineItem(name: string, amount: Quantity | null, rawUnit: string) {
  const normalized = normalizeUnit(rawUnit);
  const unit = unitAliases.get(normalized) ?? normalized;
  if (!amount || amount.numerator <= 0 || !units.has(unit)) return { name };
  return { name, line_item_measurements: [{ quantity: amount.numerator / amount.denominator, unit }] };
}

export function instacartLineItems(rows: GroceryRow[], list: Pick<GroceryList, 'generatedState' | 'manual'>) {
  const items = rows.flatMap((row) => {
    const state = groceryStatus(row, list.generatedState[row.key]);
    return state.status === 'checked' || state.status === 'skipped' ? [] : [lineItem(row.name, state.remaining, row.unit)];
  });
  for (const row of list.manual) {
    if (row.status === 'needed') items.push(lineItem(row.name, row.amount, row.unit));
  }
  return items;
}
