"""Unisce i file di src/ nella pagina unica ../index.html."""
import pathlib
S = pathlib.Path(__file__).parent / 'src'
r = lambda n: (S / n).read_text()
html = r('head.html') + r('engine.js').replace('/*ZIP*/', r('zip.js')) + '\n' + r('data.js') + '\n' + r('push.js') + '\n' + r('app.js')
(S.parent.parent / 'index.html').write_text(html)
print(len(html), 'caratteri')
