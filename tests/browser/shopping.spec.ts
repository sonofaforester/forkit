import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { addDays, displayDay, localDay, weekStart } from '../../src/lib/domain/dates';
import type { Change } from '../../src/lib/domain/commands';
import { groceryRows, type ArchivedRecipePage, type RecipeContent, type WorkspaceView } from '../../src/lib/domain/model';

async function submitCredentials(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function signIn(page: Page, email = 'cook@example.test') {
  await page.goto('/');
  await submitCredentials(page, email);
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
}

function requestOn(page: Page, path: string, method = 'GET', body?: unknown) {
  return page.evaluate(async ({ path, method, body }) => {
    const result = await fetch(path, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    return { status: result.status, text: await result.text() };
  }, { path, method, body });
}

async function openRecipeSection(target: Page | Locator, name: string) {
  const summary = target.getByText(name, { exact: true });
  if (!await summary.evaluate((element) => element.closest('details')?.open)) await summary.click();
}

async function downloadPdf(page: Page, section: Locator, name: string) {
  await section.getByRole('button', { name: 'Prepare PDF', exact: true }).click();
  const event = page.waitForEvent('download');
  await section.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await event;
  expect(download.suggestedFilename()).toBe(name);
  const contents = await readFile((await download.path())!);
  expect(contents.subarray(0, 5).toString()).toBe('%PDF-');
  expect(contents.subarray(-12).toString()).toContain('%%EOF');
  expect(contents.byteLength).toBeGreaterThan(1000);
  return contents;
}

function uploadTestPhoto(page: Page, workspace: string, color: string) {
  return page.evaluate(async ({ workspace, color }) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const drawing = canvas.getContext('2d');
    if (!drawing) throw new Error('Could not prepare the test photo');
    drawing.fillStyle = color;
    drawing.fillRect(0, 0, 12, 12);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg'));
    const response = await fetch(`/api/recipe-photo?workspace=${workspace}`, { method: 'POST', body: blob });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    return result.url as string;
  }, { workspace, color });
}

test('planner, recipes, and groceries pass automated accessibility checks', async ({ page }) => {
  await signIn(page);
  const check = async (state: string) => {
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const failures = results.violations.map(({ id, nodes }) => ({ id, count: nodes.length, example: nodes[0]?.target, summary: nodes[0]?.failureSummary }));
    expect(failures, state).toEqual([]);
  };
  await check('Planner');
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await check('Recipe library');
  const trigger = page.getByRole('button', { name: 'New recipe' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await check('Recipe editor');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await check('Grocery list');
});

test('main screens fit the viewport and keep primary actions near the top', async ({ page }, testInfo) => {
  await signIn(page);
  const phone = testInfo.project.name === 'iphone-webkit';
  const fits = () => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  const navigation = page.locator('.navigation');
  await expect(navigation).toHaveCSS('position', phone ? 'fixed' : 'sticky');
  await fits();
  const { columns, days } = await page.locator('.week-grid').evaluate((grid) => ({
    columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
    days: grid.children.length
  }));
  expect(columns).toBe(phone ? 1 : 7);
  expect(days).toBe(7);

  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Recipes', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paste link', exact: true })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'New recipe', exact: true })).toBeInViewport();
  await fits();

  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add item', exact: true })).toBeInViewport();
  await fits();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible();
  await fits();
});

test('recipe camera and photo picker can review and save a Gemini draft', async ({ page }, testInfo) => {
  const title = `Lemon tahini beans ${testInfo.project.name} ${Date.now()}`;
  await page.addInitScript((recipeTitle) => {
    const request = window.fetch.bind(window);
    let scans = 0;
    window.fetch = async (input, options) => {
      if (input === '/api/recipe-scan') {
        const { photos, consent } = JSON.parse(String(options?.body));
        if (consent !== true || photos.length !== 1 || !photos[0].startsWith('/9j/')) {
          return Response.json({ message: 'The scan did not send the expected JPEG and consent.' }, { status: 400 });
        }
        if (++scans === 1) return Response.json({ message: 'Gemini’s free scan quota is used up.' }, { status: 429 });
        return Response.json({ unreadable: true, recipe: {
          title: recipeTitle, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 },
          yieldText: '', prepMinutes: 10, cookMinutes: null, ingredients: [
            { id: crypto.randomUUID(), original: '1 1/2 tbsp lemon juice', name: 'lemon juice', section: 'Dressing', amount: { numerator: 3, denominator: 2 }, unit: 'tbsp' }
          ], steps: ['Toss the beans with the dressing.'], prepNotes: ''
        } });
      }
      const response = await request(input, options);
      return input === '/api/session' && (!options?.method || options.method === 'GET')
        ? Response.json({ ...await response.json(), geminiScanAvailable: true }) : response;
    };
  }, title);
  await signIn(page);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Scan recipe', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Take photo' })).toBeVisible();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.locator('input[capture="environment"]').setInputFiles({ name: 'recipe-card.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const read = dialog.getByRole('button', { name: 'Read with Gemini' });
  await expect(read).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /share these photos with Google/ }).check();
  await read.click();
  await expect(dialog.getByRole('alert')).toContainText('free scan quota');
  await expect(dialog.getByRole('button', { name: 'Read on this device' })).toBeEnabled();
  await read.click();
  await expect(dialog.getByRole('heading', { name: 'Review recipe' })).toBeFocused();
  await expect(dialog.getByLabel('Recipe name')).toHaveValue(title);
  await expect(dialog.getByLabel('Ingredients', { exact: true })).toHaveValue('# Dressing\n1 1/2 tbsp lemon juice');
  await expect(dialog.getByLabel('Directions', { exact: true })).toHaveValue('Toss the beans with the dressing.');
  await expect(dialog.getByText(/some text was hard to read/i)).toBeVisible();
  await dialog.getByRole('button', { name: 'Save recipe' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: title, exact: true }).click();
  await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
});

test('on-device recipe scanning reuses the scanner files offline', async ({ page, context }) => {
  await signIn(page);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Scan recipe', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 920;
    canvas.height = 260;
    const drawing = canvas.getContext('2d')!;
    drawing.fillStyle = 'white';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.fillStyle = 'black';
    drawing.font = '32px sans-serif';
    ['Lemon Rice', 'Ingredients', '1 cup rice', 'Directions', 'Cook until tender.'].forEach((line, index) =>
      drawing.fillText(line, 30, 45 + index * 45));
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.locator('input[multiple]').setInputFiles({ name: 'lemon-rice.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const read = dialog.getByRole('button', { name: 'Read on this device' });
  const scanned = dialog.getByLabel('Scanned recipe text');
  await read.click();
  await expect(scanned).toHaveValue(/lemon rice/i, { timeout: 20_000 });
  await context.setOffline(true);
  await read.click();
  await expect(scanned).toHaveValue(/cook until tender/i, { timeout: 15_000 });
});

test('recipe editor keeps its actions visible and short phone tasks open as sheets', async ({ page }, testInfo) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'New recipe', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New recipe' });
  const title = dialog.getByRole('heading', { name: 'New recipe' });
  const save = dialog.getByRole('button', { name: 'Save recipe' });
  const scroller = dialog.locator('.dialog-scroll');
  const bounds = (await dialog.boundingBox())!;
  const content = (await scroller.boundingBox())!;
  const phone = testInfo.project.name === 'iphone-webkit';
  const viewport = await page.evaluate(() => window.visualViewport!.height);

  if (phone) {
    expect(bounds.height).toBeCloseTo(viewport, 0);
    await expect(dialog.getByText('Recipe details', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Description')).toBeHidden();
  } else {
    expect(content.x - bounds.x).toBeGreaterThanOrEqual(10);
    expect(bounds.x + bounds.width - content.x - content.width).toBeGreaterThanOrEqual(10);
    expect(bounds.y + bounds.height - content.y - content.height).toBeGreaterThanOrEqual(10);
  }

  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(dialog.getByLabel('Recipe name')).toBeFocused();
  await openRecipeSection(dialog, 'Notes and nutrition');
  await dialog.getByLabel('Personal notes').scrollIntoViewIfNeeded();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await expect(save).toBeInViewport({ ratio: 1 });
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: 'Change dates', exact: true }).click();
  const dates = page.getByRole('dialog', { name: 'Shopping dates' });
  const sheet = (await dates.boundingBox())!;
  if (phone) {
    expect(sheet.height).toBeLessThan(viewport - 50);
    expect(sheet.y + sheet.height).toBeCloseTo(viewport, 0);
  }
  await expect(dates.getByRole('button', { name: 'Update dates' })).toBeInViewport({ ratio: 1 });
});

test('sample recipes open as editable drafts and generate groceries from an offline plan', async ({ page, context }, testInfo) => {
  await signIn(page, `samples-${testInfo.project.name}@example.test`);
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const sampleTitle = 'Lemon chickpea crunch bowls';
  const marker = crypto.randomUUID().slice(0, 8);
  const title = `Lunch bowls ${marker}`;
  const ingredient = `plums ${marker}`;
  const samples = page.getByRole('button', { name: 'Sample recipes', exact: true });
  const library = page.getByRole('button', { name: 'Recipes', exact: true });
  const dialog = page.getByRole('dialog');
  const chooseSample = async () => {
    await samples.focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('heading', { name: 'Sample recipes', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: `Review recipe for ${sampleTitle}`, exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Review recipe', exact: true })).toBeFocused();
    await expect(dialog.getByLabel('Recipe name')).toHaveValue(sampleTitle);
    await expect(dialog.getByLabel('Servings', { exact: true })).toHaveValue('4/1');
    await expect(dialog.getByLabel('Ingredients', { exact: true })).toHaveValue(/# Lemon dressing/);
  };
  await library.click();
  await chooseSample();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(samples).toBeFocused();
  expect((await load()).recipes.map(({ id }) => id).sort()).toEqual(initial.recipes.map(({ id }) => id).sort());

  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await library.click();
  await chooseSample();
  await dialog.getByLabel('Recipe name').fill(title);
  const ingredients = dialog.getByLabel('Ingredients', { exact: true });
  await ingredients.fill(`${await ingredients.inputValue()}\n4 ${ingredient}`);
  await dialog.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await dialog.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await dialog.getByLabel('Date', { exact: true }).fill(initial.groceries.start);
  await dialog.getByLabel('Servings', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const row = page.locator('.grocery-row').filter({ hasText: ingredient });
  await expect(row.locator('.grocery-amount')).toHaveText('2');
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const synced = await load();
  const saved = synced.recipes.filter((recipe) => recipe.title === title);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    servings: { numerator: 4, denominator: 1 },
    ingredients: expect.arrayContaining([expect.objectContaining({ name: ingredient, amount: { numerator: 4, denominator: 1 } })])
  });
  expect(synced.plan.filter((entry) => entry.title === title)).toEqual([
    expect.objectContaining({ revisionId: saved[0].revisionId, servings: { numerator: 2, denominator: 1 } })
  ]);
});

test('Google sign-in handles cancel and retry, retains intended links, and uses the verified account', async ({ page, browser }) => {
  const emailPage = await browser.newPage();
  await signIn(emailPage);
  const emailWorkspace = JSON.parse((await requestOn(emailPage, '/api/workspace')).text);
  await emailPage.close();

  await page.goto(`/?join=${'a'.repeat(64)}&share=${'b'.repeat(64)}`);
  const google = page.getByRole('button', { name: 'Continue with Google' });
  await google.click();
  await expect(page.getByRole('heading', { name: 'Google test provider' })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel Google sign-in' }).click();
  await expect(page.getByText('Google sign-in was canceled. You can try again.')).toBeVisible();
  await expect(page.getByText('Sign in or create an account to accept a household invitation.')).toBeVisible();

  await google.click();
  await page.getByRole('link', { name: 'Return an invalid code' }).click();
  await expect(page.getByText('Sign-in could not be completed. Try again or use your email and password.')).toBeVisible();

  await google.click();
  await page.getByRole('link', { name: 'Continue as the test cook' }).click();
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review shared item' })).toBeVisible();
  const workspace = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(workspace.accountId).toBe(emailWorkspace.accountId);
  expect(workspace.workspaceId).toBe(emailWorkspace.workspaceId);
  const sessionCookies = (await page.context().cookies()).filter(({ name }) => /-auth-token(?:\.\d+)?$/.test(name));
  expect(sessionCookies.length).toBeGreaterThan(0);
  for (const { value, httpOnly } of sessionCookies) {
    expect(httpOnly).toBe(true);
    expect(Buffer.from(value.replace(/^base64-/, ''), 'base64url').toString()).not.toContain('fixture-google');
  }
});

test('recipe bookmarks survive offline reloads and sync with newly created recipes', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const title = `Crispy chickpeas ${crypto.randomUUID().slice(0, 8)}`;
  const library = page.getByRole('button', { name: 'Recipes', exact: true });
  const filter = page.getByRole('button', { name: 'Queue', exact: true });
  const bookmark = page.getByRole('button', { name: `Bookmark ${title}`, exact: true });
  const dialog = page.getByRole('dialog');
  await library.click();
  await expect(page.getByRole('heading', { name: 'Recipes', exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'New recipe', exact: true }).click();
  await dialog.getByLabel('Recipe name').fill(title);
  await dialog.getByLabel('Directions').fill('Roast until crisp.');
  await dialog.getByRole('button', { name: 'Save recipe' }).click();
  await expect(bookmark).toHaveAttribute('aria-pressed', 'false');
  await bookmark.click();
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();

  await page.reload();
  await library.click();
  await filter.click();
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
  await bookmark.focus();
  await bookmark.press('Enter');
  await expect(bookmark).toHaveCount(0);
  await expect(filter).toBeFocused();
  await filter.click();
  await page.getByRole('button', { name: title, exact: true }).click();
  await dialog.getByRole('button', { name: 'Add to queue', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Remove from queue', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(bookmark).toHaveAttribute('aria-pressed', 'true');

  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const synced: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const recipe = synced.recipes.find((recipe) => recipe.title === title);
  expect(recipe).toMatchObject({ queued: true });
  const cleanup = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: synced.workspaceId,
    change: { type: 'recipe-queue', id: recipe!.id, queued: false } });
  expect(JSON.parse(cleanup.text)).toEqual({ status: 'applied' });
});

test('the planner uses the Queue offline and clears only scheduled bookmarks in a date range', async ({ page, context }, testInfo) => {
  await signIn(page, 'offline-planner@example.test');
  const date = localDay();
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${date}`)).text);
  const initial = await load();
  const suffix = `${testInfo.project.name} ${Date.now()}`;
  const todayRecipe = `Ginger rice ${suffix}`;
  const laterRecipe = `Lime beans ${suffix}`;
  const libraryRecipe = `Roast peppers ${suffix}`;
  const privateRecipe = `Private ginger rice ${suffix}`;
  const ids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const command = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  for (const [index, title] of [todayRecipe, laterRecipe, libraryRecipe, privateRecipe].entries()) {
    await command({ type: 'recipe-save', id: ids[index], expectedRevision: null, initiallyPrivate: index === 3, personalNotes: '', labels: [], content: {
      title, description: '', imageUrl: '', sourceUrl: '', servings: { numerator: 2, denominator: 1 }, yieldText: '',
      prepMinutes: null, cookMinutes: 20, ingredients: [], steps: ['Cook until tender.'], prepNotes: ''
    } });
  }
  await command({ type: 'recipe-queue', id: ids[0], queued: true });
  await command({ type: 'recipe-queue', id: ids[1], queued: true });
  await command({ type: 'recipe-rate', id: ids[0], rating: 4 });
  await command({ type: 'recipe-rate', id: ids[3], rating: 5 });
  const savedSearch = { id: crypto.randomUUID(), name: `Favorites ${suffix}` };
  await command({ type: 'search-save', ...savedSearch, filters: {
    query: suffix, label: '', queued: false, includes: '', excludes: '', minimumRating: 4, neverPlanned: false
  } });
  await command({ type: 'plan-add', id: crypto.randomUUID(), day: addDays(date, 14), slot: 'Dinner', kind: 'recipe', recipeId: ids[1] });
  const revision = (await load()).recipes.find(({ id }) => id === ids[0])!.revisionId;

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Meal plan', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Recipe collection').selectOption('queue');
  const picker = dialog.getByRole('combobox', { name: 'Recipe', exact: true });
  await expect(picker.locator(`option[value="${ids[0]}"]`)).toHaveText(todayRecipe);
  await expect(picker.locator(`option[value="${ids[1]}"]`)).toHaveText(laterRecipe);
  await expect(picker.locator(`option[value="${ids[2]}"]`)).toHaveCount(0);
  const search = dialog.getByRole('searchbox', { name: 'Find recipes' });
  await picker.selectOption(ids[1]);
  await dialog.getByLabel('Servings').fill('2');
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await search.fill('ginger');
  await expect(picker).toHaveValue('');
  await expect(dialog.getByLabel('Servings')).toHaveValue('');
  await expect(picker.locator(`option[value="${ids[1]}"]`)).toHaveCount(0);
  await search.fill('');
  await dialog.getByLabel('Recipe collection').selectOption(savedSearch.id);
  await expect(picker.locator(`option[value="${ids[0]}"]`)).toHaveText(todayRecipe);
  await expect(picker.locator(`option[value="${ids[1]}"]`)).toHaveCount(0);
  await expect(picker.locator(`option[value="${ids[3]}"]`)).toHaveCount(0);
  await picker.selectOption(ids[0]);
  await dialog.getByLabel('Date', { exact: true }).fill(date);
  await dialog.getByLabel('Mealtime').selectOption('Lunch');
  await dialog.getByLabel('Servings').fill('3');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Queue', exact: true }).click();
  const manage = page.getByRole('button', { name: 'Manage Queue', exact: true });
  const actions = page.getByRole('form', { name: 'Manage Queue' });
  await manage.click();
  await actions.getByLabel('Planned from').fill(date);
  await actions.getByLabel('Planned through').fill(date);
  page.once('dialog', (prompt) => prompt.accept());
  await actions.getByRole('button', { name: 'Remove planned recipes', exact: true }).click();
  await expect(actions).toBeHidden();
  await expect(page.getByRole('heading', { name: todayRecipe, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: laterRecipe, exact: true })).toBeVisible();
  const reviewed = await load();
  expect(reviewed.recipes.find(({ id }) => id === ids[0])).toMatchObject({ queued: false, rating: 4, revisionId: revision });
  expect(reviewed.plan.find(({ title }) => title === todayRecipe)).toMatchObject({ revisionId: revision, slot: 'Lunch', servings: { numerator: 3, denominator: 1 } });

  await manage.click();
  page.once('dialog', (prompt) => prompt.accept());
  await actions.getByRole('button', { name: 'Clear entire Queue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'The queue is empty', exact: true })).toBeVisible();
  expect((await load()).recipes.find(({ id }) => id === ids[1])).toMatchObject({ queued: false });
});

test('rescheduling a meal updates offline groceries and keeps its pinned recipe and servings', async ({ page, context }, testInfo) => {
  await signIn(page, 'offline-planner@example.test');
  const source = addDays(weekStart(localDay()), 1);
  const target = addDays(source, 2);
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${source}`)).text);
  const initial = await load();
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const title = `Chickpea pilaf ${marker}`;
  const ingredient = `chickpeas ${marker}`;
  const recipeId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  async function send(change: Change) {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  }
  const content: RecipeContent = {
    title, sourceUrl: '', imageUrl: '', description: '', servings: { numerator: 2, denominator: 1 }, yieldText: '', prepMinutes: null, cookMinutes: 20,
    ingredients: [{ id: crypto.randomUUID(), name: ingredient, original: `1 cup ${ingredient}`, amount: { numerator: 1, denominator: 1 }, unit: 'cup', section: '' }],
    steps: ['Combine the chickpeas and rice.'], prepNotes: ''
  };
  await send({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content });
  await send({ type: 'plan-add', kind: 'recipe', id: entryId, recipeId, day: source, slot: 'Dinner', servings: { numerator: 4, denominator: 1 } });
  const revision = (await load()).recipes.find(({ id }) => id === recipeId)!.revisionId;
  await send({ type: 'recipe-save', id: recipeId, expectedRevision: revision, labels: [], personalNotes: '', content: { ...content, cookMinutes: 25 } });
  await send({ type: 'list-range', start: source, end: source });
  const before = await load();
  expect(before.recipes.find(({ id }) => id === recipeId)?.revisionId).not.toBe(revision);
  expect(groceryRows(before).some(({ name }) => name === ingredient)).toBe(true);

  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const planned = page.getByRole('button', { name: new RegExp(title) });
  await expect(planned).toBeVisible();
  await context.setOffline(true);
  const weekday = displayDay(target, { weekday: 'long' });
  const slot = page.locator('.meal-slot').filter({ has: page.getByRole('button', { name: `Add lunch on ${weekday}`, exact: true }) });
  if (testInfo.project.name === 'desktop') {
    await expect(planned).toHaveAttribute('draggable', 'true');
    await planned.dragTo(slot, { targetPosition: { x: 12, y: 9 } });
    await expect(slot).not.toHaveClass(/drop-target/);
  } else {
    await planned.click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel('Date', { exact: true }).fill(target);
    await editor.getByLabel('Mealtime').selectOption('Lunch');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
  }
  await expect(slot.getByRole('button', { name: new RegExp(title) })).toBeVisible();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Groceries', exact: true })).toBeVisible();
  await expect(page.locator('.grocery-row').filter({ hasText: ingredient })).toHaveCount(0);

  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const after = await load();
  expect(after.plan.filter(({ id }) => id === entryId)).toEqual([expect.objectContaining({
    day: target, slot: 'Lunch', revisionId: revision, servings: { numerator: 4, denominator: 1 }, version: 1
  })]);
  expect(groceryRows(after).some(({ name }) => name === ingredient)).toBe(false);
  await send({ type: 'list-range', start: initial.groceries.start, end: initial.groceries.end });
});

test('multiple recipes can be planned offline with separate mealtimes and servings', async ({ page, context }, testInfo) => {
  await signIn(page, 'offline-planner@example.test');
  const day = localDay();
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${day}`)).text);
  const snapshot = await load();
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const titles = [`Pepper soup ${marker}`, `Barley salad ${marker}`];
  const ingredients = [`peppers ${marker}`, `barley ${marker}`];
  const ids: string[] = [crypto.randomUUID(), crypto.randomUUID()];
  const post = (change: Change) => requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId, change });
  const apply = async (change: Change) => expect(JSON.parse((await post(change)).text)).toEqual({ status: 'applied' });
  for (const [index, title] of titles.entries()) {
    const ingredient = ingredients[index];
    await apply({ type: 'recipe-save', id: ids[index], expectedRevision: null, labels: [], personalNotes: '', content: {
      title, sourceUrl: '', imageUrl: '', description: '', servings: { numerator: 2, denominator: 1 }, yieldText: '', prepMinutes: null, cookMinutes: 20,
      ingredients: [{ id: crypto.randomUUID(), name: ingredient, original: `1 cup ${ingredient}`, amount: { numerator: 1, denominator: 1 }, unit: 'cup', section: '' }],
      steps: ['Cook until tender.'], prepNotes: ''
    } });
  }
  await apply({ type: 'recipe-queue', id: ids[0], queued: true });
  await apply({ type: 'list-range', start: day, end: day });
  const pinned = (await load()).recipes.filter(({ id }) => ids.includes(id));
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await page.getByRole('button', { name: 'Plan multiple recipes', exact: true }).click();
  const batch = page.getByRole('form', { name: 'Plan multiple recipes' });
  await batch.getByLabel('Date', { exact: true }).fill(day);
  await batch.getByLabel('Recipe collection').selectOption('queue');
  await expect(batch.getByRole('checkbox', { name: titles[0], exact: true })).toBeVisible();
  await context.setOffline(true);
  await batch.getByRole('checkbox', { name: titles[0], exact: true }).check();
  await expect(batch.getByRole('checkbox', { name: titles[1], exact: true })).toHaveCount(0);
  await batch.getByLabel('Recipe collection').selectOption('all');
  await batch.getByRole('searchbox', { name: 'Find recipes' }).fill(titles[1]);
  await expect(batch.getByRole('checkbox', { name: titles[0], exact: true })).toHaveCount(0);
  await expect(batch.getByRole('group', { name: titles[0], exact: true })).toBeVisible();
  await batch.getByRole('checkbox', { name: titles[1], exact: true }).check();
  await batch.getByLabel('Mealtime for all').selectOption('Lunch');
  const soup = batch.getByRole('group', { name: titles[0], exact: true });
  await soup.getByLabel('Servings').fill('3');
  await batch.getByRole('group', { name: titles[1], exact: true }).getByLabel('Mealtime').selectOption('Dinner');
  await batch.getByRole('button', { name: 'Plan recipes', exact: true }).click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: `Check off ${ingredients[0]}`, exact: true }).click();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();

  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const result = await load();
  const planned = result.plan.filter((entry) => 'recipeId' in entry && ids.includes(entry.recipeId));
  expect(planned).toHaveLength(2);
  for (const [index, title] of titles.entries()) {
    expect(planned.find((entry) => entry.title === title)).toMatchObject({ day, slot: index ? 'Dinner' : 'Lunch',
      revisionId: pinned.find(({ id }) => id === ids[index])!.revisionId, servings: { numerator: index ? 2 : 3, denominator: 1 } });
  }
  const row = groceryRows(result).find((item) => item.name === ingredients[0])!;
  expect(row.amount).toEqual({ numerator: 72, denominator: 1 });
  expect(result.groceries.generatedState[row.key].covered).toEqual(row.amount);

  const goodId = crypto.randomUUID();
  const command = await post({ type: 'plan-add-recipes', day, items: [
    { id: goodId, slot: 'Dinner', recipeId: pinned[0].id, recipeRevisionId: pinned[0].revisionId },
    { id: crypto.randomUUID(), slot: 'Lunch', recipeId: pinned[1].id, recipeRevisionId: crypto.randomUUID() }
  ] });
  expect(JSON.parse(command.text)).toMatchObject({ status: 'review' });
  expect((await load()).plan.some(({ id }) => id === goodId)).toBe(false);
  await apply({ type: 'recipe-queue', id: ids[0], queued: false });
  await apply({ type: 'list-range', start: snapshot.groceries.start, end: snapshot.groceries.end });
});

test('a planned meal can be duplicated or used for leftovers even after its recipe is archived', async ({ page, context }, testInfo) => {
  await signIn(page, 'offline-planner@example.test');
  const day = weekStart(localDay());
  const repeatDay = addDays(day, 1);
  const leftoverDay = addDays(day, 2);
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${day}`)).text);
  const snapshot = await load();
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const title = `Roasted squash ${marker}`;
  const ingredient = `squash ${marker}`;
  const recipeId = crypto.randomUUID();
  const originalId = crypto.randomUUID();
  const post = (change: Change) => requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId, change });
  const apply = async (change: Change) => expect(JSON.parse((await post(change)).text)).toEqual({ status: 'applied' });
  await apply({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title, sourceUrl: '', imageUrl: '', description: '', servings: { numerator: 2, denominator: 1 }, yieldText: '', prepMinutes: null, cookMinutes: 20,
    ingredients: [{ id: crypto.randomUUID(), name: ingredient, original: `1 cup ${ingredient}`, amount: { numerator: 1, denominator: 1 }, unit: 'cup', section: '' }],
    steps: ['Roast the squash until tender.'], prepNotes: ''
  } });
  const revision = (await load()).recipes.find(({ id }) => id === recipeId)!.revisionId;
  await apply({ type: 'plan-add', kind: 'recipe', id: originalId, recipeId, recipeRevisionId: revision, day, slot: 'Dinner', servings: { numerator: 3, denominator: 1 } });
  await apply({ type: 'plan-complete', id: originalId, completed: true, expectedVersion: 0 });
  await apply({ type: 'recipe-archive', id: recipeId, expectedRevision: revision });
  await apply({ type: 'list-range', start: day, end: leftoverDay });
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const original = page.getByRole('region', { name: displayDay(day, { weekday: 'long', month: 'long', day: 'numeric' }) })
    .getByRole('button', { name: new RegExp(title) });
  await expect(original).toBeVisible();
  await context.setOffline(true);
  const editor = page.getByRole('dialog');
  await original.click();
  await editor.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(editor.getByLabel('Date', { exact: true })).toHaveValue(repeatDay);
  await editor.getByRole('button', { name: 'Add copy', exact: true }).click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await original.click();
  await editor.getByRole('button', { name: 'Plan as leftover', exact: true }).click();
  await editor.getByLabel('Date', { exact: true }).fill(leftoverDay);
  await editor.getByLabel('Mealtime').selectOption('Lunch');
  await editor.getByRole('button', { name: 'Add leftover', exact: true }).click();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const groceries = page.locator('.grocery-row').filter({ hasText: ingredient });
  await expect(groceries.locator('.grocery-amount')).toHaveText('3 cup');

  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const result = await load();
  const entries = result.plan.filter((entry) => 'recipeId' in entry && entry.recipeId === recipeId);
  expect(entries).toHaveLength(3);
  expect(entries.find(({ id }) => id === originalId)).toMatchObject({ completed: true, day, slot: 'Dinner', version: 1 });
  expect(entries.find(({ day }) => day === repeatDay)).toMatchObject({ kind: 'recipe', completed: false, revisionId: revision,
    servings: { numerator: 3, denominator: 1 }, slot: 'Dinner', version: 0 });
  expect(entries.find(({ day }) => day === leftoverDay)).toMatchObject({ kind: 'leftover', completed: false, revisionId: revision, servings: null, slot: 'Lunch' });
  expect(groceryRows(result).find(({ name }) => name === ingredient)?.amount).toEqual({ numerator: 144, denominator: 1 });
  const staleId = crypto.randomUUID();
  const stale = await post({ type: 'plan-copy-entry', id: staleId, sourceId: originalId, expectedVersion: 0, day, slot: 'Snack', asLeftover: false });
  expect(JSON.parse(stale.text)).toMatchObject({ status: 'review' });
  expect((await load()).plan.some(({ id }) => id === staleId)).toBe(false);
  await apply({ type: 'list-range', start: snapshot.groceries.start, end: snapshot.groceries.end });
});

test('the personal week start applies offline and follows the account across devices', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const snapshot = await load();
  const previous = snapshot.weekStartsOn ?? 1;
  const firstWeekday = previous === 0 ? 6 : 0;
  const date = localDay();
  const start = weekStart(date, firstWeekday);
  const startLabel = displayDay(start, { weekday: 'long', month: 'long', day: 'numeric' });
  const shortDay = displayDay(start, { weekday: 'short' });
  const note = `Week boundary ${crypto.randomUUID().slice(0, 8)}`;
  const command = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId, change
  })).text);
  expect(await command({ type: 'plan-add', kind: 'note', id: crypto.randomUUID(), day: start, slot: 'Dinner', title: note })).toEqual({ status: 'applied' });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const firstDay = dialog.getByRole('combobox', { name: 'First day of the week', exact: true });
  await firstDay.selectOption(String(firstWeekday));
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.day-card').first()).toHaveAttribute('aria-label', startLabel);
  await expect(page.locator('.planner-print > section > h2').first()).toHaveText(startLabel);
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month-grid > small').first()).toHaveText(shortDay);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();

  const peer = await browser.newPage();
  try {
    await signIn(peer, email);
    await expect(peer.locator('.day-card').first()).toHaveAttribute('aria-label', startLabel);
    const saved = await load(peer);
    expect(saved.weekStartsOn).toBe(firstWeekday);
    expect(saved.metricUnits).toBe(snapshot.metricUnits);
    expect(saved.groceries).toMatchObject({ start: snapshot.groceries.start, end: snapshot.groceries.end, rangeRevision: snapshot.groceries.rangeRevision });
  } finally { await peer.close(); }

  await page.getByRole('button', { name: 'Copy week', exact: true }).click();
  await expect(dialog.getByLabel('Destination start date')).toHaveValue(addDays(start, 7));
  const preview = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/copy-week-preview');
  await dialog.getByRole('button', { name: 'Preview copy', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Copy week preview' })).toBeVisible();
  expect((await (await preview).json()).additions).toEqual(expect.arrayContaining([expect.objectContaining({ title: note, day: addDays(start, 7) })]));
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: 'Change dates', exact: true }).click();
  await dialog.getByRole('button', { name: 'This week', exact: true }).click();
  await expect(dialog.getByLabel('From', { exact: true })).toHaveValue(start);
  await expect(dialog.getByLabel('To', { exact: true })).toHaveValue(addDays(start, 6));
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  expect(await command({ type: 'week-start', day: previous })).toEqual({ status: 'applied' });
});

test('mealtime colors sync across devices and stay personal in a shared kitchen', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const snapshot: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, `/api/workspace?workspace=${snapshot.workspaceId}`)).text);
  const marker = crypto.randomUUID().slice(0, 8);
  const slot = `Brunch ${marker}`;
  const title = `Toast and tea ${marker}`;
  const menu = `Brunch menu ${marker}`;
  const day = localDay();
  const start = weekStart(day, snapshot.weekStartsOn);
  const teal = '#197a78';
  const colorStyle = new RegExp(teal, 'i');
  const command = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId, change
  })).text);
  expect(await command({ type: 'meal-slot-add', name: slot })).toEqual({ status: 'applied' });
  expect(await command({ type: 'plan-add', id: crypto.randomUUID(), kind: 'note', title, day, slot })).toEqual({ status: 'applied' });
  expect(await command({ type: 'menu-save', id: crypto.randomUUID(), name: menu, start })).toEqual({ status: 'applied' });
  await page.reload();
  const meal = page.getByRole('button', { name: new RegExp(title) });
  await expect(meal).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  const settings = () => page.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Mealtime colors', { exact: true }).click();
  await dialog.getByRole('combobox', { name: `${slot} color`, exact: true }).selectOption({ label: 'Teal' });
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(meal).toHaveAttribute('style', colorStyle);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();

  const peer = await browser.newPage();
  const member = await browser.newPage();
  let memberId: string | undefined;
  try {
    await signIn(peer, email);
    await expect(peer.getByRole('button', { name: new RegExp(title) })).toHaveAttribute('style', colorStyle);
    expect((await load(peer)).mealSlotColors?.[slot]).toBe(teal);
    const invite = await requestOn(page, '/api/households', 'POST', { action: 'invite', workspace: snapshot.workspaceId });
    const token = new URL(JSON.parse(invite.text).url).searchParams.get('join');
    await signIn(member, 'other@example.test');
    const joined = await requestOn(member, '/api/households', 'POST', { action: 'accept', token });
    expect(joined.status).toBe(200);
    const memberView = await load(member);
    memberId = memberView.accountId;
    expect(memberView.workspaceId).toBe(snapshot.workspaceId);
    expect(memberView.mealSlotColors?.[slot]).toBeUndefined();

    await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
    await dialog.getByRole('button', { name: `Preview ${menu}`, exact: true }).click();
    await expect(dialog.locator('.meal-slot-label').filter({ hasText: slot })).toHaveAttribute('style', colorStyle);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await settings();
    await dialog.getByText('Mealtime colors', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Reset mealtime colors', exact: true }).click();
    await expect(dialog.getByRole('combobox', { name: `${slot} color`, exact: true })).toHaveValue('');
    await expect.poll(async () => (await load(peer)).mealSlotColors?.[slot]).toBeUndefined();
  } finally {
    if (memberId) await requestOn(page, '/api/households', 'POST', { action: 'remove-member', workspace: snapshot.workspaceId, member: memberId });
    await member.close();
    await peer.close();
  }
});

test('prep reminders follow a meal, appear in its feed and can be detached offline', async ({ page, context }, testInfo) => {
  await signIn(page, 'offline-planner@example.test');
  const snapshot: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const start = weekStart(localDay(), snapshot.weekStartsOn);
  const cook = addDays(start, 4);
  const taskDay = addDays(cook, -2);
  const nextCook = addDays(cook, 1);
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const title = `Bean casserole ${marker}`;
  const task = `Soak beans ${marker}`;
  const removed = `Set out the pan ${marker}`;
  const detached = `Start the beans ${marker}`;
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${cook}`)).text);
  const inDay = (day: string) => page.getByRole('region', { name: displayDay(day, { weekday: 'long', month: 'long', day: 'numeric' }) });
  const command = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId, change
  })).text);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'New recipe', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Recipe name').fill(title);
  await openRecipeSection(dialog, 'Notes and nutrition');
  await dialog.getByRole('button', { name: 'Add prep reminder', exact: true }).click();
  await dialog.getByLabel('Prep task 1', { exact: true }).fill(task);
  await dialog.getByLabel('Days before cooking', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Add prep reminder', exact: true }).click();
  await dialog.getByLabel('Prep task 2', { exact: true }).fill(removed);
  await dialog.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(dialog).toBeHidden();
  const recipe = (await load()).recipes.find((item) => item.title === title)!;
  expect(recipe.prepReminders?.[0]).toMatchObject({ text: task, daysBefore: 2 });
  const mealId = crypto.randomUUID();
  expect(await command({ type: 'plan-add', id: mealId, day: cook, slot: 'Dinner', kind: 'recipe', recipeId: recipe.id })).toEqual({ status: 'applied' });

  const feedLink = await requestOn(page, '/api/calendar-feed', 'POST');
  expect(feedLink.status).toBe(200);
  const feedPath = new URL(JSON.parse(feedLink.text).url).pathname;
  const events = async () => (await requestOn(page, feedPath)).text.replace(/\r\n /g, '').split('BEGIN:VEVENT');
  const baseline = (await events()).find((entry) => entry.includes(`Prep: ${task}`));
  expect(baseline).toContain(`DTSTART;VALUE=DATE:${taskDay.replaceAll('-', '')}`);

  await page.reload();
  await expect(inDay(taskDay).getByRole('button', { name: new RegExp(task) })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await inDay(cook).getByRole('button', { name: new RegExp(title) }).click();
  await dialog.getByLabel('Date', { exact: true }).fill(nextCook);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const movedReminder = inDay(addDays(nextCook, -2)).getByRole('button', { name: new RegExp(task) });
  await expect(movedReminder).toBeVisible();
  await expect(inDay(taskDay).getByRole('button', { name: new RegExp(task) })).toHaveCount(0);
  await movedReminder.click();
  await dialog.getByLabel('Prep task', { exact: true }).fill(detached);
  await dialog.getByLabel('Date', { exact: true }).fill(taskDay);
  await dialog.getByRole('button', { name: 'Save as note', exact: true }).click();
  await expect(inDay(taskDay).getByRole('button', { name: new RegExp(detached) })).toBeVisible();
  const unwanted = inDay(addDays(nextCook, -1)).getByRole('button', { name: new RegExp(removed) });
  await unwanted.click();
  await dialog.getByRole('button', { name: 'Remove reminder', exact: true }).click();
  await expect(unwanted).toHaveCount(0);
  await expect(page.getByText('3 pending', { exact: true })).toBeVisible();

  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  expect((await load()).plan).toEqual(expect.arrayContaining([expect.objectContaining({ title: detached, kind: 'note', day: taskDay })]));
  const after = await events();
  expect(after.some((entry) => entry.includes(`Prep: ${task}`))).toBe(false);
  expect(after.some((entry) => entry.includes(`Prep: ${removed}`))).toBe(false);
  expect(after.find((entry) => entry.includes(detached))).toContain(`DTSTART;VALUE=DATE:${taskDay.replaceAll('-', '')}`);
  expect((await requestOn(page, '/api/calendar-feed', 'DELETE')).status).toBe(200);
});

test('dialogs keep a fixed header and a single content scroll region', async ({ page }, testInfo) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  const trigger = page.getByRole('button', { name: 'New recipe', exact: true });
  await trigger.focus();
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New recipe' });
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  const scroll = dialog.locator('.dialog-scroll');
  const heading = dialog.getByRole('heading', { name: 'New recipe', exact: true });
  await expect(heading).toBeFocused();
  const compact = testInfo.project.name === 'iphone-webkit';
  if (compact) {
    await expect(dialog.getByLabel('Prep notes', { exact: true })).toBeHidden();
    const save = dialog.getByRole('button', { name: 'Save recipe', exact: true });
    await expect(save).toBeInViewport();
    const layout = await dialog.evaluate((element) => ({ width: element.getBoundingClientRect().width, viewport: window.innerWidth, radius: getComputedStyle(element).borderRadius }));
    expect(layout.width).toBeCloseTo(layout.viewport, 0);
    expect(layout.radius).toBe('0px');
    await openRecipeSection(dialog, 'Notes and nutrition');
    await expect(dialog.getByLabel('Prep notes', { exact: true })).toBeVisible();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 425 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect.poll(() => dialog.evaluate((element) => Math.round(element.getBoundingClientRect().height))).toBe(425);
    const saveBox = (await save.boundingBox())!;
    expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(425);
  } else {
    const layout = await dialog.evaluate((element) => {
      const shell = element.getBoundingClientRect();
      const content = element.querySelector('.dialog-scroll')!.getBoundingClientRect();
      return { radius: getComputedStyle(element).borderRadius, scrollbarInset: shell.right - content.right, bottom: shell.bottom - content.bottom };
    });
    expect(layout.radius).toBe('15px');
    expect(layout.scrollbarInset).toBeGreaterThan(4);
    expect(layout.bottom).toBeGreaterThan(4);
  }
  const closeY = (await close.boundingBox())!.y;
  await scroll.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await close.boundingBox())!.y).toBeCloseTo(closeY, 0);
  expect(await dialog.evaluate((element) => element.scrollTop)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('planner display options sync and show available photos and planned nutrition offline', async ({ page, context, browser }, testInfo) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const week = weekStart(localDay(), initial.weekStartsOn);
  const day = Array.from({ length: 7 }, (_, offset) => addDays(week, offset))
    .find((date) => !initial.plan.some((entry) => entry.day === date && 'recipe' in entry && entry.recipe?.nutrition))!;
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const title = `Grain bowl ${marker}`;
  const recipeId = crypto.randomUUID();
  const missingId = crypto.randomUUID();
  const entries: string[] = [];
  const imageUrl = await uploadTestPhoto(page, initial.workspaceId, '#b49570');
  const command = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  const recipe: RecipeContent = { title, sourceUrl: '', imageUrl, description: '', servings: { numerator: 2, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: 15, ingredients: [], steps: ['Toss cooked grains with the vegetables.'], prepNotes: '',
    nutrition: { calories: 200, protein: 10, carbs: 23, fat: 5, source: 'Original fixture' } };
  for (const [id, content] of [[recipeId, recipe], [missingId, { ...recipe, title: `Soup ${marker}`, imageUrl: '', nutrition: null }]] as const) {
    await command({ type: 'recipe-save', id, expectedRevision: null, labels: [], personalNotes: '', content });
    const entryId = crypto.randomUUID();
    await command({ type: 'plan-add', id: entryId, kind: 'recipe', day, slot: 'Dinner', recipeId: id, servings: { numerator: 3, denominator: 1 } });
    entries.push(entryId);
  }
  const noteId = crypto.randomUUID();
  await command({ type: 'plan-add', id: noteId, kind: 'note', day, slot: 'Dinner', title: `Serve leftovers ${marker}` });
  entries.push(noteId);
  await page.reload();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('img.detail-image')).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => page.evaluate((source) => new Promise<boolean>((resolve, reject) => {
    const opening = indexedDB.open('fork-it-private');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const stored = db.transaction('workspace').objectStore('workspace').get('active');
      stored.onerror = () => { db.close(); reject(stored.error); };
      stored.onsuccess = () => {
        resolve(stored.result?.photos?.some((photo: { source: string }) => photo.source === source) ?? false);
        db.close();
      };
    };
  }), imageUrl)).toBe(true);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await dialog.getByText('Planner display', { exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Show recipe photos', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'Show planned servings', exact: true }).uncheck();
  for (const name of ['Calories', 'Protein', 'Show daily nutrition totals']) {
    await dialog.getByRole('checkbox', { name, exact: true }).check();
  }
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const meal = page.getByRole('button', { name: new RegExp(title) });
  await expect(meal).toContainText('Calories 600 · Protein 30 g');
  await expect(meal).not.toContainText('Serves 3');
  await expect(meal.locator('.meal-thumbnail')).toHaveAttribute('src', /^blob:/);
  const totals = page.getByRole('region', { name: displayDay(day, { weekday: 'long', month: 'long', day: 'numeric' }) })
    .getByRole('group', { name: 'Planned daily nutrition' });
  await expect(totals).toContainText('Calories 600 · Protein 30 g');
  await expect(totals).toContainText(/lacks? nutrition totals/);

  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const peer = await browser.newPage();
  try {
    await signIn(peer, email);
    await expect(peer.getByRole('button', { name: new RegExp(title) })).toContainText('Calories 600 · Protein 30 g');
    const saved = await load(peer);
    expect(saved.plannerDisplay).toMatchObject({ photos: true, servings: false, calories: true, protein: true, dailyTotals: true });
    expect(saved.plan.find((entry) => entry.title === title)).toMatchObject({ servings: { numerator: 3, denominator: 1 } });
  } finally { await peer.close(); }
  for (const setting of ['photos', 'servings', 'calories', 'protein', 'dailyTotals'] as const) {
    await command({ type: 'planner-display', setting, enabled: initial.plannerDisplay?.[setting] ?? setting === 'servings' });
  }
  for (const id of entries) await command({ type: 'plan-remove', id, expectedVersion: 0 });
});

test('recipe imports offer distinct drafts, duplicate choices, and a source-preserving fallback', async ({ page }, testInfo) => {
  const marker = `Imported ${testInfo.project.name}-${Date.now()}`;
  const first = `${marker} fennel soup`;
  const second = `${marker} lemon toast`;
  const source = `https://example.test/meal-${Date.now()}`;
  const unsupported = `https://example.test/blocked-${Date.now()}`;
  const draft = (title: string): RecipeContent => ({ title, description: '', imageUrl: '', sourceUrl: source,
    servings: null, yieldText: '', prepMinutes: null, cookMinutes: 8, ingredients: [], steps: ['Toast bread.'], prepNotes: '' });
  await page.addInitScript(({ source, recipes }) => {
    const request = window.fetch.bind(window);
    window.fetch = (input, options) => {
      if (input === '/api/recipe-import' && options?.body === JSON.stringify({ url: source, candidates: true })) {
        return Promise.resolve(Response.json({ recipes }));
      }
      return request(input, options);
    };
  }, { source, recipes: [draft(first), draft(second)] });
  await signIn(page);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  const startImport = async (url = source) => {
    await page.getByRole('button', { name: 'Paste link' }).click();
    const link = page.getByLabel('Recipe link');
    await expect(link).toHaveValue('');
    await link.fill(url);
    await page.getByRole('button', { name: 'Import link' }).click();
  };
  await startImport();
  await expect(page.getByRole('heading', { name: 'Choose a recipe to review' })).toBeVisible();
  await page.getByRole('button', { name: second, exact: true }).click();
  await expect(page.getByLabel('Recipe name')).toHaveValue(second);
  await openRecipeSection(page, 'Recipe details');
  await expect(page.getByLabel('Source link')).toHaveValue(source);
  await expect(page.getByRole('list', { name: 'Fields to review' })).toContainText('Ingredients could not be read.');
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByRole('heading', { name: second, exact: true })).toBeVisible();
  await startImport();
  await page.getByRole('button', { name: first, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Keep both', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open existing', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: second, exact: true })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await startImport(unsupported);
  await expect(page.getByText(/This site is not supported for automatic import/)).toBeVisible();
  await expect(page.getByLabel('Recipe link')).toHaveValue(unsupported);
  await page.getByRole('button', { name: 'Add by hand' }).click();
  await openRecipeSection(page, 'Recipe details');
  await expect(page.getByLabel('Source link')).toHaveValue(unsupported);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('heading', { name: first, exact: true })).toHaveCount(0);

  await startImport(unsupported);
  await expect(page.getByText('You can also upload a saved HTML copy of the recipe page.')).toBeVisible();
  const savedPage = { '@type': 'Recipe', name: first, image: '/photos/soup.png', recipeIngredient: ['1 cup white beans'], recipeInstructions: ['Warm the beans.'], totalTime: 'PT1H15M' };
  await page.getByLabel('Recipe file').setInputFiles({ name: 'saved-recipe.html', mimeType: 'text/html',
    buffer: Buffer.from(`<script type="application/ld+json">${JSON.stringify(savedPage)}</script>`) });
  await expect(page.getByLabel('Recipe name')).toHaveValue(first);
  await openRecipeSection(page, 'Recipe details');
  await expect(page.getByLabel('Source link')).toHaveValue(unsupported);
  await expect(page.getByLabel('Photo address')).toHaveValue('https://example.test/photos/soup.png');
  await openRecipeSection(page, 'Timing and yield');
  await expect(page.getByLabel('Total minutes', { exact: true })).toHaveValue('75');
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByRole('heading', { name: first, exact: true })).toBeVisible();

  await startImport(unsupported);
  await page.getByLabel('Paste or review scanned text').fill(`${first}\nIngredients\n1 cup white beans\nDirections\nWarm the beans.`);
  await page.getByRole('button', { name: 'Review recipe draft', exact: true }).click();
  await page.getByRole('button', { name: 'Open existing', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: first, exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Total time 75 min', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await openRecipeSection(page, 'Timing and yield');
  await expect(page.getByLabel('Total minutes', { exact: true })).toHaveValue('75');
  await page.getByLabel('Total minutes', { exact: true }).fill('80');
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByRole('button', { name: new RegExp(`${first}.*80 min`) })).toBeVisible();
});

test('Paste Link reviews browser companion data without requesting the publisher from the server', async ({ page }) => {
  const source = 'https://www.allrecipes.com/recipe/10813/best-chocolate-chip-cookies/';
  await page.addInitScript(({ source }) => {
    window.addEventListener('message', (event) => {
      const request = event.data;
      if (event.source !== window || event.origin !== location.origin || request?.channel !== 'fork-it:recipe-request'
        || request.url !== source) return;
      const result = request.action === 'supports' ? { supported: true } : { data: JSON.stringify({
        '@type': 'Recipe', name: 'Pan-roasted carrots', recipeIngredient: ['2 carrots'], recipeInstructions: ['Brown in the skillet.']
      }) };
      window.postMessage({ channel: 'fork-it:recipe-response', id: request.id, result }, location.origin);
    });
  }, { source });
  await signIn(page);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Paste link', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Recipe link', { exact: true }).fill(source);
  const response = page.waitForResponse((candidate) => new URL(candidate.url()).pathname === '/api/recipe-import');
  await dialog.getByRole('button', { name: 'Import link', exact: true }).click();
  expect((await response).request().postDataJSON()).toMatchObject({ format: 'json', sourceUrl: source });
  await expect(dialog.getByLabel('Recipe name')).toHaveValue('Pan-roasted carrots');
  await expect(dialog.getByLabel('Ingredients', { exact: true })).toHaveValue('2 carrots');
  await expect(dialog.getByLabel('Directions', { exact: true })).toHaveValue('Brown in the skillet.');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('bulk recipe links keep successful drafts, retry failed pages, and review duplicates', async ({ page }, testInfo) => {
  const marker = crypto.randomUUID().slice(0, 8);
  const testEmail = `bulk-${testInfo.project.name}@example.test`;
  const source = (path: string) => `https://recipe-fixture.test/${marker}/${path}`;
  const links = { single: source('single'), multiple: source('multiple'), known: source('known'), recover: source('recover') };
  const titles = { single: `Bean toast ${marker}`, first: `Herb stew ${marker}`, second: `Bean stew ${marker}`,
    known: `Saved greens ${marker}`, recover: `Roast leeks ${marker}` };
  const draft = (title: string, sourceUrl: string): RecipeContent => ({
    title, sourceUrl, description: '', imageUrl: '', servings: { numerator: 2, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: null, ingredients: [], steps: ['Serve warm.'], prepNotes: ''
  });
  await page.addInitScript(({ links, drafts }) => {
    const fetchOriginal = window.fetch.bind(window);
    const requests: string[] = [];
    Object.assign(window, { recipeLinkRequests: requests });
    window.fetch = async (input, options) => {
      if (input !== '/api/recipe-import' || options?.method !== 'POST') return fetchOriginal(input, options);
      const { url } = JSON.parse(options.body as string);
      requests.push(url);
      if (url === links.recover && requests.filter((link) => link === url).length === 1) {
        return Response.json({ message: 'The publisher refused this request.' }, { status: 422 });
      }
      const recipes = url === links.multiple ? [drafts.first, drafts.second] : [drafts[Object.keys(links).find((key) => links[key as keyof typeof links] === url) as keyof typeof drafts]];
      return Response.json({ recipes });
    };
  }, { links, drafts: {
    single: draft(titles.single, links.single), first: draft(titles.first, links.multiple), second: draft(titles.second, links.multiple),
    known: draft(titles.known, links.known), recover: draft(titles.recover, links.recover)
  } });

  await signIn(page, testEmail);
  const saved = await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), change: { type: 'recipe-save', id: crypto.randomUUID(), expectedRevision: null,
      content: draft(titles.known, links.known), labels: [], personalNotes: '' }
  });
  expect(JSON.parse(saved.text)).toEqual({ status: 'applied' });
  await page.reload();

  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Paste link', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Recipe link', { exact: true }).fill(links.single);
  await dialog.getByRole('button', { name: 'Import multiple links', exact: true }).click();
  await expect(dialog.getByLabel('Recipe links', { exact: true })).toHaveValue(links.single);
  await dialog.getByLabel('Recipe links', { exact: true }).fill([
    links.single, links.multiple, links.known, links.recover, `${links.single}#instructions`, 'invalid recipe link'
  ].join('\n'));
  await dialog.getByRole('button', { name: 'Find recipes', exact: true }).click();
  const preview = dialog.getByRole('region', { name: 'Review recipe links', exact: true });
  await expect(preview.getByRole('heading')).toBeFocused();
  await expect(preview.getByRole('checkbox', { name: titles.single, exact: true })).toBeChecked();
  await expect(preview.getByRole('checkbox', { name: titles.known, exact: true })).not.toBeChecked();
  await expect(preview.getByText('The publisher refused this request.', { exact: true })).toBeVisible();
  await expect(preview.getByText('Enter a valid HTTP or HTTPS recipe link.', { exact: true })).toBeVisible();
  await preview.getByRole('combobox', { name: /^Recipe from this page/ }).selectOption({ label: titles.second });
  await preview.getByRole('button', { name: 'Retry failed links', exact: true }).click();
  await expect(preview.getByRole('checkbox', { name: titles.recover, exact: true })).toBeChecked();
  expect(await page.evaluate(() => (Reflect.get(window, 'recipeLinkRequests') as string[]).sort()))
    .toEqual([links.single, links.multiple, links.known, links.recover, links.recover].sort());
  await preview.getByRole('button', { name: 'Import selected recipes', exact: true }).click();
  await expect(preview.getByRole('status')).toContainText('3 imported');
  await preview.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const kitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(kitchen.recipes.filter(({ title }) => title.endsWith(marker)).map(({ title, sourceUrl }) => ({ title, sourceUrl })))
    .toEqual(expect.arrayContaining([
      { title: titles.single, sourceUrl: links.single }, { title: titles.second, sourceUrl: links.multiple }, { title: titles.recover, sourceUrl: links.recover }
    ]));
  expect(kitchen.recipes.filter(({ sourceUrl }) => sourceUrl === links.known)).toHaveLength(1);
  expect(kitchen.recipes.some(({ title }) => title === titles.first)).toBe(false);
});

test('recipe photos scan on-device and preserve the editable recipe across two pages', async ({ page }, testInfo) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Paste link', exact: true }).click();

  const title = 'Lemon Lentil Bowls';
  const pages = [
    [title, 'Serves 3', 'Ingredients:', '1 1/2 cups lentils', '2 tsp cumin'],
    ['Directions:', '1. Rinse the lentils.', '2. Stir in the cumin.', 'Notes:', 'Serve warm.']
  ];
  const images = await page.evaluate((scans) => scans.map((lines) => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 440;
    const drawing = canvas.getContext('2d');
    if (!drawing) throw new Error('Could not prepare the test scan');
    drawing.fillStyle = '#fff';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.fillStyle = '#000';
    drawing.font = '44px Arial';
    lines.forEach((line, index) => drawing.fillText(line, 55, 70 + index * 73));
    return canvas.toDataURL('image/png').split(',')[1];
  }), pages);
  const appOrigin = new URL(page.url()).origin;
  const scannerRequests: string[] = [];
  page.on('request', (request) => { if (/tesseract|\/ocr\//i.test(request.url())) scannerRequests.push(request.url()); });
  await page.getByLabel('Recipe photos', { exact: true }).setInputFiles(images.map((image, index) => ({
    name: `page-${index + 1}.png`, mimeType: 'image/png', buffer: Buffer.from(image, 'base64')
  })));

  const scanned = page.getByLabel('Paste or review scanned text', { exact: true });
  await expect(scanned).toHaveValue(/Rinse the lentils\.[\s\S]*Stir in the cumin\./, { timeout: 25_000 });
  expect(scannerRequests.some((url) => new URL(url).pathname === '/ocr/worker.min.js')).toBe(true);
  expect(scannerRequests.every((url) => new URL(url).origin === appOrigin)).toBe(true);
  await page.getByRole('button', { name: 'Review recipe draft' }).click();
  const draft = page.getByRole('dialog');
  await expect(draft.getByLabel('Recipe name', { exact: true })).toHaveValue(title);
  await expect(draft.getByLabel('Ingredients', { exact: true })).toHaveValue(/1 1\/2 cups lentils\s+2 tsp cumin/);
  const savedTitle = `${title} ${testInfo.project.name}-${Date.now()}`;
  await draft.getByLabel('Recipe name', { exact: true }).fill(savedTitle);
  await draft.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^${savedTitle}`) }).click();
  await expect(draft.getByRole('heading', { name: savedTitle, exact: true })).toBeVisible();
  await expect(draft.getByText('Stir in the cumin.', { exact: true })).toBeVisible();
});

test('the desktop clipper reviews markup from an open page without fetching the publisher', async ({ page, context }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const bookmark = await page.getByLabel('Bookmark address').inputValue();
  const sourceUrl = 'https://example.test/spring-lunch';
  const publisher = await context.newPage();
  await publisher.route(sourceUrl, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Spring lunch</title>
    <script type="application/ld+json">${JSON.stringify({ '@graph': [
      { '@type': 'Recipe', name: 'Lemon chickpeas', recipeIngredient: ['1 cup chickpeas'], recipeInstructions: ['Toss with lemon.'], image: '/chickpeas.jpg', totalTime: 'PT45M' },
      { '@type': 'Recipe', name: 'Cucumber salad', recipeIngredient: ['1 cucumber'], recipeInstructions: ['Slice the cucumber.'] }
    ] })}</script><a id="bookmark" href="#">Clip this page</a>` }));
  await publisher.goto(sourceUrl);
  await publisher.getByRole('link', { name: 'Clip this page' }).evaluate((link, address) => { (link as HTMLAnchorElement).href = address; }, bookmark);
  const [clipped] = await Promise.all([
    context.waitForEvent('page'),
    publisher.getByRole('link', { name: 'Clip this page' }).click()
  ]);
  try {
    await expect(clipped.getByText('A clipped recipe is ready.')).toBeVisible();
    expect(new URL(clipped.url()).hash).toBe('');
    await clipped.getByRole('button', { name: 'Review recipe', exact: true }).click();
    await expect(clipped.getByRole('heading', { name: 'Choose a recipe to review' })).toBeVisible();
    await clipped.getByRole('button', { name: 'Lemon chickpeas' }).click();
    await expect(clipped.getByLabel('Recipe name')).toHaveValue('Lemon chickpeas');
    await openRecipeSection(clipped, 'Recipe details');
    await expect(clipped.getByLabel('Source link')).toHaveValue(sourceUrl);
    await expect(clipped.getByLabel('Photo address')).toHaveValue('https://example.test/chickpeas.jpg');
    await expect(clipped.getByLabel('Ingredients', { exact: true })).toHaveValue('1 cup chickpeas');
    await openRecipeSection(clipped, 'Timing and yield');
    await expect(clipped.getByLabel('Total minutes', { exact: true })).toHaveValue('45');
    await clipped.getByRole('button', { name: 'Cancel', exact: true }).click();
    const outlook: WorkspaceView = JSON.parse((await requestOn(clipped, '/api/workspace')).text);
    expect(outlook.recipes.some((recipe) => recipe.sourceUrl === sourceUrl)).toBe(false);
  } finally { await clipped.close(); await publisher.close(); }
});

test('personal ratings follow a recipe revision and refresh an open detail on another device', async ({ page, browser }, testInfo) => {
  await signIn(page);
  const title = `Roasted peaches ${testInfo.project.name}-${Date.now()}`;
  const saved = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change: {
    type: 'recipe-save', id: crypto.randomUUID(), expectedRevision: null, initialRating: 2, labels: [], personalNotes: '',
    content: { title, description: '', imageUrl: '', sourceUrl: '', servings: null, yieldText: '', prepMinutes: null, cookMinutes: null,
      ingredients: [], steps: [], prepNotes: '' }
  } });
  expect(JSON.parse(saved.text)).toEqual({ status: 'applied' });
  await page.reload();

  const mirror = await browser.newPage();
  const open = async (tab: Page) => {
    const card = tab.getByRole('button', { name: new RegExp(`^${title}`) });
    await card.click();
    return tab.getByLabel('My rating');
  };
  const resume = async () => {
    await mirror.bringToFront();
    await mirror.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
  try {
    await signIn(mirror);
    await mirror.getByRole('button', { name: 'Recipes', exact: true }).click();
    const mirroredRating = await open(mirror);
    await expect(mirroredRating).toHaveValue('2');

    await page.getByRole('button', { name: 'Recipes', exact: true }).click();
    let rating = await open(page);
    await rating.selectOption('5');
    await expect(rating).toBeEnabled();
    await resume();
    await expect(mirroredRating).toHaveValue('5');

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await openRecipeSection(page, 'Recipe details');
    await page.getByLabel('Description').fill('Serve warm with yogurt.');
    await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: new RegExp(`${title}.*5 of 5 stars`) })).toBeVisible();
    rating = await open(page);
    await expect(rating).toHaveValue('5');
    await rating.selectOption('0');
    await expect(rating).toBeEnabled();
    await resume();
    await expect(mirroredRating).toHaveValue('0');
    await expect(mirror.getByRole('dialog').getByText('Serve warm with yogurt.')).toBeVisible();
  } finally { await mirror.close(); }
});

test('archived recipes can return to the library without reviving old links or losing versions', async ({ page, browser }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const { workspaceId } = await load();
  const id = crypto.randomUUID();
  const title = `Cumin roasted cauliflower ${id.slice(0, 8)}`;
  const recipe: RecipeContent = { title, description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '',
    prepMinutes: null, cookMinutes: null, ingredients: [], steps: ['Roast until browned.'], prepNotes: '' };
  const revision = crypto.randomUUID();
  const currentRevision = crypto.randomUUID();
  const run = async (change: Change, tab = page) => {
    const response = await requestOn(tab, '/api/workspace', 'POST', { workspaceId, operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    return JSON.parse(response.text);
  };
  const save = async (change: Change) => expect(await run(change)).toEqual({ status: 'applied' });
  await save({ type: 'recipe-save', id, revisionId: revision, expectedRevision: null, labels: [], personalNotes: '', content: recipe });
  await save({ type: 'recipe-save', id, revisionId: currentRevision, expectedRevision: revision, labels: ['Sides'],
    personalNotes: 'Serve with lime.', content: recipe });
  await save({ type: 'recipe-queue', id, queued: true });
  await save({ type: 'recipe-rate', id, rating: 4 });
  const mealId = crypto.randomUUID();
  await save({ type: 'plan-add', id: mealId, day: addDays(localDay(), 3), slot: 'Dinner', kind: 'recipe', recipeId: id, recipeRevisionId: revision });
  const shared = await requestOn(page, '/api/shares', 'POST', { action: 'create', workspace: workspaceId, kind: 'recipe', id });
  expect(shared.status).toBe(200);
  const sharePath = `/api/shares?token=${new URL(JSON.parse(shared.text).url).searchParams.get('share')}`;
  const archivePath = `/api/archived-recipes?workspace=${workspaceId}`;
  const list = async (): Promise<ArchivedRecipePage> => {
    const response = await page.request.get(archivePath);
    expect(response.headers()['cache-control']).toContain('no-store');
    return response.json();
  };
  await page.reload();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  const card = page.locator('.recipe-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await card.click();
  page.once('dialog', (prompt) => prompt.accept());
  await page.getByRole('dialog').getByRole('button', { name: 'Archive recipe', exact: true }).click();
  await expect(card).toHaveCount(0);
  const archived = (await list()).recipes.find((item) => item.id === id)!;
  expect(archived.revisionId).toBe(currentRevision);
  expect((await requestOn(page, sharePath)).status).toBe(404);
  const change = { type: 'recipe-unarchive', id, expectedRevision: currentRevision, archivedAt: archived.archivedAt } as const;
  await save(change);
  await save({ type: 'recipe-archive', id, expectedRevision: currentRevision });
  expect(await run(change)).toMatchObject({ status: 'review' });

  const privateId = crypto.randomUUID();
  const privateRevision = crypto.randomUUID();
  const privateTitle = `Private ${title}`;
  await save({ type: 'recipe-save', id: privateId, revisionId: privateRevision, expectedRevision: null, initiallyPrivate: true,
    content: { ...recipe, title: privateTitle }, labels: [], personalNotes: '' });
  await save({ type: 'recipe-archive', id: privateId, expectedRevision: privateRevision });
  const privateArchive = (await list()).recipes.find((item) => item.id === privateId)!;
  const cursor = new URLSearchParams({ before: privateArchive.archivedAt, beforeId: privateArchive.id });
  const older = await page.request.get(`${archivePath}&${cursor}`);
  expect((await older.json()).recipes).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
  const member = await browser.newPage();
  let memberId: string | undefined;
  try {
    await signIn(member, 'other@example.test');
    expect((await requestOn(member, archivePath)).status).toBe(403);
    const invite = await requestOn(page, '/api/households', 'POST', { action: 'invite', workspace: workspaceId });
    const token = new URL(JSON.parse(invite.text).url).searchParams.get('join');
    expect((await requestOn(member, '/api/households', 'POST', { action: 'accept', token })).status).toBe(200);
    memberId = JSON.parse((await requestOn(member, '/api/workspace')).text).accountId;
    const allowed = await requestOn(member, archivePath);
    expect(allowed.status).toBe(200);
    expect(JSON.parse(allowed.text).recipes).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
    expect(JSON.parse(allowed.text).recipes).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: privateId })]));
    expect(await run({ type: 'recipe-unarchive', id: privateId, expectedRevision: privateRevision, archivedAt: privateArchive.archivedAt }, member))
      .toMatchObject({ status: 'review' });
  } finally {
    if (memberId) await requestOn(page, '/api/households', 'POST', { action: 'remove-member', workspace: workspaceId, member: memberId });
    await member.close();
  }

  const archive = page.getByRole('button', { name: 'Archived recipes', exact: true });
  await archive.click();
  const heading = page.getByRole('heading', { name: 'Archived recipes', exact: true });
  await expect(heading).toBeFocused();
  const restore = page.getByRole('button', { name: `Restore ${title}`, exact: true });
  await restore.focus();
  await restore.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: `${title} returned to your library.` })).toBeVisible();
  await expect(restore).toHaveCount(0);
  await expect(heading).toBeFocused();
  await page.getByRole('button', { name: 'Back to recipes' }).click();
  await expect(archive).toBeFocused();
  await expect(card).toBeVisible();
  const updated = await load();
  expect(updated.recipes.find((item) => item.id === id)).toMatchObject({ revisionId: currentRevision, queued: true, rating: 4,
    personalNotes: 'Serve with lime.', labels: ['Sides'] });
  expect(updated.plan.find((entry) => entry.id === mealId)).toMatchObject({ revisionId: revision, title });
  expect((await requestOn(page, sharePath)).status).toBe(404);
  const historyPath = `/api/recipe-history?workspace=${workspaceId}&recipe=${id}&revision=${revision}`;
  expect((await requestOn(page, historyPath)).status).toBe(200);
});

test('recipe version history previews the oldest version and restores it without changing pinned meals', async ({ page, browser }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const { workspaceId } = await load();
  const id = crypto.randomUUID();
  const title = `Orange roast squash ${id.slice(0, 8)}`;
  const currentTitle = `${title} with thyme`;
  const content: RecipeContent = { title, description: '', imageUrl: '', sourceUrl: '', servings: null, yieldText: '',
    prepMinutes: 10, cookMinutes: 30, ingredients: [], steps: ['Roast with orange zest.'], prepNotes: '' };
  const command = async (change: Change, tab = page) => {
    const response = await requestOn(tab, '/api/workspace', 'POST', { workspaceId, operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    return JSON.parse(response.text);
  };
  const saved = async (change: Change) => expect(await command(change)).toEqual({ status: 'applied' });
  const original = crypto.randomUUID();
  await saved({ type: 'recipe-save', id, revisionId: original, expectedRevision: null, labels: [], personalNotes: '', content });
  let latest = original;
  for (let index = 1; index <= 10; index++) {
    const revisionId = crypto.randomUUID();
    await saved({ type: 'recipe-save', id, revisionId, expectedRevision: latest, labels: ['Sunday'], personalNotes: 'Serve with grains.',
      content: { ...content, title: currentTitle, steps: ['Roast with thyme.'], totalMinutes: 40 + index } });
    latest = revisionId;
  }
  await saved({ type: 'recipe-queue', id, queued: true });
  await saved({ type: 'recipe-rate', id, rating: 5 });
  const mealId = crypto.randomUUID();
  await saved({ type: 'plan-add', id: mealId, day: localDay(), slot: 'Dinner', kind: 'recipe', recipeId: id, recipeRevisionId: latest });
  expect(await command({ type: 'recipe-restore', id, sourceRevision: original, expectedRevision: crypto.randomUUID() })).toMatchObject({ status: 'review' });

  await page.reload();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.locator('.recipe-card').filter({ has: page.getByRole('heading', { name: currentTitle, exact: true }) }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Version history' }).click();
  await expect(dialog.getByRole('heading', { name: 'Recipe version history' })).toBeVisible();
  const versions = dialog.locator('.recipe-versions button');
  await expect(versions).toHaveCount(10);
  await expect(versions.first()).toContainText('Current version');
  await dialog.getByRole('button', { name: 'Older versions' }).click();
  await expect(versions).toHaveCount(1);
  await versions.first().click();
  await expect(dialog.getByText('Roast with orange zest.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Back to versions' }).click();
  await expect(dialog.getByRole('heading', { name: 'Saved versions' })).toBeFocused();
  await versions.first().click();
  await dialog.getByRole('button', { name: 'Restore this version' }).click();
  await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(dialog.getByText('Recipe version restored.')).toBeVisible();

  const restored = await load();
  const recipe = restored.recipes.find((item) => item.id === id)!;
  expect(recipe).toMatchObject({ title, steps: content.steps, labels: ['Sunday'], personalNotes: 'Serve with grains.', queued: true, rating: 5 });
  expect([original, latest]).not.toContain(recipe.revisionId);
  expect(recipe.totalMinutes).toBeUndefined();
  expect(restored.plan.find((entry) => entry.id === mealId)).toMatchObject({ revisionId: latest, title: currentTitle });
  const history = (revision: string) => `/api/recipe-history?${new URLSearchParams({ workspace: workspaceId, recipe: id, revision })}`;
  const previous = await page.request.get(history(latest));
  expect(previous.headers()['cache-control']).toContain('no-store');
  expect(await previous.json()).toMatchObject({ current: false, title: currentTitle });

  const member = await browser.newPage();
  let memberId: string | undefined;
  try {
    await signIn(member, 'other@example.test');
    expect((await requestOn(member, history(original))).status).toBe(403);
    const invite = await requestOn(page, '/api/households', 'POST', { action: 'invite', workspace: workspaceId });
    const token = new URL(JSON.parse(invite.text).url).searchParams.get('join');
    expect((await requestOn(member, '/api/households', 'POST', { action: 'accept', token })).status).toBe(200);
    memberId = JSON.parse((await requestOn(member, '/api/workspace')).text).accountId;
    expect((await requestOn(member, history(original))).status).toBe(200);
    const privateId = crypto.randomUUID();
    const privateRevision = crypto.randomUUID();
    await saved({ type: 'recipe-save', id: privateId, revisionId: privateRevision, expectedRevision: null, initiallyPrivate: true,
      content, labels: [], personalNotes: '' });
    const privateCurrentRevision = crypto.randomUUID();
    await saved({ type: 'recipe-save', id: privateId, revisionId: privateCurrentRevision, expectedRevision: privateRevision,
      content, labels: [], personalNotes: '' });
    const privateHistory = `/api/recipe-history?${new URLSearchParams({ workspace: workspaceId, recipe: privateId, revision: privateRevision })}`;
    expect((await requestOn(member, privateHistory)).status).toBe(404);
    expect(await command({ type: 'recipe-restore', id: privateId, sourceRevision: privateRevision, expectedRevision: privateCurrentRevision }, member))
      .toMatchObject({ status: 'review' });
    expect(await command({ type: 'recipe-restore', id, sourceRevision: privateRevision, expectedRevision: recipe.revisionId }, member))
      .toMatchObject({ status: 'review' });
  } finally {
    if (memberId) await requestOn(page, '/api/households', 'POST', { action: 'remove-member', workspace: workspaceId, member: memberId });
    await member.close();
  }
});

test('planning history filters account for older meals and pending changes while offline', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const { workspaceId, timeZone } = await load();
  const today = localDay(new Date(), timeZone);
  const marker = crypto.randomUUID().slice(0, 8);
  const titles = [`Yam patties ${marker}`, `Lentil cakes ${marker}`, `Chard toast ${marker}`];
  const ids = titles.map(() => crypto.randomUUID());
  const command = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  for (const [index, title] of titles.entries()) {
    await command({ type: 'recipe-save', id: ids[index], expectedRevision: null, labels: [], personalNotes: '', content: {
      title, description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '', prepMinutes: null, cookMinutes: null,
      ingredients: [], steps: ['Toast until warm.'], prepNotes: ''
    } });
  }
  const recentMeal = crypto.randomUUID();
  const older = addDays(today, -65);
  for (const date of [addDays(today, -80), older, today]) {
    await command({ type: 'plan-add', id: date === today ? recentMeal : crypto.randomUUID(), day: date, slot: 'Dinner', kind: 'recipe', recipeId: ids[0] });
  }
  await command({ type: 'plan-add', id: crypto.randomUUID(), day: addDays(today, 60), slot: 'Dinner', kind: 'recipe', recipeId: ids[1] });
  await command({ type: 'plan-add', id: crypto.randomUUID(), day: today, slot: 'Dinner', kind: 'leftover', recipeId: ids[2] });
  const seeded = await load();
  expect(seeded.planningHistoryOutsideSnapshot?.[ids[0]]).toEqual({ timesPlanned: 2, lastPlanned: older });
  expect(seeded.recipes.find(({ id }) => id === ids[0])).toMatchObject({ timesPlanned: 3, lastPlanned: today });
  expect(seeded.recipes.find(({ id }) => id === ids[2])).toMatchObject({ timesPlanned: 0, lastPlanned: null });

  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const library = page.getByRole('button', { name: 'Recipes', exact: true });
  const cards = page.locator('.recipe-card').filter({ hasText: marker });
  await library.click();
  await page.getByPlaceholder('Search your recipes').fill(marker);
  await expect(cards).toHaveCount(3);
  await page.getByLabel('Sort recipes').selectOption('most-planned');
  await expect(cards.first()).toContainText(titles[0]);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByText('Planning history', { exact: true }).click();
  await page.getByLabel('Times planned').selectOption({ label: '3 or more' });
  await expect(cards).toHaveCount(1);
  await page.getByLabel('Times planned').selectOption({ label: '1 or more' });
  await page.getByLabel('Last planned').selectOption({ label: '1 month ago or earlier' });
  await page.getByLabel('Hide recipes planned in the last two weeks or coming up').check();
  await expect(cards).toHaveCount(0);
  const name = `Older meals ${marker}`;
  await page.getByLabel('New search name').fill(name);
  await page.getByRole('button', { name: 'Save current search' }).click();
  await expect(page.getByRole('option', { name, exact: true })).toBeAttached();

  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const meal = page.getByRole('button', { name: new RegExp(titles[0]) });
  await expect(meal).toBeVisible();
  await context.setOffline(true);
  await meal.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remove meal', exact: true }).click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await library.click();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Saved search').selectOption({ label: name });
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText(titles[0]);
  await cards.first().click();
  await expect(dialog.getByText(new RegExp(`Last planned ${older}\\s*· 2 times planned`))).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await dialog.getByLabel('Recipe collection').selectOption({ label: name });
  const picker = dialog.getByRole('combobox', { name: 'Recipe', exact: true });
  await expect(picker.locator('option').filter({ hasText: titles[0] })).toHaveCount(1);
  await picker.selectOption(ids[0]);
  await dialog.getByLabel('Date', { exact: true }).fill(today);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const synced = await load();
  expect(synced.recipes.find(({ id }) => id === ids[0])).toMatchObject({ timesPlanned: 3, lastPlanned: today });
  expect(synced.plan.some(({ id }) => id === recentMeal)).toBe(false);
});

test('saved searches combine multiple recipe categories, labels, and alternative ingredients', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  const marker = crypto.randomUUID().slice(0, 8);
  const lunch = `Lunch ${marker}`;
  const dinner = `Dinner ${marker}`;
  const fast = `Fast ${marker}`;
  const pantry = `Pantry ${marker}`;
  const alpha = `Apple stew ${marker}`;
  const zeta = `Zucchini soup ${marker}`;
  const titles = [alpha, zeta, `Garlic rice ${marker}`, `Breakfast toast ${marker}`];
  const entries = [
    { course: lunch, labels: [fast], ingredients: ['Rice', 'Potato'] },
    { course: dinner, labels: [pantry], ingredients: ['Rice', 'Potato', 'Kale'] },
    { course: lunch, labels: [pantry], ingredients: ['Rice', 'Potato', 'Garlic'] },
    { course: 'Breakfast', labels: [fast], ingredients: ['Rice', 'Kale'] }
  ];
  for (const [index, entry] of entries.entries()) {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change: {
      type: 'recipe-save', id: crypto.randomUUID(), expectedRevision: null, labels: entry.labels, personalNotes: '', content: {
        title: titles[index], description: '', imageUrl: '', sourceUrl: '', servings: null, yieldText: '', prepMinutes: null, cookMinutes: null,
        ingredients: entry.ingredients.map((name) => ({ id: crypto.randomUUID(), name, original: name, amount: null, unit: '', section: '' })),
        steps: [], prepNotes: '', categories: { course: entry.course }
      }
    } });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  }
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByPlaceholder('Search your recipes').fill(marker);
  const cards = page.locator('.recipe-card');
  await expect(cards).toHaveCount(4);
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Include all ingredients').fill('rice');
  await page.getByLabel('Include any ingredient').fill('potato, kale');
  await page.getByLabel('Exclude ingredients').fill('garlic');
  await page.getByText('Recipe categories', { exact: true }).click();
  const course = page.getByRole('combobox', { name: 'Course', exact: true });
  await course.selectOption({ label: lunch });
  await course.selectOption({ label: dinner });
  await page.getByText('Recipe labels', { exact: true }).click();
  const label = page.getByRole('combobox', { name: 'Recipe label', exact: true });
  await label.selectOption({ label: fast });
  await label.selectOption({ label: pantry });
  await page.getByLabel('Sort recipes').selectOption('ingredient-match');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(zeta);
  const search = `Pantry alternatives ${marker}`;
  await page.getByLabel('New search name').fill(search);
  await page.getByRole('button', { name: 'Save current search' }).click();
  await expect(page.getByRole('option', { name: search, exact: true })).toBeAttached();
  await page.getByRole('button', { name: `Remove course filter ${dinner}`, exact: true }).click();
  await expect(course).toBeFocused();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText(alpha);
  await page.getByRole('combobox', { name: 'Saved search' }).selectOption({ label: search });
  await expect(cards).toHaveCount(2);
  await expect(page.getByRole('button', { name: `Remove recipe label filter ${pantry}`, exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Recipe collection').selectOption({ label: search });
  const options = dialog.getByRole('combobox', { name: 'Recipe', exact: true }).locator('option');
  await expect(options).toHaveCount(3);
  await expect(options.nth(1)).toHaveText(zeta);
  await expect(options.nth(2)).toHaveText(alpha);
});

test('recipe categories survive offline edits, legacy saves, and saved planner searches', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const marker = crypto.randomUUID().slice(0, 8);
  const title = `Roasted celery salad ${marker}`;
  const course = `Lunch ${marker}`;
  const cuisine = `Mediterranean ${marker}`;
  const mainIngredient = `Celery ${marker}`;
  const library = page.getByRole('button', { name: 'Recipes', exact: true });
  const dialog = page.getByRole('dialog');
  await library.click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'New recipe', exact: true }).click();
  await dialog.getByLabel('Recipe name').fill(title);
  await openRecipeSection(dialog, 'Recipe categories');
  await dialog.getByLabel('Course', { exact: true }).fill(course);
  await dialog.getByLabel('Cuisine', { exact: true }).fill(cuisine);
  await dialog.getByLabel('Main ingredient', { exact: true }).fill(mainIngredient);
  await dialog.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await page.reload();
  await library.click();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByText('Recipe categories', { exact: true }).click();
  const choose = (field: string, label: string) => page.getByRole('combobox', { name: field, exact: true }).selectOption({ label });
  await choose('Course', course);
  await choose('Cuisine', cuisine);
  await choose('Main ingredient', mainIngredient);
  const card = page.locator('.recipe-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(page.locator('.recipe-card')).toHaveCount(1);
  await card.click();
  await expect(dialog.getByRole('list', { name: 'Recipe categories' })).toContainText(mainIngredient);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const synced = await load();
  const current = synced.recipes.find((recipe) => recipe.title === title)!;
  expect(current.categories).toEqual({ course, cuisine, mainIngredient });
  expect(current.labels).toEqual([]);
  const { categories, ...legacyContent } = current;
  const edit = await requestOn(page, '/api/workspace', 'POST', { workspaceId: synced.workspaceId, operationId: crypto.randomUUID(), change: {
    type: 'recipe-save', id: current.id, expectedRevision: current.revisionId, content: { ...legacyContent, description: 'A legacy client edit.' }, labels: [], personalNotes: ''
  } });
  expect(JSON.parse(edit.text)).toEqual({ status: 'applied' });
  expect((await load()).recipes.find(({ id }) => id === current.id)?.categories).toEqual(categories);
  await library.click();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByText('Recipe categories', { exact: true }).click();
  await choose('Cuisine', cuisine);
  const name = `Category search ${marker}`;
  await page.getByLabel('New search name').fill(name);
  await page.getByRole('button', { name: 'Save current search' }).click();
  await expect(page.getByRole('option', { name, exact: true })).toBeAttached();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await dialog.getByLabel('Recipe collection').selectOption({ label: name });
  const options = dialog.getByRole('combobox', { name: 'Recipe', exact: true }).locator('option');
  await expect(options).toHaveCount(2);
  await expect(options.last()).toHaveText(title);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await library.click();
  await card.click();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await openRecipeSection(dialog, 'Recipe categories');
  for (const field of ['Course', 'Cuisine', 'Main ingredient']) await dialog.getByLabel(field, { exact: true }).fill('');
  await dialog.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect.poll(async () => (await load()).recipes.find(({ id }) => id === current.id)?.categories).toEqual({});
});

test('a saved recipe search restores ingredient, time, and nutrition filters and sorting', async ({ page }, testInfo) => {
  await signIn(page);
  const marker = `Discovery ${testInfo.project.name}-${Date.now()}`;
  const nutrition = { calories: 400, protein: 23.5, carbs: 38, fat: 12, source: 'Manual entry' };
  const ingredients = ['Carrots', 'Parsnips', 'Leeks', 'Lemon', 'Pepper', 'Olive oil'].map((name) => ({
    id: crypto.randomUUID(), name, original: name, section: 'For roasting', amount: null, unit: ''
  }));
  for (const [suffix, rating, cookMinutes, totalMinutes] of [
    ['A', 3, 15], ['B', 5, 15], ['C', 4, null], ['D', 5, 15, 90], ['E', 4, 15], ['F', 5, 15], ['G', 5, 10]
  ] as const) {
    const change: Change = {
      type: 'recipe-save', id: crypto.randomUUID(), expectedRevision: null, initialRating: rating, labels: [], personalNotes: '',
      content: { title: `${marker} ${suffix}`, description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '',
        prepMinutes: suffix === 'G' ? 10 : 5, cookMinutes, totalMinutes, ingredients: suffix === 'F' ? ingredients : [],
        nutrition: suffix === 'E' ? null : nutrition, steps: [], prepNotes: '' }
    };
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.text).status).toBe('applied');
  }
  const kitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const longer = kitchen.recipes.find(({ title }) => title === `${marker} D`)!;
  const legacyContent: RecipeContent = { ...longer, description: 'Needs time to rest.' };
  delete legacyContent.totalMinutes;
  const legacySave = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change: {
    type: 'recipe-save', id: longer.id, expectedRevision: longer.revisionId, content: legacyContent, labels: [], personalNotes: ''
  } });
  expect(JSON.parse(legacySave.text)).toEqual({ status: 'applied' });
  await page.reload();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByPlaceholder('Search your recipes').fill(marker);
  const cards = page.locator('.recipe-card').filter({ hasText: marker });
  await expect(cards).toHaveCount(7);
  await expect(cards.filter({ hasText: `${marker} D` })).toContainText('90 min');
  await page.getByRole('combobox', { name: 'Sort recipes' }).selectOption('rating');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Minimum total minutes').fill('20');
  await page.getByLabel('Maximum total minutes').fill('20');
  await expect(cards).toHaveCount(5);
  await page.getByLabel('Maximum prep minutes').fill('5');
  await expect(cards).toHaveCount(4);
  await page.getByLabel('Maximum ingredients').selectOption({ label: '5 or fewer' });
  await expect(cards).toHaveCount(3);
  await page.getByText('Nutrition per serving', { exact: true }).click();
  await page.getByLabel('Minimum protein').fill('23.5');
  await page.getByLabel('Maximum calories').fill('400');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(`${marker} B`);
  await expect(cards.first()).toContainText('5 of 5 stars');
  await page.getByLabel('New search name').fill(marker);
  const saveSearch = page.getByRole('button', { name: 'Save current search' });
  await page.getByLabel('Maximum protein').fill('20');
  await expect(saveSearch).toBeDisabled();
  await page.getByLabel('Maximum protein').fill('');
  await saveSearch.click();
  await expect(page.getByRole('option', { name: marker, exact: true })).toBeAttached();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(cards).toHaveCount(7);
  await page.reload();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Saved search' }).selectOption({ label: marker });
  await expect(page.getByRole('combobox', { name: 'Sort recipes' })).toHaveValue('rating');
  await expect(page.getByLabel('Minimum total minutes')).toHaveValue('20');
  await expect(page.getByLabel('Maximum total minutes')).toHaveValue('20');
  await expect(page.getByLabel('Maximum prep minutes')).toHaveValue('5');
  await expect(page.getByLabel('Maximum ingredients')).toHaveValue('5');
  await page.getByText('Nutrition per serving', { exact: true }).click();
  await expect(page.getByLabel('Minimum protein')).toHaveValue('23.5');
  await expect(page.getByLabel('Maximum calories')).toHaveValue('400');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(`${marker} B`);
});

test('simultaneous shopping retries apply only once and reject a reused operation ID', async ({ page }, testInfo) => {
  await signIn(page);
  const snapshot = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const marker = `Idempotent ${testInfo.project.name}-${Date.now()}`;
  const operation = {
    workspaceId: snapshot.workspaceId, operationId: crypto.randomUUID(), change: {
      type: 'manual-add', listId: snapshot.groceries.id, id: crypto.randomUUID(), input: marker, storeId: '', aisle: ''
    }
  };
  const send = (body: typeof operation) => requestOn(page, '/api/workspace', 'POST', body);
  const [first, retry] = await Promise.all([send(operation), send(operation)]);
  expect(first.status).toBe(200);
  expect(JSON.parse(first.text)).toEqual({ status: 'applied' });
  expect(retry).toEqual(first);
  const reused = await send({ ...operation, change: { ...operation.change, id: crypto.randomUUID(), input: 'Different payload' } });
  expect(JSON.parse(reused.text).status).toBe('review');
  const synced = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(synced.groceries.manual.filter((item: { name: string }) => item.name === marker)).toHaveLength(1);
  expect(synced.groceries.revision).toBe(snapshot.groceries.revision + 1);
});

test('iPhone install guide and offline readiness work from a fresh browser', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Install on iPhone', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Install Fork It on iPhone', exact: true })).toBeVisible();
  await expect(page.getByText('Open as Web App', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Fork It', exact: true }).click();
  await submitCredentials(page, 'cook@example.test');
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  const dialog = page.getByRole('dialog');
  const readiness = dialog.getByText('This device is ready for offline shopping.', { exact: true });
  await expect(readiness).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  const cachedFile = '/icon-192.png';
  const removed = await page.evaluate(async (path) => {
    for (const name of await caches.keys()) {
      if (name.startsWith('fork-it-') && await (await caches.open(name)).delete(path)) return true;
    }
    return false;
  }, cachedFile);
  expect(removed).toBe(true);
  await settings.click();
  await expect(readiness).toBeVisible();
  expect(await page.evaluate(async (path) => !!await caches.match(path), cachedFile)).toBe(true);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add item', exact: true })).toBeEnabled();
  await settings.click();
  await expect(readiness).toBeVisible();
});

test('offline shopping reconciles with a concurrent plan edit and replays manual adds once', async ({ page, context, browser }, testInfo) => {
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
  await page.getByRole('button', { name: recipe, exact: true }).click();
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
  const syncTime = page.locator('.grocery-sync time');
  await expect(syncTime).toBeVisible();
  const syncedAt = await syncTime.getAttribute('datetime');
  expect(syncedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  await page.getByRole('button', { name: `Check off ${ingredient}`, exact: true }).click();
  await page.getByLabel('Add grocery item').fill(manual);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(page.getByText('2 pending')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(syncTime).toHaveAttribute('datetime', syncedAt!);
  await expect(page.getByText(manual, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Uncheck ${ingredient}`, exact: true })).toBeVisible();

  const other = await browser.newPage();
  try {
    await signIn(other);
    const snapshot = JSON.parse((await requestOn(other, '/api/workspace')).text);
    const entry = snapshot.plan.find((item: { title: string }) => item.title === recipe);
    expect(entry).toBeDefined();
    const command = await requestOn(other, '/api/workspace', 'POST', {
      operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId,
      change: { type: 'plan-edit', id: entry.id, day: entry.day, slot: entry.slot, expectedVersion: entry.version, servings: { numerator: 6, denominator: 1 } }
    });
    expect(command.status).toBe(200);
    expect(JSON.parse(command.text).status).toBe('applied');

    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    await expect(syncTime).toHaveCount(0);
    const phoneRow = page.locator('.grocery-row').filter({ hasText: ingredient });
    await expect(phoneRow).toContainText('Still needed');
    await expect(phoneRow).toContainText('1 cup');

    await other.reload();
    await other.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(other.getByText(manual, { exact: true })).toHaveCount(1);
    const otherRow = other.locator('.grocery-row').filter({ hasText: ingredient });
    await expect(otherRow).toContainText('Still needed');
    await expect(otherRow).toContainText('1 cup');

    const storeId = crypto.randomUUID();
    const store = `Market ${marker}`;
    const createdStore = await requestOn(other, '/api/workspace', 'POST', {
      operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId,
      change: { type: 'store-save', id: storeId, name: store, aisles: ['Pantry'] }
    });
    expect(JSON.parse(createdStore.text).status).toBe('applied');
    await other.reload();
    await other.getByRole('button', { name: 'Groceries', exact: true }).click();
    await otherRow.getByRole('button', { name: `Sources for ${ingredient}`, exact: true }).click();
    await otherRow.getByRole('button', { name: 'Change placement' }).click();
    await other.getByLabel('Store', { exact: true }).selectOption(storeId);
    await other.getByLabel('Aisle', { exact: true }).selectOption('Pantry');
    await other.getByRole('button', { name: 'Move item', exact: true }).click();
    const relocated = other.locator('.store-list').filter({ has: other.getByRole('heading', { name: store, exact: true }) });
    await expect(relocated.getByRole('heading', { name: 'Pantry' })).toBeVisible();
    await expect(relocated.locator('.grocery-row').filter({ hasText: ingredient })).toContainText('Still needed');
    await expect(relocated.locator('.grocery-row').filter({ hasText: ingredient })).toContainText('1 cup');
    const afterPlacement = JSON.parse((await requestOn(other, '/api/workspace')).text);
    expect(afterPlacement.recipes.find((item: { title: string }) => item.title === recipe).ingredients[0].original).toBe(`1 cup ${ingredient}`);

    const pantryItem = afterPlacement.groceries.manual.find((item: { name: string }) => item.name === manual);
    const stapleId = crypto.randomUUID();
    for (const change of [
      { type: 'manual-edit', listId: afterPlacement.groceries.id, id: pantryItem.id, expectedVersion: pantryItem.version, input: manual, storeId, aisle: 'Pantry' },
      { type: 'staple-add', id: stapleId, name: manual, storeId, aisle: 'Pantry' },
      { type: 'preference-save', ingredient, storeId, aisle: 'Pantry' }
    ]) {
      const seed = await requestOn(other, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId, change });
      expect(JSON.parse(seed.text)).toEqual({ status: 'applied' });
    }
    await other.reload();
    await other.getByRole('button', { name: 'Groceries', exact: true }).click();
    await relocated.getByRole('button', { name: `Check off ${ingredient}`, exact: true }).click();
    await expect(relocated.getByRole('button', { name: `Uncheck ${ingredient}`, exact: true })).toBeVisible();
    await other.getByRole('button', { name: 'Stores & staples', exact: true }).click();
    const organizer = other.getByRole('dialog');
    await organizer.getByRole('combobox', { name: 'Store to edit', exact: true }).selectOption(storeId);
    const newStore = `Corner shop ${marker}`;
    await organizer.getByLabel('Store name', { exact: true }).fill(newStore);
    await organizer.getByLabel('Aisle 1', { exact: true }).fill('Dry goods');
    await organizer.getByLabel('Additional aisles', { exact: true }).fill('Bakery');
    await organizer.getByRole('button', { name: 'Save store', exact: true }).click();
    await expect(organizer.getByRole('combobox', { name: 'Store to edit', exact: true }).getByRole('option', { name: newStore, exact: true })).toBeAttached();
    await organizer.getByRole('button', { name: 'Close', exact: true }).click();
    const shop = other.locator('.store-list').filter({ has: other.getByRole('heading', { name: newStore, exact: true }) });
    await expect(shop.getByRole('heading', { name: 'Dry goods', exact: true })).toBeVisible();
    await expect(shop.getByRole('button', { name: `Uncheck ${ingredient}`, exact: true })).toBeVisible();
    await expect(shop.getByText(manual, { exact: true })).toBeVisible();
    const renamed: WorkspaceView = JSON.parse((await requestOn(other, '/api/workspace')).text);
    expect(renamed.stores.find((item) => item.id === storeId)?.aisles).toEqual(['Dry goods', 'Bakery']);
    expect(renamed.groceries.manual.find((item) => item.id === pantryItem.id)?.aisle).toBe('Dry goods');
    expect(renamed.preferences.find((item) => item.ingredientId === ingredient)?.aisle).toBe('Dry goods');
    expect(renamed.staples.find((item) => item.id === stapleId)?.aisle).toBe('Dry goods');

    const bakeryItem = crypto.randomUUID();
    const added = await requestOn(other, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: snapshot.workspaceId,
      change: { type: 'manual-add', listId: renamed.groceries.id, id: bakeryItem, input: `bread ${marker}`, storeId, aisle: 'Bakery' } });
    expect(JSON.parse(added.text)).toEqual({ status: 'applied' });
    await other.reload();
    await other.getByRole('button', { name: 'Groceries', exact: true }).click();
    await other.getByRole('button', { name: 'Stores & staples', exact: true }).click();
    await organizer.getByLabel('Store to edit').selectOption(storeId);
    await organizer.getByRole('button', { name: 'Move Bakery up', exact: true }).click();
    await expect(organizer.getByLabel('Aisle 1', { exact: true })).toHaveValue('Bakery');
    await organizer.getByRole('button', { name: 'Save store', exact: true }).click();
    await expect(organizer.getByLabel('Store to edit')).toHaveValue('');
    await organizer.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(shop.getByRole('heading', { level: 3, name: /^(Bakery|Dry goods)$/ })).toHaveText(['Bakery', 'Dry goods']);
    const reordered: WorkspaceView = JSON.parse((await requestOn(other, '/api/workspace')).text);
    expect(reordered.groceries.manual.find(({ id }) => id === pantryItem.id)?.version)
      .toBe(renamed.groceries.manual.find(({ id }) => id === pantryItem.id)?.version);

    await other.getByRole('button', { name: 'Stores & staples', exact: true }).click();
    await organizer.getByLabel('Store to edit').selectOption(storeId);
    await organizer.getByRole('button', { name: 'Remove aisle Dry goods', exact: true }).click();
    await expect(organizer.getByLabel('Aisle 1', { exact: true })).toBeFocused();
    other.once('dialog', (prompt) => prompt.accept());
    await organizer.getByRole('button', { name: 'Save store', exact: true }).click();
    await expect(organizer.getByLabel('Store to edit')).toHaveValue('');
    await organizer.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(shop.getByRole('heading', { name: 'Dry goods', exact: true })).toHaveCount(0);
    await expect(shop.getByRole('button', { name: `Uncheck ${ingredient}`, exact: true })).toBeVisible();
    const remaining: WorkspaceView = JSON.parse((await requestOn(other, '/api/workspace')).text);
    expect(remaining.stores.find(({ id }) => id === storeId)?.aisles).toEqual(['Bakery']);
    expect(remaining.groceries.manual.find(({ id }) => id === pantryItem.id)).toMatchObject({ storeId, aisle: '' });
    expect(remaining.groceries.manual.find(({ id }) => id === bakeryItem)).toMatchObject({ storeId, aisle: 'Bakery' });
    expect(remaining.preferences.find(({ ingredientId }) => ingredientId === ingredient)).toMatchObject({ storeId, aisle: '' });
    expect(remaining.staples.find(({ id }) => id === stapleId)).toMatchObject({ storeId, aisle: '' });
  } finally { await other.close(); }
});

test('staple edits change future copies and preserve items already on the list', async ({ page }, testInfo) => {
  await signIn(page);
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const storeId = crypto.randomUUID();
  const original = `lemons ${marker}`;
  const updated = `oat rolls ${marker}`;
  const store = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change: {
    type: 'store-save', id: storeId, name: `Market ${marker}`, aisles: ['Produce', 'Bakery']
  } });
  expect(JSON.parse(store.text)).toEqual({ status: 'applied' });
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const open = page.getByRole('button', { name: 'Stores & staples', exact: true });
  await open.click();
  const organizer = page.getByRole('dialog');
  const staples = organizer.getByRole('region', { name: 'Staples', exact: true });
  const row = (text: string) => staples.getByRole('listitem').filter({ hasText: text });
  const name = staples.getByLabel('Staple', { exact: true });
  const aisle = staples.getByRole('combobox', { name: 'Staple aisle', exact: true });
  const copy = async (text: string) => {
    const button = row(text).getByRole('button', { name: 'Add to list', exact: true });
    await button.click();
    await expect(button).toBeEnabled();
    await organizer.getByRole('button', { name: 'Close', exact: true }).click();
  };
  await name.fill(`2 ${original}`);
  await staples.getByRole('combobox', { name: 'Staple store', exact: true }).selectOption(storeId);
  await aisle.selectOption('Produce');
  await staples.getByRole('button', { name: 'Save staple', exact: true }).click();
  await expect(row(original)).toContainText('Produce');
  await copy(original);
  await page.getByRole('button', { name: `Check off ${original}`, exact: true }).click();
  await expect(page.getByRole('button', { name: `Uncheck ${original}`, exact: true })).toBeVisible();

  await open.click();
  await row(original).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(name).toHaveValue(`2 ${original}`);
  await expect(aisle).toHaveValue('Produce');
  await name.fill(`3 ${updated}`);
  await aisle.selectOption('Bakery');
  await staples.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(row(updated)).toContainText('Bakery');
  await expect(row(original)).toHaveCount(0);
  await copy(updated);
  const kitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(kitchen.groceries.manual.find((item) => item.name === original)).toMatchObject({ storeId, aisle: 'Produce', status: 'checked', amount: { numerator: 2, denominator: 1 } });
  expect(kitchen.groceries.manual.find((item) => item.name === updated)).toMatchObject({ storeId, aisle: 'Bakery', status: 'needed', amount: { numerator: 3, denominator: 1 } });
});

test('moving a manual grocery item preserves its exact quantity and check state', async ({ page }, testInfo) => {
  await signIn(page);
  const name = `ground fennel ${testInfo.project.name}-${Date.now()}`;
  const storeId = crypto.randomUUID();
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const store = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(),
    change: { type: 'store-save', id: storeId, name: `Market ${name}`, aisles: ['Spices'] } });
  expect(JSON.parse(store.text)).toEqual({ status: 'applied' });
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByLabel('Add grocery item').fill(`0.000001 kg ${name}`);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await page.evaluate(() => {
    const fetchNormally = window.fetch.bind(window);
    let holdRefresh = false;
    window.fetch = async (input, options) => {
      const response = await fetchNormally(input, options);
      if (input === '/api/workspace' && options?.method === 'POST' && typeof options.body === 'string'
        && JSON.parse(options.body).change.type === 'manual-state') holdRefresh = true;
      if (holdRefresh && typeof input === 'string' && input.startsWith('/api/workspace?')) {
        holdRefresh = false;
        await new Promise<void>((resolve) => {
          window.addEventListener('test-resume-grocery-refresh', () => resolve(), { once: true });
          document.documentElement.dataset.groceryRefreshPaused = 'true';
        });
      }
      return response;
    };
  });
  await page.getByRole('button', { name: `Check off ${name}`, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-grocery-refresh-paused', 'true');
  const row = page.locator('.grocery-row').filter({ hasText: name });
  await expect(row.getByRole('button', { name: `Uncheck ${name}`, exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('test-resume-grocery-refresh')));
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const field = page.getByLabel('Edit grocery item', { exact: true });
  await expect(field).toHaveValue(`1/1000000 kg ${name}`);
  const form = page.locator('form').filter({ has: field });
  await form.getByRole('combobox', { name: 'Store', exact: true }).selectOption(storeId);
  await form.getByRole('combobox', { name: 'Aisle', exact: true }).selectOption('Spices');
  await form.getByRole('button', { name: 'Save item' }).click();
  await expect(field).toBeHidden();
  await expect.poll(async () => (await load()).groceries.manual.find((item) => item.name === name)).toMatchObject({
    amount: { numerator: 1, denominator: 1_000_000 }, unit: 'kg', status: 'checked', storeId, aisle: 'Spices'
  });

  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await field.fill(`0.000001 kg ${name}`);
  await form.getByRole('button', { name: 'Save item' }).click();
  await expect(field).toBeHidden();
  await expect(row.getByRole('button', { name: `Uncheck ${name}`, exact: true })).toBeVisible();

  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await field.fill(`1/32 kg ${name}`);
  await form.getByRole('button', { name: 'Save item' }).click();
  await expect(row.getByRole('button', { name: `Check off ${name}`, exact: true })).toBeVisible();
  await expect.poll(async () => (await load()).groceries.manual.find((item) => item.name === name)).toMatchObject({
    amount: { numerator: 1, denominator: 32 }, unit: 'kg', status: 'needed', storeId, aisle: 'Spices'
  });
});

test('grocery sharing, print and offline exports keep aisles and remaining quantities', async ({ page, context }, testInfo) => {
  await page.addInitScript((shareSheet) => {
    const capture = (text: string) => { document.documentElement.dataset.sharedGroceries = text; };
    Object.defineProperty(navigator, 'share', {
      value: shareSheet ? async (data: ShareData) => capture(data.text ?? '') : undefined
    });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => capture(text) } });
    window.print = () => { window.dispatchEvent(new Event('beforeprint')); };
  }, testInfo.project.name === 'iphone-webkit');
  await signIn(page);
  const marker = `share-${testInfo.project.name}-${Date.now()}`;
  const rice = `rice ${marker}`;
  const lemons = `lemons ${marker}`;
  const storeName = `Market ${marker}`;
  const storeId = crypto.randomUUID();
  const mealId = crypto.randomUUID();
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const { id: listId, start: day, end } = initial.groceries;
  const send = async (change: Change) => {
    const result = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(JSON.parse(result.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'store-save', id: storeId, name: storeName, aisles: ['Produce', 'Pantry'] });
  await send({ type: 'preference-save', ingredient: rice, storeId, aisle: 'Pantry' });
  await send({ type: 'plan-add', id: mealId, day, slot: 'Dinner', kind: 'ingredient', title: `2 cups ${rice}` });
  const withMeal = await load();
  const row = groceryRows(withMeal).find((entry) => entry.name === rice)!;
  await send({
    type: 'grocery-intent', listId, rangeRevision: withMeal.groceries.rangeRevision, rowKey: row.key,
    intent: { action: 'check', version: 0, sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, amount: row.amount }
  });
  await send({ type: 'plan-edit', id: mealId, day, slot: 'Dinner', expectedVersion: 0, title: `3 cups ${rice}` });
  await send({ type: 'manual-add', listId, id: crypto.randomUUID(), input: `2 ${lemons}`, storeId, aisle: 'Produce' });
  for (const status of ['checked', 'skipped'] as const) {
    const id = crypto.randomUUID();
    await send({ type: 'manual-add', listId, id, input: `${status} ${marker}`, storeId, aisle: 'Produce' });
    await send({ type: 'manual-state', listId, id, expectedVersion: 0, status });
  }

  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: 'Share list' }).click();
  const shared = page.locator('html');
  const expected = [storeName, 'Produce', `- 2 ${lemons}`, 'Pantry', `- 1 cup ${rice}`].join('\n');
  await expect(shared).toHaveAttribute('data-shared-groceries', new RegExp(expected));
  const text = await shared.getAttribute('data-shared-groceries');
  expect(text).toContain(`${day} to ${end}`);
  expect(text).not.toContain(`checked ${marker}`);
  expect(text).not.toContain(`skipped ${marker}`);

  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  const output = page.getByRole('region', { name: 'Printable groceries' });
  await expect(output).toBeVisible();
  const shop = output.locator('section').filter({ has: page.getByRole('heading', { name: storeName, exact: true }) });
  await expect(shop.getByRole('heading', { level: 3 })).toHaveText(['Produce', 'Pantry']);
  await expect(shop.getByRole('listitem')).toHaveText([`2 ${lemons}`, `1 cup ${rice}`]);
  await expect(output.getByText(`${day} to ${end}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share list' })).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  await expect(page.getByRole('button', { name: 'Share list' })).toBeVisible();

  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  const pending = `crème, "vanilla" ${marker}`;
  const input = page.getByLabel('Add grocery item');
  const button = page.getByRole('button', { name: 'Add item', exact: true });
  await input.fill(`1/3 tsp ${pending}`);
  await button.click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('');
  await input.fill(`@shop ${marker}`);
  await button.click();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
  const download = await event;
  expect(download.suggestedFilename()).toBe(`fork-it-groceries-${day}-to-${end}.csv`);
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv.startsWith('\uFEFF"Item","Quantity","Unit","Store","Aisle","From","Through"\r\n')).toBe(true);
  const rows = csv.split('\r\n');
  expect(rows).toContain(`"${lemons}","2","","${storeName}","Produce","${day}","${end}"`);
  expect(rows).toContain(`"${rice}","1","cup","${storeName}","Pantry","${day}","${end}"`);
  expect(rows).toContain(`"crème, ""vanilla"" ${marker}","'1/3","tsp","Unassigned","","${day}","${end}"`);
  expect(rows).toContain(`"'@shop ${marker}","","","Unassigned","","${day}","${end}"`);
  expect(csv).not.toContain(`checked ${marker}`);
  expect(csv).not.toContain(`skipped ${marker}`);
  await downloadPdf(page, page.getByRole('main'), 'fork-it-groceries.pdf');
});

test('offline recipe revisions can be scheduled and conflicted text stays available for review', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const id = crypto.randomUUID();
  const marker = id.slice(0, 8);
  const existingTitle = `Pesto toast ${marker}`;
  const draftedTitle = `Chive toast ${marker}`;
  const createdTitle = `Citrus lentils ${marker}`;
  const carrots = `carrots ${marker}`;
  const peppers = `peppers ${marker}`;
  const chives = `chives ${marker}`;
  const note = `Try this with seed bread ${marker}.`;
  const original: RecipeContent = {
    title: existingTitle, description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '', prepMinutes: null, cookMinutes: null,
    ingredients: [], steps: ['Toast the bread.'], prepNotes: ''
  };
  const send = async (change: Change, tab = page) => {
    const result = await requestOn(tab, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(result.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'list-range', start: localDay(), end: localDay() });
  await send({ type: 'recipe-save', id, expectedRevision: null, content: original, labels: [], personalNotes: '' });
  const prior = (await load()).recipes.find((recipe) => recipe.id === id)!;
  const dialog = page.getByRole('dialog');
  const recipes = () => page.getByRole('button', { name: 'Recipes', exact: true }).click();
  const open = (name: string) => page.locator('.recipe-card').filter({ has: page.getByRole('heading', { name, exact: true }) }).click();
  const edit = () => dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  const save = () => dialog.getByRole('button', { name: 'Save recipe', exact: true }).click();
  const addToPlan = async (slot: string) => {
    await dialog.getByRole('button', { name: 'Add to plan', exact: true }).click();
    await dialog.getByRole('combobox', { name: 'Mealtime' }).selectOption(slot);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const desktop = await browser.newPage();
  try {
    await signIn(desktop, email);
    await context.setOffline(true);
    await recipes();
    await page.getByRole('button', { name: 'New recipe', exact: true }).click();
    await openRecipeSection(dialog, 'Recipe details');
    await expect(dialog.getByLabel('Upload photo')).toBeDisabled();
    await dialog.getByLabel('Recipe name').fill(createdTitle);
    await dialog.getByLabel('Servings').fill('2');
    await dialog.getByLabel('Ingredients').fill(`1 cup ${carrots}`);
    await dialog.getByLabel('Directions').fill('Toss with lemon.');
    await save();
    await open(createdTitle);
    await addToPlan('Lunch');
    await open(createdTitle);
    await edit();
    await dialog.getByLabel('Ingredients').fill(`2 cups ${peppers}`);
    await save();
    await open(createdTitle);
    await addToPlan('Dinner');

    await open(existingTitle);
    await edit();
    await dialog.getByLabel('Recipe name').fill(draftedTitle);
    await dialog.getByLabel('Ingredients').fill(`1 cup ${chives}`);
    await openRecipeSection(dialog, 'Notes and nutrition');
    await dialog.getByLabel('Personal notes').fill(note);
    await openRecipeSection(dialog, 'Recipe details');
    await dialog.getByLabel('Labels', { exact: true }).fill('Toast ideas');
    await save();
    await open(draftedTitle);
    await addToPlan('Snack');
    await page.reload();
    await expect(page.getByText('6 pending', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(page.getByRole('button', { name: `Sources for ${peppers}` })).toBeVisible();
    await page.getByRole('button', { name: `Check off ${carrots}`, exact: true }).click();
    await expect(page.getByText('7 pending', { exact: true })).toBeVisible();

    const desktopTitle = `Garlic pesto toast ${marker}`;
    await send({ type: 'recipe-save', id, expectedRevision: prior.revisionId, content: { ...original, title: desktopTitle }, labels: [], personalNotes: '' }, desktop);
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: `Sources for ${chives}` })).toHaveCount(0);
    const synced = await load(desktop);
    const planned = synced.plan.filter((entry) => entry.title === createdTitle);
    expect(planned).toEqual([
      expect.objectContaining({ slot: 'Lunch', recipe: expect.objectContaining({ ingredients: [expect.objectContaining({ name: carrots })] }) }),
      expect.objectContaining({ slot: 'Dinner', recipe: expect.objectContaining({ ingredients: [expect.objectContaining({ name: peppers })] }) })
    ]);
    const check = groceryRows(synced).find(({ name }) => name === carrots)!;
    expect(synced.groceries.generatedState[check.key].covered).toEqual({ numerator: 48, denominator: 1 });
    expect(synced.recipes.find((recipe) => recipe.id === id)?.title).toBe(desktopTitle);
    expect(synced.plan.some((entry) => entry.title === draftedTitle)).toBe(false);

    await page.reload();
    await recipes();
    await page.getByRole('button', { name: `Review draft for ${draftedTitle}`, exact: true }).click();
    await expect(dialog.getByLabel('Recipe name')).toHaveValue(draftedTitle);
    await openRecipeSection(dialog, 'Recipe details');
    await expect(dialog.getByLabel('Labels', { exact: true })).toHaveValue('Toast ideas');
    await openRecipeSection(dialog, 'Notes and nutrition');
    await expect(dialog.getByLabel('Personal notes')).toHaveValue(note);
    await save();
    await expect(page.getByRole('button', { name: `Review draft for ${draftedTitle}`, exact: true })).toHaveCount(0);
    expect((await load(desktop)).recipes.find((recipe) => recipe.id === id)).toMatchObject({ title: draftedTitle, labels: ['Toast ideas'], personalNotes: note });
  } finally { await desktop.close(); }
});

test('offline planner keeps the chosen recipe version and rejects edits based on a conflicting plan', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const id = crypto.randomUUID();
  const marker = id.slice(0, 8);
  const day = localDay();
  const tomorrow = addDays(day, 1);
  const title = `Lime chickpeas ${marker}`;
  const chickpeas = `chickpeas ${marker}`;
  const rice = `rice ${marker}`;
  const note = `Old lunch note ${marker}`;
  const manual = `napkins ${marker}`;
  const riceId = crypto.randomUUID();
  const noteId = crypto.randomUUID();
  const content: RecipeContent = {
    title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '',
    prepMinutes: 5, cookMinutes: null, prepNotes: '', steps: ['Toss with lime.'],
    ingredients: [{ id: crypto.randomUUID(), original: `2 cups ${chickpeas}`, name: chickpeas, section: '', amount: { numerator: 2, denominator: 1 }, unit: 'cup' }]
  };
  const send = async (change: Change, tab = page) => {
    const response = await requestOn(tab, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'list-range', start: day, end: tomorrow });
  await send({ type: 'recipe-save', id, expectedRevision: null, content, labels: [], personalNotes: '' });
  await send({ type: 'plan-add', id: riceId, day, slot: 'Dinner', kind: 'ingredient', title: `2 cups ${rice}` });
  await send({ type: 'plan-add', id: noteId, day, slot: 'Lunch', kind: 'note', title: note });
  const revision = (await load()).recipes.find((recipe) => recipe.id === id)!.revisionId;
  const dialog = page.getByRole('dialog');
  const save = () => dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const meal = (name: string) => page.locator('.plan-entry').filter({ hasText: name });
  const groceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const row = (name: string) => page.locator('.grocery-row').filter({ hasText: name });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const desktop = await browser.newPage();
  try {
    await signIn(desktop, email);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
    await dialog.getByRole('combobox', { name: 'Recipe', exact: true }).selectOption(id);
    await dialog.getByLabel('Servings').fill('2');
    await save();
    await expect(meal(title)).toContainText('Serves 2');
    await meal(title).click();
    await dialog.getByLabel('Date').fill(tomorrow);
    await dialog.getByLabel('Servings').fill('6');
    await save();
    // The same planned playbook applies when tomorrow starts the following week.
    if (weekStart(day) !== weekStart(tomorrow)) await page.getByRole('button', { name: 'Next week', exact: true }).click();
    await meal(title).click();
    await dialog.getByRole('button', { name: 'Mark as done', exact: true }).click();
    await expect(meal(title)).toContainText('Done · Serves 6');
    if (weekStart(day) !== weekStart(tomorrow)) await page.getByRole('button', { name: 'Previous week', exact: true }).click();
    await meal(note).click();
    await dialog.getByRole('button', { name: 'Remove meal', exact: true }).click();
    await expect(meal(note)).toHaveCount(0);
    for (const amount of [3, 4]) {
      await meal(rice).click();
      await dialog.getByLabel('Ingredient', { exact: true }).fill(`${amount} cups ${rice}`);
      await save();
      await expect(meal(rice)).toContainText(`${amount} cups`);
    }
    await groceries();
    await expect(row(chickpeas)).toContainText('3 cup');
    for (const name of [chickpeas, rice]) {
      await row(name).getByRole('button', { name: `Check off ${name}`, exact: true }).click();
      await expect(row(name).getByRole('button', { name: `Uncheck ${name}`, exact: true })).toBeVisible();
    }
    await page.getByLabel('Add grocery item', { exact: true }).fill(manual);
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText('9 pending', { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText('9 pending', { exact: true })).toBeVisible();
    await expect(meal(note)).toHaveCount(0);
    await groceries();
    await expect(row(chickpeas).getByRole('button', { name: `Uncheck ${chickpeas}`, exact: true })).toBeVisible();
    await send({ type: 'recipe-save', id, expectedRevision: revision, content: { ...content, title: `Updated ${title}` }, labels: [], personalNotes: '' }, desktop);
    await send({ type: 'plan-edit', id: riceId, day, slot: 'Dinner', expectedVersion: 0, title: `5 cups ${rice}` }, desktop);
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    await expect(page.getByText('An earlier offline edit could not sync. Review the current plan and grocery list.')).toBeVisible();
    const current = await load(desktop);
    const added = current.plan.filter((entry) => entry.title === title);
    expect(added).toEqual([expect.objectContaining({ day: tomorrow, completed: true, version: 2, revisionId: revision, servings: { numerator: 6, denominator: 1 } })]);
    expect(current.plan.some((entry) => entry.id === noteId)).toBe(false);
    expect(current.plan.find((entry) => entry.id === riceId)).toMatchObject({ title: `5 cups ${rice}`, version: 1 });
    const checked = groceryRows(current).find((entry) => entry.name === chickpeas)!;
    const conflicted = groceryRows(current).find((entry) => entry.name === rice)!;
    expect(current.groceries.generatedState[checked.key].covered).toEqual({ numerator: 144, denominator: 1 });
    expect(current.groceries.generatedState[conflicted.key]).toBeUndefined();
    expect(current.groceries.manual.filter((entry) => entry.name === manual)).toHaveLength(1);
  } finally { await desktop.close(); }
});

test('store filters and item search work offline with check-off and scoped exports', async ({ page, context }) => {
  await signIn(page);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const { id: listId, start: day } = initial.groceries;
  const firstStore = crypto.randomUUID();
  const secondStore = crypto.randomUUID();
  const marker = firstStore.slice(0, 8);
  const apples = `apples ${marker}`;
  const peppers = `peppers ${marker}`;
  const yogurt = `yogurt ${marker}`;
  const limes = `limes ${marker}`;
  const send = async (change: Change) => {
    const result = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(result.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'store-save', id: firstStore, name: `Market ${marker}`, aisles: ['Produce'] });
  await send({ type: 'store-save', id: secondStore, name: `Corner shop ${marker}`, aisles: [] });
  await send({ type: 'preference-save', ingredient: apples, storeId: firstStore, aisle: 'Produce' });
  await send({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `2 ${apples}` });
  await send({ type: 'manual-add', listId, id: crypto.randomUUID(), input: peppers, storeId: firstStore, aisle: 'Produce' });
  await send({ type: 'manual-add', listId, id: crypto.randomUUID(), input: yogurt, storeId: secondStore, aisle: '' });

  const openGroceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const store = page.getByLabel('Shop by store');
  const search = page.getByRole('searchbox', { name: 'Find grocery items' });
  const row = (name: string) => page.locator('.grocery-row').filter({ hasText: name });
  await page.reload();
  await openGroceries();
  await expect(row(yogurt)).toBeVisible();
  await store.selectOption(firstStore);
  await expect(store.locator('option:checked')).toHaveText(`Market ${marker} (2 left)`);
  await expect(row(yogurt)).toHaveCount(0);
  await search.fill(`  APPLES   ${marker.toUpperCase()}  `);
  await expect(row(apples)).toBeVisible();
  await expect(row(peppers)).toHaveCount(0);
  await search.fill(yogurt);
  await expect(page.getByText('No matching grocery items')).toBeVisible();
  await store.selectOption('all');
  await expect(row(yogurt)).toBeVisible();

  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await openGroceries();
  await store.selectOption(firstStore);
  await row(apples).getByRole('button', { name: `Check off ${apples}` }).click();
  await expect(store.locator('option:checked')).toHaveText(`Market ${marker} (1 left)`);
  await page.getByRole('textbox', { name: 'Add grocery item' }).fill(limes);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(row(limes)).toBeVisible();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
  await search.fill(limes);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
  const csv = await readFile((await (await downloadEvent).path())!, 'utf8');
  expect(csv).toContain(`"${limes}","","","Market ${marker}"`);
  expect(csv).toContain(`"${peppers}","","","Market ${marker}"`);
  expect(csv).not.toContain(apples);
  expect(csv).not.toContain(yogurt);

  await context.setOffline(false);
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const synced: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(synced.groceries.manual.filter((item) => item.name === limes)).toEqual([expect.objectContaining({ storeId: firstStore })]);
  const appleRow = groceryRows(synced).find((item) => item.name === apples)!;
  expect(synced.groceries.generatedState[appleRow.key].covered).toEqual({ numerator: 2, denominator: 1 });
});

test('purchased views work offline and show new demand after reconnecting', async ({ page, context, browser }) => {
  await signIn(page);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const storeId = crypto.randomUUID();
  const mealId = crypto.randomUUID();
  const manualId = crypto.randomUUID();
  const skippedId = crypto.randomUUID();
  const marker = storeId.slice(0, 8);
  const rice = `rice ${marker}`;
  const pears = `pears ${marker}`;
  const salt = `salt ${marker}`;
  const { id: listId, start: day } = initial.groceries;
  const send = async (change: Change, tab = page) => {
    const response = await requestOn(tab, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'store-save', id: storeId, name: `Basket Market ${marker}`, aisles: ['Pantry'] });
  await send({ type: 'preference-save', ingredient: rice, storeId, aisle: 'Pantry' });
  await send({ type: 'plan-add', id: mealId, day, slot: 'Dinner', kind: 'ingredient', title: `2 cups ${rice}` });
  await send({ type: 'manual-add', listId, id: manualId, input: pears, storeId, aisle: 'Pantry' });
  await send({ type: 'manual-add', listId, id: skippedId, input: salt, storeId, aisle: 'Pantry' });
  await send({ type: 'manual-state', listId, id: skippedId, expectedVersion: 0, status: 'skipped' });

  const openGroceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const purchased = page.getByRole('combobox', { name: 'Purchased items', exact: true });
  const store = page.getByLabel('Shop by store');
  const rows = page.locator('.store-list .grocery-row');
  const check = (name: string) => page.getByRole('button', { name: `Check off ${name}`, exact: true });
  await page.reload();
  await openGroceries();
  await store.selectOption(storeId);
  await expect(purchased).toHaveValue('aisles');
  await purchased.selectOption('bottom');
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const desktop = await browser.newPage();
  try {
    await signIn(desktop);
    await context.setOffline(true);
    await check(rice).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('heading', { name: 'Purchased', exact: true })).toBeVisible();
    await expect(rows.last()).toContainText(rice);
    await expect(check(pears)).toBeFocused();
    await purchased.selectOption('hidden');
    await expect(rows.filter({ hasText: rice })).toHaveCount(0);
    await check(pears).click();
    await expect(rows.filter({ hasText: pears })).toHaveCount(0);
    await expect(rows.filter({ hasText: salt }).getByRole('button', { name: 'Restore' })).toBeVisible();
    await page.reload();
    await openGroceries();
    await store.selectOption(storeId);
    await expect(purchased).toHaveValue('hidden');
    await expect(rows).toHaveCount(1);

    await send({ type: 'plan-edit', id: mealId, expectedVersion: 0, day, slot: 'Dinner', title: `3 cups ${rice}` }, desktop);
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    const needed = rows.filter({ hasText: rice });
    await expect(needed).toContainText('Still needed');
    await expect(needed).toContainText('1 cup');
    await expect(rows.filter({ hasText: pears })).toHaveCount(0);
    await purchased.selectOption('bottom');
    await expect(rows.last().getByRole('button', { name: `Uncheck ${pears}` })).toBeVisible();
    await page.getByRole('button', { name: `Uncheck ${pears}`, exact: true }).click();
    await expect(check(pears)).toBeVisible();
  } finally { await desktop.close(); }
});

test('manual edits and removal undo work offline without overwriting a newer edit', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const listId = initial.groceries.id;
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const conflictId = crypto.randomUUID();
  const marker = itemId.slice(0, 8);
  const lemon = `lemon zest ${marker}`;
  const zest = `orange zest ${marker}`;
  const pears = `pears ${marker}`;
  const send = async (change: Change, tab = page) => {
    const response = await requestOn(tab, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'store-save', id: first, name: `Corner shop ${marker}`, aisles: ['Produce'] });
  await send({ type: 'store-save', id: second, name: `Market ${marker}`, aisles: ['Pantry'] });
  await send({ type: 'manual-add', listId, id: itemId, input: `1/32 kg ${lemon}`, storeId: first, aisle: 'Produce' });
  await send({ type: 'manual-state', listId, id: itemId, expectedVersion: 0, status: 'checked' });
  await send({ type: 'manual-add', listId, id: conflictId, input: `2 ${pears}`, storeId: first, aisle: 'Produce' });
  const openGroceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const row = (name: string) => page.locator('.grocery-row').filter({ hasText: name });
  const edit = (name: string) => row(name).getByRole('button', { name: 'Edit', exact: true }).click();
  const remove = (name: string) => row(name).getByRole('button', { name: 'Remove', exact: true });
  const undo = page.getByRole('button', { name: 'Undo removal', exact: true });
  const input = page.getByLabel('Edit grocery item');
  const save = () => page.getByRole('button', { name: 'Save item', exact: true }).click();
  await page.reload();
  await openGroceries();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const desktop = await browser.newPage();
  try {
    await signIn(desktop, email);
    await context.setOffline(true);
    await edit(lemon);
    await expect(input).toHaveValue(`1/32 kg ${lemon}`);
    await page.getByRole('combobox', { name: 'Store', exact: true }).selectOption(second);
    await page.getByRole('combobox', { name: 'Aisle', exact: true }).selectOption('Pantry');
    await save();
    const market = page.locator('.store-list').filter({ has: page.getByRole('heading', { name: `Market ${marker}`, exact: true }) });
    await expect(market.getByRole('button', { name: `Uncheck ${lemon}`, exact: true })).toBeVisible();
    await edit(lemon);
    await input.fill(`1/16 kg ${zest}`);
    await save();
    await expect(row(zest).getByRole('button', { name: `Check off ${zest}`, exact: true })).toBeVisible();
    await remove(zest).focus();
    await page.keyboard.press('Space');
    await expect(row(zest)).toHaveCount(0);
    await expect(undo).toBeFocused();

    await page.reload();
    await openGroceries();
    await expect(page.getByText(`Removed ${zest}.`, { exact: true })).toBeVisible();
    await undo.focus();
    await page.keyboard.press('Space');
    const checked = row(zest).getByRole('button', { name: `Check off ${zest}`, exact: true });
    await expect(checked).toBeFocused();
    await checked.click();
    await edit(pears);
    await input.fill(`4 ${pears}`);
    await save();
    await remove(pears).click();
    await expect(page.getByText('7 pending', { exact: true })).toBeVisible();

    await send({ type: 'manual-edit', listId, id: conflictId, expectedVersion: 0, input: `3 ${pears}`, storeId: first, aisle: 'Produce' }, desktop);
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    await expect(page.getByText('An earlier offline edit could not sync. Review the current plan and grocery list.')).toBeVisible();
    const manual = (await load(desktop)).groceries.manual;
    expect(manual.filter(({ id }) => id === itemId)).toEqual([expect.objectContaining({ name: zest, amount: { numerator: 1, denominator: 16 },
      unit: 'kg', version: 6, status: 'checked', storeId: second, aisle: 'Pantry' })]);
    expect(manual.find(({ id }) => id === conflictId)).toMatchObject({ name: pears, amount: { numerator: 3, denominator: 1 }, version: 1 });

    await remove(zest).click();
    await expect(page.getByText(`Removed ${zest}.`, { exact: true })).toBeVisible();
    await expect(undo).toBeEnabled();
    await context.setOffline(true);
    await page.reload();
    await openGroceries();
    await undo.click();
    await expect(row(zest).getByRole('button', { name: `Uncheck ${zest}`, exact: true })).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    expect((await load(desktop)).groceries.manual.find(({ id }) => id === itemId)).toMatchObject({ version: 8, status: 'checked' });
  } finally { await desktop.close(); }
});

test('grocery bulk edits move selected groups, save Staples and reject a stale selection', async ({ page }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const from = crypto.randomUUID();
  const to = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const outsideId = crypto.randomUUID();
  const marker = from.slice(0, 8);
  const origin = `Neighborhood ${marker}`;
  const market = `Market ${marker}`;
  const rice = `rice ${marker}`;
  const lemon = `lemon zest ${marker}`;
  const yogurt = `yogurt ${marker}`;
  const { id: listId, start: day } = initial.groceries;
  const send = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'store-save', id: from, name: origin, aisles: ['Pantry', 'Dairy'] });
  await send({ type: 'store-save', id: to, name: market, aisles: ['Produce'] });
  await send({ type: 'preference-save', ingredient: rice, storeId: from, aisle: 'Pantry' });
  await send({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `1 1/3 cups ${rice}` });
  await send({ type: 'manual-add', listId, id: itemId, input: `1/32 kg ${lemon}`, storeId: from, aisle: 'Pantry' });
  await send({ type: 'manual-state', listId, id: itemId, expectedVersion: 0, status: 'checked' });
  await send({ type: 'manual-add', listId, id: outsideId, input: yogurt, storeId: from, aisle: 'Dairy' });
  const before = await load();
  const planned = groceryRows(before).find((entry) => entry.name === rice)!;
  await send({ type: 'grocery-intent', listId, rangeRevision: before.groceries.rangeRevision, rowKey: planned.key,
    intent: { action: 'check', version: 0, sourceSignature: planned.sourceSignature, demandSignature: planned.demandSignature, amount: planned.amount } });
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const start = () => page.getByRole('button', { name: 'Select items', exact: true }).click();
  const submit = () => page.getByRole('button', { name: 'Apply to selected', exact: true }).click();
  const action = page.getByRole('combobox', { name: 'Action', exact: true });
  const pantry = page.getByRole('button', { name: `Select Pantry group at ${origin}`, exact: true });
  const row = (name: string) => page.locator('.grocery-row').filter({ hasText: name });

  await start();
  await pantry.click();
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: `Select ${yogurt}`, exact: true }).check();
  await expect(page.getByText('3 selected', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: `Select ${yogurt}`, exact: true }).uncheck();
  await action.selectOption('staples');
  await submit();
  await expect(page.getByRole('button', { name: 'Select items', exact: true })).toBeVisible();
  const staples = (await load()).staples.filter((item) => item.name.includes(marker));
  expect(staples).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: `1 1/3 cup ${rice}`, storeId: from, aisle: 'Pantry' }),
    expect.objectContaining({ name: `1/32 kg ${lemon}`, storeId: from, aisle: 'Pantry' })
  ]));
  expect(staples).toHaveLength(2);

  await start();
  await pantry.click();
  await page.getByRole('combobox', { name: 'Destination store' }).selectOption(to);
  await page.getByRole('combobox', { name: 'Destination aisle' }).selectOption('Produce');
  await submit();
  await expect(page.getByRole('button', { name: 'Select items', exact: true })).toBeVisible();
  const moved = await load();
  const movedRice = groceryRows(moved).find((entry) => entry.name === rice)!;
  expect(movedRice).toMatchObject({ storeId: to, aisle: 'Produce', amount: { numerator: 64, denominator: 1 } });
  expect(moved.groceries.generatedState[movedRice.key].covered).toEqual({ numerator: 64, denominator: 1 });
  expect(moved.groceries.manual.find(({ id }) => id === itemId)).toMatchObject({ storeId: to, aisle: 'Produce', status: 'checked', amount: { numerator: 1, denominator: 32 } });

  await start();
  await page.getByRole('button', { name: `Select store ${market}`, exact: true }).click();
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await send({ type: 'manual-edit', listId, id: outsideId, expectedVersion: 0, input: `2 ${yogurt}`, storeId: from, aisle: 'Dairy' });
  await action.selectOption('remove');
  page.once('dialog', (dialog) => dialog.accept());
  await submit();
  await expect(page.getByRole('button', { name: 'Select again', exact: true })).toBeVisible();
  expect((await load()).groceries.manual.some(({ id }) => id === itemId)).toBe(true);
  await page.getByRole('button', { name: 'Select again', exact: true }).click();
  await page.getByRole('button', { name: `Select store ${market}`, exact: true }).click();
  await action.selectOption('remove');
  page.once('dialog', (dialog) => dialog.accept());
  await submit();
  await expect(row(lemon)).toHaveCount(0);
  await expect(row(rice).getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
  await expect(row(yogurt)).toBeVisible();
  const removed = await load();
  expect(removed.groceries.generatedState[movedRice.key].skippedSignature).toBe(movedRice.demandSignature);
  expect(removed.groceries.lastRemovedManual?.id).toBe(itemId);
});

test('bulk Staples can be copied for one trip offline, moved, or removed as a group', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const homeStore = crypto.randomUUID();
  const tripStore = crypto.randomUUID();
  const marker = homeStore.slice(0, 8);
  const lemons = `lemon zest ${marker}`;
  const shallots = `shallots ${marker}`;
  const yogurt = `yogurt ${marker}`;
  const original = [
    { id: crypto.randomUUID(), name: `1/32 kg ${lemons}`, storeId: homeStore, aisle: 'Produce' },
    { id: crypto.randomUUID(), name: `2 ${shallots}`, storeId: homeStore, aisle: 'Produce' },
    { id: crypto.randomUUID(), name: yogurt, storeId: homeStore, aisle: 'Dairy' }
  ];
  const send = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'store-save', id: homeStore, name: `Local ${marker}`, aisles: ['Produce', 'Dairy'] });
  await send({ type: 'store-save', id: tripStore, name: `Market ${marker}`, aisles: ['Pantry'] });
  for (const item of original) await send({ type: 'staple-add', ...item });
  await page.reload();
  const openGroceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await openGroceries();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const start = () => page.getByRole('button', { name: 'Stores & staples', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const close = () => dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const select = () => dialog.getByRole('button', { name: 'Select staples', exact: true }).click();
  const apply = () => dialog.getByRole('button', { name: 'Apply to selected staples', exact: true }).click();
  const group = async (store: string, aisle: string) => {
    await dialog.getByRole('combobox', { name: 'Store to select', exact: true }).selectOption(store);
    await dialog.getByRole('combobox', { name: 'Aisle to select', exact: true }).selectOption(aisle);
    await dialog.getByRole('button', { name: 'Select matching staples', exact: true }).click();
    await expect(dialog.getByText('2 selected', { exact: true })).toBeVisible();
  };
  const destination = async () => {
    await dialog.getByRole('combobox', { name: 'Destination store', exact: true }).selectOption(tripStore);
    await dialog.getByRole('combobox', { name: 'Destination aisle', exact: true }).selectOption('Pantry');
  };
  const action = dialog.getByRole('combobox', { name: 'Staple action', exact: true });

  await context.setOffline(true);
  await start();
  await select();
  await group(homeStore, 'Produce');
  await destination();
  await apply();
  await expect(dialog.getByText('2 staples added to the grocery list.', { exact: true })).toBeVisible();
  await close();
  await page.getByRole('button', { name: `Check off ${lemons}`, exact: true }).click();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
  await page.reload();
  await openGroceries();
  await expect(page.getByRole('button', { name: `Uncheck ${lemons}`, exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const synced = await load();
  expect(synced.staples.filter(({ name }) => name.includes(marker))).toEqual(expect.arrayContaining(original));
  expect(synced.groceries.manual.filter(({ name }) => name === lemons)).toEqual([expect.objectContaining({ amount: { numerator: 1, denominator: 32 }, status: 'checked', storeId: tripStore, aisle: 'Pantry' })]);
  expect(synced.groceries.manual.filter(({ name }) => name === shallots)).toEqual([expect.objectContaining({ amount: { numerator: 2, denominator: 1 }, storeId: tripStore, aisle: 'Pantry' })]);

  await start();
  await select();
  await dialog.getByRole('checkbox', { name: `Select ${yogurt}`, exact: true }).check();
  await apply();
  await expect(dialog.getByText('1 staple added to the grocery list.', { exact: true })).toBeVisible();
  expect((await load()).groceries.manual.find(({ name }) => name === yogurt)).toMatchObject({ storeId: homeStore, aisle: 'Dairy' });

  await select();
  await group(homeStore, 'Produce');
  await action.selectOption('move');
  await destination();
  await apply();
  await expect(dialog.getByText('2 staples moved.', { exact: true })).toBeVisible();
  const moved = (await load()).staples.filter(({ storeId }) => storeId === tripStore);
  expect(moved).toHaveLength(2);
  expect(moved.every(({ aisle }) => aisle === 'Pantry')).toBe(true);

  await select();
  await group(tripStore, 'Pantry');
  await send({ type: 'staple-edit', id: moved[0].id, name: `Updated ${moved[0].name}`, storeId: tripStore, aisle: 'Pantry', previous: moved[0] });
  await action.selectOption('remove');
  page.once('dialog', (prompt) => prompt.accept());
  await apply();
  await expect(dialog.getByRole('button', { name: 'Select staples again', exact: true })).toBeVisible();
  expect((await load()).staples.filter(({ storeId }) => storeId === tripStore)).toHaveLength(2);
  await dialog.getByRole('button', { name: 'Select staples again', exact: true }).click();
  await group(tripStore, 'Pantry');
  page.once('dialog', (prompt) => prompt.accept());
  await apply();
  await expect(dialog.getByText('2 staples removed.', { exact: true })).toBeVisible();
  const result = await load();
  expect(result.staples.filter(({ name }) => name.includes(marker))).toEqual([original[2]]);
  expect(result.groceries.manual.filter(({ name }) => [lemons, shallots, yogurt].includes(name))).toHaveLength(3);
});

test('grocery reset restores the current range and rejects check-offs from before the reset', async ({ page, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const from = localDay(new Date(), initial.timeZone);
  const through = addDays(from, 1);
  const later = addDays(from, 10);
  const defaultStore = crypto.randomUUID();
  const alternate = crypto.randomUUID();
  const manualId = crypto.randomUUID();
  const marker = defaultStore.slice(0, 8);
  const rice = `reset rice ${marker}`;
  const nuts = `reset nuts ${marker}`;
  const beans = `reset beans ${marker}`;
  const laterItem = `later apricots ${marker}`;
  const bread = `bread ${marker}`;
  const napkins = `napkins ${marker}`;
  const send = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'list-range', start: from, end: later });
  await send({ type: 'store-save', id: defaultStore, name: `Market ${marker}`, aisles: ['Pantry'] });
  await send({ type: 'store-save', id: alternate, name: `Corner ${marker}`, aisles: ['Bulk'] });
  await send({ type: 'preference-save', ingredient: rice, storeId: defaultStore, aisle: 'Pantry' });
  for (const [name, day] of [[rice, from], [nuts, from], [beans, through], [laterItem, later]]) {
    await send({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `2 cups ${name}` });
  }
  const place = async (name: string) => {
    const current = await load();
    const row = groceryRows(current).find((item) => item.name === name)!;
    await send({ type: 'grocery-place', listId: current.groceries.id, rangeRevision: current.groceries.rangeRevision, rowKey: row.key,
      sourceSignature: row.sourceSignature, destination: { storeId: alternate, aisle: 'Bulk' } });
  };
  await place(rice);
  await place(laterItem);
  await send({ type: 'list-range', start: from, end: through });
  const prepared = await load();
  for (const [name, action] of [[rice, 'check'], [nuts, 'skip']] as const) {
    const row = groceryRows(prepared).find((item) => item.name === name)!;
    await send({ type: 'grocery-intent', listId: prepared.groceries.id, rangeRevision: prepared.groceries.rangeRevision, rowKey: row.key,
      intent: { action, version: 0, sourceSignature: row.sourceSignature, demandSignature: row.demandSignature, amount: row.amount } });
  }
  const listId = prepared.groceries.id;
  await send({ type: 'manual-add', listId, id: manualId, input: `2 ${bread}`, storeId: alternate, aisle: 'Bulk' });
  await send({ type: 'manual-state', listId, id: manualId, expectedVersion: 0, status: 'checked' });
  const stapleId = crypto.randomUUID();
  await send({ type: 'staple-add', id: stapleId, name: bread, storeId: defaultStore, aisle: 'Pantry' });
  const before = await load();

  const groceries = (tab = page) => tab.getByRole('button', { name: 'Groceries', exact: true }).click();
  const openReset = () => page.getByRole('button', { name: 'Reset list', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const confirmReset = dialog.getByRole('button', { name: 'Reset list', exact: true });
  const removeManual = dialog.getByRole('checkbox', { name: 'Also remove all manually added items', exact: true });
  await page.reload();
  await groceries();
  await openReset();
  await expect(removeManual).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await load()).groceries.revision).toBe(before.groceries.revision);

  const peer = await browser.newPage();
  try {
    await signIn(peer, email);
    await groceries(peer);
    await expect.poll(() => peer.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await peer.context().setOffline(true);
    await peer.getByRole('button', { name: `Check off ${beans}`, exact: true }).click();
    await peer.getByLabel('Add grocery item').fill(napkins);
    await peer.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(peer.getByText('2 pending', { exact: true })).toBeVisible();
    await openReset();
    await confirmReset.click();
    await expect(page.getByText('Grocery list reset.', { exact: true })).toBeVisible();
    const reset = await load();
    expect(reset.groceries).toMatchObject({ start: from, end: through, rangeRevision: before.groceries.rangeRevision + 1 });
    expect(reset.groceries.generatedState).toEqual({});
    expect(reset.groceries.manual.find(({ id }) => id === manualId)).toMatchObject({ status: 'checked', version: 1, storeId: alternate });
    expect(groceryRows(reset).find(({ name }) => name === rice)).toMatchObject({ storeId: defaultStore, aisle: 'Pantry' });
    await peer.context().setOffline(false);
    await expect(peer.getByText('Synced', { exact: true })).toBeVisible();
    await expect(peer.getByText(/the list was reset while this edit was pending/)).toBeVisible();
    await expect(peer.getByRole('button', { name: `Check off ${beans}`, exact: true })).toBeVisible();
    expect((await load(peer)).groceries.manual.some(({ name }) => name === napkins)).toBe(true);
  } finally { await peer.close(); }

  await page.reload();
  await groceries();
  await openReset();
  await removeManual.check();
  const staleId = crypto.randomUUID();
  await send({ type: 'manual-add', listId, id: staleId, input: `Must stay until confirmation ${marker}`, storeId: '', aisle: '' });
  await confirmReset.click();
  await expect(dialog.getByText('The grocery list changed. Review it and confirm the reset again.')).toBeVisible();
  expect((await load()).groceries.manual.some(({ id }) => id === staleId)).toBe(true);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await openReset();
  await expect(removeManual).not.toBeChecked();
  await removeManual.check();
  await confirmReset.click();
  await expect(dialog).toHaveCount(0);
  const cleared = await load();
  expect(cleared.groceries.manual).toHaveLength(0);
  expect(cleared.staples.some(({ id }) => id === stapleId)).toBe(true);
  expect(groceryRows(cleared).filter(({ name }) => [rice, nuts, beans].includes(name))).toHaveLength(3);

  await page.getByRole('button', { name: 'Change dates', exact: true }).click();
  await dialog.getByRole('button', { name: 'Tomorrow', exact: true }).click();
  await expect(dialog.getByLabel('From')).toHaveValue(through);
  await expect(dialog.getByLabel('To')).toHaveValue(through);
  await dialog.getByRole('button', { name: 'Next 14 days', exact: true }).click();
  await expect(dialog.getByLabel('From')).toHaveValue(from);
  await expect(dialog.getByLabel('To')).toHaveValue(addDays(from, 13));
  await dialog.getByRole('button', { name: 'Update dates', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(groceryRows(await load()).find(({ name }) => name === laterItem)).toMatchObject({ storeId: alternate, aisle: 'Bulk' });
});

test('the kitchen default store keeps explicit placements and cached shopping intent', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const marker = first.slice(0, 8);
  const rice = `store rice ${marker}`;
  const oil = `store oil ${marker}`;
  const salt = `store salt ${marker}`;
  const apples = `apples ${marker}`;
  const paper = `paper ${marker}`;
  const { id: listId, start: day } = initial.groceries;
  const send = async (change: Change, tab = page) => {
    const response = await requestOn(tab, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  if (initial.groceries.defaultStoreId) await send({ type: 'store-default', storeId: '', previousStoreId: initial.groceries.defaultStoreId });
  await send({ type: 'store-save', id: first, name: `Organic Market ${marker}`, aisles: [] });
  await send({ type: 'store-save', id: second, name: `Corner Shop ${marker}`, aisles: ['Pantry'] });
  async function plan(title: string) {
    await send({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title });
  }
  const place = async (name: string, storeId: string) => {
    const current = await load();
    const row = groceryRows(current).find((item) => item.name === name)!;
    await send({ type: 'grocery-place', listId, rangeRevision: current.groceries.rangeRevision, rowKey: row.key, sourceSignature: row.sourceSignature,
      destination: { storeId, aisle: '' } });
  };
  await plan(`1 cup ${rice}`);
  await place(rice, first);
  await plan(`2 cups ${rice}`);
  await plan(`2 cups ${salt}`);
  await place(salt, '');
  await plan(`1 tbsp ${oil}`);
  await send({ type: 'preference-save', ingredient: oil, storeId: second, aisle: 'Pantry' });
  const before = await load();
  for (const row of groceryRows(before).filter(({ name }) => name === rice)) {
    await send({ type: 'grocery-intent', listId, rangeRevision: before.groceries.rangeRevision, rowKey: row.key,
      intent: { action: 'check', version: before.groceries.generatedState[row.key]?.version ?? 0, sourceSignature: row.sourceSignature,
        demandSignature: row.demandSignature, amount: { numerator: 48, denominator: 1 } } });
  }

  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: 'Stores & staples', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Default grocery store').selectOption(first);
  await dialog.getByRole('button', { name: 'Save default store', exact: true }).click();
  await expect(dialog.getByText('Default grocery store updated.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.store-list h2').first()).toHaveText(`Organic Market ${marker}`);
  const combined = await load();
  expect(combined.groceries.defaultStoreId).toBe(first);
  const merged = groceryRows(combined).filter(({ name }) => name === rice);
  expect(merged).toHaveLength(1);
  expect(merged[0]).toMatchObject({ storeId: first, amount: { numerator: 144, denominator: 1 } });
  expect(combined.groceries.generatedState[merged[0].key].covered).toEqual({ numerator: 96, denominator: 1 });
  expect(groceryRows(combined).find(({ name }) => name === salt)?.storeId).toBe('');
  expect(groceryRows(combined).find(({ name }) => name === oil)).toMatchObject({ storeId: second, aisle: 'Pantry' });

  const peer = await browser.newPage();
  try {
    await signIn(peer, email);
    await context.setOffline(true);
    const add = async (name: string) => {
      await page.getByLabel('Add grocery item').fill(name);
      await page.getByRole('button', { name: 'Add item', exact: true }).click();
      await expect(page.getByRole('button', { name: `Check off ${name}`, exact: true })).toBeVisible();
    };
    await add(apples);
    await page.getByLabel('Add grocery item').fill(`1 tbsp ${oil}`);
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
    await page.getByLabel('Shop by store').selectOption('');
    await add(paper);
    await send({ type: 'store-default', storeId: second, previousStoreId: first }, peer);
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    const synced = await load(peer);
    expect(synced.groceries.defaultStoreId).toBe(second);
    expect(synced.groceries.manual.find(({ name }) => name === apples)?.storeId).toBe(first);
    expect(synced.groceries.manual.find(({ name }) => name === oil)).toMatchObject({ storeId: second, aisle: 'Pantry' });
    expect(synced.groceries.manual.find(({ name }) => name === paper)?.storeId).toBe('');
    const split = groceryRows(synced).filter(({ name }) => name === rice);
    expect(split).toHaveLength(2);
    const newFallback = split.find(({ storeId }) => storeId === second)!;
    expect(synced.groceries.generatedState[newFallback.key].covered).toEqual({ numerator: 48, denominator: 1 });
    await send({ type: 'store-default', storeId: '', previousStoreId: second }, peer);
  } finally { await peer.close(); }
});

test('removing grocery stores preserves groceries, staples and purchase state', async ({ page }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const { id: listId, start: day, rangeRevision } = initial.groceries;
  const source = crypto.randomUUID();
  const fallback = crypto.randomUUID();
  const marker = source.slice(0, 8);
  const sourceName = `Corner market ${marker}`;
  const fallbackName = `Main market ${marker}`;
  const beans = `beans ${marker}`;
  const coffee = `coffee ${marker}`;
  const soap = `soap ${marker}`;
  const rice = `rice ${marker}`;
  const checkedId = crypto.randomUUID();
  const removedId = crypto.randomUUID();
  const stapleId = crypto.randomUUID();
  const command = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change
  })).text);
  const send = async (change: Change) => expect(await command(change)).toEqual({ status: 'applied' });
  await send({ type: 'store-save', id: source, name: sourceName, aisles: ['Pantry'] });
  await send({ type: 'store-save', id: fallback, name: fallbackName, aisles: [] });
  await send({ type: 'store-default', storeId: fallback, previousStoreId: initial.groceries.defaultStoreId ?? '' });
  await send({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `2 ${beans}` });
  const defaultRow = groceryRows(await load()).find((row) => row.name === beans)!;
  await send({ type: 'grocery-place', listId, rangeRevision, rowKey: defaultRow.key, sourceSignature: defaultRow.sourceSignature,
    destination: { storeId: source, aisle: 'Pantry' } });
  await send({ type: 'preference-save', ingredient: rice, storeId: source, aisle: 'Pantry' });
  const placed = await load();
  const row = groceryRows(placed).find((item) => item.name === beans)!;
  await send({ type: 'grocery-intent', listId, rangeRevision, rowKey: row.key, intent: {
    action: 'check', version: placed.groceries.generatedState[row.key]?.version ?? 0, sourceSignature: row.sourceSignature,
    demandSignature: row.demandSignature, amount: row.amount!
  } });
  await send({ type: 'manual-add', listId, id: checkedId, input: `1/3 kg ${coffee}`, storeId: source, aisle: 'Pantry' });
  await send({ type: 'manual-state', listId, id: checkedId, status: 'checked', expectedVersion: 0 });
  await send({ type: 'manual-add', listId, id: removedId, input: soap, storeId: source, aisle: 'Pantry' });
  await send({ type: 'manual-state', listId, id: removedId, status: 'removed', expectedVersion: 0 });
  await send({ type: 'staple-add', id: stapleId, name: `2 ${rice}`, storeId: source, aisle: 'Pantry' });

  expect(await command({ type: 'store-remove', id: source, expectedName: sourceName, expectedDestination: '' })).toMatchObject({ status: 'review' });
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: 'Stores & staples', exact: true }).click();
  const manage = page.getByRole('dialog');
  async function remove(id: string, name: string, destination: string) {
    await manage.getByLabel('Store to edit').selectOption(id);
    const prompt = page.waitForEvent('dialog');
    const click = manage.getByRole('button', { name: 'Remove store', exact: true }).click();
    const confirmation = await prompt;
    expect(confirmation.message()).toContain(`move to ${destination}`);
    await confirmation.accept();
    await click;
    await expect(manage.getByText(`${name} removed.`, { exact: true })).toBeVisible();
  }
  await remove(source, sourceName, fallbackName);
  const moved = await load();
  expect(moved.stores.find(({ id }) => id === source)).toBeUndefined();
  expect(moved.preferences).toContainEqual({ ingredientId: rice, storeId: fallback, aisle: '' });
  expect(moved.staples.find(({ id }) => id === stapleId)).toMatchObject({ name: `2 ${rice}`, storeId: fallback, aisle: '' });
  expect(moved.groceries.manual.find(({ id }) => id === checkedId)).toMatchObject({
    amount: { numerator: 1, denominator: 3 }, unit: 'kg', status: 'checked', storeId: fallback, aisle: '', version: 2
  });
  expect(moved.groceries.lastRemovedManual).toMatchObject({ id: removedId, storeId: fallback, aisle: '', version: 2 });
  const movedRow = groceryRows(moved).find((item) => item.name === beans)!;
  expect(movedRow).toMatchObject({ storeId: fallback, aisle: '' });
  expect(moved.groceries.generatedState[movedRow.key].covered).toEqual(row.amount);

  await remove(fallback, fallbackName, 'Unassigned');
  const cleared = await load();
  expect(cleared.groceries.defaultStoreId).toBe('');
  expect(cleared.preferences.some(({ storeId }) => storeId === fallback)).toBe(false);
  const unassigned = groceryRows(cleared).find((item) => item.name === beans)!;
  expect(unassigned.storeId).toBe('');
  expect(cleared.groceries.generatedState[unassigned.key].covered).toEqual(row.amount);
  await send({ type: 'manual-restore', listId, id: removedId, expectedVersion: 3 });
  expect((await load()).groceries.manual.find(({ id }) => id === removedId)).toMatchObject({ storeId: '', aisle: '', name: soap });
});

test('grocery batches work offline and survive a rejected destination', async ({ page, context, browser }) => {
  const email = 'offline-planner@example.test';
  await signIn(page, email);
  const load = async (tab: Page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const snapshot = await load(page);
  const { id: listId } = snapshot.groceries;
  const storeId = crypto.randomUUID();
  const marker = storeId.slice(0, 8);
  const name = `Batch market ${marker}`;
  const salt = `salt ${marker}`;
  const rice = `rice ${marker}`;
  const lentils = `lentils ${marker}`;
  const submit = (tab: Page, change: Change, operationId = crypto.randomUUID()) => requestOn(tab, '/api/workspace', 'POST', {
    operationId, workspaceId: snapshot.workspaceId, change
  });
  const applied = async (tab: Page, change: Change) => expect(JSON.parse((await submit(tab, change)).text)).toEqual({ status: 'applied' });
  await applied(page, { type: 'store-save', id: storeId, name, aisles: ['Pantry'] });
  const peer = await browser.newPage();
  try {
    await signIn(peer, email);
    const openGroceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
    const openBatch = () => page.getByRole('button', { name: 'Add multiple items', exact: true }).click();
    const editor = page.getByRole('form', { name: 'Add multiple grocery items', exact: true });
    const submitBatch = () => editor.getByRole('button', { name: 'Add items', exact: true }).click();
    const input = editor.getByLabel('Grocery items', { exact: true });
    await page.reload();
    await openGroceries();
    await openBatch();
    await expect(input).toBeFocused();
    await input.fill(Array.from({ length: 21 }, (_, index) => `item ${index}`).join('\n'));
    await submitBatch();
    await expect(editor.getByRole('alert')).toHaveText('Add up to 20 items at a time.');

    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await context.setOffline(true);
    await editor.getByLabel('Batch store').selectOption(storeId);
    await editor.getByLabel('Batch aisle').selectOption('Pantry');
    await input.fill(`1/3 kg ${salt}\n\n2 ${rice}`);
    await submitBatch();
    await expect(editor).toBeHidden();
    await page.getByRole('button', { name: `Check off ${salt}`, exact: true }).click();
    await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
    await page.reload();
    await openGroceries();
    await expect(page.getByRole('button', { name: `Uncheck ${salt}`, exact: true })).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    const synced = await load(peer);
    const salted = synced.groceries.manual.filter(({ name }) => name === salt);
    expect(salted).toHaveLength(1);
    expect(salted[0]).toMatchObject({ amount: { numerator: 1, denominator: 3 }, unit: 'kg', storeId, aisle: 'Pantry', status: 'checked' });
    expect(synced.groceries.manual.filter(({ name }) => name === rice)).toHaveLength(1);

    await context.setOffline(true);
    await openBatch();
    await editor.getByLabel('Batch store').selectOption(storeId);
    await input.fill(`3 ${lentils}`);
    await submitBatch();
    await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
    await applied(peer, { type: 'store-remove', id: storeId, expectedName: name, expectedDestination: synced.groceries.defaultStoreId ?? '' });
    await context.setOffline(false);
    const saved = page.getByRole('region', { name: 'Saved grocery batches' });
    await expect(saved.getByText(`3 ${lentils}`, { exact: true })).toBeVisible();
    expect((await load(peer)).groceries.manual.some(({ name }) => name === lentils)).toBe(false);
    await page.reload();
    await openGroceries();
    await saved.getByRole('button', { name: 'Review batch', exact: true }).click();
    await expect(input).toHaveValue(`3 ${lentils}`);
    await editor.getByLabel('Batch store').selectOption('');
    await submitBatch();
    await expect(saved).toBeHidden();
    await expect.poll(async () => (await load(peer)).groceries.manual.find(({ name }) => name === lentils)).toMatchObject({
      storeId: '', aisle: '', amount: { numerator: 3, denominator: 1 }
    });

    const operationId = crypto.randomUUID();
    const replayed = { id: crypto.randomUUID(), input: `2 onions ${marker}`, storeId: '', aisle: '' };
    const command = { type: 'manual-add-batch' as const, listId, items: [replayed] };
    for (const tab of [page, peer]) expect(JSON.parse((await submit(tab, command, operationId)).text)).toEqual({ status: 'applied' });
    const newItem = { ...replayed, id: crypto.randomUUID() };
    expect(JSON.parse((await submit(peer, { ...command, items: [newItem, replayed] })).text)).toMatchObject({ status: 'review' });
    expect((await load(peer)).groceries.manual.filter(({ id }) => id === replayed.id || id === newItem.id)).toHaveLength(1);
  } finally { await peer.close(); }
});

test('a grocery link follows the synced list and can be replaced or revoked', async ({ page, browser }, testInfo) => {
  await signIn(page, 'planner@example.test');
  const snapshot: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const { start, end, id: listId } = snapshot.groceries;
  const recipeId = crypto.randomUUID();
  const marker = recipeId.slice(0, 8);
  const ingredient = `Basmati rice ${marker}`;
  const recipeTitle = `Private portobello pilaf ${marker}`;
  const manual = `Saffron ${marker}`;
  const storeId = crypto.randomUUID();
  const store = `Corner market ${marker}`;
  const command = async (change: Change) => {
    const result = await requestOn(page, '/api/workspace', 'POST', { workspaceId: snapshot.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(result.text)).toEqual({ status: 'applied' });
  };
  await command({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: `Private notes ${marker}`, content: {
    title: recipeTitle, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 2, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: null, ingredients: [{ id: crypto.randomUUID(), section: '', original: `1 cup ${ingredient}`, name: ingredient,
      amount: { numerator: 1, denominator: 1 }, unit: 'cup' }], steps: [], prepNotes: `Private preparation ${marker}`
  } });
  await command({ type: 'plan-add', id: crypto.randomUUID(), day: start, slot: 'Dinner', kind: 'recipe', recipeId, servings: { numerator: 3, denominator: 1 } });
  await command({ type: 'store-save', id: storeId, name: store, aisles: ['Pantry'] });
  await command({ type: 'preference-save', ingredient, storeId, aisle: 'Pantry' });
  const manualId = crypto.randomUUID();
  await command({ type: 'manual-add', listId, id: manualId, input: manual, storeId, aisle: 'Pantry' });

  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: 'View-only link', exact: true }).click();
  const controls = page.getByRole('region', { name: 'View-only grocery link' });
  await controls.getByRole('button', { name: 'Create grocery link', exact: true }).click();
  const link = await controls.getByRole('textbox', { name: 'Grocery link', exact: true }).inputValue();
  const recipient = await browser.newPage(testInfo.project.use);
  try {
    const response = (await recipient.goto(link))!;
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toMatch(/\bno-store\b/);
    expect(response.headers()['referrer-policy']).toBe('no-referrer');
    expect(response.headers()['x-robots-tag']).toContain('noindex');
    const html = await response.text();
    for (const privateValue of [recipeTitle, `Private notes ${marker}`, `Private preparation ${marker}`, recipeId, snapshot.workspaceId, snapshot.accountId]) {
      expect(html).not.toContain(privateValue);
    }
    const output = recipient.getByRole('region', { name: 'Shared groceries', exact: true });
    await expect(output.getByText(`${start} to ${end}`, { exact: true })).toBeVisible();
    await expect(output.getByRole('heading', { name: store, exact: true })).toBeVisible();
    await expect(output.getByText(`1 1/2 cup ${ingredient}`, { exact: true })).toBeVisible();
    await expect(output.getByText(manual, { exact: true })).toBeVisible();
    await expect(recipient.getByRole('button', { name: /add item|skip|check off/i })).toHaveCount(0);
    await downloadPdf(recipient, recipient.getByRole('main'), 'fork-it-groceries.pdf');
    const management = `/api/grocery-share?workspace=${snapshot.workspaceId}`;
    expect((await requestOn(recipient, management, 'POST')).status).toBe(401);
    expect((await requestOn(recipient, management, 'DELETE')).status).toBe(401);
    expect((await requestOn(page, management, 'HEAD')).status).toBe(200);

    await command({ type: 'manual-state', listId, id: manualId, expectedVersion: 0, status: 'checked' });
    const shiftedStart = addDays(start, 1);
    const shiftedEnd = addDays(end, 1);
    await command({ type: 'list-range', start: shiftedStart, end: shiftedEnd });
    await recipient.reload();
    await expect(output.getByText(`${shiftedStart} to ${shiftedEnd}`, { exact: true })).toBeVisible();
    await expect(output.getByText(ingredient, { exact: false })).toHaveCount(0);
    await expect(output.getByText(manual, { exact: true })).toHaveCount(0);

    await controls.getByRole('button', { name: 'Replace grocery link', exact: true }).click();
    const linkField = controls.getByRole('textbox', { name: 'Grocery link', exact: true });
    await expect(linkField).not.toHaveValue(link);
    const replacement = await linkField.inputValue();
    const revoked = (await recipient.goto(link))!;
    expect(revoked.status()).toBe(404);
    expect(revoked.headers()['cache-control']).toMatch(/\bno-store\b/);
    expect((await recipient.goto(replacement))?.status()).toBe(200);
    await controls.getByRole('button', { name: 'Revoke grocery link', exact: true }).click();
    await expect(controls.getByRole('status')).toHaveText('Grocery link revoked.');
    expect((await recipient.reload())?.status()).toBe(404);
  } finally { await recipient.close(); }
});

test('shopping stays usable online when private browser storage is unavailable', async ({ page, context }, testInfo) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      if (name === 'fork-it-private') throw new DOMException('Private storage was denied.', 'SecurityError');
      return open.call(this, name, version);
    };
  });
  await signIn(page);
  const marker = `Blueberries ${testInfo.project.name}-${Date.now()}`;
  const groceries = page.getByRole('button', { name: 'Groceries', exact: true });
  const add = page.getByRole('button', { name: 'Add item', exact: true });
  await expect(page.getByText(/Offline storage is unavailable on this device/)).toBeVisible();
  await groceries.click();
  await page.getByLabel('Add grocery item').fill(marker);
  await add.click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  const serverKitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(serverKitchen.groceries.manual.filter((item) => item.name === marker)).toHaveLength(1);

  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await expect(page.getByText(/Offline storage is unavailable on this device/)).toBeVisible();
  await expect(add).toBeDisabled();
  await expect(page.getByRole('button', { name: `Check off ${marker}` })).toBeDisabled();
  await page.reload();
  await expect(page.getByText('Connect to the internet to open your kitchen.')).toBeVisible();
  await expect(groceries).toHaveCount(0);

  await context.setOffline(false);
  await groceries.click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  await expect(add).toBeEnabled();
});

test('an expired shopping session keeps the queue locked until the original account returns', async ({ page, context }, testInfo) => {
  await page.addInitScript(() => {
    const request = window.fetch.bind(window);
    window.fetch = (input, options) => {
      if (input === '/api/workspace' && options?.method === 'POST' && sessionStorage.getItem('expire-on-replay')) {
        sessionStorage.removeItem('expire-on-replay');
        return Promise.resolve(Response.json({ message: 'Sign in to open this kitchen.' }, { status: 401 }));
      }
      return request(input, options);
    };
  });
  await signIn(page);
  const marker = `Sesame noodles ${testInfo.project.name}-${Date.now()}`;
  const groceries = page.getByRole('button', { name: 'Groceries', exact: true });
  const signInButton = page.getByRole('button', { name: 'Sign in', exact: true });
  await groceries.click();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await page.getByLabel('Add grocery item').fill(marker);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('expire-on-replay', '1'));
  await context.setOffline(false);
  await expect(page.getByText('Sign back into the same account to sync this device.')).toBeVisible();
  await expect(groceries).toHaveCount(0);
  await expect(page.getByText(marker, { exact: true })).toHaveCount(0);

  await context.clearCookies();
  await context.setOffline(true);
  await page.reload();
  await expect(signInButton).toBeDisabled();
  await expect(page.getByText('Connect to the internet to sign in.')).toBeVisible();
  await expect(groceries).toHaveCount(0);

  await context.setOffline(false);
  await submitCredentials(page, 'other@example.test');
  await expect(page.getByText(/Offline changes belong to a different account/)).toBeVisible();
  await expect(groceries).toHaveCount(0);
  const otherKitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(otherKitchen.groceries.manual.some((item) => item.name === marker)).toBe(false);
  await page.getByRole('button', { name: 'Sign out and switch accounts' }).click();
  await submitCredentials(page, 'cook@example.test');
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  await groceries.click();
  await expect(page.getByText(marker, { exact: true })).toHaveCount(1);
  const originalKitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(originalKitchen.groceries.manual.filter((item) => item.name === marker)).toHaveLength(1);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(signInButton).toBeEnabled();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Connect to the internet to open your kitchen.')).toBeVisible();
  await expect(groceries).toHaveCount(0);
});

test('sign-out warns about another tab’s queued groceries and locks its offline view', async ({ page, context }, testInfo) => {
  await signIn(page);
  const marker = `Another tab ${testInfo.project.name}-${Date.now()}`;
  const secondary = await context.newPage();
  try {
    await secondary.goto('/');
    const groceries = secondary.getByRole('button', { name: 'Groceries', exact: true });
    await groceries.click();
    await expect.poll(() => secondary.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await secondary.evaluate(() => {
      const normal = window.fetch.bind(window);
      window.fetch = (input, options) => typeof input === 'string' && input.startsWith('/api/')
        ? Promise.reject(new TypeError('Offline test tab'))
        : normal(input, options);
      window.dispatchEvent(new Event('offline'));
    });
    await secondary.getByLabel('Add grocery item').fill(marker);
    await secondary.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(secondary.getByText(marker, { exact: true })).toBeVisible();
    await expect(secondary.getByText('1 pending', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
    const cancel = page.waitForEvent('dialog');
    const requestSignOut = signOut.click();
    const warning = await cancel;
    expect(warning.message()).toContain('unsynced changes');
    await warning.dismiss();
    await requestSignOut;
    await expect(secondary.getByText(marker, { exact: true })).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await signOut.click();
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(secondary.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled();
    await expect(groceries).toHaveCount(0);
    await expect(secondary.getByText(marker, { exact: true })).toHaveCount(0);

    await context.setOffline(true);
    await secondary.reload();
    await expect(secondary.getByText('Connect to the internet to open your kitchen.')).toBeVisible();
    await expect(groceries).toHaveCount(0);
  } finally { await secondary.close(); }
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

test('metric units follow the account across cooking and offline shopping', async ({ page, context, browser }) => {
  await signIn(page, 'nutrition-viewer@example.test');
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const recipeId = crypto.randomUUID();
  const ingredient = `Sesame oil ${recipeId.slice(0, 8)}`;
  const title = `Sesame vegetables ${recipeId.slice(0, 8)}`;
  const setup = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await setup({ type: 'unit-display', metric: false });
  await setup({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 2, denominator: 1 }, yieldText: '', prepMinutes: null,
    cookMinutes: null, prepNotes: '', steps: ['Toss the vegetables.'],
    ingredients: [{ id: crypto.randomUUID(), section: '', original: `1 cup ${ingredient}`, name: ingredient, amount: { numerator: 1, denominator: 1 }, unit: 'cup' }]
  } });
  await setup({ type: 'plan-add', id: crypto.randomUUID(), day: initial.groceries.start, slot: 'Dinner', kind: 'recipe', recipeId });
  const before = await load();
  const row = groceryRows(before).find((entry) => entry.name === ingredient)!;
  const openGroceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const checkbox = page.getByRole('checkbox', { name: 'Show metric amounts', exact: true });
  const groceryRow = page.locator('.grocery-row').filter({ hasText: ingredient });
  await page.reload();
  await openGroceries();
  await expect(groceryRow).toContainText('1 cup');
  await checkbox.check();
  await expect(groceryRow).toContainText('236.59 ml');
  await expect.poll(async () => (await load()).metricUnits).toBe(true);
  expect((await load()).groceries.revision).toBe(before.groceries.revision);
  await groceryRow.getByRole('button', { name: `Sources for ${ingredient}`, exact: true }).click();
  await expect(groceryRow.locator('.sources')).toContainText('236.59 ml');

  const mirror = await browser.newPage();
  try {
    await signIn(mirror, 'nutrition-viewer@example.test');
    expect((await load(mirror)).metricUnits).toBe(true);
    await page.getByRole('button', { name: 'Recipes', exact: true }).click();
    await page.getByRole('button', { name: title, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(`236.59 ml ${ingredient}`, { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Start cooking', exact: true }).click();
    await expect(dialog.getByText(`236.59 ml ${ingredient}`, { exact: true })).toBeVisible();

    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await dialog.getByRole('checkbox', { name: 'Show metric amounts', exact: true }).uncheck();
    await expect(dialog.getByText(`1 cup ${ingredient}`, { exact: true })).toBeVisible();
    await page.reload();
    await openGroceries();
    await expect(checkbox).not.toBeChecked();
    await expect(groceryRow).toContainText('1 cup');
    await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
    await groceryRow.getByRole('button', { name: `Check off ${ingredient}`, exact: true }).click();
    await expect(page.getByText('2 pending', { exact: true })).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    const synced = await load(mirror);
    expect(synced.metricUnits).toBe(false);
    expect(synced.groceries.generatedState[row.key].covered).toEqual({ numerator: 48, denominator: 1 });
  } finally { await mirror.close(); }
});

test('editing a library recipe keeps planned ingredients pinned until explicitly updated', async ({ page }, testInfo) => {
  await signIn(page);
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const apply = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const ingredientName = `lentils ${marker}`;
  const content: RecipeContent = {
    title: `Lentil soup ${marker}`, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 2, denominator: 1 },
    yieldText: '', prepMinutes: null, cookMinutes: null, prepNotes: '', steps: ['Cook the lentils.'],
    ingredients: [{ id: crypto.randomUUID(), section: 'Soup', original: `1 cup ${ingredientName}`, name: ingredientName, amount: { numerator: 1, denominator: 1 }, unit: 'cup' }]
  };
  const recipeId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  const servings = { numerator: 4, denominator: 1 };
  const day = initial.groceries.start;
  await apply({ type: 'recipe-save', id: recipeId, expectedRevision: null, content, personalNotes: '', labels: [] });
  await apply({ type: 'plan-add', id: entryId, day, slot: 'Dinner', kind: 'recipe', recipeId, servings });
  const planned = await load();
  const original = planned.recipes.find((item) => item.id === recipeId)!;
  const revised: RecipeContent = { ...content, ingredients: [{ ...content.ingredients[0], original: `2 cups ${ingredientName}`, amount: { numerator: 2, denominator: 1 } }] };
  await apply({ type: 'recipe-save', id: recipeId, expectedRevision: original.revisionId, content: revised, personalNotes: '', labels: [] });
  const pinned = await load();
  const latest = pinned.recipes.find((item) => item.id === recipeId)!;
  const entry = pinned.plan.find((item) => item.id === entryId);
  expect(latest.revisionId).not.toBe(original.revisionId);
  expect(entry).toMatchObject({ revisionId: original.revisionId, servings });
  expect(groceryRows(pinned).find((row) => row.name === ingredientName)?.amount).toEqual({ numerator: 96, denominator: 1 });

  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const row = page.locator('.grocery-row').filter({ hasText: ingredientName });
  await row.getByRole('button', { name: `Sources for ${ingredientName}`, exact: true }).click();
  await row.getByRole('button', { name: new RegExp(`^Open meal ${content.title}`) }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day);
  await expect(dialog.getByRole('combobox', { name: 'Mealtime', exact: true })).toHaveValue('Dinner');
  await dialog.getByRole('button', { name: 'View recipe', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: content.title, exact: true })).toBeFocused();
  await expect(dialog.getByText(`2 cup ${ingredientName}`, { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('My rating')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Back to meal', exact: true }).click();
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(day);
  await dialog.getByLabel('Use the latest saved recipe version').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const updated = await load();
  expect(updated.plan.find((item) => item.id === entryId)).toMatchObject({ revisionId: latest.revisionId, servings });
  expect(groceryRows(updated).find((row) => row.name === ingredientName)?.amount).toEqual({ numerator: 192, denominator: 1 });

  if (testInfo.project.name === 'iphone-webkit') {
    await page.setViewportSize({ width: 320, height: 650 });
    await page.addStyleTag({ content: ':root { font-size: 200%; }' });
    const horizontalOverflow = () => page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= width) return [];
      const overflows = [...document.querySelectorAll('main *')].filter((element) => element.getBoundingClientRect().right > width + 1)
        .map((element) => element.className.toString() || element.tagName).slice(0, 12);
      return [`${document.documentElement.scrollWidth}px rendered at ${width}px`, ...overflows];
    });
    await expect.poll(horizontalOverflow).toEqual([]);
    await page.getByRole('button', { name: 'Groceries', exact: true }).click();
    await row.getByRole('button', { name: `Sources for ${ingredientName}`, exact: true }).click();
    await expect.poll(horizontalOverflow).toEqual([]);
  }
});

test('recipe and planner printouts preserve the active servings, recipe version and calendar range', async ({ page }) => {
  await signIn(page, 'planner@example.test');
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const day = localDay();
  const id = crypto.randomUUID();
  const title = `Picnic potatoes ${id.slice(0, 8)}`;
  const content: RecipeContent = {
    title, description: '', sourceUrl: 'https://example.test/picnic-potatoes', imageUrl: '',
    servings: { numerator: 4, denominator: 1 }, yieldText: '', prepMinutes: 10, cookMinutes: 30, prepNotes: 'Rinse first.',
    steps: ['Roast the potatoes.', 'Add the dressing.'],
    ingredients: [{ id: crypto.randomUUID(), section: 'Vegetables', original: '2 kg potatoes', name: 'potatoes', amount: { numerator: 2, denominator: 1 }, unit: 'kg' }]
  };
  const save = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await save({ type: 'recipe-save', id, expectedRevision: null, content, labels: [], personalNotes: '' });
  await save({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'recipe', recipeId: id, servings: { numerator: 6, denominator: 1 } });
  const current: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const original = current.recipes.find((recipe) => recipe.id === id)!;
  await save({ type: 'recipe-save', id, expectedRevision: original.revisionId, content: { ...content, steps: ['Use an updated method.'] }, labels: [], personalNotes: '' });
  const optionalNote = `Outside the selected range ${id.slice(0, 8)}`;
  await save({ type: 'plan-add', id: crypto.randomUUID(), day: addDays(day, 35), slot: 'Lunch', kind: 'note', title: optionalNote });

  await page.reload();
  await page.evaluate(() => { window.print = () => document.body.setAttribute('data-print-requested', 'true'); });
  const planPrint = page.locator('.planner-print');
  await expect(planPrint).toBeHidden();
  await page.getByRole('button', { name: 'Print plan', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(planPrint).toBeVisible();
  await expect(planPrint).toContainText(`Dinner · ${title} Serves 6`);
  await expect(planPrint).not.toContainText(optionalNote);
  await expect(page.getByRole('button', { name: 'Planning tools' })).toHaveCount(0);
  await page.emulateMedia({ media: 'screen' });
  await downloadPdf(page, page.getByRole('main'), 'fork-it-meal-plan.pdf');
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(planPrint.locator('p').first()).toHaveText(new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day)));
  await expect(planPrint).toContainText(title);
  await expect(planPrint).not.toContainText(optionalNote);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByRole('button', { name: 'View recipe', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Preview servings')).toHaveValue('6');
  const recipePrint = page.locator('.recipe-print');
  await expect(recipePrint).toBeHidden();
  await page.evaluate(() => { document.body.removeAttribute('data-print-requested'); });
  await dialog.getByRole('button', { name: 'Print recipe', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true');
  await page.emulateMedia({ media: 'print' });
  await expect(recipePrint.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(recipePrint).toContainText('3 kg potatoes');
  await expect(recipePrint.locator('ol > li')).toHaveText(content.steps);
  await expect(recipePrint).toContainText('Rinse first.');
  await expect(recipePrint.getByRole('link')).toHaveAttribute('href', content.sourceUrl);
  await expect(planPrint).toBeHidden();
  await expect(dialog).toHaveCount(0);
  await page.emulateMedia({ media: 'screen' });
  await dialog.getByLabel('Preview servings').fill('2');
  await dialog.getByLabel('Show metric amounts').check();
  await page.emulateMedia({ media: 'print' });
  await expect(recipePrint).toContainText('Serves 2');
  await expect(recipePrint).toContainText('1000 g potatoes');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = original(query);
      return query === '(display-mode: standalone)' ? Object.defineProperty(result, 'matches', { value: true }) : result;
    };
  });
  await dialog.getByRole('button', { name: 'Print recipe', exact: true }).click();
  await expect(dialog.getByText('If the print sheet did not open, prepare a PDF to share or save.')).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { value: (data: ShareData) => data.files?.[0].type === 'application/pdf' });
    Object.defineProperty(navigator, 'share', { value: async (data: ShareData) => {
      const file = data.files?.[0];
      if (file) document.body.dataset.sharedPdf = `${file.name} ${file.type} ${await file.slice(0, 5).text()}`;
    } });
  });
  await dialog.getByRole('button', { name: 'Prepare PDF', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Share PDF', exact: true })).toBeVisible();
  await dialog.getByLabel('Preview servings').fill('3');
  // A changed preview must be prepared again before the file is shared.
  await dialog.getByRole('button', { name: 'Share PDF', exact: true }).click();
  await expect(page.locator('body')).not.toHaveAttribute('data-shared-pdf');
  await dialog.getByRole('button', { name: 'Share PDF', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-shared-pdf', 'fork-it-recipe.pdf application/pdf %PDF-');
  await dialog.getByLabel('Show metric amounts').uncheck();
  await expect.poll(async () => JSON.parse((await requestOn(page, '/api/workspace')).text).metricUnits).toBe(false);
});

test('meal plan prints pinned recipe versions or portions by date and prepares the PDF offline', async ({ page, context, browserName }) => {
  await signIn(page, 'planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const day = weekStart(localDay());
  const id = crypto.randomUUID();
  const title = `Rosemary beans ${id.slice(0, 8)}`;
  const privateNote = 'Private kitchen reminder for the recipe owner.';
  const content: RecipeContent = {
    title, description: '', sourceUrl: 'https://example.test/rosemary-beans', imageUrl: '',
    servings: { numerator: 4, denominator: 1 }, yieldText: '', prepMinutes: 5, cookMinutes: 15, prepNotes: 'Drain before roasting.',
    steps: ['Roast with rosemary.'],
    ingredients: [{ id: crypto.randomUUID(), section: 'Pantry', original: '2 cups beans', name: 'beans', amount: { numerator: 2, denominator: 1 }, unit: 'cup' }]
  };
  const save = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  const plan = (offset: number, portions: number, kind: 'recipe' | 'leftover' = 'recipe', recipeId = id) => save({
    type: 'plan-add', id: crypto.randomUUID(), day: addDays(day, offset), slot: 'Dinner', kind, recipeId, servings: { numerator: portions, denominator: 1 }
  });
  await save({ type: 'recipe-save', id, expectedRevision: null, content, labels: [], personalNotes: privateNote });
  await plan(0, 2);
  await plan(1, 6);
  const firstRevision = (await load()).recipes.find((recipe) => recipe.id === id)!.revisionId;
  await save({ type: 'recipe-save', id, expectedRevision: firstRevision, content: { ...content, steps: ['Simmer with rosemary.'] }, labels: [], personalNotes: privateNote });
  await plan(2, 8);
  await plan(3, 2, 'leftover');
  const otherId = crypto.randomUUID();
  const outside = `Outside the selected plan ${otherId.slice(0, 8)}`;
  await save({ type: 'recipe-save', id: otherId, expectedRevision: null, content: { ...content, title: outside }, labels: [], personalNotes: '' });
  await plan(35, 4, 'recipe', otherId);

  await page.reload();
  const planPrint = page.locator('.planner-print');
  const pages = planPrint.locator('.plan-recipe-page').filter({ hasText: title });
  const options = page.getByLabel('Recipes in printout');
  await expect(options).toHaveValue('none');
  await expect(pages).toHaveCount(0);
  const nativePlan = browserName === 'chromium' ? await page.pdf() : undefined;
  await options.selectOption('unique');
  await page.emulateMedia({ media: 'print' });
  await expect(pages).toHaveCount(2);
  await expect(pages.first()).toContainText('Serves 4');
  await expect(pages.first()).toContainText('2 cups beans');
  await expect(pages.first()).toContainText('Roast with rosemary.');
  await expect(pages.last()).toContainText('Simmer with rosemary.');
  await expect(planPrint).not.toContainText(privateNote);
  await expect(planPrint).not.toContainText(outside);
  await page.emulateMedia({ media: 'screen' });

  await options.selectOption('by-meal');
  await page.emulateMedia({ media: 'print' });
  await expect(pages).toHaveCount(3);
  for (const [index, servings, ingredients] of [[0, 2, '1 cup beans'], [1, 6, '3 cup beans'], [2, 8, '4 cup beans']] as const) {
    await expect(pages.nth(index)).toContainText(`Serves ${servings}`);
    await expect(pages.nth(index)).toContainText(ingredients);
    await expect(pages.nth(index)).toContainText(`${displayDay(addDays(day, index), { weekday: 'long', month: 'long', day: 'numeric' })} · Dinner`);
  }
  await expect(pages.first().getByRole('link')).toHaveAttribute('href', content.sourceUrl);
  const pageCount = (pdf: Buffer) => [...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length;
  if (nativePlan) expect(pageCount(await page.pdf()) - pageCount(nativePlan)).toBeGreaterThanOrEqual(3);
  await page.emulateMedia({ media: 'screen' });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await options.selectOption('by-meal');
  const pdf = await downloadPdf(page, page.getByRole('main'), 'fork-it-meal-plan.pdf');
  expect(pageCount(pdf)).toBeGreaterThanOrEqual(4);
});

test('menus and copied weeks preserve the order of independent planner entries', async ({ page }, testInfo) => {
  await signIn(page, 'planner@example.test');
  const marker = `Ordered ${testInfo.project.name}-${Date.now()}`;
  const apply = async (change: Record<string, unknown>) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.text).status).toBe('applied');
  };
  const snapshot = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const source = snapshot.groceries.start as string;
  const target = addDays(source, 7);
  const copied = addDays(source, 14);
  const moved = addDays(source, 21);
  const titles = [`${marker} Z`, `${marker} A`, `${marker} M`];
  const ids = ['ffffffff-0000-4000-8000-', '00000000-0000-4000-8000-', '33333333-0000-4000-8000-'];
  for (const [index, title] of titles.entries()) {
    await apply({ type: 'plan-add', id: ids[index] + Date.now().toString(16).padStart(12, '0'), day: source, slot: 'Dinner', kind: 'note', title });
  }
  const menu = crypto.randomUUID();
  await apply({ type: 'menu-save', id: menu, name: marker, start: source });
  const existing = `Existing dinner for ${marker}`;
  await apply({ type: 'plan-add', id: crypto.randomUUID(), day: target, slot: 'Dinner', kind: 'note', title: existing });
  await page.reload();
  await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
  await page.getByLabel('Apply to starting date').fill(target);
  const button = page.getByRole('button', { name: `Preview ${marker}`, exact: true });
  const preview = page.getByRole('region', { name: `Preview ${marker}`, exact: true });
  await button.click();
  await expect(preview).toContainText(titles[0]);
  await expect(preview).toContainText(existing);
  await expect(preview.getByRole('heading', { name: `Preview ${marker}` })).toBeFocused();
  const changed = `Later dinner for ${marker}`;
  await apply({ type: 'plan-add', id: crypto.randomUUID(), day: target, slot: 'Dinner', kind: 'note', title: changed });
  await preview.getByRole('button', { name: 'Apply menu', exact: true }).click();
  await expect(page.getByText('The menu or destination changed. Preview it again before applying.')).toBeVisible();
  await button.click();
  await expect(preview).toContainText(changed);
  await preview.getByRole('button', { name: 'Apply menu', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await apply({ type: 'plan-copy-week', sourceStart: source, targetStart: copied });
  await apply({ type: 'plan-bulk', sourceStart: copied, targetStart: moved, action: 'move' });
  const result = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(result.plan).toEqual(expect.arrayContaining([expect.objectContaining({ day: target, title: existing }), expect.objectContaining({ day: target, title: changed })]));
  const entries = (result.plan as { id: string; title: string; day: string }[]).filter((entry) => entry.title.startsWith(marker));
  for (const day of [source, target, moved]) expect(entries.filter((entry) => entry.day === day).map((entry) => entry.title)).toEqual(titles);
  expect(entries.some((entry) => entry.day === copied)).toBe(false);
  expect(new Set(entries.map((entry) => entry.id)).size).toBe(9);
});

test('bulk planning swaps and moves custom date ranges with pinned recipes and grocery demand', async ({ page }, testInfo) => {
  await signIn(page, `bulk-${testInfo.project.name}@example.test`);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const sourceStart = localDay(new Date(), initial.timeZone);
  const sourceEnd = addDays(sourceStart, 2);
  const targetStart = addDays(sourceStart, 10);
  const targetEnd = addDays(targetStart, 2);
  const marker = crypto.randomUUID().slice(0, 8);
  const recipeId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const entryId = crypto.randomUUID();
  const ingredient = `apples ${marker}`;
  const sourceNote = crypto.randomUUID();
  const targetNote = crypto.randomUUID();
  const outside = crypto.randomUUID();
  const apply = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    return JSON.parse(response.text);
  };
  const save = async (change: Change) => expect(await apply(change)).toEqual({ status: 'applied' });
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${targetStart}`)).text);
  await save({ type: 'recipe-save', id: recipeId, revisionId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title: `Apple salad ${marker}`, description: '', sourceUrl: '', imageUrl: '', yieldText: '', servings: { numerator: 4, denominator: 1 },
    prepMinutes: null, cookMinutes: null, steps: [], prepNotes: '',
    ingredients: [{ id: crypto.randomUUID(), section: '', original: `4 ${ingredient}`, name: ingredient, amount: { numerator: 4, denominator: 1 }, unit: '' }]
  } });
  await save({ type: 'plan-add', id: entryId, day: sourceEnd, slot: 'Dinner', kind: 'recipe', recipeId, recipeRevisionId: revisionId, servings: { numerator: 2, denominator: 1 } });
  for (const [id, day] of [[sourceNote, sourceStart], [targetNote, targetEnd], [outside, addDays(sourceEnd, 1)]]) {
    await save({ type: 'plan-add', id, day, slot: 'Dinner', kind: 'note', title: `Plan note ${id}` });
  }
  await save({ type: 'list-range', start: targetStart, end: targetEnd });
  expect((await apply({ type: 'plan-bulk', sourceStart, sourceEnd, targetStart: sourceEnd, action: 'swap' })).status).toBe('review');
  expect((await apply({ type: 'plan-bulk', sourceStart, sourceEnd: addDays(sourceStart, -1), targetStart, action: 'move' })).status).toBe('review');
  await page.reload();

  const dialog = page.getByRole('dialog');
  const open = async (start: string, end: string, destination: string) => {
    await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
    await dialog.getByRole('button', { name: 'Move or swap dates', exact: true }).click();
    await dialog.getByLabel('Source start date').fill(start);
    await dialog.getByLabel('Source end date').fill(end);
    await dialog.getByLabel('Destination start date').fill(destination);
  };
  await open(sourceStart, sourceEnd, sourceEnd);
  const swap = dialog.getByRole('button', { name: 'Swap meals', exact: true });
  await expect(swap).toBeDisabled();
  await expect(dialog.getByText(/Choose two date ranges that do not overlap/)).toBeVisible();
  await dialog.getByLabel('Destination start date').fill(targetStart);
  await expect(dialog.getByText(`Destination ends ${displayDay(targetEnd, { dateStyle: 'medium' })}.`, { exact: true })).toBeVisible();
  await swap.click();
  await expect(dialog).toHaveCount(0);

  const swapped = await load();
  expect(swapped.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: entryId, day: targetEnd, slot: 'Dinner', version: 1, revisionId, servings: { numerator: 2, denominator: 1 } }),
    expect.objectContaining({ id: sourceNote, day: targetStart }),
    expect.objectContaining({ id: targetNote, day: sourceEnd }),
    expect.objectContaining({ id: outside, day: addDays(sourceEnd, 1), version: 0 })
  ]));
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const row = page.locator('.grocery-row').filter({ hasText: ingredient });
  await expect(row.locator('.grocery-amount')).toHaveText('2');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await open(targetStart, targetEnd, sourceStart);
  await dialog.getByRole('button', { name: 'Move meals', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const moved = await load();
  expect(moved.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: entryId, day: sourceEnd, slot: 'Dinner', version: 2, revisionId, servings: { numerator: 2, denominator: 1 } }),
    expect.objectContaining({ id: sourceNote, day: sourceStart }),
    expect.objectContaining({ id: targetNote, day: sourceEnd, version: 1 })
  ]));
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(row).toHaveCount(0);
});

test('custom menus retain their full duration when previewed, shared, and applied', async ({ page, browser }, testInfo) => {
  await signIn(page, `bulk-${testInfo.project.name}@example.test`);
  const load = async (tab: Page, day?: string): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, day ? `/api/workspace?day=${day}` : '/api/workspace')).text);
  const initial = await load(page);
  const start = addDays(localDay(new Date(), initial.timeZone), 210);
  const end = addDays(start, 9);
  const applyStart = addDays(start, 60);
  const applyEnd = addDays(applyStart, 9);
  const marker = crypto.randomUUID().slice(0, 8);
  const name = `Ten-day kitchen plan ${marker}`;
  const recipeTitle = `Roasted zucchini ${marker}`;
  const noteTitle = `First-day note ${marker}`;
  const outsideTitle = `Later note ${marker}`;
  const overlapTitle = `Existing dinner ${marker}`;
  const recipeId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const mealId = crypto.randomUUID();
  const save = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await save({ type: 'recipe-save', id: recipeId, expectedRevision: null, revisionId, labels: [], personalNotes: '', content: {
    title: recipeTitle, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: null, ingredients: [], steps: ['Roast the zucchini.'], prepNotes: ''
  } });
  await save({ type: 'plan-add', id: mealId, kind: 'recipe', day: addDays(start, 8), slot: 'Dinner', recipeId, servings: { numerator: 2, denominator: 1 } });
  for (const [title, day] of [[noteTitle, start], [outsideTitle, addDays(end, 1)], [overlapTitle, addDays(applyStart, 8)]]) {
    await save({ type: 'plan-add', id: crypto.randomUUID(), kind: 'note', day, slot: 'Dinner', title });
  }
  await page.reload();
  await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Menu name').fill(name);
  await dialog.getByText('Change menu dates', { exact: true }).click();
  await dialog.getByLabel('Menu start date').fill(start);
  await dialog.getByLabel('Menu end date').fill(end);
  await expect(dialog.getByText(/· 10 days$/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Save menu', exact: true }).click();
  await expect(dialog.getByText(name, { exact: true })).toBeVisible();
  await dialog.getByLabel('Apply to starting date').fill(applyStart);
  await dialog.getByRole('button', { name: `Preview ${name}`, exact: true }).click();
  const preview = dialog.getByRole('region', { name: `Preview ${name}`, exact: true });
  await expect(preview).toContainText(displayDay(applyEnd, { dateStyle: 'medium' }));
  await expect(preview).toContainText(recipeTitle);
  await expect(preview).toContainText(noteTitle);
  await expect(preview).toContainText(overlapTitle);
  await expect(preview).not.toContainText(outsideTitle);
  await preview.getByRole('button', { name: 'Apply menu', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const applied = await load(page, applyStart);
  expect(applied.plan.find(({ title }) => title === recipeTitle)).toMatchObject({ day: addDays(applyStart, 8), revisionId, servings: { numerator: 2, denominator: 1 } });
  expect((await load(page, start)).plan.find(({ id }) => id === mealId)).toMatchObject({ day: addDays(start, 8), revisionId });

  const menu = applied.menus.find(({ name: savedName }) => savedName === name)!;
  expect(menu.days).toBe(10);
  const shared = await requestOn(page, '/api/shares', 'POST', { action: 'create', workspace: initial.workspaceId, kind: 'menu', id: menu.id });
  expect(shared.status).toBe(200);
  const shareUrl = new URL(JSON.parse(shared.text).url);
  const recipient = await browser.newPage();
  try {
    await signIn(recipient, 'other@example.test');
    await recipient.goto(shareUrl.href);
    await recipient.getByRole('button', { name: 'Review shared item', exact: true }).click();
    const sharedDialog = recipient.getByRole('dialog');
    await expect(sharedDialog.getByText('10 days', { exact: true })).toBeVisible();
    await expect(sharedDialog.getByText(new RegExp(`Day 9.*${recipeTitle}`))).toBeVisible();
    await sharedDialog.getByRole('button', { name: 'Save menu and recipes', exact: true }).click();
    await expect(sharedDialog.getByRole('heading', { name: 'Planning tools' })).toBeVisible();

    const received = await load(recipient);
    const saved = received.menus.find(({ name: savedName }) => savedName === name)!;
    expect(saved.days).toBe(10);
    const query = new URLSearchParams({ workspace: received.workspaceId, menu: saved.id, start: applyStart });
    const imported = await requestOn(recipient, `/api/menu-preview?${query}`);
    expect(JSON.parse(imported.text)).toMatchObject({
      end: applyEnd,
      additions: expect.arrayContaining([expect.objectContaining({ title: recipeTitle, day: addDays(applyStart, 8) })])
    });
  } finally { await recipient.close(); }
});

test('bulk servings previews selected meals and updates exact demand from their pinned recipes', async ({ page }, testInfo) => {
  await signIn(page, `bulk-${testInfo.project.name}@example.test`);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const start = addDays(localDay(new Date(), initial.timeZone), 330);
  const end = addDays(start, 1);
  const recipeId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const noYieldRecipeId = crypto.randomUUID();
  const firstId = crypto.randomUUID();
  const secondId = crypto.randomUUID();
  const lunchId = crypto.randomUUID();
  const marker = crypto.randomUUID().slice(0, 8);
  const ingredient = `plums ${marker}`;
  const slot = `Supper ${marker}`;
  const title = `Plum harvest ${marker}`;
  const apply = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change
  })).text);
  const save = async (change: Change) => expect(await apply(change)).toEqual({ status: 'applied' });
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${start}`)).text);
  const content: RecipeContent = {
    title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: null, steps: [], prepNotes: '',
    ingredients: [{ id: crypto.randomUUID(), section: '', original: `4 ${ingredient}`, name: ingredient, amount: { numerator: 4, denominator: 1 }, unit: '' }]
  };
  await save({ type: 'recipe-save', id: recipeId, revisionId, expectedRevision: null, labels: [], personalNotes: '', content });
  await save({ type: 'recipe-save', id: noYieldRecipeId, expectedRevision: null, labels: [], personalNotes: '',
    content: { ...content, title: `Side without yield ${marker}`, servings: null, ingredients: [] } });
  await save({ type: 'meal-slot-add', name: slot });
  await save({ type: 'plan-add', id: firstId, day: start, slot, kind: 'recipe', recipeId });
  await save({ type: 'plan-add', id: secondId, day: end, slot, kind: 'recipe', recipeId, servings: { numerator: 1, denominator: 1 } });
  await save({ type: 'plan-add', id: lunchId, day: start, slot: 'Lunch', kind: 'recipe', recipeId, servings: { numerator: 1, denominator: 1 } });
  await save({ type: 'plan-add', id: crypto.randomUUID(), day: start, slot, kind: 'recipe', recipeId: noYieldRecipeId });
  await save({ type: 'recipe-save', id: recipeId, expectedRevision: revisionId, labels: [], personalNotes: '',
    content: { ...content, ingredients: content.ingredients.map((item) => ({ ...item, amount: { numerator: 12, denominator: 1 } })) } });
  await save({ type: 'list-range', start, end });
  await page.reload();

  await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Change servings', exact: true }).click();
  await dialog.getByLabel('First date').fill(start);
  await dialog.getByLabel('Last date').fill(end);
  await dialog.getByRole('combobox', { name: /^Mealtime/ }).selectOption(slot);
  await dialog.getByLabel('New servings').fill('2 1/2');
  const previewButton = dialog.getByRole('button', { name: 'Preview servings', exact: true });
  const response = page.waitForResponse((result) => new URL(result.url()).pathname === '/api/bulk-serving-preview');
  await previewButton.click();
  const snapshot = await (await response).json();
  const preview = dialog.getByRole('region', { name: 'Servings preview', exact: true });
  await expect(preview.getByRole('checkbox')).toHaveCount(2);
  await expect(preview.getByRole('heading', { name: 'Servings preview' })).toBeFocused();
  expect(snapshot.meals.map(({ id }: { id: string }) => id)).toEqual([firstId, secondId]);
  expect(await apply({ type: 'plan-bulk-servings', start, end, slot, servings: { numerator: 5, denominator: 2 },
    previewFingerprint: snapshot.fingerprint, mealIds: [lunchId] })).toMatchObject({ status: 'review' });

  await save({ type: 'plan-edit', id: secondId, day: end, slot, expectedVersion: 0, servings: { numerator: 3, denominator: 1 } });
  await preview.getByRole('button', { name: 'Update 2 meals', exact: true }).click();
  await expect(dialog.getByText('The plan changed. Preview the servings again.', { exact: true })).toBeVisible();
  await expect(previewButton).toBeFocused();
  expect((await load()).plan.find(({ id }) => id === firstId)).toMatchObject({ version: 0, servings: { numerator: 4, denominator: 1 } });

  await previewButton.click();
  await expect(preview.getByRole('checkbox')).toHaveCount(2);
  await preview.getByRole('checkbox').nth(1).uncheck();
  await dialog.getByLabel('New servings').fill('9999999 999998/999999');
  await expect(preview.getByRole('button', { name: 'Update 0 meals', exact: true })).toBeDisabled();
  await dialog.getByLabel('New servings').fill('2 1/2');
  await preview.getByRole('button', { name: 'Update 1 meal', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const result = await load();
  expect(result.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: firstId, revisionId, day: start, slot, servings: { numerator: 5, denominator: 2 }, version: 1 }),
    expect.objectContaining({ id: secondId, revisionId, servings: { numerator: 3, denominator: 1 }, version: 1 }),
    expect.objectContaining({ id: lunchId, revisionId, servings: { numerator: 1, denominator: 1 }, version: 0 })
  ]));
  expect(groceryRows(result).find(({ name }) => name === ingredient)?.amount).toEqual({ numerator: 13, denominator: 2 });
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.locator('.grocery-row').filter({ hasText: ingredient }).locator('.grocery-amount')).toHaveText('6 1/2');
});

test('bulk removal previews selected entries and returns reserved freezer portions', async ({ page }, testInfo) => {
  await signIn(page, `bulk-${testInfo.project.name}@example.test`);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const start = addDays(localDay(new Date(), initial.timeZone), 390);
  const end = addDays(start, 2);
  const day = addDays(start, 1);
  const marker = crypto.randomUUID().slice(0, 8);
  const slot = `Supper ${marker}`;
  const title = `Pear soup ${marker}`;
  const ingredient = `pears ${marker}`;
  const noteTitle = `Serve with toast ${marker}`;
  const outsideTitle = `Later dinner ${marker}`;
  const recipeId = crypto.randomUUID();
  const scheduledId = crypto.randomUUID();
  const noteId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const frozenId = crypto.randomUUID();
  const completedId = crypto.randomUUID();
  const manualId = crypto.randomUUID();
  const apply = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change
  })).text);
  const save = async (change: Change) => expect(await apply(change)).toEqual({ status: 'applied' });
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${start}`)).text);
  await save({ type: 'meal-slot-add', name: slot });
  await save({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: null, steps: [], prepNotes: '',
    ingredients: [{ id: crypto.randomUUID(), section: '', original: `4 ${ingredient}`, name: ingredient, amount: { numerator: 4, denominator: 1 }, unit: '' }]
  } });
  await save({ type: 'plan-add', id: scheduledId, day: start, slot, kind: 'recipe', recipeId });
  await save({ type: 'plan-add', id: noteId, day, slot, kind: 'note', title: noteTitle });
  await save({ type: 'plan-add', id: crypto.randomUUID(), day: addDays(end, 1), slot, kind: 'note', title: outsideTitle });
  await save({ type: 'freezer-prep', id: batchId, recipeId, day: start, slot, portions: 5, addPrepMeal: false });
  await save({ type: 'freezer-plan', id: frozenId, batchId, day, slot, portions: 2 });
  await save({ type: 'freezer-plan', id: completedId, batchId, day: end, slot, portions: 1 });
  await save({ type: 'plan-complete', id: completedId, expectedVersion: 0, completed: true });
  await save({ type: 'list-range', start, end });
  await save({ type: 'manual-add', listId: initial.groceries.id, id: manualId, input: `crackers ${marker}`, storeId: '', aisle: '' });
  const begun = await load();
  const thaw = begun.plan.find((entry) => entry.kind === 'note' && entry.thawFor === frozenId)!;
  expect(thaw.day).toBe(start);
  expect(begun.freezer.find(({ id }) => id === batchId)?.available).toBe(2);
  expect(groceryRows(begun).find(({ name }) => name === ingredient)?.amount).toEqual({ numerator: 4, denominator: 1 });
  await page.reload();

  await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Remove entries', exact: true }).click();
  await dialog.getByLabel('First date').fill(start);
  await dialog.getByLabel('Last date').fill(end);
  await dialog.getByRole('combobox', { name: /^Mealtime/ }).selectOption(slot);
  const types = dialog.getByRole('combobox', { name: /^Entry type/ });
  const previewButton = dialog.getByRole('button', { name: 'Preview removal', exact: true });
  const preview = dialog.getByRole('region', { name: 'Removal preview', exact: true });
  await types.selectOption('note');
  await previewButton.click();
  await expect(preview.getByRole('checkbox')).toHaveCount(1);
  await expect(preview.getByRole('checkbox', { name: new RegExp(noteTitle) })).toBeVisible();
  await types.selectOption('');
  const response = page.waitForResponse((result) => new URL(result.url()).pathname === '/api/bulk-removal-preview');
  await previewButton.click();
  const snapshot = await (await response).json();
  expect(snapshot.meals.map(({ id }: { id: string }) => id)).toEqual([scheduledId, noteId, frozenId]);
  expect(await apply({ type: 'plan-bulk-remove', start, end, slot, mealIds: [thaw.id], previewFingerprint: snapshot.fingerprint }))
    .toMatchObject({ status: 'review' });

  const remove = preview.getByRole('button', { name: 'Remove 2 entries', exact: true });
  const pickEntries = async () => {
    await expect(preview.getByRole('button', { name: 'Remove 0 entries', exact: true })).toBeDisabled();
    await preview.getByRole('button', { name: 'Select all', exact: true }).click();
    await preview.getByRole('checkbox', { name: new RegExp(noteTitle) }).uncheck();
  };
  const confirmRemoval = async (accept: boolean) => Promise.all([
    page.waitForEvent('dialog').then(async (confirmation) => {
      expect(confirmation.message()).toContain('returns 2 portions to the freezer');
      if (accept) await confirmation.accept();
      else await confirmation.dismiss();
    }),
    remove.click()
  ]);
  await pickEntries();
  await confirmRemoval(false);
  expect((await load()).plan.some(({ id }) => id === scheduledId)).toBe(true);

  await save({ type: 'plan-edit', id: scheduledId, day: start, slot, expectedVersion: 0, servings: { numerator: 3, denominator: 1 } });
  await confirmRemoval(true);
  await expect(dialog.getByText('The plan changed. Preview the removal again.', { exact: true })).toBeVisible();
  await expect(previewButton).toBeFocused();
  expect((await load()).freezer.find(({ id }) => id === batchId)?.available).toBe(2);

  await previewButton.click();
  await pickEntries();
  await confirmRemoval(true);
  await expect(dialog).toHaveCount(0);
  const result = await load();
  expect(result.plan.some(({ id }) => [scheduledId, frozenId, thaw.id].includes(id))).toBe(false);
  expect(result.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: noteId, title: noteTitle }),
    expect.objectContaining({ title: outsideTitle }),
    expect.objectContaining({ id: completedId, completed: true })
  ]));
  expect(result.freezer.find(({ id }) => id === batchId)?.available).toBe(4);
  expect(groceryRows(result).some(({ name }) => name === ingredient)).toBe(false);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByText(`crackers ${marker}`, { exact: true })).toBeVisible();
});

test('copy week previews existing meals beyond the loaded calendar', async ({ page }, testInfo) => {
  await signIn(page, 'planner@example.test');
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const source = weekStart(localDay(new Date(), zone));
  const target = addDays(source, 70);
  const marker = `Copy preview ${testInfo.project.name}-${Date.now()}`;
  const original = { id: crypto.randomUUID(), title: `Original ${marker}`, day: source };
  const existing = { id: crypto.randomUUID(), title: `Existing ${marker}`, day: target };
  for (const entry of [original, existing]) {
    const response = await requestOn(page, '/api/workspace', 'POST', {
      operationId: crypto.randomUUID(), change: { ...entry, type: 'plan-add', kind: 'note', slot: 'Dinner' }
    });
    expect(JSON.parse(response.text).status).toBe('applied');
  }
  await page.reload();
  await page.getByRole('button', { name: 'Copy week', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Destination start date').fill(target);
  await dialog.getByRole('button', { name: 'Preview copy', exact: true }).click();
  const preview = dialog.getByRole('region', { name: 'Copy week preview' });
  await expect(preview).toContainText(existing.title);
  await preview.getByRole('button', { name: 'Copy week', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const loadedDestination: WorkspaceView = JSON.parse((await requestOn(page, `/api/workspace?day=${target}`)).text);
  expect(loadedDestination.plan).toEqual(expect.arrayContaining([expect.objectContaining(existing), expect.objectContaining({ day: target, title: original.title })]));
  expect(loadedDestination.plan.find((entry) => entry.day === target && entry.title === original.title)?.id).not.toBe(original.id);
  const loadedSource: WorkspaceView = JSON.parse((await requestOn(page, `/api/workspace?day=${source}`)).text);
  expect(loadedSource.plan).toEqual(expect.arrayContaining([expect.objectContaining(original)]));
});

test('copying custom planner dates checks the preview and preserves pinned meals', async ({ page }, testInfo) => {
  await signIn(page, `bulk-${testInfo.project.name}@example.test`);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const source = addDays(localDay(new Date(), initial.timeZone), 60);
  const through = addDays(source, 1);
  const destination = addDays(source, 60);
  const destinationEnd = addDays(destination, 1);
  const marker = crypto.randomUUID().slice(0, 8);
  const title = `Fennel lunch ${marker}`;
  const recipeId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const mealId = crypto.randomUUID();
  const noteTitle = `First-day note ${marker}`;
  const excludedTitle = `Third-day note ${marker}`;
  const existingTitle = `Existing lunch ${marker}`;
  const changedTitle = `Added after preview ${marker}`;
  const apply = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change });
    return JSON.parse(response.text);
  };
  const save = async (change: Change) => expect(await apply(change)).toEqual({ status: 'applied' });
  const load = async (day: string): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${day}`)).text);
  await save({ type: 'recipe-save', id: recipeId, revisionId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title, description: '', sourceUrl: '', imageUrl: '', yieldText: '', servings: { numerator: 4, denominator: 1 },
    prepMinutes: null, cookMinutes: null, steps: ['Roast the fennel.'], prepNotes: '', ingredients: []
  } });
  await save({ type: 'plan-add', id: mealId, day: through, kind: 'recipe', slot: 'Lunch', recipeId, servings: { numerator: 2, denominator: 1 } });
  for (const [day, title] of [[source, noteTitle], [addDays(through, 1), excludedTitle], [destinationEnd, existingTitle]]) {
    await save({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Lunch', kind: 'note', title });
  }
  expect(await apply({ type: 'plan-copy-week', sourceStart: source, sourceEnd: through, targetStart: destination }))
    .toMatchObject({ status: 'review', message: 'Preview these dates before copying.' });
  await page.reload();

  await page.getByRole('button', { name: 'Copy week', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Change source dates', { exact: true }).click();
  await dialog.getByLabel('Source start date').fill(source);
  await dialog.getByLabel('Source end date').fill(through);
  await dialog.getByLabel('Destination start date').fill(destination);
  const previewButton = dialog.getByRole('button', { name: 'Preview copy', exact: true });
  const preview = dialog.getByRole('region', { name: 'Copy dates preview', exact: true });
  await previewButton.click();
  await expect(preview).toContainText('2 entries will be copied');
  await expect(preview).toContainText(existingTitle);
  await expect(preview.getByRole('heading', { name: 'Copy dates preview' })).toBeFocused();

  await save({ type: 'plan-add', id: crypto.randomUUID(), day: destinationEnd, slot: 'Lunch', kind: 'note', title: changedTitle });
  const confirm = preview.getByRole('button', { name: 'Copy dates', exact: true });
  await confirm.click();
  await expect(dialog.getByText('The source or destination changed. Preview the copy again.')).toBeVisible();
  await expect(previewButton).toBeFocused();
  expect((await load(destination)).plan.some((entry) => entry.title === title)).toBe(false);
  await previewButton.click();
  await expect(preview).toContainText(changedTitle);
  await confirm.click();
  await expect(dialog).toHaveCount(0);

  const copied = await load(destination);
  const meal = copied.plan.find((entry) => entry.title === title);
  expect(meal).toMatchObject({ day: destinationEnd, slot: 'Lunch', revisionId, servings: { numerator: 2, denominator: 1 } });
  expect(meal?.id).not.toBe(mealId);
  expect(copied.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ day: destination, title: noteTitle }),
    expect.objectContaining({ day: destinationEnd, title: existingTitle }),
    expect.objectContaining({ day: destinationEnd, title: changedTitle })
  ]));
  expect(copied.plan.some((entry) => entry.title === excludedTitle)).toBe(false);
  expect((await load(source)).plan.find((entry) => entry.id === mealId)).toMatchObject({ day: through, version: 0, revisionId });
});

test('planner copy, menus, moves, and swaps use selected mealtimes and entry types', async ({ page }, testInfo) => {
  await signIn(page, `bulk-${testInfo.project.name}@example.test`);
  const initial: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const start = addDays(localDay(new Date(), initial.timeZone), 450);
  const end = addDays(start, 1);
  const copyDay = addDays(start, 30);
  const swapDay = addDays(start, 60);
  const marker = crypto.randomUUID().slice(0, 8);
  const supper = `Supper ${marker}`;
  const brunch = `Brunch ${marker}`;
  const title = `Baked leeks ${marker}`;
  const noteTitle = `Add a green salad ${marker}`;
  const overlapTitle = `Existing note ${marker}`;
  const menuName = `Filtered menu ${marker}`;
  const recipeId = crypto.randomUUID();
  const supperId = crypto.randomUUID();
  const brunchId = crypto.randomUUID();
  const lunchId = crypto.randomUUID();
  const noteId = crypto.randomUUID();
  const swapId = crypto.randomUUID();
  const apply = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: initial.workspaceId, change
  })).text);
  const save = async (change: Change) => expect(await apply(change)).toEqual({ status: 'applied' });
  const load = async (day: string): Promise<WorkspaceView> => JSON.parse((await requestOn(page, `/api/workspace?day=${day}`)).text);
  for (const name of [supper, brunch]) await save({ type: 'meal-slot-add', name });
  await save({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title, description: '', sourceUrl: '', imageUrl: '', yieldText: '', servings: { numerator: 4, denominator: 1 },
    ingredients: [], steps: [], prepNotes: '', prepMinutes: null, cookMinutes: null
  } });
  for (const [id, day, slot] of [[supperId, start, supper], [brunchId, end, brunch], [lunchId, start, 'Lunch'], [swapId, swapDay, supper]]) {
    await save({ type: 'plan-add', id, day, slot, kind: 'recipe', recipeId });
  }
  await save({ type: 'plan-add', id: noteId, day: start, slot: supper, kind: 'note', title: noteTitle });
  await save({ type: 'plan-add', id: crypto.randomUUID(), day: copyDay, slot: supper, kind: 'note', title: overlapTitle });
  await page.reload();

  const dialog = page.getByRole('dialog');
  const selectFilters = async (slots: string[]) => {
    await dialog.getByText('Filter entries', { exact: true }).click();
    for (const slot of slots) await dialog.getByRole('checkbox', { name: slot, exact: true }).check();
    await dialog.getByRole('checkbox', { name: 'Recipe', exact: true }).check();
  };
  await page.getByRole('button', { name: 'Copy week', exact: true }).click();
  await dialog.getByText('Change source dates', { exact: true }).click();
  await dialog.getByLabel('Source start date').fill(start);
  await dialog.getByLabel('Source end date').fill(end);
  await dialog.getByLabel('Destination start date').fill(copyDay);
  await selectFilters([supper, brunch]);
  const copyResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/copy-week-preview');
  await dialog.getByRole('button', { name: 'Preview copy', exact: true }).click();
  const snapshot = await (await copyResponse).json();
  expect(snapshot.additions.map(({ id }: { id: string }) => id)).toEqual([supperId, brunchId]);
  expect(await apply({ type: 'plan-copy-week', sourceStart: start, sourceEnd: end, targetStart: copyDay,
    slotNames: [supper], entryKinds: ['recipe'], previewFingerprint: snapshot.fingerprint })).toMatchObject({ status: 'review' });
  const copyPreview = dialog.getByRole('region', { name: 'Copy dates preview', exact: true });
  await expect(copyPreview).toContainText(overlapTitle);
  await copyPreview.getByRole('button', { name: 'Copy dates', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await load(copyDay)).plan.filter((entry) => entry.title === title && entry.day >= copyDay && entry.day <= addDays(copyDay, 1)))
    .toEqual([expect.objectContaining({ day: copyDay, slot: supper }), expect.objectContaining({ day: addDays(copyDay, 1), slot: brunch })]);

  const tools = page.getByRole('button', { name: 'Planning tools', exact: true });
  await tools.click();
  await dialog.getByLabel('Menu name').fill(menuName);
  await dialog.getByText('Change menu dates', { exact: true }).click();
  await dialog.getByLabel('Menu start date').fill(start);
  await dialog.getByLabel('Menu end date').fill(end);
  await selectFilters([supper, brunch]);
  await dialog.getByRole('button', { name: 'Save menu', exact: true }).click();
  await expect(dialog.getByText(menuName, { exact: true })).toBeVisible();
  const menu = (await load(start)).menus.find(({ name }) => name === menuName)!;
  expect(menu).toMatchObject({ days: 2, entries: 2 });
  const params = new URLSearchParams({ workspace: initial.workspaceId, menu: menu.id, start: copyDay });
  const menuPreview = JSON.parse((await requestOn(page, `/api/menu-preview?${params}`)).text);
  expect(menuPreview.additions).toEqual([
    expect.objectContaining({ title, slot: supper, day: copyDay }),
    expect.objectContaining({ title, slot: brunch, day: addDays(copyDay, 1) })
  ]);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  const openMove = async (from: string, to: string) => {
    await tools.click();
    await dialog.getByRole('button', { name: 'Move or swap dates', exact: true }).click();
    await dialog.getByLabel('Source start date').fill(from);
    await dialog.getByLabel('Source end date').fill(addDays(from, 1));
    await dialog.getByLabel('Destination start date').fill(to);
    await selectFilters([supper]);
  };
  await openMove(start, swapDay);
  await dialog.getByRole('button', { name: 'Swap meals', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const afterSwap = await load(start);
  expect(afterSwap.plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: swapId, day: start, version: 1 }),
    expect.objectContaining({ id: brunchId, day: end, version: 0 }),
    expect.objectContaining({ id: lunchId, day: start, version: 0 }),
    expect.objectContaining({ id: noteId, day: start, version: 0 })
  ]));
  expect((await load(swapDay)).plan.find(({ id }) => id === supperId)).toMatchObject({ day: swapDay, version: 1 });
  await openMove(swapDay, start);
  await dialog.getByRole('button', { name: 'Move meals', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await load(start)).plan).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: supperId, day: start, version: 2 }),
    expect.objectContaining({ id: swapId, day: start, version: 1 }),
    expect.objectContaining({ id: noteId, day: start, version: 0 })
  ]));
});

test('food log loads older dates, uses pinned meal nutrition, and keeps logged food private', async ({ page, browser }, testInfo) => {
  await signIn(page, 'nutrition-owner@example.test');
  const marker = `${testInfo.project.name}-${Date.now()}`;
  const kitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const day = addDays(kitchen.groceries.start, -90 - Math.floor(Date.now() / 100) % 3000);
  const title = `Fennel beans ${marker}`;
  const item = `Orange ${marker}`;
  const slot = `Brunch ${marker}`;
  const id = crypto.randomUUID();
  const mealId = crypto.randomUUID();
  const content: RecipeContent = {
    title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 2, denominator: 1 },
    yieldText: '', prepMinutes: null, cookMinutes: null, ingredients: [], steps: [], prepNotes: '',
    nutrition: { calories: 160, protein: 8, carbs: 22, fat: 4, source: 'Test recipe' }
  };
  const send = async (change: Change) => {
    const result = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(JSON.parse(result.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'meal-slot-add', name: slot });
  await send({ type: 'recipe-save', id, expectedRevision: null, content, labels: [], personalNotes: '' });
  await send({ type: 'plan-add', id: mealId, day, slot, kind: 'recipe', recipeId: id, servings: { numerator: 3, denominator: 2 } });
  await send({ type: 'food-log-add', id: crypto.randomUUID(), day, slot, label: item, nutrients: { calories: 125, protein: 1, carbs: 30, fat: 0 } });
  const latest: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  expect(latest.foodLog.some((entry) => entry.day === day)).toBe(false);
  const revisionId = latest.recipes.find((recipe) => recipe.id === id)!.revisionId;
  await send({ type: 'recipe-save', id, expectedRevision: revisionId, labels: [], personalNotes: '',
    content: { ...content, nutrition: { calories: 400, protein: 24, carbs: 42, fat: 12, source: 'Updated library recipe' } } });

  await page.reload();
  await page.getByRole('button', { name: 'Food log', exact: true }).click();
  const log = page.getByRole('dialog');
  await log.getByLabel('Date', { exact: true }).fill(day);
  const calories = log.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Calories', exact: true }) }).getByRole('cell');
  await expect(calories).toHaveText(['240 kcal', '125 kcal', '—']);
  await log.getByRole('combobox', { name: 'Food source', exact: true }).selectOption(`plan:${mealId}`);
  await expect(log.getByRole('combobox', { name: 'Mealtime', exact: true })).toHaveValue(slot);
  const servings = log.getByLabel('Servings eaten', { exact: true });
  await expect(servings).toHaveValue('1.5');
  await servings.fill('0.5');
  await log.getByRole('button', { name: 'Add to food log', exact: true }).click();
  await expect(calories).toHaveText(['240 kcal', '205 kcal', '—']);

  const path = `/api/food-log?${new URLSearchParams({ workspace: kitchen.workspaceId, day })}`;
  const owner = JSON.parse((await requestOn(page, path)).text);
  expect(owner.rows.find((entry: { label: string }) => entry.label === title)).toMatchObject({
    day, slot, nutrients: { calories: 80, protein: 4, carbs: 11, fat: 2 }
  });
  const invite = await requestOn(page, '/api/households', 'POST', { action: 'invite', workspace: kitchen.workspaceId });
  expect(invite.status).toBe(200);
  const token = new URL(JSON.parse(invite.text).url).searchParams.get('join');
  const other = await browser.newPage();
  let member: string | undefined;
  try {
    await signIn(other, 'nutrition-viewer@example.test');
    expect((await requestOn(other, path)).status).toBe(403);
    const joined = await requestOn(other, '/api/households', 'POST', { action: 'accept', token });
    expect(joined.status).toBe(200);
    member = JSON.parse((await requestOn(other, '/api/session')).text).accountId;
    const shared = await requestOn(other, path);
    expect(shared.status).toBe(200);
    expect(JSON.parse(shared.text)).toMatchObject({ rows: [], planned: { nutrients: { calories: 240 } } });
  } finally {
    if (member) await requestOn(page, '/api/households', 'POST', { action: 'remove-member', workspace: kitchen.workspaceId, member });
    await other.close();
  }
  await log.getByRole('button', { name: `Remove ${title}`, exact: true }).click();
  await expect(calories).toHaveText(['240 kcal', '125 kcal', '—']);
});

test('shopping screen wake follows visibility, pauses for dialogs, and works after an offline relaunch', async ({ page, context }) => {
  type WakeFixture = { requested: number; released: number; deny: boolean; visible: (visible: boolean) => void; stop: () => void };
  await page.addInitScript(() => {
    let visibility = 'visible';
    const wake = { requested: 0, released: 0, deny: false, visible: (visible: boolean) => {
      visibility = visible ? 'visible' : 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    }, stop: () => {} };
    Object.defineProperty(window, 'shoppingWakeFixture', { value: wake });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      wake.requested++;
      if (wake.deny) throw new DOMException('Device power setting', 'NotAllowedError');
      const lock = Object.assign(new EventTarget(), { released: false, release: async () => {
        lock.released = true;
        wake.released++;
        lock.dispatchEvent(new Event('release'));
      } });
      wake.stop = () => void lock.release();
      return lock;
    } } });
  });
  const state = () => page.evaluate(() => {
    const { requested, released } = (window as Window & { shoppingWakeFixture?: WakeFixture }).shoppingWakeFixture!;
    return { requested, released };
  });
  const visible = (value: boolean) => page.evaluate((showing) => (window as Window & { shoppingWakeFixture?: WakeFixture }).shoppingWakeFixture!.visible(showing), value);
  const groceries = () => page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const toggle = page.getByRole('checkbox', { name: 'Keep screen awake' });
  const awake = page.getByText('Screen awake while shopping.', { exact: true });
  const rejected = page.getByText('This device could not keep the screen awake.', { exact: true });
  await signIn(page);
  await groceries();
  await expect(toggle).not.toBeChecked();
  expect(await state()).toEqual({ requested: 0, released: 0 });
  await toggle.check();
  await expect(awake).toBeVisible();
  await visible(false);
  await expect.poll(state).toEqual({ requested: 1, released: 1 });
  await expect(awake).toHaveCount(0);
  await visible(true);
  await expect(awake).toBeVisible();
  await expect.poll(state).toEqual({ requested: 2, released: 1 });

  await page.getByRole('button', { name: 'Change dates', exact: true }).click();
  await expect.poll(state).toEqual({ requested: 2, released: 2 });
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(awake).toBeVisible();
  await page.evaluate(() => (window as Window & { shoppingWakeFixture?: WakeFixture }).shoppingWakeFixture!.stop());
  await expect(rejected).toBeVisible();
  expect(await state()).toEqual({ requested: 3, released: 3 });
  await visible(false);
  await page.evaluate(() => (window as Window & { shoppingWakeFixture?: WakeFixture }).shoppingWakeFixture!.deny = true);
  await visible(true);
  await expect(rejected).toBeVisible();
  await expect(toggle).toBeChecked();
  expect(await state()).toEqual({ requested: 4, released: 3 });

  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await groceries();
  await expect(toggle).toBeChecked();
  await expect(awake).toBeVisible();
  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await expect.poll(state).toEqual({ requested: 1, released: 1 });
  await groceries();
  await expect(awake).toBeVisible();
  await toggle.uncheck();
  await expect(awake).toHaveCount(0);
  await expect.poll(state).toEqual({ requested: 2, released: 2 });
});

test('cook mode restores recipe progress and timer deadlines and releases a late wake lock', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const wake = { requested: 0, released: 0, resolve: () => {} };
    Object.defineProperty(window, 'cookWakeFixture', { value: wake });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: () => {
      wake.requested++;
      return new Promise((resolve) => { wake.resolve = () => resolve({ released: false, release: async () => { wake.released++; } }); });
    } } });
  });
  const wakeState = () => page.evaluate(() => {
    const { requested, released } = (window as Window & { cookWakeFixture?: { requested: number; released: number } }).cookWakeFixture!;
    return { requested, released };
  });
  await signIn(page, 'planner@example.test');
  const clock = Date.now();
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const marker = `${testInfo.project.name}-${clock}`;
  const day = localDay(new Date(clock), zone);
  const first = `Cook bean soup ${marker}`;
  const second = `Cook lemon toast ${marker}`;
  const reminder = `Set the table ${marker}`;
  const command = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(JSON.parse(response.text).status).toBe('applied');
  };
  await command({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'note', title: reminder });
  for (const title of [first, second]) {
    const id = crypto.randomUUID();
    await command({ type: 'recipe-save', id, expectedRevision: null, labels: [], personalNotes: '', content: {
      title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 2, denominator: 1 }, yieldText: '', prepMinutes: null, cookMinutes: null, prepNotes: '',
      ingredients: [{ id: crypto.randomUUID(), section: '', name: 'white beans', original: '1 cup white beans', amount: { numerator: 1, denominator: 1 }, unit: 'cup' }],
      steps: ['Rinse the beans.', 'Warm the beans.']
    } });
    await command({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'recipe', recipeId: id, servings: { numerator: 4, denominator: 1 } });
  }
  await page.clock.setFixedTime(clock);
  await page.reload();
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Food log', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Food log', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(reminder) }).click();
  await expect(dialog.getByRole('button', { name: 'Start cooking', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const startCooking = async () => {
    await page.getByRole('button', { name: new RegExp(first) }).click();
    await dialog.getByRole('button', { name: 'Start cooking', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: first, exact: true })).toBeVisible();
  };
  await startCooking();
  const ingredient = dialog.getByRole('checkbox', { name: '2 cup white beans', exact: true });
  const stepComplete = dialog.getByRole('checkbox', { name: 'Step complete', exact: true });
  await ingredient.check();
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await stepComplete.check();
  await dialog.getByRole('combobox').selectOption({ label: second });
  await expect(ingredient).not.toBeChecked();
  await dialog.getByRole('combobox').selectOption({ label: first });
  await expect(ingredient).toBeChecked();
  await expect(stepComplete).toBeChecked();
  await expect(dialog.getByText('Step 2 of 2')).toBeVisible();
  await dialog.getByLabel('Timer name').fill('Warm soup');
  await dialog.getByLabel('Minutes', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Start timer', exact: true }).click();
  const timer = dialog.locator('.timer').filter({ hasText: 'Warm soup' });
  await expect(timer.getByRole('timer')).toHaveText('2:00');

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(await wakeState()).toEqual({ requested: 1, released: 0 });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => (window as Window & { cookWakeFixture?: { resolve: () => void } }).cookWakeFixture!.resolve());
  await expect.poll(wakeState).toEqual({ requested: 1, released: 1 });

  await page.clock.setFixedTime(clock + 75_000);
  await page.reload();
  await startCooking();
  await expect(ingredient).toBeChecked();
  await expect(stepComplete).toBeChecked();
  await expect(timer.getByRole('timer')).toHaveText('0:45');
  await page.clock.setFixedTime(clock + 120_000);
  await expect(timer.getByRole('status')).toHaveText('Done');
});

test('mixed US and metric grocery volumes share coverage and sync after a plan grows', async ({ page, context, browser }) => {
  const account = 'offline-planner@example.test';
  await signIn(page, account);
  const load = async (tab = page): Promise<WorkspaceView> => JSON.parse((await requestOn(tab, '/api/workspace')).text);
  const initial = await load();
  const day = localDay(new Date(), initial.timeZone);
  const metricEntry = crypto.randomUUID();
  const name = `vegetable stock ${metricEntry.slice(0, 8)}`;
  const apply = async (change: Change, tab = page) => {
    const result = await requestOn(tab, '/api/workspace', 'POST', { workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change });
    expect(JSON.parse(result.text)).toEqual({ status: 'applied' });
  };
  await apply({ type: 'list-range', start: day, end: day });
  await apply({ type: 'unit-display', metric: true });
  await apply({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `1 cup ${name}` });
  await apply({ type: 'plan-add', id: metricEntry, day, slot: 'Dinner', kind: 'ingredient', title: `250 ml ${name}` });
  await apply({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `200 g ${name}` });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  const rows = page.locator('.grocery-row').filter({ has: page.getByRole('button', { name: `Sources for ${name}`, exact: true }) });
  await expect(rows).toHaveCount(2);
  const volume = rows.filter({ hasText: '486.59 ml' });
  await expect(volume).toBeVisible();
  const peer = await browser.newPage();
  try {
    await signIn(peer, account);
    await context.setOffline(true);
    await volume.getByRole('button', { name: `Check off ${name}`, exact: true }).click();
    await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
    // Keep the same contribution ID while increasing the planned quantity.
    const base = (await load(peer)).plan.find(({ id }) => id === metricEntry)!;
    expect(base.kind).toBe('ingredient');
    await apply({ type: 'plan-edit', id: metricEntry, expectedVersion: base.version, day, slot: 'Dinner', title: `500 ml ${name}` }, peer);
    await context.setOffline(false);
    await page.reload();
    await expect(page.getByText('Synced', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Groceries', exact: true }).click();
    const remaining = rows.filter({ hasText: '250 ml' });
    await expect(remaining.getByText('Still needed', { exact: true })).toBeVisible();
    await expect(rows.filter({ hasText: '200 g' })).toBeVisible();
    const synced = await load();
    const measured = groceryRows(synced).find((item) => item.name === name && item.unit === 'tsp')!;
    expect(measured.sources).toHaveLength(2);
    expect(synced.groceries.generatedState[measured.key].covered).toEqual({ numerator: 15_570_823_568, denominator: 157_725_491 });
  } finally { await peer.close(); }
});

test('planned grocery edits merge matching names offline and preserve the original recipe', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const day = localDay(new Date(), initial.timeZone);
  const id = crypto.randomUUID();
  const marker = id.slice(0, 8);
  const name = `squash ${marker}`;
  const originalName = `chopped ${name}`;
  const command = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change
  })).text);
  const apply = async (change: Change) => expect(await command(change)).toEqual({ status: 'applied' });
  await apply({ type: 'unit-display', metric: false });
  await apply({ type: 'recipe-save', id, expectedRevision: null, labels: [], personalNotes: '', content: {
    title: `Vegetable bake ${marker}`, description: '', sourceUrl: '', imageUrl: '', servings: null, yieldText: '',
    prepMinutes: null, cookMinutes: null, steps: ['Bake until tender.'], prepNotes: '', ingredients: [{ id: crypto.randomUUID(),
      original: `1 cup ${originalName}`, name: originalName, amount: { numerator: 1, denominator: 1 }, unit: 'cup', section: '' }]
  } });
  await apply({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'recipe', recipeId: id });
  await apply({ type: 'plan-add', id: crypto.randomUUID(), day, slot: 'Dinner', kind: 'ingredient', title: `2 tbsp ${name}` });
  await apply({ type: 'list-range', start: day, end: day });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('button', { name: `Check off ${name}`, exact: true }).click();
  await expect(page.getByRole('button', { name: `Uncheck ${name}`, exact: true })).toBeVisible();
  const previous = await load();
  const previousRow = groceryRows(previous).find((row) => row.name === originalName)!;
  await page.getByRole('button', { name: `Sources for ${originalName}`, exact: true }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Edit list item', exact: true }).click();
  const editor = page.getByRole('form', { name: 'Edit planned grocery item' });
  await expect(editor.getByLabel('Item name')).toBeFocused();
  await editor.getByLabel('Item name').fill(name);
  await editor.getByLabel('Shopping quantity').fill('1/2');
  await editor.getByRole('button', { name: 'Save list item' }).click();
  await expect(page.getByRole('button', { name: `Sources for ${originalName}`, exact: true })).toHaveCount(0);
  const row = page.locator('.grocery-row').filter({ has: page.getByRole('button', { name: `Sources for ${name}`, exact: true }) });
  await expect(row.getByText('Still needed', { exact: true })).toBeVisible();
  await expect(row.locator('.grocery-amount')).toHaveText('1/2 cup');
  await row.getByRole('button', { name: `Check off ${name}`, exact: true }).click();
  await expect(page.getByText('2 pending', { exact: true })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const persisted = await load();
  const saved = groceryRows(persisted).find((item) => item.name === name)!;
  expect(saved).toMatchObject({ amount: { numerator: 30, denominator: 1 }, unit: 'tsp' });
  expect(saved.sources).toHaveLength(2);
  expect(persisted.groceries.generatedState[saved.key].covered).toEqual({ numerator: 30, denominator: 1 });
  expect(persisted.recipes.find((item) => item.id === id)?.ingredients[0]).toMatchObject({ name: originalName, amount: { numerator: 1, denominator: 1 }, unit: 'cup' });
  expect(await command({ type: 'grocery-item-edit', listId: previous.groceries.id, rangeRevision: previous.groceries.rangeRevision,
    rowKey: previousRow.key, sourceSignature: previousRow.sourceSignature, demandSignature: previousRow.demandSignature, edit: null })).toMatchObject({ status: 'review' });
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await row.getByRole('button', { name: `Sources for ${name}`, exact: true }).click();
  await row.getByRole('button', { name: 'Edit list item', exact: true }).click();
  await editor.getByRole('button', { name: 'Use plan details' }).click();
  await expect(page.getByRole('button', { name: `Sources for ${originalName}`, exact: true })).toBeVisible();
  await expect.poll(async () => (await load()).groceries.itemOverrides?.[previousRow.sources[0].id]).toBeUndefined();
});

test('offline manual grocery merges preserve amounts, shopping status, and removal undo', async ({ page, context }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const initial = await load();
  const listId = initial.groceries.id;
  const name = `diced squash ${crypto.randomUUID().slice(0, 8)}`;
  const omitted = `removed oats ${name}`;
  const first = crypto.randomUUID();
  const purchased = crypto.randomUUID();
  const removed = crypto.randomUUID();
  const send = async (change: Change) => JSON.parse((await requestOn(page, '/api/workspace', 'POST', {
    workspaceId: initial.workspaceId, operationId: crypto.randomUUID(), change
  })).text);
  const apply = async (change: Change) => expect(await send(change)).toEqual({ status: 'applied' });
  await apply({ type: 'unit-display', metric: false });
  for (const [id, input] of [[first, `1 cup ${name}`], [purchased, `3 cup ${name}`], [removed, omitted]]) {
    await apply({ type: 'manual-add', id, listId, input, storeId: '', aisle: '' });
  }
  await apply({ type: 'manual-state', id: purchased, listId, expectedVersion: 0, status: 'checked' });
  await apply({ type: 'manual-state', id: removed, listId, expectedVersion: 0, status: 'removed' });
  const stale = [{ id: first, expectedVersion: 1 }, { id: purchased, expectedVersion: 1 }];
  expect(await send({ type: 'manual-merge', listId, items: stale })).toMatchObject({ status: 'review' });
  expect((await load()).groceries.manual.filter((item) => item.name === name)).toHaveLength(2);

  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.getByRole('combobox', { name: 'Shop by store' }).selectOption('');
  const rows = page.locator('.grocery-row').filter({ has: page.getByText(name, { exact: true }) });
  await expect(rows).toHaveCount(2);
  await context.setOffline(true);
  await page.getByRole('textbox', { name: 'Add grocery item', exact: true }).fill(`8 tbsp ${name}`);
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(rows).toHaveCount(3);
  const newId = (await rows.filter({ hasText: '8 tbsp' }).getByRole('button', { name: `Check off ${name}` }).getAttribute('id'))!.replace('manual-check-', '');
  await page.getByRole('button', { name: 'Select items', exact: true }).click();
  const bulk = page.getByRole('form', { name: 'Bulk edit groceries' });
  const select = rows.getByRole('checkbox', { name: `Select ${name}`, exact: true });
  for (const checkbox of await select.all()) await checkbox.check();
  const combine = bulk.getByRole('button', { name: 'Apply to selected' });
  await expect(combine).toBeDisabled();
  await page.locator('.grocery-row.done').filter({ has: page.getByText(name, { exact: true }) })
    .getByRole('checkbox', { name: `Select ${name}`, exact: true }).uncheck();
  await expect(bulk.getByText(`1 1/2 cup ${name}`, { exact: true })).toBeVisible();
  await combine.click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByText(`Removed ${omitted}.`, { exact: true })).toBeVisible();
  await rows.getByRole('button', { name: `Check off ${name}`, exact: true }).click();
  await expect(page.getByText('3 pending', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(rows.getByRole('button', { name: `Uncheck ${name}`, exact: true })).toHaveCount(2);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  const synced = (await load()).groceries;
  const combined = synced.manual.find((item) => item.name === name && item.id !== purchased)!;
  expect(combined).toMatchObject({ amount: { numerator: 72, denominator: 1 }, unit: 'tsp', status: 'checked' });
  expect(synced.manual.filter((item) => item.name === name)).toHaveLength(2);
  expect(synced.lastRemovedManual?.id).toBe(removed);
  const absorbed = combined.id === first ? newId : first;
  expect(await send({ type: 'manual-restore', id: absorbed, listId, expectedVersion: 1 })).toMatchObject({ status: 'review' });
});

test('prep from a planned meal adds only the extra grocery demand and keeps its pinned recipe', async ({ page }) => {
  await signIn(page, 'offline-planner@example.test');
  const load = async (): Promise<WorkspaceView> => JSON.parse((await requestOn(page, '/api/workspace')).text);
  const { workspaceId, timeZone } = await load();
  const day = localDay(new Date(), timeZone);
  const recipeId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const sourceId = crypto.randomUUID();
  const marker = recipeId.slice(0, 8);
  const title = `Roasted squash ${marker}`;
  const prepTitle = `Prep for freezer: ${title}`;
  const ingredient = `winter squash ${marker}`;
  const content: RecipeContent = { title, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '',
    prepMinutes: 10, cookMinutes: 30, steps: ['Roast until soft.'], prepNotes: '', ingredients: [{
      id: crypto.randomUUID(), section: '', original: `4 ${ingredient}`, name: ingredient, amount: { numerator: 4, denominator: 1 }, unit: ''
    }] };
  const send = async (change: Change) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { workspaceId, operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    return JSON.parse(response.text);
  };
  const apply = async (change: Change) => expect(await send(change)).toEqual({ status: 'applied' });
  await apply({ type: 'recipe-save', id: recipeId, revisionId, expectedRevision: null, content, labels: [], personalNotes: '' });
  await apply({ type: 'plan-add', id: sourceId, day, slot: 'Dinner', kind: 'recipe', recipeId, recipeRevisionId: revisionId, servings: { numerator: 3, denominator: 2 } });
  await apply({ type: 'recipe-save', id: recipeId, expectedRevision: revisionId, content: { ...content, ingredients: [] }, labels: [], personalNotes: '' });
  await apply({ type: 'list-range', start: day, end: day });
  const stale = { type: 'freezer-prep-from-plan', id: crypto.randomUUID(), sourceId, expectedVersion: 1, portions: 2 } as const;
  expect(await send(stale)).toMatchObject({ status: 'review' });
  const initial = await load();
  expect(initial.freezer.some((batch) => batch.recipeId === recipeId)).toBe(false);
  expect(groceryRows(initial).find((row) => row.name === ingredient)?.amount).toEqual({ numerator: 3, denominator: 2 });

  await page.reload();
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Prep for freezer', exact: true }).click();
  await dialog.getByLabel('Extra portions to freeze').fill('2');
  await expect(dialog.getByText(/Cook .* servings total/)).toContainText('The grocery list includes');
  await dialog.getByRole('button', { name: 'Add freezer prep' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Freezer batch and prep meal added.')).toBeVisible();
  const prepared = await load();
  expect(prepared.plan.find(({ id }) => id === sourceId)).toMatchObject({ revisionId, servings: { numerator: 3, denominator: 2 }, version: 0 });
  const prep = prepared.plan.filter(({ title }) => title === prepTitle);
  expect(prep).toHaveLength(1);
  expect(prep[0]).toMatchObject({ day, slot: 'Dinner', revisionId, servings: { numerator: 2, denominator: 1 } });
  const batches = prepared.freezer.filter((batch) => batch.recipeId === recipeId);
  expect(batches).toHaveLength(1);
  expect(batches[0]).toMatchObject({ revisionId, frozenDay: day, available: 2 });
  expect(groceryRows(prepared).find((row) => row.name === ingredient)?.amount).toEqual({ numerator: 7, denominator: 2 });
  await apply({ type: 'freezer-plan', id: crypto.randomUUID(), batchId: batches[0].id, day, slot: 'Lunch', portions: 1 });
  expect(groceryRows(await load()).find((row) => row.name === ingredient)?.amount).toEqual({ numerator: 7, denominator: 2 });
});

test('frozen meals keep their linked thaw reminders and release portions on cancellation', async ({ page, context }, testInfo) => {
  await signIn(page);
  const marker = `Freezer soup ${testInfo.project.name}-${Date.now()}`;
  const request = (path: string, method = 'GET', body?: unknown) => requestOn(page, path, method, body);
  const apply = async (change: Record<string, unknown>) => {
    const response = await request('/api/workspace', 'POST', { operationId: crypto.randomUUID(), change });
    expect(response.status).toBe(200);
    return JSON.parse(response.text) as { status: string; message?: string };
  };
  const readKitchen = async (): Promise<WorkspaceView> => JSON.parse((await request('/api/workspace')).text);
  const day = (await readKitchen()).groceries.start;
  const week = weekStart(addDays(day, 7));
  const mealDay = addDays(week, 2);
  const recipeId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  expect((await apply({ type: 'recipe-save', id: recipeId, expectedRevision: null, labels: [], personalNotes: '', content: {
    title: marker, description: '', sourceUrl: '', imageUrl: '', servings: { numerator: 4, denominator: 1 }, yieldText: '', prepMinutes: null, cookMinutes: null,
    ingredients: [{ id: crypto.randomUUID(), section: '', original: '2 cups broth', name: 'broth', amount: { numerator: 2, denominator: 1 }, unit: 'cup' }], steps: ['Warm the broth.'], prepNotes: ''
  } })).status).toBe('applied');
  expect((await apply({ type: 'freezer-prep', id: batchId, recipeId, day, slot: 'Dinner', portions: 3, addPrepMeal: false })).status).toBe('applied');
  const newerDay = addDays(mealDay, 1);
  await page.reload();
  await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Freezer', exact: true }).click();
  await dialog.getByRole('button', { name: 'New freezer batch' }).click();
  await dialog.getByLabel('Find recipes', { exact: true }).fill(marker);
  await dialog.getByRole('combobox', { name: 'Recipe', exact: true }).selectOption(recipeId);
  await dialog.getByLabel('Frozen on', { exact: true }).fill(newerDay);
  await dialog.getByLabel('Portions', { exact: true }).fill('5');
  await dialog.getByRole('button', { name: 'Add batch', exact: true }).click();
  await expect(dialog.getByText('Freezer batch added.')).toBeVisible();
  const newerBatch = (await readKitchen()).freezer.find((batch) => batch.recipeId === recipeId && batch.frozenDay === newerDay)!.id;
  await dialog.getByLabel('Find frozen recipes').fill(marker);
  await expect(dialog.getByText('8 available across 2 batches')).toBeVisible();
  const planActions = dialog.getByRole('button', { name: new RegExp(`^Plan meal from ${marker} frozen on`) });
  await expect(planActions).toHaveCount(2);
  await expect(planActions.first()).toHaveAccessibleName(`Plan meal from ${marker} frozen on ${day}`);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await dialog.getByLabel('Date', { exact: true }).fill(mealDay);
  await dialog.getByRole('combobox', { name: 'Mealtime', exact: true }).selectOption('Lunch');
  const freezerShortcut = dialog.getByRole('button', { name: 'Plan frozen meal', exact: true });
  await freezerShortcut.click();
  await dialog.getByRole('button', { name: 'Back to add to plan' }).click();
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(mealDay);
  await expect(dialog.getByRole('combobox', { name: 'Mealtime', exact: true })).toHaveValue('Lunch');
  await freezerShortcut.click();
  await dialog.getByLabel('Find frozen recipes').fill(marker);
  await expect(planActions).toHaveCount(1);
  const datePicker = dialog.getByLabel('Meal date', { exact: true });
  await datePicker.fill(newerDay);
  await expect(planActions).toHaveCount(2);
  await datePicker.fill(mealDay);
  await expect(planActions).toHaveCount(1);
  await planActions.first().click();
  await expect(dialog.getByText(`Frozen on ${day}. 3 available, 0 reserved or used.`)).toBeVisible();
  await expect(datePicker).toHaveValue(mealDay);
  await expect(dialog.getByRole('combobox', { name: 'Mealtime', exact: true })).toHaveValue('Lunch');
  await dialog.getByLabel('Portions', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Plan frozen meal' }).click();
  await expect(dialog).toHaveCount(0);

  const placed = await readKitchen();
  const frozen = placed.plan.find((entry) => entry.kind === 'frozen' && entry.title === marker)!;
  expect(frozen).toMatchObject({ day: mealDay, slot: 'Lunch' });
  const reminder = placed.plan.find((entry) => entry.kind === 'note' && entry.thawFor === frozen.id)!;
  expect(reminder.day).toBe(addDays(mealDay, -1));
  expect(groceryRows({ ...placed, plan: [frozen, reminder], groceries: { ...placed.groceries, start: reminder.day, end: mealDay } })).toEqual([]);
  expect(placed.freezer.find((batch) => batch.id === batchId)?.available).toBe(1);
  expect((await apply({ type: 'freezer-plan', id: crypto.randomUUID(), batchId, day: mealDay, slot: 'Dinner', portions: 2 })).status).toBe('review');
  expect((await apply({ type: 'plan-edit', id: reminder.id, day: addDays(mealDay, 1), slot: 'Dinner', expectedVersion: reminder.version })).message).toContain('move its scheduled freezer meal');
  const earlier = addDays(week, -14);
  expect((await apply({ type: 'plan-bulk', sourceStart: week, targetStart: earlier, action: 'move' })).message).toContain('before its batch was frozen');
  expect((await apply({ type: 'plan-bulk', sourceStart: earlier, targetStart: week, action: 'swap' })).status).toBe('review');
  expect((await readKitchen()).plan.find((entry) => entry.id === frozen.id)?.day).toBe(mealDay);
  const bulkMovedDay = addDays(mealDay, 2);
  expect((await apply({ type: 'plan-bulk', sourceStart: mealDay, sourceEnd: mealDay, targetStart: bulkMovedDay, action: 'move' })).status).toBe('applied');
  const bulkMoved = await readKitchen();
  expect(bulkMoved.plan.find((entry) => entry.id === frozen.id)).toMatchObject({ day: bulkMovedDay, version: frozen.version + 1 });
  expect(bulkMoved.plan.find((entry) => entry.id === reminder.id)).toMatchObject({ day: addDays(bulkMovedDay, -1), version: reminder.version + 1 });
  expect(bulkMoved.freezer.find((batch) => batch.id === batchId)?.available).toBe(1);
  expect((await apply({ type: 'plan-bulk', sourceStart: bulkMovedDay, sourceEnd: bulkMovedDay, targetStart: mealDay, action: 'move' })).status).toBe('applied');

  await page.getByRole('button', { name: 'Recipes', exact: true }).click();
  await page.getByRole('button', { name: 'Freezer', exact: true }).click();
  await dialog.getByLabel('Find frozen recipes').fill(marker);
  const adjust = dialog.getByRole('button', { name: `Adjust stock for ${marker} frozen on ${newerDay}`, exact: true });
  await adjust.click();
  expect((await apply({ type: 'freezer-adjust', batchId: newerBatch, available: 4 })).status).toBe('applied');
  await dialog.getByLabel('Available portions').fill('6');
  await dialog.getByRole('button', { name: 'Update available portions' }).click();
  await expect(dialog.getByText('Available portions changed. Reopen this batch before adjusting stock.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Back to freezer inventory' }).click();
  await adjust.click();
  await expect(dialog.getByLabel('Available portions')).toHaveValue('4');
  await dialog.getByLabel('Available portions').fill('2');
  await dialog.getByRole('button', { name: 'Update available portions' }).click();
  await expect(dialog.getByText('Freezer stock updated.')).toBeVisible();
  await expect(dialog.getByText('3 available across 2 batches')).toBeVisible();
  await context.setOffline(true);
  await expect(dialog.getByText('Reconnect to change freezer stock or schedule a frozen meal.')).toBeVisible();
  await expect(dialog.getByText('3 available across 2 batches')).toBeVisible();
  await expect(adjust).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const meal = page.getByRole('button', { name: new RegExp(`^${marker}`) });
  await meal.click();
  const movedDay = addDays(mealDay, 1);
  await dialog.getByLabel('Date', { exact: true }).fill(movedDay);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const moved = await readKitchen();
  expect(moved.plan.find((entry) => entry.id === frozen.id)?.day).toBe(movedDay);
  expect(moved.plan.find((entry) => entry.id === reminder.id)?.day).toBe(addDays(movedDay, -1));
  await page.getByRole('button', { name: new RegExp(`^Thaw ${marker}`) }).click();
  await expect(dialog.getByText('This reminder moves with the scheduled freezer meal.')).toBeVisible();
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  const share = await request('/api/calendar-feed', 'POST');
  const url = new URL(JSON.parse(share.text).url);
  expect((await request(url.pathname)).text).toContain(marker);
  expect((await request('/api/calendar-feed', 'DELETE')).status).toBe(200);
  expect((await request(url.pathname)).status).toBe(404);
  await meal.click();
  const remove = dialog.getByRole('button', { name: 'Remove meal', exact: true });
  await Promise.all([page.waitForEvent('dialog').then(async (confirmation) => {
    expect(confirmation.message()).toContain('returns 2 portions to the freezer');
    await confirmation.dismiss();
  }), remove.click()]);
  expect((await readKitchen()).freezer.find((batch) => batch.id === batchId)?.available).toBe(1);
  await Promise.all([page.waitForEvent('dialog').then((confirmation) => confirmation.accept()), remove.click()]);
  await expect(dialog).toHaveCount(0);
  const removed = await readKitchen();
  expect(removed.freezer.find((batch) => batch.id === batchId)?.available).toBe(3);
  expect(removed.plan.some((entry) => entry.id === reminder.id || entry.id === frozen.id)).toBe(false);
});

test('opened recipe photos survive an offline relaunch and clear on sign-out', async ({ page, context }, testInfo) => {
  await signIn(page);
  const kitchen: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const title = `Offline photo ${testInfo.project.name}-${Date.now()}`;
  const id = crypto.randomUUID();
  const imageUrl = await uploadTestPhoto(page, kitchen.workspaceId, `#${id.slice(0, 6)}`);
  const recipe = await requestOn(page, '/api/workspace', 'POST', {
    operationId: crypto.randomUUID(), workspaceId: kitchen.workspaceId,
    change: { type: 'recipe-save', id, expectedRevision: null, labels: [], personalNotes: '', content: {
      title, description: '', sourceUrl: '', imageUrl, servings: null, yieldText: '',
      prepMinutes: null, cookMinutes: null, ingredients: [], steps: ['Toast the fennel.'], prepNotes: ''
    } }
  });
  expect(JSON.parse(recipe.text)).toEqual({ status: 'applied' });
  const open = async () => {
    await page.getByRole('button', { name: 'Recipes', exact: true }).click();
    await page.getByRole('button', { name: title, exact: true }).click();
    const detail = page.getByRole('dialog');
    await expect(detail.getByText('Toast the fennel.', { exact: true })).toBeVisible();
    const image = detail.locator('img.detail-image');
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(12);
  };
  const stored = () => page.evaluate((source) => new Promise<boolean>((resolve, reject) => {
    const openDb = indexedDB.open('fork-it-private');
    openDb.onerror = () => reject(openDb.error);
    openDb.onsuccess = () => {
      const db = openDb.result;
      const record = db.transaction('workspace').objectStore('workspace').get('active');
      record.onerror = () => { db.close(); reject(record.error); };
      record.onsuccess = () => {
        resolve(record.result?.photos?.some((photo: { source: string; bytes: ArrayBuffer }) => photo.source === source && photo.bytes.byteLength > 0) ?? false);
        db.close();
      };
    };
  }), imageUrl);

  await page.reload();
  await open();
  await expect.poll(stored).toBe(true);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const inPublicCache = await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      if ((await (await caches.open(name)).keys()).some((request) => new URL(request.url).pathname === '/api/recipe-photo')) return true;
    }
    return false;
  });
  expect(inPublicCache).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await open();
  await context.setOffline(false);
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText('Synced', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect.poll(stored).toBe(false);
});

test('a shared menu imports once, keeps pinned recipes and applies after revocation', async ({ page, browser }, testInfo) => {
  await signIn(page, 'planner@example.test');
  const owner: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const start = owner.groceries.start;
  const id = crypto.randomUUID();
  const menuId = crypto.randomUUID();
  const menuName = `Hike meals ${menuId.slice(0, 8)}`;
  const slot = `Trail lunch ${id.slice(0, 8)}`;
  const title = `Almond biscuits ${id.slice(0, 8)}`;
  const photo = await uploadTestPhoto(page, owner.workspaceId, '#b5aa7b');
  const content: RecipeContent = {
    title, description: '', sourceUrl: '', imageUrl: photo, servings: { numerator: 2, denominator: 1 }, yieldText: '',
    prepMinutes: null, cookMinutes: null, ingredients: [], steps: ['Use the original dough.'], prepNotes: ''
  };
  const send = async (change: Record<string, unknown>) => {
    const response = await requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: owner.workspaceId, change });
    expect(JSON.parse(response.text)).toEqual({ status: 'applied' });
  };
  await send({ type: 'recipe-save', id, expectedRevision: null, content, labels: [], personalNotes: 'Private picnic notes' });
  const original: WorkspaceView = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const revisionId = original.recipes.find((recipe) => recipe.id === id)!.revisionId;
  const servings = { numerator: 3, denominator: 2 };
  await send({ type: 'meal-slot-add', name: slot });
  for (const day of [start, addDays(start, 1)]) {
    await send({ type: 'plan-add', id: crypto.randomUUID(), day, slot, kind: 'recipe', recipeId: id, servings });
  }
  await send({ type: 'menu-save', id: menuId, name: menuName, start });
  await send({ type: 'recipe-save', id, expectedRevision: revisionId, content: { ...content, steps: ['Use the revised dough.'] }, labels: [], personalNotes: '' });

  await page.reload();
  await page.getByRole('button', { name: 'Planning tools', exact: true }).click();
  const menuRow = page.getByRole('button', { name: `Preview ${menuName}`, exact: true }).locator('..');
  await menuRow.getByRole('button', { name: 'Share menu', exact: true }).click();
  await menuRow.getByRole('button', { name: 'Create or replace link' }).click();
  const link = await menuRow.getByRole('textbox', { name: 'Share link' }).inputValue();

  const recipient = await browser.newPage(testInfo.project.use);
  try {
    await recipient.goto(link);
    await submitCredentials(recipient, 'other@example.test');
    await recipient.getByRole('button', { name: 'Review shared item' }).click();
    const dialog = recipient.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: menuName })).toBeVisible();
    await expect(dialog.getByText(`Day 2 · ${slot} · ${title}`)).toBeVisible();
    const token = new URL(link).searchParams.get('share');
    const offered = await requestOn(recipient, `/api/shares?token=${token}`);
    expect(offered.status).toBe(200);
    expect(offered.text).not.toContain('Private picnic notes');
    expect(offered.text).not.toContain(photo);

    await recipient.evaluate(() => {
      const normal = window.fetch.bind(window);
      window.fetch = async (input, options) => {
        if (input === '/api/shares' && options?.method === 'POST') {
          const copies = await Promise.all([normal(input, options), normal(input, options)]);
          if (copies.every((response) => response.ok)) {
            window.fetch = normal;
            throw new Error('The menu save response was lost.');
          }
          return copies.find((response) => !response.ok)!;
        }
        return normal(input, options);
      };
    });
    const save = dialog.getByRole('button', { name: 'Save menu and recipes' });
    await save.click();
    await expect(dialog.getByRole('alert')).toHaveText('The menu save response was lost.');
    await save.click();
    const copiedMenu = dialog.getByRole('button', { name: `Preview ${menuName}`, exact: true });
    await expect(copiedMenu).toHaveCount(1);
    const kitchen: WorkspaceView = JSON.parse((await requestOn(recipient, '/api/workspace')).text);
    const copies = kitchen.recipes.filter((recipe) => recipe.title === title);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ steps: ['Use the original dough.'], imageUrl: '', personalNotes: '' });
    expect(copies[0].id).not.toBe(id);
    expect(copies[0].revisionId).not.toBe(revisionId);

    await menuRow.getByRole('button', { name: 'Revoke link', exact: true }).click();
    await expect(menuRow.getByRole('status')).toHaveText('Share link revoked.');
    expect((await requestOn(recipient, `/api/shares?token=${token}`)).status).toBe(404);
    expect((await requestOn(recipient, '/api/shares', 'POST', { action: 'save-menu', workspace: kitchen.workspaceId, token })).status).toBe(404);
    const target = kitchen.groceries.start;
    await dialog.getByLabel('Apply to starting date').fill(target);
    await copiedMenu.click();
    await dialog.getByRole('button', { name: 'Apply menu', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const planned: WorkspaceView = JSON.parse((await requestOn(recipient, '/api/workspace')).text);
    const entries = planned.plan.filter((entry) => entry.title === title);
    expect(entries).toMatchObject([target, addDays(target, 1)].map((day) => ({
      day, slot, servings, recipeId: copies[0].id, revisionId: copies[0].revisionId
    })));
  } finally { await recipient.close(); }
});

test('household invitation and explicit recipe sharing respect revocation and privacy', async ({ page, browser }, testInfo) => {
  await signIn(page);
  const owner = JSON.parse((await requestOn(page, '/api/workspace')).text);
  const id = crypto.randomUUID();
  const title = `Private orange cake ${testInfo.project.name}-${Date.now()}`;
  const command = (change: Record<string, unknown>) => requestOn(page, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: owner.workspaceId, change });
  const imageUrl = await uploadTestPhoto(page, owner.workspaceId, `#${id.slice(0, 6)}`);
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
    const groceryShare = await requestOn(other, `/api/grocery-share?workspace=${owner.workspaceId}`, 'POST');
    expect(groceryShare.status).toBe(200);
    const sharedGroceries = new URL(JSON.parse(groceryShare.text).url).pathname;
    expect((await requestOn(other, sharedGroceries)).status).toBe(200);
    const originalRating = await command({ type: 'recipe-rate', id, rating: 5 });
    expect(JSON.parse(originalRating.text)).toEqual({ status: 'applied' });
    const memberRating = await requestOn(other, '/api/workspace', 'POST', { operationId: crypto.randomUUID(), workspaceId: owner.workspaceId,
      change: { type: 'recipe-rate', id, rating: 3 } });
    expect(JSON.parse(memberRating.text)).toEqual({ status: 'applied' });
    const householdRating = async (tab: Page) => {
      const kitchen: WorkspaceView = JSON.parse((await requestOn(tab, path)).text);
      return kitchen.recipes.find((recipe) => recipe.id === id)?.rating;
    };
    expect(await householdRating(page)).toBe(5);
    expect(await householdRating(other)).toBe(3);
    const queuedItem = `Pears ${testInfo.project.name}-${Date.now()}`;
    const queuedEdit = { operationId: crypto.randomUUID(), workspaceId: owner.workspaceId, expectedAccountId: owner.accountId,
      change: { type: 'manual-add', listId: owner.groceries.id, id: crypto.randomUUID(), input: queuedItem, storeId: '', aisle: '' } };
    expect((await requestOn(other, '/api/workspace', 'POST', queuedEdit)).status).toBe(401);
    expect((await requestOn(other, path)).text).not.toContain(queuedItem);
    const resumed = await requestOn(page, '/api/workspace', 'POST', queuedEdit);
    expect(JSON.parse(resumed.text)).toEqual({ status: 'applied' });
    const household: WorkspaceView = JSON.parse((await requestOn(other, path)).text);
    expect(household.groceries.manual.filter((item) => item.name === queuedItem)).toHaveLength(1);
    const privacy = await command({ type: 'recipe-privacy', id, onlyMe: true });
    expect(JSON.parse(privacy.text).status).toBe('applied');
    expect((await requestOn(other, path)).text).not.toContain(title);
    expect((await requestOn(other, imageUrl)).status).toBe(404);
    expect((await requestOn(other, `/api/shares?token=${token}`)).status).toBe(404);
    expect((await requestOn(page, '/api/households', 'POST', { action: 'remove-member', workspace: owner.workspaceId, member: member.accountId })).status).toBe(200);
    expect((await requestOn(other, path)).status).toBe(403);
    expect((await requestOn(other, sharedGroceries)).status).toBe(404);
  } finally { await other.close(); }
});
