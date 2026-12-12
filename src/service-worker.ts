/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

declare const self: ServiceWorkerGlobalScope;

const prefix = 'fork-it-';
const cacheName = `${prefix}${version}`;
const shell = '/';
const publicAssets = new Set([...immutable, ...assets].map(({ path }) => `/${path.replace(/^\//, '')}`));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([shell, ...publicAssets])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && url.pathname === shell) {
    event.respondWith(fetch(event.request).catch(async () => (await caches.match(shell, { cacheName, ignoreVary: true })) ?? Response.error()));
  } else if (publicAssets.has(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName, ignoreVary: true }).then((cached) => cached ?? fetch(event.request)));
  }
});
