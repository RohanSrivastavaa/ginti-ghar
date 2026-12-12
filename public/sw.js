// Lets the app open with no connection. Pages and scripts come from the network when
// there is one, and from the copy kept on this phone when there is not. Nothing under
// /api is kept, so no answer or recording ever sits in this copy.
// Every module app.js loads must be in SHELL, or a reload with no connection fails
// (test/sw.test.js checks this).
const CACHE = 'gintighar-v2';
const SHELL = ['/', '/style.css', '/app.js', '/schema.js', '/i18n.js', '/demo.js', '/showcase.js', '/voiceprints.js', '/logo.svg', '/vendor/qrcode.mjs', '/manifest.webmanifest', '/icon-192.png', '/lang/hi.json', '/lang/pa.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
// The copies older versions kept are removed. Left in place, an old copy of a script would be
// found before the new one when there is no connection.
self.addEventListener('activate', (event) => event.waitUntil(
  caches.keys()
    .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()),
));
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(event.request)
      .then((reply) => {
        if (reply.ok) {
          const copy = reply.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return reply;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true })),
  );
});
