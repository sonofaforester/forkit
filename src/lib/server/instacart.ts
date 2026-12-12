import { normalizeUnit, type GroceryRow } from '../domain/groceries.ts';
import { remainingGroceries } from '../domain/grocery-output.ts';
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

export function instacartLineItems(rows: GroceryRow[], list: Pick<GroceryList, 'generatedState' | 'manual'>, storeId?: string) {
  return remainingGroceries(rows, list).filter((item) => storeId === undefined || item.storeId === storeId)
    .map((item) => lineItem(item.name, item.amount, item.unit));
}
