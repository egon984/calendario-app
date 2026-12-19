/* =================== dates =================== */
// a day is the number of days since 1970-01-01, so there is no time zone or daylight saving in the sums
const DAY = 864e5;
const p2 = x => String(x).padStart(2, '0');
const ymd = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY); // m from 1; out-of-range values roll over
const dn = iso => ymd(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10));
const parts = n => { const d = new Date(n * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
const iso = n => { const x = parts(n); return `${String(x.y).padStart(4, '0')}-${p2(x.m)}-${p2(x.d)}`; };
const wdOf = n => (((n + 3) % 7) + 7) % 7 + 1; // 1 Monday … 7 Sunday
const dim = (y, m) => ymd(y, m + 1, 1) - ymd(y, m, 1);
const today = () => { if (EVTZ) return local(Date.now(), EVTZ).day; const d = new Date(); return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
const isIso = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && iso(dn(s)) === s;
const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const WDAYS = ['', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const longDate = (n, year = true) => { const x = parts(n); return `${WDAYS[wdOf(n)]} ${x.d} ${MONTHS[x.m - 1]}${year ? ' ' + x.y : ''}`; };
const medDate = n => { const x = parts(n); return `${x.d} ${MONTHS[x.m - 1]} ${x.y}`; };
const joinAnd = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];

/* =================== repetition (RFC 5545 rules, on whole days) =================== */
const WD = ['', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const ruleCache = new Map();
function parseRule(str) {
  let r = ruleCache.get(str);
  if (r) return r;
  const kv = {};
  for (const p of str.split(';')) { const i = p.indexOf('='); if (i > 0) kv[p.slice(0, i).trim().toUpperCase()] = p.slice(i + 1).trim().toUpperCase(); }
  const nums = s => s ? s.split(',').map(Number).filter(Number.isInteger) : null;
  r = {
    freq: kv.FREQ, n: Math.max(1, parseInt(kv.INTERVAL, 10) || 1), count: parseInt(kv.COUNT, 10) || null,
    until: /^\d{8}/.test(kv.UNTIL || '') ? dn(`${kv.UNTIL.slice(0, 4)}-${kv.UNTIL.slice(4, 6)}-${kv.UNTIL.slice(6, 8)}`) : null,
    byday: kv.BYDAY ? kv.BYDAY.split(',').map(x => { const m = x.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/); return m && { ord: +(m[1] || 0), wd: WD.indexOf(m[2]) }; }).filter(Boolean) : null,
    bymonthday: nums(kv.BYMONTHDAY), bymonth: nums(kv.BYMONTH), bysetpos: nums(kv.BYSETPOS),
    wkst: Math.max(1, WD.indexOf(kv.WKST || 'MO')),
    ok: /^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(kv.FREQ || '') && !['BYHOUR', 'BYMINUTE', 'BYSECOND', 'BYWEEKNO', 'BYYEARDAY'].some(k => kv[k] && kv[k].includes(',') || (k === 'BYWEEKNO' || k === 'BYYEARDAY') && kv[k]),
  };
  if (ruleCache.size > 5000) ruleCache.clear();
  ruleCache.set(str, r);
  return r;
}
// the days of one stretch (a month, or a whole year) that the rule picks
function pick(first, len, r, defDay) {
  const last = first + len - 1;
  let out = [];
  if (r.bymonthday) {
    for (const d of r.bymonthday) { const x = d > 0 ? first + d - 1 : last + d + 1; if (x >= first && x <= last) out.push(x); }
    if (r.byday) out = out.filter(x => r.byday.some(b => b.wd === wdOf(x)));
  } else if (r.byday) {
    for (const b of r.byday) {
      const f = first + (b.wd - wdOf(first) + 7) % 7, l = last - (wdOf(last) - b.wd + 7) % 7;
      if (b.ord > 0) { const x = f + (b.ord - 1) * 7; if (x <= last) out.push(x); }
      else if (b.ord < 0) { const x = l + (b.ord + 1) * 7; if (x >= first) out.push(x); }
      else for (let x = f; x <= last; x += 7) out.push(x);
    }
  } else if (defDay <= len) out.push(first + defDay - 1);
  return [...new Set(out)].sort((a, b) => a - b);
}
const setpos = (list, pos) => pos ? [...new Set(pos.map(p => p > 0 ? list[p - 1] : list[list.length + p]).filter(x => x !== undefined))].sort((a, b) => a - b) : list;
// the days between a and b (included) on which the event happens
function expand(ev, a, b) {
  const s = dn(ev.date);
  if (!ev.rrule) return s >= a && s <= b ? [s] : [];
  const r = parseRule(ev.rrule), out = [];
  const ex = new Set((ev.ex || []).map(dn));
  const from = Math.max(a, s), end = Math.min(b, r.until != null ? r.until : Infinity);
  if (end < from) return out;
  const add = x => { if (x >= from && x <= end && !ex.has(x)) out.push(x); };
  const S = parts(s), F = parts(from);
  const inMonth = m => !r.bymonth || r.bymonth.includes(m);
  if (r.freq === 'DAILY') {
    for (let x = s + Math.ceil((from - s) / r.n) * r.n; x <= end; x += r.n) {
      const P = parts(x);
      if (!inMonth(P.m) || (r.byday && !r.byday.some(d => d.wd === wdOf(x)))) continue;
      if (r.bymonthday && !r.bymonthday.some(d => d === P.d || d === P.d - dim(P.y, P.m) - 1)) continue;
      add(x);
    }
  } else if (r.freq === 'WEEKLY') {
    const off = d => (d - r.wkst + 7) % 7;
    const w0 = s - off(wdOf(s)), step = 7 * r.n;
    const days = [...new Set((r.byday || [{ wd: wdOf(s) }]).map(d => off(d.wd)))].sort((x, y) => x - y);
    for (let w = w0 + Math.max(0, Math.floor((from - w0) / step)) * step; w <= end; w += step)
      for (const x of setpos(days, r.bysetpos)) if (inMonth(parts(w + x).m)) add(w + x);
  } else if (r.freq === 'MONTHLY') {
    const m0 = S.y * 12 + S.m - 1, mf = F.y * 12 + F.m - 1;
    for (let m = m0 + Math.floor((mf - m0) / r.n) * r.n; ; m += r.n) {
      const y = Math.floor(m / 12), mo = m % 12 + 1, first = ymd(y, mo, 1);
      if (first > end) break;
      if (inMonth(mo)) setpos(pick(first, dim(y, mo), r, S.d), r.bysetpos).forEach(add);
    }
  } else if (r.freq === 'YEARLY') {
    for (let y = S.y + Math.floor((F.y - S.y) / r.n) * r.n; ymd(y, 1, 1) <= end; y += r.n) {
      let set;
      if (!r.bymonth && r.byday && !r.bymonthday) set = pick(ymd(y, 1, 1), ymd(y + 1, 1, 1) - ymd(y, 1, 1), r, 0);
      else set = (r.bymonth || (r.bymonthday ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [S.m])).flatMap(mo => pick(ymd(y, mo, 1), dim(y, mo), r, S.d)).sort((p, q) => p - q);
      setpos(set, r.bysetpos).forEach(add);
    }
  }
  return out;
}
// the first day from n on (null if there is none)
function nextOcc(ev, n) {
  const s = dn(ev.date);
  if (!ev.rrule) return s >= n ? s : null;
  n = Math.max(n, s);
  for (let a = n, len = 70; a - n < 45000; a += len + 1, len *= 4) { const x = expand(ev, a, a + len); if (x.length) return x[0]; }
  return null;
}
// the last day before n (null if there is none)
function prevOcc(ev, n) {
  const s = dn(ev.date);
  if (!ev.rrule) return s < n ? s : null;
  const u = parseRule(ev.rrule).until;
  for (let b = Math.min(n - 1, u != null ? u : Infinity), len = 70; b >= s; b -= len + 1, len *= 4) { const x = expand(ev, b - len, b); if (x.length) return x[x.length - 1]; }
  return null;
}
const withUntil = (rule, day) => { // day: number or null
  const base = rule.split(';').filter(p => !/^(UNTIL|COUNT)=/i.test(p)).join(';');
  return day == null ? base : base + ';UNTIL=' + iso(day).replace(/-/g, '');
};
// "for N times" becomes an end date, which is the only kind of end the app shows
function dropCount(ev) {
  const r = parseRule(ev.rrule);
  if (!r.count) return ev.rrule;
  const bare = { date: ev.date, rrule: withUntil(ev.rrule, null) };
  let got = [], a = dn(ev.date);
  for (let len = 400, i = 0; got.length < r.count && i < 12; i++) { got = got.concat(expand(bare, a, a + len)); a += len + 1; len *= 2; }
  got = got.slice(0, r.count);
  return withUntil(ev.rrule, got.length ? got[got.length - 1] : dn(ev.date));
}

/* ---------- the rule as the form shows it ---------- */
// { freq: d|w|m|y, n, days: [1..7], mode: day|last|pos, pos: 1..4|-1, wd: 1..7|'wk', until: iso|null }
const WK = [1, 2, 3, 4, 5];
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
function ruleToForm(rule, date) {
  const r = parseRule(rule), f = { freq: { DAILY: 'd', WEEKLY: 'w', MONTHLY: 'm', YEARLY: 'y' }[r.freq], n: r.n, until: r.until != null ? iso(r.until) : null, ...formDefaults(date) };
  const D = parts(dn(date));
  if (!r.ok || r.count) return null;
  if (f.freq === 'd') return r.byday || r.bymonth || r.bymonthday || r.bysetpos ? null : f;
  if (f.freq === 'w') {
    if (r.bymonth || r.bysetpos || r.bymonthday || (r.wkst !== 1 && r.n > 1)) return null;
    if (r.byday) f.days = [...new Set(r.byday.map(b => b.wd))].sort();
    return f;
  }
  if (f.freq === 'm' && r.bymonth) return null;
  if (f.freq === 'y' && r.bymonth && !(r.bymonth.length === 1 && r.bymonth[0] === D.m)) return null;
  if (f.freq === 'y' && !r.bymonth && (r.byday || r.bymonthday)) return null;
  if (r.bymonthday) {
    if (r.byday || r.bysetpos || r.bymonthday.length !== 1) return null;
    if (r.bymonthday[0] === -1) f.mode = 'last';
    else if (r.bymonthday[0] === D.d) f.mode = 'day';
    else return null;
    return f;
  }
  if (r.byday) {
    f.mode = 'pos';
    const one = r.bysetpos && r.bysetpos.length === 1 ? r.bysetpos[0] : 0;
    if (r.byday.length === 1 && (one || r.byday[0].ord) && !(one && r.byday[0].ord)) { f.pos = one || r.byday[0].ord; f.wd = r.byday[0].wd; }
    else if (one && sameSet(r.byday.map(b => b.wd), WK) && r.byday.every(b => !b.ord)) { f.pos = one; f.wd = 'wk'; }
    else return null;
    return [1, 2, 3, 4, -1].includes(f.pos) ? f : null;
  }
  f.mode = 'day';
  return r.bysetpos ? null : f;
}
function formDefaults(date) {
  const n = dn(date), D = parts(n);
  return { days: [wdOf(n)], mode: 'day', pos: D.d > 28 ? -1 : Math.ceil(D.d / 7), wd: wdOf(n) };
}
function formToRule(f, date) {
  const D = parts(dn(date));
  let s = 'FREQ=' + { d: 'DAILY', w: 'WEEKLY', m: 'MONTHLY', y: 'YEARLY' }[f.freq];
  if (f.n > 1) s += ';INTERVAL=' + f.n;
  if (f.freq === 'w') s += ';BYDAY=' + (f.days.length ? f.days : [wdOf(dn(date))]).map(d => WD[d]).join(',');
  if (f.freq === 'y') s += ';BYMONTH=' + (f.mon || D.m); // a floating date chooses its own month
  if (f.freq === 'm' || f.freq === 'y') {
    if (f.mode === 'day') s += ';BYMONTHDAY=' + D.d;
    else if (f.mode === 'last') s += ';BYMONTHDAY=-1';
    else s += f.wd === 'wk' ? ';BYDAY=MO,TU,WE,TH,FR;BYSETPOS=' + f.pos : ';BYDAY=' + f.pos + WD[f.wd];
  }
  return f.until ? withUntil(s, dn(f.until)) : s;
}
const ordWord = (pos, fem) => ({ 1: 'prim', 2: 'second', 3: 'terz', 4: 'quart', '-1': 'ultim' })[pos] + (fem ? 'a' : 'o');
function posText(f, article) {
  const fem = f.wd === 7, w = ordWord(f.pos, fem) + ' ' + (f.wd === 'wk' ? 'giorno lavorativo' : WDAYS[f.wd]);
  return article ? (f.pos === -1 ? "l'" : fem ? 'la ' : 'il ') + w : w;
}
function ruleText(ev, withEnd = true) {
  if (!ev.rrule) return 'Mai';
  const f = ruleToForm(ev.rrule, ev.date), u = parseRule(ev.rrule).until, D = parts(dn(ev.date));
  const end = withEnd && u != null ? ', fino al ' + medDate(u) : '';
  if (!f) return 'Regola personalizzata' + end;
  let s;
  if (f.freq === 'd') s = f.n > 1 ? `Ogni ${f.n} giorni` : 'Ogni giorno';
  else if (f.freq === 'w') {
    const days = joinAnd(f.days.map(d => WDAYS[d]));
    if (f.n > 1) s = `Ogni ${f.n} settimane: ${days}`;
    else s = f.days.length === 7 ? 'Ogni giorno' : sameSet(f.days, WK) ? 'Ogni giorno, dal lunedì al venerdì' : 'Ogni ' + days;
  } else if (f.freq === 'm') {
    const every = f.n > 1 ? `Ogni ${f.n} mesi, ` : 'Ogni mese, ';
    s = f.mode === 'day' ? every + 'il giorno ' + D.d : f.mode === 'last' ? every + "l'ultimo giorno"
      : f.n > 1 ? every + posText(f, true) : `Ogni ${posText(f)} del mese`;
  } else {
    const every = f.n > 1 ? `Ogni ${f.n} anni, ` : 'Ogni anno, ', mo = MONTHS[D.m - 1];
    const di = /^[aeiou]/.test(mo) ? "d'" : 'di ';
    s = every + (f.mode === 'day' ? `il ${D.d} ${mo}` : f.mode === 'last' ? `l'ultimo giorno ${di}${mo}` : `${posText(f, true)} ${di}${mo}`);
  }
  return s + end;
}

/* =================== notifications =================== */
const UNITS = { m: ['minuto', 'minuti'], h: ['ora', 'ore'], d: ['giorno', 'giorni'], w: ['settimana', 'settimane'] };
const unitText = a => `${a.n} ${UNITS[a.u][a.n === 1 ? 0 : 1]}`;
// a time of the day → a moment, in the zone of the events. Left to the device (the default), exactly as always
const at = (day, time, mins = 0) => { const P = parts(day); if (EVTZ) { const ts = zoned(P.y, P.m, P.d, +time.slice(0, 2), +time.slice(3, 5) - mins, EVTZ); if (ts != null) return ts; } return new Date(P.y, P.m - 1, P.d, +time.slice(0, 2), +time.slice(3, 5) - mins).getTime(); };
/* =================== time zones =================== */
// the events have no zone of their own: their times are read in the one of the preference, or in the device's. Nothing in them ever changes
const DEV_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
let EVTZ = null; // null: the device's
const tzOk = tz => { if (typeof tz !== 'string' || !tz || tz.length > 60) return false; try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
const setEventZone = tz => { EVTZ = tzOk(tz) && tz !== DEV_TZ ? tz : null; };
const evZone = () => EVTZ || DEV_TZ;
const zoneFmt = new Map();
// a moment → { day, time } in a zone (the events' one when not given)
function local(ts, tz = EVTZ) {
  if (!tz || tz === DEV_TZ) { const d = new Date(ts); return { day: ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()), time: p2(d.getHours()) + ':' + p2(d.getMinutes()) }; }
  let f = zoneFmt.get(tz);
  if (!f) { try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch { return local(ts, null); } zoneFmt.set(tz, f); }
  const o = {}; for (const x of f.formatToParts(ts)) o[x.type] = +x.value;
  return { day: ymd(o.year, o.month, o.day), time: p2(o.hour % 24) + ':' + p2(o.minute) };
}
// one occurrence as a view in another zone shows it; whole days never move
function seen(ev, day, tz) {
  if (!ev.time || (tz || DEV_TZ) === evZone()) return { day, time: ev.time || null };
  return local(at(day, ev.time), tz);
}
const cityOf = tz => (tz || DEV_TZ).split('/').pop().replace(/_/g, ' ');
function offsetOf(tz, ts = Date.now()) {
  try { const p = new Intl.DateTimeFormat('en-US', { timeZone: tz || DEV_TZ, timeZoneName: 'shortOffset' }).formatToParts(ts).find(x => x.type === 'timeZoneName'); return p ? p.value.replace('GMT', 'UTC') : ''; } catch { return ''; }
}
function allZones() { let l = []; try { l = Intl.supportedValuesOf('timeZone'); } catch {} if (!l.includes(DEV_TZ)) l.push(DEV_TZ); return l; }
// when one alert goes off: days and weeks move the date, so the hour stays the same across daylight saving
function alertTime(ev, day, a) {
  const ref = ev.time && ev.base !== 'notify' ? ev.time : ev.notify;
  if (a.u === 'd' || a.u === 'w') return at(day - a.n * (a.u === 'w' ? 7 : 1), ref);
  return at(day, ref) - a.n * (a.u === 'h' ? 36e5 : 6e4);
}
// every notification of the event on one day: [{ ts, alert }], earliest first, never two at the same moment
function firesOn(ev, day) {
  if (!ev.notify) return [];
  const out = [{ ts: at(day, ev.notify), alert: null }];
  for (const a of ev.alerts || []) { const ts = alertTime(ev, day, a); if (!out.some(o => o.ts === ts)) out.push({ ts, alert: a }); }
  return out.sort((x, y) => x.ts - y.ts);
}
// the notifications between two moments (from excluded, to included)
function firesBetween(ev, from, to) {
  if (!ev.notify) return [];
  const spread = Math.max(0, ...(ev.alerts || []).map(a => a.n * { m: 1 / 1440, h: 1 / 24, d: 1, w: 7 }[a.u]));
  const day = ts => local(ts).day;
  const out = [];
  for (const d of expand(ev, day(from) - 1, day(to) + Math.ceil(spread) + 1)) for (const f of firesOn(ev, d)) if (f.ts > from && f.ts <= to) out.push({ ...f, day: d });
  return out;
}

/* =================== events =================== */
const uid = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
function cleanEvent(e) {
  if (!e || typeof e !== 'object' || !isIso(e.date) || !e.id) return null;
  const o = { id: String(e.id), title: String(e.title || ''), date: e.date, time: isTime(e.time) ? e.time : null, notes: String(e.notes || '') };
  o.rrule = typeof e.rrule === 'string' && parseRule(e.rrule).ok ? e.rrule : null;
  o.ex = o.rrule && Array.isArray(e.ex) ? [...new Set(e.ex.filter(isIso))].sort() : [];
  o.notify = isTime(e.notify) ? e.notify : null;
  o.alerts = Array.isArray(e.alerts) ? e.alerts.filter(a => a && UNITS[a.u] && Number.isInteger(a.n) && a.n > 0 && a.n < 10000).slice(0, 5).map(a => ({ n: a.n, u: a.u })) : [];
  o.base = e.base === 'notify' ? 'notify' : 'event';
  o.u = Number(e.u) || 0;
  return o;
}

/* =================== iCalendar (.ics) =================== */
const icsEsc = s => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsUn = s => s.replace(/\\([nN\\;,])/g, (m, c) => c === 'n' || c === 'N' ? '\n' : c);
function foldLine(line) { // at most 75 bytes per line
  const enc = new TextEncoder(); let out = '', n = 0;
  for (const ch of line) { const b = enc.encode(ch).length; if (n + b > 74) { out += '\r\n '; n = 1; } out += ch; n += b; }
  return out;
}
function trigger(ms) {
  const neg = ms < 0; let m = Math.round(Math.abs(ms) / 6e4);
  const d = Math.floor(m / 1440); m -= d * 1440; const h = Math.floor(m / 60); m -= h * 60;
  return (neg ? '-' : '') + 'P' + (d ? d + 'D' : '') + (h || m || !d ? 'T' + (h ? h + 'H' : '') + (m || !h ? m + 'M' : '') : '');
}
function toICS(cal) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//egon984//Calendario//IT', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + icsEsc(cal.name), 'X-APPLE-CALENDAR-COLOR:' + cal.color];
  L.push('X-WR-TIMEZONE:' + evZone());
  const zp = EVTZ ? ';TZID=' + EVTZ : ''; // with the device's zone the times stay floating, as they always were
  const now = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  for (const ev of cal.list) {
    const d = ev.date.replace(/-/g, ''), tm = ev.time ? 'T' + ev.time.replace(':', '') + '00' : '';
    L.push('BEGIN:VEVENT', 'UID:' + icsEsc(ev.id), 'DTSTAMP:' + now, ev.time ? `DTSTART${zp}:${d}${tm}` : 'DTSTART;VALUE=DATE:' + d);
    if (!ev.time) L.push('DTEND;VALUE=DATE:' + iso(dn(ev.date) + 1).replace(/-/g, ''));
    L.push('SUMMARY:' + icsEsc(ev.title));
    if (ev.notes) L.push('DESCRIPTION:' + icsEsc(ev.notes));
    if (ev.rrule) L.push('RRULE:' + ev.rrule.replace(/UNTIL=(\d{8})/, (m, x) => 'UNTIL=' + x + (ev.time ? 'T235959' : '')));
    for (const x of ev.ex) L.push(ev.time ? `EXDATE${zp}:${x.replace(/-/g, '')}${tm}` : 'EXDATE;VALUE=DATE:' + x.replace(/-/g, ''));
    // our own fields, so that coming back here nothing is lost; the VALARMs are for the other programs
    L.push('X-CALENDARIO-AVVISI:' + icsEsc(JSON.stringify({ notify: ev.notify, alerts: ev.alerts, base: ev.base })));
    const t0 = at(dn(ev.date), ev.time || '00:00');
    for (const f of firesOn(ev, dn(ev.date))) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(ev.title || 'Evento'), 'TRIGGER:' + trigger(f.ts - t0), 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}
const WIN_TZ = { 'W. Europe Standard Time': 'Europe/Rome', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw', 'GMT Standard Time': 'Europe/London', 'GTB Standard Time': 'Europe/Athens', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles', 'Tokyo Standard Time': 'Asia/Tokyo', 'China Standard Time': 'Asia/Shanghai', 'UTC': 'UTC' };
function zoned(y, m, d, h, mi, tz) { // a wall-clock time in another zone → a moment
  let fmt;
  try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: WIN_TZ[tz] || tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }); } catch { return null; }
  const want = Date.UTC(y, m - 1, d, h, mi);
  let ts = want;
  for (let i = 0; i < 2; i++) { const o = {}; for (const p of fmt.formatToParts(ts)) o[p.type] = +p.value; ts += want - Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute); }
  return ts;
}
// a DTSTART-like value → { day, time (null for a whole day), shift: days moved by the time zone }
function icsDate(v, prm = {}) {
  const m = (v || '').trim().match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/);
  if (!m) return null;
  const day = ymd(+m[1], +m[2], +m[3]);
  if (!m[4]) return { day, time: null, shift: 0 };
  let ts = null;
  if (m[7]) ts = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  else if (prm.TZID) ts = zoned(+m[1], +m[2], +m[3], +m[4], +m[5], prm.TZID);
  if (ts == null) return { day, time: m[4] + ':' + m[5], shift: 0 };
  const l = local(ts);
  return { day: l.day, time: l.time, shift: l.day - day };
}
function durMin(s) {
  const m = (s || '').trim().match(/^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 10080 + (+m[3] || 0) * 1440 + (+m[4] || 0) * 60 + (+m[5] || 0));
}
const toUnits = min => min % 10080 === 0 ? { n: min / 10080, u: 'w' } : min % 1440 === 0 ? { n: min / 1440, u: 'd' } : min % 60 === 0 ? { n: min / 60, u: 'h' } : { n: min, u: 'm' };
function plainText(s) {
  if (!/<(br|p|a|b|i|u|ul|li|div|span|html-blob)\b[^>]*>/i.test(s)) return s.trim();
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gis, (m, h, x) => x.includes(h) || h.includes(x) ? h : `${x} (${h})`)
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n').replace(/<li\b[^>]*>/gi, '- ').replace(/<\/?[a-z][^>]*>/gi, '');
  return s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
}
const addExtras = (notes, x) => x.length ? (notes ? notes + '\n\n' : '') + x.join('\n') : notes;
// reads a file: { name, color, events, skipped }
function parseICS(text) {
  const lines = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = { name: '', color: '', events: [], skipped: 0 }, stack = [];
  const raw = [];
  for (const line of lines) {
    const m = line.match(/^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:"]*)(?:,(?:"[^"]*"|[^;:"]*))*)*):(.*)$/);
    if (!m) continue;
    const key = m[1].toUpperCase(), val = m[3], prm = {};
    for (const q of m[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:"]*)/g)) prm[q[1].toUpperCase()] = q[2].replace(/^"|"$/g, '');
    if (key === 'BEGIN') { const c = { type: val.toUpperCase(), p: [], kids: [] }; if (stack.length) stack[stack.length - 1].kids.push(c); stack.push(c); continue; }
    if (key === 'END') { const c = stack.pop(); if (c && c.type === 'VEVENT') raw.push(c); continue; }
    const top = stack[stack.length - 1];
    if (top) top.p.push({ key, val, prm });
    if (top && top.type === 'VCALENDAR') {
      if (key === 'X-WR-CALNAME' || (key === 'NAME' && !out.name)) out.name = icsUn(val).trim();
      if ((key === 'X-APPLE-CALENDAR-COLOR' || key === 'COLOR') && /^#[0-9a-f]{6}/i.test(val)) out.color = val.slice(0, 7).toLowerCase();
    }
  }
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('non è un file di calendario');
  const masters = new Map(), moved = [];
  for (const c of raw) {
    const g = k => c.p.find(x => x.key === k), all = k => c.p.filter(x => x.key === k);
    const ds = g('DTSTART'), start = ds && icsDate(ds.val, ds.prm);
    if (!start) { out.skipped++; continue; }
    const id = g('UID') ? icsUn(g('UID').val).trim() : uid();
    const rid = g('RECURRENCE-ID'), ridD = rid && icsDate(rid.val, rid.prm);
    const cancelled = /CANCELLED/i.test((g('STATUS') || {}).val || '');
    if (cancelled) { if (ridD) moved.push([id, iso(ridD.day)]); else out.skipped++; continue; }
    const ev = { id: ridD ? id + '#' + iso(ridD.day) : id, title: g('SUMMARY') ? icsUn(g('SUMMARY').val).trim() : '', date: iso(start.day), time: start.time, notes: g('DESCRIPTION') ? plainText(icsUn(g('DESCRIPTION').val)) : '', rrule: null, ex: [], notify: null, alerts: [], base: 'event' };
    if (ridD) moved.push([id, iso(ridD.day)]);
    const extra = [];
    // what the app has no field for goes to the notes
    let end = g('DTEND') && icsDate(g('DTEND').val, g('DTEND').prm);
    const dur = g('DURATION') && durMin(g('DURATION').val);
    if (!end && dur) { if (start.time) end = local(at(start.day, start.time) + dur * 6e4); else end = { day: start.day + Math.round(dur / 1440), time: null }; }
    if (end && start.time && end.time && (end.day > start.day || end.time > start.time)) extra.push('Fine: ' + (end.day === start.day ? end.time : `${longDate(end.day)}, ${end.time}`));
    if (end && !start.time && end.day > start.day + 1) extra.push('Fine: ' + longDate(end.day - 1));
    if (g('LOCATION') && g('LOCATION').val.trim()) extra.push('Luogo: ' + icsUn(g('LOCATION').val).replace(/\s*\n\s*/g, ', ').trim());
    const who = x => { const mail = x.val.replace(/^mailto:/i, ''); return x.prm.CN && x.prm.CN !== mail ? `${x.prm.CN} (${mail})` : mail; };
    if (g('ORGANIZER') && all('ATTENDEE').length) extra.push('Organizzatore: ' + who(g('ORGANIZER')));
    if (all('ATTENDEE').length) extra.push('Partecipanti: ' + all('ATTENDEE').map(who).join(', '));
    for (const k of ['URL', 'X-GOOGLE-CONFERENCE']) for (const x of all(k)) if (x.val.trim() && !ev.notes.includes(x.val.trim())) extra.push('Link: ' + x.val.trim());
    for (const x of all('ATTACH')) if (/^https?:/i.test(x.val)) extra.push('Allegato: ' + x.val);
    // repetition
    const rr = g('RRULE');
    if (rr && !ridD) {
      let rule = rr.val.trim().toUpperCase();
      if (!parseRule(rule).ok) extra.push('Ripetizione non riconosciuta: ' + rule);
      else {
        const um = rule.match(/UNTIL=(\d{8}(?:T\d{6}Z?)?)/);
        if (um) { const u = icsDate(um[1]); let d = u.day; if (start.time && u.time && u.time < start.time) d--; rule = withUntil(rule, d); }
        if (start.shift && /FREQ=WEEKLY/.test(rule)) rule = rule.replace(/BYDAY=([A-Z,]+)/, (m0, l) => 'BYDAY=' + l.split(',').map(x => WD[(WD.indexOf(x) - 1 + start.shift + 7) % 7 + 1]).join(','));
        rule = rule.split(';').filter(x => /^(FREQ|INTERVAL|COUNT|UNTIL|BYDAY|BYMONTHDAY|BYMONTH|BYSETPOS|WKST)=/.test(x)).join(';');
        ev.rrule = rule; ev.rrule = dropCount(ev);
        for (const x of all('EXDATE')) for (const v of x.val.split(',')) { const d = icsDate(v, x.prm); if (d) ev.ex.push(iso(d.day)); }
      }
    }
    for (const x of all('RDATE')) extra.push('Altre date: ' + x.val.split(',').map(v => icsDate(v.split('/')[0], x.prm)).filter(Boolean).map(d => medDate(d.day)).join(', '));
    // notifications: ours if the file comes from here, otherwise the nearest alarm on the day itself is the main one
    const own = g('X-CALENDARIO-AVVISI');
    let done = false;
    if (own) try { const o = JSON.parse(icsUn(own.val)); ev.notify = o.notify; ev.alerts = o.alerts; ev.base = o.base; done = true; } catch {}
    if (!done) {
      const t0 = at(start.day, start.time || '00:00'), mins = [];
      for (const a of c.kids.filter(k => k.type === 'VALARM')) {
        const tr = a.p.find(x => x.key === 'TRIGGER'); if (!tr) continue;
        let m = durMin(tr.val);
        if (m != null && /END/i.test(tr.prm.RELATED || '') && end) m += Math.round((at(end.day, end.time || '00:00') - t0) / 6e4);
        if (m == null) { const d = icsDate(tr.val, tr.prm); if (d && d.time) m = Math.round((at(d.day, d.time) - t0) / 6e4); }
        if (m != null && !mins.includes(m)) mins.push(m);
      }
      if (mins.length) {
        const t = start.time ? +start.time.slice(0, 2) * 60 + +start.time.slice(3) : 0;
        const sameDay = mins.filter(m => t + m >= 0 && t + m < 1440).sort((a, b) => Math.abs(a) - Math.abs(b));
        let main = sameDay.length ? sameDay[0] : null, rest = mins.filter(m => m !== main && m < 0);
        if (main != null) ev.notify = p2(Math.floor((t + main) / 60)) + ':' + p2((t + main) % 60);
        else if (start.time) ev.notify = start.time;
        else { const k = ((rest.length ? Math.max(...rest) : 540) % 1440 + 1440) % 1440; ev.notify = p2(Math.floor(k / 60)) + ':' + p2(k % 60); }
        const nt = +ev.notify.slice(0, 2) * 60 + +ev.notify.slice(3);
        rest = rest.map(m => start.time ? -m : nt - m).filter(m => m > 0).sort((a, b) => a - b);
        ev.alerts = rest.slice(0, 5).map(toUnits);
        if (rest.length > 5) extra.push('Altri avvisi: ' + rest.slice(5).map(m => unitText(toUnits(m)) + ' prima').join(', '));
      }
    }
    ev.notes = addExtras(ev.notes, extra);
    if (ridD) out.events.push(ev); else { masters.set(id, ev); out.events.push(ev); }
  }
  for (const [id, d] of moved) { const m = masters.get(id); if (m && m.rrule) m.ex.push(d); }
  out.events = out.events.map(e => { // the first day must be one of the days of the rule
    if (e.rrule) { const s = dn(e.date), bare = { ...e, ex: [] }; if (!expand(bare, s, s).length) { const n = nextOcc(bare, s); if (n != null) e.date = iso(n); else e.rrule = null; } }
    return cleanEvent({ ...e, u: 1 });
  }).filter(Boolean);
  return out;
}

/* =================== CSV =================== */
function toCSV(cals) {
  const q = s => /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  // a cell that starts like a formula would be run by Excel
  const safe = s => /^[=+\-@\t]/.test(s) ? "'" + s : s;
  const rows = [['Subject', 'Start Date', 'Start Time', 'All Day Event', 'Description', 'Calendar', 'Repeat', 'Reminder Time', 'Alerts']];
  for (const c of cals) for (const e of c.list) rows.push([safe(e.title), e.date, e.time || '', e.time ? 'False' : 'True', safe(e.notes), safe(c.name), e.rrule ? ruleText(e) : '', e.notify || '', e.notify ? e.alerts.map(a => unitText(a) + ' prima').join(' + ') : '']);
  return '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
}
function splitCSV(text) {
  text = text.replace(/^\ufeff/, '');
  const head = text.split(/\r?\n/, 1)[0], sep = [',', ';', '\t'].map(c => [head.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = []; let row = [], cell = '', inq = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inq = false; } else cell += c; }
    else if (c === '"' && !cell) inq = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}
function csvTime(s) {
  const m = (s || '').trim().match(/^(\d{1,2})[:.](\d\d)(?:[:.]\d\d)?\s*([ap])?\.?m?\.?$/i);
  if (!m) return null;
  let h = +m[1]; if (m[3]) h = h % 12 + (/p/i.test(m[3]) ? 12 : 0);
  return h < 24 && +m[2] < 60 ? p2(h) + ':' + m[2] : null;
}
// returns a list of calendars { name, events, skipped }
function parseCSV(text) {
  const rows = splitCSV(text), head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  const col = (...n) => head.findIndex(h => n.includes(h));
  const C = { title: col('subject', 'title', 'summary', 'name', 'event', 'oggetto', 'titolo', 'nome', 'evento'), date: col('start date', 'date', 'start', 'data', 'data inizio', 'data di inizio', 'inizio'), time: col('start time', 'time', 'ora', 'ora inizio', 'ora di inizio', 'orario'),
    allday: col('all day event', 'all day', 'tutto il giorno', 'giornata intera'), notes: col('description', 'notes', 'descrizione', 'note'), endd: col('end date', 'data fine', 'data di fine'), endt: col('end time', 'ora fine', 'ora di fine'), loc: col('location', 'where', 'luogo', 'posizione'), cal: col('calendar', 'calendario'), rep: col('repeat', 'ripetizione'), rem: col('reminder time') };
  if (C.title < 0 || C.date < 0) throw new Error('mancano le colonne con il nome e la data');
  const cell = (r, i) => i < 0 ? '' : (r[i] || '').trim();
  // 03/12 is ambiguous: look at the whole column, then at the language of the headings
  let dmy = !head.includes('start date');
  for (const r of rows) { const m = cell(r, C.date).match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/); if (m && +m[1] > 12) { dmy = true; break; } if (m && +m[2] > 12) { dmy = false; break; } }
  const date = s => {
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/), y, mo, d;
    if (m) [, y, mo, d] = m.map(Number);
    else { m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); if (!m) return null; y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; [d, mo] = dmy ? [+m[1], +m[2]] : [+m[2], +m[1]]; }
    return mo >= 1 && mo <= 12 && d >= 1 && d <= dim(y, mo) ? iso(ymd(y, mo, d)) : null;
  };
  const cals = new Map(), undo = s => s.replace(/^'(?=[=+\-@\t])/, ''); let skipped = 0;
  rows.forEach(r => {
    const d = date(cell(r, C.date));
    if (!d) { skipped++; return; }
    const tm = /^(true|1|yes|s[iì]|vero)$/i.test(cell(r, C.allday)) ? null : csvTime(cell(r, C.time) || (cell(r, C.date).match(/[ T](\d{1,2}:\d\d.*)$/) || [])[1]);
    const extra = [], ed = date(cell(r, C.endd)), et = tm && csvTime(cell(r, C.endt));
    if (tm && et && !(ed === d && et === tm)) extra.push('Fine: ' + (ed && ed !== d ? longDate(dn(ed)) + ', ' : '') + et);
    else if (!tm && ed && ed > d) extra.push('Fine: ' + longDate(dn(ed)));
    if (cell(r, C.loc)) extra.push('Luogo: ' + cell(r, C.loc));
    if (cell(r, C.rep)) extra.push('Ripetizione: ' + cell(r, C.rep));
    const name = undo(cell(r, C.cal)), title = undo(cell(r, C.title)), rem = csvTime(cell(r, C.rem));
    if (!cals.has(name)) cals.set(name, { name, color: '', events: [], skipped: 0, ids: new Map() });
    const c = cals.get(name);
    // the same row gives the same id, so importing the file again makes no doubles
    const key = [title, d, tm || ''].join('|'), k = (c.ids.get(key) || 0) + 1; c.ids.set(key, k);
    let h = 5381; for (const ch of key) h = (h * 33 ^ ch.codePointAt(0)) >>> 0;
    let h2 = 52711; for (const ch of key) h2 = (h2 * 31 + ch.codePointAt(0)) >>> 0;
    c.events.push(cleanEvent({ id: `csv-${h.toString(36)}${h2.toString(36)}${k > 1 ? '-' + k : ''}`, title, date: d, time: tm, notes: addExtras(undo(cell(r, C.notes)), extra), notify: rem, u: 1 }));
  });
  const list = [...cals.values()]; if (list[0]) list[0].skipped = skipped;
  return list;
}

/* =================== ZIP (no libraries) =================== */
/*ZIP*/
