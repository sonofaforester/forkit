import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const origin = new URL(process.argv[2]);

function request(path) {
  return fetch(new URL(path, origin), { redirect: 'error', signal: AbortSignal.timeout(10_000) });
}

async function requireHealthyDatabase() {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await request('/api/health');
      const payload = await response.json();
      assert.equal(response.status, 200, `Worker health status (${payload.failure ?? 'unknown'})`);
      assert.deepEqual(payload, { database: 'ready', auth: true });
      return;
    } catch (error) {
      if (attempt === 6) throw error;
      await delay(2_000);
    }
  }
}

await requireHealthyDatabase();

const manifest = await request('/manifest.webmanifest');
assert.equal(manifest.status, 200, 'Manifest status');
const { name, display, start_url, icons } = await manifest.json();
assert.equal(name, 'Fork It');
assert.equal(display, 'standalone');
assert.equal(start_url, '/');

const versionResponse = await request('/_app/version.json');
assert.equal(versionResponse.status, 200, 'App version status');
const { version } = await versionResponse.json();
assert.ok(typeof version === 'string' && version.length > 0, 'App version');
const shellMarker = `<meta name="fork-it-build" content="${version}"`;

const shell = await request(start_url);
assert.equal(shell.status, 200, 'App shell status');
const shellHtml = await shell.text();
assert.match(shellHtml, /<title>Fork It/);
assert.ok(shellHtml.includes(shellMarker), 'App shell version matches deployment');

const install = await request('/install');
assert.equal(install.status, 200, 'iPhone installation guide status');
const installHtml = await install.text();
assert.match(installHtml, /Install Fork It on iPhone/);
assert.ok(installHtml.includes(shellMarker), 'iPhone installation guide version matches deployment');

for (const size of ['192x192', '512x512']) {
  const icon = icons.find(({ sizes }) => sizes === size);
  assert.ok(icon, `Missing ${size} PWA icon`);
  assert.equal(new URL(icon.src, origin).origin, origin.origin);
  const image = await request(icon.src);
  assert.equal(image.status, 200, `${size} icon status`);
  assert.match(image.headers.get('content-type') ?? '', /^image\/png\b/);
  await image.body.cancel();
}

const worker = await request('/service-worker.js');
assert.equal(worker.status, 200, 'Service worker status');
assert.match(worker.headers.get('content-type') ?? '', /javascript/);
assert.ok((await worker.text()).includes(version), 'Service worker version matches deployment');

for (const file of ['worker.min.js', 'eng.traineddata.gz', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  const response = await fetch(new URL(`/ocr/${file}`, origin), { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200, `Photo scanner asset ${file}`);
}

const workspace = await request('/api/workspace');
assert.equal(workspace.status, 401, 'Anonymous workspace status');
assert.match(workspace.headers.get('cache-control') ?? '', /\bno-store\b/);
await workspace.body.cancel();

const foodLog = await request('/api/food-log');
assert.equal(foodLog.status, 401, 'Anonymous food log status');
assert.match(foodLog.headers.get('cache-control') ?? '', /\bno-store\b/);
await foodLog.body.cancel();

const recovery = await request('/auth/recovery');
assert.equal(recovery.status, 200, 'Password recovery status');
assert.match(recovery.headers.get('cache-control') ?? '', /\bno-store\b/);
assert.match(await recovery.text(), /Reset your password/);

console.log('Verified database readiness, workspace and food log protection, password recovery, and installable app and photo scanner assets.');
