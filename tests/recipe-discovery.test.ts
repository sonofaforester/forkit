import assert from 'node:assert/strict';
import test from 'node:test';
import { withRecipePlanningHistory } from '../src/lib/domain/recipe-planning-history.ts';
import type { PlanEntry, Recipe } from '../src/lib/domain/model.ts';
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

test('planning history combines outside dates, fresh entries, and inclusive calendar cutoffs', () => {
  const stew = recipe('Stew');
  const pie = recipe('Pie');
  const toast = recipe('Toast');
  const item = { id: 'first', title: stew.title, slot: 'Dinner' as const, version: 0, servings: null, recipeId: stew.id, revisionId: stew.revisionId, recipe: stew };
  const plan: PlanEntry[] = [{ ...item, kind: 'frozen', day: '2026-03-17' },
    { ...item, kind: 'leftover', id: 'leftover', day: '2026-04-01' },
    { ...item, id: 'future', kind: 'recipe', day: '2026-05-01', recipeId: pie.id, recipe: pie }];
  const outside = { [stew.id]: { timesPlanned: 2, lastPlanned: '2026-02-28' } };
  const entries = withRecipePlanningHistory([pie, toast, stew], plan, outside);
  const names = (found: Recipe[]) => found.map(({ title }) => title);
  assert.deepEqual(names(discoverRecipes(entries, { ...defaultRecipeFilters, sort: 'most-planned' })), ['Stew', 'Pie', 'Toast']);
  assert.deepEqual(names(discoverRecipes(entries, { ...defaultRecipeFilters, hideRecentlyPlanned: true }, '2026-03-31')), ['Toast']);
  const afterRemoval = withRecipePlanningHistory(entries, plan.filter(({ id }) => id !== 'first'), outside);
  assert.deepEqual(names(discoverRecipes(afterRemoval, { ...defaultRecipeFilters, lastPlannedMonthsAgo: 1, minimumTimesPlanned: 1 }, '2026-03-31')), ['Stew']);
  assert.deepEqual(names(discoverRecipes(afterRemoval, { ...defaultRecipeFilters, lastPlannedMonthsAgo: 1 }, '2026-03-27')), []);
  assert.deepEqual(names(discoverRecipes(afterRemoval, { ...defaultRecipeFilters, neverPlanned: true })), ['Toast']);
});

test('recipe categories apply together and match consistently in a saved planner search', () => {
  const entries = [recipe('Apple salad', { categories: { course: 'Light meal', cuisine: 'French', mainIngredient: 'Apple' } }),
    recipe('Apple tart', { categories: { course: 'Dessert', cuisine: 'French', mainIngredient: 'Apple' } }),
    recipe('Apple toast', { categories: { course: 'Light meal', cuisine: 'American', mainIngredient: 'Apple' } }), recipe('Apple bowl')];
  const filters = { ...defaultRecipeFilters, categories: { course: 'LIGHT  MEAL', cuisine: 'French', mainIngredient: 'apple' } };
  assert.deepEqual(discoverRecipes(entries, filters).map(({ title }) => title), ['Apple salad']);
  assert.deepEqual(recipesForPlanning(entries, 'apple', 'saved', [{ id: 'saved', name: 'French apples', filters }]).map(({ title }) => title), ['Apple salad']);
});

test('multi-select recipe filters combine alternatives with required and excluded ingredients', () => {
  const make = (title: string, course: string, labels: string[], names: string[]) => recipe(title, { categories: { course, cuisine: 'Italian' }, labels,
    ingredients: names.map((name) => ({ id: name, name, original: name, section: '', amount: null, unit: '' })) });
  const entries = [make('Alpha soup', 'Lunch', ['Fast'], ['Rice', 'Potato']), make('Zucchini soup', 'Dinner', ['Pantry'], ['Rice', 'Potato', 'Kale']),
    make('Toast', 'Breakfast', ['Fast'], ['Rice', 'Kale']), make('Garlic soup', 'Lunch', ['Fast'], ['Rice', 'Potato', 'Garlic']),
    make('Rice bowl', 'Lunch', ['Slow'], ['Rice', 'Kale']), make('Potato salad', 'Lunch', ['Fast'], ['Potato'])];
  const filters = { ...defaultRecipeFilters, label: 'Legacy label', categories: { course: 'Breakfast', cuisine: 'Italian' },
    categorySelections: { course: ['Lunch', 'Dinner'] }, labels: ['fast', 'Pantry'], includes: 'rice', includesAny: 'potato, kale, potato',
    excludes: 'garlic', sort: 'ingredient-match' as const };
  assert.deepEqual(discoverRecipes(entries, filters).map(({ title }) => title), ['Zucchini soup', 'Alpha soup']);
  assert.deepEqual(discoverRecipes(entries, { ...filters, categorySelections: { course: [] } }).map(({ title }) => title),
    ['Zucchini soup', 'Alpha soup', 'Toast']);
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
