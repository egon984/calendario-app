// Keeps the page itself on the device so it opens without a connection.
// The calendars live in IndexedDB; GitHub API calls are never cached here.
const CACHE = 'calendario-v19';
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

/* =================== shared by the page and the service worker =================== */
const PUSH_URL = 'https://calendario-notifiche.egon984.workers.dev'; // the address of the service in servizio/ ; empty = only while the app is open
const DEV = /^dispositivi\/([\w-]+)\.json$/, devPath = id => `dispositivi/${id}.json`;
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const sha = async s => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? new TextEncoder().encode(s) : s)));
/* ---------- closing a message for one device (RFC 8291, aes128gcm) ---------- */
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) { const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8)); }
async function seal(dev, text) {
  const enc = new TextEncoder(), there = fromB64url(dev.p256dh), ec = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = await crypto.subtle.generateKey(ec, true, ['deriveBits']), here = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', there, ec, false, []) }, pair.privateKey, 256));
  const ikm = await hkdf(fromB64url(dev.auth), shared, cat(enc.encode('WebPush: info\0'), there, here), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const data = enc.encode(text), plain = new Uint8Array(Math.max(data.length + 1, 700)); plain.set(data); plain[data.length] = 2; // all the same length: not even that says anything
  return cat(salt, new Uint8Array([0, 0, 16, 0, here.length]), here, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain)));
}
/* ---------- notifications put off: one file, { "cal|event|day": { cal, id, day, ts, u } }; ts 0 = called off, u = when it was decided ---------- */
const SNOOZE = 'rinvii.json', snoozeKey = (cal, id, day) => [cal, id, day].join('|');
function readSnoozes(text) {
  const out = new Map(); let d = {}; try { d = JSON.parse(text) || {}; } catch {}
  for (const s of Object.values(d)) if (s && s.cal && s.id && Number.isInteger(s.day) && Number.isFinite(s.ts) && Number.isFinite(s.u)) out.set(snoozeKey(s.cal, s.id, s.day), { cal: s.cal, id: s.id, day: s.day, ts: s.ts, u: s.u });
  return out;
}
const joinSnoozes = (a, b) => { const m = new Map(a); for (const [k, s] of b) if (!m.has(k) || s.u > m.get(k).u) m.set(k, s); return m; }; // the last choice wins
function snoozeText(map) { const old = Date.now() - 7 * 864e5; return JSON.stringify(Object.fromEntries([...map].filter(([, s]) => s.ts > old || s.u > old).sort((a, b) => a[0] < b[0] ? -1 : 1)), null, 1) + '\n'; }
// a put-off made from the notification itself, with the app closed, says in its name which event it is and when it was
// decided: a device that does not know of it yet can tell that it is newer than what it has, and leaves it alone
const quickKey = async (dev, cal, id, u) => 'sw-' + (await sha(dev.secret + cal + '|' + id)).slice(0, 24) + '-' + u.toString(36);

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
