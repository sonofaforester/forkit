import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportRecipes, importRecipes } from '../src/lib/client/recipe-csv.ts';
import type { Recipe } from '../src/lib/domain/model.ts';

test('Plan to Eat CSV preview retains multiline contents, discovers duplicates and flags malformed rows', async () => {
  const header = 'Title,Course,Cuisine,Main Ingredient,Url,Prep Time,Cook Time,Servings,Ingredients,Directions,Tags,Rating,Private,Calories,Carbohydrate,Protein,Fat';
  const row = '"Red bean toast",Lunch,Spanish,Beans,https://example.com/beans,00:10:00,1 hr 5 min,4,"Beans:\n1 cup red beans\n1 tsp oil","Warm the beans.\nSpread on toast.","Fast, Pantry",4,true,302,30 g,15 g,8 g';
  const rows = await importRecipes([header, row, 'Only a title', row].join('\r\n'));
  assert.deepEqual(rows.map(({ selected }) => selected), [true, false, false]);
  assert.match(rows[1].error ?? '', /Column count/);
  assert.match(rows[2].error ?? '', /already appears/);
  assert.deepEqual(rows[0].recipe.steps, ['Warm the beans.', 'Spread on toast.']);
  assert.equal(rows[0].recipe.ingredients[0].section, 'Beans');
  assert.deepEqual(rows[0].labels, ['Fast', 'Pantry']);
  assert.deepEqual(rows[0].recipe.categories, { course: 'Lunch', cuisine: 'Spanish', mainIngredient: 'Beans' });
  assert.equal(rows[0].rating, 4);
  assert.equal(rows[0].onlyMe, true);
  assert.equal(rows[0].recipe.prepMinutes, 10);
  assert.equal(rows[0].recipe.cookMinutes, 65);
  assert.equal(rows[0].recipe.totalMinutes, null);
  assert.equal(rows[0].recipe.nutrition?.carbs, 30);
});

test('Fork It CSV round-trips recipe content, privacy and rating', async () => {
  const [source] = await importRecipes('Title,Url,Ingredients,Directions,Rating,Private,Total Time,Serves\n"=Toast",https://example.com/toast,"Topping:\n1 tbsp jam\n#\n2 slices bread","Serve.\nEnjoy.",5,yes,01:15:00,1.000001');
  const recipe: Recipe = { ...source.recipe, labels: source.labels, rating: source.rating, onlyMe: source.onlyMe, id: 'recipe', revisionId: 'revision', queued: false, personalNotes: '',
    categories: { course: 'Breakfast', cuisine: 'French', mainIngredient: 'Bread' },
    prepReminders: [{ id: crypto.randomUUID(), daysBefore: 2, text: 'Mix honey, oil, and "whole-grain" mustard.' }] };
  const [imported] = await importRecipes(exportRecipes([recipe]));
  assert.equal(imported.recipe.sourceUrl, recipe.sourceUrl);
  assert.equal(imported.recipe.title, '=Toast');
  assert.deepEqual(imported.recipe.steps, recipe.steps);
  assert.deepEqual(imported.recipe.ingredients.map(({ section, original }) => [section, original]), [['Topping', '1 tbsp jam'], ['', '2 slices bread']]);
  assert.equal(imported.rating, 5);
  assert.equal(imported.onlyMe, true);
  assert.equal(imported.recipe.totalMinutes, 75);
  assert.deepEqual(imported.recipe.prepReminders, recipe.prepReminders);
  assert.deepEqual(imported.recipe.categories, recipe.categories);
  assert.deepEqual(imported.labels, recipe.labels);
  assert.deepEqual(imported.recipe.servings, { numerator: 1_000_001, denominator: 1_000_000 });
});

test('the preview rejects unsavable rows without marking later valid sources as duplicates', async () => {
  const rows = await importRecipes([
    'Title,Source URL,Prep Time',
    'Bad duration,https://example.test/beans,10081',
    'Bad URL,beans,10',
    'Beans,https://example.test/beans,10',
    'Duplicate,https://example.test/beans,10'
  ].join('\n'));
  assert.deepEqual(rows.map(({ selected, duplicate, error }) => [selected, duplicate, error]), [
    [false, false, 'Check the value in the prep minutes field.'],
    [false, false, 'Enter a valid recipe URL.'],
    [true, false, undefined],
    [false, true, 'Source URL already appears in the library or this file.']
  ]);
});
