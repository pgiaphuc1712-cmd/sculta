#!/usr/bin/env node
// Re-extracts pristine model.glb from the archive ZIPs (overwrite optimized copies).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const gameRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const zipDir = path.resolve(gameRoot, '..', '..', 'google_drive');
const outRoot = path.join(gameRoot, 'assets', 'cars');
const tmp = path.resolve(gameRoot, '..', '..', '_reext');

const ZIPS = {
  'vesper-k04': 'Vesper-K04-II-Archive.zip',
  'vane-02': 'Vane-02-II-Archive.zip',
  'aeris-r09': 'Aeris-R09-II-Archive.zip',
  'noctis-g12': 'Noctis-G12-III-Archive.zip',
  'sola-s06': 'Sola-S06-II-Archive.zip',
  'lumen-c05': 'Lumen-C05-II-Archive.zip',
  'strata-x03': 'Strata-X03-II-Archive.zip',
  'forma-p16': 'Forma-P16-II-Archive.zip',
  'regalia-l08': 'Regalia-L08-Archive.zip',
  'tidewater-63': 'Tidewater-63-Archive.zip',
  'tamarack-62': 'Tamarack-62-Archive.zip',
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

fs.rmSync(tmp, { recursive: true, force: true });
for (const [slug, zip] of Object.entries(ZIPS)) {
  const z = path.join(zipDir, zip);
  if (!fs.existsSync(z)) { console.error('missing zip', zip); continue; }
  const d = path.join(tmp, slug);
  fs.mkdirSync(d, { recursive: true });
  execFileSync('unzip', ['-o', '-q', z, '-d', d]);
  const glb = walk(d).filter((f) => f.endsWith('.glb')).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
  if (!glb) { console.error('no glb', slug); continue; }
  fs.copyFileSync(glb, path.join(outRoot, slug, 'model.glb'));
  console.log(slug, 'restored', (fs.statSync(glb).size / 1e6).toFixed(1) + 'MB');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('done');
