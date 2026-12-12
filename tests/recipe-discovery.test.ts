import assert from 'node:assert/strict';
import test from 'node:test';
import type { Recipe } from '../src/lib/domain/model.ts';
import { defaultRecipeFilters, discoverRecipes, recipesForPlanning } from '../src/lib/domain/recipe-discovery.ts';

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

test('advanced filters combine timing, ingredient count, and inclusive nutrition per serving', () => {
  const nutrition = { calories: 400, protein: 25.5, carbs: 20, fat: 0, source: 'Manual entry' };
  const content = { nutrition, servings: { numerator: 4, denominator: 1 } };
  const ingredients = Array.from({ length: 6 }, (_, index) => ({ ...recipe('base').ingredients[0], id: String(index), section: 'Sauce' }));
  const entries = [recipe('Match', content), recipe('Missing nutrition', { ...content, nutrition: null }),
    recipe('Too many ingredients', { ...content, ingredients }), recipe('Missing prep', { ...content, totalMinutes: 20, prepMinutes: null }),
    recipe('Long prep', { ...content, prepMinutes: 11, cookMinutes: 9 }), recipe('Below minimum total', { ...content, cookMinutes: 9 }),
    recipe('Low protein', { ...content, nutrition: { ...nutrition, protein: 25.49 } }),
    recipe('High calories', { ...content, nutrition: { ...nutrition, calories: 401 } }),
    recipe('Nonzero fat', { ...content, nutrition: { ...nutrition, fat: 0.1 } })];
  const matches = discoverRecipes(entries, { ...defaultRecipeFilters, minimumMinutes: 20, maximumMinutes: 20, maximumPrepMinutes: 10,
    maximumIngredients: 5, nutrition: { calories: { max: 400 }, protein: { min: 25.5 }, fat: { max: 0 } } });
  assert.deepEqual(matches.map(({ title }) => title), ['Match']);
  assert.equal(discoverRecipes(entries, { ...defaultRecipeFilters, nutrition: { fat: {} } }).length, entries.length);
});

test('planner searches combine saved criteria and title terms and always exclude private recipes', () => {
  const entries = [recipe('Green rice'), recipe('Ginger rice', { rating: 5 }), recipe('Brown rice', { rating: 5, onlyMe: true }),
    recipe('Brown bread', { queued: false, rating: 5 })];
  const searches = [{ id: 'favorites', name: 'Favorite rice', filters: { ...defaultRecipeFilters, query: 'rice', minimumRating: 4, sort: 'rating' as const } }];
  assert.deepEqual(recipesForPlanning(entries, 'rIce ', 'favorites', searches).map(({ title }) => title), ['Ginger rice', 'Green rice']);
  assert.deepEqual(recipesForPlanning(entries, 'green', 'favorites', searches).map(({ title }) => title), ['Green rice']);
  assert.equal(recipesForPlanning(entries, 'bread', 'favorites', searches).length, 0);
  assert.deepEqual(recipesForPlanning(entries, 'brown', 'all', searches).map(({ title }) => title), ['Brown bread']);
  assert.equal(recipesForPlanning(entries, 'brown', 'queue', searches).length, 0);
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
