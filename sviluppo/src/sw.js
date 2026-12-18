// Keeps the page itself on the device so it opens without a connection.
// The calendars live in IndexedDB; GitHub API calls are never cached here.
const CACHE = 'calendario-v33';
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
  const x = d.d || {};
  e.waitUntil(self.registration.showNotification(d.t || 'Calendario', { body: Number.isInteger(x.day) ? when(x) : d.b || 'Hai un evento in calendario', tag: d.g, data: x, icon: 'icon-192.png', lang: 'it',
    ...(x.id ? { actions: [{ action: '10', title: 'Tra 10 minuti' }, { action: '60', title: 'Tra 1 ora' }] } : {}) })); // the iPhone shows no buttons: there the event offers the same inside the app
});

/*SEAL*/
function idb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open('calendario', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('files', { keyPath: 'path' });
    o.onerror = () => rej(o.error);
    o.onsuccess = () => { const tx = o.result.transaction('files', mode), q = fn(tx.objectStore('files')); tx.oncomplete = () => { o.result.close(); res(q.result); }; tx.onabort = () => { o.result.close(); rej(tx.error); }; };
  });
}
// puts a notification off from its own button, with the app closed: noted on this device and sent to all of them
async function putOff(title, d, ts) {
  const files = await idb('readonly', s => s.getAll()), r = files.find(f => f.path === SNOOZE) || { path: SNOOZE, sha: null };
  const all = readSnoozes(r.deleted ? '' : r.text || ''), key = snoozeKey(d.cal, d.id, d.day), old = all.get(key), u = Date.now(); all.set(key, { cal: d.cal, id: d.id, day: d.day, ts, u });
  Object.assign(r, { text: snoozeText(all), dirty: true, deleted: false });
  await idb('readwrite', s => s.put(r));
  const devs = files.filter(f => DEV.test(f.path) && !f.deleted).map(f => { try { return JSON.parse(f.text); } catch { return {}; } }).filter(x => x.secret && !x.removed);
  const sent = await Promise.allSettled(devs.map(async dev => {
    const body = b64url(await seal(dev, JSON.stringify({ t: title, b: when(d), g: `${d.id}-r-${ts}`.slice(-120), d })));
    const res = await fetch(PUSH_URL + '/d/' + dev.id, { method: 'POST', headers: { Authorization: 'Bearer ' + dev.secret, 'Content-Type': 'application/json' }, body: JSON.stringify({ add: [[await quickKey(dev, d.cal, d.id, u), ts, body]], del: old ? [await quickKey(dev, d.cal, d.id, old.u)] : [] }) });
    if (!res.ok) throw new Error(res.status);
  }));
  const c = new BroadcastChannel('calendario'); c.postMessage(SNOOZE); c.close(); // an open page takes it from here
  return sent.some(x => x.status === 'fulfilled');
}
const nap = ms => new Promise(r => setTimeout(r, ms));
async function putOffAndSay(title, d, mins) {
  const ts = Date.now() + mins * 6e4, t = new Date(ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }), show = (a, o) => self.registration.showNotification(a, { icon: 'icon-192.png', lang: 'it', tag: 'rinvio', ...o });
  let ok = false; try { ok = await putOff(title, d, ts); } catch (e) { console.error(e); }
  if (!ok) return show(title, { body: 'Rinvio non riuscito: controlla la connessione e tocca per aprire l’evento.', data: d });
  await show(title, { body: `Te lo ricordo alle ${t}`, silent: true, data: d });
  await nap(4000); for (const n of await self.registration.getNotifications({ tag: 'rinvio' })) n.close();
}
// a tap on a notification opens its event
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data;
  if (e.action && d && d.id) return e.waitUntil(putOffAndSay(e.notification.title, d, +e.action));
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const win = list.find(c => c.url.startsWith(self.registration.scope));
    if (!win) return self.clients.openWindow(d && d.id ? './#apri=' + encodeURIComponent(JSON.stringify(d)) : './');
    win.postMessage({ open: d });
    return win.focus();
  }));
});
