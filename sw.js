// Keeps the page itself on the device so it opens without a connection.
// The calendars live in IndexedDB; GitHub API calls are never cached here.
const CACHE = 'calendario-v15';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('calendario-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// network first, so a new version arrives as soon as there is a connection; the saved copy otherwise
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(req, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) cache.put(req.mode === 'navigate' ? './' : req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await cache.match('./'));
      if (hit) return hit;
      throw err;
    }
  })());
});

// a message from the service: only this device can read it, and the browser has already opened it here
// the day is put into words here, on arrival: a message can wait up to a day for a device that was off
function when(d) {
  const n = new Date(), k = d.day - Math.round(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5);
  const w = { '-1': 'Ieri', 0: 'Oggi', 1: 'Domani' }[k] || new Date(d.day * 864e5).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/^./, c => c.toUpperCase());
  return w + (d.time ? ', ' + d.time : ' · tutto il giorno');
}
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.t || 'Calendario', { body: d.d && Number.isInteger(d.d.day) ? when(d.d) : d.b || 'Hai un evento in calendario', tag: d.g, data: d.d, icon: 'icon-192.png', lang: 'it' }));
});
// a tap on a notification opens its event
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const win = list.find(c => c.url.startsWith(self.registration.scope));
    if (!win) return self.clients.openWindow(d && d.id ? './#apri=' + encodeURIComponent(JSON.stringify(d)) : './');
    win.postMessage({ open: d });
    return win.focus();
  }));
});
