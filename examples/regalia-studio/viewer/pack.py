from pathlib import Path as P
import gzip,base64,subprocess
b64=lambda b:base64.b64encode(b).decode();page=P('layout.html').read_text()
for p in ['Beauty.jpg','Elevation.png','01.png','02.png']:
 im=P(p);page=page.replace('src="ART"','src="data:image/'+('jpeg' if 'jpg'in p else 'png')+';base64,'+(b64(im.read_bytes())if im.exists()else '')+'"',1)
JS=P('viewer.js').read_text().replace('FLOW_PATHS',P('paths.json').read_text());P('bundle-entry.js').write_text(JS)
raw=P('Regalia.glb').read_bytes();subprocess.run('../node_modules/.bin/esbuild bundle-entry.js --bundle --minify --outfile=/tmp/av.js',shell=True,check=True);P('Regalia-Studio.html').write_text(page+'<script type="text/plain" id="data">'+b64(gzip.compress(b''.join(raw[i::4] for i in range(4)),6))+'</script><script>'+P('/tmp/av.js').read_text()+'</script>'+P('licenses.txt').read_text())
P('bundle-entry.js').unlink()
