import assert from 'node:assert/strict';
import test from 'node:test';
import type { Recipe } from '../src/lib/domain/model.ts';
import { defaultRecipeFilters, discoverRecipes } from '../src/lib/domain/recipe-discovery.ts';

function recipe(title: string, overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: title, revisionId: 'first', title, description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '',
    prepMinutes: 10, cookMinutes: 10, ingredients: ['Rice', 'Lemon'].map((name) => ({ id: name, name, original: name, section: '', amount: null, unit: '' })),
    steps: [], prepNotes: '', labels: ['Fast'], queued: true, personalNotes: '', rating: 4, ...overrides
  };
}

test('recipe discovery combines filters and excludes unknown durations and missing ratings', () => {
  const mushroom = { id: 'mushroom', name: 'Mushroom', original: 'Mushroom', section: '', amount: null, unit: '' };
  const entries = [recipe('Rice bowl'), recipe('Rice pilaf', { cookMinutes: null }), recipe('Rice salad', { rating: null }),
    recipe('Rice with overnight rest', { totalMinutes: 120 }), recipe('Rice with published total only', { prepMinutes: null, cookMinutes: null, totalMinutes: 18 }),
    recipe('Rice and mushrooms', { ingredients: [...recipe('base').ingredients, mushroom] }), recipe('Rice and beans', { lastPlanned: '2026-12-12' }),
    recipe('Rice pudding', { ingredients: [recipe('base').ingredients[0]] }), recipe('Rice rolls', { queued: false }), recipe('Rice plate', { labels: [] })];
  const filtered = discoverRecipes(entries, {
    ...defaultRecipeFilters, query: ' rICE ', label: 'Fast', queued: true, includes: 'rice, lemon', excludes: 'mushroom',
    minimumRating: 4, maximumMinutes: 20, neverPlanned: true
  });
  assert.deepEqual(filtered.map(({ title }) => title), ['Rice bowl', 'Rice with published total only']);
});

test('recipe discovery sorts missing values last and breaks ties by title', () => {
  const entries = [recipe('Zephyr', { rating: null }), recipe('Delta', { rating: 3, lastPlanned: '2026-12-11' }),
    recipe('Basil', { rating: 5, lastPlanned: '2026-12-12' }), recipe('Anise', { rating: 5, lastPlanned: '2026-12-12' })];
  for (const sort of ['rating', 'recently-planned'] as const) {
    assert.deepEqual(discoverRecipes(entries, { ...defaultRecipeFilters, sort }).map(({ title }) => title), ['Anise', 'Basil', 'Delta', 'Zephyr']);
  }
  assert.equal(entries[0].title, 'Zephyr');
  assert.equal(discoverRecipes(entries, { ...defaultRecipeFilters, sort: undefined })[0].title, 'Anise');
});
