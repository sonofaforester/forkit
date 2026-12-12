import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function workspace(page: Page) {
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
  const response = await page.request.get('/api/workspace');
  expect(response.ok()).toBe(true);
  const { accountId, workspaceId } = await response.json();
  return { accountId, workspaceId };
}

test('recovers the same account on a different browser and rejects a reused link', async ({ page, browser, request }, testInfo) => {
  const email = `recovery-${testInfo.project.name}@example.test`;
  const newPassword = 'new-fixture-password';
  const existing = await browser.newPage();
  await existing.goto('/');
  await signIn(existing, email, 'test-password');
  const before = await workspace(existing);
  await existing.close();

  await page.goto('/');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0);
  const invalid = await page.request.post('/api/password-recovery', {
    headers: { Origin: new URL(page.url()).origin },
    data: { action: 'reset', proofType: 'token', proof: 'invalid-recovery-token-for-fixture', password: newPassword }
  });
  expect(invalid.status()).toBe(410);
  const requestLink = async (recipient: string) => {
    await page.getByLabel('Account email').fill(recipient);
    const response = page.waitForResponse((entry) => new URL(entry.url()).pathname === '/api/password-recovery');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    const result = await response;
    expect(result.status()).toBe(200);
    expect(result.headers()['cache-control']).toContain('no-store');
    await expect(page.getByRole('status')).toHaveText('If an account uses that email, we’ll send a reset link.');
    return result.json();
  };
  const known = await requestLink(email);
  expect(await requestLink(email)).toEqual(known);
  expect(await requestLink('unknown@example.test')).toEqual(known);

  const mailbox = await request.get(`http://127.0.0.1:54349/test-mailbox?${new URLSearchParams({ email })}`);
  const link = await mailbox.json();
  expect(link).toMatch(/\/auth\/recovery#token_hash=/);
  // An email scanner can load the page without consuming the link.
  expect((await request.get(link)).ok()).toBe(true);
  const reset = await browser.newPage({ ...testInfo.project.use });
  await reset.goto(link);
  await expect(reset.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  expect(new URL(reset.url()).hash).toBe('');
  await reset.getByLabel('New password', { exact: true }).fill(newPassword);
  await reset.getByLabel('Confirm new password').fill('mismatched-password');
  await reset.getByRole('button', { name: 'Update password' }).click();
  await expect(reset.getByRole('status')).toHaveText('The passwords don’t match.');
  await reset.getByLabel('Confirm new password').fill(newPassword);
  await reset.getByRole('button', { name: 'Update password' }).click();
  await expect(reset.getByRole('heading', { name: 'Password updated' })).toBeFocused();
  const session = await reset.request.get('/api/session');
  expect(session.ok()).toBe(true);
  expect((await session.json()).accountId).toBeNull();
  await reset.getByRole('link', { name: 'Back to sign in' }).click();
  await signIn(reset, email, 'test-password');
  await expect(reset.getByRole('status')).toHaveText('Invalid test sign-in');
  await signIn(reset, email, newPassword);
  expect(await workspace(reset)).toEqual(before);
  await reset.close();

  await page.goto(link);
  await page.getByLabel('New password', { exact: true }).fill('unused-fixture-password');
  await page.getByLabel('Confirm new password').fill('unused-fixture-password');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByText('This reset link has expired, was already used, or is invalid.')).toBeVisible();
  await page.getByRole('button', { name: 'Request a new link' }).click();
  await expect(page.getByLabel('Account email')).toBeVisible();
});

test('the built-in Supabase email requires the requesting browser', async ({ page, browser, request }, testInfo) => {
  const email = `builtin-${testInfo.project.name}@example.test`;
  await page.goto('/auth/recovery');
  await page.getByLabel('Account email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toHaveText('If an account uses that email, we’ll send a reset link.');
  const mailbox = await request.get(`http://127.0.0.1:54349/test-mailbox?${new URLSearchParams({ email })}`);
  const link = await mailbox.json();
  expect(link).toMatch(/\/auth\/recovery\?code=/);
  const reset = async (target: Page) => {
    await target.goto(link);
    await target.getByLabel('New password', { exact: true }).fill('builtin-reset-password');
    await target.getByLabel('Confirm new password').fill('builtin-reset-password');
    await target.getByRole('button', { name: 'Update password' }).click();
  };
  const other = await browser.newPage();
  await reset(other);
  await expect(other.getByText('Open this reset link in the browser that requested it, or request a new link here.')).toBeVisible();
  await other.close();

  await reset(page);
  await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  await page.getByRole('link', { name: 'Back to sign in' }).click();
  await signIn(page, email, 'builtin-reset-password');
  await expect(page.getByRole('heading', { name: 'Meal plan' })).toBeVisible();
});
