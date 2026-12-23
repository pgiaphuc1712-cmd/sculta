from pathlib import Path as P
import gzip,base64,subprocess,sys
VD=P(__file__).resolve().parent
ESBUILD=VD.parents[2]/'node_modules/.bin/esbuild'
GLB,OUT='Tidewater-63.glb','Tidewater-63-Studio.html'
b64=lambda b:base64.b64encode(b).decode();page=(VD/'layout.html').read_text()
for p in ['poster.png','side.png','side.png','top.png']:
    im=VD/p;page=page.replace('src="ART"','src="data:image/png;base64,'+(b64(im.read_bytes())if im.exists()else '')+'"',1)
JS=(VD/'viewer.js').read_text().replace('FLOW_PATHS',(VD/'paths.json').read_text());(VD/'bundle-entry.js').write_text(JS)
raw=(VD/GLB).read_bytes();subprocess.run([str(ESBUILD),'bundle-entry.js','--bundle','--minify','--outfile=/tmp/av.js'],cwd=VD,check=True)
P('/tmp/'+OUT).write_text(page+'<script type="text/plain" id="data">'+b64(gzip.compress(b''.join(raw[i::4] for i in range(4)),6))+'</script><script>'+P('/tmp/av.js').read_text()+'</script>'+(VD/'licenses.txt').read_text())
(VD/'bundle-entry.js').unlink()
print('packed', OUT)
