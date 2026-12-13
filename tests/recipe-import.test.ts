import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRecipeLinks } from '../src/lib/client/recipe-links.ts';

test('batch links keep the first source, collapse repeated links, and flag invalid lines', () => {
  assert.deepEqual(parseRecipeLinks(' HTTPS://EXAMPLE.test/recipe#step \r\nhttps://example.test/recipe\n\nfile:///recipe.html\nhttps://user@example.test/recipe\nhttps://example.test/recipe?q=2'), [
    { input: 'HTTPS://EXAMPLE.test/recipe#step', url: 'HTTPS://EXAMPLE.test/recipe#step' },
    { input: 'file:///recipe.html', url: null },
    { input: 'https://user@example.test/recipe', url: null },
    { input: 'https://example.test/recipe?q=2', url: 'https://example.test/recipe?q=2' }
  ]);
});
import { fetchRecipes, parseRecipeJson, parseRecipePage } from '../src/lib/server/recipe-import.ts';

test('a recipe page exposes distinct drafts and retains the originally pasted URL', () => {
  const soup = { '@type': 'Recipe', name: 'Fennel and bean soup', recipeYield: ['4 servings'], image: '/images/soup.jpg',
    recipeCategory: ['', '<span>Soup</span>'], recipeCuisine: 'Spanish',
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
  assert.deepEqual(recipes[1].categories, { course: 'Soup', cuisine: 'Spanish' });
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

test('plain-text durations and exact yields are imported while uncertain ranges stay editable', () => {
  const data = JSON.stringify([
    { '@type': 'Recipe', name: 'Apple turnovers', recipeYield: 'Makes 8', prepTime: '20 minutes', cookTime: '1 hr 5 mins', totalTime: 'PT2H45M' },
    { '@type': 'Recipe', name: 'Ginger snaps', recipeYield: '2 dozen', prepTime: 'PT0S', cookTime: '10–12 minutes' },
    { '@type': 'Recipe', name: 'Mini muffins', recipeYield: [12, '12 large or 24 mini muffins'], cookTime: 'PT12M30S' },
    { '@type': 'Recipe', name: 'Parmesan crisps', recipeYield: '10–14 crisps', prepTime: 'PT' }
  ]);
  const [turnovers, cookies, muffins, crisps] = parseRecipeJson(data);
  assert.equal(turnovers.prepMinutes, 20);
  assert.equal(turnovers.cookMinutes, 65);
  assert.equal(turnovers.totalMinutes, 165);
  assert.deepEqual(turnovers.servings, { numerator: 8, denominator: 1 });
  assert.deepEqual(cookies.servings, { numerator: 24, denominator: 1 });
  assert.equal(cookies.prepMinutes, 0);
  assert.equal(cookies.cookMinutes, null);
  assert.equal(muffins.yieldText, '12 large or 24 mini muffins');
  assert.deepEqual(muffins.servings, { numerator: 12, denominator: 1 });
  assert.equal(muffins.cookMinutes, 13);
  assert.equal(crisps.yieldText, '10–14 crisps');
  assert.equal(crisps.servings, null);
  assert.equal(crisps.prepMinutes, null);
});

test('the importer recognizes structured data when HTML omits quotes around the type', () => {
  const data = JSON.stringify({ '@type': 'Recipe', name: 'Sesame carrots' });
  assert.equal(parseRecipePage(`<script type=application/ld+json class=publisher>${data}</script>`, '')[0]?.title, 'Sesame carrots');
  assert.deepEqual(parseRecipePage(`<script data-type=application/ld+json>${data}</script>`, ''), []);
});

test('a single recipe uses a confirmed visible title when its metadata repeats the branded page title', () => {
  const article = 'A Weeknight Dinner with Lemon Beans | Garden Cookb';
  const beans = { '@type': 'Recipe', name: article, recipeIngredient: ['1 cup white beans'], recipeInstructions: ['Stir in the lemon.'] };
  const toast = { '@type': 'Recipe', name: 'Garlic toast', recipeIngredient: ['2 slices bread'] };
  const header = `<title>${article}</title><meta property="og:site_name" content="Garden Cookbook">
    <meta property="og:title" content="Lemon Beans - Garden Cookbook"><h1>Lemon <span>Beans</span></h1>`;
  const build = (heading: string, data: unknown) => `${heading}<script type="application/ld+json">${JSON.stringify(data)}</script>`;
  const [draft] = parseRecipePage(build(header, beans), 'https://example.test/dinner');
  assert.equal(draft.title, 'Lemon Beans');
  assert.equal(draft.ingredients[0].original, '1 cup white beans');
  assert.deepEqual(parseRecipePage(build(header, [beans, toast]), '').map(({ title }) => title), [article, 'Garlic toast']);
  assert.equal(parseRecipePage(build(header.replace('Lemon <span>Beans</span>', 'Garden notes'), beans), '')[0]?.title, article);
  assert.equal(parseRecipePage(build(header, { ...beans, name: 'Lemon and garlic beans' }), '')[0]?.title, 'Lemon and garlic beans');
});

test('Taste of Home imports the complete numbered recipe card in place of the article directions', () => {
  const url = 'https://www.tasteofhome.com/recipes/fennel-toast/';
  const recipe = { '@type': 'Recipe', name: 'Fennel toast', recipeIngredient: ['2 slices bread'],
    recipeInstructions: [{ text: 'Article instructions.' }] };
  const markup = `<script type="application/ld+json">${JSON.stringify(recipe)}</script>
    <section class="recipe-card-wrap bumblebee-card"><ol class="directions-list">
      <li class="direction-step"><div><span class="step-number">1</span><div>Toast the <strong>bread</strong>.</div></div></li>
      <div class="ad-container"><div>Sponsored content</div></div>
      <li class="direction-step"><div><span class="step-number">2</span><div>Add fennel.<br>Serve warm.</div></div></li>
    </ol></section>`;
  const [draft] = parseRecipePage(markup, url);
  assert.deepEqual(draft.steps, ['Toast the bread.', 'Add fennel. Serve warm.']);
  assert.equal(draft.ingredients[0].original, '2 slices bread');
  assert.equal(draft.sourceUrl, url);
  assert.deepEqual(parseRecipePage(markup.replace('>2</span>', '>3</span>'), url)[0].steps, ['Article instructions.']);
  assert.deepEqual(parseRecipePage(markup.replace('</li>\n    </ol>', '\n    </ol>'), url)[0].steps, ['Article instructions.']);
  assert.deepEqual(parseRecipePage(markup, 'https://example.test/dinner')[0].steps, ['Article instructions.']);
});

test('a refused publisher request preserves the fallback and unsafe redirects stop before fetching', async (context) => {
  const publisher = 'https://www.delish.com/recipe';
  const stub = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(() => fetchRecipes(publisher), /publisher refused this request \(HTTP 403\)/);
  stub.mock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: 'https://example.test/recipe' } }));
  await assert.rejects(() => fetchRecipes(publisher), /site is not supported/);
  assert.equal(stub.mock.callCount(), 2);
});

test('the importer reads XHTML recipe pages and describes unavailable publisher responses', async (context) => {
  const publisher = 'https://www.delish.com/recipe';
  const html = '<script type="application/ld+json">{"@type":"Recipe","name":"Lemon couscous"}</script>';
  const stub = context.mock.method(globalThis, 'fetch', async () => new Response(html, { headers: { 'content-type': 'application/xhtml+xml; charset=UTF-8' } }));
  assert.equal((await fetchRecipes(publisher))[0]?.title, 'Lemon couscous');

  stub.mock.mockImplementation(async () => new Response(null, { status: 402 }));
  await assert.rejects(() => fetchRecipes(publisher), /Payment Required \(HTTP 402\)/);
  stub.mock.mockImplementation(async () => new Response(null, { status: 406 }));
  await assert.rejects(() => fetchRecipes(publisher), /declined the request for this page \(HTTP 406\)/);

  stub.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  await assert.rejects(() => fetchRecipes(publisher), /could not find this recipe page \(HTTP 404\)/);
  stub.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(() => fetchRecipes(publisher), /limiting requests \(HTTP 429\)/);
  stub.mock.mockImplementation(async () => new Response(html, { headers: { 'content-type': 'text/plain' } }));
  await assert.rejects(() => fetchRecipes(publisher), /returned an unsupported page format/);
  stub.mock.mockImplementation(async () => { throw new TypeError('Upstream connection failed'); });
  await assert.rejects(() => fetchRecipes(publisher), { message: 'Fork It could not connect to the publisher.' });
});
