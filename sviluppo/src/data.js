/* =================== small helpers =================== */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('cal.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cal.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('cal.' + k); } catch {} },
};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'value') e.value = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}
const ICONS = {
  dots: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  gear: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.8"/><circle cx="8" cy="17" r="2.8"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>',
  side: '<path d="M4 6h16M4 12h16M4 18h10"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  month: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.5" cy="6.5" r="1.1"/><circle cx="4.5" cy="12" r="1.1"/><circle cx="4.5" cy="17.5" r="1.1"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>',
  repeat: '<path d="M5 11V9.500A3.500 3.500 0 0 1 8.500 6H19M16 3l3 3-3 3"/><path d="M19 13v1.500a3.500 3.500 0 0 1-3.500 3.500H5M8 21l-3-3 3-3"/>',
};
function icon(name) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICONS[name]; return s; }
$$('[data-i]').forEach(b => b.append(icon(b.dataset.i)));
function toast(msg, err = false, action = null) {
  const n = el('div', { class: 'toast' + (err ? ' err' : '') }, msg, action ? el('button', { onclick: () => { n.remove(); action.fn(); } }, action.label) : null);
  $('#toasts').append(n);
  setTimeout(() => n.remove(), action ? 6000 : err ? 5000 : 2600);
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const collator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });
const isHex = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const lum = rgb => { const f = c => { c /= 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }; return .2126 * f(rgb[0]) + .7152 * f(rgb[1]) + .0722 * f(rgb[2]); };
const onColor = hex => 1.05 / (lum(hexRgb(hex)) + .05) >= 3 ? '#ffffff' : '#000000';
const tint = hex => `--c:${hex};--cf:${onColor(hex)}`;
const COLORS = [['Azzurro', '#3584e4'], ['Verde', '#3a944a'], ['Arancione', '#ed5b00'], ['Viola', '#9141ac'], ['Rosso', '#e62d42'], ['Giallo', '#c88800'], ['Verde acqua', '#2190a4'], ['Rosa', '#d56199'], ['Ardesia', '#6f8396']];

/* =================== the data =================== */
// one file per calendar (calendari/<id>.json) and one for the settings; two devices' changes are joined event by event
const cals = new Map(); // id → { id, name, color, hidden, muted, order, updated, events: Map, gone: {id: time} }
const devs = new Map(); // devices that receive notifications: id → { id, secret, endpoint, p256dh, auth, name }
const snoozes = new Map(); // notifications put off (see seal.js)
const files = new Map(); // path → { path, text, sha, dirty, deleted }
const SETTINGS = 'impostazioni.json';
const calPath = id => `calendari/${id}.json`;
const isCalFile = p => /^calendari\/[\w-]+\.json$/.test(p);
const prefs = { accent: null, colors: [], tz: null, updated: 0 }; // tz: the zone the times of the events are read in; null, the device's
const calendars = () => [...cals.values()].sort((a, b) => a.order - b.order || collator.compare(a.name, b.name));
const evList = c => [...c.events.values()];

function calText(c) {
  const evs = evList(c).sort((a, b) => a.id < b.id ? -1 : 1).map(e => JSON.stringify(e));
  const { id, name, color, hidden, muted, order, updated } = c;
  return JSON.stringify({ id, name, color, hidden, muted, order, updated, gone: c.gone }).slice(0, -1) + ',"events":[' + (evs.length ? '\n' + evs.join(',\n') + '\n' : '') + ']}\n';
}
function parseCal(text, path) {
  const d = JSON.parse(text), id = path.slice(10, -5), c = { id, name: String(d.name || 'Calendario'), color: isHex(d.color) ? d.color : '#3584e4', hidden: !!d.hidden, muted: !!d.muted, order: Number(d.order) || 0, updated: Number(d.updated) || 0, events: new Map(), gone: {} };
  for (const e of d.events || []) { const x = cleanEvent(e); if (x) c.events.set(x.id, x); }
  for (const [k, v] of Object.entries(d.gone || {})) if (Number(v) > Date.now() - 400 * DAY) c.gone[k] = Number(v);
  return c;
}
function mergeCal(a, b) { // the most recent change wins, separately for the calendar and for each of its events
  const m = { ...(b.updated > a.updated ? b : a), events: new Map(), gone: { ...a.gone } };
  for (const [k, v] of Object.entries(b.gone)) m.gone[k] = Math.max(v, m.gone[k] || 0);
  for (const src of [a, b]) for (const e of src.events.values()) { const old = m.events.get(e.id); if (!old || e.u > old.u) m.events.set(e.id, e); }
  for (const [k, v] of Object.entries(m.gone)) { const e = m.events.get(k); if (e && e.u > v) delete m.gone[k]; else m.events.delete(k); }
  return m;
}
const store = {
  db: null,
  open() {
    return new Promise(res => {
      let r; try { r = indexedDB.open('calendario', 1); } catch { return res(false); }
      r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'path' });
      r.onsuccess = () => { this.db = r.result; res(true); };
      r.onerror = () => res(false);
    });
  },
  run(mode, fn) {
    return new Promise((res, rej) => {
      if (!this.db) return res(null);
      try { const tx = this.db.transaction('files', mode), q = fn(tx.objectStore('files')); tx.oncomplete = () => res(q && q.result); tx.onerror = tx.onabort = () => rej(tx.error); } catch (e) { rej(e); }
    });
  },
  all() { return this.run('readonly', s => s.getAll()); },
  put(r) { return this.run('readwrite', s => s.put({ ...r })); },
  del(p) { return this.run('readwrite', s => s.delete(p)); },
};
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('calendario') : null; // the same app open twice in this browser
const saved = p => p.then(() => {}, e => { console.error(e); toast('Non riesco a salvare su questo dispositivo: lo spazio potrebbe essere esaurito', true); });
async function persist(r) { await saved(store.put(r)); if (tabs) tabs.postMessage(r.path); }
function dropFile(path) { files.delete(path); saved(store.del(path)).then(() => tabs && tabs.postMessage(path)); }
function writeFile(path, text) {
  const r = files.get(path) || { path, sha: null };
  Object.assign(r, { text, dirty: true, deleted: false });
  files.set(path, r); persist(r); scheduleSync(1500);
}
function saveCal(c) { cals.set(c.id, c); writeFile(calPath(c.id), calText(c)); dataChanged(); }
function saveMeta(c, change) { Object.assign(c, change, { updated: Date.now() }); saveCal(c); }
function removeCal(c) { removeFile(calPath(c.id)); dataChanged(); }
function removeFile(path) {
  unload(path); const r = files.get(path); if (!r) return;
  if (r.sha) { Object.assign(r, { deleted: true, dirty: true }); persist(r); scheduleSync(1500); } else dropFile(path);
}
function unload(path) { if (isCalFile(path)) cals.delete(path.slice(10, -5)); else if (DEV.test(path)) devs.delete(path.match(DEV)[1]); else if (path === SNOOZE) snoozes.clear(); }
function savePrefs(change) { Object.assign(prefs, change, { updated: Date.now() }); writeFile(SETTINGS, JSON.stringify(prefs, null, 1) + '\n'); applyAccent(); setEventZone(prefs.tz); }
function load(path, text) { // a file that arrived → what the app shows
  try {
    if (path === SETTINGS) { const d = JSON.parse(text); prefs.accent = isHex(d.accent) ? d.accent : null; prefs.colors = (Array.isArray(d.colors) ? d.colors : []).filter(isHex).slice(-20); prefs.tz = tzOk(d.tz) ? d.tz : null; setEventZone(prefs.tz); prefs.updated = Number(d.updated) || 0; applyAccent(); }
    else if (path === SNOOZE) { const m = readSnoozes(text); snoozes.clear(); for (const [k, s] of m) snoozes.set(k, s); }
    else if (DEV.test(path)) { const d = JSON.parse(text); if (d.removed) devs.delete(path.match(DEV)[1]); else if (d.id === path.match(DEV)[1] && d.secret && d.endpoint && d.p256dh && d.auth) devs.set(d.id, { ...d, name: String(d.name || 'Dispositivo') }); }
    else cals.set(path.slice(10, -5), parseCal(text, path));
  } catch (e) { console.error(path, e); }
}
function newCal(name, color, extra = {}) {
  const used = new Set(calendars().map(c => c.color));
  return { id: uid(), name, color: color || (COLORS.find(([, h]) => !used.has(h)) || COLORS[cals.size % COLORS.length])[1], hidden: false, muted: false, order: Math.max(0, ...calendars().map(c => c.order)) + 1, updated: Date.now(), events: new Map(), gone: {}, ...extra };
}
/* ---------- changes to events, with a way back ---------- */
let journal = null;
function putEvents(c, list) {
  for (const e of list) { if (journal) journal.push([c.id, e.id, c.events.get(e.id)]); c.events.set(e.id, { ...e, u: Date.now() }); delete c.gone[e.id]; }
  saveCal(c);
}
function dropEvent(c, id) {
  if (journal) journal.push([c.id, id, c.events.get(id)]);
  c.events.delete(id); c.gone[id] = Date.now(); saveCal(c);
}
function withUndo(msg, fn) {
  const j = journal = []; try { fn(); } finally { journal = null; }
  toast(msg, false, { label: 'Annulla', fn: () => { for (const [cid, id, old] of j.reverse()) { const c = cals.get(cid); if (!c) continue; if (old) putEvents(c, [old]); else dropEvent(c, id); } refresh(); } });
}

/* =================== GitHub and Dropbox =================== */
const cfg = { repo: LS.get('repo', ''), token: LS.get('token', ''), dbx: LS.get('dbx', null), branch: null, mirror: LS.get('mirror', null) };
const isGH = () => !!(cfg.repo && cfg.token), isDbx = () => !!(cfg.dbx && cfg.dbx.refresh), synced = () => isGH() || isDbx();
class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const b64enc = str => { const b = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob((s || '').replace(/\s/g, '')), c => c.charCodeAt(0)));
const ghClient = c => ({ // c() → { repo, token, branch }
  c,
  async req(method, path, body) {
    let res;
    try {
      res = await fetch('https://api.github.com/repos/' + this.c().repo + path, { method, cache: 'no-store', body: body ? JSON.stringify(body) : undefined,
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + this.c().token, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) } });
    } catch { throw new ApiError(0, ''); }
    const d = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, (d && d.message) || String(res.status));
    return d;
  },
  async list() {
    const c = this.c(); if (!c.branch) { const i = await this.req('GET', ''); c.branch = i.default_branch || 'main'; if (c === cfg) LS.set('private', !!i.private); }
    let tree; try { tree = (await this.req('GET', `/git/trees/${encodeURIComponent(c.branch)}?recursive=1`)).tree || []; } catch (e) { if (e.status === 409 || e.status === 404) tree = []; else throw e; }
    return new Map(tree.filter(e => e.type === 'blob').map(e => [e.path, e.sha]));
  },
  async read(path, ver) { return b64dec((await this.req('GET', '/git/blobs/' + ver)).content); },
  async write(path, text, ver) { return (await this.req('PUT', '/contents/' + path, { message: (ver ? 'Aggiorna ' : 'Crea ') + path, content: b64enc(text), ...(ver ? { sha: ver } : {}) })).content.sha; },
  remove(path, ver) { return this.req('DELETE', '/contents/' + path, { message: 'Elimina ' + path, sha: ver }); },
});
const gh = ghClient(() => cfg);
const DBX_KEY = 'ntb9tsy2cx2mtgy'; // the "App key" of the app registered on dropbox.com/developers; empty = no Dropbox button
const asciiJSON = v => JSON.stringify(v).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const dbxClient = c => ({ // c() → { refresh }
  c, access: null, exp: 0,
  async token() {
    if (this.access && Date.now() < this.exp - 60000) return this.access;
    let res; try { res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', cache: 'no-store', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: this.c().refresh, client_id: DBX_KEY }) }); } catch { throw new ApiError(0, ''); }
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.access_token) throw new ApiError(res.status >= 500 ? res.status : 401, d.error_description || String(res.status));
    this.access = d.access_token; this.exp = Date.now() + (d.expires_in || 14400) * 1000;
    return this.access;
  },
  async call(kind, ep, arg, body, retry = true) {
    const headers = { Authorization: 'Bearer ' + await this.token() }; let payload;
    if (kind === 'rpc') { if (arg !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(arg); } }
    else { headers['Dropbox-API-Arg'] = asciiJSON(arg); if (body != null) { headers['Content-Type'] = 'application/octet-stream'; payload = body; } }
    let res; try { res = await fetch(`https://${kind === 'rpc' ? 'api' : 'content'}.dropboxapi.com/2/${ep}`, { method: 'POST', headers, body: payload, cache: 'no-store' }); } catch { throw new ApiError(0, ''); }
    if (res.status === 401 && retry) { this.access = null; return this.call(kind, ep, arg, body, false); }
    if (!res.ok) { const d = await res.json().catch(() => null), s = (d && d.error_summary) || String(res.status); throw new ApiError(res.status === 409 ? (/not_found/.test(s) ? 404 : 409) : res.status, s); }
    return kind === 'down' ? res.text() : res.json();
  },
  async list(hashes = false) {
    const out = new Map(); let d;
    try { d = await this.call('rpc', 'files/list_folder', { path: '', recursive: true, limit: 2000 }); } catch (e) { if (e.status === 404) return out; throw e; }
    for (;;) { for (const e of d.entries) if (e['.tag'] === 'file') out.set(e.path_display.replace(/^\//, ''), hashes ? e.content_hash : e.rev); if (!d.has_more) return out; d = await this.call('rpc', 'files/list_folder/continue', { cursor: d.cursor }); }
  },
  read(path, ver) { return this.call('down', 'files/download', { path: 'rev:' + ver }); },
  async write(path, text, ver, over = false) { return (await this.call('up', 'files/upload', { path: '/' + path, mode: over ? 'overwrite' : ver ? { '.tag': 'update', update: ver } : 'add', autorename: false, mute: true, strict_conflict: !over }, text)).rev; },
  remove(path, ver) { return this.call('rpc', 'files/delete_v2', { path: '/' + path, ...(ver ? { parent_rev: ver } : {}) }); },
});
const dbx = dbxClient(() => cfg.dbx);
function errText(e, onDbx = isDbx()) {
  if (!(e instanceof ApiError)) return String((e && e.message) || e);
  const who = onDbx ? 'Dropbox' : 'GitHub';
  if (e.status === 0) return 'Nessuna connessione a ' + who;
  if (e.status === 401) return onDbx ? "L'accesso a Dropbox non è più valido: collegalo di nuovo" : 'Il token non è valido o è scaduto';
  if (e.status === 403) return 'Accesso negato: controlla i permessi del token';
  if (e.status === 404) return 'Repository non trovato: controlla il nome e i permessi del token';
  return who + ': ' + e.message;
}
const net = { online: true, running: false, again: false, lastErr: null, loaded: false, stale: false }; // loaded: the main service has answered in full at least once; stale: back from the background, not synced since
let syncTimer = null;
const pending = () => [...files.values()].filter(r => r.dirty).length;
function scheduleSync(ms) { clearTimeout(syncTimer); if (synced()) syncTimer = setTimeout(syncNow, ms); else scheduleMirror(Math.max(ms, 3000)); }
async function syncNow() {
  clearTimeout(syncTimer);
  if (!synced()) return;
  if (net.running) { net.again = true; return; }
  net.running = true; showNet();
  try {
    let k = 0; do { net.again = false; await syncOnce(); } while (net.again && ++k < 4);
    net.online = true; net.lastErr = null; if (!net.loaded || push.later) schedulePush(300); net.loaded = true; net.stale = false; push.later = false; scheduleMirror(800);
  } catch (e) {
    net.online = !(e instanceof ApiError && e.status === 0);
    if (net.online) { const m = errText(e); if (m !== net.lastErr) { net.lastErr = m; console.error(e); toast(m, true); } }
  } finally {
    net.running = false; const soon = net.again; net.again = false; showNet();
    scheduleSync(soon ? 1000 : net.online ? (pending() ? 5000 : 60000) : 20000);
  }
}
async function syncOnce() {
  const api = isDbx() ? dbx : gh, remote = new Map([...await api.list()].filter(([p]) => isCalFile(p) || p === SETTINGS || p === SNOOZE || DEV.test(p)));
  let changed = false;
  for (const [path, sha] of remote) {
    if ((files.get(path) || {}).sha === sha) continue;
    const theirs = await api.read(path, sha), r = files.get(path); // read again: it may have changed while downloading
    if (!r || !r.dirty || r.deleted) { const n = { path, text: theirs, sha, dirty: false, deleted: false }; files.set(path, n); load(path, theirs); persist(n); changed = true; continue; }
    if (path === SETTINGS) { let o = {}; try { o = JSON.parse(theirs); } catch {} if ((o.updated || 0) > prefs.updated) { r.text = theirs; r.dirty = false; load(path, theirs); } }
    else if (path === SNOOZE) { r.text = snoozeText(joinSnoozes(snoozes, readSnoozes(theirs))); load(path, r.text); r.dirty = r.text !== theirs; }
    else if (isCalFile(path)) {
      let other = null; try { other = parseCal(theirs, path); } catch {}
      if (other) { const m = mergeCal(cals.get(path.slice(10, -5)), other); cals.set(m.id, m); r.text = calText(m); r.dirty = r.text !== theirs; }
    }
    r.sha = sha; persist(r); changed = true;
  }
  for (const r of [...files.values()]) {
    if (remote.has(r.path) || !r.sha) continue;
    if (r.deleted || !r.dirty) { dropFile(r.path); unload(r.path); changed = true; } // deleted on another device
    else r.sha = null; // deleted there but changed here: it goes back
  }
  if (changed) { dataChanged(true); refresh(); }
  for (const r of [...files.values()].filter(x => x.dirty).sort((a, b) => a.deleted - b.deleted)) {
    try {
      if (r.deleted) { if (r.sha) await api.remove(r.path, r.sha); if (r.deleted) dropFile(r.path); continue; }
      const text = r.text; r.sha = await api.write(r.path, text, r.sha); if (r.text === text) r.dirty = false; persist(r);
    } catch (e) {
      if (e.status === 409 || e.status === 422) { net.again = true; continue; }
      if (e.status === 404 && r.deleted) { dropFile(r.path); continue; }
      throw e;
    }
  }
}
// the files of this device go to a service that has just been connected (or stay here after disconnecting)
function detachFiles() { cfg.branch = null; net.loaded = false; net.lastErr = null; net.online = true; for (const r of [...files.values()]) { if (r.deleted) dropFile(r.path); else { r.sha = null; r.dirty = true; persist(r); } } }
/* =================== backup copy: a second service that only receives =================== */
// cfg.mirror (this device only): { kind: 'dropbox', refresh, email } or { kind: 'github', repo, token }
const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
// the fingerprint each service reports, worked out here, so unchanged files are never sent again
async function gitHash(text) {
  const b = new TextEncoder().encode(text), h = new TextEncoder().encode(`blob ${b.length}\0`), all = new Uint8Array(h.length + b.length);
  all.set(h); all.set(b, h.length); return hexOf(await crypto.subtle.digest('SHA-1', all));
}
async function dbxHash(text) {
  const b = new TextEncoder().encode(text), n = Math.ceil(b.length / 4194304), cat = new Uint8Array(n * 32);
  for (let i = 0; i < n; i++) cat.set(new Uint8Array(await crypto.subtle.digest('SHA-256', b.subarray(i * 4194304, (i + 1) * 4194304))), i * 32);
  return hexOf(await crypto.subtle.digest('SHA-256', cat));
}
const mirror = { api: null, m: null, running: false, again: false, timer: null, sig: null, at: LS.get('mirrorAt', 0), err: null };
function mirrorApi() {
  const m = cfg.mirror; if (!m) return null;
  if (mirror.m !== m) { mirror.m = m; mirror.api = m.kind === 'github' ? ghClient(() => m) : dbxClient(() => m); }
  return mirror.api;
}
function scheduleMirror(ms) { if (!cfg.mirror) return; clearTimeout(mirror.timer); mirror.timer = setTimeout(mirrorNow, ms); }
async function mirrorNow() {
  clearTimeout(mirror.timer);
  const api = mirrorApi(), m = cfg.mirror, onDbx = m && m.kind === 'dropbox';
  if (!api || (synced() && !net.loaded)) return;
  if (mirror.running) { mirror.again = true; return; }
  mirror.running = true; showMirror();
  let k = 0;
  try { do { mirror.again = false; await mirrorOnce(api, m, onDbx); } while (mirror.again && cfg.mirror === m && ++k < 4); mirror.err = null; }
  catch (e) {
    if (cfg.mirror === m) {
      const off = e instanceof ApiError && e.status === 0, msg = off ? null : 'Copia di sicurezza: ' + errText(e, onDbx);
      if (msg && msg !== mirror.err) { console.error(e); toast(msg, true); }
      mirror.err = msg; scheduleMirror(off ? 30000 : 120000);
    }
  } finally { mirror.running = false; showMirror(); }
}
async function mirrorOnce(api, m, onDbx) {
  // only what the main service has already confirmed (or, without one, what is on this device): never changes on their way
  const mine = [...files.values()].filter(r => !r.deleted && !DEV.test(r.path) && r.path !== SNOOZE && (!synced() || !r.dirty)).map(r => ({ path: r.path, text: r.text }));
  if (!mine.some(r => isCalFile(r.path))) return; // nothing here: never empty a copy
  const sig = mine.map(r => r.path + '\0' + r.text).sort().join('\x01');
  if (sig === mirror.sig && Date.now() - mirror.at < 300000) return;
  const theirs = await api.list(true), same = onDbx ? dbxHash : gitHash;
  for (const r of mine) {
    const have = theirs.get(r.path);
    if (have && have === await same(r.text)) continue;
    if (cfg.mirror !== m) return;
    try { await api.write(r.path, r.text, onDbx ? null : have, true); } catch (e) { if (e.status === 409 || e.status === 422) { mirror.again = true; continue; } throw e; }
  }
  const ours = [...theirs.keys()].filter(p => isCalFile(p) || p === SETTINGS), gone = ours.filter(p => !files.has(p));
  if (gone.length <= Math.max(3, ours.length / 2)) for (const p of gone) {
    if (cfg.mirror !== m) return;
    try { await api.remove(p, onDbx ? null : theirs.get(p)); } catch (e) { if (e.status !== 404 && e.status !== 409) throw e; }
  }
  if (cfg.mirror !== m || mirror.again) return;
  mirror.sig = sig; mirror.at = Date.now(); LS.set('mirrorAt', mirror.at);
}
function resetMirror() { clearTimeout(mirror.timer); Object.assign(mirror, { api: null, m: null, sig: null, err: null, at: 0 }); LS.del('mirrorAt'); }
function startMirror(m) { resetMirror(); cfg.mirror = m; LS.set('mirror', m); toast('Copia di sicurezza avviata su ' + (m.kind === 'github' ? 'GitHub' : 'Dropbox')); showMirror(); if (synced() && !net.loaded) syncNow(); else mirrorNow(); }
const revoke = d => { if (d && d.access) fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + d.access } }).catch(() => {}); };
function stopMirror(quiet = false) {
  if (!cfg.mirror) return;
  if (cfg.mirror.kind === 'dropbox') revoke(mirror.api);
  cfg.mirror = null; LS.del('mirror'); resetMirror();
  if (!quiet) toast('Copia interrotta. I file già copiati restano dove sono.');
  showMirror();
}
if (tabs) tabs.onmessage = async e => {
  const r = ((await store.all().catch(() => null)) || []).find(x => x.path === e.data);
  if (r) { files.set(r.path, r); if (!r.deleted) load(r.path, r.text); else unload(r.path); if (r.dirty && e.data === SNOOZE) scheduleSync(500); } else { files.delete(e.data); unload(e.data); }
  dataChanged(); refresh();
};
