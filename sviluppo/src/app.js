/* =================== accent colour =================== */
function applyAccent() {
  const root = document.documentElement.style, hex = prefs.accent;
  if (!hex) { for (const k of ['--accent', '--accent-fg', '--sel']) root.removeProperty(k); return; }
  root.setProperty('--accent', hex); root.setProperty('--accent-fg', onColor(hex)); root.setProperty('--sel', `rgba(${hexRgb(hex).join(',')}, .16)`);
}
// ready-made colours, the user's own (shared by calendars and accent) and a free choice
function colorPicker(cur, pickFn, withDefault = false) {
  const box = el('div');
  const draw = () => {
    box.textContent = '';
    const sw = (hex, name) => el('button', { type: 'button', class: 'sw' + (hex === cur ? ' on' : ''), style: 'background:' + (hex || '#3584e4'), title: name, 'aria-label': name, 'aria-pressed': String(hex === cur), onclick: () => { cur = hex; pickFn(hex); draw(); } }, hex ? null : 'A');
    box.append(el('div', { class: 'swatches' }, withDefault ? sw(null, 'Predefinito') : null, COLORS.map(([n, h]) => sw(h, n))));
    if (prefs.colors.length) box.append(el('span', { class: 'lb' }, 'I tuoi colori'), el('div', { class: 'swatches' }, prefs.colors.map(h => el('div', { class: 'swwrap' }, sw(h, h),
      el('button', { type: 'button', class: 'x', 'aria-label': 'Togli questo colore', title: 'Togli questo colore', onclick: () => { savePrefs({ colors: prefs.colors.filter(x => x !== h) }); draw(); } }, '×')))));
    const inp = el('input', { type: 'color', value: cur || '#3584e4', 'aria-label': 'Colore personalizzato' });
    inp.addEventListener('change', () => { cur = inp.value.toLowerCase(); if (!COLORS.some(([, h]) => h === cur)) savePrefs({ colors: [...prefs.colors.filter(x => x !== cur), cur].slice(-20) }); pickFn(cur); draw(); });
    box.append(el('label', { class: 'custom' }, inp, 'Colore personalizzato'));
  };
  draw();
  return box;
}

/* =================== dialogs and menus =================== */
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const WIDE = matchMedia('(min-width: 860px) and (min-height: 521px), (min-width: 860px) and (pointer: fine)'), wide = () => WIDE.matches;
const closeScrim = s => { if (reduced() || s.classList.contains('closing')) return s.remove(); s.classList.add('closing'); setTimeout(() => s.remove(), wide() ? 140 : 130); };
const locked = () => document.documentElement.classList.contains('locked');
function ask({ title, text, body, buttons, stack = false, focus = true, overlock = false }) {
  return new Promise(resolve => {
    const was = document.activeElement, scrim = el('div', { class: 'scrim' + (overlock ? ' overlock' : '') });
    const close = v => { document.removeEventListener('keydown', key, true); closeScrim(scrim); if (was && was.isConnected) was.focus({ preventScroll: true }); resolve(v); };
    const key = e => {
      if (scrim !== $$('.scrim:not(.closing)').pop() || (locked() && !overlock)) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); const p = $('.btns .primary', scrim); if (p) p.click(); }
      if (e.key === 'Tab') { const f = $$('button,input,select,textarea', scrim).filter(x => !x.disabled && x.offsetParent); const a = f[0], z = f[f.length - 1]; if (e.shiftKey ? document.activeElement === a : document.activeElement === z) { e.preventDefault(); (e.shiftKey ? z : a).focus(); } }
    };
    scrim.append(el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, el('h2', {}, title), text ? el('p', {}, text) : null, body || null,
      el('div', { class: 'btns' + (stack ? ' stack' : '') }, buttons.map(b => el('button', { class: b.primary ? 'primary' : b.danger ? 'danger' : '', onclick: () => { if (b.check && !b.check()) return; close(b.value); } }, b.label)))));
    scrim.closeWith = close;
    scrim.addEventListener('click', e => { if (e.target === scrim) close(null); });
    document.addEventListener('keydown', key, true);
    document.body.append(scrim);
    const f = (focus && $('input[type=text]', scrim)) || $('.btns button', scrim); if (f) { f.focus(); if (f.select) f.select(); }
  });
}
const CANCEL = { label: 'Annulla', value: null };
function openMenu(anchor, items, pos = null) {
  const scrim = el('div', { class: 'scrim', style: 'background:transparent' }), menu = el('div', { class: 'menu', role: 'menu' });
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }, close = () => { document.removeEventListener('keydown', key, true); closeScrim(scrim); };
  for (const it of items) menu.append(it === '-' ? el('hr') : el('button', { class: it.danger ? 'danger' : '', role: 'menuitem', onclick: () => { close(); it.action(); } }, it.label));
  scrim.addEventListener('click', e => { if (e.target === scrim) close(); });
  scrim.addEventListener('contextmenu', e => { e.preventDefault(); close(); });
  document.addEventListener('keydown', key, true);
  scrim.append(menu); document.body.append(scrim);
  const rc = pos ? { left: pos.x, right: pos.x, top: pos.y, bottom: pos.y, width: 0 } : anchor.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  let left = pos ? rc.left : rc.right - w; if (left < 8) left = rc.left; left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = rc.bottom + 4; if (top + h > innerHeight - 8) top = Math.max(8, rc.top - h - 4);
  Object.assign(menu.style, { left: left + 'px', top: top + 'px', transformOrigin: `${rc.left + rc.width / 2 - left}px ${top >= rc.bottom ? 0 : h}px` });
  $('button', menu).focus({ preventScroll: true });
}

/* =================== navigation =================== */
const state = { view: 'month', y: 0, m: 0, cal: null, day: null, sel: null, picked: null, vtz: null }; // vtz: the zone the views look from, only for the eyes // sel: the day whose events are shown beside (or under) the month
// picked: the event last opened, lit in the lists
const PANE = { cals: '#sidebar', month: '#monthPane', list: '#listPane', event: '#eventPane' };
const DEPTH = { cals: 0, month: 1, list: 1, event: 3 };
const EASE = 'cubic-bezier(.32,.45,.25,1)';
let motion = false, slideDone = null;
function slide(out, into, axis, dir, clean = null) {
  if (slideDone) slideDone();
  const top = dir > 0 || axis === 'Y' ? into : out;
  out.classList.add('leaving'); top.classList.add('over');
  const o = { duration: wide() ? 290 : 410, easing: EASE, fill: 'both' }, full = `translate${axis}(100%)`, back = axis === 'X' ? 'translateX(-28%)' : 'translateY(-100%)', dark = axis === 'X' ? 'brightness(.92)' : 'none';
  const a = out.animate([{ transform: 'none', filter: 'none' }, { transform: dir > 0 ? back : full, filter: dir > 0 ? dark : 'none' }], o);
  const b = into.animate([{ transform: dir > 0 ? full : back, filter: dir > 0 ? 'none' : dark }, { transform: 'none', filter: 'none' }], o);
  const done = slideDone = () => { if (slideDone !== done) return; slideDone = null; a.cancel(); b.cancel(); out.classList.remove('leaving'); top.classList.remove('over'); if (clean) clean(); };
  b.onfinish = done;
}
function show(s) { // draws a view and slides it in
  const old = { ...state };
  if (s.view === 'cals' && wide()) s = { ...s, view: 'month' };
  if (s.view === 'day') { select(s.day); s = { view: 'month' }; } // a day is shown together with its month
  if (s.view === 'list' && s.cal !== ALL && !cals.has(s.cal)) s = { view: 'month' };
  const wasList = listCal; if (s.view === 'list') listCal = s.cal;
  if (s.view === 'event') { if (!openEvent(s)) s = { view: 'month' }; }
  const anim = motion && !reduced();
  let ghost = null;
  if (anim && wide() && old.view === 'list' && s.view === 'list' && old.cal !== s.cal) { ghost = $('#listPane').cloneNode(true); ghost.removeAttribute('id'); $$('[id]', ghost).forEach(x => x.removeAttribute('id')); $('#app').append(ghost); ghost.style.display = 'flex'; }
  if ((s.view === 'month' && old.view !== 'event') || s.view === 'cals' || (s.view === 'list' && s.cal !== wasList)) state.picked = null;
  state.view = s.view;
  if (s.cal) state.cal = s.cal;
  if (s.day != null) state.day = s.day;
  document.body.dataset.view = s.view;
  refresh(s.view === 'list' && (old.view !== 'event' || wasList !== s.cal));
  // from the top each time (a hidden pane ignores scrolling, so only now)
  if (s.view === 'event') $('#evBody').scrollTop = 0;
  if (old.view === 'event' && PANE[s.view]) { const r = $(PANE[s.view] + ' .ev.on'); if (r) r.scrollIntoView({ block: 'nearest' }); } // it may have moved
  if (!anim) return;
  if (ghost) return slide(ghost, $('#listPane'), 'Y', listIndex(s.cal) > listIndex(old.cal) ? 1 : -1, () => ghost.remove());
  if (old.view === s.view) return;
  const from = $(PANE[old.view]), to = $(PANE[s.view]);
  if (DEPTH[old.view] === DEPTH[s.view]) { if (wide()) slide(from, to, 'Y', s.view === 'list' ? 1 : -1); return; }
  slide(from, to, 'X', DEPTH[s.view] > DEPTH[old.view] ? 1 : -1);
}
const listIndex = id => calendars().findIndex(c => c.id === id); // «all the events» (-1) comes before every calendar
async function go(s, replace = false) {
  if (!await mayLeave()) return;
  const cur = history.state && history.state.view ? history.state : null;
  const up = !replace && cur ? true : replace && cur ? cur.up : false;
  try { history[replace ? 'replaceState' : 'pushState']({ ...s, up }, ''); } catch {}
  show(s);
}
async function back() {
  if (!await mayLeave()) return;
  draft = null;
  if (history.state && history.state.up) history.back();
  else go({ view: state.view === 'event' && state.day != null ? 'day' : state.view === 'month' || state.view === 'list' ? 'cals' : 'month', day: state.day }, true);
}
let popping = false;
addEventListener('popstate', async e => {
  const s = e.state && e.state.view ? e.state : { view: 'month' };
  $$('.scrim:not(.closing)').forEach(x => x.closeWith ? x.closeWith(null) : closeScrim(x));
  if (draft && draftChanged() && !popping) { // the Back gesture on an event with changes: stay here and ask first
    const here = { ...draft.at, up: true }; history.pushState(here, '');
    if (await mayLeave()) { draft = null; history.back(); }
    return;
  }
  show(s);
});
$$('[data-back]').forEach(b => b.addEventListener('click', back));
$('#toCals').addEventListener('click', back);

/* =================== what each day holds =================== */
const occCache = new Map(); // "from-to" → Map(day → [{ c, e, day }])
let rev = 0;
function dataChanged(received = false) { occCache.clear(); rev++; fireCache = null; if (received) schedulePush(90000, false); else schedulePush(); }
/* ---------- time zones ---------- */
// the views can look from another zone: only what is shown moves, never the events. Back to the events' zone when the app is opened again
const viewTz = () => state.vtz || evZone();
// the zones are named by their city: in Italian where it has its own name, so that «Londra» finds London
const IT_CITY = { Rome: 'Roma', London: 'Londra', Paris: 'Parigi', Berlin: 'Berlino', Lisbon: 'Lisbona', Athens: 'Atene', Moscow: 'Mosca', Warsaw: 'Varsavia', Prague: 'Praga', Brussels: 'Bruxelles', Copenhagen: 'Copenaghen', Stockholm: 'Stoccolma', Zurich: 'Zurigo', Dublin: 'Dublino', Belgrade: 'Belgrado', Bucharest: 'Bucarest', Kyiv: 'Kiev', Kiev: 'Kiev', Vatican: 'Vaticano', 'San Marino': 'San Marino', Luxembourg: 'Lussemburgo', Monaco: 'Monaco (Principato)', Cairo: 'Il Cairo', Jerusalem: 'Gerusalemme', Algiers: 'Algeri', Tunis: 'Tunisi', Tripoli: 'Tripoli', Beirut: 'Beirut', Damascus: 'Damasco', Tehran: 'Teheran', Riyadh: 'Riad', Kolkata: 'Calcutta (India)', Seoul: 'Seul', Shanghai: 'Shanghai (Cina)', Jakarta: 'Giacarta', Mexico_City: 'Città del Messico', Sao_Paulo: 'San Paolo', Bogota: 'Bogotà', Havana: "L'Avana", Reykjavik: 'Reykjavík', Azores: 'Azzorre', Canary: 'Canarie', Madeira: 'Madera', Ljubljana: 'Lubiana', Zagreb: 'Zagabria', Tirane: 'Tirana', Chisinau: 'Chișinău', Gibraltar: 'Gibilterra', Malta: 'Malta', Yerevan: 'Erevan', Muscat: 'Mascate', Kuwait: 'Kuwait', Qatar: 'Qatar', Baghdad: 'Baghdad', Kabul: 'Kabul', Ho_Chi_Minh: 'Ho Chi Minh', Addis_Ababa: 'Addis Abeba', Khartoum: 'Khartum', Asuncion: 'Asunción', Martinique: 'Martinica', Guadeloupe: 'Guadalupa', Jamaica: 'Giamaica', Puerto_Rico: 'Porto Rico', Bermuda: 'Bermude', Cape_Verde: 'Capo Verde', Faroe: 'Fær Øer', Fiji: 'Figi', Maldives: 'Maldive', Reunion: 'Riunione', Mauritius: 'Mauritius', Easter: 'Isola di Pasqua', Galapagos: 'Galápagos', Kaliningrad: 'Kaliningrad', Samara: 'Samara', Vladivostok: 'Vladivostok', Tokyo: 'Tokyo', UTC: 'UTC' };
const IT_AREA = { Europe: 'Europa', America: 'America', Asia: 'Asia', Africa: 'Africa', Australia: 'Australia', Pacific: 'Pacifico', Atlantic: 'Atlantico', Indian: 'Oceano Indiano', Antarctica: 'Antartide', Arctic: 'Artico', Etc: '' };
const cityIt = tz => { const k = (tz || DEV_TZ).split('/').pop(); return IT_CITY[k] || cityOf(tz); };
const zoneLabel = (tz, what) => `${cityIt(tz)} · ${offsetOf(tz)}${what ? ' (' + what + ')' : ''}`;
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_/]/g, ' ');
let zoneIndex = null;
function zones() { // every zone, with what to find it by: its city (both names), its area, the Italian name of its time and the offset
  if (zoneIndex) return zoneIndex;
  zoneIndex = allZones().map(z => {
    const city = cityIt(z), a0 = z.includes('/') ? z.split('/')[0] : '', area = a0 in IT_AREA ? IT_AREA[a0] : a0.replace(/_/g, ' ');
    let gen = ''; try { gen = new Intl.DateTimeFormat('it-IT', { timeZone: z, timeZoneName: 'longGeneric' }).formatToParts(Date.now()).find(x => x.type === 'timeZoneName').value; } catch {}
    return { z, label: city + (area && area !== city ? ' · ' + area : ''), off: offsetOf(z), key: fold(`${z} ${city} ${area} ${cityOf(z)} ${gen} ${offsetOf(z)}`) };
  }).sort((a, b) => collator.compare(a.label, b.label));
  return zoneIndex;
}
// a list that narrows while typing: resolves with the zone chosen, '' for the device's, null if left alone
async function pickZone(title, cur, first) {
  const input = el('input', { type: 'text', id: 'tzSearch', placeholder: 'Cerca una città o un fuso', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Cerca un fuso orario' });
  const list = el('div', { class: 'zlist', role: 'listbox', 'aria-label': title });
  const row = (z, label, off) => el('button', { type: 'button', role: 'option', class: z === cur ? 'on' : '', 'aria-selected': String(z === cur), onclick: () => list.closest('.scrim').closeWith({ z }) }, el('span', {}, label), el('small', {}, off));
  const draw = () => {
    const q = fold(input.value).trim(), words = q.split(/\s+/).filter(Boolean);
    // the cities whose name starts with what was typed come first, then those with a word that starts so, then the rest
    const rank = x => { const n = fold(x.label); return n.startsWith(q) ? 0 : (' ' + x.key).includes(' ' + words[0]) ? 1 : 2; };
    const hits = zones().filter(x => words.every(w => x.key.includes(w))).map(x => [rank(x), x]).sort((a, b) => a[0] - b[0]).map(r => r[1]);
    list.replaceChildren(...(q ? [] : [...first.map(f => row(f.z, f.label, f.off)), el('hr')]), ...hits.map(x => row(x.z, x.label, x.off)), ...(hits.length ? [] : [el('p', { class: 'hint' }, 'Nessun fuso trovato')]));
    list.scrollTop = 0;
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = $('button', list); if (b) { e.preventDefault(); b.click(); } } });
  draw();
  const r = await ask({ title, body: el('div', { class: 'zpick' }, input, list), buttons: [CANCEL] });
  return r && typeof r.z === 'string' ? r.z : null;
}
let tzSig = '';
function drawTzPicks() {
  const sig = evZone() + '|' + viewTz();
  if (sig === tzSig) return; tzSig = sig;
  for (const l of $$('.tzpick')) {
    l.querySelector('b').textContent = cityIt(viewTz()); l.querySelector('i').textContent = offsetOf(viewTz()); l.classList.toggle('on', !!state.vtz);
    l.title = 'Fuso orario della vista: ' + zoneLabel(viewTz());
  }
}
for (const b of $$('.tzpick')) b.addEventListener('click', async () => { const z = await pickZone('Fuso orario della vista', viewTz(), [{ z: evZone(), label: cityIt(evZone()) + ' (quello degli eventi)', off: offsetOf(evZone()) }]); if (z == null) return; state.vtz = z && z !== evZone() ? z : null; refresh(); });
function eventsBetween(a, b) {
  const V = viewTz(), key = a + '-' + b + '-' + V + '-' + evZone();
  if (occCache.has(key)) return occCache.get(key);
  const map = new Map();
  // each occurrence keeps its own day (to open it) and is placed on the day and at the time the view's zone gives it
  const moves = V !== evZone();
  for (const c of calendars()) if (!c.hidden) for (const e of c.events.values()) {
    const m = moves && e.time;
    for (const d of expand(e, m ? a - 1 : a, m ? b + 1 : b)) {
      const s = m ? seen(e, d, V) : { day: d, time: e.time };
      if (s.day < a || s.day > b) continue;
      if (!map.has(s.day)) map.set(s.day, []); map.get(s.day).push({ c, e, day: d, time: s.time });
    }
  }
  for (const l of map.values()) l.sort((x, y) => (x.time || '').localeCompare(y.time || '') || x.c.order - y.c.order || collator.compare(x.e.title, y.e.title));
  if (occCache.size > 30) occCache.clear();
  occCache.set(key, map);
  return map;
}
const titleOf = e => e.title || 'Senza nome';
function refresh(scroll = false) {
  drawTzPicks(); renderCals(); showNet();
  if (state.view === 'list' && state.cal !== ALL && !cals.has(state.cal)) { state.view = 'month'; document.body.dataset.view = 'month'; }
  if (state.view === 'month' || state.view === 'cals') renderMonth();
  if (state.view === 'list') renderList(scroll);
  if (state.view === 'event' && draft && draft.look) draft.look();
}
function showNet() {
  const n = pending(), txt = synced() && !net.online ? 'Offline' + (n ? ` · ${n} in attesa` : '') : '';
  $$('.net').forEach(b => { b.textContent = txt; b.classList.toggle('hidden', !txt); });
  $('#syncBtn').classList.toggle('hidden', !synced()); $('#syncBtn').classList.toggle('spin', net.running);
}

/* =================== calendars (sidebar) =================== */
const ALL = '*'; // the list of every event, of all the calendars shown
let calSig = '', listCal = null; // listCal: the list on screen, or the one an event was opened from
function renderCals() {
  const sig = rev + state.view + state.cal + listCal + wide();
  if (sig === calSig) return; calSig = sig;
  const box = $('#calList'), top = box.scrollTop; box.textContent = '';
  const main = wide() ? ['month', 'event'].includes(state.view) && !fromList() : false;
  box.append(el('div', { class: 'row plain' + (main ? ' on' : '') }, el('button', { class: 'name', id: 'goMonth', onclick: () => go({ view: 'month' }) }, icon('month'), el('span', {}, 'Mese'))),
    el('div', { class: 'row plain' + (wide() && listCal === ALL && (state.view === 'list' || fromList()) ? ' on' : '') }, el('button', { class: 'name', id: 'goAll', onclick: () => go({ view: 'list', cal: ALL }) }, icon('list'), el('span', {}, 'Eventi'))), el('div', { class: 'sep' }));
  for (const c of calendars()) {
    const row = el('div', { class: 'row' + (c.hidden ? ' off' : '') + (wide() && c.id === listCal && (state.view === 'list' || fromList()) ? ' on' : ''), style: tint(c.color), 'data-cal': c.id },
      el('button', { class: 'tick', role: 'checkbox', 'aria-checked': String(!c.hidden), 'aria-label': `Mostra ${c.name}`, title: c.hidden ? 'Mostra' : 'Nascondi', onclick: () => toggleHidden(c.id) }, el('span', { class: 'box' }, icon('check'))),
      el('button', { class: 'name', onclick: () => go({ view: 'list', cal: c.id }) }, el('span', {}, c.name)),
      el('button', { class: 'bell', 'aria-pressed': String(!c.muted), 'aria-label': `Notifiche di ${c.name}: ${c.muted ? 'disattivate' : 'attive'}`, title: c.muted ? 'Attiva le notifiche' : 'Disattiva le notifiche', onclick: () => { const on = cals.get(c.id).muted; saveMeta(cals.get(c.id), { muted: !on }); refresh(); toast(`${c.name}: notifiche ${on ? 'attive' : 'disattivate'}`); } }, icon('bell')));
    row.addEventListener('contextmenu', e => { e.preventDefault(); if (!matchMedia('(pointer: coarse)').matches) openMenu(row, calMenu(c.id), { x: e.clientX, y: e.clientY }); });
    box.append(row);
  }
  box.append(el('button', { class: 'add', onclick: createCal }, icon('plus'), 'Nuovo calendario'));
  box.scrollTop = top;
}
const fromList = () => (state.view === 'event' && draft && draft.from === 'list');
async function toggleHidden(id) {
  const c = cals.get(id), hide = !c.hidden;
  saveMeta(c, { hidden: hide }); refresh();
  if (hide && !c.muted) {
    const v = await ask({ title: `“${c.name}” è nascosto`, text: 'Disattivare anche le notifiche di questo calendario?', buttons: [{ label: 'Lasciale attive', value: null }, { label: 'Disattiva', value: 'off', primary: true }] });
    if (v && cals.has(id)) { saveMeta(cals.get(id), { muted: true }); refresh(); }
  } else if (!hide && c.muted) {
    const v = await ask({ title: `“${c.name}” è di nuovo visibile`, text: 'Le sue notifiche sono disattivate. Riattivarle?', buttons: [{ label: 'No', value: null }, { label: 'Riattiva', value: 'on', primary: true }] });
    if (v && cals.has(id)) { saveMeta(cals.get(id), { muted: false }); refresh(); }
  }
}
async function calDialog(title, name, color, label) {
  const inp = el('input', { type: 'text', value: name, maxlength: 80, autocomplete: 'off' });
  const ok = await ask({ title, body: el('div', {}, el('label', { class: 'lb' }, 'Nome', inp), el('span', { class: 'lb' }, 'Colore'), colorPicker(color, h => { color = h; })),
    buttons: [CANCEL, { label, value: 'ok', primary: true, check: () => { if (inp.value.trim()) return true; inp.focus(); toast('Scrivi il nome del calendario', true); return false; } }] });
  return ok ? { name: inp.value.trim(), color } : null;
}
async function createCal() {
  const r = await calDialog('Nuovo calendario', '', newCal('').color, 'Crea');
  if (r) { saveCal(newCal(r.name, r.color)); refresh(); }
}
function calMenu(id) {
  const c = cals.get(id), list = calendars(), i = list.indexOf(c);
  const move = k => { list.splice(i, 1); list.splice(i + k, 0, c); list.forEach((x, n) => { if (x.order !== n + 1) saveMeta(x, { order: n + 1 }); }); refresh(); };
  return [
    { label: 'Nome e colore…', action: async () => { const r = await calDialog('Nome e colore', c.name, c.color, 'Salva'); if (r && cals.has(id)) { saveMeta(cals.get(id), r); refresh(); } } },
    ...(i > 0 ? [{ label: 'Sposta su', action: () => move(-1) }] : []), ...(i < list.length - 1 ? [{ label: 'Sposta giù', action: () => move(1) }] : []), '-',
    { label: 'Importa in questo calendario…', action: () => pickFiles(id) }, { label: 'Esporta…', action: () => exportDialog([id]) }, '-',
    { label: 'Elimina il calendario…', danger: true, action: async () => {
      const ok = await ask({ title: `Eliminare “${c.name}”?`, text: (c.events.size ? `Verranno eliminati anche i suoi ${plural(c.events.size, 'evento', 'eventi')}. ` : '') + 'Non si può annullare: se vuoi conservarlo, prima esportalo.', buttons: [CANCEL, { label: 'Elimina', value: 'ok', danger: true }] });
      if (!ok || !cals.has(id)) return;
      const open = state.view === 'list' && state.cal === id;
      removeCal(cals.get(id)); if (open) go({ view: 'month' }, true); else refresh();
    } },
  ];
}
$('#listMenu').addEventListener('click', e => { if (cals.has(state.cal)) openMenu(e.currentTarget, calMenu(state.cal)); });
$('#libBtn').addEventListener('click', e => openMenu(e.currentTarget, [{ label: 'Nuovo calendario…', action: createCal }, '-', { label: 'Importa calendari…', action: () => pickFiles() }, { label: 'Esporta calendari…', action: () => exportDialog(calendars().map(c => c.id)) }]));
$('#syncBtn').addEventListener('click', () => { net.lastErr = null; syncNow(); });

/* =================== month =================== */
['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'].forEach(d => $('#wdays').append(el('span', { 'aria-label': d }, cap(d.slice(0, 3)))));
const shift = (y, m, k) => { const n = y * 12 + m - 1 + k; return { y: Math.floor(n / 12), m: n % 12 + 1 }; };
function buildMonth(y, m) {
  const first = ymd(y, m, 1), a = first - wdOf(first) + 1, last = first + dim(y, m) - 1, b = last + 7 - wdOf(last), map = eventsBetween(a, b), t = today(), big = wide() && $('#months').clientWidth >= 560; // names need room: in a narrow month, dots as on the phone
  const rows = (b - a + 1) / 7, H = $('#months').clientHeight, room = Math.max(0, Math.floor((H / rows - 38) / 21));
  const box = el('div', { class: 'month', 'data-m': `${y}-${m}` });
  for (let d = a; d <= b; d++) {
    const P = parts(d), evs = map.get(d) || [];
    const cell = el('button', { class: 'cell' + (P.m !== m ? ' out' : '') + (d === t ? ' today' : '') + (wdOf(d) === 7 ? ' sun' : '') + (d === state.sel && P.m === m ? ' sel' : ''), 'data-d': d, 'aria-label': `${longDate(d)}${evs.length ? ', ' + plural(evs.length, 'evento', 'eventi') : ''}`, onclick: () => openDay(d) }, el('span', { class: 'num' }, P.d));
    if (evs.length && big) {
      const n = evs.length <= room ? evs.length : Math.max(0, room - 1);
      const chips = evs.slice(0, n).map(({ c, e, time }) => el('span', { class: 'chip' + (time ? '' : ' full'), style: tint(c.color), title: titleOf(e) }, time ? el('b', {}, time) : null, titleOf(e)));
      cell.append(el('span', { class: 'chips' }, chips, n < evs.length ? el('span', { class: 'more' }, n ? '+' + (evs.length - n) : plural(evs.length, 'evento', 'eventi')) : null));
    } else if (evs.length) {
      const cols = [...new Set(evs.map(x => x.c.color))], dots = cols.length >= Math.min(evs.length, 4) ? cols : evs.map(x => x.c.color);
      cell.append(el('span', { class: 'dots' }, dots.slice(0, 4).map(h => el('i', { style: '--c:' + h }))));
    }
    box.append(cell);
  }
  return box;
}
let monthAnim = null, resized = false; // resized: the space changed during a slide, so draw again when it ends
function monthTitle() { const b = $('#monthTitle'); b.textContent = `${cap(MONTHS[state.m - 1])} ${state.y}`; b.append(icon('down')); }
function renderMonth() {
  if (monthAnim) monthAnim(); if (drag) return; monthTitle();
  const a = document.activeElement, on = a && a.matches('.cell') ? a.dataset.d : null; // drawn again, the day in use keeps the focus
  $('#months').replaceChildren(buildMonth(state.y, state.m)); renderAgenda();
  if (on) { const c = $(`.cell[data-d="${on}"]`, $('#months')); if (c) c.focus({ preventScroll: true }); }
}
// goes to another month, sliding sideways; x = where the finger left the page
function toMonth(y, m, x = 0, next = null) {
  if (monthAnim) monthAnim();
  const dir = Math.sign(y * 12 + m - state.y * 12 - state.m);
  if (!dir) return renderMonth();
  const box = $('#months'), old = box.firstElementChild;
  state.y = y; state.m = m; monthTitle();
  const P = parts(state.sel), T = parts(today());
  if (P.y !== y || P.m !== m) state.sel = T.y === y && T.m === m ? today() : ymd(y, m, 1); // another month: its first day, or today
  const neu = next || buildMonth(y, m); if (next) markSel(next); renderAgenda();
  if (!motion || reduced() || !old || !box.clientWidth) { box.replaceChildren(neu); return; }
  if (!next) box.append(neu);
  const w = box.clientWidth, o = { duration: Math.max(160, (wide() ? 290 : 410) * (1 - Math.abs(x) / w * .6)), easing: EASE, fill: 'both' };
  const a = old.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${-dir * w}px)` }], o);
  const b = neu.animate([{ transform: `translateX(${x + dir * w}px)` }, { transform: 'none' }], o);
  const done = monthAnim = () => { if (monthAnim !== done) return; monthAnim = null; a.cancel(); b.cancel(); neu.style.transform = ''; box.replaceChildren(neu); if (resized) { resized = false; renderMonth(); } };
  b.onfinish = done;
}
const step = k => { const n = shift(state.y, state.m, k); toMonth(n.y, n.m); };
$('#prevM').addEventListener('click', () => step(-1));
$('#nextM').addEventListener('click', () => step(1));
function select(day) { const P = parts(day); state.sel = day; state.y = P.y; state.m = P.m; }
function jump(day) { state.sel = day; const P = parts(day); if (P.y === state.y && P.m === state.m) renderMonth(); else toMonth(P.y, P.m); }
$('#todayBtn').addEventListener('click', () => jump(today()));
// swipe: the page follows the finger, with the next month beside it
let drag = null;
const mbox = $('#months');
mbox.addEventListener('touchstart', e => { if (e.touches.length !== 1) return; if (monthAnim) monthAnim(); drag = null; mbox._t = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp }; }, { passive: true });
mbox.addEventListener('touchmove', e => {
  const t = mbox._t; if (!t) return;
  const dx = e.touches[0].clientX - t.x, dy = e.touches[0].clientY - t.y;
  if (!drag) { if (Math.abs(dx) < 10) return; if (Math.abs(dy) > Math.abs(dx)) { mbox._t = null; return; } drag = { cur: mbox.firstElementChild, side: {}, w: mbox.clientWidth }; }
  e.preventDefault();
  drag.x = dx;
  const k = dx < 0 ? 1 : -1;
  if (!drag.side[k]) { const n = shift(state.y, state.m, k); drag.side[k] = Object.assign(buildMonth(n.y, n.m), { _m: n }); mbox.append(drag.side[k]); }
  drag.cur.style.transform = `translateX(${dx}px)`;
  for (const q of [1, -1]) if (drag.side[q]) drag.side[q].style.transform = `translateX(${dx + q * drag.w}px)`;
}, { passive: false });
const endSwipe = e => {
  const t = mbox._t, d = drag; mbox._t = null; drag = null;
  if (!d) return;
  const k = d.x < 0 ? 1 : -1, fast = Math.abs(d.x) / Math.max(1, e.timeStamp - t.at) > .35, pass = e.type === 'touchend' && (Math.abs(d.x) > d.w * .3 || (fast && Math.abs(d.x) > 24));
  d.cur.style.transform = ''; if (d.side[-k]) d.side[-k].remove();
  if (pass) { toMonth(d.side[k]._m.y, d.side[k]._m.m, d.x, d.side[k]); return; }
  if (!reduced()) { const o = { duration: 200, easing: EASE }; d.cur.animate([{ transform: `translateX(${d.x}px)` }, { transform: 'none' }], o); d.side[k].animate([{ transform: `translateX(${d.x + k * d.w}px)` }, { transform: `translateX(${k * d.w}px)` }], o).onfinish = () => d.side[k].remove(); } else d.side[k].remove();
};
mbox.addEventListener('touchend', endSwipe); mbox.addEventListener('touchcancel', endSwipe);
new ResizeObserver(() => { if (state.view !== 'month' && state.view !== 'cals') return; if (monthAnim) resized = true; else renderMonth(); }).observe(mbox);

// the date chooser: year and month with a few taps, or a date typed in full
$('#monthTitle').addEventListener('click', async () => {
  let y = state.y, res = null;
  const yi = el('input', { type: 'text', inputmode: 'numeric', maxlength: 4, value: y, 'aria-label': 'Anno' }), grid = el('div', { class: 'mgrid' });
  const di = el('input', { type: 'text', id: 'dateIn', inputmode: 'numeric', placeholder: 'gg/mm/aaaa', autocomplete: 'off' });
  const draw = () => { const T = parts(today()); grid.replaceChildren(...MONTHS.map((n, i) => el('button', { class: (y === state.y && i + 1 === state.m ? 'on' : '') + (y === T.y && i + 1 === T.m ? ' cur' : ''), onclick: () => { res = { y, m: i + 1 }; done(); } }, cap(n)))); };
  const done = () => $$('.scrim').pop().closeWith('ok');
  const setY = v => { y = Math.min(2999, Math.max(1900, v)); yi.value = y; draw(); };
  yi.addEventListener('input', () => { const v = +yi.value; if (v >= 1900 && v <= 2999) { y = v; draw(); } });
  di.addEventListener('input', e => { if (e.inputType && e.inputType.startsWith('delete')) return; const raw = di.value; if (/^\d+$/.test(raw) || /^\d\d\/\d{3,}$/.test(raw)) { const n = raw.replace(/\D/g, '').slice(0, 8); di.value = n.length > 4 ? `${n.slice(0, 2)}/${n.slice(2, 4)}/${n.slice(4)}` : n.length > 2 ? `${n.slice(0, 2)}/${n.slice(2)}` : n; } });
  draw();
  const v = await ask({ title: 'Vai a una data', focus: false, body: el('div', {}, el('div', { class: 'cols yr', style: 'margin-top:12px' },
    el('button', { class: 'icon-btn fix', 'aria-label': 'Anno precedente', onclick: () => setY(y - 1) }, icon('left')), yi, el('button', { class: 'icon-btn fix', 'aria-label': 'Anno successivo', onclick: () => setY(y + 1) }, icon('right'))), grid,
    el('label', { class: 'lb' }, 'Oppure scrivi una data', di)),
  buttons: [CANCEL, { label: 'Vai', value: 'ok', primary: true, check: () => {
    if (!di.value.trim()) { res = { y, m: state.m }; return true; }
    const m = di.value.trim().match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/);
    if (!m || +m[3] < 1900 || +m[3] > 2999 || +m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > dim(+m[3], +m[2])) { toast('Data non valida: scrivila come 14/03/2031', true); di.focus(); return false; }
    res = { day: ymd(+m[3], +m[2], +m[1]) }; return true;
  } }] });
  if (!v || !res) return;
  if (res.day != null) jump(res.day); else toMonth(res.y, res.m);
});

/* =================== day and calendar lists =================== */
function evRow(c, e, day, sub, from) {
  return el('button', { class: 'ev' + (from === 'list' && day < today() ? ' past' : '') + (state.picked === e.id ? ' on' : ''), style: '--c:' + c.color, onclick: x => { $$('.ev.on').forEach(r => r.classList.remove('on')); x.currentTarget.classList.add('on'); go({ view: 'event', cal: c.id, id: e.id, day, from }); } },
    el('span', { class: 'lead' + (sub && !e.notify ? ' mid' : '') }, el('span', { class: 'dot' }, el('i')), e.notify ? el('span', { class: 'nb' + (c.muted ? '' : ' on'), role: 'img', 'aria-label': c.muted ? 'Notifiche del calendario disattivate' : 'Con notifica', title: c.muted ? 'Notifiche del calendario disattivate' : 'Con notifica' }, icon('bell')) : null),
    el('span', { class: 'tx' }, el('span', { class: 'tt', style: 'display:block' }, titleOf(e)), sub ? el('span', { class: 'sb', style: 'display:block' }, sub) : null));
}
// the events of the chosen day are in the other half of the screen
const openDay = d => {
  if (d === state.sel) return;
  state.picked = null; state.sel = d;
  const P = parts(d); if (P.y !== state.y || P.m !== state.m) return toMonth(P.y, P.m);
  markSel($('#months').firstElementChild); renderAgenda();
};
function markSel(box) { $$('.cell.sel', box).forEach(x => x.classList.remove('sel')); const c = $(`.cell[data-d="${state.sel}"]:not(.out)`, box); if (c) c.classList.add('sel'); }
const dayRows = (d, from) => { const evs = eventsBetween(d, d).get(d) || []; return evs.length ? evs.map(({ c, e, day, time }) => evRow(c, e, day, time, from)) : [el('div', { class: 'empty' }, 'Nessun evento in questo giorno')]; };
let agendaDay = null;
function renderAgenda() {
  if (state.sel == null) return;
  // on the computer a day without events leaves all the room to the month (what was there stays while it closes)
  const none = !(eventsBetween(state.sel, state.sel).get(state.sel) || []).length;
  $('#monthPane').classList.toggle('bare', none);
  if (none && wide()) { agendaDay = null; return; }
  const d = state.sel, body = $('#agendaBody'), top = d === agendaDay ? body.scrollTop : 0; agendaDay = d;
  $('#agendaTitle').textContent = cap(longDate(d)) + (d === today() ? ' · oggi' : '') + (state.vtz ? ' · ora di ' + cityIt(state.vtz) : '');
  body.replaceChildren(...dayRows(d, 'month')); body.scrollTop = top;
}
function renderList(toNow) {
  const all = state.cal === ALL, body = $('#listBody'), t = today(), top = body.scrollTop, V = viewTz();
  $('#listTitle').textContent = all ? 'Tutti gli eventi' : cals.get(state.cal).name;
  $('#listMenu').classList.toggle('hidden', all);
  // all the events: those of the calendars shown, mixed in one list by date, each with its calendar's colour
  const rows = [];
  for (const c of all ? calendars().filter(x => !x.hidden) : [cals.get(state.cal)]) for (const e of evList(c)) { const n = nextOcc(e, t), day = n != null ? n : prevOcc(e, t); if (day != null) { const s = seen(e, day, V); rows.push({ c, e, day, vday: s.day, time: s.time }); } }
  rows.sort((a, b) => a.vday - b.vday || (a.time || '').localeCompare(b.time || '') || a.c.order - b.c.order || collator.compare(a.e.title, b.e.title));
  if (!rows.length) { body.replaceChildren(el('div', { class: 'empty' }, all ? (calendars().some(x => !x.hidden) ? 'Nessun evento' : 'Tutti i calendari sono nascosti') : 'Questo calendario è ancora vuoto')); return; }
  const out = []; let mo = '', now = null;
  for (const { c, e, day, vday, time } of rows) {
    if (!now && day >= t) { now = el('div', { class: 'now' }, 'Da oggi'); if (out.length) out.push(now); mo = ''; }
    const P = parts(vday), k = `${MONTHS[P.m - 1]} ${P.y}`;
    if (k !== mo) { mo = k; out.push(el('h2', {}, cap(k))); }
    // just the name, the day and the hour, if it has one; a repeated event shows its next day
    out.push(evRow(c, e, day, cap(longDate(vday, false)) + (time ? ', ' + time : ''), 'list'));
  }
  if (!now) { now = el('div', { class: 'now' }, 'Nessun evento da oggi in poi'); out.push(now); }
  if (state.vtz) out.unshift(el('p', { class: 'zonenote' }, `Orari di ${zoneLabel(state.vtz)}`));
  body.replaceChildren(...out);
  if (toNow) body.scrollTop = now.isConnected ? Math.max(0, now.offsetTop - (now.nextSibling ? 8 : body.clientHeight - 80)) : 0; else body.scrollTop = top;
}
const firstCal = () => { const id = LS.get('lastCal', null); const c = cals.get(id); return (c && !c.hidden ? c : calendars().find(x => !x.hidden) || calendars()[0]); };
async function newEvent(day, c, from) {
  if (!c) { await createCal(); c = calendars()[0]; if (!c) return; }
  go({ view: 'event', cal: c.id, id: null, day, from });
}
$('#monthAdd').addEventListener('click', () => newEvent(state.sel, firstCal(), 'month'));
$('#listAdd').addEventListener('click', () => newEvent(today(), state.cal === ALL ? firstCal() : cals.get(state.cal), 'list'));

/* =================== event =================== */
// draft: { orig, cal (where it is), day (the occurrence opened), v: values in the form, start: their first state }
let draft = null;
// a floating date ("the second Sunday of May"): the event keeps the rule, and v.date is only the day it gives this time
const floats = f => !!f && (f.freq === 'm' || f.freq === 'y') && f.mode !== 'day';
const floatDay = (f, from) => nextOcc({ date: iso(from), rrule: formToRule({ ...f, n: 1, until: null }, iso(from)) }, from);
const periodOf = (f, day) => { const P = parts(day); return f.freq === 'y' ? ymd(P.y, 1, 1) : ymd(P.y, P.m, 1); };
const floatAgain = (f, day) => iso(floatDay(f, periodOf(f, day))); // the same year's (or month's) day under another rule
function openEvent(s) {
  const c = cals.get(s.cal), e = s.id ? c && c.events.get(s.id) : null;
  if (!c || (s.id && !e) || s.day == null) return false;
  const h = +local(Date.now()).time.slice(0, 2), time = p2(h < 23 ? h + 1 : 9) + ':00', date = iso(s.day);
  const v = e ? { title: e.title, cal: c.id, notes: e.notes, date, allday: !e.time, time: e.time || time, on: !!e.notify, notify: e.notify || e.time || '09:00', alerts: e.alerts.map(a => ({ ...a })), base: e.base }
    : { title: '', cal: c.id, notes: '', date, allday: false, time, on: true, notify: time, alerts: [], base: 'event' };
  v.rep = e && e.rrule ? ruleToForm(e.rrule, date) || { freq: 'x', rule: withUntil(e.rrule, null), until: parseRule(e.rrule).until != null ? iso(parseRule(e.rrule).until) : null } : null;
  if (floats(v.rep)) { v.dyn = true; v.rep.mon = parts(s.day).m; }
  draft = { orig: e, cal: c.id, day: s.day, from: s.from, at: { ...s }, v, start: '' };
  draft.start = JSON.stringify(v);
  state.picked = e ? e.id : null;
  renderEvent();
  return true;
}
const draftChanged = () => draft && JSON.stringify(draft.v) !== draft.start;
async function mayLeave() {
  if (state.view !== 'event' || !draftChanged()) return true;
  const a = await ask({ title: draft.orig ? 'Salvare le modifiche?' : "Salvare l'evento?", buttons: [{ label: 'Continua a modificare', value: null }, { label: 'Non salvare', value: 'no' }, { label: 'Salva', value: 'yes', primary: true }] });
  if (a === 'no') { draft = null; return true; }
  return a === 'yes' ? commitEvent() : false;
}
/* ---------- putting a notification off ---------- */
const snoozed = (cal, id, day) => { const s = snoozes.get(snoozeKey(cal, id, day)); return s && s.ts > Date.now() ? s : null; };
const sayWhen = (ts, sep) => { const l = local(ts), k = l.day - today(); return (k === 0 ? 'oggi' : k === 1 ? 'domani' : longDate(l.day, false)) + sep + l.time; };
function keepSnooze(cal, id, day, ts) { const s = { cal, id, day, ts, u: Date.now() }; snoozes.set(snoozeKey(cal, id, day), s); writeFile(SNOOZE, snoozeText(snoozes)); dataChanged(); return s; }
async function snooze(cal, id, day, ts) { // ts 0 = call it off
  const old = snoozed(cal, id, day), live = old && liveSnoozes().includes(old), before = live ? snoozeJob(old) : null, s = keepSnooze(cal, id, day, ts);
  toast(ts ? 'Te lo ricordo ' + sayWhen(ts, ' alle ') : 'Rinvio annullato');
  if (synced()) syncNow();
  if (!PUSH_URL || trial() || !devs.size || (ts && !liveSnoozes().includes(s))) return;
  if (!await sendSnooze(s, before, old)) toast(ts ? 'Il rinvio è salvato, ma per inviarlo serve la connessione: riapri l’app quando sei online' : 'Senza connessione il rinvio potrebbe arrivare lo stesso', true);
}
async function askMoment(cur) {
  const l = local(cur || Math.ceil((Date.now() + 36e5) / 3e5) * 3e5);
  let day = iso(l.day), time = l.time, ts = 0;
  const ok = await ask({ title: 'Quando te lo ricordo?', focus: false, body: el('div', { class: 'cols', style: 'margin-top:14px' }, dateInput(day, x => { day = x; }, 'Giorno del promemoria', 'snDate'), timeInput(time, x => { time = x; }, 'Ora del promemoria', 'snTime')),
    buttons: [CANCEL, { label: 'Conferma', value: 'ok', primary: true, check: () => { ts = at(dn(day), time); if (ts > Date.now() && ts < Date.now() + 364 * DAY) return true; toast(ts > Date.now() ? 'Scegli una data entro un anno' : 'Scegli un momento futuro', true); return false; } }] });
  return ok ? ts : 0;
}
function seg(items, cur, fn, label) { return el('div', { class: 'seg', role: 'group', 'aria-label': label }, items.map(([k, t]) => el('button', { type: 'button', 'aria-pressed': String(k === cur), onclick: () => fn(k) }, t))); }
function sel(items, cur, fn, label, id) { const s = el('select', { 'aria-label': label, ...(id ? { id } : {}) }, items.map(([k, t]) => el('option', { value: k }, t))); s.value = cur; s.addEventListener('change', () => fn(s.value)); return s; }
function ruleOf(v) { return !v.rep ? null : v.rep.freq === 'x' ? withUntil(v.rep.rule, v.rep.until ? dn(v.rep.until) : null) : formToRule(v.rep, v.date); }
const draftEvent = v => cleanEvent({ id: 'x', title: v.title.trim(), date: v.date, time: v.allday ? null : v.time, notes: v.notes.trim(), rrule: ruleOf(v), notify: v.on ? v.notify : null, alerts: v.on ? v.alerts : [], base: v.base });
// the day the event really starts: the first one, from the date chosen, that fits the rule
const realStart = v => { const e = draftEvent(v); return e && e.rrule ? nextOcc(e, dn(v.date)) : dn(v.date); };
function renderEvent() {
  const v = draft.v, body = $('#evBody');
  // the name stays in sight above while the form scrolls
  const head = () => { $('#evHead').textContent = v.title.trim() || (draft.orig ? 'Evento' : 'Nuovo evento'); };
  head();
  const title = el('input', { type: 'text', id: 'evTitle', value: v.title, placeholder: "Nome dell'evento", 'aria-label': "Nome dell'evento", autocomplete: 'off', maxlength: 300, enterkeyhint: 'done', oninput: () => { v.title = title.value; head(); check(); }, onkeydown: e => { if (e.key === 'Enter') title.blur(); } });
  const notes = el('textarea', { id: 'evNotes', value: v.notes, 'aria-label': 'Note', oninput: () => { v.notes = notes.value; grow(); check(); } });
  const grow = () => { const s = body.scrollTop; notes.style.height = 'auto'; notes.style.height = notes.scrollHeight + 2 + 'px'; body.scrollTop = s; };
  const cbox = el('div', { class: 'colsel' }), pickCal = sel(calendars().map(c => [c.id, c.name]), v.cal, k => { v.cal = k; color(); check(); }, 'Calendario'), color = () => cbox.setAttribute('style', '--c:' + cals.get(v.cal).color);
  cbox.append(pickCal); color();
  const when = el('div'), rep = el('div'), bell = el('div');
  // the iPhone reports every turn of the wheel as a choice, and drawing the form again would close it: the value is kept
  // at once, the rest is drawn when the field is left (a moment later, so as not to pull away what is being tapped)
  let stale = false;
  const settle = () => { stale = true; check(); setTimeout(freshen, 250); };
  const busy = () => { const a = document.activeElement; return !!a && body.contains(a) && a.matches('input, select'); };
  const freshen = () => { if (!stale || !draft || draft.v !== v || !body.contains(rep) || busy()) return; stale = false; if (v.dyn) drawWhen(); drawRep(); drawBell(); check(); };
  for (const part of [when, rep, bell]) part.addEventListener('focusout', () => setTimeout(freshen, 250));
  const other = {}; // what the side not shown was set to, for a change of mind
  const setDyn = on => {
    if (!!v.dyn === on) return;
    other[on ? 'fixed' : 'dyn'] = { date: v.date, rep: v.rep };
    const o = other[on ? 'dyn' : 'fixed'];
    if (o) { v.rep = o.rep; v.date = o.date; }
    else if (on) { const m = parts(dn(v.date)).m; v.rep = { ...formDefaults(v.date), n: 1, until: v.rep ? v.rep.until : null, freq: 'y', mode: 'pos', mon: m }; place(); }
    else v.rep = null;
    if (on) v.dyn = true; else delete v.dyn;
    drawWhen(); drawRep(); drawBell(); check();
  };
  const place = () => { v.date = draft.orig ? floatAgain(v.rep, draft.day) : iso(floatDay(v.rep, draft.day)); };
  const drawWhen = () => {
    const f = v.rep, again = () => { place(); drawWhen(); drawRep(); drawBell(); check(); };
    const time = v.allday ? null : timeInput(v.time, x => { if (v.notify === v.time) { v.notify = x; const i = $('#evNotify'); if (i) i.value = x; } v.time = x; settle(); }, "Ora dell'evento", 'evTime');
    const kids = [seg([['t', "Orario dell'evento"], ['a', 'Tutto il giorno']], v.allday ? 'a' : 't', k => {
      if (v.allday === (k === 'a')) return;
      v.allday = k === 'a'; if (v.allday) v.notify = '09:00'; else v.notify = v.time; // a fresh start for the notification time, which can be changed below
      drawWhen(); drawBell(); check();
    }, 'Tipo di evento'), el('div', { style: 'margin-top:10px' }, seg([['f', 'Data precisa'], ['d', 'Data variabile']], v.dyn ? 'd' : 'f', k => setDyn(k === 'd'), 'Tipo di data'))];
    if (!v.dyn) kids.push(el('div', { class: 'cols', style: 'margin-top:12px' }, dateInput(v.date, d => { followDate(d); settle(); }, 'Data', 'evDate'), time));
    else {
      const last = f.mode === 'last', fem = !last && f.wd === 7;
      kids.push(el('div', { class: 'cols', style: 'margin-top:12px' },
        sel([1, 2, 3, 4, -1].map(p => [p, cap(ordWord(p, fem))]), last ? -1 : f.pos, k => { f.pos = +k; if (last && f.pos !== -1) f.mode = 'pos'; again(); }, 'Quale'),
        sel([...WDAYS.slice(1).map((d, i) => [i + 1, d]), ['wk', 'giorno lavorativo'], ...(last || f.pos === -1 ? [['day', 'giorno']] : [])], last ? 'day' : f.wd, k => { f.mode = k === 'day' ? 'last' : 'pos'; if (k === 'day') f.pos = -1; else f.wd = k === 'wk' ? k : +k; again(); }, 'Giorno')),
      el('div', { class: 'cols', style: 'margin-top:10px' },
        sel([[0, 'di ogni mese'], ...MONTHS.map((m, i) => [i + 1, (/^[ao]/.test(m) ? "d'" : 'di ') + m])], f.freq === 'm' ? 0 : f.mon, k => { f.freq = +k ? 'y' : 'm'; if (+k) f.mon = +k; again(); }, 'Mese'), time));
      const e = draftEvent(v), from = today(), next = [];
      if (draft.orig && draft.orig.rrule && f.n === 1) e.date = iso(floatDay(f, from));
      for (let n = Math.max(from, dn(e.date)); next.length < 3; n++) { n = nextOcc(e, n); if (n == null) break; next.push(n); }
      kids.push(el('p', { class: 'hint', id: 'dynText' }, next.length ? (next.length > 1 ? 'Prossime date: ' : 'Prossima data: ') + joinAnd(next.map((n, i) => i && !(f.wd === 'wk' || last) ? medDate(n) : longDate(n))) + '.' : 'Nessuna data in futuro.'));
    }
    when.replaceChildren(...kids);
  };
  // the weekday (and "first Monday") of the rule follow the date, unless they had been chosen otherwise
  const followDate = d => { const o = formDefaults(v.date), n = formDefaults(d), f = v.rep; v.date = d; if (!f || f.freq === 'x') return; if (sameSet(f.days, o.days)) f.days = n.days; if (f.pos === o.pos && f.wd === o.wd) { f.pos = n.pos; f.wd = n.wd; } };
  const drawRep = () => {
    const f = v.rep, redo = () => { drawRep(); drawBell(); check(); }, kids = [];
    const start = k => ({ ...formDefaults(v.date), n: f && f.n || 1, until: f ? f.until : null, freq: k });
    // a floating date repeats by its nature; the others have a switch, which remembers what it turned off
    kids.push(v.dyn ? el('h3', {}, 'Ripetizione') : el('button', { type: 'button', class: 'switch', id: 'evRep', role: 'checkbox', 'aria-checked': String(!!f), onclick: () => { if (f) { other.rule = f; v.rep = null; } else v.rep = other.rule || start('w'); redo(); } }, el('span', {}, 'Ripetizione'), el('i')));
    if (f) {
      const u = { d: ['giorno', 'giorni'], w: ['settimana', 'settimane'], m: ['mese', 'mesi'], y: ['anno', 'anni'] }, one = f.n === 1 ? 0 : 1;
      const n = f.freq === 'x' ? null : el('input', { type: 'number', min: 1, max: 999, value: f.n, inputmode: 'numeric', 'aria-label': 'Ogni quanto', onchange: () => { f.n = Math.min(999, Math.max(1, parseInt(n.value, 10) || 1)); n.value = f.n; settle(); } });
      const unit = v.dyn ? el('span', {}, u[f.freq][one]) : sel([...(f.freq === 'x' ? [['x', 'Regola personalizzata (importata)']] : []), ...Object.entries(u).map(([k, w]) => [k, (f.freq === 'x' ? 'Ogni ' : '') + w[one && n ? 1 : 0]])], f.freq, k => { v.rep = start(k); redo(); }, 'Unità della ripetizione');
      kids.push(el('div', { class: 'cols every' }, n ? el('span', { class: 'fix' }, 'Ogni') : null, n, unit));
      if (f.freq === 'w') kids.push(el('div', { class: 'wdpick' }, WDAYS.slice(1).map((d, i) => el('button', { type: 'button', 'aria-label': d, 'aria-pressed': String(f.days.includes(i + 1)), onclick: () => { const on = f.days.includes(i + 1); if (on && f.days.length === 1) return; f.days = on ? f.days.filter(x => x !== i + 1) : [...f.days, i + 1].sort(); redo(); } }, cap(d.slice(0, 3))))));
      // the day is the one of the event's date, so there is nothing to choose: "the second Sunday" and the like are floating dates
      const D = parts(dn(v.date));
      if (!v.dyn && f.freq === 'm' && D.d > 28) kids.push(el('p', { class: 'hint' }, `I mesi che non hanno il giorno ${D.d} vengono saltati. Per l’ultimo giorno di ogni mese scegli «Data variabile».`));
      if (!v.dyn && f.freq === 'y' && D.m === 2 && D.d === 29) kids.push(el('p', { class: 'hint' }, 'Cade solo negli anni bisestili.'));
    }
    if (f) {
      kids.push(el('span', { class: 'lb' }, 'Fine della ripetizione'), seg([['n', 'Mai'], ['d', 'In una data']], f.until ? 'd' : 'n', k => { if ((k === 'd') === !!f.until) return; const P = parts(dn(v.date)); f.until = k !== 'd' ? null : iso(v.dyn ? ymd(P.y + 1, P.m + 1, 0) : ymd(P.y + 1, P.m, P.d)); if (v.dyn) drawWhen(); redo(); }, 'Fine della ripetizione'));
      if (f.until) kids.push(el('div', { style: 'margin-top:10px' }, dateInput(f.until, d => { f.until = d; settle(); }, 'Ultimo giorno possibile', 'evUntil')));
      const s = realStart(v);
const say = s == null ? 'Con queste scelte l’evento non cade mai: controlla la data di fine.' : s !== dn(v.date) ? `La prima volta sarà ${longDate(s)}.` : ''; // only what cannot be read above
      if (say) kids.push(el('p', { class: 'hint', id: 'repText' }, say));
    }
    rep.replaceChildren(...kids);
  };
  const drawBell = () => {
    const kids = [el('button', { type: 'button', class: 'switch', id: 'evOn', role: 'checkbox', 'aria-checked': String(v.on), onclick: () => { v.on = !v.on; drawBell(); check(); } }, el('span', {}, 'Notifica'), el('i'))];
    const sn = v.on && draft.orig && snoozed(draft.cal, draft.orig.id, draft.day);
    if (sn) {
      const again = ts => { snooze(draft.cal, draft.orig.id, draft.day, ts); drawBell(); if (draft.late) draft.late(); };
      kids.push(el('div', { class: 'put-off', id: 'putOff' }, el('b', {}, 'Rinviata a ' + sayWhen(sn.ts, ', ')), el('button', { type: 'button', onclick: async () => { const ts = await askMoment(sn.ts); if (ts) again(ts); } }, 'Cambia'), el('button', { type: 'button', onclick: () => again(0) }, 'Annulla')));
    }
    if (v.on) {
      const s = realStart(v), day = s == null ? dn(v.date) : s, e = draftEvent(v), past = ts => ts <= Date.now();
      kids.push(el('div', { class: 'cols', style: 'margin-top:10px' }, el('span', {}, 'Orario della notifica'), timeInput(v.notify, x => { v.notify = x; settle(); }, 'Orario della notifica', 'evNotify')));
      if (v.alerts.length) kids.push(el('span', { class: 'lb' }, 'Avvisi precedenti'));
      if (v.alerts.length && !v.allday && v.notify !== v.time) kids.push(el('p', { class: 'hint', style: 'margin:0 0 6px' }, 'Conta gli avvisi da:'), seg([['event', `Ora dell'evento (${v.time})`], ['notify', `Notifica (${v.notify})`]], v.base, k => { v.base = k; drawBell(); check(); }, 'Conta gli avvisi da'));
      v.alerts.forEach((a, i) => {
        const line = el('p', { class: 'when' });
        const tell = () => { const ts = alertTime({ ...e, alerts: v.alerts }, day, a), d = local(ts); line.textContent = `${cap(longDate(d.day))}, ${d.time}${past(ts) ? ' (già passato)' : ''}`; };
        const n = el('input', { type: 'number', min: 1, max: 999, value: a.n, inputmode: 'numeric', 'aria-label': `Avviso ${i + 1}: quanto prima`, oninput: () => { const x = parseInt(n.value, 10); if (x > 0 && x < 1000) { a.n = x; tell(); check(); } }, onchange: () => { n.value = a.n; settle(); } });
        tell();
        kids.push(el('div', { class: 'alert' }, el('div', { class: 'cols' }, n, sel(Object.entries(UNITS).map(([k, u]) => [k, u[a.n === 1 ? 0 : 1]]), a.u, k => { a.u = k; drawBell(); check(); }, 'Unità di tempo'), el('span', { class: 'fix' }, 'prima'),
          el('button', { type: 'button', class: 'icon-btn fix', 'aria-label': 'Togli questo avviso', title: 'Togli', onclick: () => { v.alerts.splice(i, 1); drawBell(); check(); } }, icon('x'))), line));
      });
      if (v.alerts.length < 5) kids.push(el('button', { type: 'button', class: 'add', id: 'addAlert', onclick: () => { const std = [[10, 'm'], [1, 'h'], [1, 'd'], [2, 'd'], [1, 'w']].find(([n, u]) => !v.alerts.some(a => a.n === n && a.u === u)) || [1, 'h']; v.alerts.push({ n: std[0], u: std[1] }); drawBell(); check(); } }, icon('plus'), 'Aggiungi un avviso prima'));
      if (cals.get(v.cal).muted) kids.push(el('p', { class: 'hint' }, 'Le notifiche di questo calendario sono disattivate (campanella grigia).'));
    }
    bell.replaceChildren(...kids);
  };
  const check = () => { $('#evSave').disabled = !!draft.orig && !draftChanged(); };
  // opened from its notification: the first thing offered is to be reminded later
  const late = el('div'), drawLate = draft.late = () => {
    const o = draft.orig, d = draft.day, put = ts => { if (ts) { snooze(draft.cal, o.id, d, ts); drawLate(); drawBell(); } };
    if (!o || !draft.at.ring || snoozed(draft.cal, o.id, d)) return late.replaceChildren();
    late.replaceChildren(el('div', { class: 'group', id: 'later' }, el('h3', {}, 'Ricordamelo più tardi'), el('div', { class: 'picks' },
      [['Tra 10 minuti', () => put(Date.now() + 6e5)], ['Tra 1 ora', () => put(Date.now() + 36e5)], ['Domani alle 9:00', () => put(at(today() + 1, '09:00'))], ['Altro…', async () => put(await askMoment())]].map(([t, f]) => el('button', { type: 'button', onclick: f }, t)))));
  };
  // the put-off can change elsewhere (another device, its arrival) while the event is open
  const mark = () => { const o = draft.orig, x = o && snoozed(draft.cal, o.id, draft.day); return x ? x.ts : 0; };
  let shown = mark(); draft.look = () => { if (mark() === shown || busy()) return; shown = mark(); drawLate(); drawBell(); };
  drawWhen(); drawRep(); drawBell(); drawLate();
  body.replaceChildren(el('div', { class: 'form' }, late,
    el('div', { class: 'group' }, title, el('span', { class: 'lb' }, 'Calendario'), cbox), el('div', { class: 'group' }, when), el('div', { class: 'group' }, rep), el('div', { class: 'group' }, bell),
    el('div', { class: 'group' }, el('h3', {}, 'Note'), notes), draft.orig ? el('button', { type: 'button', class: 'del', id: 'evDel', onclick: deleteEvent }, "Elimina l'evento") : null));
  body.scrollTop = 0; check(); setTimeout(grow); requestAnimationFrame(grow);
  if (!draft.orig && wide()) setTimeout(() => title.focus({ preventScroll: true }), 320);
}
function dateInput(val, fn, label, id) { const i = el('input', { type: 'date', id, value: val, min: '1900-01-01', max: '2999-12-31', 'aria-label': label, onchange: () => { if (isIso(i.value) && i.value >= '1900' && i.value < '3000') fn(i.value); else i.value = val; val = i.value; } }); return i; }
function timeInput(val, fn, label, id) { const i = el('input', { type: 'time', id, value: val, 'aria-label': label, onchange: () => { if (isTime(i.value)) fn(i.value); else i.value = val; val = i.value; } }); return i; }

// which of the repeated days a change is for: 'one', 'next' (this and the following), 'all', or null
function askScope(what, e, day, canOne) {
  const first = nextOcc({ ...e, ex: [] }, 0) === day || prevOcc(e, day) == null;
  const b = [];
  if (canOne) b.push({ label: 'Solo questo', value: 'one' });
  if (!first) b.push({ label: 'Questo e i successivi', value: 'next' });
  b.push({ label: 'Tutti', value: 'all' }, CANCEL);
  if (b.length === 2) return Promise.resolve('all');
  return ask({ title: what, text: `${longDate(day)} · ${ruleText(e)}`.replace(/^./, x => x.toUpperCase()), stack: true, buttons: b });
}
// ends a repeated event the day before; nothing is left if no day remains
function cutBefore(c, e, day) { const x = { ...e, rrule: withUntil(e.rrule, day - 1), ex: e.ex.filter(d => dn(d) < day) }; if (prevOcc(x, day) == null) dropEvent(c, e.id); else putEvents(c, [x]); }
function skipDay(c, e, day) { const x = { ...e, ex: [...new Set([...e.ex, iso(day)])].sort() }; if (nextOcc(x, dn(x.date)) == null) dropEvent(c, e.id); else putEvents(c, [x]); }
async function commitEvent() {
  const d = draft, v = d.v;
  document.activeElement && document.activeElement.blur();
  if (!v.title.trim()) { toast("Scrivi il nome dell'evento", true); $('#evTitle').focus(); return false; }
  const s = realStart(v);
  if (s == null) { toast('Con questa ripetizione l’evento non cade mai: controlla la data di fine', true); return false; }
  const target = cals.get(v.cal), from = cals.get(d.cal), orig = d.orig && from && from.events.get(d.orig.id);
  if (!target) { toast('Quel calendario non esiste più: scegline un altro', true); return false; }
  const neu = { ...draftEvent(v), date: iso(s) }, lit = id => (state.picked = id); // the one just saved is lit when going back
  if (!orig || !orig.rrule) {
    const id = orig ? orig.id : uid();
    if (orig && from !== target) dropEvent(from, id);
    putEvents(target, [{ ...neu, id: lit(id) }]);
  } else {
    const w = JSON.parse(d.start), sameRule = JSON.stringify(w.rep) === JSON.stringify(v.rep);
    const scope = await askScope('Cosa vuoi modificare?', orig, d.day, sameRule || !v.rep); // a single day can also be moved to a date of its own
    if (!scope) return false;
    if (scope === 'one') { skipDay(from, orig, d.day); putEvents(target, [{ ...neu, date: v.date, rrule: null, ex: [], id: lit(uid()) }]); }
    else if (scope === 'next') {
      cutBefore(from, orig, d.day);
      const move = dn(v.date) - d.day;
      putEvents(target, [{ ...neu, id: lit(uid()), ex: neu.rrule ? orig.ex.map(dn).filter(x => x > d.day).map(x => v.dyn && !sameRule ? floatAgain(v.rep, x) : iso(x + move)) : [] }]);
    } else {
      // everything: the first day moves by as much as the day that was opened
      const move = dn(v.date) - d.day, start = { ...neu, date: iso(dn(orig.date) + move) };
      if (neu.rrule) {
        if (v.rep.freq !== 'x' && !sameRule || move) start.rrule = v.rep.freq === 'x' ? neu.rrule : formToRule(v.rep, v.date);
        const other = v.dyn && !sameRule; if (other) start.date = floatAgain(v.rep, dn(orig.date));
        const f = nextOcc({ ...start, ex: [] }, dn(start.date)); start.date = iso(f == null ? s : f); start.ex = orig.ex.map(x => other ? floatAgain(v.rep, dn(x)) : iso(dn(x) + move));
      } else start.date = v.date; // no longer repeated: the day that was opened stays
      if (from !== target) dropEvent(from, orig.id);
      putEvents(target, [{ ...start, id: lit(orig.id) }]);
    }
  }
  if (orig) { // a notification put off follows its event, also when the change gives it a new name
    const was = snoozed(d.cal, orig.id, d.day), day = dn(v.date);
    if (was && (target.id !== d.cal || state.picked !== orig.id || day !== d.day)) { keepSnooze(d.cal, orig.id, d.day, 0); keepSnooze(target.id, state.picked, day, was.ts); }
  }
  if (d.from !== 'list') select(s); // the event just saved is there with the month
  LS.set('lastCal', target.id);
  draft = null;
  if (target.hidden) toast(`Salvato in “${target.name}”, che ora è nascosto`);
  return true;
}
async function closeEvent() { popping = true; draft = null; if (history.state && history.state.up) history.back(); else await go({ view: 'month' }, true); setTimeout(() => { popping = false; }, 50); }
$('#evSave').addEventListener('click', async () => { if (draft && await commitEvent()) { closeEvent(); syncHint(); } });
async function deleteEvent() {
  const d = draft, c = cals.get(d.cal), e = c && c.events.get(d.orig.id);
  if (!e) return closeEvent();
  const scope = e.rrule ? await askScope('Cosa vuoi eliminare?', e, d.day, true)
    : await ask({ title: `Eliminare “${titleOf(e)}”?`, text: cap(longDate(d.day)) + (e.time ? ', ' + e.time : ''), buttons: [CANCEL, { label: 'Elimina', value: 'all', danger: true }] });
  if (!scope || draft !== d) return;
  withUndo(scope === 'all' && e.rrule ? 'Eventi eliminati' : scope === 'next' ? 'Eventi eliminati' : 'Evento eliminato', () => { if (scope === 'one') skipDay(c, e, d.day); else if (scope === 'next') cutBefore(c, e, d.day); else dropEvent(c, e.id); });
  closeEvent();
}

/* =================== notifications =================== */
// while the app is open they appear inside it; with the app closed the service sends them (push.js)
let fireCache = null, lastTick = Date.now(), swReg = null;
const firedWords = (f, e) => {
  const when = e.time ? `${longDate(f.day, false)}, ${e.time}` : longDate(f.day, false), d = f.day - local(f.ts).day;
  return cap((d === 0 ? 'oggi' + (e.time ? ', ' + e.time : '') : d === 1 ? 'domani' + (e.time ? ', ' + e.time : '') : when)) + (e.time ? '' : ' · tutto il giorno');
};
function tick() {
  const now = Date.now(), from = Math.max(lastTick, now - 10 * 6e4);
  if (!fireCache || now > fireCache.to - 6e4) { // what goes off in the next hours, worked out once
    fireCache = { to: now + 6 * 36e5, list: [] };
    for (const c of cals.values()) if (!c.muted) for (const e of c.events.values()) for (const f of firesBetween(e, from, fireCache.to)) fireCache.list.push({ ...f, c: c.id, e });
    for (const s of liveSnoozes()) if (s.ts > from && s.ts <= fireCache.to) fireCache.list.push({ ts: s.ts, day: s.day, c: s.cal, e: cals.get(s.cal).events.get(s.id) });
  }
  for (const f of fireCache.list) if (f.ts > from && f.ts <= now) notify(f);
  if (state.view === 'event' && draft && draft.look) draft.look();
  if (dayShown !== today()) { if (state.sel === dayShown) state.sel = today(); dayShown = today(); calSig = ''; refresh(); }
  lastTick = now;
}
let dayShown = today();
function notify(f) {
  const title = titleOf(f.e), body = firedWords(f, f.e), at = { view: 'event', cal: f.c, id: f.e.id, day: f.day, from: 'day', ring: true };
  const b = el('div', { class: 'banner' }, el('button', { class: 'go', onclick: () => { b.remove(); $('#settingsPane').classList.add('hidden'); if (cals.has(f.c) && cals.get(f.c).events.has(f.e.id)) go(at); } }, el('b', {}, title), el('small', {}, body)), el('button', { class: 'icon-btn', 'aria-label': 'Chiudi', onclick: () => b.remove() }, icon('x')));
  $('#banners').append(b);
  system(title, { body, tag: `${f.e.id}-${f.ts}`, data: at });
}
function system(title, o) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || (own() && PUSH_URL)) return; // with push the service sends it
  o = { icon: 'icon-192.png', ...o };
  if (swReg) swReg.showNotification(title, o).catch(() => {}); else try { new Notification(title, o); } catch {}
}
setInterval(tick, 5000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { lockNow(); if (push.timer && push.mine) feedAll(); if (synced() && pending()) syncNow(); return; } if (locked()) unlock(true); if (synced()) { net.stale = true; syncNow(); } tick(); });
addEventListener('online', () => syncNow());
function syncHint() { if (synced()) scheduleSync(800); }

/* =================== files in and out =================== */
const stamp = () => iso(today());
const fileName = s => s.replace(/[\\/:*?"<>|#&'\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || 'Calendario';
async function deliver(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (window.claude && window.claude.use) { // the trial page inside Claude
    const d = await window.claude.use('downloads');
    if (d) { try { await d.save({ filename: name, data: blob }); } catch (e) { console.error(e); } return; }
  }
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file] }).catch(() => {}); return; }
  const a = el('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const forExport = c => ({ name: c.name, color: c.color, list: evList(c).sort((a, b) => a.date < b.date ? -1 : 1) });
function uniqueNames(list, ext) { const used = new Set(); return list.map(c => { const b = fileName(c.name); let n = b; for (let i = 2; used.has(n.toLowerCase()); i++) n = `${b} ${i}`; used.add(n.toLowerCase()); return n + ext; }); }
async function exportDialog(ids) {
  let on = new Set(ids), fmt = 'ics'; const all = ids.length > 1 ? calendars() : [cals.get(ids[0])];
  const hint = el('p', { class: 'hint' }), tell = () => { hint.textContent = fmt === 'ics' ? 'Per Google Calendar, Calendario di Apple, Outlook e simili. Conserva ripetizioni e avvisi.' + (on.size > 1 ? ' Riceverai un archivio .zip con un file per calendario.' : '') : 'Per Excel e Fogli Google. Le ripetizioni e gli avvisi sono solo descritti a parole: per spostare un calendario usa .ics.'; };
  const f = el('div'); const drawF = () => { f.replaceChildren(seg([['ics', 'Calendario (.ics)'], ['csv', 'Tabella (.csv)']], fmt, k => { fmt = k; drawF(); tell(); }, 'Formato')); }; drawF(); tell();
  const ok = await ask({ title: all.length > 1 ? 'Esporta calendari' : `Esporta “${all[0].name}”`, body: el('div', {}, all.length > 1 ? all.map(c => { const r = el('button', { class: 'row', role: 'checkbox', 'aria-checked': 'true', style: tint(c.color) + ';border:0;background:none;gap:12px;text-align:left', onclick: () => { on.has(c.id) ? on.delete(c.id) : on.add(c.id); r.setAttribute('aria-checked', String(on.has(c.id))); tell(); } }, el('span', { class: 'box' }, icon('check')), el('span', { style: 'flex:1' }, c.name), el('span', { class: 'hint', style: 'margin:0' }, plural(c.events.size, 'evento', 'eventi'))); return r; }) : null, el('span', { class: 'lb' }, 'Formato'), f, hint),
    buttons: [CANCEL, { label: 'Esporta', value: 'ok', primary: true, check: () => on.size > 0 || (toast('Scegli almeno un calendario', true), false) }] });
  if (!ok) return;
  const list = all.filter(c => on.has(c.id)).map(forExport);
  if (fmt === 'csv') deliver(list.length > 1 ? `Calendari ${stamp()}.csv` : fileName(list[0].name) + '.csv', toCSV(list), 'text/csv');
  else if (list.length === 1) deliver(fileName(list[0].name) + '.ics', toICS(list[0]), 'text/calendar');
  else { const n = uniqueNames(list, '.ics'); deliver(`Calendari ${stamp()}.zip`, makeZip(list.map((c, i) => ({ name: n[i], text: toICS(c) })))); }
}
// everything: one .ics per calendar, readable by other programs, plus what only this app knows
function exportArchive() {
  const list = calendars(), n = uniqueNames(list, '.ics');
  const man = { app: 'calendario', version: 1, exported: new Date().toISOString(), settings: { accent: prefs.accent, colors: prefs.colors, tz: prefs.tz }, calendars: list.map((c, i) => ({ file: n[i], id: c.id, name: c.name, color: c.color, hidden: c.hidden, muted: c.muted, order: c.order })) };
  deliver(`Archivio calendario ${stamp()}.zip`, makeZip([{ name: 'calendario.json', text: JSON.stringify(man, null, 1) }, ...list.map((c, i) => ({ name: n[i], text: toICS(forExport(c)) }))]));
}
let importInto = null;
function pickFiles(into = null) { importInto = into; const f = $('#fileIn'); f.value = ''; f.click(); }
$('#fileIn').addEventListener('change', e => { const l = [...e.target.files], into = importInto; importInto = null; e.target.value = ''; if (l.length) importFiles(l, into); });
addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); importFiles([...e.dataTransfer.files]); } });
const decode = b => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };
async function importFiles(list, into = null) {
  const found = [], bad = []; let man = null;
  const read = (name, bytes) => {
    const base = name.split('/').pop().replace(/\.[^.]+$/, '').replace(/_?[\w.+-]+@[\w.-]+$/, '') || name, text = decode(bytes);
    try {
      if (/\.csv$/i.test(name) || (!/\.ics$/i.test(name) && !/BEGIN:VCALENDAR/i.test(text))) for (const c of parseCSV(text)) found.push({ ...c, name: c.name || base, file: name });
      else { const c = parseICS(text); found.push({ ...c, name: c.name || base, file: name }); }
    } catch (err) { console.error(name, err); bad.push(name.split('/').pop()); }
  };
  for (const f of list) {
    const buf = await f.arrayBuffer(), u = new Uint8Array(buf);
    if (u[0] === 0x50 && u[1] === 0x4b) {
      try { for (const z of await readZip(buf)) { if (z.name === 'calendario.json') try { man = JSON.parse(decode(z.bytes)); } catch {} else if (/\.(ics|csv)$/i.test(z.name) && !/^__MACOSX|\/\./.test(z.name) && z.bytes) read(z.name, z.bytes); } } catch (err) { console.error(err); bad.push(f.name); }
    } else read(f.name, u);
  }
  if (man && man.app === 'calendario' && Array.isArray(man.calendars)) return importArchive(man, found);
  if (!found.length) { toast(bad.length ? `Non riesco a leggere ${bad.join(', ')}` : 'Nessun calendario nel file', true); return; }
  const rows = found.map(c => {
    const same = calendars().find(x => collator.compare(x.name, c.name) === 0);
    return { c, to: into && cals.has(into) && found.length === 1 ? into : same ? same.id : '' };
  });
  const ok = await ask({ title: 'Importa', text: 'Gli eventi già importati in passato vengono aggiornati, non duplicati.', body: el('div', {}, rows.map(r => el('label', { class: 'lb' }, `${r.c.name}: ${plural(r.c.events.length, 'evento', 'eventi')}`, el('div', { style: 'margin-top:6px;font-weight:400' }, sel([['', `Nuovo calendario “${r.c.name}”`], ...calendars().map(x => [x.id, `Aggiungi a “${x.name}”`])], r.to, k => { r.to = k; }, 'Destinazione di ' + r.c.name)))),
    bad.length ? el('div', { class: 'warn' }, `Non letti: ${bad.join(', ')}`) : null), buttons: [CANCEL, { label: 'Importa', value: 'ok', primary: true }] });
  if (!ok) return;
  let n = 0, upd = 0, skip = 0;
  for (const r of rows) {
    let c = cals.get(r.to); if (!c) c = newCal(r.c.name, r.c.color || null);
    skip += r.c.skipped; for (const e of r.c.events) { if (c.events.has(e.id)) upd++; else n++; }
    putEvents(c, r.c.events);
  }
  refresh();
  toast(`${plural(n, 'evento importato', 'eventi importati')}${upd ? `, ${upd} aggiornati` : ''}${skip ? `, ${skip} saltati` : ''}`);
}
async function importArchive(man, found) {
  const total = found.reduce((s, c) => s + c.events.length, 0);
  const how = await ask({ title: 'Ripristinare l’archivio?', text: `Contiene ${plural(man.calendars.length, 'calendario', 'calendari')} con ${plural(total, 'evento', 'eventi')}, e le impostazioni. Puoi unirlo a quello che c’è già oppure sostituire tutto: in questo caso i calendari attuali vengono eliminati.`, stack: true, buttons: [{ label: 'Unisci', value: 'merge', primary: true }, { label: 'Sostituisci tutto', value: 'replace', danger: true }, CANCEL] });
  if (!how) return;
  if (how === 'replace') for (const c of calendars()) removeCal(c);
  for (const m of man.calendars) {
    const f = found.find(x => x.file === m.file); if (!f || !/^[\w-]+$/.test(m.id || '')) continue;
    const c = cals.get(m.id) || newCal('', null, { id: m.id });
    Object.assign(c, { name: String(m.name || f.name), color: isHex(m.color) ? m.color : c.color, hidden: !!m.hidden, muted: !!m.muted, order: Number(m.order) || c.order, updated: Date.now() });
    putEvents(c, f.events);
  }
  const s = man.settings || {}; savePrefs({ accent: isHex(s.accent) ? s.accent : null, colors: (Array.isArray(s.colors) ? s.colors : []).filter(isHex), tz: tzOk(s.tz) ? s.tz : null });
  if (!$('#settingsPane').classList.contains('hidden')) renderSettings();
  if (state.view !== 'month' && state.view !== 'cals') go({ view: 'month' }, true); else refresh();
  toast('Archivio ripristinato');
}

/* =================== settings =================== */
const VERSION = '/*VERSION*/'; // filled in by build.py with the number in sw.js
let setAnim = null;
const trial = () => !!(window.claude && window.claude.use); // the page is open inside Claude, not at its own address
function openSettings() {
  const p = $('#settingsPane'); if (setAnim) { const a = setAnim; setAnim = null; a.cancel(); p.classList.remove('closing-pane'); }
  const was = p.classList.contains('hidden'); p.classList.remove('hidden'); prepPkce(); renderSettings();
  if (was && motion && !reduced()) p.animate(wide() ? [{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }] : [{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: wide() ? 160 : 410, easing: EASE });
}
function hideSettings() {
  const p = $('#settingsPane'); if (p.classList.contains('hidden') || setAnim) return; refresh();
  if (reduced()) { p.classList.add('hidden'); return; }
  const a = setAnim = p.animate(wide() ? [{ opacity: 1 }, { opacity: 0, transform: 'scale(.98)' }] : [{ transform: 'none' }, { transform: 'translateX(100%)' }], { duration: wide() ? 120 : 330, easing: 'cubic-bezier(.4,0,.6,1)' });
  p.classList.add('closing-pane');
  a.onfinish = () => { if (setAnim !== a) return; setAnim = null; p.classList.remove('closing-pane'); p.classList.add('hidden'); };
}
$('#setBtn').addEventListener('click', openSettings); $('#setBack').addEventListener('click', hideSettings);
function renderSettings() {
  const group = (t, ...k) => el('div', { class: 'group' }, el('h3', {}, t), ...k), hint = t => el('p', { class: 'hint' }, t);
  const repo = el('input', { type: 'text', id: 'repoIn', value: cfg.repo, placeholder: 'utente/calendario', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off' });
  const tok = el('input', { type: 'password', id: 'tokIn', value: cfg.token, placeholder: 'github_pat_…', autocomplete: 'off' });
  const showB = el('button', { type: 'button', class: 'pill-btn flat fix', onclick: () => { const s = tok.type === 'password'; tok.type = s ? 'text' : 'password'; showB.textContent = s ? 'Nascondi' : 'Mostra'; } }, 'Mostra');
  $('#setBody').replaceChildren(
    group("Colore d'accento", colorPicker(prefs.accent, h => savePrefs({ accent: h }), true)),
    group('Fuso orario degli eventi', el('button', { type: 'button', class: 'pill-btn flat', id: 'prefTz', onclick: async () => { const z = await pickZone('Fuso orario degli eventi', prefs.tz || '', [{ z: '', label: 'Del dispositivo · ' + cityIt(DEV_TZ), off: offsetOf(DEV_TZ) }]); if (z == null || z === (prefs.tz || '')) return; savePrefs({ tz: z || null }); state.vtz = null; dataChanged(); refresh(); renderSettings(); } }, prefs.tz ? zoneLabel(prefs.tz) : 'Del dispositivo · ' + zoneLabel(DEV_TZ)),
      hint('Gli orari di tutti gli eventi e delle notifiche si intendono in questo fuso. Gli eventi non vengono modificati.')),
    pushGroup(),
    group('Archivio completo', hint('Tutti i calendari e le impostazioni dell’app in un solo file .zip. Le credenziali non vengono mai incluse.'),
      el('div', { class: 'row-btns' }, el('button', { class: 'primary', id: 'expAll', onclick: exportArchive }, 'Esporta tutto'), el('button', { onclick: () => pickFiles() }, 'Importa archivio…'))),
    group('Sincronizzazione', el('div', { class: 'state' + (synced() ? '' : ' local') }, isDbx() ? `Collegato a Dropbox${cfg.dbx.email ? ` (${cfg.dbx.email})` : ''}` : isGH() ? `Collegato a GitHub (${cfg.repo})` : 'Solo su questo dispositivo'),
      synced() ? null : hint('I calendari sono salvati solo in questo browser. Esporta l’archivio ogni tanto' + (trial() ? '.' : ', oppure collega un servizio: gli eventi che hai qui verranno caricati.')),
      isGH() && LS.get('private', true) === false ? el('div', { class: 'warn' }, `Attenzione: ${cfg.repo} è pubblico, chiunque può leggere i tuoi eventi. Rendilo privato su GitHub.`) : null,
      trial() ? el('div', { class: 'warn' }, 'In questa pagina di prova la sincronizzazione non può funzionare: si potrà collegare quando l’app sarà sul suo indirizzo definitivo.') : null,
      trial() ? null : DBX_KEY && !isDbx() ? el('div', { class: 'row-btns' }, el('button', { class: isGH() ? '' : 'primary', id: 'dbxBtn', onclick: () => connectDropbox() }, isGH() ? 'Passa a Dropbox' : 'Collega Dropbox')) : null,
      trial() ? null : el('details', { open: isGH() }, el('summary', {}, 'Repository GitHub'), el('label', { class: 'lb' }, 'Repository (utente/nome)', repo), el('span', { class: 'lb' }, 'Token di accesso'), el('div', { class: 'cols' }, tok, showB),
        el('div', { class: 'row-btns' }, el('button', { class: 'primary', id: 'ghBtn', onclick: e => connectGH(repo.value, tok.value, e.currentTarget) }, 'Salva e collega')),
        el('ol', {}, ['Crea un repository privato, per esempio «calendario».', 'Su GitHub: Settings → Developer settings → Fine-grained tokens → Generate new token.', 'In «Repository access» scegli solo quel repository; in «Permissions» imposta Contents su «Read and write».', 'Copia il token e incollalo qui. Resta solo su questo dispositivo.'].map(t => el('li', {}, t)))),
      synced() ? el('div', { class: 'row-btns' }, el('button', { class: 'danger', id: 'offBtn', onclick: disconnect }, 'Scollega')) : null),
    ...(trial() ? [] : [mirrorGroup(), lockGroup()]),
    el('div', { class: 'group about', id: 'about' }, el('img', { src: 'icon-192.png', alt: '' }), el('div', {}, el('h3', {}, 'Calendario'), el('p', { class: 'hint' }, 'Versione ' + VERSION), el('p', { class: 'hint' }, 'Creato da Frederic Bontemps'))));
}
function mirrorGroup() {
  const m = cfg.mirror, box = el('div', { class: 'group', id: 'mirrorGroup' }, el('h3', {}, 'Copia di sicurezza'),
    el('p', { class: 'hint' }, 'Ogni modifica viene inviata anche a un secondo servizio, come copia sempre aggiornata. L’app non la rilegge mai: i file cambiati lì vengono sovrascritti.'));
  if (m) {
    box.append(el('div', { class: 'state', style: 'margin-top:10px' }, m.kind === 'github' ? `Copia su GitHub (${m.repo})` : `Copia su Dropbox${m.email ? ` (${m.email})` : ''}`),
      el('p', { class: 'hint', id: 'mirrorWhen' }, mirror.running ? 'Copia in corso…' : mirror.err || (mirror.at ? 'Ultima copia: ' + new Date(mirror.at).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' }) : 'Non ancora copiato')),
      el('div', { class: 'row-btns' }, el('button', { id: 'mirrorNow', onclick: () => { mirror.sig = null; mirror.err = null; if (synced() && !net.loaded) syncNow(); else mirrorNow(); } }, 'Copia ora'), el('button', { class: 'danger', id: 'mirrorStop', onclick: () => stopMirror() }, 'Interrompi la copia')));
    return box;
  }
  if (DBX_KEY && !isDbx()) box.append(el('div', { class: 'row-btns' }, el('button', { id: 'mirrorDbx', onclick: () => connectDropbox('mirror') }, 'Copia su Dropbox')));
  if (!isGH()) {
    const repo = el('input', { type: 'text', id: 'mRepo', placeholder: 'utente/calendario-copia', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off' }), tok = el('input', { type: 'password', id: 'mTok', placeholder: 'github_pat_…', autocomplete: 'off' });
    box.append(el('details', { id: 'mirrorGh' }, el('summary', {}, 'Copia su un repository GitHub'), el('label', { class: 'lb' }, 'Repository (utente/nome)', repo), el('label', { class: 'lb' }, 'Token di accesso', tok),
      el('p', { class: 'hint' }, 'Usa un repository privato e un token che possa leggere e scrivere solo lì (Contents: Read and write). Il token resta su questo dispositivo.'),
      el('div', { class: 'row-btns' }, el('button', { class: 'primary', id: 'mirrorGhBtn', onclick: e => mirrorToGH(repo.value, tok.value, e.currentTarget) }, 'Avvia la copia'))));
  }
  return box;
}
function showMirror() { const g = $('#mirrorGroup'); if (g) g.replaceWith(mirrorGroup()); }
const repoName = r => r.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/*$/, '');
async function mirrorToGH(repo, token, btn) {
  repo = repoName(repo); token = token.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return toast('Scrivi il repository come utente/nome', true);
  if (!token) return toast('Incolla il token', true);
  btn.disabled = true;
  try {
    const i = await ghClient(() => ({ repo, token })).req('GET', '');
    if (!i.private) return toast(`${repo} è pubblico: rendilo privato prima di usarlo per la copia`, true);
    startMirror({ kind: 'github', repo, token });
  } catch (e) { toast(errText(e, false), true); } finally { btn.disabled = false; }
}

/* =================== lock with Face ID / Touch ID / fingerprint (a passkey of this device), off by default =================== */
const lockCfg = () => LS.get('lock', null); // { id }
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function lockAvailable() { try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; } }
async function verifyOwner(signal) {
  const res = await navigator.credentials.get({ signal, publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, timeout: 60000, userVerification: 'required', allowCredentials: [{ type: 'public-key', id: fromB64url(lockCfg().id) }] } });
  if (!res || !(new Uint8Array(res.response.authenticatorData)[32] & 4)) throw new DOMException('not verified', 'NotAllowedError'); // the "user verified" flag
}
let unlocking = null; // the pending check, if any
function lockNow() { if (!lockCfg() || unlocking) return; if (document.activeElement) document.activeElement.blur(); document.documentElement.classList.add('locked'); $('#lockErr').textContent = ''; }
async function unlock(auto = false) {
  if (!lockCfg()) { document.documentElement.classList.remove('locked'); return; }
  if (unlocking) { if (auto) return; unlocking.abort(); } // a tap replaces a check still waiting
  const ctl = unlocking = new AbortController(), t0 = Date.now();
  try { await verifyOwner(ctl.signal); document.documentElement.classList.remove('locked'); $('#lockErr').textContent = ''; }
  catch { if (!ctl.signal.aborted && !(auto && Date.now() - t0 < 1500)) $('#lockErr').textContent = 'Non sbloccato: riprova.'; } // refused at once without a tap: just wait for the button
  finally { if (unlocking === ctl) unlocking = null; }
}
function lockGroup() {
  const on = !!lockCfg(), sw = el('button', { type: 'button', class: 'switch', id: 'lockSw', role: 'checkbox', 'aria-checked': String(on), onclick: () => setLock(sw) }, el('span', {}, apple ? 'Chiedi Face ID o Touch ID all’apertura dell’app' : 'Chiedi impronta o volto all’apertura dell’app'), el('i'));
  const box = el('div', { class: 'group hidden', id: 'lockGroup' }, el('h3', {}, 'Sicurezza'), sw, el('p', { class: 'hint' }, 'Viene chiesto ogni volta che torni nell’app. Vale solo per questo dispositivo.'));
  lockAvailable().then(ok => box.classList.toggle('hidden', !(ok && (matchMedia('(pointer: coarse)').matches || on))));
  return box;
}
async function setLock(sw) {
  if (lockCfg()) { try { await verifyOwner(); LS.del('lock'); toast('Blocco disattivato'); } catch { toast('Per disattivare il blocco serve la verifica', true); } sw.setAttribute('aria-checked', String(!!lockCfg())); return; }
  const name = 'Calendario: blocco';
  try {
    const c = await navigator.credentials.create({ publicKey: { rp: { name, id: location.hostname }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name }, challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' }, timeout: 60000, attestation: 'none' } });
    LS.set('lock', { id: b64url(new Uint8Array(c.rawId)) }); toast('Blocco attivo: verrà chiesto ogni volta che torni nell’app');
  } catch (e) { if (!(e && e.name === 'NotAllowedError')) toast('Non riesco ad attivare il blocco: ' + ((e && e.message) || e), true); }
  sw.setAttribute('aria-checked', String(!!lockCfg()));
}
$('#unlockBtn').addEventListener('click', () => unlock(false));
$('#lockReset').addEventListener('click', async () => {
  const ok = await ask({ overlock: true, title: 'Azzerare l’app su questo dispositivo?', text: 'Per togliere il blocco senza sbloccare, l’app cancella tutto quello che conserva qui: i calendari, l’accesso a GitHub o Dropbox e le impostazioni. I calendari su GitHub o Dropbox non vengono toccati; quelli salvati solo su questo dispositivo andrebbero persi.', buttons: [CANCEL, { label: 'Cancella e azzera', value: 'ok', danger: true }] });
  if (!ok) return;
  await pushOff(); clearTimeout(syncTimer); await store.run('readwrite', x => x.clear()).catch(() => {});
  try { Object.keys(localStorage).filter(k => k.startsWith('cal.')).forEach(k => localStorage.removeItem(k)); } catch {}
  draft = null; location.reload();
});
async function connectGH(repo, token, btn) {
  repo = repoName(repo); token = token.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return toast('Scrivi il repository come utente/nome', true);
  if (!token) return toast('Incolla il token', true);
  const old = { ...cfg }; Object.assign(cfg, { repo, token, dbx: null, branch: null }); btn.disabled = true;
  try { const i = await gh.req('GET', ''); LS.set('private', !!i.private); } catch (e) { const m = errText(e); Object.assign(cfg, old); btn.disabled = false; return toast(m, true); }
  if (cfg.mirror && cfg.mirror.kind === 'github') stopMirror(true);
  if (old.dbx) { revoke(dbx); dbx.access = null; }
  LS.set('repo', repo); LS.set('token', token); LS.del('dbx');
  if (old.repo !== repo || !old.token || old.dbx) { if (old.token || old.dbx) await leaveGroup(); detachFiles(); }
  toast(`Collegato a ${repo}`); renderSettings(); syncNow();
}
async function disconnect() {
  if (!await ask({ title: 'Scollegare questo dispositivo?', text: 'I calendari restano sia qui sia sul servizio, ma non si aggiorneranno più a vicenda. Le credenziali vengono tolte da questo dispositivo.', buttons: [CANCEL, { label: 'Scollega', value: 'ok', danger: true }] })) return;
  clearTimeout(syncTimer);
  if (isDbx()) revoke(dbx);
  Object.assign(cfg, { token: '', dbx: null }); LS.del('token'); LS.del('dbx'); dbx.access = null;
  await leaveGroup(); detachFiles(); renderSettings(); showNet();
}
/* ---------- Dropbox sign-in (PKCE); from the Home screen icon the code is pasted by hand ---------- */
let pkce = null;
async function prepPkce() {
  if (pkce || !DBX_KEY || !(crypto && crypto.subtle)) return;
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  pkce = { verifier, challenge: b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))), state: b64url(crypto.getRandomValues(new Uint8Array(12))) };
}
const homeApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function connectDropbox(purpose = 'main') {
  if (!pkce) return prepPkce();
  const p = pkce, paste = homeApp(); pkce = null;
  const url = 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: DBX_KEY, response_type: 'code', code_challenge: p.challenge, code_challenge_method: 'S256', token_access_type: 'offline', ...(paste ? {} : { state: p.state, redirect_uri: location.origin + location.pathname }) });
  if (!paste) { LS.set('pkce', { ...p, purpose }); location.assign(url); return; }
  window.open(url, '_blank');
  const inp = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off' });
  const ok = await ask({ title: 'Collega Dropbox', text: 'Nella pagina di Dropbox che si è aperta accedi e tocca «Consenti», poi copia il codice e incollalo qui.', body: el('label', { class: 'lb' }, 'Codice', inp), buttons: [CANCEL, { label: 'Collega', value: 'ok', primary: true }] });
  prepPkce(); if (ok && inp.value.trim()) finishDropbox(inp.value.trim(), p.verifier, null, purpose);
}
async function finishDropbox(code, verifier, redirect, purpose = 'main') {
  let d; try {
    const res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', cache: 'no-store', body: new URLSearchParams({ code, grant_type: 'authorization_code', code_verifier: verifier, client_id: DBX_KEY, ...(redirect ? { redirect_uri: redirect } : {}) }) });
    d = await res.json(); if (!res.ok || !d.refresh_token) throw 0;
  } catch { toast('Dropbox non ha accettato il collegamento: riprova', true); return; }
  if (purpose === 'mirror') {
    const m = { kind: 'dropbox', refresh: d.refresh_token, email: '' }, x = dbxClient(() => m); x.access = d.access_token; x.exp = Date.now() + (d.expires_in || 14400) * 1000;
    try { m.email = (await x.call('rpc', 'users/get_current_account')).email || ''; } catch {}
    startMirror(m); openSettings(); return;
  }
  if (cfg.mirror && cfg.mirror.kind === 'dropbox') stopMirror(true);
  const had = synced();
  Object.assign(cfg, { token: '', dbx: { refresh: d.refresh_token, email: '' } }); LS.del('token'); dbx.access = d.access_token; dbx.exp = Date.now() + (d.expires_in || 14400) * 1000;
  try { cfg.dbx.email = (await dbx.call('rpc', 'users/get_current_account')).email || ''; } catch {}
  LS.set('dbx', cfg.dbx); if (had) await leaveGroup(); detachFiles(); toast('Collegato a Dropbox'); openSettings(); syncNow();
}

/* =================== start =================== */
addEventListener('keydown', e => {
  if (locked() || $('.scrim:not(.closing)')) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
  if (e.key === 'Escape') { if (!$('#settingsPane').classList.contains('hidden')) hideSettings(); else if (state.view === 'event') back(); return; }
  if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter') && state.view === 'event') { e.preventDefault(); if (!$('#evSave').disabled) $('#evSave').click(); return; }
  if (!typing && state.view === 'month' && !e.ctrlKey && !e.metaKey && !e.altKey && $('#settingsPane').classList.contains('hidden')) { if (e.key === 'ArrowLeft' || e.key === 'PageUp') step(-1); if (e.key === 'ArrowRight' || e.key === 'PageDown') step(1); }
});
WIDE.addEventListener('change', () => { calSig = ''; if (wide() && state.view === 'cals') go({ view: 'month' }, true); else refresh(); });
addEventListener('beforeunload', e => { if (draftChanged()) e.preventDefault(); });
// the iPhone ignores the page's request not to be zoomed, but lets the gesture itself be refused
for (const g of ['gesturestart', 'gesturechange']) document.addEventListener(g, e => e.preventDefault(), { passive: false });
async function start() {
  const T = parts(today()); state.y = T.y; state.m = T.m; state.sel = today();
  const okDb = await store.open();
  for (const r of (await store.all().catch(() => null)) || []) { files.set(r.path, r); if (!r.deleted) load(r.path, r.text); }
  occCache.clear(); rev++; fireCache = null; calSig = ''; // the month may have been drawn already, empty, while the data were loading
  if (!okDb) toast('Questo browser non permette di salvare i dati: quello che scrivi andrà perso alla chiusura', true);
  else if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  // the copy on this device has vanished (browser data cleared): an empty app must not overwrite the backup
  if (!files.size && cfg.mirror && !synced()) { stopMirror(true); toast('I dati di questo dispositivo non ci sono più: ho fermato la copia di sicurezza per non rovinarla. Per recuperarli collega quel servizio in Sincronizzazione.', true); }
  // a first calendar to start with; the same id everywhere, so two new devices do not make two of them
  if (!files.size) saveCal(newCal('Personale', '#3584e4', { id: 'personale', updated: 1 }));
  const q = new URLSearchParams(location.search);
  if (q.has('code') || q.has('error')) { const p = LS.get('pkce', null); LS.del('pkce'); history.replaceState(null, '', location.pathname); if (q.get('code') && p && p.state === q.get('state')) finishDropbox(q.get('code'), p.verifier, location.origin + location.pathname, p.purpose); }
  const m = location.hash.match(/^#apri=(.+)$/); let open = null;
  if (m) { try { open = { ...JSON.parse(decodeURIComponent(m[1])), ring: true }; } catch {} history.replaceState(history.state, '', location.pathname); }
  const h = history.state;
  if (h && h.view && h.view !== 'event') show(h);
  else try { if (!h && !wide()) { history.replaceState({ view: 'cals' }, ''); history.pushState({ view: 'month', up: true }, ''); } else history.replaceState({ view: 'month', up: !!(h && h.up) }, ''); show({ view: 'month' }); } catch { show({ view: 'month' }); }
  setTimeout(() => { motion = true; document.body.classList.add('moving'); }, 300);
  const find = () => { if (open && cals.has(open.cal) && cals.get(open.cal).events.has(open.id)) { go(open); open = null; } };
  find();
  if (locked()) unlock(true);
  if (synced()) syncNow().then(find); else { scheduleMirror(1500); schedulePush(1000); }
  setInterval(() => schedulePush(0), 6 * 36e5);
  setTimeout(pushDefault, 900);
}
if ('serviceWorker' in navigator && !window.claude && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => { swReg = r; }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { const s = e.data && e.data.open; if (s && cals.has(s.cal) && cals.get(s.cal).events.has(s.id)) go({ ...s, ring: true }); });
}
start();
</script>
</body>
</html>
