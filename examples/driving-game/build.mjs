import { build } from 'esbuild';
import { readFile, writeFile, readdir, unlink } from 'node:fs/promises';

// Unique bundle filename per build — the Arena preview proxy caches app.js
// aggressively, which kept serving stale bundles (white screen survived fixes
// that were definitely built). A new URL every build defeats any cache.
const id = Date.now().toString(36);
const outFile = `app.${id}.js`;

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  outfile: outFile,
  logLevel: 'info',
  legalComments: 'none',
  define: { __BUILD: JSON.stringify(id) },
});

// Point index.html at the fresh bundle (matches app.js and app.<oldid>.js).
let html = await readFile('index.html', 'utf8');
const next = html.replace(/app(?:\.[a-z0-9]+)?\.js/g, outFile);
if (next === html && !html.includes(outFile)) {
  console.warn('WARNING: no app.js script tag found in index.html');
}
await writeFile('index.html', next);

// Remove previous bundles so the workspace stays small.
for (const f of await readdir('.')) {
  if ((f === 'app.js' || /^app\.[a-z0-9]+\.js$/.test(f)) && f !== outFile) {
    await unlink(f).catch(() => {});
  }
}
console.log(`built ${outFile} (build id ${id})`);
