// Lets the app open with no connection. Pages and scripts come from the network when
// there is one, and from the copy kept on this phone when there is not. Nothing under
// /api is kept, so no answer or recording ever sits in this copy.
// Every module app.js loads must be in SHELL, or a reload with no connection fails
// (test/sw.test.js checks this).
const PREFIX = 'gintighar-';
const CACHE = `${PREFIX}v7`;
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/schema.js', '/quick.js', '/i18n.js', '/demo.js', '/demo-kn.js', '/showcase.js', '/voiceprints.js', '/live.js', '/risk.js', '/risk-weights.json', '/schedule.js', '/logo.svg', '/vendor/qrcode.mjs', '/manifest.webmanifest', '/icon-192.png', '/lang/hi.json', '/lang/pa.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
// What an older version of this app kept moves into this version's copy, and the old copy is
// removed: left in place, an old script would be found before the new one when there is no
// connection. Files in SHELL keep the fresh copy from install; anything else, such as another
// screen language picked earlier, is carried over. Caches with other names are not this app's.
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue;
    const old = await caches.open(name);
    for (const request of await old.keys()) {
      if (!(await cache.match(request))) await cache.put(request, await old.match(request));
    }
    await caches.delete(name);
  }
  await self.clients.claim();
})()));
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
