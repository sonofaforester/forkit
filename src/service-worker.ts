/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

declare const self: ServiceWorkerGlobalScope;

const prefix = 'fork-it-';
const cacheName = `${prefix}${version}`;
const offlinePages = new Set(['/', '/install']);
const assetPaths = [...immutable, ...assets].map(({ path }) => `/${path.replace(/^\//, '')}`);
const scannerAssets = new Set(assetPaths.filter((path) => path.startsWith('/ocr/')));
const publicAssets = new Set(assetPaths.filter((path) => !scannerAssets.has(path)));
const offlineFiles = [...new Set([...offlinePages, ...publicAssets])];
const shellMarker = `<meta name="fork-it-build" content="${version}"`;
let preparing: Promise<void> | undefined;

function prepareOfflineApp(checkBuild = false) {
  preparing ??= (async () => {
    const cache = await caches.open(cacheName);
    const cached = await Promise.all(offlineFiles.map((path) => cache.match(path, { ignoreVary: true })));
    const missing = offlineFiles.filter((_, index) => !cached[index]);
    const pagesToFetch = checkBuild ? [...offlinePages] : missing.filter((path) => offlinePages.has(path));
    const pages = await Promise.all(pagesToFetch.map(async (path) => {
      const response = await fetch(path, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
      if (!response.ok || !(await response.clone().text()).includes(shellMarker)) {
        throw new Error('The offline page belongs to a different Fork It build.');
      }
      return { path, response };
    }));
    const missingAssets = missing.filter((path) => !offlinePages.has(path));
    if (missingAssets.length) await cache.addAll(missingAssets);
    await Promise.all(pages.map(({ path, response }) => cache.put(path, response)));
  })().finally(() => { preparing = undefined; });
  return preparing;
}

async function previousCacheName(keys?: string[]) {
  const previous = (keys ?? await caches.keys()).filter((key) => key.startsWith(prefix) && key !== cacheName).sort().reverse();
  for (const key of previous) {
    if (await caches.match('/', { cacheName: key, ignoreVary: true })) return key;
  }
}

self.addEventListener('install', (event) => {
  // A stale script can be installed again while a newer worker is waiting.
  event.waitUntil(prepareOfflineApp(true));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const previous = await previousCacheName(keys);
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName && key !== previous).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const reply = event.ports[0];
  if (!reply) return;
  if (event.data?.type === 'fork-it-offline-shell') {
    event.waitUntil(prepareOfflineApp().then(() => reply.postMessage(true), () => reply.postMessage(false)));
  } else if (event.data?.type === 'fork-it-apply-update') {
    const source = event.source;
    event.waitUntil((async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (!source || !('id' in source) || !windows.some((client) => client.id === source.id)) {
        reply.postMessage('unavailable');
      } else if (windows.some((client) => client.id !== source.id)) {
        reply.postMessage('other-tabs');
      } else {
        await self.skipWaiting();
        reply.postMessage('applying');
      }
    })().catch(() => reply.postMessage('unavailable')));
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && offlinePages.has(url.pathname)) {
    event.respondWith((async () => {
      const response = await fetch(event.request).catch(() => undefined);
      if (response && response.status < 500) return response;
      const cached = await caches.match(url.pathname, { cacheName, ignoreVary: true });
      return cached ?? response ?? Response.error();
    })());
  } else if (publicAssets.has(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName, ignoreVary: true }).then((cached) => cached ?? fetch(event.request)));
  } else if (scannerAssets.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(url.pathname);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(url.pathname, response.clone()).catch(() => undefined);
      return response;
    })());
  } else if (url.pathname.startsWith('/_app/immutable/')) {
    event.respondWith((async () => {
      const previous = await previousCacheName();
      const cached = previous && await caches.match(url.pathname, { cacheName: previous, ignoreVary: true });
      return cached || fetch(event.request);
    })());
  }
});
