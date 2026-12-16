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
