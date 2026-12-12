import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, email = 'cook@example.test') {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
}

function requestOn(page: Page, path: string, method = 'GET', body?: unknown) {
  return page.evaluate(async ({ path, method, body }) => {
    const result = await fetch(path, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    return { status: result.status, text: await result.text() };
  }, { path, method, body });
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

test('freezer reservations are bounded and calendar links are revocable', async ({ page }, testInfo) => {
  await signIn(page);
  const marker = `Freezer soup ${testInfo.project.name}-${Date.now()}`;
  const request = (path: string, method = 'GET', body?: unknown) => requestOn(page, path, method, body);
  const apply = async (change: Record<string, unknown>) => {
    const response = await request('/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    return JSON.parse(response.text) as { status: string };
  };
  const snapshot = JSON.parse((await request('/api/workspace')).text);
  const day = snapshot.groceries.start as string;
  const recipeId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const freezerEntry = crypto.randomUUID();
  expect((await apply({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title: marker, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '', prepMinutes: null, cookMinutes: null,
    ingredients: [{ id: crypto.randomUUID(), section: '', original: '2 cups broth', name: 'broth', amount: { numerator: 2, denominator: 1 }, unit: 'cup' }], steps: ['Warm the broth.'], prepNotes: ''
  } })).status).toBe('applied');
  expect((await apply({ type: 'freezer-prep', id: batchId, recipeId, day, slot: 'Dinner', portions: 3, addPrepMeal: false })).status).toBe('applied');
  expect((await apply({ type: 'freezer-plan', id: freezerEntry, batchId, day, slot: 'Dinner', portions: 2 })).status).toBe('applied');
  expect((await apply({ type: 'freezer-plan', id: crypto.randomUUID(), batchId, day, slot: 'Dinner', portions: 2 })).status).toBe('review');
  const placed = JSON.parse((await request('/api/workspace')).text);
  expect(placed.freezer.find((batch: { id: string }) => batch.id === batchId).available).toBe(1);
  const share = await request('/api/calendar-feed', 'POST');
  const url = new URL(JSON.parse(share.text).url);
  expect((await request(url.pathname)).text).toContain(marker);
  expect((await request('/api/calendar-feed', 'DELETE')).status).toBe(200);
  expect((await request(url.pathname)).status).toBe(404);
  expect((await apply({ type: 'plan-remove', id: freezerEntry, expectedVersion: 0 })).status).toBe('applied');
  const removed = JSON.parse((await request('/api/workspace')).text);
  expect(removed.freezer.find((batch: { id: string }) => batch.id === batchId).available).toBe(3);
  expect(removed.plan.some((entry: { title: string }) => entry.title === `Thaw ${marker}`)).toBe(false);
});

test('household invitation and explicit recipe sharing respect revocation and privacy', async ({ page, browser }, testInfo) => {
  await signIn(page);
  const owner = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const id = crypto.randomUUID();
  const title = `Private orange cake ${testInfo.project.name}-${Date.now()}`;
  const command = (change: Record<string, unknown>) => requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: owner.workspaceId, change });
  const imageUrl = await page.evaluate(async (workspace) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the test photo');
    context.fillStyle = '#fa0';
    context.fillRect(0, 0, 12, 12);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg'));
    const response = await fetch(`/api/recipe-photo?workspace=${workspace}`, { method: 'POST', body: blob });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    return result.url as string;
  }, owner.workspaceId);
  expect(imageUrl).toMatch(/^\/api\/recipe-photo/);
  expect((await command({ type: 'recipe-save', id, expectedRevision: null, labels: [], personalNotes: 'personal note', content: {
    title, description: '', sourceUrl: '', imageUrl, servings: null, yieldText: '', prepMinutes: null, cookMinutes: null, ingredients: [], steps: [], prepNotes: ''
  } })).status).toBe(200);
  const invitation = await requestOn(page, '/api/households', 'POST', { action: 'invite', workspace: owner.workspaceId });
  expect(invitation.status).toBe(200);
  const join = new URL(JSON.parse(invitation.text).url).searchParams.get('join');
  const shared = await requestOn(page, '/api/shares', 'POST', { action: 'create', workspace: owner.workspaceId, kind: 'recipe', id });
  expect(shared.status).toBe(200);
  const token = new URL(JSON.parse(shared.text).url).searchParams.get('share');

  const other = await browser.newPage();
  try {
    await signIn(other, 'other@example.test');
    const member = JSON.parse((await requestOn(other, '/api/workspace')).text);
    const path = `/api/workspace?workspace=${owner.workspaceId}`;
    expect((await requestOn(other, path)).status).toBe(403);
    const preview = await requestOn(other, `/api/shares?token=${token}`);
    expect(preview.status).toBe(200);
    expect(preview.text).toContain(title);
    expect(preview.text).not.toContain('personal note');
    expect(preview.text).not.toContain('/api/recipe-photo');
    expect((await requestOn(other, '/api/households', 'POST', { action: 'accept', token: join })).status).toBe(200);
    expect((await requestOn(other, '/api/households', 'POST', { action: 'accept', token: join })).status).toBe(404);
    expect((await requestOn(other, path)).text).toContain(title);
    expect((await requestOn(other, imageUrl)).status).toBe(200);
    const privacy = await command({ type: 'recipe-privacy', id, onlyMe: true });
    expect(JSON.parse(privacy.text).status).toBe('applied');
    expect((await requestOn(other, path)).text).not.toContain(title);
    expect((await requestOn(other, imageUrl)).status).toBe(404);
    expect((await requestOn(other, `/api/shares?token=${token}`)).status).toBe(404);
    expect((await requestOn(page, '/api/households', 'POST', { action: 'remove-member', workspace: owner.workspaceId, member: member.accountId })).status).toBe(200);
    expect((await requestOn(other, path)).status).toBe(403);
  } finally { await other.close(); }
});
