import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyGroceryIntent, displayGroceryAmount, groceryMeasurement, groceryStatus, projectGroceries, reassignGroceryStates, unchecked, type Contribution } from '../src/lib/domain/groceries.ts';
import { addDays, localDay, weekStart } from '../src/lib/domain/dates.ts';
import { projectGroceryItems, reviseGroceryItem } from '../src/lib/domain/grocery-item-overrides.ts';
import { currentGroceryIntent, currentGroceryKey, currentGroceryStates } from '../src/lib/domain/grocery-volume-state.ts';
import { mergeManualItems, selectedManualItems } from '../src/lib/domain/manual-grocery-merge.ts';
import { manualItem } from '../src/lib/domain/model.ts';
import { parseIngredient } from '../src/lib/domain/ingredients.ts';
import { add, formatExactQuantity, formatQuantity, parseQuantity, quantity } from '../src/lib/domain/quantities.ts';

const rice: Contribution = { id: 'meal-a/rice', name: 'Rice', amount: quantity(2), unit: 'cup', storeId: '', source: 'Rice bowl' };

test('shopping-only edits preserve destination purchases and ignore overrides when the recipe amount changes', () => {
  const planned = { ...rice, amount: quantity(1), unit: 'cup' };
  const measured = { ...rice, id: 'meal-b/rice', amount: quantity(80), unit: 'g' };
  const original = projectGroceryItems([planned, measured]);
  const source = original.find(({ unit }) => unit === 'tsp')!;
  const target = original.find(({ unit }) => unit === 'g')!;
  const saved = { [source.key]: { ...unchecked, version: 4, covered: quantity(48) }, [target.key]: { ...unchecked, version: 2, covered: quantity(40) } };
  const revised = reviseGroceryItem([planned, measured], {}, saved, { rowKey: source.key, sourceSignature: source.sourceSignature,
    demandSignature: source.demandSignature }, { name: 'Rice', amount: quantity(80), unit: 'g' })!;
  const [combined] = projectGroceryItems([planned, measured], revised.overrides);
  assert.deepEqual(combined.amount, quantity(160));
  assert.deepEqual(groceryStatus(combined, revised.states.get(combined.key)), { status: 'partial', remaining: quantity(120) });
  assert.deepEqual(projectGroceryItems([{ ...planned, amount: quantity(2) }, measured], revised.overrides),
    projectGroceryItems([{ ...planned, amount: quantity(2) }, measured]));
});

test('manual grocery merging combines exact compatible amounts and preserves shopping status and placement', () => {
  const first = { ...manualItem('first', '1/3 cup chopped carrots', 'store', 'Produce'), status: 'checked' as const, version: 2 };
  const second = { ...manualItem('second', '2 tbsp chopped carrots', 'store', 'Produce'), status: 'checked' as const };
  assert.deepEqual(mergeManualItems([first, second]), { ...first, amount: quantity(22), unit: 'tsp', version: 3 });
  const unmeasured = { ...first, amount: null, unit: '' };
  assert.equal(mergeManualItems([unmeasured, { ...unmeasured, id: 'duplicate' }])?.amount, null);
  for (const incompatible of [{ ...second, unit: 'g' }, { ...second, status: 'needed' as const },
    { ...second, name: 'Onions' }, { ...second, aisle: '' }, { ...second, storeId: '' }, { ...second, amount: null }, first]) {
    assert.equal(mergeManualItems([first, incompatible]), undefined);
  }
  assert.deepEqual(selectedManualItems([second, first], [{ id: first.id, expectedVersion: 2 }, { id: second.id, expectedVersion: 0 }]), [first, second]);
  assert.deepEqual(selectedManualItems([first, second], [{ id: first.id, expectedVersion: 0 }, { id: second.id, expectedVersion: 0 }]), []);
});

test('reads mixed amounts and scales fractions without rounding', () => {
  assert.deepEqual(parseQuantity('1¼'), quantity(5, 4));
  assert.deepEqual(parseQuantity('0.125'), quantity(1, 8));
  assert.deepEqual(parseQuantity('1 1/3'), quantity(4, 3));
  assert.equal(formatQuantity(add(quantity(1, 3), quantity(1, 6))), '1/2');
  assert.equal(parseQuantity('1-2'), null);
});

test('editable amounts preserve fine fractions and avoid display rounding', () => {
  for (const amount of [quantity(1, 32), quantity(1_000_001, 1_000_000), quantity(32_001, 32)]) {
    assert.deepEqual(parseQuantity(formatExactQuantity(amount)), amount);
  }
  assert.equal(formatQuantity(quantity(1, 32)), '0.03');
  assert.equal(formatQuantity(quantity(1, 1_000_000)), '1/1000000');
});

test('preserves an alternate metric amount in original text without double-counting', () => {
  const ingredient = parseIngredient('1½ cups (270 g) rice');
  assert.equal(ingredient.name, 'rice');
  assert.equal(ingredient.unit, 'cup');
  assert.deepEqual(ingredient.amount, quantity(3, 2));
  assert.equal(ingredient.original, '1½ cups (270 g) rice');
});

test('groups compatible units and keeps other demand independently visible', () => {
  const rows = projectGroceries([
    rice,
    { ...rice, id: 'meal-b/rice', amount: quantity(4), unit: 'tbsp' },
    { ...rice, id: 'meal-c/rice', amount: quantity(100), unit: 'g' },
    { ...rice, id: 'meal-d/rice', amount: null, unit: '' }
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.find((row) => row.unit === 'tsp')?.amount, quantity(108));
});

test('US and metric volumes share one grocery row and retain exact canonical coverage', () => {
  const us = { ...rice, amount: quantity(1), unit: 'cup' };
  const metric = { ...rice, id: 'meal-b/rice', amount: quantity(250), unit: 'ml' };
  const [combined] = projectGroceries([us, metric]);
  assert.equal(combined.sources.length, 2);
  assert.equal(combined.unit, 'tsp');
  assert.deepEqual(groceryMeasurement(combined.amount!, combined.unit, true).amount, quantity(973_176_473, 2_000_000));
  const legacyUs = JSON.stringify(['', 'rice', 'us-volume']);
  const legacyMetric = JSON.stringify(['', 'rice', 'metric-volume']);
  const covered = { ...unchecked, version: 3, covered: quantity(48) };
  const saved = currentGroceryStates({ [legacyUs]: covered, [legacyMetric]: { ...unchecked, version: 1, covered: quantity(125) } });
  const state = saved[combined.key];
  assert.equal(state.version, 3);
  assert.deepEqual(groceryMeasurement(groceryStatus(combined, state).remaining!, 'tsp', true).amount, quantity(125));
  assert.deepEqual(currentGroceryStates({ ...saved, [legacyUs]: covered, [legacyMetric]: covered })[combined.key], state);
  const [metricOnly] = projectGroceries([metric]);
  const oldIntent = { ...unchecked, action: 'check' as const, sourceSignature: JSON.stringify([metric.id]),
    demandSignature: JSON.stringify([[metric.id, 250, 1, 'ml']]), amount: quantity(250) };
  const converted = currentGroceryIntent(legacyMetric, oldIntent)!;
  assert.equal(currentGroceryKey(legacyMetric), metricOnly.key);
  assert.equal(applyGroceryIntent(combined, unchecked, converted), null);
  assert.deepEqual(applyGroceryIntent(metricOnly, unchecked, converted)?.covered, metricOnly.amount);
  const oldSkip = currentGroceryStates({ [legacyMetric]: { ...unchecked, skippedSignature: oldIntent.demandSignature } });
  assert.equal(groceryStatus(metricOnly, oldSkip[metricOnly.key]).status, 'skipped');
  assert.equal(groceryStatus(combined, oldSkip[combined.key]).status, 'needed');
});

test('volume conversion keeps amounts visible if an exact combined fraction exceeds the numeric range', () => {
  const milliliters = { ...rice, id: 'large-ml', amount: quantity(10_000_001_000), unit: 'ml' };
  const rows = projectGroceries([rice, milliliters]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.find(({ unit }) => unit === 'ml')?.amount, milliliters.amount);
  assert.deepEqual(groceryMeasurement(milliliters.amount, 'ml', true), { amount: quantity(10_000_001, 1), unit: 'l' });
});

test('an offline check covers the observed amount when the same demand grew', () => {
  const [before] = projectGroceries([rice]);
  const [after] = projectGroceries([{ ...rice, amount: quantity(3) }]);
  const state = applyGroceryIntent(after, unchecked, {
    action: 'check', version: unchecked.version, sourceSignature: before.sourceSignature,
    demandSignature: before.demandSignature, amount: before.amount
  });
  assert.ok(state);
  assert.deepEqual(groceryStatus(after, state), { status: 'partial', remaining: quantity(48) });
  assert.equal(groceryStatus(before, state).status, 'checked');
});

test('metric shopping displays rounded amounts and exports the exact conversions', () => {
  assert.deepEqual(groceryMeasurement(quantity(48), 'tsp', true), { amount: quantity(473_176_473, 2_000_000), unit: 'ml' });
  assert.equal(displayGroceryAmount(quantity(48), 'tsp', true), '236.59 ml');
  assert.equal(displayGroceryAmount(quantity(48), 'tsp'), '1 cup');
  assert.deepEqual(groceryMeasurement(quantity(1500), 'g', true), { amount: quantity(3, 2), unit: 'kg' });
  assert.deepEqual(groceryMeasurement(quantity(2), 'pinches', true), { amount: quantity(2), unit: 'pinches' });
});

test('stale operations cannot revive rows or overwrite newer shopping decisions', () => {
  const [row] = projectGroceries([rice]);
  const intent = { action: 'check' as const, version: 0, sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, amount: row.amount };
  assert.equal(applyGroceryIntent(undefined, unchecked, intent), null);
  assert.equal(applyGroceryIntent(row, { ...unchecked, version: 1 }, intent), null);
  const [changed] = projectGroceries([{ ...rice, id: 'replacement/rice' }]);
  assert.equal(applyGroceryIntent(changed, unchecked, intent), null);
});

test('default store changes preserve exact coverage without double-counting when rows merge or split', () => {
  const second = { ...rice, id: 'meal-b/rice', amount: quantity(1), storeId: 'market' };
  const unassigned = projectGroceries([rice, second]).find((row) => row.storeId === '')!;
  const assigned = projectGroceries([rice, second]).find((row) => row.storeId === 'market')!;
  const [merged] = projectGroceries([{ ...rice, storeId: 'market' }, second]);
  const moved = reassignGroceryStates([unassigned, assigned], [merged], {
    [unassigned.key]: { ...unchecked, covered: quantity(48), version: 3 },
    [assigned.key]: { ...unchecked, covered: quantity(48), version: 4 }
  });
  assert.deepEqual(moved.get(merged.key), { ...unchecked, covered: quantity(96), version: 5 });
  assert.deepEqual(moved.get(unassigned.key), { ...unchecked, version: 4 });
  const split = reassignGroceryStates([merged], [unassigned, assigned], Object.fromEntries(moved));
  assert.deepEqual(split.get(unassigned.key), { ...unchecked, covered: quantity(48), version: 6 });
  assert.deepEqual(split.get(assigned.key), { ...unchecked, version: 6 });
});

test('meal-plan days remain local through daylight saving changes', () => {
  assert.equal(localDay(new Date('2026-11-02T04:30:00Z'), 'America/New_York'), '2026-11-01');
  assert.equal(addDays('2026-11-01', 1), '2026-11-02');
  assert.equal(weekStart('2026-11-01'), '2026-10-26');
  assert.equal(weekStart('2026-11-01', 0), '2026-11-01');
  assert.equal(weekStart('2026-01-01', 0), '2025-12-28');
  assert.equal(weekStart('2026-01-01', 4), '2026-01-01');
});
