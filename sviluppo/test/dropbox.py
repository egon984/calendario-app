"""Collegamento a Dropbox con due dispositivi."""
from finti import *
d = D()
URL = serve(8912)
def page(b, home=False):
    c = b.new_context(locale='it-IT', timezone_id='Europe/Rome', service_workers='block', viewport={'width': 1200, 'height': 800}); c.route(re.compile(r'https://.*dropbox.*'), d.route)
    if home: c.add_init_script("Object.defineProperty(navigator,'standalone',{value:true})")
    p = c.new_page(); p.errs = []; p.on('pageerror', lambda e: p.errs.append(str(e))); p.goto(URL); p.wait_for_timeout(700); return p
put = lambda p, **e: p.evaluate("e=>putEvents(calendars()[0],[cleanEvent(e)])", e)
S = lambda p: (p.evaluate('syncNow()'), p.wait_for_timeout(350))
ids = lambda p: p.evaluate("[...cals.values()].flatMap(c=>[...c.events.values()].map(e=>e.title)).sort()")
with sync_playwright() as pw:
    b = pw.chromium.launch(); A = page(b); put(A, id='a', title='Perché 🎂', date='2026-12-20'); A.wait_for_timeout(300)
    A.click('#setBtn'); A.wait_for_timeout(400); A.screenshot(path='/tmp/dbx.png'); A.click('#dbxBtn'); A.wait_for_timeout(1500)
    ok(A.url == URL and A.evaluate('isDbx()'), 'accesso dal browser ' + A.url); ok(d.q['token_access_type'] == 'offline', 'accesso duraturo'); ok('anna@x.it' in A.inner_text('#setBody'), 'mostra l’account')
    ok('/calendari/personale.json' in d.files and 'Perché 🎂' in d.files['/calendari/personale.json'][0].decode(), 'caricato')
    ls = A.evaluate('JSON.stringify(localStorage)'); ok('ref' in ls and 'acc0' not in ls, 'solo il refresh token')
    B = page(b, home=True); put(B, id='b', title='B', date='2026-12-21'); B.click('#setBtn'); B.wait_for_timeout(400); B.click('#dbxBtn'); B.wait_for_timeout(600)
    ok(d.redirect is None, 'dalla Home: niente ritorno automatico'); B.fill('.dialog input', 'C1'); B.click('.dialog >> text=Collega >> nth=-1'); B.wait_for_timeout(1200); S(A)
    ok(ids(A) == ids(B) == ['B', 'Perché 🎂'], 'uniti ' + str((ids(A), ids(B))))
    d.toks = {'x', 'y', 'z'}; put(A, id='c', title='C', date='2026-12-22'); put(B, id='d', title='D', date='2026-12-22'); S(A); S(B); S(A); ok(ids(A) == ids(B) == ['B', 'C', 'D', 'Perché 🎂'], 'accesso rinnovato e conflitto unito ' + str((ids(A), ids(B))))
    A.evaluate("savePrefs({accent:'#9141ac'}); saveCal(newCal('Altro'))"); S(A); S(B); ok(B.evaluate("cals.size+prefs.accent") == '2#9141ac', 'più file, elenco a pagine'); B.evaluate("removeCal(calendars()[1])"); S(B); S(A); ok(A.evaluate('cals.size') == 1 and len(d.files) == 2, 'eliminazione')
    w = d.writes; S(A); S(B); ok(w == d.writes, 'nessun invio inutile')
    A.evaluate('openSettings()'); A.wait_for_timeout(300); A.click('#offBtn'); A.wait_for_timeout(200); A.click('.dialog >> text=Scollega >> nth=-1'); A.wait_for_timeout(400); ok(d.revoked and not A.evaluate('synced()') and len(ids(A)) == 4 and 'ref' not in (A.evaluate("localStorage.getItem('cal.dbx')") or ''), 'scollegato, eventi conservati')
    ok(not A.errs and not B.errs, 'errori ' + str(A.errs + B.errs)); b.close()
print(tot[0] - len(bad), 'su', tot[0], 'OK')
