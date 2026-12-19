import fs from 'fs'; import vm from 'vm'; import assert from 'assert'; import { execFileSync } from 'child_process';
const src = fs.readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
const names = 'dn iso expand nextOcc prevOcc ruleToForm formToRule ruleText firesOn firesBetween toICS parseICS toCSV parseCSV cleanEvent dropCount wdOf today at local seen setEventZone evZone DEV_TZ tzOk cityOf offsetOf'.split(' ');
const E = vm.runInThisContext(`(()=>{${src};return {${names}}})()`);
let n = 0; const ok = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const X = (date, rrule, a, b, ex = []) => E.expand({ date, rrule, ex }, E.dn(a), E.dn(b)).map(E.iso);
// compare with python-dateutil on many rules
const rules = ['FREQ=DAILY;INTERVAL=3', 'FREQ=WEEKLY;BYDAY=MO,TH', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU', 'FREQ=WEEKLY;INTERVAL=3;WKST=SU;BYDAY=SU,MO', 'FREQ=MONTHLY;BYDAY=1MO', 'FREQ=MONTHLY;BYDAY=-1FR', 'FREQ=MONTHLY;BYMONTHDAY=31', 'FREQ=MONTHLY;BYMONTHDAY=-1', 'FREQ=MONTHLY;INTERVAL=5;BYDAY=3WE', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1', 'FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'FREQ=YEARLY;INTERVAL=2;BYMONTH=2;BYMONTHDAY=29', 'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', 'FREQ=YEARLY', 'FREQ=MONTHLY', 'FREQ=WEEKLY', 'FREQ=DAILY;BYDAY=SA,SU', 'FREQ=MONTHLY;BYMONTHDAY=13;BYDAY=FR', 'FREQ=YEARLY;BYDAY=20MO', 'FREQ=MONTHLY;BYMONTHDAY=1,15', 'FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=10'];
const starts = ['2024-02-29', '2026-12-16', '2025-01-31', '2023-07-02'];
const py = `
import sys,json,datetime as D
from dateutil.rrule import rrulestr
out=[]
for s,r in json.load(sys.stdin):
    d=D.datetime.fromisoformat(s)
    out.append([x.date().isoformat() for x in rrulestr(r,dtstart=d).between(D.datetime(2023,1,1),D.datetime(2036,12,31),inc=True)])
print(json.dumps(out))`;
const cases = starts.flatMap(s => rules.map(r => [s, r]));
const want = JSON.parse(execFileSync('python3', ['-c', py], { input: JSON.stringify(cases), maxBuffer: 1e9 }));
cases.forEach(([s, r], i) => {
  ok(X(s, r, '2023-01-01', '2036-12-31'), want[i], s + ' ' + r);
  ok(X(s, r, '2030-03-10', '2030-08-20'), want[i].filter(d => d >= '2030-03-10' && d <= '2030-08-20'), 'finestra ' + s + ' ' + r);
  const nx = E.nextOcc({ date: s, rrule: r }, E.dn('2031-05-05')), w = want[i].find(d => d >= '2031-05-05'); if (w) ok(E.iso(nx), w, 'next ' + r);
  const pv = E.prevOcc({ date: s, rrule: r }, E.dn('2031-05-05')), l = want[i].filter(d => d < '2031-05-05').pop(); ok(pv == null ? undefined : E.iso(pv), l, 'prev ' + r);
});
// count, until, exceptions
ok(E.dropCount({ date: '2026-12-16', rrule: 'FREQ=WEEKLY;COUNT=3' }), 'FREQ=WEEKLY;UNTIL=20261230');
ok(X('2026-12-16', 'FREQ=DAILY;UNTIL=20261219', '2026-01-01', '2027-01-01', ['2026-12-17']), ['2026-12-16', '2026-12-18', '2026-12-19']);
// form <-> rule, and the words
const txt = (date, r) => E.ruleText({ date, rrule: r });
ok(txt('2027-01-04', 'FREQ=MONTHLY;BYDAY=1MO'), 'Ogni primo lunedì del mese');
ok(txt('2027-01-31', 'FREQ=MONTHLY;BYDAY=-1SU;UNTIL=20270630'), 'Ogni ultima domenica del mese, fino al 30 giugno 2027');
ok(txt('2027-01-31', 'FREQ=MONTHLY;INTERVAL=2;BYDAY=-1SU'), "Ogni 2 mesi, l'ultima domenica");
ok(txt('2026-12-14', 'FREQ=WEEKLY;BYDAY=MO,TH'), 'Ogni lunedì e giovedì');
ok(txt('2026-12-16', 'FREQ=YEARLY'), 'Ogni anno, il 16 dicembre');
ok(txt('2027-04-30', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1'), 'Ogni ultimo giorno lavorativo del mese');
for (const [d, r] of [['2027-01-04', 'FREQ=MONTHLY;BYDAY=1MO'], ['2027-01-31', 'FREQ=MONTHLY;BYMONTHDAY=-1'], ['2027-03-14', 'FREQ=YEARLY;BYMONTH=3;BYDAY=2SU'], ['2026-12-15', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;UNTIL=20270101'], ['2026-12-15', 'FREQ=DAILY;INTERVAL=3'], ['2027-01-29', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1']]) ok(E.formToRule(E.ruleToForm(r, d), d), r);
// alerts
const hm = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const ev = { id: 'a', title: 'Dentista', date: '2027-03-29', time: '16:00', notify: '15:30', alerts: [{ n: 1, u: 'h' }, { n: 2, u: 'd' }, { n: 1, u: 'w' }, { n: 10, u: 'm' }], base: 'event', ex: [], rrule: null, notes: '' };
ok(E.firesOn(ev, E.dn(ev.date)).map(f => hm(f.ts)), ['3/22 16:00', '3/27 16:00', '3/29 15:00', '3/29 15:30', '3/29 15:50']);
ok(E.firesOn({ ...ev, base: 'notify' }, E.dn(ev.date)).map(f => hm(f.ts)), ['3/22 15:30', '3/27 15:30', '3/29 14:30', '3/29 15:20', '3/29 15:30']);
ok(E.firesOn({ ...ev, time: null, notify: '09:00' }, E.dn(ev.date)).map(f => hm(f.ts)), ['3/22 9:00', '3/27 9:00', '3/29 8:00', '3/29 8:50', '3/29 9:00']);
ok(E.firesBetween(ev, E.at(E.dn('2027-03-22'), '00:00'), E.at(E.dn('2027-03-28'), '00:00')).map(f => hm(f.ts)), ['3/22 16:00', '3/27 16:00']);
// ics round trip
const list = [ev, { ...ev, id: 'b', time: null, notify: '09:00', date: '2027-01-04', rrule: 'FREQ=MONTHLY;BYDAY=1MO;UNTIL=20271231', ex: ['2027-02-01'], title: 'Virgola, punto; e \\ "àccénti" 🎂', notes: 'riga 1\nriga 2 ' + 'lunga è '.repeat(40) }, { ...ev, id: 'c', notify: null, alerts: [], rrule: 'FREQ=WEEKLY;BYDAY=MO', ex: ['2027-04-05'] }].map(E.cleanEvent);
const ics = E.toICS({ name: 'Casa, famiglia', color: '#3a944a', list });
assert(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75)); n++;
const back = E.parseICS(ics);
ok([back.name, back.color], ['Casa, famiglia', '#3a944a']);
ok(back.events.map(e => ({ ...e, u: 0, notes: e.notes.trim() })), list.map(e => ({ ...e, u: 0, notes: e.notes.trim() })));
fs.writeFileSync('/tmp/out.ics', ics);
// a Google-like file
const g = E.parseICS(`BEGIN:VCALENDAR
X-WR-CALNAME:Lavoro
BEGIN:VTIMEZONE
TZID:America/New_York
END:VTIMEZONE
BEGIN:VEVENT
UID:r1@google.com
DTSTART;TZID=Europe/Rome:20261207T100000
DTEND;TZID=Europe/Rome:20261207T113000
RRULE:FREQ=WEEKLY;UNTIL=20270104T085959Z;BYDAY=MO
EXDATE;TZID=Europe/Rome:20261221T100000
SUMMARY:Riunione
LOCATION:Via Roma 1\\, Milano
ATTENDEE;CN="Rossi, Anna";ROLE=REQ-PARTICIPANT:mailto:anna@x.it
DESCRIPTION:<b>Ordine</b><br>del giorno
BEGIN:VALARM
TRIGGER:-P0DT0H30M0S
END:VALARM
BEGIN:VALARM
TRIGGER:-P1D
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:r1@google.com
RECURRENCE-ID;TZID=Europe/Rome:20261214T100000
DTSTART;TZID=Europe/Rome:20261215T120000
SUMMARY:Riunione spostata
END:VEVENT
BEGIN:VEVENT
UID:ny
DTSTART;TZID=America/New_York:20261210T200000
SUMMARY:Chiamata
END:VEVENT
BEGIN:VEVENT
UID:fest
DTSTART;VALUE=DATE:20261224
DTEND;VALUE=DATE:20261227
SUMMARY:Vacanza
BEGIN:VALARM
TRIGGER:-PT15H
END:VALARM
END:VEVENT
END:VCALENDAR`);
const [r1, mv, ny, fest] = g.events;
ok(E.expand(r1, E.dn('2026-01-01'), E.dn('2028-01-01')).map(E.iso), ['2026-12-07', '2026-12-28']);
ok([r1.time, r1.notify, r1.alerts, r1.notes], ['10:00', '09:30', [{ n: 1, u: 'd' }], 'Ordine\ndel giorno\n\nFine: 11:30\nLuogo: Via Roma 1, Milano\nPartecipanti: Rossi, Anna (anna@x.it)']);
ok([mv.date, mv.time, mv.rrule], ['2026-12-15', '12:00', null]);
ok([ny.date, ny.time], ['2026-12-11', '02:00']);
ok([fest.time, fest.notify, fest.alerts, fest.notes], [null, '09:00', [{ n: 1, u: 'd' }], 'Fine: sabato 26 dicembre 2026']);
// csv
const csv = E.parseCSV(E.toCSV([{ name: 'Casa', list }]));
ok(csv[0].events.map(e => [e.title, e.date, e.time]), list.map(e => [e.title, e.date, e.time]));
ok(E.parseCSV('Nome;Data;Ora\nCena;03/12/2026;20:30\nPranzo;25/12/2026;\n')[0].events.map(e => [e.date, e.time]), [['2026-12-03', '20:30'], ['2026-12-25', null]]);
ok(E.parseCSV('Subject,Start Date,Start Time,End Date,End Time\nDinner,12/03/2026,8:30 PM,12/03/2026,9:30 PM\n')[0].events.map(e => [e.date, e.time, e.notes]), [['2026-12-03', '20:30', 'Fine: 21:30']]);
assert.throws(() => E.parseICS('ciao')); n++;
// the zone of the events: left to the device, everything is exactly as before
ok(E.DEV_TZ, 'Europe/Rome', 'le prove girano con TZ=Europe/Rome');
const plain = (d, t, m = 0) => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8), +t.slice(0, 2), +t.slice(3) - m).getTime();
const cases2 = [['2027-03-28', '09:00', 0], ['2027-10-31', '02:30', 0], ['2027-03-28', '02:30', 0], ['2026-12-19', '10:00', 180]];
for (const [d, t, m] of cases2) ok(E.at(E.dn(d), t, m), plain(d, t, m), 'col fuso del dispositivo come prima ' + d + ' ' + t);
E.setEventZone('Europe/Rome'); ok(E.evZone(), 'Europe/Rome'); for (const [d, t, m] of cases2) ok(E.at(E.dn(d), t, m), plain(d, t, m), 'Roma scelta su un dispositivo a Roma: uguale');
const ev1 = { date: '2027-01-15', time: '20:00', notify: '20:00', alerts: [{ n: 1, u: 'd' }], base: 'event', rrule: 'FREQ=WEEKLY', ex: [] };
const before = E.firesBetween(ev1, Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1));
ok(E.seen(ev1, E.dn('2027-01-15'), 'Europe/Rome'), { day: E.dn('2027-01-15'), time: '20:00' }, 'vista nello stesso fuso');
ok(E.seen(ev1, E.dn('2027-01-15'), 'America/New_York'), { day: E.dn('2027-01-15'), time: '14:00' }, 'vista da New York');
ok(E.seen(ev1, E.dn('2027-01-15'), 'Asia/Tokyo'), { day: E.dn('2027-01-16'), time: '04:00' }, 'vista da Tokyo: il giorno dopo');
ok(E.seen(ev1, E.dn('2027-03-19'), 'America/New_York').time, '15:00', 'settimane in cui solo gli Stati Uniti hanno cambiato ora');
ok(E.seen({ ...ev1, time: null }, E.dn('2027-01-15'), 'Asia/Tokyo'), { day: E.dn('2027-01-15'), time: null }, 'tutto il giorno non si sposta');
// the same events read in another zone: the moments move, the events do not
E.setEventZone('America/New_York');
ok(new Date(E.at(E.dn('2027-01-15'), '09:00')).toISOString(), '2027-01-15T14:00:00.000Z', 'fuso degli eventi New York');
ok(E.firesBetween(ev1, Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1)).map(f => f.ts - 6 * 36e5), before.map(f => f.ts), 'notifiche spostate di 6 ore, stessi giorni');
ok(E.local(Date.UTC(2027, 0, 16, 3)).day, E.dn('2027-01-15'), 'oggi a New York è ancora ieri a Roma');
{ const t = E.toICS({ name: 'Z', color: '#000000', list: [E.cleanEvent({ ...ev1, id: 'n', title: 'Cena' })] });
  ok(/DTSTART;TZID=America\/New_York:20270115T200000/.test(t) && /X-WR-TIMEZONE:America\/New_York/.test(t), true, 'esportato con il fuso degli eventi');
  ok(E.parseICS(t).events.map(e => [e.date, e.time]), [['2027-01-15', '20:00']], 'e reimportato uguale'); }
E.setEventZone(null);
{ const t = E.toICS({ name: 'Z', color: '#000000', list: [E.cleanEvent({ ...ev1, id: 'n', title: 'Cena' })] }); ok(/DTSTART:20270115T200000/.test(t), true, 'col dispositivo gli orari restano come prima'); }
ok(E.firesBetween(ev1, Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1)), before, 'e di nuovo identiche');
const old = { id: 'v', title: 'Vecchio', date: '2026-12-16', time: '09:00', notes: '', rrule: null, ex: [], notify: '09:00', alerts: [], base: 'event', u: 1 };
ok(JSON.stringify(E.cleanEvent(old)), JSON.stringify(old), 'gli eventi non hanno campi nuovi');

console.log(n, 'prove OK');
