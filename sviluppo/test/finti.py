"""Dropbox finto (PKCE, elenco a pagine, conflitti per rev), GitHub finto e pagina servita in locale."""
import json, os, re, hashlib, base64, threading, http.server, functools
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
PAGE = re.sub(r"const DBX_KEY = '[^']*'", "const DBX_KEY = 'testkey'", open(ROOT + '/index.html').read())
PAGE = re.sub(r"const PUSH_URL = '[^']*'", "const PUSH_URL = ''", PAGE)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(s):
        if urlparse(s.path).path in ('/', '/index.html'):
            b = PAGE.encode(); s.send_response(200); s.send_header('Content-Type', 'text/html'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
        elif urlparse(s.path).path == '/sw.js': # lo stesso indirizzo del servizio che ha la pagina: mai quello vero
            b = re.sub(r"const PUSH_URL = '[^']*'", re.search(r"const PUSH_URL = '[^']*'", PAGE)[0], open(ROOT + '/sw.js').read()).encode(); s.send_response(200); s.send_header('Content-Type', 'text/javascript'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
        else: super().do_GET()
def serve(port):
    srv = http.server.ThreadingHTTPServer(('localhost', port), functools.partial(H, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start(); return f'http://localhost:{port}/'
bad = []; tot = [0]
def ok(c, m):
    tot[0] += 1; os.environ.get('V') and print('.', m, flush=True)
    if not c: bad.append(m); print('  NO:', m)
class D:
    def __init__(s): s.files = {}; s.rev = 0; s.chal = None; s.redirect = None; s.toks = {'acc0'}; s.revoked = False; s.writes = 0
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
            L = [{'.tag': 'file', 'path_display': k, 'rev': v[1], 'content_hash': hashlib.sha256(hashlib.sha256(v[0]).digest()).hexdigest()} for k, v in sorted(s.files.items())]; i = 0 if not ep.endswith('continue') else int(json.loads(q.post_data)['cursor'])
            return out(200, {'entries': L[i:i + 1], 'cursor': str(i + 1), 'has_more': i + 1 < len(L)})
        a = json.loads(q.headers.get('dropbox-api-arg') or q.post_data); cur = s.files.get(a['path'])
        if ep == 'files/download':
            for v in s.files.values():
                if 'rev:' + v[1] == a['path']: return out(200, v[0])
            return out(409, {'error_summary': 'path/not_found/'})
        if ep == 'files/upload':
            m = a['mode']
            if m != 'overwrite' and (m == 'add') != (cur is None) or (m != 'overwrite' and cur and m['update'] != cur[1]): return out(409, {'error_summary': 'path/conflict/file/'})
            s.rev += 1; s.writes += 1; s.files[a['path']] = (q.post_data_buffer, f'r{s.rev}'); return out(200, {'rev': f'r{s.rev}'})
        if ep == 'files/delete_v2':
            if not cur: return out(409, {'error_summary': 'path_lookup/not_found/'})
            del s.files[a['path']]; return out(200, {})
class GH:
    def __init__(s, repo='u/cal', private=True): s.repo = repo; s.private = private; s.files = {}; s.writes = 0
    def sha(s, b): return hashlib.sha1(b'blob %d\0' % len(b) + b).hexdigest()
    def route(s, r):
        if getattr(s, 'down', 0): return r.abort()
        q = r.request; p = q.url.split('/repos/' + s.repo, 1)[1].split('?')[0]; h = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
        def out(c, d): r.fulfill(status=c, headers=h, content_type='application/json', body=json.dumps(d))
        if q.method == 'OPTIONS': return out(200, {})
        if p == '': return out(200, {'default_branch': 'main', 'private': s.private})
        if '/git/trees/' in p: return out(200, {'tree': [{'type': 'blob', 'path': k, 'sha': s.sha(v)} for k, v in s.files.items()]})
        if '/git/blobs/' in p:
            for v in s.files.values():
                if s.sha(v) == p.split('/')[-1]: return out(200, {'content': base64.b64encode(v).decode()})
            return out(404, {})
        k = p.split('/contents/')[1]; b = json.loads(q.post_data); cur = s.files.get(k)
        if (s.sha(cur) if cur is not None else None) != b.get('sha'): return out(409, {'message': 'conflict'})
        if q.method == 'PUT': s.files[k] = base64.b64decode(b['content']); s.writes += 1; return out(200, {'content': {'sha': s.sha(s.files[k])}})
        del s.files[k]; return out(200, {})
