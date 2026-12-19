"""Unisce i file di src/ nella pagina unica ../index.html e in ../sw.js (seal.js sta in tutti e due).
A ogni rilascio si aumenta il numero di calendario-vN in src/sw.js."""
import pathlib, re
S = pathlib.Path(__file__).parent / 'src'; O = S.parent.parent
r = lambda n: (S / n).read_text()
sw = r('sw.js')
html = r('head.html') + r('engine.js').replace('/*ZIP*/', r('zip.js')) + '\n' + '\n'.join(r(n) for n in ('seal.js', 'data.js', 'push.js', 'zones.js', 'app.js'))
html = html.replace('/*VERSION*/', re.search(r"'calendario-v(\d+)'", sw)[1])
(O / 'index.html').write_text(html)
(O / 'sw.js').write_text(sw.replace('/*SEAL*/', r('seal.js')))
print(len(html), 'caratteri')
