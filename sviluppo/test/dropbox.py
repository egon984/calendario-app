"""Dropbox finto: accesso PKCE, elenco a pagine, conflitti per rev, due dispositivi."""
import json, os, re, hashlib, base64, threading, http.server, functools
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
PAGE = re.sub(r"const DBX_KEY = '[^']*'", "const DBX_KEY = 'testkey'", open(ROOT + '/index.html').read())
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(s):
        if urlparse(s.path).path in ('/', '/index.html'):
            b = PAGE.encode(); s.send_response(200); s.send_header('Content-Type', 'text/html'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
        else: super().do_GET()
srv = http.server.ThreadingHTTPServer(('localhost', 8912), functools.partial(H, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://localhost:8912/'; n = 0; bad = []
def ok(c, m):
    global n; n += 1
    if not c: bad.append(m); print('  NO:', m)
class D:
    files = {}; rev = 0; chal = None; redirect = None; toks = {'acc0'}; revoked = False; writes = 0
    def route(s, r):
        q = r.request; u = urlparse(q.url); h = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
        out = lambda c, d: r.fulfill(status=c, headers=h, content_type='application/json', body=d if isinstance(d, (str, bytes)) else json.dumps(d))
        if q.method == 'OPTIONS': return out(200, {})
        if u.netloc == 'www.dropbox.com':
            a = {k: v[0] for k, v in parse_qs(u.query).items()}; s.chal = a['code_challenge']; s.redirect = a.get('redirect_uri'); s.q = a
            if not s.redirect: return r.fulfill(status=200, content_type='text/html', body='codice: C1')
            return r.fulfill(status=302, headers={'location': f"{s.redirect}?code=C1&state={a['state']}"})
        if u.path == '/oauth2/token':
            f = {k: v[0] for k, v in parse_qs(q.post_data).items()}
            if f['grant_type'] == 'authorization_code':
                c = base64.urlsafe_b64encode(hashlib.sha256(f['code_verifier'].encode()).digest()).decode().rstrip('=')
                if c != s.chal or f.get('redirect_uri') != s.redirect or f['client_id'] != 'testkey': return out(400, {'error': 'invalid_grant'})
                return out(200, {'access_token': 'acc0', 'refresh_token': 'ref', 'expires_in': 14400})
            t = f'acc{len(s.toks)}'; s.toks.add(t); return out(200, {'access_token': t, 'expires_in': 14400})
        if q.headers['authorization'][7:] not in s.toks: return out(401, {'error_summary': 'expired_access_token/'})
        ep = u.path[3:]
        if ep == 'users/get_current_account': return out(200, {'email': 'anna@x.it'})
        if ep == 'auth/token/revoke': s.revoked = True; return out(200, 'null')
        if ep.startswith('files/list_folder'):
            L = [{'.tag': 'file', 'path_display': k, 'rev': v[1]} for k, v in sorted(s.files.items())]; i = 0 if not ep.endswith('continue') else int(json.loads(q.post_data)['cursor'])
            return out(200, {'entries': L[i:i + 1], 'cursor': str(i + 1), 'has_more': i + 1 < len(L)})
        a = json.loads(q.headers.get('dropbox-api-arg') or q.post_data); cur = s.files.get(a['path'])
        if ep == 'files/download':
            for v in s.files.values():
                if 'rev:' + v[1] == a['path']: return out(200, v[0])
            return out(409, {'error_summary': 'path/not_found/'})
        if ep == 'files/upload':
            m = a['mode']
            if (m == 'add') != (cur is None) or (cur and m['update'] != cur[1]): return out(409, {'error_summary': 'path/conflict/file/'})
            s.rev += 1; s.writes += 1; s.files[a['path']] = (q.post_data_buffer, f'r{s.rev}'); return out(200, {'rev': f'r{s.rev}'})
        if ep == 'files/delete_v2':
            if not cur: return out(409, {'error_summary': 'path_lookup/not_found/'})
            del s.files[a['path']]; return out(200, {})
d = D()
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
print(n - len(bad), 'su', n, 'OK')
