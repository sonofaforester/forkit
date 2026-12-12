import { groceryMeasurement } from '../domain/groceries.ts';
import type { GroceryGroup } from '../domain/grocery-output.ts';
import { formatExactQuantity } from '../domain/quantities.ts';
import { csvLine } from './csv.ts';

export function exportGroceries(groups: GroceryGroup[], start: string, end: string, metric = false): string {
  const header = csvLine(['Item', 'Quantity', 'Unit', 'Store', 'Aisle', 'From', 'Through']);
  const rows = groups.flatMap((store) => store.aisles.flatMap((aisle) => aisle.items.map((item) => {
    const measurement = item.amount && groceryMeasurement(item.amount, item.unit, metric);
    const exact = measurement ? formatExactQuantity(measurement.amount) : '';
    // Mark fractions as text so spreadsheet date inference does not change them.
    const quantity = exact.includes('/') ? `'${exact}` : exact;
    return csvLine([item.name, quantity, measurement?.unit ?? item.unit, store.name, aisle.name, start, end]);
  })));
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}
