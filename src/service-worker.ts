/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

declare const self: ServiceWorkerGlobalScope;

const prefix = 'fork-it-';
const cacheName = `${prefix}${version}`;
const offlinePages = new Set(['/', '/install']);
const publicAssets = new Set([...immutable, ...assets].map(({ path }) => `/${path.replace(/^\//, '')}`).filter((path) => !path.startsWith('/ocr/')));
const offlineFiles = [...new Set([...offlinePages, ...publicAssets])];
let preparing: Promise<void> | undefined;

function prepareOfflineApp() {
  preparing ??= (async () => {
    const cache = await caches.open(cacheName);
    const cached = await Promise.all(offlineFiles.map((path) => cache.match(path, { ignoreVary: true })));
    const missing = offlineFiles.filter((_, index) => !cached[index]);
    if (missing.length) await cache.addAll(missing);
  })().finally(() => { preparing = undefined; });
  return preparing;
}

self.addEventListener('install', (event) => {
  event.waitUntil(prepareOfflineApp());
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
    event.respondWith(fetch(event.request).catch(async () => (await caches.match(url.pathname, { cacheName, ignoreVary: true })) ?? Response.error()));
  } else if (publicAssets.has(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName, ignoreVary: true }).then((cached) => cached ?? fetch(event.request)));
  }
});
