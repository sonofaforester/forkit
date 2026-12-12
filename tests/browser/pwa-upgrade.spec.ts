import { randomUUID } from 'node:crypto';
import { createServer, request as proxyRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

async function observeUpdate(page: Page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return new Promise<ServiceWorkerState>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('The service worker update did not settle.')), 10_000);
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        const check = () => {
          if (installing.state !== 'installed' && installing.state !== 'redundant') return;
          clearTimeout(timeout);
          resolve(installing.state);
        };
        installing.addEventListener('statechange', check);
        check();
      }, { once: true });
      void registration.update().catch((error) => { clearTimeout(timeout); reject(error); });
    });
  });
}

const verifyUpgrade = (mode: 'automatic' | 'manual') => async ({ page, context, baseURL }: { page: Page; context: BrowserContext; baseURL?: string }) => {
  const origin = new URL(baseURL!);
  const shellPaths = ['/', '/install', '/service-worker.js'];
  const originals = await Promise.all(shellPaths.map(async (path) => {
    const response = await fetch(new URL(path, origin));
    expect(response.ok).toBe(true);
    return response.text();
  }));
  const version = originals[0].match(/<meta name="fork-it-build" content="([^"]+)"/)?.[1];
  expect(version).toBeTruthy();
  const oldCache = `fork-it-${version}`;
  const nextVersion = `${version}-upgrade`;
  const oldAsset = '/_app/immutable/chunks/original-release-test.js';
  expect(originals[1]).toContain(version);
  expect(originals[2]).toContain(version);
  let release: 'original' | 'mixed' | 'next' | 'stale-worker' | 'unavailable' = 'original';
  const server = createServer((incoming, outgoing) => {
    const url = new URL(incoming.url!, origin);
    if (url.origin !== origin.origin) { outgoing.writeHead(400).end(); return; }
    const route = shellPaths.indexOf(url.pathname);
    if (route >= 0) {
      if (release === 'unavailable' && route !== 2) { outgoing.writeHead(503).end(); return; }
      const isWorker = route === 2;
      const current = release === 'next' || (release === 'stale-worker' && !isWorker) ||
        ((release === 'mixed' || release === 'unavailable') && isWorker);
      const body = current ? originals[route].replaceAll(version!, nextVersion) : originals[route];
      outgoing.writeHead(200, {
        'Content-Type': route === 2 ? 'application/javascript' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store'
      }).end(body);
      return;
    }
    const forwarded = proxyRequest(url, {
      method: incoming.method,
      headers: { ...incoming.headers, host: origin.host, ...(incoming.headers.origin ? { origin: origin.origin } : {}) }
    }, (response) => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(outgoing);
    });
    forwarded.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.pipe(forwarded);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const home = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    await page.goto(home);
    await page.getByLabel('Email').fill('planner@example.test');
    await page.getByLabel('Password').fill('test-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Meal plan', exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    const companion = await context.newPage();
    await companion.goto(home);
    await expect(companion.getByRole('heading', { name: 'Meal plan', exact: true })).toBeVisible();

    release = 'mixed';
    expect(await observeUpdate(page)).toBe('redundant');
    expect(await page.evaluate((cacheName) => caches.match('/', { cacheName }).then(Boolean), `fork-it-${nextVersion}`)).toBe(false);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('meta[name="fork-it-build"]')).toHaveAttribute('content', version!);
    await expect(page.getByRole('heading', { name: 'Meal plan', exact: true })).toBeVisible();
    await context.setOffline(false);

    release = 'next';
    expect(await observeUpdate(page)).toBe('installed');
    expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state)).toBe('installed');
    release = 'stale-worker';
    expect(await observeUpdate(page)).toBe('redundant');
    expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state)).toBe('installed');
    release = 'next';
    expect(await page.evaluate(async (name) => (await caches.open(name)).delete('/install'), oldCache)).toBe(true);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByText('Reconnect and reopen Fork It to download the offline app.', { exact: true })).toBeVisible();
    expect(await page.evaluate((cacheName) => caches.match('/install', { cacheName }).then(Boolean), oldCache)).toBe(false);
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await page.evaluate(async ({ cacheName, path }) => {
      await (await caches.open(cacheName)).put(path, new Response('original release asset'));
    }, { cacheName: oldCache, path: oldAsset });
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Groceries', exact: true }).click();
    const item = `Offline after deployment ${randomUUID().slice(0, 8)}`;
    await page.getByLabel('Add grocery item').fill(item);
    await page.getByRole('button', { name: 'Add item', exact: true }).click();
    await expect(page.getByText('1 pending', { exact: true })).toBeVisible();
    expect(await companion.evaluate((name) => caches.has(name), oldCache)).toBe(true);
    let reopened = page;
    if (mode === 'manual') {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const apply = page.getByRole('button', { name: 'Apply app update', exact: true });
      await apply.click();
      await expect(page.getByText('Close the other Fork It tabs, then try again.', { exact: true })).toBeVisible();
      await expect(page.locator('meta[name="fork-it-build"]')).toHaveAttribute('content', version!);
      await companion.close();
      await apply.click();
    } else {
      await page.close();
      await companion.close();
      reopened = await context.newPage();
      await reopened.goto(home);
    }

    await expect(reopened.locator('meta[name="fork-it-build"]')).toHaveAttribute('content', nextVersion);
    await expect.poll(() => reopened.evaluate(() => caches.keys().then((keys) => keys.filter((key) => key.startsWith('fork-it-')).sort()))).toEqual([oldCache, `fork-it-${nextVersion}`].sort());
    expect(await reopened.evaluate(async (path) => (await fetch(path)).text(), oldAsset)).toBe('original release asset');
    await reopened.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(reopened.getByText(item, { exact: true })).toHaveCount(1);
    await expect(reopened.getByText('1 pending', { exact: true })).toBeVisible();
    await context.setOffline(false);
    await expect(reopened.getByText('Synced', { exact: true })).toBeVisible();
    const copies = await reopened.evaluate(async (name) => {
      const snapshot = await (await fetch('/api/workspace')).json();
      return snapshot.groceries.manual.filter((row: { name: string }) => row.name === name).length;
    }, item);
    expect(copies).toBe(1);

    release = 'unavailable';
    await reopened.reload();
    await expect(reopened.locator('meta[name="fork-it-build"]')).toHaveAttribute('content', nextVersion);
  } finally {
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
  }
};

test('an automatic upgrade preserves pending groceries through a mixed deployment', verifyUpgrade('automatic'));
test('a manual upgrade waits for the other tabs and preserves pending groceries offline', verifyUpgrade('manual'));
