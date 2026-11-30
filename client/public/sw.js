/*
 * Nocturne Field — offline service worker.
 *
 * Navigation requests use a network-first strategy so a deployed update is
 * picked up as soon as there is a connection, with the cached shell as the
 * fallback. Same-origin assets use a cache-first strategy, because the
 * bundle is content-hashed and will not change under a given filename.
 */

const CACHE_NAME = 'nocturne-field-v1';
const APP_SHELL = ['/', '/index.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => (
          cached || new Response(
            '<!doctype html><meta charset="utf-8"><title>Nocturne Field</title>'
            + '<body style="background:#070c0e;color:#dfeae4;font:14px system-ui;padding:40px">'
            + '<h1 style="font-weight:400">Nocturne Field is offline</h1>'
            + '<p style="color:#9fb3ab">Open the application once while connected to cache it.</p>'
            + '</body>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          )
        ))),
    );
    return;
  }

  if (!sameOrigin) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
