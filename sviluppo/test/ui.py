import json, base64, hashlib, threading, http.server, functools, os, io, zipfile, sys
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'); SHOT = '/tmp/shots'; os.makedirs(SHOT, exist_ok=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('localhost', 8911), functools.partial(H, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://localhost:8911/'
n = 0; bad = []
def ok(c, m):
    global n; n += 1
    if not c: bad.append(m); print('  NO:', m)
class GH:
    def __init__(s): s.files = {}; s.writes = 0
    def sha(s, b): return hashlib.sha1(b'blob %d\0' % len(b) + b).hexdigest()
    def route(s, r):
        if getattr(s, 'down', 0): return r.abort()
        q = r.request; p = q.url.split('/repos/u/cal', 1)[1].split('?')[0]; h = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
        def out(c, d): r.fulfill(status=c, headers=h, content_type='application/json', body=json.dumps(d))
        if q.method == 'OPTIONS': return out(200, {})
        if p == '': return out(200, {'default_branch': 'main', 'private': True})
        if '/git/trees/' in p: return out(200, {'tree': [{'type': 'blob', 'path': k, 'sha': s.sha(v)} for k, v in s.files.items()]})
        if '/git/blobs/' in p:
            for v in s.files.values():
                if s.sha(v) == p.split('/')[-1]: return out(200, {'content': base64.b64encode(v).decode()})
            return out(404, {})
        k = p.split('/contents/')[1]; b = json.loads(q.post_data); cur = s.files.get(k)
        if (s.sha(cur) if cur is not None else None) != b.get('sha'): return out(409, {'message': 'conflict'})
        if q.method == 'PUT': s.files[k] = base64.b64decode(b['content']); s.writes += 1; return out(200, {'content': {'sha': s.sha(s.files[k])}})
        del s.files[k]; return out(200, {})
def page(b, phone=False, dark=False, gh=None, now='2026-12-16T10:00:00'):
    o = dict(locale='it-IT', timezone_id='Europe/Rome', color_scheme='dark' if dark else 'light', accept_downloads=True)
    o |= dict(viewport={'width': 390, 'height': 780}, is_mobile=True, has_touch=True, device_scale_factor=2) if phone else dict(viewport={'width': 1280, 'height': 800})
    c = b.new_context(**o); p = c.new_page(); p.errs = []
    p.on('pageerror', lambda e: p.errs.append(str(e))); p.on('console', lambda m: p.errs.append(m.text) if m.type == 'error' and '409' not in m.text and 'ERR_FAILED' not in m.text and not m.text.startswith('x.ics') else None)
    if now: p.clock.install(time=now);
    if gh: c.route('https://api.github.com/**', gh.route)
    c.route('https://*.workers.dev/**', lambda r: r.abort())
    c.add_init_script("localStorage.setItem('cal.pushNo','true')")
    p.goto(URL); p.wait_for_selector('.month .cell'); wait(p, 400); return p
def wait(p, ms):
    p.clock.run_for(ms); p.wait_for_timeout(min(ms, 650))
def new(p, title, **k):
    p.fill('#evTitle', title)
    if k.get('allday'): p.click('text=Tutto il giorno')
    if k.get('time'): p.fill('#evTime', k['time']); p.dispatch_event('#evTime', 'change')
def every(p, k):
    if p.get_attribute('#evRep', 'aria-checked') == 'false': p.click('#evRep')
    p.select_option('[aria-label="Unità della ripetizione"]', k)
def save(p): p.click('#evSave'); wait(p, 700)
def day(p, d): p.click(f'.month .cell:not(.out):has(.num:text-is("{d}"))'); wait(p, 700)
ev = lambda p: p.evaluate('[...cals.values()].flatMap(c=>[...c.events.values()].map(e=>({...e,cal:c.name})))')
def back(p):
    if p.evaluate('state.view') != 'month': p.click('.pane:visible [data-back] >> visible=true'); wait(p, 700)
def dots(p): return p.evaluate("[...document.querySelectorAll('.month .cell')].filter(c=>c.querySelector('.chip,.more,.dots')).map(c=>iso(+c.dataset.d))")

with sync_playwright() as pw:
    b = pw.chromium.launch()
    # ---------------------------------------------------------------- computer
    p = page(b)
    ok(p.inner_text('#monthTitle') == 'Dicembre 2026', 'titolo del mese'); ok(p.locator('.row[data-cal]').count() == 1, 'calendario iniziale')
    day(p, 17); W = lambda: p.evaluate("(()=>{const a=$('#months').getBoundingClientRect(),b=$('#agenda');return [a.right,getComputedStyle(b).visibility]})()"); ok(W() == [1280, 'hidden'] and p.locator('.cell.sel .num').inner_text() == '17', 'giorno vuoto: tutto al mese ' + str(W()))
    p.click('#monthAdd'); wait(p, 700)
    ok(p.inner_text('#evHead') == 'Nuovo evento', 'titolo iniziale'); new(p, 'Dentista', time='16:00'); ok(p.inner_text('#evHead') == 'Dentista', 'il nome in alto'); ok(p.input_value('#evNotify') == '16:00', "la notifica segue l'ora")
    p.fill('#evNotify', '15:30'); p.dispatch_event('#evNotify', 'change')
    for i in range(5): p.click('#addAlert')
    ok(p.locator('#addAlert').count() == 0 and p.locator('.alert').count() == 5, 'al massimo 5 avvisi')
    t = p.locator('.alert .when').all_inner_texts(); ok(t[1] == 'Giovedì 17 dicembre 2026, 15:00', 'avviso dall’evento ' + t[1]); ok(t[2] == 'Mercoledì 16 dicembre 2026, 16:00', t[2]); ok('già passato' in t[4], 'passato')
    p.click('text=Notifica (15:30)'); ok(p.locator('.alert .when').nth(1).inner_text().endswith('14:30'), 'avviso dalla notifica')
    p.click("text=Ora dell'evento (16:00)"); p.fill('#evNotes', 'riga\n' * 8); p.screenshot(path=SHOT + '/d-evento.png'); save(p)
    e = ev(p)[0]; ok(e['time'] == '16:00' and e['notify'] == '15:30' and len(e['alerts']) == 5 and e['base'] == 'event', 'salvato'); ok(p.evaluate('state.view') == 'month', 'torna al giorno')
    ok('Dentista' in p.inner_text('#agendaBody'), 'elenco del giorno'); back(p); ok(dots(p) == ['2026-12-17'], 'nel mese')
    # first Monday of the month
    day(p, 7); p.click('#monthAdd'); wait(p, 700); new(p, 'Riunione', time='10:00'); every(p, 'y'); ok(p.locator('[aria-label="Quale giorno"]').count() == 0 and p.locator('#repText').count() == 0, 'ogni anno: niente data ripetuta'); p.screenshot(path=SHOT + '/d-anno.png'); every(p, 'm'); ok(p.evaluate('ruleOf(draft.v)') == 'FREQ=MONTHLY;BYMONTHDAY=7', 'ogni mese: il giorno della data'); p.fill('#evDate', '2026-12-31'); p.dispatch_event('#evDate', 'change'); p.evaluate('document.activeElement.blur()'); wait(p, 300); ok('vengono saltati' in p.inner_text('#evBody'), 'mesi corti'); p.fill('#evDate', '2026-12-07'); p.dispatch_event('#evDate', 'change'); p.evaluate('document.activeElement.blur()'); wait(p, 300); p.click('text=Data variabile'); p.select_option('[aria-label=Mese]', '0')
    ok(p.evaluate('ruleOf(draft.v)') == 'FREQ=MONTHLY;BYDAY=1MO', 'primo lunedì'); p.screenshot(path=SHOT + '/d-ripeti.png'); save(p); back(p)
    p.click('#nextM'); wait(p, 500); ok(dots(p) == ['2027-01-04'], 'primo lunedì ' + str(dots(p))); ok(p.inner_text('#monthTitle') == 'Gennaio 2027', 'mese dopo')
    # weekly, then changes to one / following / all
    day(p, 5); p.click('#monthAdd'); wait(p, 700); new(p, 'Palestra', time='19:00'); every(p, 'w'); p.click('.wdpick button[aria-label=venerdì]'); save(p); back(p)
    ok([d for d in dots(p) if d[8:] not in ('04', '01')] == ['2027-01-05', '2027-01-08', '2027-01-12', '2027-01-15', '2027-01-19', '2027-01-22', '2027-01-26', '2027-01-29'], 'settimanale')
    day(p, 12); p.click('.ev:has-text("Palestra")'); wait(p, 700); ok(p.is_disabled('#evSave'), 'Salva spento senza modifiche'); p.fill('#evTitle', 'Palestra corta'); p.click('#evSave'); wait(p, 200); p.screenshot(path=SHOT + '/d-ambito.png'); p.click('text=Solo questo'); wait(p, 700)
    ok('Palestra corta' in p.inner_text('#agendaBody') and p.locator('#agendaBody .ev').count() == 1, 'solo questo'); back(p)
    day(p, 19); p.click('.ev:has-text("Palestra")'); wait(p, 700); p.fill('#evTime', '20:00'); p.dispatch_event('#evTime', 'change'); p.click('#evSave'); wait(p, 200); p.click('text=Questo e i successivi'); wait(p, 700)
    L = [x for x in ev(p) if x['title'] == 'Palestra']; ok(sorted((x['date'], x['time'], x['rrule']) for x in L) == [('2027-01-05', '19:00', 'FREQ=WEEKLY;BYDAY=TU,FR;UNTIL=20270118'), ('2027-01-19', '20:00', 'FREQ=WEEKLY;BYDAY=TU,FR')], 'successivi ' + str(L)); back(p)
    day(p, 22); p.click('.ev:has-text("Palestra")'); wait(p, 700); p.click('#evDel'); wait(p, 200); p.click('.dialog >> text=Solo questo'); wait(p, 700); ok('2027-01-22' in [x for y in ev(p) for x in y['ex']], 'eliminato solo questo')
    p.click('.toast button'); wait(p, 300); ok('2027-01-22' not in [x for y in ev(p) for x in y['ex']], 'annulla'); back(p)
    # all: the whole series moves by one day
    p.click('#prevM'); wait(p, 500); day(p, 7); p.click('.ev:has-text("Riunione")'); wait(p, 700); ok(p.locator('#evDate').count() == 0 and p.input_value('[aria-label=Giorno]') == '1', 'regola già esistente: data variabile'); p.select_option('[aria-label=Giorno]', '2'); p.select_option('[aria-label=Quale]', '2'); ok(p.evaluate('ruleOf(draft.v)') == 'FREQ=MONTHLY;BYDAY=2TU', 'nuova regola'); save(p)
    r = [x for x in ev(p) if x['title'] == 'Riunione']; ok(len(r) == 1 and r[0]['rrule'] == 'FREQ=MONTHLY;BYDAY=2TU', str(r)); ok(r[0]['date'] == '2026-12-08', 'spostata ' + r[0]['date'])
    back(p)
    # a floating date: the second Sunday of May
    day(p, 23); p.click('#monthAdd'); wait(p, 700); new(p, 'Festa della mamma', allday=True); p.click('text=Data variabile'); p.select_option('[aria-label=Quale]', '2'); p.select_option('[aria-label=Giorno]', '7'); p.select_option('[aria-label=Mese]', '5')
    ok(p.inner_text('#dynText') == 'Prossime date: domenica 9 maggio 2027, 14 maggio 2028 e 13 maggio 2029.', p.inner_text('#dynText')); ok(p.locator('#repText').count() == 0 and p.locator('#evDate').count() == 0, 'niente doppioni'); ok('seconda' in p.inner_text('[aria-label=Quale]').lower(), 'femminile'); p.evaluate("$('#evBody').scrollTop=0"); p.screenshot(path=SHOT + '/d-variabile.png')
    p.click('#addAlert'); p.select_option('select[aria-label="Unità di tempo"]', 'w'); save(p); F = lambda: [x for x in ev(p) if x['title'].startswith('Festa')]; r = F()[0]; ok((r['date'], r['rrule'], r['time']) == ('2027-05-09', 'FREQ=YEARLY;BYMONTH=5;BYDAY=2SU', None), str(r))
    ics = p.evaluate("toICS({name:'x',color:'#000000',list:[cleanEvent(%s)]})" % json.dumps(r)); ok('DTSTART;VALUE=DATE:20270509' in ics and 'RRULE:FREQ=YEARLY;BYMONTH=5;BYDAY=2SU' in ics, 'ics standard'); ok(p.evaluate("t=>parseICS(t).events[0].rrule", ics) == r['rrule'], 'ics di ritorno')
    def opn(y, m, d): p.evaluate("([i,d])=>go({view:'event',cal:'personale',id:i,day:dn(d),from:'day'})", [F()[0]['id'], f'{y}-{m:02}-{d:02}']); wait(p, 700)
    for y, d in ((2027, 9), (2028, 14)): opn(y, 5, d); ok([p.input_value(f'[aria-label={x}]') for x in ('Quale', 'Giorno', 'Mese')] == ['2', '7', '5'] and p.locator('#evDate').count() == 0 and p.is_disabled('#evSave') and 'domenica 9 maggio 2027' in p.inner_text('#dynText'), f'aperto nel {y}: si vede la regola'); p.evaluate("go({view:'month'})"); wait(p, 700)
    opn(2028, 5, 14); p.click('text=Data precisa'); ok(p.input_value('#evDate') == '2028-05-14', 'data precisa di quella volta'); p.click('text=Data variabile'); ok(p.is_disabled('#evSave'), 'ripensamento senza modifiche'); p.click('text=Data precisa'); p.fill('#evDate', '2028-05-21'); p.dispatch_event('#evDate', 'change'); p.click('#evSave'); wait(p, 300); p.click('text=Solo questo'); wait(p, 700)
    ok(sorted((x['date'], x['rrule'], tuple(x['ex'])) for x in F()) == [('2027-05-09', r['rrule'], ('2028-05-14',)), ('2028-05-21', None, ())], 'una volta sola spostata ' + str(F())); p.evaluate("dropEvent(calendars()[0],'%s')" % [x for x in F() if not x['rrule']][0]['id']); p.evaluate("go({view:'month'})"); wait(p, 700)
    opn(2029, 5, 13); p.select_option('[aria-label=Quale]', '-1'); p.select_option('[aria-label=Mese]', '3'); p.click('#evSave'); wait(p, 300); p.click('.dialog >> text=Tutti'); wait(p, 700); x = F(); ok(len(x) == 1 and (x[0]['date'], x[0]['rrule'], x[0]['ex']) == ('2027-03-28', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', ['2028-03-26']), 'regola cambiata per tutti ' + str(x)); p.evaluate("go({view:'month'})"); wait(p, 700)
    opn(2027, 3, 28); p.select_option('[aria-label=Giorno]', 'day'); p.select_option('[aria-label=Mese]', '0'); ok(p.evaluate('ruleOf(draft.v)') == 'FREQ=MONTHLY;BYMONTHDAY=-1' and 'giovedì 31 dicembre 2026' in p.inner_text('#dynText'), p.inner_text('#dynText')); p.select_option('[aria-label=Quale]', '1'); ok(p.input_value('[aria-label=Giorno]') == '7', 'torna al giorno della settimana'); p.evaluate('draft=null'); p.evaluate("dropEvent(calendars()[0],'%s');go({view:'month'})" % F()[0]['id']); wait(p, 700); p.evaluate("jump(today())"); wait(p, 700)
    # every kind of repetition already saved: opened it reads the same, and saved again it gives the same days
    R = ['FREQ=DAILY', 'FREQ=DAILY;INTERVAL=3', 'FREQ=WEEKLY', 'FREQ=WEEKLY;BYDAY=TU,FR', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,SU', 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20280301', 'FREQ=MONTHLY', 'FREQ=MONTHLY;BYMONTHDAY=29', 'FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=29;UNTIL=20290101', 'FREQ=MONTHLY;BYMONTHDAY=-1', 'FREQ=MONTHLY;BYDAY=-1TU', 'FREQ=MONTHLY;INTERVAL=2;BYDAY=2SU', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'FREQ=YEARLY', 'FREQ=YEARLY;INTERVAL=2', 'FREQ=YEARLY;INTERVAL=2;BYMONTH=12;BYMONTHDAY=29', 'FREQ=YEARLY;BYMONTH=5;BYDAY=2SU', 'FREQ=YEARLY;INTERVAL=2;BYMONTH=5;BYDAY=2SU', 'FREQ=MONTHLY;BYMONTHDAY=1,15', 'FREQ=YEARLY;BYDAY=20MO', 'FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=SU,MO']
    days = lambda i: p.evaluate("i=>{const e=cals.get('personale').events.get(i);return expand(e,dn('2026-01-01'),dn('2045-01-01')).map(iso)}", i); wrong = []
    for k, rule in enumerate(R):
        for nth in (0, 2):
            i = f'rip{k}-{nth}'; p.evaluate("([i,r])=>{const e=cleanEvent({id:i,title:'R',date:'2026-12-29',time:'10:00',notify:'10:00',rrule:r});e.date=iso(nextOcc(e,dn(e.date)));const c=cals.get('personale');const d=expand(e,dn(e.date),dn(e.date)+4000);if(d[1])e.ex=[iso(d[1])];putEvents(c,[e])}", [i, rule]); was = days(i)
            p.evaluate("([i,n])=>go({view:'event',cal:'personale',id:i,day:dn(n),from:'day'})", [i, was[nth]]); wait(p, 600); same = p.is_disabled('#evSave')
            p.fill('#evNotes', 'x'); p.click('#evSave'); wait(p, 200)
            if p.locator('.dialog').count(): p.click('.dialog >> text=Tutti')
            wait(p, 600); now = days(i)
            if not same or now != was: wrong.append((rule, nth, same, was[:4], now[:4]))
            p.evaluate("i=>{dropEvent(cals.get('personale'),i);go({view:'month'})}", i); wait(p, 600)
    ok(not wrong, f'ripetizioni già salvate intatte {wrong}')
    p.evaluate('jump(today())'); wait(p, 600)
    day(p, 23); p.click('#monthAdd'); wait(p, 700); new(p, 'Bolletta', time='10:00'); ok(p.locator('[aria-label="Ogni quanto"]').count() == 0, 'spenta: nient’altro'); every(p, 'y'); p.fill('[aria-label="Ogni quanto"]', '2'); p.evaluate('document.activeElement.blur()'); wait(p, 300); ok(p.evaluate("$('.every').innerText.replace(/\\s+/g,' ')").startswith('Ogni') and p.evaluate("$('.every select').selectedOptions[0].textContent") == 'anni' and 'Ogni anno' not in p.inner_text('#evBody'), 'ogni 2 anni, detto una volta'); p.locator('.every').scroll_into_view_if_needed(); p.screenshot(path=SHOT + '/d-ogni2.png')
    p.click('#evRep'); ok(p.evaluate('ruleOf(draft.v)') is None, 'spenta'); p.click('#evRep'); ok(p.evaluate('ruleOf(draft.v)') == 'FREQ=YEARLY;INTERVAL=2;BYMONTH=12;BYMONTHDAY=23', 'riaccesa com’era'); p.evaluate("draft=null;go({view:'month'})"); wait(p, 700)
    # the wheel of the iPhone: many changes while the field is open, which must stay the same field
    day(p, 23); p.click('#monthAdd'); wait(p, 700); new(p, 'Ruota', time='10:00'); p.click('#addAlert'); every(p, 'w'); p.click('text=In una data')
    for sel_, vals in (('#evNotify', ['09:59', '09:45', '08:45']), ('#evUntil', ['2027-02-01', '2027-03-01', '2027-03-10']), ('#evTime', ['11:00', '12:00', '12:30']), ('#evDate', ['2026-12-24', '2026-12-25'])):
        p.focus(sel_); p.evaluate("s=>{window.was=document.querySelector(s)}", sel_)
        for x in vals: p.evaluate("([s,x])=>{const i=document.querySelector(s);i.value=x;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))}", [sel_, x]); wait(p, 400)
        ok(p.evaluate("s=>document.activeElement===window.was&&document.querySelector(s)===window.was", sel_), 'il selettore resta aperto ' + sel_); p.evaluate('document.activeElement.blur()'); wait(p, 300); ok(p.input_value(sel_) == vals[-1], 'valore tenuto ' + sel_)
    ok(p.locator('.seg:has-text("Notifica (08:45)")').count() == 1 and p.evaluate('ruleOf(draft.v)') == 'FREQ=WEEKLY;BYDAY=FR;UNTIL=20270310', 'resto aggiornato')
    p.focus('.alert input'); p.fill('.alert input', '20'); p.click('[aria-label="Togli questo avviso"]'); wait(p, 400); ok(p.locator('.alert').count() == 0, 'il tocco dopo la scrittura non si perde')
    p.focus('#evNotify'); p.evaluate("(()=>{const i=document.querySelector('#evNotify');i.value='07:15';i.dispatchEvent(new Event('change',{bubbles:true}))})()"); save(p); r = [x for x in ev(p) if x['title'] == 'Ruota'][0]; ok((r['notify'], r['time'], r['date'], r['rrule']) == ('07:15', '12:30', '2026-12-25', 'FREQ=WEEKLY;BYDAY=FR;UNTIL=20270310'), 'salvato subito dopo la rotella ' + str(r)); p.evaluate("dropEvent(calendars()[0],'%s')" % r['id']); back(p)
    # deleting asks first
    day(p, 23); p.click('#monthAdd'); wait(p, 700); new(p, 'Da togliere', time='10:00'); save(p); p.click('.ev:has-text("Da togliere")'); wait(p, 700); p.click('#evDel'); wait(p, 200); p.screenshot(path=SHOT + '/d-elimina.png'); ok('Eliminare “Da togliere”?' in p.inner_text('.dialog'), 'chiede conferma'); p.click('.dialog >> text=Annulla'); wait(p, 300); ok(p.evaluate('state.view') == 'event' and any(x['title'] == 'Da togliere' for x in ev(p)), 'annullato: resta')
    p.click('#evDel'); wait(p, 200); p.click('.dialog .danger'); wait(p, 700); ok(p.evaluate('state.view') == 'month' and not any(x['title'] == 'Da togliere' for x in ev(p)), 'eliminato dopo la conferma'); back(p)
    # unsaved changes
    day(p, 20); p.click('#monthAdd'); wait(p, 700); p.fill('#evTitle', 'Bozza'); p.go_back(); wait(p, 300); ok(p.locator('.dialog').count() == 1 and p.evaluate('state.view') == 'event', 'chiede prima di uscire'); p.click('text=Non salvare'); wait(p, 800); ok(p.evaluate('state.view') == 'month', 'esce senza salvare'); back(p)
    p.evaluate("go({view:'month'})"); wait(p, 400)
    # calendars: new, list, hide, bell
    p.click('text=Nuovo calendario'); wait(p, 200); p.fill('.dialog input[type=text]', 'Lavoro'); p.screenshot(path=SHOT + '/d-nuovocal.png'); p.click('text=Crea'); wait(p, 300)
    p.click('.row[data-cal] .name:has-text("Lavoro")'); wait(p, 500); ok(p.inner_text('#listTitle') == 'Lavoro' and 'vuoto' in p.inner_text('#listBody'), 'elenco vuoto')
    p.click('#listAdd'); wait(p, 700); new(p, 'Consegna', allday=True); ok(p.input_value('#evNotify') == '09:00' and p.locator('#evTime').count() == 0, 'tutto il giorno'); save(p); ok(p.evaluate('state.view') == 'list' and 'Consegna' in p.inner_text('#listBody'), "torna all'elenco"); ok(p.inner_text('#listBody .ev').split('\n') == ['Consegna', 'Mercoledì 16 dicembre'], 'tutto il giorno: solo la data')
    p.mouse.move(700, 600); wait(p, 400); p.screenshot(path=SHOT + '/d-sel.png'); bg = p.evaluate("getComputedStyle($('.row.on')).backgroundColor"); ok('0.18' in bg and p.locator('.row.on').inner_text().strip() == 'Lavoro', 'selezione del colore del calendario ' + bg)
    on = lambda: p.evaluate("[...document.querySelectorAll('.pane')].filter(x=>getComputedStyle(x).display!=='none').flatMap(x=>[...x.querySelectorAll('.ev.on .tt')]).map(x=>x.textContent)")
    ok(on() == ['Consegna'], 'il nuovo evento resta evidenziato ' + str(on()))
    p.click('.row[data-cal] .name:has-text("Personale")'); wait(p, 500); p.screenshot(path=SHOT + '/d-elenco.png'); L = p.locator('#listBody .ev').evaluate_all("l=>l.map(x=>x.innerText.trim().split('\\n'))"); ok(['Dentista', 'Giovedì 17 dicembre, 16:00'] in L and all(len(x) == 2 for x in L) , 'elenco: nome, data e ora ' + str(L)); ok(p.locator('#listBody .ev:has-text("Dentista") .nb.on').count() == 1, 'campanella presente'); bx = p.evaluate("(()=>{const r=[...document.querySelectorAll('#listBody .ev')].find(x=>x.textContent.includes('Dentista')),m=q=>{const b=r.querySelector(q).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]};return [m('.lead i'),m('.tt'),m('.nb svg'),m('.sb')]})()"); ok(abs(bx[0][1] - bx[1][1]) < 2.6 and abs(bx[2][0] - bx[0][0]) < 1 and abs(bx[2][1] - bx[3][1]) < 2, 'pallino in linea col nome, campanella sotto ' + str(bx)); p.evaluate("putEvents(calendars()[0],[cleanEvent({id:'muto',title:'Senza avviso',date:'2026-12-18'})]);saveMeta(calendars()[0],{muted:true});refresh()"); ok(p.locator('#listBody .ev:has-text("Senza avviso") .nb').count() == 0 and p.locator('#listBody .ev:has-text("Dentista") .nb:not(.on)').count() == 1, 'niente campanella senza notifica; grigia se silenziato'); my = p.evaluate("(()=>{const r=[...document.querySelectorAll('#listBody .ev')].find(x=>x.textContent.includes('Senza avviso')),m=q=>{const b=r.querySelector(q).getBoundingClientRect();return b.y+b.height/2};return [m('.lead i'),(m('.tt')+m('.sb'))/2]})()"); ok(abs(my[0] - my[1]) < 1, 'senza campanella il pallino è a metà ' + str(my)); p.screenshot(path=SHOT + '/d-camp2.png'); p.evaluate("saveMeta(calendars()[0],{muted:false});refresh()"); p.screenshot(path=SHOT + '/d-camp.png'); p.evaluate("dropEvent(calendars()[0],'muto');refresh()"); p.click('#goMonth'); wait(p, 500); ok(p.evaluate('state.view') == 'month', 'torna al mese')
    p.click('.row:has-text("Lavoro") .tick'); wait(p, 200); ok('notifiche' in p.inner_text('.dialog'), 'chiede delle notifiche'); p.screenshot(path=SHOT + '/d-nascondi.png'); p.click('text=Disattiva >> nth=-1'); wait(p, 300)
    ok(p.get_attribute('.row:has-text("Lavoro") .bell', 'aria-pressed') == 'false' and '2026-12-16' not in dots(p), 'nascosto e silenziato')
    p.click('.row:has-text("Lavoro") .bell'); wait(p, 200); ok(p.get_attribute('.row:has-text("Lavoro") .bell', 'aria-pressed') == 'true', 'campanella riattivata da nascosto')
    p.click('.row:has-text("Lavoro") .tick'); wait(p, 300); ok(p.locator('.dialog').count() == 0 and '2026-12-16' in dots(p), 'mostrato senza domande')
    p.screenshot(path=SHOT + '/d-mese.png')
    # the event opened stays lit in the list, in the colour of its calendar
    p.click('.row[data-cal] .name:has-text("Personale")'); wait(p, 500); ok(on() == [], 'niente evidenziato entrando'); p.click('#listBody .ev:has-text("Riunione")'); wait(p, 700); p.go_back(); wait(p, 800); ok(on() == ['Riunione'], 'evidenziato uscendo senza modifiche ' + str(on())); p.mouse.move(1200, 500); wait(p, 300)
    bg = p.evaluate("[getComputedStyle($('#listBody .ev.on')).backgroundColor,getComputedStyle($('.row.on')).backgroundColor]"); ok(bg[0] == bg[1], 'stesso colore della barra laterale ' + str(bg)); p.screenshot(path=SHOT + '/d-acceso.png')
    # all the events, of every calendar shown, in one list by date
    MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
    def order(p):
        out, y = [], 0
        for k, t in p.locator('#listBody > *').evaluate_all("l=>l.map(x=>[x.tagName,x.innerText.trim()])"):
            if k == 'H2': y = int(t.split()[-1])
            elif k == 'BUTTON': w = t.split('\n')[-1].split(', '); d = w[0].split(); out.append((y, MESI.index(d[2].lower()) + 1, int(d[1]), w[1] if len(w) > 1 else ''))
        return out
    p.click('#goAll'); wait(p, 600); body = p.inner_text('#listBody'); cs = p.locator('#listBody .ev').evaluate_all("l=>[...new Set(l.map(x=>x.style.getPropertyValue('--c')))]")
    ok(p.inner_text('#listTitle') == 'Tutti gli eventi' and 'Consegna' in body and 'Dentista' in body and p.is_hidden('#listMenu'), 'vista eventi: tutti i calendari ' + body[:120])
    ok(len(cs) >= 2 and p.locator('#goAll').evaluate("b=>b.parentNode.classList.contains('on')") and p.locator('.row[data-cal].on').count() == 0, 'colori dei calendari e voce evidenziata ' + str(cs))
    o = order(p); ok(len(o) == p.locator('#listBody .ev').count() and o == sorted(o), 'in ordine di data, calendari mescolati ' + str(o[:6]))
    p.click('#listBody .ev:has-text("Consegna")'); wait(p, 700); ok(p.locator('#goAll').evaluate("b=>b.parentNode.classList.contains('on')"), 'evidenziata anche nell’editor'); p.go_back(); wait(p, 800)
    ok(p.inner_text('#listTitle') == 'Tutti gli eventi' and on() == ['Consegna'], 'si torna alla vista eventi, evento evidenziato ' + str(on())); p.screenshot(path=SHOT + '/d-tutti.png')
    p.evaluate("saveMeta(calendars().find(c=>c.name=='Lavoro'),{hidden:true}); refresh()"); wait(p, 300); ok('Consegna' not in p.inner_text('#listBody') and 'Dentista' in p.inner_text('#listBody'), 'senza i calendari nascosti')
    p.evaluate("saveMeta(calendars().find(c=>c.name=='Lavoro'),{hidden:false}); refresh()"); wait(p, 300)
    p.click('.row[data-cal] .name:has-text("Personale")'); wait(p, 600); ok(p.inner_text('#listTitle') == 'Personale' and 'Consegna' not in p.inner_text('#listBody') and p.is_visible('#listMenu'), 'poi di nuovo un calendario solo')
    # time zones: the view only moves what is shown; the preference moves the moments; the events never change
    FILES = "[...files].filter(([k])=>k.startsWith('calendari/')).map(([k,r])=>k+r.text).sort().join('|')"
    def tz(sel, *path):  # continent › country › city, as a person would
        p.click(sel); wait(p, 300)
        for x in path: p.click(f'.zlist button:has(span:text-is("{x}"))'); wait(p, 150)
        wait(p, 300)
    JOBS = "(()=>{const n={};return Object.fromEntries(upcoming().filter(j=>j.d.day).map(j=>{const k=j.d.id+'/'+j.d.day;n[k]=(n[k]||0)+1;return [k+'/'+n[k],j.ts]}))})()"
    DAYS = "d=>(eventsBetween(dn(d),dn(d)).get(dn(d))||[]).map(x=>x.e.title+' '+(x.time||''))"
    f0, jobs0 = p.evaluate(FILES), p.evaluate(JOBS)
    ok(p.inner_text('#listTz b') == 'Roma' and not p.locator('#listTz.on').count() and p.evaluate('evZone()') == 'Europe/Rome', 'di partenza il fuso del dispositivo')
    tz('#listTz', 'America del Nord e centrale', 'Stati Uniti', 'New York'); wait(p, 400)
    ok('Giovedì 17 dicembre, 10:00' in p.inner_text('#listBody') and p.locator('#listTz.on').count() == 1, 'vista da New York: Dentista alle 10 ' + p.inner_text('#listBody')[:160])
    p.click('#goMonth'); wait(p, 500); ok(p.inner_text('#monthTz b') == 'New York' and p.evaluate(DAYS, '2026-12-17') == ['Dentista 10:00'], 'stesso fuso nel mese ' + str(p.evaluate(DAYS, '2026-12-17')))
    tz('#monthTz', 'Asia', 'Giappone')
    ok(p.evaluate(DAYS, '2026-12-17') == [] and 'Dentista 00:00' in p.evaluate(DAYS, '2026-12-18'), 'da Tokyo il giorno dopo, a mezzanotte ' + str(p.evaluate(DAYS, '2026-12-18')))
    ok(p.evaluate(FILES) == f0 and p.evaluate(JOBS) == jobs0, 'la vista non tocca né eventi né notifiche')
    tz('#monthTz', 'Roma (quello degli eventi)'); ok(p.evaluate('state.vtz') is None and not p.locator('#monthTz.on').count() and p.evaluate(DAYS, '2026-12-17') == ['Dentista 16:00'], 'di nuovo come prima')
    tz('#monthTz', 'Asia', 'Giappone'); p.reload(); wait(p, 1500); ok(p.inner_text('#monthTz b') == 'Roma', 'riaprendo, la vista torna al fuso degli eventi')
    # the preference: the same events, read in another zone
    p.click('#setBtn'); wait(p, 500); ok(p.inner_text('#prefTz').startswith('Del dispositivo · Roma'), 'preferenza: del dispositivo')
    p.click('#prefTz'); wait(p, 300); T = lambda: p.locator('.zlist button span').all_inner_texts()
    ok(T()[1:8] == ['Europa', 'Asia', 'Africa', 'America del Nord e centrale', 'America del Sud', 'Oceania', 'Antartide'], 'prima i continenti ' + str(T()[:9]))
    p.click('.zlist button:has(span:text-is("Europa"))'); wait(p, 150); ok('Italia' in T() and 'Russia' in T() and 'Regno Unito' in T() and T()[0] == '‹ Europa', 'poi gli stati, in italiano')
    p.click('.zlist button:has(span:text-is("Russia"))'); wait(p, 150); ok('Mosca' in T() and 'Vladivostok' not in T(), 'poi le città: la Russia europea in Europa ' + str(T()))
    p.click('.zlist button.up'); wait(p, 150); p.click('.zlist button.up'); wait(p, 150); ok(T()[1] == 'Europa', 'si torna indietro')
    p.click('.zlist button:has(span:text-is("Europa"))'); wait(p, 150); p.click('.zlist button:has(span:text-is("Regno Unito"))'); wait(p, 400); ok(p.inner_text('#prefTz').startswith('Londra'), 'uno stato con un solo fuso si sceglie subito')
    p.click('#prefTz'); wait(p, 300); tz_on = p.locator('.zlist button.on span').all_inner_texts(); ok(tz_on == ['Europa'], 'il continente scelto è evidenziato ' + str(tz_on))
    for x in ['America del Nord e centrale', 'Stati Uniti', 'New York']: p.click(f'.zlist button:has(span:text-is("{x}"))'); wait(p, 150)
    wait(p, 400)
    jobs1 = p.evaluate(JOBS); pr = p.evaluate("JSON.parse(files.get('impostazioni.json').text)")
    ok(pr.get('tz') == 'America/New_York' and p.evaluate(FILES) == f0, 'salvata nelle impostazioni, eventi identici')
    win = [k for k in jobs0 if k in jobs1 and jobs0[k] < 1804000000000]  # until early March, before the clocks change
    ok(len(win) >= 3 and all(jobs1[k] - jobs0[k] == 6 * 3600000 for k in win), 'notifiche 6 ore dopo (ora di New York) ' + str(sorted({(jobs1[k] - jobs0[k]) / 3600000 for k in win})))
    p.click('#setBack'); wait(p, 400); ok(p.inner_text('#monthTz b') == 'New York' and p.evaluate(DAYS, '2026-12-17') == ['Dentista 16:00'], 'nel mese gli orari restano quelli scritti')
    p.click('#setBtn'); wait(p, 500); p.click('#prefTz'); wait(p, 300); p.click('.zlist button:has-text("Del dispositivo")'); wait(p, 500)
    ok(p.evaluate(JOBS) == jobs0 and p.evaluate(FILES) == f0 and p.evaluate('evZone()') == 'Europe/Rome', 'tornando al dispositivo, tutto identico a prima')
    p.click('#setBack'); wait(p, 400); p.screenshot(path=SHOT + '/d-fuso.png')
    p.click('.row[data-cal] .name:has-text("Personale")'); wait(p, 600)
    p.click('#listBody .ev:has-text("Dentista")'); wait(p, 700); p.fill('#evNotes', 'portare la tessera'); save(p); ok(on() == ['Dentista'], 'evidenziato dopo il salvataggio'); p.click('#goMonth'); wait(p, 500); p.click('.row[data-cal] .name:has-text("Personale")'); wait(p, 500); ok(on() == [], 'uscendo dall’elenco si azzera'); p.click('#goMonth'); wait(p, 500)
    # date chooser
    p.click('#monthTitle'); wait(p, 200); p.locator('#dateIn').press_sequentially('14032031'); ok(p.input_value('#dateIn') == '14/03/2031', 'data scritta'); p.screenshot(path=SHOT + '/d-data.png'); p.keyboard.press('Enter'); wait(p, 500)
    ok(p.inner_text('#monthTitle') == 'Marzo 2031' and p.locator('.cell.sel .num').inner_text() == '14', 'vai alla data'); p.click('#todayBtn'); wait(p, 500)
    p.click('#monthTitle'); wait(p, 200); p.click('[aria-label="Anno successivo"]'); p.click('.mgrid >> text=Giugno'); wait(p, 500); ok(p.inner_text('#monthTitle') == 'Giugno 2027', 'anno e mese'); p.click('#todayBtn'); wait(p, 500)
    day(p, 17)
    ok(W()[0] < 1035 and W()[1] == 'visible', 'con eventi la parte destra si apre ' + str(W())); day(p, 18); ok(W() == [1280, 'hidden'], 'senza eventi si chiude ' + str(W())); p.screenshot(path=SHOT + '/d-vuoto.png'); ok(p.evaluate("document.activeElement.dataset.d") == p.evaluate("String(dn('2026-12-18'))"), 'il giorno tiene il fuoco'); p.click('#nextM'); wait(p, 700); ok(p.inner_text('#monthTitle') == 'Gennaio 2027' and p.locator('.month').count() == 1, 'cambio mese'); p.click('#prevM'); wait(p, 700); ok(W()[1] == 'visible', 'oggi ha un evento'); day(p, 17)
    for w, hh in ((1920, 1000), (900, 700), (1280, 800)):
        p.set_viewport_size({'width': w, 'height': hh}); wait(p, 500); r = p.evaluate("(()=>{const q=x=>$(x).getBoundingClientRect();return [q('#sidebar').right,q('#months').left,q('#months').right,q('#agenda').left,q('#agenda').right]})()"); ok(r[0] == r[1] and abs(r[2] - r[3]) < 1 and r[4] == w, f'mese a sinistra, eventi a destra a {w} {r}'); ok(250 <= r[4] - r[3] <= 341, f'pannello stretto a {w}: {r[4] - r[3]}'); p.screenshot(path=SHOT + f'/d-{w}.png')
    ok('Giovedì 17' in p.inner_text('#agendaTitle') and 'Dentista' in p.inner_text('#agendaBody') and p.locator('#monthAdd').is_visible(), 'eventi del giorno scelto')
    # export everything, then restore into a clean browser
    p.click('#setBtn'); wait(p, 300); ok('Frederic Bontemps' in p.inner_text('#about') and 'Versione ' in p.inner_text('#about'), 'informazioni'); p.locator('#about').scroll_into_view_if_needed(); p.screenshot(path=SHOT + '/d-about.png'); p.screenshot(path=SHOT + '/d-imp.png')
    with p.expect_download() as d: p.click('#expAll')
    arch = '/tmp/arch.zip'; d.value.save_as(arch); z = zipfile.ZipFile(arch); ok(z.testzip() is None and sorted(z.namelist()) == ['Lavoro.ics', 'Personale.ics', 'calendario.json'], 'archivio ' + str(z.namelist())); ok('token' not in z.read('calendario.json').decode(), 'niente credenziali')
    ok(p.locator('#testBell').count() == 0, 'la prova compare solo dopo averle attivate'); p.evaluate('pushTest()'); wait(p, 200); ok(p.locator('.banner').count() == 1, 'notifica di prova'); p.click('.banner [aria-label=Chiudi]'); p.click('#setBack'); wait(p, 300)
    strip = lambda L: sorted(json.dumps({k: v for k, v in x.items() if k != 'u'}, sort_keys=True) for x in L)
    q = page(b); q.set_input_files('#fileIn', arch); wait(q, 300); q.click('text=Unisci'); wait(q, 400); ok(strip(ev(q)) == strip(ev(p)), 'ripristino identico'); ok(q.locator('.row[data-cal]').count() == 2, 'calendari ripristinati')
    # import: new calendar, again = no doubles
    q.set_input_files('#fileIn', '/tmp/out.ics'); wait(q, 300); q.screenshot(path=SHOT + '/d-importa.png'); q.click('.btns >> text=Importa'); wait(q, 300); k = len(ev(q)); q.set_input_files('#fileIn', '/tmp/out.ics'); wait(q, 300); q.click('.btns >> text=Importa'); wait(q, 300); ok(len(ev(q)) == k and k == len(ev(p)) + 3, 'nessun doppione')
    q.reload(); q.wait_for_selector('.cell'); wait(q, 300); ok(len(ev(q)) == k, 'dati dopo la ricarica')
    q.set_input_files('#fileIn', {'name': 'x.ics', 'mimeType': 'text/plain', 'buffer': b'boh'}); wait(q, 300); ok('Non riesco a leggere' in q.inner_text('#toasts'), 'file sbagliato')
    # alerts going off while open
    p.evaluate("(() => { const c=calendars()[0]; putEvents(c,[cleanEvent({id:'sv',title:'Sveglia',date:'2026-12-16',time:'12:00',notify:'12:00',alerts:[{n:1,u:'h'}]})]) })()")
    t0 = p.evaluate('Date.now()');
    for _ in range(14): p.clock.run_for(600000)
    p.wait_for_timeout(200); ok(p.locator('.banner:has-text("Sveglia")').count() == 2 and 'Oggi, 12:00' in p.inner_text('#banners'), 'avvisi scattati %s' % p.locator('.banner').count()); p.screenshot(path=SHOT + '/d-banner.png')
    ok(not p.errs and not q.errs, 'errori ' + str(p.errs + q.errs)); p.context.close(); q.context.close()
    # ---------------------------------------------------------------- sync on two devices
    g = GH(); A = page(b, gh=g, now=None); B = page(b, gh=g, now=None, phone=True)
    def connect(x):
        x.evaluate('openSettings()'); x.wait_for_timeout(600); x.click('summary'); x.fill('#repoIn', 'u/cal'); x.fill('#tokIn', 't'); x.click('#ghBtn'); x.wait_for_timeout(900); x.evaluate('hideSettings()'); x.wait_for_timeout(500)
    S = lambda x: (x.evaluate('syncNow()'), x.wait_for_timeout(250))
    put = lambda x, **e: x.evaluate("e=>putEvents(calendars()[0],[cleanEvent(e)])", e)
    put(A, id='a', title='A', date='2026-12-20'); connect(A); ok('calendari/personale.json' in g.files, 'caricato'); put(B, id='b', title='B', date='2026-12-21'); connect(B); S(A)
    ids = lambda x: sorted((e['id'], e['title']) for e in ev(x)); ok(ids(A) == ids(B) == [('a', 'A'), ('b', 'B')], 'uniti ' + str((ids(A), ids(B)))); ok(A.locator('.row[data-cal]').count() == 1, 'un solo «Personale»')
    put(A, id='a', title='A2', date='2026-12-20'); put(B, id='b', title='B2', date='2026-12-21'); B.evaluate("dropEvent(calendars()[0],'a')") if False else None
    S(A); S(B); S(A); ok(ids(A) == ids(B) == [('a', 'A2'), ('b', 'B2')], 'modifiche insieme')
    A.evaluate("dropEvent(calendars()[0],'a')"); put(B, id='c', title='C', date='2026-12-22'); S(A); S(B); S(A); ok(ids(A) == ids(B) == [('b', 'B2'), ('c', 'C')], 'eliminazione')
    A.evaluate("savePrefs({accent:'#9141ac'})"); S(A); S(B); ok(B.evaluate('prefs.accent') == '#9141ac', 'impostazioni'); A.evaluate("saveCal(newCal('Altro'))"); S(A); S(B); ok(B.evaluate('cals.size') == 2, 'nuovo calendario'); B.evaluate("removeCal([...cals.values()].find(c=>c.name==='Altro'))"); S(B); S(A); ok(A.evaluate('cals.size') == 1, 'calendario eliminato')
    w = g.writes; S(A); S(B); ok(g.writes == w, 'nessun invio inutile'); g.down = 1; put(B, id='d', title='D', date='2026-12-23'); S(B); ok('in attesa' in B.evaluate("document.querySelector('.net').textContent"), 'offline'); g.down = 0; B.wait_for_timeout(1500); S(B); S(A); ok(('d', 'D') in ids(A), 'ritorno in linea')
    ok(not A.errs, 'errori A ' + str(A.errs)); A.reload(); A.wait_for_timeout(800); A.context.set_offline(True); A.reload(); A.wait_for_timeout(500); ok(A.locator('.cell').count() > 27 and len(ev(A)) == 3, 'si apre senza rete'); A.context.close(); B.context.close()
    # ---------------------------------------------------------------- phone
    p = page(b, phone=True); cdp = p.context.new_cdp_session(p)
    p.set_input_files('#fileIn', arch); wait(p, 300); p.tap('text=Unisci'); wait(p, 400); p.screenshot(path=SHOT + '/t-mese.png')
    def swipe(x0, x1, y=250, y1=None, hold=False):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y}]})
        for i in range(1, 11): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / 10, 'y': y + ((y1 or y) - y) * i / 10}]}); p.wait_for_timeout(12)
        if hold: p.screenshot(path=SHOT + '/t-swipe.png')
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); wait(p, 700)
    H = lambda: p.evaluate("(()=>{const q=x=>$(x).getBoundingClientRect();return [q('#agenda').top,q('#agenda').bottom,innerHeight,q('#months').height]})()"); h = H(); ok(abs(h[0] - h[2] / 2) < 2 and h[1] == h[2], 'metà e metà ' + str(h)); ok('Mercoledì 16 dicembre 2026 · oggi' == p.inner_text('#agendaTitle') and 'Consegna' in p.inner_text('#agendaBody'), 'si apre su oggi')
    swipe(330, 90, hold=True); ok(p.inner_text('#agendaTitle') == 'Venerdì 1 gennaio 2027' and p.locator('.cell.sel .num').inner_text() == '1', 'altro mese: il primo giorno ' + p.inner_text('#agendaTitle')); p.tap('.cell.out:has(.num:text-is("31"))'); wait(p, 700); ok(p.inner_text('#monthTitle') == 'Dicembre 2026' and 'Giovedì 31 dicembre' in p.inner_text('#agendaTitle'), 'tocco su un giorno dell’altro mese'); p.tap('#todayBtn'); wait(p, 400)
    swipe(330, 90); ok(p.inner_text('#monthTitle') == 'Gennaio 2027', 'scorri avanti ' + p.inner_text('#monthTitle')); ok(p.locator('.month').count() == 1 and p.evaluate('state.view') == 'month', 'resta un mese'); swipe(60, 320); ok(p.inner_text('#monthTitle') == 'Dicembre 2026', 'scorri indietro'); swipe(200, 185); ok(p.inner_text('#monthTitle') == 'Dicembre 2026' and p.locator('.month').count() == 1, 'scorrimento corto')
    if p.evaluate('state.view') != 'month': back(p)
    p.tap('.cell:not(.out):has(.num:text-is("17"))'); wait(p, 800); ok(p.evaluate('state.view') == 'month' and 'Giovedì 17' in p.inner_text('#agendaTitle') and p.locator('.cell.sel').count() == 1, 'il giorno scelto sta sotto il mese'); p.screenshot(path=SHOT + '/t-giorno.png'); p.tap('#agendaBody .ev'); wait(p, 800); p.screenshot(path=SHOT + '/t-evento.png'); p.evaluate("$('#evBody').scrollTop=520"); p.screenshot(path=SHOT + '/t-evento2.png'); ok(p.locator('#evHead').is_visible() and p.inner_text('#evHead') == 'Dentista' and p.evaluate("$('#evBody').scrollTop") > 100, 'il nome resta visibile scorrendo')
    ok(p.evaluate("document.documentElement.scrollWidth") <= 390 and p.evaluate("$('#evBody').scrollWidth<=$('#evBody').clientWidth"), 'niente che esce dallo schermo')
    p.evaluate("putEvents(calendars()[0],[cleanEvent({id:'cima',title:'Altro evento',date:'2026-12-17',time:'18:00',notify:'18:00',alerts:[{n:1,u:'h'},{n:1,u:'d'}]})])"); top = lambda: p.evaluate("$('#evBody').scrollTop")
    for t in ('Altro evento', 'Dentista'): p.go_back(); wait(p, 800); p.tap(f'#agendaBody .ev:has-text("{t}")'); wait(p, 800); ok(top() == 0 and p.inner_text('#evHead') == t, f'si apre dalla cima: {t} {top()}'); p.evaluate("$('#evBody').scrollTop=400"); ok(top() > 200, 'scorre')
    p.evaluate("dropEvent(calendars()[0],'cima')")
    p.go_back(); wait(p, 800); ok(p.evaluate('state.view') == 'month' and on() == ['Dentista'] and 'Giovedì 17' in p.inner_text('#agendaTitle'), 'indietro: stesso giorno, evento evidenziato')
    p.tap('.cell:not(.out):has(.num:text-is("22"))'); wait(p, 300); ok('Nessun evento' in p.inner_text('#agendaBody'), 'giorno vuoto'); p.tap('#monthAdd'); wait(p, 800); ok(p.input_value('#evDate') == '2026-12-22', 'nuovo evento nel giorno scelto'); p.fill('#evTitle', 'Spostato'); p.fill('#evDate', '2027-02-10'); p.dispatch_event('#evDate', 'change'); p.evaluate('document.activeElement.blur()'); wait(p, 300); p.tap('#evSave'); wait(p, 800)
    ok(p.inner_text('#monthTitle') == 'Febbraio 2027' and 'Spostato' in p.inner_text('#agendaBody'), 'dopo il salvataggio si vede dov’è ' + p.inner_text('#monthTitle')); p.evaluate("dropEvent(calendars().find(c=>[...c.events.values()].some(e=>e.title==='Spostato')),[...cals.values()].flatMap(c=>[...c.events.values()]).find(e=>e.title==='Spostato').id);jump(today())"); wait(p, 700)
    for w, hh in ((375, 667), (430, 932), (844, 390), (932, 430), (667, 375)):
        p.set_viewport_size({'width': w, 'height': hh}); wait(p, 400); p.evaluate("toMonth(2027,8)"); wait(p, 700); p.screenshot(path=SHOT + f'/t-{w}.png'); ok(p.evaluate("[...document.querySelectorAll('.month .cell')].every(c=>c.scrollHeight<=c.clientHeight+1)"), f'sei settimane ci stanno a {w}x{hh}'); h = H(); ok(h[1] - h[0] > 200, f'spazio per gli eventi a {w}x{hh} ' + str(h));
        if w > hh: r = p.evaluate("(()=>{const a=$('#agenda').getBoundingClientRect(),m=$('#months').getBoundingClientRect();return [m.left,m.right,a.left,a.right,innerWidth]})()"); ok(r[0] == 0 and abs(r[1] - r[4] / 2) < 2 and abs(r[2] - r[4] / 2) < 2 and r[3] == r[4] and not p.locator('#sidebar').is_visible(), f'girato: sinistra e destra a {w}x{hh} ' + str(r))
        p.evaluate("jump(today())"); wait(p, 700)
    p.set_viewport_size({'width': 390, 'height': 780}); wait(p, 400); p.tap('#toCals'); wait(p, 800); ok(p.evaluate('state.view') == 'cals', 'calendari'); p.screenshot(path=SHOT + '/t-cal.png')
    p.tap('.row:has-text("Personale") .name'); wait(p, 800); p.screenshot(path=SHOT + '/t-elenco.png'); p.tap('#listPane [data-back]'); wait(p, 800); ok(p.evaluate('state.view') == 'cals', 'elenco → calendari'); p.tap('#goMonth'); wait(p, 800); ok(p.evaluate('state.view') == 'month', 'vista mese')
    ok(not p.errs, 'errori telefono ' + str(p.errs)); p.context.close()
    # a slow start: the month is first drawn before the data are there, and must fill up when they arrive
    for ph in (True, False):
        p = page(b, phone=ph, now=None); p.evaluate("putEvents(calendars()[0],[cleanEvent({id:'lento',title:'Lento',date:iso(today()),time:'10:00'})])"); p.wait_for_timeout(400)
        p.context.add_init_script("{const o=IDBFactory.prototype.open;IDBFactory.prototype.open=function(...a){const r=o.apply(this,a),s=Object.getOwnPropertyDescriptor(IDBRequest.prototype,'onsuccess')||Object.getOwnPropertyDescriptor(IDBOpenDBRequest.prototype,'onsuccess');Object.defineProperty(r,'onsuccess',{set(f){s.set.call(r,e=>setTimeout(()=>f(e),window.lento||0))}});return r}}")
        for wait_ in (0, 400):
            p.add_init_script("window.lento=%d" % wait_)
            p.reload(); p.wait_for_timeout(1300); ok(len(dots(p)) >= 1 and 'Lento' in p.inner_text('#agendaBody'), f'mese corrente dopo un avvio lento di {wait_} ms, telefono={ph}: {dots(p)}')
        p.context.close()
    p = page(b, dark=True); p.set_input_files('#fileIn', arch); wait(p, 300); p.click('text=Unisci'); wait(p, 3000); p.screenshot(path=SHOT + '/d-scuro.png'); b.close()
print(n - len(bad), 'su', n, 'OK')
