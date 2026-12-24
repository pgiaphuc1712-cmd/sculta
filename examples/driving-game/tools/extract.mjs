#!/usr/bin/env node
// Extracts car assets (GLB, poster, rig config, README, derived metrics) from
// the Car Design Studio archive ZIPs into assets/cars/<slug>/.
// Handles all archive layouts seen in the collection (flat car folder with
// packed Studio.html, or *-Studio folder with layout.html).
// Usage: node tools/extract.mjs [path-to-zip-dir]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(here, '..');
const repoRoot = path.resolve(gameRoot, '../..');
const zipDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(repoRoot, 'google_drive');
const outRoot = path.join(gameRoot, 'assets', 'cars');
const tmpRoot = path.join(repoRoot, '_extract');

const CARS = [
  { zip: 'Vesper-K04-II-Archive.zip',   slug: 'vesper-k04',   name: 'Vesper K-04',   no: 1,  tag: 'Rift livery' },
  { zip: 'Vane-02-II-Archive.zip',      slug: 'vane-02',      name: 'Vane 02',       no: 2,  tag: 'Kairo livery' },
  { zip: 'Aeris-R09-II-Archive.zip',    slug: 'aeris-r09',    name: 'Aeris R-09',    no: 3,  tag: 'Track hypercar' },
  { zip: 'Noctis-G12-III-Archive.zip',  slug: 'noctis-g12',   name: 'Noctis G-12',   no: 4,  tag: 'Front-engine GT' },
  { zip: 'Sola-S06-II-Archive.zip',     slug: 'sola-s06',     name: 'Sola S-06',     no: 5,  tag: 'Open speedster' },
  { zip: 'Lumen-C05-II-Archive.zip',    slug: 'lumen-c05',    name: 'Lumen C-05',    no: 6,  tag: 'Pop-up headlights' },
  { zip: 'Strata-X03-II-Archive.zip',   slug: 'strata-x03',   name: 'Strata X-03',   no: 7,  tag: 'Rally raid' },
  { zip: 'Forma-P16-II-Archive.zip',    slug: 'forma-p16',    name: 'Forma P-16',    no: 8,  tag: 'Serviceable track car' },
  { zip: 'Regalia-L08-Archive.zip',     slug: 'regalia-l08',  name: 'Regalia L-08',  no: 9,  tag: 'Four-door Gran Turismo' },
  { zip: 'Tidewater-63-Archive.zip',    slug: 'tidewater-63', name: 'Tidewater 63',  no: 10, tag: 'Oval-track GT racer' },
  { zip: 'Tamarack-62-Archive.zip',     slug: 'tamarack-62',  name: 'Tamarack 62',   no: 11, tag: 'Fendered oval racer' },
];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

function extractBalanced(src, startIdx) {
  let depth = 0;
  for (let i = startIdx; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  return null;
}

// Proper world-space bbox of a GLB (walks node hierarchy, transforms accessor bounds)
function glbBBox(glbPath) {
  const buf = fs.readFileSync(glbPath);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a glb');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const mul = (m, v) => {
    const [x, y, z] = v;
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  };
  const compose = (t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) => {
    const [x, y, z, w] = r;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    return [
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ];
  };
  const mulM = (a, b) => {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  };
  const visit = (nodeIdx, parent) => {
    const n = json.nodes[nodeIdx];
    const local = compose(n.translation, n.rotation, n.scale);
    const m = parent ? mulM(parent, local) : local;
    if (n.mesh != null) {
      for (const prim of json.meshes[n.mesh].primitives) {
        const acc = json.accessors[prim.attributes.POSITION];
        if (!acc || !acc.min || !acc.max) continue;
        for (let i = 0; i < 8; i++) {
          const p = mul(m, [
            i & 1 ? acc.max[0] : acc.min[0],
            i & 2 ? acc.max[1] : acc.min[1],
            i & 4 ? acc.max[2] : acc.min[2],
          ]);
          for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k]; }
        }
      }
    }
    for (const c of n.children || []) visit(c, m);
  };
  const scene = json.scenes[json.scene ?? 0];
  for (const root of scene.nodes || []) visit(root, null);
  const materials = (json.materials || []).map((m) => m.name);
  const hasImages = (json.images || []).length;
  let tris = 0;
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives) {
    const acc = json.accessors[prim.indices];
    if (acc) tris += acc.count / 3;
  }
  return {
    min, max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    nodes: (json.nodes || []).length,
    materials, hasImages, tris: Math.round(tris),
  };
}

fs.mkdirSync(outRoot, { recursive: true });
fs.rmSync(tmpRoot, { recursive: true, force: true });

const manifest = [];
for (const car of CARS) {
  const zipPath = path.join(zipDir, car.zip);
  if (!fs.existsSync(zipPath)) { console.error(`MISSING ${car.zip}`); continue; }
  const tmp = path.join(tmpRoot, car.slug);
  fs.mkdirSync(tmp, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zipPath, '-d', tmp]);

  const all = walk(tmp);
  const glb = all.filter((f) => f.endsWith('.glb')).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
  if (!glb) { console.error(`NO GLB for ${car.zip}`); continue; }
  const base = path.dirname(glb);

  const out = path.join(outRoot, car.slug);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(glb, path.join(out, 'model.glb'));

  // poster: poster.png > Beauty.jpg > 01.png > Elevation.png
  const pick = (names) => names.map((n) => all.find((f) => path.basename(f) === n)).find(Boolean);
  const poster = pick(['poster.png', 'Beauty.jpg', '01.png', 'Elevation.png']);
  if (poster) fs.copyFileSync(poster, path.join(out, poster.endsWith('.jpg') ? 'poster.jpg' : 'poster.png'));

  // README + blurb
  const readme = pick(['README.txt']);
  let blurb = car.tag;
  if (readme) {
    const txt = fs.readFileSync(readme, 'utf8');
    fs.writeFileSync(path.join(out, 'README.txt'), txt);
    const m = txt.match(/THE CAR\s*\n([\s\S]*?)(?:\n\s*\n|CONTROLS)/);
    if (m) {
      const first = m[1].replace(/\s+/g, ' ').trim();
      const s = first.match(/^[^.]*\./);
      blurb = (s ? s[0] : first).replace(/^\w/, (c) => c.toUpperCase()).trim();
    }
  }

  // rig config: layout.html first, then packed Studio.html
  let rig = null, rigSrc = null;
  const rigFiles = all.filter((f) => /layout\.html$|-Studio\.html$/.test(path.basename(f)))
    .sort((a, b) => (path.basename(a) === 'layout.html' ? -1 : 1) - (path.basename(b) === 'layout.html' ? -1 : 1));
  for (const f of rigFiles) {
    const html = fs.readFileSync(f, 'utf8');
    const idx = html.search(/CAR_CFG\s*=\s*\{/);
    if (idx >= 0) {
      const raw = extractBalanced(html, html.indexOf('{', idx));
      if (raw) { try { rig = JSON.parse(raw); rigSrc = path.basename(f); break; } catch { /* keep looking */ } }
    }
  }
  if (rig) fs.writeFileSync(path.join(out, 'rig.json'), JSON.stringify(rig, null, 2));

  // metrics: file if present, else derived below
  const metricsFile = pick(['metrics.json']);
  let metrics = null;
  if (metricsFile) { metrics = JSON.parse(fs.readFileSync(metricsFile, 'utf8')); fs.copyFileSync(metricsFile, path.join(out, 'metrics.json')); }

  const bbox = glbBBox(glb);
  const derived = {
    size_m: bbox.size.map((v) => +v.toFixed(4)),
    bbox_min: bbox.min.map((v) => +v.toFixed(4)),
    bbox_max: bbox.max.map((v) => +v.toFixed(4)),
    tris: bbox.tris,
    nodes: bbox.nodes,
    hasImages: !!bbox.hasImages,
    materialCount: bbox.materials.length,
  };
  if (rig?.corners?.length === 4) {
    const F = rig.corners.filter((c) => c.key.startsWith('F'));
    const R = rig.corners.filter((c) => c.key.startsWith('R'));
    derived.wheelbase_m = +(Math.abs((F[0].centre[2] + F[1].centre[2]) / 2 - (R[0].centre[2] + R[1].centre[2]) / 2)).toFixed(4);
    derived.track_f_m = +Math.abs(F[0].centre[0] - F[1].centre[0]).toFixed(4);
    derived.track_r_m = +Math.abs(R[0].centre[0] - R[1].centre[0]).toFixed(4);
    derived.wheel_radius_m = +((F[0].centre[1] + R[0].centre[1]) / 2).toFixed(4);
    derived.front_z = +(((F[0].centre[2] + F[1].centre[2]) / 2)).toFixed(4);
  }
  if (metrics?.tyreSize) derived.tyre_mm = metrics.tyreSize;

  fs.writeFileSync(path.join(out, 'derived.json'), JSON.stringify(derived, null, 2));

  manifest.push({
    no: car.no, slug: car.slug, name: car.name, tag: car.tag, blurb,
    glb: `assets/cars/${car.slug}/model.glb`,
    poster: poster ? `assets/cars/${car.slug}/${poster.endsWith('.jpg') ? 'poster.jpg' : 'poster.png'}` : null,
    sizeMB: +(fs.statSync(path.join(out, 'model.glb')).size / 1e6).toFixed(2),
    rig: rig ? { src: rigSrc, corners: rig.corners?.length, paintMats: rig.paintMats, lamps: rig.lamps, glassRe: rig.glassRe, shellRe: rig.shellRe } : null,
    derived,
  });
  console.log(`OK ${car.slug.padEnd(13)} glb=${derived.sizeMB ?? ''} ${manifest.at(-1).sizeMB}MB tris=${derived.tris} rig=${rigSrc ?? 'NONE'} poster=${!!poster} size=${derived.size_m.join('x')}`);
}

fs.writeFileSync(path.join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2));
fs.rmSync(tmpRoot, { recursive: true, force: true });
const total = manifest.reduce((s, c) => s + c.sizeMB, 0);
console.log(`\nDone: ${manifest.length} cars, GLB total ${total.toFixed(1)} MB`);
