// Bakes world-projected UVs and procedural PBR texture sets into
// assets/map/city.glb — Sculta exports bare position+normal only.
//
//   per material: albedo (sRGB) + ORM (R=occlusion, G=roughness, B=metallic)
//                 + tangent-space normal (Sobel of a height field)
//   glass also gets an emissive lit-window map — world.js drives
//   emissiveIntensity by time of day (night contract on /glass/i materials).
//
// All patterns are tileable (wrapped lattice noise) and authored per tile in
// metres, matching the baked UV scale (uv = worldPos / tileM).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import sharp from 'sharp';

const GLB = 'assets/map/city.glb';
const OUT = 'assets/map/pbr';
const N = 512;               // texture resolution (512 px per tile)
mkdirSync(OUT, { recursive: true });

// ---------------- deterministic tileable noise ----------------
const hash2 = (ix, iy, seed, px, py) => {
  ix = ((ix % px) + px) % px;
  iy = ((iy % py) + py) % py;
  let n = (Math.imul(ix, 1836311903) ^ Math.imul(iy, 2971215073) ^ Math.imul(seed, 4294967289)) | 0;
  n = Math.imul(n ^ (n >>> 15), 2246822519);
  n = Math.imul(n ^ (n >>> 13), 3266489917);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t) => t * t * (3 - 2 * t);
const vnoise = (x, y, seed, px, py) => {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const a = hash2(ix, iy, seed, px, py), b = hash2(ix + 1, iy, seed, px, py);
  const c = hash2(ix, iy + 1, seed, px, py), d = hash2(ix + 1, iy + 1, seed, px, py);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
};
const fbm = (x, y, seed, oct, px, py) => {
  let s = 0, amp = 0.5, fr = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * vnoise(x * fr, y * fr, seed + o * 37, px * fr, py * fr);
    norm += amp; amp *= 0.5; fr *= 2;
  }
  return s / norm;
};

const mk = (n) => ({ n, alb: new Uint8Array(n * n * 4), orm: new Uint8Array(n * n * 4), hgt: new Float32Array(n * n) });
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const put = (b, i, r, g, bl, ao, rough, metal) => {
  b.alb[i * 4] = clamp255(r * ao); b.alb[i * 4 + 1] = clamp255(g * ao);
  b.alb[i * 4 + 2] = clamp255(bl * ao); b.alb[i * 4 + 3] = 255;
  b.orm[i * 4] = clamp255(ao * 255); b.orm[i * 4 + 1] = clamp255(rough * 255);
  b.orm[i * 4 + 2] = clamp255(metal * 255); b.orm[i * 4 + 3] = 255;
};

// ---------------- generators ----------------
// running-bond masonry: brick + ashlar stone share this
function genBond(n, o) {
  const b = mk(n);
  const courses = Math.round(o.tileM / o.rowM);
  const cols = Math.round(o.tileM / o.colM);
  const cellH = n / courses, cellW = n / cols;
  for (let j = 0; j < n; j++) {
    const rowF = j / cellH;
    const row = Math.floor(rowF);
    const off = (row % 2) * o.offset;
    const my = rowF - row;
    for (let i = 0; i < n; i++) {
      const colF = i / cellW + off;
      const col = Math.floor(colF);
      const mx = colF - col;
      const idx = j * n + i;
      const d = Math.min(Math.min(mx, 1 - mx) * cellW, Math.min(my, 1 - my) * cellH);
      const jw = o.jointPx;
      const edge = smooth(Math.min(1, Math.max(0, (d - jw) / 2))); // AA across joint edge
      const bv = hash2(col, row, o.seed, cols, courses);
      // brick field colour
      const v = (bv - 0.5) * o.vary;
      const gr = (fbm((i / n) * 24, (j / n) * 24, o.seed + 9, 3, 24, 24) - 0.5) * o.grain;
      let r = o.base[0] * (1 + v) + gr;
      let g = o.base[1] * (1 + v) + gr;
      let bl = o.base[2] * (1 + v) + gr;
      if (bv > 0.94) { r *= 0.78; g *= 0.8; bl *= 0.82; }      // occasional dark brick
      if (bv < 0.06) { r *= 1.18; g *= 1.12; bl *= 1.05; }     // occasional pale brick
      // mortar
      const mg = (fbm((i / n) * 10, (j / n) * 10, o.seed + 5, 3, 10, 10) - 0.5) * 26;
      const jr = o.jointCol[0] + mg, jg = o.jointCol[1] + mg, jb = o.jointCol[2] + mg;
      const t = edge;
      r = jr + (r - jr) * t; g = jg + (g - jg) * t; bl = jb + (bl - jb) * t;
      // height: proud bricks, recessed mortar
      const fine = (fbm((i / n) * 48, (j / n) * 48, o.seed + 17, 2, 48, 48) - 0.5);
      b.hgt[idx] = 0.2 + 0.6 * t + fine * 0.12 + bv * 0.04;
      // AO in the joints
      const ao = (0.5 + 0.45 * t) * (0.94 + fbm((i / n) * 6, (j / n) * 6, o.seed + 23, 2, 6, 6) * 0.12);
      const rough = t > 0.5 ? o.rough + (bv - 0.5) * 0.1 : 0.95;
      put(b, idx, r, g, bl, ao, rough, o.metal);
    }
  }
  return b;
}

function genConcrete(n) {
  const b = mk(n);
  const tileM = 3, panelM = 1.5;             // 2x2 panels per tile
  const cells = Math.round(tileM / panelM);  // 2
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      const u = (i / n) * cells, v = (j / n) * cells;
      const fu = u - Math.floor(u), fv = v - Math.floor(v);
      const du = Math.min(fu, 1 - fu) * (n / cells);
      const dv = Math.min(fv, 1 - fv) * (n / cells);
      const dEdge = Math.min(du, dv);
      const panel = hash2(Math.floor(u), Math.floor(v), 31, cells, cells);
      // formwork tie holes near panel corners
      const cu = Math.abs(fu - 0.5), cv = Math.abs(fv - 0.5);
      const tie = Math.hypot(cu - 0.34, cv - 0.34) < 0.05 ? 1 : 0;
      // blotches + speckle
      const blot = fbm((i / n) * 5, (j / n) * 5, 41, 4, 5, 5);
      const spec = fbm((i / n) * 40, (j / n) * 40, 43, 2, 40, 40);
      const streak = fbm((i / n) * 3, (j / n) * 14, 47, 3, 3, 14); // vertical rain streaks
      let base = 0.56 + (panel - 0.5) * 0.05 + (blot - 0.5) * 0.1 + (spec - 0.5) * 0.06;
      base *= 1 - Math.max(0, streak - 0.62) * 0.5;
      const r = base * 255, g = base * 252, bl = base * 244;
      // joint groove
      const joint = dEdge < 3 ? 1 : dEdge < 6 ? (dEdge - 3) / 3 : 0;
      b.hgt[idx] = 0.65 - joint * 0.45 - tie * 0.4 + (spec - 0.5) * 0.08;
      const ao = (1 - joint * 0.45) * (1 - tie * 0.5) * (0.93 + blot * 0.1);
      const rough = 0.76 + blot * 0.16 - Math.max(0, streak - 0.62) * 0.2;
      put(b, idx, r, g, bl, ao, Math.min(0.98, rough), 0.02);
    }
  }
  return b;
}

function genCurtain(n) { // wall0 — office curtain wall, tile 4 m, panes 1x2 m
  const b = mk(n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      // vertical mullions every 1 m, horizontal framing every 2 m
      const mu = (i / n) * 4, mv = (j / n) * 4;
      const fu = mu - Math.floor(mu), fv = mv - Math.floor(mv);
      const du = Math.min(fu, 1 - fu) * n / 4, dv = Math.min(fv, 1 - fv) * n / 4;
      const mullV = du < 5 ? 1 - du / 5 : 0;
      const mullH = dv < 4 ? 1 - dv / 4 : 0;
      const mull = Math.max(mullV, mullH);
      const pane = hash2(Math.floor(mu), Math.floor(mv), 53, 4, 2);
      // glass: dark blue with per-pane tint, sky fbm reflection, diagonal streak
      const sky = fbm((i / n) * 3 + (j / n) * 1.5, (j / n) * 3, 59, 3, 3, 3);
      const streak = Math.max(0, Math.sin((i + j * 0.6) / n * Math.PI * 2 + pane * 6) - 0.72) * 2.4;
      const tv = 0.75 + pane * 0.5;
      let r = 12 * tv + sky * 14 + streak * 34;
      let g = 17 * tv + sky * 20 + streak * 42;
      let bl = 26 * tv + sky * 30 + streak * 54;
      // mullion: painted aluminium
      const mr = 96, mg = 100, mb = 106;
      r = mr + (r - mr) * mull; g = mg + (g - mg) * mull; bl = mb + (bl - mb) * mull;
      b.hgt[idx] = 0.25 + mull * 0.6;
      const ao = 0.9 + mull * 0.1;
      const rough = 0.07 + sky * 0.05 + (1 - mull) * 0 + mull * 0.4;
      const metal = 0.92 * (1 - mull) + 0.2 * mull;
      put(b, idx, r, g, bl, ao, Math.min(1, rough), metal);
    }
  }
  return b;
}

function genGlass(n) { // glass — storefronts/bands/panes, tile 4 m, cells 1 m
  const b = mk(n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      const mu = (i / n) * 4, mv = (j / n) * 4;
      const fu = mu - Math.floor(mu), fv = mv - Math.floor(mv);
      const du = Math.min(fu, 1 - fu) * n / 4, dv = Math.min(fv, 1 - fv) * n / 4;
      const mull = Math.max(du < 3 ? 1 - du / 3 : 0, dv < 3 ? 1 - dv / 3 : 0);
      const cell = hash2(Math.floor(mu), Math.floor(mv), 67, 4, 4);
      const cloud = fbm((i / n) * 4, (j / n) * 4, 71, 3, 4, 4);
      const streak = Math.max(0, Math.sin((i * 0.8 + j) / n * Math.PI * 3 + cell * 5) - 0.78) * 2.2;
      const tv = 0.8 + cell * 0.4;
      let r = 7 * tv + cloud * 9 + streak * 26;
      let g = 11 * tv + cloud * 14 + streak * 34;
      let bl = 12 * tv + cloud * 15 + streak * 36;
      const mr = 70, mg = 74, mb = 78;
      r = mr + (r - mr) * mull; g = mg + (g - mg) * mull; bl = mb + (bl - mb) * mull;
      b.hgt[idx] = 0.3 + mull * 0.5;
      put(b, idx, r, g, bl, 0.92 + mull * 0.08, 0.09 + cloud * 0.05 + mull * 0.4, 0.9 * (1 - mull) + 0.25 * mull);
    }
  }
  return b;
}

function genGlassEmissive(n) { // lit-window pattern for glass (night)
  const c = Buffer.alloc(n * n * 4, 0);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const mu = (i / n) * 4, mv = (j / n) * 4;
      const fu = mu - Math.floor(mu), fv = mv - Math.floor(mv);
      const du = Math.min(fu, 1 - fu) * n / 4, dv = Math.min(fv, 1 - fv) * n / 4;
      const mull = du < 3 || dv < 3;
      const idx = (j * n + i) * 4;
      if (mull) continue;
      const cell = hash2(Math.floor(mu), Math.floor(mv), 79, 4, 4);
      const r2 = hash2(Math.floor(mu) * 3 + 1, Math.floor(mv) * 7 + 2, 83, 4, 4);
      if (cell < 0.38) {
        const warm = r2 < 0.75;
        const inten = 140 + r2 * 115;
        // softer near pane edges
        const fall = Math.min(1, Math.min(fu, 1 - fu, fv, 1 - fv) * 6);
        const k = (0.55 + 0.45 * fall) * (inten / 255);
        c[idx] = clamp255(255 * k);
        c[idx + 1] = clamp255((warm ? 214 : 226) * k);
        c[idx + 2] = clamp255((warm ? 150 : 210) * k);
        c[idx + 3] = 255;
      } else {
        c[idx + 3] = 255; // black = unlit
      }
    }
  }
  return c;
}

function normalFromHeight(b, strength) {
  const { n, hgt } = b;
  const out = Buffer.alloc(n * n * 4);
  for (let j = 0; j < n; j++) {
    const jm = ((j - 1) + n) % n, jp = (j + 1) % n;
    for (let i = 0; i < n; i++) {
      const im = ((i - 1) + n) % n, ip = (i + 1) % n;
      const dx = (hgt[j * n + im] - hgt[j * n + ip]) * strength;
      const dy = (hgt[jm * n + i] - hgt[jp * n + i]) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (j * n + i) * 4;
      out[o] = clamp255(((dx / len) * 0.5 + 0.5) * 255);
      out[o + 1] = clamp255(((dy / len) * 0.5 + 0.5) * 255);
      out[o + 2] = clamp255(((1 / len) * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

// ---------------- build texture sets ----------------
const SETS = [
  { name: 'wall0', tile: 4, gen: genCurtain, ns: 1.4 },
  { name: 'wall1', tile: 3, gen: genConcrete, ns: 1.6 },
  {
    name: 'wall2', tile: 2.5, ns: 2.4,
    gen: (n) => genBond(n, {
      tileM: 2.5, rowM: 2.5 / 32, colM: 0.25, offset: 0.5, jointPx: 2.2,
      base: [138, 74, 56], jointCol: [148, 142, 130], vary: 0.34, grain: 26,
      rough: 0.84, metal: 0.02, seed: 97,
    }),
  },
  {
    name: 'wall3', tile: 3, ns: 2.0,
    gen: (n) => genBond(n, {
      tileM: 3, rowM: 0.5, colM: 0.75, offset: 0.5, jointPx: 3,
      base: [168, 160, 142], jointCol: [132, 126, 114], vary: 0.16, grain: 16,
      rough: 0.86, metal: 0.02, seed: 131,
    }),
  },
  { name: 'glass', tile: 4, gen: genGlass, ns: 1.0, emissive: true },
];

const pngs = {};
for (const s of SETS) {
  const b = s.gen(N);
  const nrm = normalFromHeight(b, s.ns);
  const paths = {
    alb: `${OUT}/${s.name}_albedo.png`,
    orm: `${OUT}/${s.name}_orm.png`,
    nrm: `${OUT}/${s.name}_normal.png`,
  };
  await sharp(b.alb, { raw: { width: N, height: N, channels: 4 } }).png().toFile(paths.alb);
  await sharp(b.orm, { raw: { width: N, height: N, channels: 4 } }).png().toFile(paths.orm);
  await sharp(nrm, { raw: { width: N, height: N, channels: 4 } }).png().toFile(paths.nrm);
  if (s.emissive) {
    paths.emi = `${OUT}/${s.name}_emissive.png`;
    await sharp(genGlassEmissive(N), { raw: { width: N, height: N, channels: 4 } }).png().toFile(paths.emi);
  }
  pngs[s.name] = paths;
  console.log(`textures: ${s.name} ok`);
}

// ---------------- bake UVs + attach ----------------
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(GLB);

let uvBaked = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const matName = prim.getMaterial()?.getName() || '';
    const set = SETS.find((s) => s.name === matName);
    const tile = set ? set.tile : 3;
    const pos = prim.getAttribute('POSITION');
    const norm = prim.getAttribute('NORMAL');
    if (!pos || !norm) continue;
    const count = pos.getCount();
    const pArr = pos.getArray(), pStr = pos.getElementSize();
    const nArr = norm.getArray(), nStr = norm.getElementSize();
    const uv = new Float32Array(count * 2);
    for (let v = 0; v < count; v++) {
      const x = pArr[v * pStr], y = pArr[v * pStr + 1], z = pArr[v * pStr + 2];
      const nx = Math.abs(nArr[v * nStr]), ny = Math.abs(nArr[v * nStr + 1]), nz = Math.abs(nArr[v * nStr + 2]);
      let u, w;
      if (nx >= ny && nx >= nz) { u = z / tile; w = y / tile; }       // X-facing
      else if (ny >= nz) { u = x / tile; w = z / tile; }              // roofs/floors
      else { u = x / tile; w = y / tile; }                            // Z-facing
      uv[v * 2] = u; uv[v * 2 + 1] = w;
    }
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv));
    uvBaked++;
  }
}

for (const mat of doc.getRoot().listMaterials()) {
  const paths = pngs[mat.getName()];
  if (!paths) continue;
  // TextureInfo defaults to REPEAT wrap in gltf-transform v4
  const mkTex = (file, key) => doc.createTexture()
    .setName(`${mat.getName()}_${key}`)
    .setMimeType('image/png')
    .setImage(readFileSync(file));
  mat.setBaseColorTexture(mkTex(paths.alb, 'albedo'));
  const orm = mkTex(paths.orm, 'orm');
  mat.setOcclusionTexture(orm);
  mat.setMetallicRoughnessTexture(orm);
  mat.setNormalTexture(mkTex(paths.nrm, 'normal'));
  mat.setBaseColorFactor([1, 1, 1, 1]);
  mat.setMetallicFactor(1);
  mat.setRoughnessFactor(1);
  if (paths.emi) mat.setEmissiveTexture(mkTex(paths.emi, 'emissive'));
  console.log(`material: ${mat.getName()} <- PBR set (tile ${SETS.find((s) => s.name === mat.getName()).tile} m)`);
}

await doc.transform(prune());
await io.write(GLB, doc);
const size = readFileSync(GLB).length;
console.log(`OK: baked UVs on ${uvBaked} primitives -> ${GLB} (${(size / 1e6).toFixed(1)} MB)`);
