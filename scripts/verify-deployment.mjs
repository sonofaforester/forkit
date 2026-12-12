import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const origin = new URL(process.argv[2]);
const buildFile = process.argv[3];
const expectedVersion = buildFile && JSON.parse(await readFile(buildFile, 'utf8')).version;
if (buildFile) assert.ok(typeof expectedVersion === 'string' && expectedVersion.length > 0, 'Expected build version');

function request(path) {
  return fetch(new URL(path, origin), { redirect: 'error', signal: AbortSignal.timeout(10_000) });
}

async function verifyWithRetry(check, retryWindow = 18_000) {
  const deadline = performance.now() + retryWindow;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (performance.now() >= deadline) throw error;
      await delay(2_000);
    }
  }
}

await verifyWithRetry(async () => {
  const response = await request('/api/health');
  const payload = await response.json();
  assert.equal(response.status, 200, `Worker health status (${payload.failure ?? 'unknown'})`);
  assert.deepEqual(payload, { database: 'ready', auth: true });
});

const manifest = await request('/manifest.webmanifest');
assert.equal(manifest.status, 200, 'Manifest status');
const { name, display, start_url, icons } = await manifest.json();
assert.equal(name, 'Fork It');
assert.equal(display, 'standalone');
assert.equal(start_url, '/');

const buildMarker = /<meta name="fork-it-build" content="([^"]+)"/;
// Requests during a Cloudflare rollout can briefly land on different Worker versions.
await verifyWithRetry(async () => {
  const [versionResponse, shell, install, worker] = await Promise.all([
    request('/_app/version.json'), request(start_url), request('/install'), request('/service-worker.js')
  ]);
  assert.equal(versionResponse.status, 200, 'App version status');
  assert.equal(shell.status, 200, 'App shell status');
  assert.equal(install.status, 200, 'iPhone installation guide status');
  assert.equal(worker.status, 200, 'Service worker status');
  assert.match(worker.headers.get('content-type') ?? '', /javascript/);
  assert.match(worker.headers.get('cache-control') ?? '', /\bno-store\b/, 'Service worker update caching');
  const [{ version }, shellHtml, installHtml, workerCode] = await Promise.all([
    versionResponse.json(), shell.text(), install.text(), worker.text()
  ]);
  assert.ok(typeof version === 'string' && version.length > 0, 'App version');
  if (expectedVersion) assert.equal(version, expectedVersion, 'Live app version matches the build');
  assert.match(shellHtml, /<title>Fork It/);
  assert.equal(shellHtml.match(buildMarker)?.[1], version, 'App shell version matches deployment');
  assert.match(installHtml, /Install Fork It on iPhone/);
  assert.equal(installHtml.match(buildMarker)?.[1], version, 'iPhone installation guide version matches deployment');
  assert.ok(workerCode.includes(version), 'Service worker version matches deployment');
}, expectedVersion ? 120_000 : undefined);

for (const size of ['192x192', '512x512']) {
  const icon = icons.find(({ sizes }) => sizes === size);
  assert.ok(icon, `Missing ${size} PWA icon`);
  assert.equal(new URL(icon.src, origin).origin, origin.origin);
  const image = await request(icon.src);
  assert.equal(image.status, 200, `${size} icon status`);
  assert.match(image.headers.get('content-type') ?? '', /^image\/png\b/);
  await image.body.cancel();
}

for (const file of ['worker.min.js', 'eng.traineddata.gz', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  const response = await fetch(new URL(`/ocr/${file}`, origin), { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200, `Photo scanner asset ${file}`);
}

const workspace = await request('/api/workspace');
assert.equal(workspace.status, 401, 'Anonymous workspace status');
assert.match(workspace.headers.get('cache-control') ?? '', /\bno-store\b/);
await workspace.body.cancel();

const archive = await request('/api/archived-recipes');
assert.equal(archive.status, 401, 'Anonymous archived recipes status');
assert.match(archive.headers.get('cache-control') ?? '', /\bno-store\b/);
await archive.body.cancel();

const recipeHistory = await request('/api/recipe-history');
assert.equal(recipeHistory.status, 401, 'Anonymous recipe history status');
assert.match(recipeHistory.headers.get('cache-control') ?? '', /\bno-store\b/);
await recipeHistory.body.cancel();

const foodLog = await request('/api/food-log');
assert.equal(foodLog.status, 401, 'Anonymous food log status');
assert.match(foodLog.headers.get('cache-control') ?? '', /\bno-store\b/);
await foodLog.body.cancel();

const missingGroceryLink = await request(`/grocery-share/${'0'.repeat(64)}`);
assert.equal(missingGroceryLink.status, 404, 'Unknown grocery link status');
assert.match(missingGroceryLink.headers.get('cache-control') ?? '', /\bno-store\b/);
assert.equal(missingGroceryLink.headers.get('referrer-policy'), 'no-referrer');
assert.match(missingGroceryLink.headers.get('x-robots-tag') ?? '', /\bnoindex\b/);
await missingGroceryLink.body.cancel();

const recovery = await request('/auth/recovery');
assert.equal(recovery.status, 200, 'Password recovery status');
assert.match(recovery.headers.get('cache-control') ?? '', /\bno-store\b/);
assert.match(await recovery.text(), /Reset your password/);

console.log('Verified database readiness, workspace, recipe history, and food log protection, password recovery, and installable app and photo scanner assets.');
