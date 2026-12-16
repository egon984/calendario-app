"""Servizio notifiche vero (wrangler dev) con un finto servizio push del browser: cifratura, orari, piu' dispositivi."""
import subprocess, time, datetime as dt, signal, finti, http_ece
from finti import *
from cryptography.hazmat.primitives.asymmetric import ec, utils
from cryptography.hazmat.primitives import hashes, serialization
S_DIR = os.path.join(ROOT, 'servizio'); API = 'http://localhost:8787'; PUSH = 'http://localhost:8921/'
finti.PAGE = re.sub(r"const PUSH_URL = '[^']*'", f"const PUSH_URL = '{API}'", PAGE); URL = serve(8914)
ub = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4)); eb = lambda b: base64.urlsafe_b64encode(b).decode().rstrip('=')
got = []; answer = {}
class P(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(s):
        b = s.rfile.read(int(s.headers['Content-Length'])); name = s.path[1:]; code = answer.get(name, [201]); code = code.pop(0) if len(code) > 1 else code[0]
        got.append((time.time(), name, dict(s.headers), b, code)); s.send_response(code); s.end_headers()
threading.Thread(target=http.server.ThreadingHTTPServer(('localhost', 8921), P).serve_forever, daemon=True).start()
subprocess.run(['rm', '-rf', ROOT + '/.wrangler', S_DIR + '/.wrangler']); env = {k: v for k, v in os.environ.items() if 'proxy' not in k.lower()}
w = subprocess.Popen(['npx', 'wrangler', 'dev', '--config', '../wrangler.jsonc', '--persist-to', S_DIR + '/.wrangler/state', '--port', '8787', '--var', 'ORIGINS:http://localhost:8914', '--var', f'TEST_PUSH:{PUSH}', '--var', 'MAX_DEVICES:20'], cwd=S_DIR, env=env | {'CI': '1', 'WRANGLER_SEND_METRICS': 'false'}, stdout=open('/tmp/wr.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
import urllib.request
def req(m, p, secret=None, body=None, origin='http://localhost:8914'):
    r = urllib.request.Request(API + p, method=m, data=json.dumps(body).encode() if body is not None else None, headers={'Origin': origin, **({'Authorization': 'Bearer ' + secret} if secret else {})})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=20) as x: return x.status, x.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
try:
    for i in range(60):
        try:
            if req('GET', '/')[0] == 200: break
        except Exception: time.sleep(1)
    key = json.loads(req('GET', '/key')[1])['key']; ok(len(ub(key)) == 65 and key == json.loads(req('GET', '/key')[1])['key'], 'chiave stabile')
    # richieste non valide
    D1, K1 = 'a' * 22, 's' * 43
    ok(req('GET', '/key', origin='https://altro.it')[0] == 403, 'solo dal calendario'); ok(req('PUT', f'/d/{D1}', K1, {'endpoint': 'https://esempio.it/x'})[0] == 400, 'solo servizi push veri'); ok(req('PUT', f'/d/{D1}', K1, {'endpoint': 'https://fcm.googleapis.com.evil.it/x'})[0] == 400, 'nome simile rifiutato')
    ok(req('GET', f'/d/{D1}', K1)[0] == 404, 'sconosciuto'); ok(req('PUT', f'/d/{D1}', K1, {'endpoint': PUSH + 'raw'})[0] == 200, 'registrato'); ok(req('GET', f'/d/{D1}', 'x' * 43)[0] == 403 and req('PUT', f'/d/{D1}', 'x' * 43, {'endpoint': PUSH + 'raw'})[0] == 403, 'segreto sbagliato')
    ok(req('POST', f'/d/{D1}', K1, {'add': [['corto', 1, 'aa']]})[0] == 400, 'dati non validi')
    now = int(time.time() * 1000); answer['raw'] = [503, 201]; req('POST', f'/d/{D1}', K1, {'add': [['k' * 12, now + 1500, 'AAAA'], ['v' * 12, now - 25 * 3600000, 'AAAA']]}); time.sleep(4)
    ok(len([g for g in got if g[1] == 'raw']) == 1 and abs(got[0][0] * 1000 - now - 1500) < 900, 'in orario, e non i troppo vecchi'); time.sleep(15); ok([g[4] for g in got if g[1] == 'raw'] == [503, 201], 'riprova dopo un errore ' + str([g[4] for g in got])); ok(json.loads(req('GET', f'/d/{D1}', K1)[1]) == {'keys': []}, 'lista vuota dopo l’invio')
    answer['raw'] = [410]; req('POST', f'/d/{D1}', K1, {'add': [['z' * 12, now, 'AAAA']]}); time.sleep(2); ok(req('GET', f'/d/{D1}', K1)[0] == 404, 'dispositivo sparito: cancellato')
    # l'app
    g = GH()
    def device(b, name, perm='granted', no=True):
        pk = ec.generate_private_key(ec.SECP256R1()); auth = os.urandom(16); pub = pk.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        c = b.new_context(locale='it-IT', timezone_id='Europe/Rome', viewport={'width': 1200, 'height': 900}); c.grant_permissions(['notifications'], origin=URL[:-1]); c.route('https://api.github.com/**', g.route)
        c.add_init_script("""(()=>{let s=null;const ub=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)).buffer;
          Object.defineProperty(Notification,'permission',{get:()=>window.perm});window.perm=localStorage.getItem('perm')||'%s';Notification.requestPermission=async()=>{localStorage.setItem('perm','granted');return window.perm='granted'};
          PushManager.prototype.getSubscription=async()=>s;PushManager.prototype.subscribe=async o=>{window.subs=(window.subs||0)+1;return s={options:{applicationServerKey:o.applicationServerKey.buffer},unsubscribe:async()=>{s=null;return true},toJSON:()=>({endpoint:'%s%s',keys:{p256dh:'%s',auth:'%s'}})}}})()""" % (perm, PUSH, name, eb(pub), eb(auth)))
        if no: c.add_init_script("if(!localStorage.getItem('visto')){localStorage.setItem('visto','1');localStorage.setItem('cal.pushNo','true')}")
        p = c.new_page(); p.errs = []; p.on('pageerror', lambda e: p.errs.append(str(e)) if "'localStorage' property" not in str(e) else None); p.goto(URL); p.wait_for_timeout(900); p.pk, p.auth, p.name = pk, auth, name; return p
    def msgs(p): return [(t, json.loads(http_ece.decrypt(b, private_key=p.pk, auth_secret=p.auth, version='aes128gcm').rstrip(b'\0')), h) for t, n, h, b, c in got if n == p.name]
    def link(p): p.evaluate('openSettings()'); p.wait_for_timeout(400); p.click('summary >> nth=0'); p.fill('#repoIn', 'u/cal'); p.fill('#tokIn', 't'); p.click('#ghBtn'); p.wait_for_timeout(1200)
    put = lambda p, **e: p.evaluate("e=>putEvents(calendars()[0],[cleanEvent(e)])", e)
    Y = lambda p, ms=900: (p.evaluate('syncNow()'), p.wait_for_timeout(ms))
    keys = lambda p: p.evaluate("(async()=>{const o=devs.get(own().id);return (await svc('GET','/d/'+o.id,o.secret)).keys.length})()")
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel='chromium'); T = device(b, 'tel'); C = device(b, 'pc'); link(T); link(C)
        T.click('#pushSw'); T.wait_for_timeout(1500); ok(T.get_attribute('#pushSw', 'aria-checked') == 'true', 'attivate'); T.locator('#pushGroup').screenshot(path='/tmp/push.png'); Y(T); ok(len([k for k in g.files if k.startswith('dispositivi/')]) == 1, 'dispositivo sincronizzato'); Y(C); ok(C.evaluate('devs.size') == 1 and not C.evaluate('own()'), 'il computer lo conosce')
        T.click('#testBell'); T.wait_for_timeout(11500); m = msgs(T); ok(len(m) == 1 and m[0][1]['t'] == 'Prova di notifica', 'prova ricevuta e decifrata ' + str(m[:1])[:200])
        h = m[0][2]; a = re.match(r'vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$', h['Authorization']); sig = ub(a[3]); cl = json.loads(ub(a[2]))
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ub(a[4])).verify(utils.encode_dss_signature(int.from_bytes(sig[:32], 'big'), int.from_bytes(sig[32:], 'big')), (a[1] + '.' + a[2]).encode(), ec.ECDSA(hashes.SHA256())); ok(a[4] == key and cl['aud'] == PUSH[:-1] and cl['sub'].startswith('https://') and h['Content-Encoding'] == 'aes128gcm', 'firma valida')
        # l'evento nasce sul computer mentre il telefono è chiuso
        T.evaluate("document.title='chiuso'"); T.goto('about:blank')
        n = dt.datetime.now() + dt.timedelta(minutes=2); tz = dt.datetime.now(dt.timezone.utc).astimezone(__import__('zoneinfo').ZoneInfo('Europe/Rome')); n = (tz + dt.timedelta(minutes=2)).replace(second=0, microsecond=0)
        ev = dict(id='e1', title='Dentista 🦷', date=n.strftime('%Y-%m-%d'), time=(n + dt.timedelta(hours=1)).strftime('%H:%M'), notify=(n + dt.timedelta(hours=1)).strftime('%H:%M'), alerts=[{'n': 1, 'u': 'h'}, {'n': 30, 'u': 'm'}])
        if n.hour < 23:
            put(C, **ev); C.wait_for_timeout(3500); raw = open('/dev/null')
            while time.time() < n.timestamp() + 3: C.wait_for_timeout(500)
            m = msgs(T)[1:]; ok(m and m[0][2]['TTL'] == '86400', 'attesa di 24 ore'); ok(len(m) == 1 and m[0][1]['t'] == 'Dentista 🦷' and m[0][1]['b'] == 'Oggi, ' + ev['time'] and 0 <= m[0][0] - n.timestamp() < 2, f"puntuale sul telefono chiuso ({[round(x[0] - n.timestamp(), 2) for x in m]} s)"); ok(m[0][1]['d']['id'] == 'e1', 'apre l’evento giusto')
        put(C, id='e2', title='Serie', date='2027-01-04', time='10:00', notify='10:00', rrule='FREQ=WEEKLY;BYDAY=MO', alerts=[{'n': 1, 'u': 'd'}]); C.wait_for_timeout(3500)
        T.goto(URL); T.wait_for_timeout(2500); k = keys(T); ok(90 < k < 112, f'un anno di ripetizioni ({k})'); ok(T.evaluate("upcoming().pop().g") == 'rinnovo', 'promemoria di rinnovo')
        C.evaluate("saveMeta(calendars()[0],{muted:true})"); C.wait_for_timeout(3500); ok(keys(T) == 0, 'calendario silenziato: niente in coda'); C.evaluate("saveMeta(calendars()[0],{muted:false})"); C.wait_for_timeout(3500); ok(keys(T) == k, 'riattivato'); C.evaluate("withUndo('x',()=>dropEvent(calendars()[0],'e2'))"); C.wait_for_timeout(3500); ok(keys(T) <= 2, 'evento eliminato')
        put(C, id='e3', title='Tante', date='2027-01-01', time='08:00', notify='08:00', rrule='FREQ=DAILY', alerts=[{'n': i, 'u': 'h'} for i in range(1, 6)]); C.wait_for_timeout(6000); ok(keys(T) == 401, f'tetto rispettato ({keys(T)})')
        # niente di leggibile nel servizio e niente segreti nell'archivio
        db = b''.join(open(os.path.join(r, f), 'rb').read() for r, _, fs in os.walk(S_DIR + '/.wrangler/state') for f in fs); ok(b'Tante' not in db and b'tel' in db, 'il servizio non conosce i titoli')
        C.evaluate('openSettings()'); C.wait_for_timeout(400)
        with C.expect_download() as d: C.click('#expAll')
        ok(b'secret' not in open(d.value.path(), 'rb').read(), 'archivio senza chiavi')
        # chiavi del browser cambiate, poi scollegamento e spegnimento
        C.click('#pushSw'); C.wait_for_timeout(1500); Y(C); Y(T, 2500); ok(T.evaluate('devs.size') == 2 and keys(C) == 401, 'secondo dispositivo'); T.evaluate('openSettings()'); T.wait_for_timeout(500); ok('PC Linux (questo)' in T.inner_text('#pushGroup'), 'elenco dei dispositivi')
        T.evaluate("(async()=>{devs.get(own().id).auth='AAAAAAAAAAAAAAAAAAAAAA';rev++;push.sent.clear();await feedAll()})()"); T.wait_for_timeout(1500); ok(T.evaluate("devs.get(own().id).auth") == eb(T.auth) and keys(T) == 401, 'chiavi nuove: coda rifatta')
        old = T.evaluate('own().id'); T.click('#offBtn'); T.wait_for_timeout(300); T.click('.dialog >> text=Scollega >> nth=-1'); T.wait_for_timeout(2500); ok(T.evaluate('own().id') != old and T.evaluate('devs.size') == 1 and keys(T) == 401, 'scollegato: riceve ancora, da solo'); C.evaluate("push.sent.clear()"); put(C, id='e4', title='Nuovo', date='2027-01-02', time='07:00', notify='07:00')
        for _ in range(30):
            C.wait_for_timeout(500)
            if C.evaluate('devs.size') == 1 and f'dispositivi/{old}.json' not in g.files: break
        ok(C.evaluate('devs.size') == 1 and f'dispositivi/{old}.json' not in g.files, 'il gruppo lo dimentica')
        C.click('#pushSw'); C.wait_for_timeout(1500); Y(C); ok(not C.evaluate('own()') and not [k for k in g.files if k.startswith('dispositivi/')], 'spente')
        # il service worker mostra il messaggio e il tocco apre l'evento
        cdp = T.context.new_cdp_session(T); regs = []; cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: regs.extend(e['registrations'])); cdp.send('ServiceWorker.enable'); T.wait_for_timeout(500)
        day0 = T.evaluate('today()'); wd = T.evaluate('cap(longDate(today()+3,false))')
        for k, (dd, tm, want) in enumerate([(-1, '16:00', 'Ieri, 16:00'), (0, '16:00', 'Oggi, 16:00'), (1, None, 'Domani · tutto il giorno'), (3, '09:30', wd + ', 09:30')]):
            cdp.send('ServiceWorker.deliverPushMessage', {'origin': URL[:-1], 'registrationId': regs[0]['registrationId'], 'data': json.dumps({'t': 'Ciao', 'b': 'vecchio', 'g': f'x{k}', 'd': {'view': 'event', 'cal': 'personale', 'id': 'e3', 'day': day0 + dd, 'time': tm}})}); T.wait_for_timeout(700)
            nn = T.evaluate("g=>navigator.serviceWorker.ready.then(r=>r.getNotifications({tag:g})).then(l=>l.map(n=>[n.title,n.body,n.data.id]))", f'x{k}'); ok(nn == [['Ciao', want, 'e3']], 'mostrata ' + str(nn))
        T.goto('about:blank'); T.goto(URL + '#apri=' + __import__('urllib.parse', fromlist=['quote']).quote(json.dumps({'view': 'event', 'cal': 'personale', 'id': 'e3', 'day': 20820, 'from': 'day'}))); T.wait_for_timeout(1200); ok(T.evaluate('state.view') == 'event' and T.input_value('#evTitle') == 'Tante' and '#apri' not in T.url, 'aperta dall’avviso')
        # attive di default
        N = device(b, 'nuovo', 'default', False); N.wait_for_timeout(900); ok('Attiva le notifiche' in N.inner_text('.dialog') and not N.evaluate('own()'), 'alla prima apertura chiede'); N.screenshot(path='/tmp/chiede.png'); N.click('text=Continua'); N.wait_for_timeout(1500); ok(N.evaluate('devs.size') == 1 and N.evaluate('!!own()'), 'attive con un tocco')
        N.evaluate('openSettings()'); N.wait_for_timeout(400); ok(N.get_attribute('#pushSw', 'aria-checked') == 'true', 'interruttore acceso'); N.click('#pushSw'); N.wait_for_timeout(900); N.reload(); N.wait_for_timeout(2200); ok(not N.evaluate('own()') and N.locator('.dialog').count() == 0, 'spente a mano: restano spente')
        G = device(b, 'gia', 'granted', False); G.wait_for_timeout(1500); ok(G.evaluate('!!own()') and G.locator('.dialog').count() == 0, 'permesso già dato: partono da sole')
        X = device(b, 'rifiuta', 'default', False); X.wait_for_timeout(900); X.click('text=Non su questo dispositivo'); X.wait_for_timeout(300); X.reload(); X.wait_for_timeout(2200); ok(not X.evaluate('own()') and X.locator('.dialog').count() == 0, 'non insiste')
        # tolto da un altro dispositivo: non si riiscrive da solo
        link(G); Y(G); link(N); Y(N, 1500); ok(N.evaluate('devs.size') == 1, 'visto dagli altri'); N.evaluate("void forgetDevice([...devs.values()][0])"); N.wait_for_timeout(300); N.click('.dialog .danger'); N.wait_for_timeout(600); Y(N, 1500); Y(G, 1500); G.evaluate('feedAll()'); G.wait_for_timeout(900); G.reload(); G.wait_for_timeout(2500); ok(not G.evaluate('own()') and G.evaluate('devs.size') == 0, 'tolto davvero'); Y(G, 1500); ok(not [k for k in g.files if k.startswith('dispositivi/')], 'nessun residuo ' + str(list(g.files)))
        ok(not N.errs and not G.errs and not X.errs, 'errori ' + str(N.errs + G.errs + X.errs))
        ok(not T.errs and not C.errs, 'errori ' + str(T.errs + C.errs)); b.close()
finally: os.killpg(w.pid, signal.SIGTERM)
print(tot[0] - len(bad), 'su', tot[0], 'OK')
