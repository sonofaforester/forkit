import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectGroceries, unchecked, type Contribution } from '../src/lib/domain/groceries.ts';
import { manualItem } from '../src/lib/domain/model.ts';
import { quantity } from '../src/lib/domain/quantities.ts';
import { instacartLineItems } from '../src/lib/server/instacart.ts';

test('sends remaining generated demand and needed manual items with supported Instacart measurements', () => {
  const tomatoes: Contribution = {
    id: 'meal/tomatoes', name: 'Tomatoes', amount: quantity(4), unit: '',
    storeId: 'store', source: 'Dinner'
  };
  const rows = projectGroceries([
    tomatoes,
    { ...tomatoes, id: 'meal/basil', name: 'Basil', amount: null },
    { ...tomatoes, id: 'meal/salt', name: 'Salt' }
  ]);
  const [basilRow, saltRow, tomatoRow] = rows;
  const list = {
    generatedState: {
      [basilRow.key]: { ...unchecked, checkedSignature: basilRow.demandSignature },
      [saltRow.key]: { ...unchecked, skippedSignature: saltRow.demandSignature },
      [tomatoRow.key]: { ...unchecked, covered: quantity(1) }
    },
    manual: [
      manualItem('oil', '1½ tablespoons oil'),
      manualItem('butter', '2 oz butter'),
      manualItem('beans', '2 cans beans'),
      manualItem('flour', '1 kilogram flour'),
      manualItem('garlic', '3 cloves garlic'),
      manualItem('parsley', 'parsley'),
      { ...manualItem('milk', 'milk'), status: 'checked' as const },
      { ...manualItem('tofu', 'tofu'), status: 'skipped' as const }
    ]
  };
  const items = instacartLineItems(rows, list);
  assert.deepEqual(items, [
    { name: 'Tomatoes', line_item_measurements: [{ quantity: 3, unit: 'each' }] },
    { name: 'oil', line_item_measurements: [{ quantity: 1.5, unit: 'tablespoon' }] },
    { name: 'butter', line_item_measurements: [{ quantity: 2, unit: 'oz' }] },
    { name: 'beans', line_item_measurements: [{ quantity: 2, unit: 'can' }] },
    { name: 'flour', line_item_measurements: [{ quantity: 1, unit: 'kg' }] },
    { name: 'garlic' },
    { name: 'parsley' }
  ]);
  assert.deepEqual(instacartLineItems(rows, list, 'store'), items.slice(0, 1));
  assert.deepEqual(instacartLineItems(rows, list, ''), items.slice(1));
});
