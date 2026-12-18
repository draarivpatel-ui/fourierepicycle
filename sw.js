/* Offline-first application shell service worker for FourierEpicycle. */
(function fourierEpicycleServiceWorker() {
  'use strict';

  const CACHE_PREFIX = 'fourierepicycle-cache-';
  const CACHE_NAME = `${CACHE_PREFIX}v1`;
  const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './src/fourierepicycle_engine.js',
    './src/app.js',
    './manifest.webmanifest',
    './assets/icon-192.png',
    './assets/icon-512.png'
  ];

  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches.open(CACHE_NAME)
        .then((cache) => cache.addAll(APP_SHELL))
        .then(() => self.skipWaiting())
    );
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.map((key) => {
          if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) return caches.delete(key);
          return Promise.resolve(false);
        })))
        .then(() => self.clients.claim())
    );
  });

  function cacheableResponse(response) {
    return response && response.ok && response.type === 'basic';
  }

  function networkAndUpdate(request, cache) {
    return fetch(request).then((response) => {
      if (cacheableResponse(response)) {
        return cache.put(request, response.clone()).catch(() => false).then(() => response);
      }
      return response;
    });
  }

  self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const requestUrl = new URL(event.request.url);
    if (requestUrl.origin !== self.location.origin) return;
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => (
        cache.match(event.request).then((cached) => {
          const network = networkAndUpdate(event.request, cache).catch(() => {
            if (cached) return cached;
            if (event.request.mode === 'navigate') return cache.match('./index.html');
            return Promise.reject(new Error('offline and uncached'));
          });
          if (cached) {
            event.waitUntil(network.catch(() => false));
            return cached;
          }
          return network;
        })
      ))
    );
  });
})();
