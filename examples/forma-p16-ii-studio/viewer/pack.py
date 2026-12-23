from pathlib import Path as P
import gzip,base64,subprocess
b64=lambda b:base64.b64encode(b).decode();page=P('layout.html').read_text()
page=page.replace('src="ELEVATION"','src="data:image/png;base64,'+b64(P('Elevation.png').read_bytes())+'"')
page=page.replace('src="DAY"','src="data:image/jpeg;base64,'+b64(P('Day.jpg').read_bytes())+'"')
page=page.replace('src="COAST"','src="data:image/jpeg;base64,'+b64(P('Circuit.jpg').read_bytes())+'"')
for p in ['01.png','02.png']:
 im=P(p);page=page.replace('src="ART"','src="data:image/'+('jpeg' if 'jpg'in p else 'png')+';base64,'+(b64(im.read_bytes())if im.exists()else '')+'"',1)
JS=P('viewer.js').read_text().replace('// EDITION_ENGINE',P('editions.js').read_text()).replace('ROUTE_DATA',P('paths.json').read_text());P('bundle-entry.js').write_text(JS)
raw=P('Forma-P16-II.glb').read_bytes();subprocess.run('../../../node_modules/.bin/esbuild bundle-entry.js --bundle --minify --outfile=/tmp/av.js',shell=True,check=True);P('Forma-P16-II-Studio.html').write_text(page+'<script type="text/plain" id="data">'+b64(gzip.compress(b''.join(raw[i::4] for i in range(4)),6))+'</script><script>'+P('/tmp/av.js').read_text()+'</script>'+P('licenses.txt').read_text())
P('bundle-entry.js').unlink()
