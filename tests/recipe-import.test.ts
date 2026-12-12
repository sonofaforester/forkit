import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRecipeJson, parseRecipePage } from '../src/lib/server/recipe-import.ts';

test('a recipe page exposes distinct drafts and retains the originally pasted URL', () => {
  const soup = { '@type': 'Recipe', name: 'Fennel and bean soup', recipeYield: ['4 servings'], image: '/images/soup.jpg',
    recipeIngredient: ['Soup:', '1 ½ cups cooked beans', 'Topping:', '¼ tsp fennel seeds'],
    recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ text: 'Warm the beans.' }, { text: 'Toast the fennel.' }] }] };
  const toast = { '@type': ['Thing', 'https://schema.org/Recipe'], name: 'Lemon toast', recipeIngredient: ['1 slice bread'],
    recipeInstructions: 'Toast the bread.<br>Rub with lemon.', recipeNotes: 'Serve immediately.' };
  const graph = { '@graph': [{ '@type': 'WebPage', mainEntity: toast }, soup] };
  const html = `<script type="application/ld+json">broken</script><script type="application/ld+json">${JSON.stringify(graph)}</script><script type="application/ld+json">${JSON.stringify(soup)}</script>`;
  const original = 'https://example.test/latest?ref=meal';
  const recipes = parseRecipePage(html, 'https://www.example.test/spring', original);
  assert.deepEqual(recipes.map(({ title }) => title), ['Lemon toast', 'Fennel and bean soup']);
  assert.ok(recipes.every(({ sourceUrl }) => sourceUrl === original));
  assert.deepEqual(recipes[0].steps, ['Toast the bread.', 'Rub with lemon.']);
  assert.equal(recipes[0].prepNotes, 'Serve immediately.');
  assert.deepEqual(recipes[1].steps, ['Warm the beans.', 'Toast the fennel.']);
  assert.deepEqual(recipes[1].servings, { numerator: 4, denominator: 1 });
  assert.equal(recipes[1].imageUrl, 'https://www.example.test/images/soup.jpg');
  assert.deepEqual(recipes[1].ingredients.map(({ original, section }) => [original, section]), [['1 ½ cups cooked beans', 'Soup'], ['¼ tsp fennel seeds', 'Topping']]);
});

test('incomplete dishes remain editable and the picker has a bounded size', () => {
  const data = JSON.stringify(Array.from({ length: 25 }, (_, index) => ({ '@type': 'Recipe', name: `Toast ${index}` })));
  const recipes = parseRecipeJson(data);
  assert.equal(recipes.length, 20);
  assert.equal(recipes[0].prepMinutes, null);
  assert.deepEqual(recipes[0].ingredients, []);
  assert.deepEqual(recipes[0].steps, []);
});
