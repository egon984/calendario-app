// Sends the calendar's notifications at the right time, even when the app is closed.
// It never sees what they say: the app encrypts each one for the device that will show it (RFC 8291).
// Here there are only: when to send, the closed message, and the delivery address given by the device's browser.
import { DurableObject } from 'cloudflare:workers';

const HOUR = 36e5, MAX_JOBS = 500, MAX_BODY = 5000, KEEP = 24; // hours a message waits for a device that is off
// only the browsers' own push services, so nobody can use this to send requests elsewhere
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const utf8 = s => new TextEncoder().encode(s);
const digest = async s => b64url(await crypto.subtle.digest('SHA-256', utf8(s)));

function goodEndpoint(s, env) {
  try {
    const u = new URL(s);
    if (env.TEST_PUSH && s.startsWith(env.TEST_PUSH)) return true;
    return u.protocol === 'https:' && !u.port && !u.username && s.length < 1000 && PUSH_HOSTS.some(r => r.test(u.hostname));
  } catch { return false; }
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '', allowed = env.ORIGINS.split(',').includes(origin);
    const head = { 'Access-Control-Allow-Origin': allowed ? origin : 'null', 'Vary': 'Origin', 'Cache-Control': 'no-store' };
    const out = (status, data = {}) => Response.json(data, { status, headers: head });
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/') return new Response('Servizio notifiche del Calendario: attivo.\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    if (!allowed) return out(403, { error: 'origin' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...head, 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } });
    const keeper = env.KEEPER.get(env.KEEPER.idFromName('keeper'));
    if (req.method === 'GET' && url.pathname === '/key') return out(200, { key: (await keeper.vapid()).pub });
    const m = url.pathname.match(/^\/d\/([\w-]{20,40})$/), secret = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!m || !/^[\w-]{30,100}$/.test(secret)) return out(404, { error: 'path' });
    const id = m[1], dev = env.DEVICE.get(env.DEVICE.idFromName(id)), hash = await digest(secret);
    let body = null;
    if (req.method === 'PUT' || req.method === 'POST') {
      const text = await req.text();
      if (text.length > 600000) return out(413, { error: 'size' });
      try { body = JSON.parse(text); } catch { return out(400, { error: 'json' }); }
    }
    if (req.method === 'PUT') {
      if (!body || !goodEndpoint(body.endpoint, env)) return out(400, { error: 'endpoint' });
      const known = await dev.check(hash);
      if (known === 403) return out(403, { error: 'secret' });
      if (known === 404 && !await keeper.add(id, +env.MAX_DEVICES || 100)) return out(429, { error: 'full' });
      await dev.register(id, hash, body.endpoint);
      return out(200);
    }
    const known = await dev.check(hash);
    if (known !== 200) return out(known, { error: known === 403 ? 'secret' : 'unknown' });
    if (req.method === 'GET') return out(200, await dev.state());
    if (req.method === 'POST') { const r = await dev.change(body || {}); return out(r.error ? 400 : 200, r); }
    if (req.method === 'DELETE') { await dev.erase(); return out(200); }
    return out(405, { error: 'method' });
  },
};

// one per service: the key that identifies this sender to the push services (made by itself the first time), and how many devices there are
export class Keeper extends DurableObject {
  constructor(ctx, env) { super(ctx, env); ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY)'); }
  vapid() {
    return this.ctx.blockConcurrencyWhile(async () => {
      let v = await this.ctx.storage.get('vapid');
      if (!v) {
        const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        v = { jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: b64url(await crypto.subtle.exportKey('raw', k.publicKey)) };
        await this.ctx.storage.put('vapid', v);
      }
      return v;
    });
  }
  add(id, max) {
    const sql = this.ctx.storage.sql;
    if (sql.exec('SELECT 1 FROM devices WHERE id = ?', id).toArray().length) return true;
    if (sql.exec('SELECT count(*) AS n FROM devices').one().n >= max) return false;
    sql.exec('INSERT INTO devices VALUES (?)', id); return true;
  }
  remove(id) { this.ctx.storage.sql.exec('DELETE FROM devices WHERE id = ?', id); }
}

// one per device: its list of closed messages and an alarm set on the next one
export class Device extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.sql = ctx.storage.sql; this.init(); }
  init() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS jobs (k TEXT PRIMARY KEY, ts INTEGER, at INTEGER, tries INTEGER DEFAULT 0, body TEXT)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS jobs_at ON jobs (at)');
  }
  async check(hash) { const me = await this.ctx.storage.get('me'); return !me ? 404 : me.hash === hash ? 200 : 403; }
  async register(id, hash, endpoint) { await this.ctx.storage.put('me', { id, hash, endpoint }); await this.arm(); }
  state() { return { keys: this.sql.exec('SELECT k FROM jobs').toArray().map(r => r.k) }; }
  async change({ add = [], del = [] }) {
    const now = Date.now();
    if (!Array.isArray(add) || !Array.isArray(del) || add.length > 100 || del.length > MAX_JOBS) return { error: 'shape' };
    for (const j of add) if (!Array.isArray(j) || !/^[\w-]{10,50}$/.test(j[0]) || !Number.isSafeInteger(j[1]) || j[1] > now + 400 * 24 * HOUR || typeof j[2] !== 'string' || j[2].length > MAX_BODY || !/^[\w-]+$/.test(j[2])) return { error: 'job' };
    // one already due is on its way: an app that has stopped counting it must not take it back
    for (const k of del) if (typeof k === 'string') this.sql.exec('DELETE FROM jobs WHERE k = ? AND ts > ?', k, now);
    const n = this.sql.exec('SELECT count(*) AS n FROM jobs').one().n;
    if (n + add.length > MAX_JOBS) return { error: 'full' };
    for (const [k, ts, body] of add) this.sql.exec('INSERT OR REPLACE INTO jobs (k, ts, at, body) VALUES (?, ?, ?, ?)', k, ts, ts, body);
    await this.arm();
    return { n: n + add.length };
  }
  async arm() {
    const next = this.sql.exec('SELECT min(at) AS t FROM jobs').one().t;
    if (next == null) await this.ctx.storage.deleteAlarm(); else await this.ctx.storage.setAlarm(Math.max(next, Date.now()));
  }
  async erase() {
    const me = await this.ctx.storage.get('me');
    if (me) await this.env.KEEPER.get(this.env.KEEPER.idFromName('keeper')).remove(me.id);
    await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); this.init();
  }
  async alarm() {
    const me = await this.ctx.storage.get('me');
    if (!me) return this.erase();
    for (const j of this.sql.exec('SELECT * FROM jobs WHERE at <= ? ORDER BY at LIMIT 20', Date.now() + 500).toArray()) {
      let status = 0;
      if (Date.now() - j.ts < KEEP * HOUR) try { status = await this.send(me.endpoint, unb64(j.body)); } catch (e) { console.error('send', e.message); }
      else status = 400; // too old to be useful
      if (status === 404 || status === 410) return this.erase(); // the app was removed, or notifications were turned off
      const again = status === 0 || status === 429 || status >= 500;
      if (again && j.tries < 7) this.sql.exec('UPDATE jobs SET tries = tries + 1, at = ? WHERE k = ?', Date.now() + 15000 * 2 ** j.tries, j.k);
      else { if (status >= 300) console.error('push refused', status); this.sql.exec('DELETE FROM jobs WHERE k = ?', j.k); }
    }
    await this.arm();
  }
  async send(endpoint, body) {
    const aud = new URL(endpoint).origin, now = Math.floor(Date.now() / 1000);
    if (!this.jwt || this.jwt.aud !== aud || this.jwt.exp < now + 600) {
      const v = await this.env.KEEPER.get(this.env.KEEPER.idFromName('keeper')).vapid(), exp = now + 12 * 3600;
      const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
      const data = b64url(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + b64url(utf8(JSON.stringify({ aud, exp, sub: this.env.SUBJECT })));
      this.jwt = { aud, exp, auth: `vapid t=${data}.${b64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(data)))}, k=${v.pub}` };
    }
    const res = await fetch(endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), body, headers: { Authorization: this.jwt.auth, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(KEEP * 3600), Urgency: 'high' } });
    await res.body?.cancel();
    return res.status;
  }
}
