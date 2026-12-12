import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, email = 'cook@example.test') {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
}

test('recipes produce a shopping list and offline manual adds replay once', async ({ page, context, browser }, testInfo) => {
  await signIn(page);
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const recipe = `Ginger rice ${marker}`;
  const ingredient = `rice ${marker}`;
  const manual = `lemons ${marker}`;
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'New recipe' }).click();
  await page.getByLabel('Recipe name').fill(recipe);
  await page.getByLabel('Servings', { exact: true }).fill('2');
  await page.getByLabel('Ingredients', { exact: true }).fill(`1 cup ${ingredient}`);
  await page.getByLabel('Directions', { exact: true }).fill('Cook the rice.');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await page.getByRole('button', { name: recipe }).click();
  await page.getByLabel('Preview servings').fill('4');
  await page.getByRole('button', { name: 'Add to plan' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.locator('.grocery-row').filter({ hasText: ingredient })).toContainText('2 cup');

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Check off ${ingredient}`, exact: true }).click();
  await page.getByLabel('Add grocery item').fill(manual);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(page.getByText('2 pending')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByText(manual, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Uncheck ${ingredient}`, exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();

  const other = await browser.newPage();
  try {
    await signIn(other);
    await other.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(other.getByText(manual, { exact: true })).toHaveCount(1);
    await expect(other.getByRole('button', { name: `Uncheck ${ingredient}`, exact: true })).toBeVisible();
  } finally { await other.close(); }
});

test('workspace content is private to the signed-in account', async ({ page, browser }, testInfo) => {
  await signIn(page);
  const marker = `private ${testInfo.project.name}-${Date.now()}`;
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByLabel('Add grocery item').fill(marker);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  const other = await browser.newPage();
  try {
    await signIn(other, 'other@example.test');
    await other.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(other.getByText(marker, { exact: true })).toHaveCount(0);
  } finally { await other.close(); }
});
