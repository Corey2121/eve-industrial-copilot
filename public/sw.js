// Service worker: makes the app installable, keeps the shell + game data available offline,
// and focuses the app when you click a notification.
const CACHE = 'eic-v2';
const SCOPE = self.registration.scope;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([SCOPE, `${SCOPE}manifest.webmanifest`])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Network first for same-origin GETs (always fresh when online), cache as fallback.
// API calls to ESI / Fuzzwork / zKillboard are left alone — the app caches those itself.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match(SCOPE))),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const tab = e.notification.data?.tab ?? 'today';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (c.url.startsWith(SCOPE)) { c.navigate(`${SCOPE}#${tab}`).catch(() => {}); return c.focus(); }
    }
    return self.clients.openWindow(`${SCOPE}#${tab}`);
  }));
});
