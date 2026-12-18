/* =================== notifications with the app closed =================== */
// Every device that wants them has a file in the synced data (its delivery address and keys), so whichever device
// changes an event can prepare the messages for all of them: an event written on the computer reaches a closed phone.
const HORIZON = 365, MAX_JOBS = 400;
const own = () => LS.get('push', null); // this device: { id, secret }
const canPush = () => !!(PUSH_URL && !trial() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
const push = { running: false, again: false, timer: null, err: null, sent: new Map(), later: false };
async function svc(method, path, secret, body) {
  let r; try { r = await fetch(PUSH_URL + path, { method, cache: 'no-store', headers: { ...(secret ? { Authorization: 'Bearer ' + secret } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); } catch { throw new ApiError(0, ''); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, d.error || String(r.status));
  return d;
}
/* ---------- what each device must receive ---------- */
function upcoming() {
  const now = Date.now(), end = at(today() + HORIZON, '00:00'), out = []; let more = false;
  for (const c of calendars()) if (!c.muted) for (const e of c.events.values()) {
    for (const f of firesBetween(e, now, end)) out.push({ ts: f.ts, t: titleOf(e).slice(0, 120), b: firedWords(f, e), g: `${e.id}-${f.ts}`.slice(-120), d: { view: 'event', cal: c.id, id: e.id, day: f.day, time: e.time, from: 'day' } });
    if (e.rrule && !more && firesBetween(e, end, end + 370 * DAY).length) more = true;
  }
  for (const s of liveSnoozes()) if (s.ts > now && s.ts < end) out.push(snoozeJob(s));
  out.sort((a, b) => a.ts - b.ts);
  if (out.length > MAX_JOBS) { out.length = MAX_JOBS; more = true; }
  // repetitions go on after the last message prepared: say so, rather than falling silent
  if (more && out.length) out.push({ ts: out[out.length - 1].ts + 6e4, t: 'Apri il Calendario', b: 'Serve per continuare a ricevere le notifiche degli eventi che si ripetono.', g: 'rinnovo', d: { view: 'month' } });
  return out;
}
function liveSnoozes() { // only while the event is still there, on that day, with its notifications on
  return [...snoozes.values()].filter(s => { const c = cals.get(s.cal), e = c && !c.muted && c.events.get(s.id); return s.ts && e && e.notify && expand(e, s.day, s.day).length; });
}
function snoozeJob(s) { const e = cals.get(s.cal).events.get(s.id); return { ts: s.ts, t: titleOf(e).slice(0, 120), b: firedWords(s, e), g: `${s.id}-r-${s.ts}`.slice(-120), d: { view: 'event', cal: s.cal, id: s.id, day: s.day, time: e.time, from: 'day' } }; }
const jobKey = async (dev, j) => (await sha(dev.secret + j.ts + j.t + '\0' + j.b + '\0' + JSON.stringify(j.d))).slice(0, 24);
const jobFor = async (dev, j, k) => [k || await jobKey(dev, j), j.ts, b64url(await seal(dev, JSON.stringify({ t: j.t, b: j.b, g: j.g, d: j.d })))];
// to every device at once, without waiting for the sync: the phone is often closed right after choosing
async function sendSnooze(s, before, old) {
  const r = await Promise.allSettled([...devs.values()].map(async dev => svc('POST', '/d/' + dev.id, dev.secret, { add: s.ts ? [await jobFor(dev, snoozeJob(s))] : [], del: [...(before ? [await jobKey(dev, before)] : []), ...(old ? [await quickKey(dev, s.cal, s.id, old.u)] : [])] })));
  return r.some(x => x.status === 'fulfilled');
}
async function feed(dev, list) {
  const want = new Map();
  for (const j of list) want.set(await jobKey(dev, j), j);
  const sig = [...want.keys()].join(), last = push.sent.get(dev.id);
  if (last && last.sig === sig && Date.now() - last.at < 36e5) return;
  const have = new Set((await svc('GET', '/d/' + dev.id, dev.secret)).keys), add = [...want].filter(([k]) => !have.has(k));
  const keep = new Set(), quick = [...have].filter(k => k.startsWith('sw-')); // put off from a notification on a device that has not told us yet
  if (quick.length) {
    const told = new Map(); for (const x of snoozes.values()) told.set(x.cal + '|' + x.id, Math.max(x.u, told.get(x.cal + '|' + x.id) || 0));
    for (const c of calendars()) if (!c.muted) for (const e of c.events.values()) {
      const name = (await quickKey(dev, c.id, e.id, 0)).slice(0, -1); for (const k of quick) if (k.startsWith(name) && parseInt(k.slice(name.length), 36) > (told.get(c.id + '|' + e.id) || 0)) keep.add(k);
    }
  }
  const del = [...have].filter(k => !want.has(k) && !k.startsWith('prova-') && !keep.has(k));
  for (let i = 0; i < add.length || (i === 0 && del.length); i += 50) {
    const part = []; for (const [k, j] of add.slice(i, i + 50)) part.push(await jobFor(dev, j, k));
    await svc('POST', '/d/' + dev.id, dev.secret, { add: part, del: i === 0 ? del : [] });
  }
  push.sent.set(dev.id, { sig, at: Date.now() });
}
// whoever makes a change sends it at once; a device that has only received one waits for the next sync to be over, because
// what it has just learnt may already be out of date, and sending it would undo what the other one sent
function schedulePush(ms = 1500, mine = true) {
  if (!PUSH_URL || trial() || !devs.size || (!mine && push.timer)) return;
  clearTimeout(push.timer); push.mine = mine; push.timer = setTimeout(feedAll, ms);
}
async function feedAll() {
  clearTimeout(push.timer); push.timer = null;
  if (!PUSH_URL || trial()) return;
  // only after a sync, so as not to send an old picture: it would take away what another device has just sent, from every device.
  // Back from the background (a phone, hours later) the data are old until the sync is over: what is asked meanwhile waits for it
  if (synced() && (!net.loaded || net.stale)) { if (net.loaded) push.later = true; return; }
  if (push.running) { push.again = true; return; }
  push.running = true;
  try {
    let k = 0; do {
      push.again = false;
      if (own()) await checkOwn();
      const list = upcoming();
      for (const dev of [...devs.values()]) {
        try { await feed(dev, list); } catch (e) {
          if (e.status !== 404 && e.status !== 403) throw e;
          push.sent.delete(dev.id);
          if (own() && own().id === dev.id) { await newIdentity(); push.again = true; } else removeFile(devPath(dev.id)); // that device no longer receives
        }
      }
    } while (push.again && ++k < 3);
    push.err = null;
  } catch (e) { push.err = e instanceof ApiError ? (e.status === 0 ? 'Servizio notifiche non raggiungibile: riprovo tra poco.' : 'Servizio notifiche: errore ' + e.message) : String((e && e.message) || e); console.error('push', e); push.timer = setTimeout(feedAll, 60000); }
  finally { push.running = false; showPush(); }
}
/* ---------- this device ---------- */
const deviceName = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || (/Mac/.test(u) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'PC Windows' : /Linux/.test(u) ? 'PC Linux' : 'Dispositivo'; };
async function subscription() {
  const reg = await navigator.serviceWorker.ready, { key } = await svc('GET', '/key');
  let s = await reg.pushManager.getSubscription();
  const k = s && s.options && s.options.applicationServerKey;
  if (s && k && b64url(new Uint8Array(k)) !== key) { await s.unsubscribe(); s = null; }
  return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(key) });
}
async function enroll(me, s) {
  const j = s.toJSON(), old = devs.get(me.id);
  if (old && old.endpoint === j.endpoint && old.auth === j.keys.auth) return;
  await svc('PUT', '/d/' + me.id, me.secret, { endpoint: j.endpoint });
  const d = { id: me.id, secret: me.secret, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, name: (old && old.name) || deviceName(), updated: Date.now() };
  // new keys: the messages closed with the old ones can no longer be read
  if (old) { const have = (await svc('GET', '/d/' + me.id, me.secret)).keys; if (have.length) await svc('POST', '/d/' + me.id, me.secret, { del: have }); push.sent.delete(me.id); }
  devs.set(d.id, d); writeFile(devPath(d.id), JSON.stringify(d, null, 1) + '\n');
}
const wasRemoved = id => { const r = files.get(devPath(id)); try { return !!(r && !r.deleted && JSON.parse(r.text).removed); } catch { return false; } };
async function checkOwn() {
  if (wasRemoved(own().id)) { LS.set('pushNo', true); const path = devPath(own().id); await pushOff(); removeFile(path); return; } // taken off the list from another device
  if (Notification.permission !== 'granted') return pushOff();
  await enroll(own(), await subscription());
}
const token = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function newIdentity() { // a fresh name for this device; the old one, if any, stops receiving
  const old = own(); if (old) { svc('DELETE', '/d/' + old.id, old.secret).catch(() => {}); if (devs.has(old.id)) removeFile(devPath(old.id)); push.sent.delete(old.id); }
  const me = { id: token(16), secret: token(32) }; LS.set('push', me);
  await enroll(me, await subscription());
}
// On by default: only an explicit choice (cal.pushNo) leaves them off. The permission, though, can only come from a tap,
// so the first time the app asks; where it has been given already, they start by themselves.
async function pushDefault() {
  if (!canPush() || own() || LS.get('pushNo', false) || $('.scrim:not(.closing)')) return;
  if (Notification.permission === 'granted') { try { await newIdentity(); feedAll(); } catch (e) { LS.del('push'); console.error('push', e); } return showPush(); }
  if (Notification.permission !== 'default') return;
  const v = await ask({ title: 'Attiva le notifiche', text: 'Così gli avvisi dei tuoi eventi arrivano su questo dispositivo anche con l’app chiusa. Ora verrà chiesto il permesso: scegli «Consenti».',
    buttons: [{ label: 'Non su questo dispositivo', value: 'no' }, { label: 'Continua', value: 'ok', primary: true, check: () => { pushOn().then(showPush); return true; } }] }); // asked inside the tap, as the iPhone requires
  if (v === 'no') LS.set('pushNo', true);
}
async function pushOn() {
  let p = 'denied'; try { p = await Notification.requestPermission(); } catch {}
  if (p !== 'granted') { toast('Il permesso per le notifiche è stato negato: puoi cambiarlo nelle impostazioni del telefono o del browser', true); return; }
  LS.del('pushNo');
  try { await newIdentity(); toast('Notifiche attive su questo dispositivo'); feedAll(); }
  catch (e) { LS.del('push'); console.error(e); toast('Non riesco ad attivare le notifiche: ' + (e instanceof ApiError ? (e.status ? 'errore del servizio (' + e.message + ')' : 'servizio non raggiungibile') : (e && e.message) || e), true); }
}
async function pushOff() {
  const me = own(); LS.del('push'); if (!me) return;
  if (devs.has(me.id)) removeFile(devPath(me.id));
  await svc('DELETE', '/d/' + me.id, me.secret).catch(() => {});
  try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await s.unsubscribe(); } catch {}
}
async function forgetDevice(d) {
  if (!await ask({ title: `Togliere “${d.name}”?`, text: 'Non riceverà più le notifiche, finché non le riattivi da quel dispositivo.', buttons: [CANCEL, { label: 'Togli', value: 'ok', danger: true }] })) return;
  svc('DELETE', '/d/' + d.id, d.secret).catch(() => {}); devs.delete(d.id); push.sent.delete(d.id);
  writeFile(devPath(d.id), JSON.stringify({ id: d.id, removed: true }) + '\n'); showPush(); // a note for that device, which would otherwise sign up again
}
async function pushTest() {
  const me = own(), d = me && devs.get(me.id), n = new Date(), body = `Inviata alle ${p2(n.getHours())}:${p2(n.getMinutes())}`;
  if (!d) return notify({ ts: Date.now(), day: today(), c: '', e: { id: 'prova', title: 'Prova di notifica', time: p2(n.getHours()) + ':' + p2(n.getMinutes()) } });
  try { await svc('POST', '/d/' + d.id, d.secret, { add: [['prova-' + token(9), Date.now() + 10000, b64url(await seal(d, JSON.stringify({ t: 'Prova di notifica', b: body, g: 'prova', d: { view: 'month' } })))]] }); toast('Arriva tra 10 secondi: puoi chiudere l’app'); }
  catch (e) { toast('La prova non è partita: ' + (e.status ? e.message : 'servizio non raggiungibile'), true); }
}
// changing or leaving the service that syncs: the other devices are not of this group any more
async function leaveGroup() {
  for (const d of [...devs.values()]) if (!own() || d.id !== own().id) { devs.delete(d.id); dropFile(devPath(d.id)); }
  if (own() && PUSH_URL) { const o = own(); devs.delete(o.id); dropFile(devPath(o.id)); await newIdentity().catch(e => { console.error(e); }); schedulePush(300); }
}
function pushGroup() {
  const g = el('div', { class: 'group', id: 'pushGroup' }, el('h3', {}, 'Notifiche')), hint = t => g.append(el('p', { class: 'hint' }, t)), on = !!own();
  if (!PUSH_URL || trial()) g.append(el('div', { class: 'warn' }, 'Versione di prova: le notifiche arrivano solo mentre l’app è aperta. Per riceverle anche con l’app chiusa manca ancora il collegamento a Cloudflare.'));
  else if (canPush() && !on && Notification.permission === 'denied') hint('Le notifiche sono bloccate per questa app. Consentile dalle impostazioni del telefono o del browser, poi riapri l’app.');
  else if (!canPush()) hint(apple && !homeApp() ? 'Su iPhone e iPad le notifiche funzionano solo dall’app aggiunta alla schermata Home: tocca Condividi, poi «Aggiungi alla schermata Home», e attivale da lì.' : 'Questo browser non può ricevere notifiche con l’app chiusa.');
  else {
    const sw = el('button', { type: 'button', class: 'switch', id: 'pushSw', role: 'checkbox', 'aria-checked': String(on), onclick: async () => { sw.disabled = true; if (own()) { LS.set('pushNo', true); await pushOff(); toast('Notifiche disattivate su questo dispositivo'); } else await pushOn(); showPush(); } }, el('span', {}, 'Ricevi le notifiche su questo dispositivo'), el('i'));
    g.append(sw); hint('Arrivano anche con l’app chiusa. Il contenuto è cifrato: il servizio che le invia vede solo l’orario.');
    if (push.err) g.append(el('div', { class: 'warn' }, push.err));
  }
  if (PUSH_URL && !trial() && devs.size) g.append(el('span', { class: 'lb' }, 'Dispositivi che le ricevono'), ...[...devs.values()].map(d => el('div', { class: 'cols' }, el('span', {}, d.name + (on && d.id === own().id ? ' (questo)' : '')), on && d.id === own().id ? null : el('button', { class: 'icon-btn fix', 'aria-label': 'Togli ' + d.name, title: 'Togli', onclick: () => forgetDevice(d) }, icon('x')))));
  if (on || !PUSH_URL || trial()) g.append(el('div', { class: 'row-btns' }, el('button', { id: 'testBell', onclick: pushTest }, 'Invia una prova')));
  return g;
}
function showPush() { const g = $('#pushGroup'); if (g) g.replaceWith(pushGroup()); }
