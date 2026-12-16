"""Unisce i file di src/ nella pagina unica ../index.html."""
import pathlib, re
S = pathlib.Path(__file__).parent / 'src'
r = lambda n: (S / n).read_text()
html = r('head.html') + r('engine.js').replace('/*ZIP*/', r('zip.js')) + '\n' + r('data.js') + '\n' + r('push.js') + '\n' + r('app.js')
html = html.replace('/*VERSION*/', re.search(r"'calendario-v(\d+)'", (S.parent.parent / 'sw.js').read_text())[1])
(S.parent.parent / 'index.html').write_text(html)
print(len(html), 'caratteri')
