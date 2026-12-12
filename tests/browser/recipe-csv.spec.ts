import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { Recipe, WorkspaceView } from '../../src/lib/domain/model';

async function library(page: Page, email: string) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
}

async function chooseFile(page: Page, buffer: Buffer) {
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Recipe CSV').setInputFiles({ name: 'recipes.csv', mimeType: 'text/csv', buffer });
  return page.getByRole('dialog');
}

async function storedRecipes(page: Page): Promise<Recipe[]> {
  const response = await page.request.get('/api/workspace');
  expect(response.ok()).toBe(true);
  return ((await response.json()) as WorkspaceView).recipes;
}

test('reviews a migration, retries an interrupted save, and restores its exported recipe in another kitchen', async ({ page, browser }, testInfo) => {
  const sample = `${testInfo.project.name}-${Date.now()}`;
  const title = `Fennel beans ${sample}`;
  const source = `https://example.test/recipes/${sample}`;
  const second = `Lemon toast ${sample}`;
  const contents = [
    'Title,Url,Ingredients,Directions,Servings,Notes,Tags,Rating,Private',
    `"${title}",${source},"Beans:\n1 1/2 cups white beans\nTopping:\n1 tsp fennel","Warm the beans.\nToast the fennel.",3,"Serve warm.","Pantry, Lunch",4,true`,
    `${second},${source}-second,2 slices bread,Toast the bread.,2,,,,`,
    `Duplicate ${sample},${source},,,,,,,`,
    `Invalid URL ${sample},invalid,,,,,,,`,
    `Broken ${sample}`
  ].join('\r\n');

  await library(page, 'csv-source@example.test');
  const dialog = await chooseFile(page, Buffer.from(contents));
  await expect(dialog.getByRole('status')).toHaveText('2 of 5 selected');
  await expect(dialog.getByRole('checkbox', { name: `Duplicate ${sample}` })).not.toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: `Invalid URL ${sample}` })).toBeDisabled();
  await expect(dialog.getByText('Row 5. Enter a valid recipe URL.')).toBeVisible();
  await expect(dialog.getByText('Row 6. Column count differs from the header.')).toBeVisible();

  await page.evaluate(() => {
    const fetchNormally = window.fetch.bind(window);
    let interrupted = false;
    window.fetch = async (input, options) => {
      const response = await fetchNormally(input, options);
      if (!interrupted && input === '/api/workspace' && options?.method === 'POST' && response.ok) {
        interrupted = true;
        throw new TypeError('Simulated lost response');
      }
      return response;
    };
  });
  await dialog.getByRole('button', { name: 'Import selected recipes' }).click();
  await expect(dialog.getByText(/Row 2 couldn’t be imported/)).toBeVisible();
  await expect(dialog.getByText('2 of 5 selected', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Import selected recipes' }).click();
  await expect(page.getByText('Imported 2 recipes.')).toBeVisible();
  const original = (await storedRecipes(page)).filter((recipe) => recipe.sourceUrl === source);
  expect(original).toHaveLength(1);
  expect((await storedRecipes(page)).filter((recipe) => recipe.sourceUrl === `${source}-second`)).toHaveLength(1);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export recipes' }).click();
  const file = await (await download).path();
  expect(file).toBeTruthy();
  const other = await browser.newPage();
  await library(other, 'csv-target@example.test');
  const restore = await chooseFile(other, await readFile(file!));
  await expect(restore.getByRole('checkbox', { name: title, exact: true })).toBeChecked();
  await restore.getByRole('button', { name: 'Import selected recipes' }).click();
  await expect(restore).toBeHidden();
  const restored = (await storedRecipes(other)).find((recipe) => recipe.sourceUrl === source);
  expect(restored).toMatchObject({
    title, sourceUrl: source, servings: { numerator: 3, denominator: 1 },
    ingredients: [{ section: 'Beans', original: '1 1/2 cups white beans' }, { section: 'Topping', original: '1 tsp fennel' }],
    steps: ['Warm the beans.', 'Toast the fennel.'], prepNotes: 'Serve warm.', labels: ['Pantry', 'Lunch'], onlyMe: true, rating: 4
  });
  await other.close();
});
