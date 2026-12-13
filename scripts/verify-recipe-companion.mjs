import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const origin = 'http://127.0.0.1:4173';
const targets = [
  ['Allrecipes', 'https://www.allrecipes.com/recipe/10813/best-chocolate-chip-cookies/'],
  ['Serious Eats', 'https://www.seriouseats.com/the-food-lab-best-chocolate-chip-cookie-recipe'],
  ['Food Network', 'https://www.foodnetwork.com/recipes/food-network-kitchen/classic-chocolate-chip-cookies-3363895'],
  ['The Kitchn', 'https://www.thekitchn.com/recipe-deep-dish-chocolate-chip-cookies-recipes-from-the-kitchn-190069'],
  ['RecipeTin Eats', 'https://www.recipetineats.com/chocolate-chip-cookies/'],
  ['Food & Wine', 'https://www.foodandwine.com/recipes/brown-butter-chocolate-chip-cookies'],
  ['Southern Living', 'https://www.southernliving.com/recipes/all-time-favorite-chocolate-chip-cookies'],
  ['The Pioneer Woman', 'https://www.thepioneerwoman.com/food-cooking/recipes/a62671891/chocolate-chip-cookies-recipe/']
];

const temp = await mkdtemp(join(tmpdir(), 'fork-it-companion-'));
let context;
let passed = 0;
let tested = 0;

try {
  const extension = join(temp, 'extension');
  await cp(fileURLToPath(new URL('../desktop-companion/', import.meta.url)), extension, { recursive: true });
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.content_scripts[0].matches = [`${origin}/*`];
  await writeFile(manifestPath, JSON.stringify(manifest));

  context = await chromium.launchPersistentContext(join(temp, 'profile'), {
    channel: 'chromium',
    headless: process.env.FORK_IT_COMPANION_HEADED !== '1',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const page = context.pages()[0];
  await page.goto(origin);
  await page.getByLabel('Email').fill('cook@example.test');
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Meal plan' }).waitFor();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();

  const selected = targets.filter(([name]) => !process.argv[2] || name === process.argv[2]);
  assert.ok(selected.length, 'Choose a publisher from the validation set.');
  tested = selected.length;
  for (const [publisher, url] of selected) {
    const before = new Set(context.pages());
    const dialog = page.getByRole('dialog');
    try {
      await page.getByRole('button', { name: 'Paste link', exact: true }).click();
      await dialog.getByLabel('Recipe link', { exact: true }).fill(url);
      const imported = page.waitForResponse((response) => response.url() === `${origin}/api/recipe-import`, { timeout: 23000 });
      await dialog.getByRole('button', { name: 'Import link', exact: true }).click();
      const response = await imported;
      const request = response.request().postDataJSON();
      assert.equal(request.format, 'json', 'Paste Link must submit browser-captured JSON');
      assert.equal(request.sourceUrl, url);
      assert.equal(response.status(), 200);
      const { recipes } = await response.json();
      assert.ok(recipes[0].ingredients.length && recipes[0].steps.length, 'The draft must contain ingredients and directions');
      await dialog.getByLabel('Recipe name').waitFor({ timeout: 4000 });
      assert.equal(await dialog.getByLabel('Recipe name').inputValue(), recipes[0].title);
      passed++;
      console.log(`${publisher} | ${recipes[0].title} | ${recipes[0].ingredients.length} ingredients | ${recipes[0].steps.length} steps`);
    } catch (cause) {
      const notices = await dialog.getByRole('status').allTextContents().catch(() => []);
      const opened = await Promise.all(context.pages().filter((tab) => !before.has(tab)).map(async (tab) =>
        `${await tab.title().catch(() => '')} (${tab.url()})`));
      console.log(`${publisher} | failed | ${notices.join(' ') || cause.message.split('\n')[0]} | ${opened.join(', ')}`);
    } finally {
      if (await dialog.getByRole('button', { name: 'Cancel', exact: true }).isVisible()) {
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      } else if (await dialog.getByRole('button', { name: 'Close', exact: true }).isVisible()) {
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      }
      for (const tab of context.pages()) if (!before.has(tab)) await tab.close();
    }
  }
} finally {
  if (context) await context.close();
  if (dirname(resolve(temp)) === resolve(tmpdir()) && basename(temp).startsWith('fork-it-companion-')) {
    await rm(temp, { recursive: true, force: true });
  }
}

console.log(`${passed}/${tested} verified through Paste Link`);
if (passed !== tested) process.exitCode = 1;
