"""Copia di sicurezza (Dropbox -> GitHub, GitHub -> Dropbox, solo locale) e blocco con passkey."""
from finti import *
URL = serve(8913)
def page(b, *mocks, phone=False, home=False):
    o = dict(viewport={'width': 390, 'height': 780}, is_mobile=True, has_touch=True) if phone else dict(viewport={'width': 1200, 'height': 900})
    c = b.new_context(locale='it-IT', timezone_id='Europe/Rome', service_workers='block', **o)
    for m in mocks: c.route(re.compile(r'https://.*dropbox.*') if isinstance(m, D) else re.compile('https://api.github.com/repos/' + m.repo + r'(/|$|\?)'), m.route)
    p = c.new_page(); p.errs = []; p.on('pageerror', lambda e: p.errs.append(str(e))); p.goto(URL); p.wait_for_timeout(700); return p
put = lambda p, **e: p.evaluate("e=>putEvents(calendars()[0],[cleanEvent(e)])", e)
S = lambda p, ms=1500: (p.evaluate('syncNow()'), p.wait_for_timeout(ms))
ids = lambda p: p.evaluate("[...cals.values()].flatMap(c=>[...c.events.values()].map(e=>e.title)).sort()")
txt = lambda v: (v if isinstance(v, bytes) else v[0]).decode()
def ghcopy(p, repo):
    p.click('#mirrorGh summary'); p.fill('#mRepo', repo); p.fill('#mTok', 'tokcopia'); p.click('#mirrorGhBtn'); p.wait_for_timeout(900)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    # Dropbox principale, copia su GitHub
    d, g = D(), GH('u/copia'); A = page(b, d, g); put(A, id='a', title='Uno', date='2026-12-20'); A.evaluate('openSettings()'); A.click('#dbxBtn'); A.wait_for_timeout(1500)
    ok(A.locator('#mirrorDbx').count() == 0 and A.locator('#mirrorGh').count() == 1, 'con Dropbox si offre solo GitHub'); ghcopy(A, 'https://github.com/u/copia')
    ok(set(g.files) == {k[1:] for k in d.files} and g.files['calendari/personale.json'] == d.files['/calendari/personale.json'][0], 'copia identica ' + str(list(g.files))); ok('Copia su GitHub (u/copia)' in A.inner_text('#mirrorGroup') and 'Ultima copia' in A.inner_text('#mirrorWhen'), 'stato'); A.screenshot(path='/tmp/copia.png', full_page=True); A.locator('#mirrorGroup').scroll_into_view_if_needed(); A.screenshot(path='/tmp/copia.png')
    w = g.writes; S(A); ok(g.writes == w, 'nessun reinvio'); put(A, id='b', title='Due', date='2026-12-21'); S(A, 2500); ok('Due' in txt(g.files['calendari/personale.json']), 'nuova modifica copiata')
    g.files['calendari/personale.json'] = b'rotto'; A.click('#mirrorNow'); A.wait_for_timeout(900); ok('Due' in txt(g.files['calendari/personale.json']) and ids(A) == ['Due', 'Uno'], 'la copia non viene mai riletta')
    d.route_, d.route = d.route, None
    A.context.unroute_all(); A.context.route(re.compile(r'https://.*dropbox.*'), lambda r: r.abort()); A.context.route(re.compile('https://api.github.com/.*'), g.route); put(A, id='c', title='Tre', date='2026-12-22'); S(A, 2000); ok('Tre' not in txt(g.files['calendari/personale.json']), 'le modifiche in sospeso non vengono copiate'); d.route = d.route_
    A.context.unroute_all(); A.context.route(re.compile(r'https://.*dropbox.*'), d.route); A.context.route(re.compile('https://api.github.com/.*'), g.route); S(A, 2500); ok('Tre' in txt(g.files['calendari/personale.json']), 'copiata dopo la conferma')
    A.evaluate("saveCal(newCal('X'))"); S(A, 2500); n = len(g.files); A.evaluate("removeCal(calendars()[1])"); S(A, 2500); ok(n == 2 and len(g.files) == 1, 'calendario eliminato anche nella copia')
    g.files['README.md'] = b'mio'; A.evaluate("mirror.sig=null;mirrorNow()"); A.wait_for_timeout(700); ok('README.md' in g.files, 'gli altri file del repository non si toccano')
    A.reload(); A.wait_for_timeout(1500); put(A, id='e', title='Quattro', date='2026-12-23'); S(A, 2500); ok('Quattro' in txt(g.files['calendari/personale.json']), 'continua dopo la ricarica')
    exp = A.evaluate("(()=>{let o;const m=makeZip;return JSON.stringify([...files.values()].map(f=>f.text))})()"); ok('tokcopia' not in exp, 'il token non finisce nei file')
    A.evaluate('openSettings()'); A.click('#mirrorStop'); A.wait_for_timeout(300); ok(not A.evaluate("localStorage.getItem('cal.mirror')") and len(g.files) == 2, 'copia interrotta, file conservati')
    g.private = False; ghcopy(A, 'u/copia'); ok('pubblico' in A.inner_text('#toasts') and not A.evaluate('cfg.mirror'), 'repository pubblico rifiutato'); ok(not A.errs, str(A.errs)); A.context.close()
    # GitHub principale, copia su Dropbox
    d, g = D(), GH('u/cal'); B = page(b, d, g); put(B, id='a', title='Uno', date='2026-12-20'); B.evaluate('openSettings()'); B.click('summary >> nth=0'); B.fill('#repoIn', 'u/cal'); B.fill('#tokIn', 't'); B.click('#ghBtn'); B.wait_for_timeout(1000)
    ok(B.locator('#mirrorGh').count() == 0, 'con GitHub si offre solo Dropbox'); B.click('#mirrorDbx'); B.wait_for_timeout(2200); ok(B.evaluate('isGH()&&!isDbx()&&cfg.mirror.kind') == 'dropbox' and d.files['/calendari/personale.json'][0] == g.files['calendari/personale.json'], 'copia su Dropbox')
    put(B, id='b', title='Due', date='2026-12-21'); S(B, 2500); ok('Due' in txt(d.files['/calendari/personale.json']), 'aggiornata'); w = d.writes; B.evaluate('mirror.sig=null;mirrorNow()'); B.wait_for_timeout(600); ok(d.writes == w, 'impronta Dropbox uguale: nessun reinvio'); ok(not B.errs, str(B.errs)); B.context.close()
    # solo locale: i dati spariti non rovinano la copia
    g = GH('u/copia'); C = page(b, g); put(C, id='a', title='Uno', date='2026-12-20'); C.evaluate('openSettings()'); ghcopy(C, 'u/copia'); put(C, id='b', title='Due', date='2026-12-21'); C.wait_for_timeout(3800); ok('Due' in txt(g.files['calendari/personale.json']), 'copia senza servizio principale')
    C.evaluate("store.run('readwrite',s=>s.clear())"); C.reload(); C.wait_for_timeout(2500); ok('Due' in txt(g.files['calendari/personale.json']) and not C.evaluate('cfg.mirror'), 'copia salva dopo la perdita dei dati'); C.context.close()
    # blocco
    L = page(b, phone=True); cdp = L.context.new_cdp_session(L); cdp.send('WebAuthn.enable'); au = cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True, 'hasUserVerification': True, 'isUserVerified': True, 'automaticPresenceSimulation': True}})['authenticatorId']
    ver = lambda v: cdp.send('WebAuthn.setUserVerified', {'authenticatorId': au, 'isUserVerified': v}); lk = lambda: L.evaluate('locked()')
    put(L, id='s', title='Segreto', date='2026-12-16'); ok(not lk(), 'spento di default'); L.evaluate('openSettings()'); L.wait_for_timeout(700); ok(L.locator('#lockGroup').is_visible(), 'voce visibile'); L.locator('#lockSw').scroll_into_view_if_needed(); L.screenshot(path='/tmp/blocco1.png'); L.tap('#lockSw'); L.wait_for_timeout(700); ok(L.evaluate("!!lockCfg()") and L.get_attribute('#lockSw', 'aria-checked') == 'true', 'attivato')
    L.evaluate('hideSettings()'); L.wait_for_timeout(500)
    hide = lambda v: L.evaluate("v=>{Object.defineProperty(document,'hidden',{value:v,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}", v)
    ver(False); L.evaluate("void toggleHidden('personale')"); L.wait_for_timeout(300); hide(True); ok(lk(), 'bloccato in background'); hide(False); L.wait_for_timeout(1200); ok(lk(), 'resta bloccato senza verifica'); ok(L.locator('#lockScreen').is_visible() and not L.locator('.dialog').is_visible() and not L.locator('.cell').first.is_visible(), 'niente si vede sotto'); L.screenshot(path='/tmp/blocco2.png')
    L.evaluate("notify({ts:1,day:today(),c:'personale',e:{id:'s',title:'Segreto',time:null}})"); ok(not L.locator('.banner').is_visible(), 'avvisi coperti'); L.tap('#unlockBtn'); L.wait_for_timeout(900); ok(lk(), 'ancora bloccato'); ver(True); L.tap('#unlockBtn'); L.wait_for_timeout(700); ok(not lk() and L.locator('.dialog').is_visible(), 'sbloccato, tutto come prima')
    L.evaluate("$$('.scrim').forEach(x=>x.closeWith(null))"); ver(False); L.reload(wait_until='domcontentloaded'); ok(lk(), 'bloccato all’avvio'); L.wait_for_timeout(900); ver(True); L.tap('#unlockBtn'); L.wait_for_timeout(700); ok(not lk(), 'sbloccato dopo l’avvio')
    ver(False); L.evaluate('openSettings()'); L.wait_for_timeout(700); L.locator('#lockSw').scroll_into_view_if_needed(); L.tap('#lockSw'); L.wait_for_timeout(800); ok(L.evaluate('!!lockCfg()'), 'per toglierlo serve la verifica')
    L.evaluate("localStorage.setItem('notes.prova','1')"); hide(True); hide(False); L.wait_for_timeout(500); L.tap('#lockReset'); L.wait_for_timeout(400); ok(L.locator('.overlock .dialog').is_visible(), 'via d’uscita'); L.tap('text=Cancella e azzera'); L.wait_for_timeout(1500); ok(not lk() and ids(L) == [] and L.evaluate("localStorage.getItem('notes.prova')") == '1', 'azzerato, senza toccare Note'); ok(not L.errs, str(L.errs)); b.close()
print(tot[0] - len(bad), 'su', tot[0], 'OK')
