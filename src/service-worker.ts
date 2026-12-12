/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

declare const self: ServiceWorkerGlobalScope;

const prefix = 'fork-it-';
const cacheName = `${prefix}${version}`;
const offlinePages = new Set(['/', '/install']);
const publicAssets = new Set([...immutable, ...assets].map(({ path }) => `/${path.replace(/^\//, '')}`).filter((path) => !path.startsWith('/ocr/')));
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

self.addEventListener('install', (event) => {
  // A stale script can be installed again while a newer worker is waiting.
  event.waitUntil(prepareOfflineApp(true));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const reply = event.ports[0];
  if (event.data?.type !== 'fork-it-offline-shell' || !reply) return;
  event.waitUntil(prepareOfflineApp().then(() => reply.postMessage(true), () => reply.postMessage(false)));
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
  }
});
