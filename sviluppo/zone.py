"""Crea src/zones.js dalla tabella ufficiale dei fusi (zone.tab): continente › stato › fusi.
Si rilancia solo quando si vuole aggiornare la tabella (python3 sviluppo/zone.py)."""
import pathlib, json
TAB = pathlib.Path('/usr/share/zoneinfo/zone.tab')
SOUTH = set('AR BO BR CL CO EC FK GF GY PY PE SR UY VE GS'.split())
def continent(cc, z):
    a = z.split('/')[0]
    if cc in SOUTH: return 'America del Sud'
    if a == 'America' or (a == 'Atlantic' and cc == 'BM'): return 'America del Nord e centrale'
    if a in ('Europe', 'Arctic') or cc in ('IS', 'FO') or (a == 'Atlantic' and cc in ('ES', 'PT')): return 'Europa'
    if a == 'Africa' or cc in ('CV', 'MU', 'RE', 'SC', 'YT', 'KM', 'MG'): return 'Africa'
    if a in ('Australia', 'Pacific') or cc in ('CC', 'CX'): return 'Oceania'
    if a == 'Antarctica' or cc == 'TF': return 'Antartide'
    return 'Asia'
out = {}
for line in TAB.read_text().splitlines():
    if not line or line.startswith('#'): continue
    cc, _, z = line.split('\t')[:3]
    out.setdefault(continent(cc, z), {}).setdefault(cc, []).append(z)
order = ['Europa', 'Asia', 'Africa', 'America del Nord e centrale', 'America del Sud', 'Oceania', 'Antartide']
assert set(out) == set(order), set(out)
data = [[k, out[k]] for k in order]
(pathlib.Path(__file__).parent / 'src' / 'zones.js').write_text('// generato da sviluppo/zone.py dalla tabella ufficiale dei fusi (zone.tab): [continente, { stato: [fusi] }]\nconst ZONES = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False) + ';\n')
print(sum(len(v) for c in out.values() for v in c.values()), 'fusi,', sum(len(c) for c in out.values()), 'stati')
