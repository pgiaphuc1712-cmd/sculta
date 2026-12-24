// Renders the real city plan to a designed map image (SVG -> PNG via sharp).
// Every building footprint, street, the river, the park and the landmarks come
// straight out of src/world.js, so the map always matches the city you drive.
//
//   node tools/render-map.mjs            -> assets/map/city-map.png
//   node tools/render-map.mjs --out x.png --size 2400
import { writeFileSync, mkdirSync } from 'node:fs';
import sharp from 'sharp';

// --- minimal DOM stub so world.js can build headless (same as dump-layout) ---
function ctxStub(canvas) {
  const grad = { addColorStop() {} };
  return new Proxy({ canvas }, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => grad;
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'getImageData' || p === 'createImageData') {
        return (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, (w | 0) * (h | 0) * 4)), width: w, height: h });
      }
      return () => undefined;
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}
globalThis.window = globalThis;
globalThis.document = {
  createElement(tag) {
    if (tag !== 'canvas') return {};
    const c = { width: 1, height: 1, style: {} };
    c.getContext = () => ctxStub(c);
    c.toDataURL = () => 'data:,';
    return c;
  },
};

const { World } = await import('../src/world.js');
const THREE = await import('three');

const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
const sizeArg = args.indexOf('--size');
const OUT = outArg >= 0 ? args[outArg + 1] : 'assets/map/city-map.png';
const SIZE = sizeArg >= 0 ? parseInt(args[sizeArg + 1], 10) : 2000;

const world = new World(new THREE.Scene());
world.build();
const F = world.mapFeatures();
const LOTS = world.lots;

// ---------- projection ----------
const PAD = Math.round(SIZE * 0.075);
const HALF = F.cityR + 260;                    // a little beyond the city limit
const inner = SIZE - PAD * 2;
const SC = inner / (2 * HALF);
const X = (x) => PAD + ((x + HALF) / (2 * HALF)) * inner;
const Z = (z) => PAD + ((z + HALF) / (2 * HALF)) * inner;
const M = (m) => m * SC;                       // metres -> px

// ---------- palette (cartographic paper) ----------
const C = {
  paper: '#f4eee2',
  paperEdge: '#e7dfcd',
  city: '#efe8d8',
  historic: '#ecd7b4',
  industrial: '#e0e0da',
  park: '#c6dcbb',
  parkDark: '#bcd2ac',
  sub: '#e3e7ea',
  water: '#8fb9cd',
  waterEdge: '#6d9db5',
  road: '#ffffff',
  roadEdge: '#c9bfa8',
  ring: '#fffdf7',
  diag: '#f6d9a0',
  diagEdge: '#d9a94f',
  aqueduct: '#b9a184',
  build: '#b9c3cc',
  buildTall: '#8fa3b3',
  buildHist: '#c9a17a',
  buildInd: '#a9aaa4',
  limit: '#7d8a94',
  ink: '#2c3740',
  inkSoft: '#5b6a76',
  accent: '#1f7ea8',
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const P = [];                                  // svg pieces
const push = (s) => P.push(s);
const FONT = 'DejaVu Sans, sans-serif';

push(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`);
push(`<rect width="${SIZE}" height="${SIZE}" fill="${C.paper}"/>`);

// subtle paper vignette
push(`<defs>
  <radialGradient id="vig" cx="50%" cy="50%" r="72%">
    <stop offset="62%" stop-color="${C.paper}" stop-opacity="0"/>
    <stop offset="100%" stop-color="${C.paperEdge}" stop-opacity="0.95"/>
  </radialGradient>
  <clipPath id="map"><rect x="${PAD}" y="${PAD}" width="${inner}" height="${inner}"/></clipPath>
</defs>`);
push(`<rect width="${SIZE}" height="${SIZE}" fill="url(#vig)"/>`);

// ---------- mountain ring outside the city (basin, as in the Valley of Mexico) ----------
{
  // soft terrain bands: concentric, low-frequency wobble (basin ringed by sierra)
  for (let i = 0; i < 4; i++) {
    const r = HALF * (1.0 + i * 0.045);
    const pts = [];
    for (let a = 0; a <= 120; a++) {
      const ang = (a / 120) * Math.PI * 2;
      const wob = 1 + 0.045 * Math.sin(ang * 3 + i * 0.7) + 0.02 * Math.sin(ang * 6 + i);
      const rr = r * wob;
      pts.push(`${(X(Math.cos(ang) * rr)).toFixed(1)},${(Z(Math.sin(ang) * rr)).toFixed(1)}`);
    }
    push(`<polygon points="${pts.join(' ')}" fill="none" stroke="#c8d0c2" stroke-width="${(3.4 - i * 0.6).toFixed(1)}" opacity="0.8" stroke-linejoin="round"/>`);
  }
  // green mountain wash outside the city limit
  push(`<g clip-path="url(#map)"><rect x="${PAD}" y="${PAD}" width="${inner}" height="${inner}" fill="${C.park}" opacity="0.5"/>
    <rect x="${X(-F.cityR)}" y="${Z(-F.cityR)}" width="${M(F.cityR * 2)}" height="${M(F.cityR * 2)}" fill="${C.city}"/></g>`);
}

// ---------- districts ----------
{
  const rect = (r, fill, opacity = 1) => push(
    `<rect x="${X(r.x0)}" y="${Z(r.z0)}" width="${M(r.x1 - r.x0)}" height="${M(r.z1 - r.z0)}" fill="${fill}" opacity="${opacity}"/>`);
  rect(F.historic, C.historic);
  rect(F.industrial, C.industrial);
  rect(F.park, C.park);
  if (F.subcenter) {
    push(`<circle cx="${X(F.subcenter.x)}" cy="${Z(F.subcenter.z)}" r="${M(F.subcenter.r)}" fill="${C.sub}" opacity="0.9"/>`);
  }
  // downtown core (the generated GLB district) — schematic blocks so it reads dense
  push(`<rect x="${X(-F.coreR)}" y="${Z(-F.coreR)}" width="${M(F.coreR * 2)}" height="${M(F.coreR * 2)}" fill="#dfe6ec"/>`);
  {
    let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const cell = F.coreR * 2 / 9;
    const parts = [];
    for (let i = 0; i < 9; i++) {
      for (let j = 0; j < 9; j++) {
        if (rnd() < 0.16) continue;
        const w = cell * (0.5 + rnd() * 0.34), d = cell * (0.5 + rnd() * 0.34);
        const x = -F.coreR + cell * (i + 0.5) + (rnd() - 0.5) * cell * 0.16;
        const z = -F.coreR + cell * (j + 0.5) + (rnd() - 0.5) * cell * 0.16;
        const tall = rnd() < 0.45;
        parts.push(`<rect x="${(X(x) - M(w) / 2).toFixed(1)}" y="${(Z(z) - M(d) / 2).toFixed(1)}" width="${M(w).toFixed(1)}" height="${M(d).toFixed(1)}" fill="${tall ? '#93a9b8' : '#aebcc6'}"/>`);
      }
    }
    push(`<g opacity="0.95">${parts.join('')}</g>`);
  }
}

// ---------- park detail: hill contours, lake, paths ----------
{
  const h = F.hill;
  for (let i = 1; i <= 5; i++) {
    push(`<circle cx="${X(h.x)}" cy="${Z(h.z)}" r="${M(h.s * (1.05 - i * 0.16))}" fill="none" stroke="#9db98d" stroke-width="${(1.2).toFixed(1)}" opacity="0.8"/>`);
  }
  // castle footprint on the hill
  push(`<rect x="${X(h.x - 17)}" y="${Z(h.z - 13)}" width="${M(34)}" height="${M(26)}" fill="${C.buildHist}" stroke="${C.inkSoft}" stroke-width="0.8"/>`);
  // lake
  push(`<circle cx="${X(F.lake.x)}" cy="${Z(F.lake.z)}" r="${M(F.lake.r)}" fill="${C.water}" stroke="${C.waterEdge}" stroke-width="1.4"/>`);
  // park paths (schematic)
  const pk = F.park;
  push(`<path d="M ${X(pk.x0 + 60)} ${Z(pk.z0 + 300)} Q ${X((pk.x0 + pk.x1) / 2)} ${Z(pk.z0 + 150)} ${X(pk.x1 - 80)} ${Z(pk.z0 + 420)}" fill="none" stroke="#ffffff" stroke-width="${M(7).toFixed(1)}" opacity="0.85"/>`);
  push(`<path d="M ${X(pk.x0 + 180)} ${Z(pk.z0 + 120)} Q ${X((pk.x0 + pk.x1) / 2)} ${Z(pk.z0 + 620)} ${X(pk.x1 - 240)} ${Z(pk.z1 - 160)}" fill="none" stroke="#ffffff" stroke-width="${M(6).toFixed(1)}" opacity="0.8"/>`);
}

// ---------- building footprints (the real generated city) ----------
{
  const byKind = { hist: [], ind: [], tall: [], low: [] };
  for (const l of LOTS) {
    const h = l.h;
    const k = l.kind === 4 ? 'hist' : l.kind === 5 ? 'ind' : h > 26 ? 'tall' : 'low';
    byKind[k].push(l);
  }
  const col = { hist: C.buildHist, ind: C.buildInd, tall: C.buildTall, low: C.build };
  const op = { hist: 0.92, ind: 0.85, tall: 0.92, low: 0.5 };
  for (const k of ['low', 'ind', 'hist', 'tall']) {
    const parts = [];
    for (const l of byKind[k]) {
      const w = M(l.w), d = M(l.d);
      if (w < 0.35 || d < 0.35) continue;
      const cx = X(l.x), cz = Z(l.z);
      const rot = ((l.rot || 0) * 180) / Math.PI;
      const tr = rot ? ` transform="rotate(${rot.toFixed(2)} ${cx.toFixed(1)} ${cz.toFixed(1)})"` : '';
      parts.push(`<rect x="${(cx - w / 2).toFixed(1)}" y="${(cz - d / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${d.toFixed(1)}"${tr}/>`);
    }
    if (parts.length) push(`<g fill="${col[k]}" opacity="${op[k]}">${parts.join('')}</g>`);
  }
}

// ---------- street network (hierarchy in width) ----------
{
  const wLocal = Math.max(0.7, M(11) * 0.55), wAve = Math.max(1.1, M(17) * 0.62), wBlvd = Math.max(1.8, M(23) * 0.72);
  const lines = { local: [], ave: [], blvd: [] };
  for (let k = -31; k <= 31; k++) {
    const c = k * 160;
    const m = ((k % 4) + 4) % 4;
    const bucket = m === 0 ? 'blvd' : m === 2 ? 'ave' : 'local';
    lines[bucket].push(`M ${X(c).toFixed(1)} ${Z(-F.cityR).toFixed(1)} L ${X(c).toFixed(1)} ${Z(F.cityR).toFixed(1)}`);
    lines[bucket].push(`M ${X(-F.cityR).toFixed(1)} ${Z(c).toFixed(1)} L ${X(F.cityR).toFixed(1)} ${Z(c).toFixed(1)}`);
  }
  const draw = (arr, w, col) => push(`<path d="${arr.join(' ')}" stroke="${col}" stroke-width="${w.toFixed(2)}" fill="none" stroke-linecap="square"/>`);
  draw(lines.local, wLocal, C.road);
  draw(lines.ave, wAve, C.road);
  draw(lines.blvd, wBlvd, C.road);
  // casings for the boulevards (so the hierarchy reads)
  push(`<path d="${lines.blvd.join(' ')}" stroke="${C.roadEdge}" stroke-width="${(wBlvd + 1.6).toFixed(2)}" fill="none" opacity="0.5"/>`);
  push(`<path d="${lines.blvd.join(' ')}" stroke="${C.road}" stroke-width="${wBlvd.toFixed(2)}" fill="none"/>`);

  // ring roads (drawn as the square ring, like a real plan)
  for (const R of F.rings) {
    push(`<rect x="${X(-R)}" y="${Z(-R)}" width="${M(R * 2)}" height="${M(R * 2)}" fill="none" stroke="${C.ink}" stroke-width="${Math.max(2.6, M(R === F.rings[0] ? 30 : 34) * 0.6).toFixed(2)}" opacity="0.5"/>`);
    push(`<rect x="${X(-R)}" y="${Z(-R)}" width="${M(R * 2)}" height="${M(R * 2)}" fill="none" stroke="${C.ring}" stroke-width="${Math.max(1.6, M(R === F.rings[0] ? 20 : 24) * 0.6).toFixed(2)}"/>`);
  }
  // diagonal avenues
  for (const d of F.diagonals) {
    const x1 = d.x0 + d.dx * d.from, z1 = d.z0 + d.dz * d.from;
    const x2 = d.x0 + d.dx * d.to, z2 = d.z0 + d.dz * d.to;
    const w = Math.max(2.6, M(d.half * 2) * 0.8);
    push(`<path d="M ${X(x1).toFixed(1)} ${Z(z1).toFixed(1)} L ${X(x2).toFixed(1)} ${Z(z2).toFixed(1)}" stroke="${C.diagEdge}" stroke-width="${(w + 2).toFixed(2)}" fill="none" stroke-linecap="round"/>`);
    push(`<path d="M ${X(x1).toFixed(1)} ${Z(z1).toFixed(1)} L ${X(x2).toFixed(1)} ${Z(z2).toFixed(1)}" stroke="${C.diag}" stroke-width="${w.toFixed(2)}" fill="none" stroke-linecap="round"/>`);
  }
}

// ---------- river ----------
{
  const up = [], down = [];
  for (const [rx, rz] of F.river) { up.push([X(rx), Z(rz - F.riverHalf)]); down.push([X(rx), Z(rz + F.riverHalf)]); }
  const pts = up.concat(down.reverse()).map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  push(`<polygon points="${pts}" fill="${C.water}" stroke="${C.waterEdge}" stroke-width="1.2"/>`);
}

// ---------- plazas, glorietas, main plaza, aqueduct ----------
{
  for (const p of F.plazas) {
    push(`<circle cx="${X(p.x)}" cy="${Z(p.z)}" r="${M(p.r).toFixed(1)}" fill="#efe3cf" stroke="${C.aqueduct}" stroke-width="1"/>`);
  }
  for (const g of F.glorietas) {
    push(`<circle cx="${X(g.x)}" cy="${Z(g.z)}" r="${M(g.r).toFixed(1)}" fill="${C.diag}" stroke="${C.diagEdge}" stroke-width="1.2"/>`);
    push(`<circle cx="${X(g.x)}" cy="${Z(g.z)}" r="${Math.max(1.2, M(6)).toFixed(1)}" fill="${C.inkSoft}"/>`);
  }
  const p = F.mainPlaza;
  push(`<rect x="${X(p.x - p.w / 2)}" y="${Z(p.z - p.d / 2)}" width="${M(p.w)}" height="${M(p.d)}" fill="#f0e2c9" stroke="${C.aqueduct}" stroke-width="1.2"/>`);
  // cathedral footprint on the plaza's east side
  push(`<rect x="${X(p.x + p.w / 2 + 1)}" y="${Z(p.z - 10)}" width="${M(30)}" height="${M(20)}" fill="${C.buildHist}" stroke="${C.inkSoft}" stroke-width="0.9"/>`);
  // aqueduct
  const a = F.aqueduct;
  push(`<path d="M ${X(a.x).toFixed(1)} ${Z(a.z0).toFixed(1)} L ${X(a.x).toFixed(1)} ${Z(a.z1).toFixed(1)}" stroke="${C.aqueduct}" stroke-width="${Math.max(1.6, M(5)).toFixed(1)}" stroke-dasharray="${Math.max(3, M(12)).toFixed(1)} ${Math.max(2, M(6)).toFixed(1)}" fill="none"/>`);
}

// ---------- city limit + downtown core outline ----------
push(`<rect x="${X(-F.cityR)}" y="${Z(-F.cityR)}" width="${M(F.cityR * 2)}" height="${M(F.cityR * 2)}" fill="none" stroke="${C.limit}" stroke-width="1.6" stroke-dasharray="7 5"/>`);
push(`<rect x="${X(-F.coreR)}" y="${Z(-F.coreR)}" width="${M(F.coreR * 2)}" height="${M(F.coreR * 2)}" fill="none" stroke="${C.accent}" stroke-width="1.4" opacity="0.75"/>`);

// ---------- labels ----------
{
  const fs = Math.round(SIZE * 0.0115);
  const fsSmall = Math.round(SIZE * 0.0088);
  const label = (txt, x, z, opt = {}) => {
    const size = opt.size || fs;
    const fill = opt.fill || C.ink;
    const rot = opt.rot || 0;
    const sp = opt.spacing != null ? opt.spacing : size * 0.14;
    const tr = rot ? ` transform="rotate(${rot} ${X(x).toFixed(1)} ${Z(z).toFixed(1)})"` : '';
    push(`<text x="${X(x).toFixed(1)}" y="${Z(z).toFixed(1)}" font-family="${FONT}" font-size="${size}" font-weight="${opt.weight || 600}" fill="${fill}" text-anchor="middle" letter-spacing="${sp.toFixed(2)}"${tr} paint-order="stroke" stroke="${opt.halo || 'rgba(244,238,226,0.9)'}" stroke-width="${(size * 0.28).toFixed(1)}" stroke-linejoin="round">${esc(txt)}</text>`);
  };
  label('DOWNTOWN', 0, 330, { fill: C.accent });
  label('CENTRO HISTÓRICO', (F.historic.x0 + F.historic.x1) / 2, F.historic.z0 + 150, { fill: '#8a6234' });
  label('PLAZA DE ARMAS', F.mainPlaza.x - 40, F.mainPlaza.z + 300, { size: fsSmall, fill: '#8a6234' });
  label('PARQUE CENTRAL', (F.park.x0 + F.park.x1) / 2, F.park.z0 + 130, { fill: '#40602f' });
  label('LAGO', F.lake.x - F.lake.r - 260, F.lake.z, { size: fsSmall, fill: '#2f6a80' });
  label('CASTILLO', F.hill.x, F.hill.z + 330, { size: fsSmall, fill: '#40602f' });
  label('ZONA INDUSTRIAL', (F.industrial.x0 + F.industrial.x1) / 2, F.industrial.z0 + 170, { fill: '#63655f' });
  label('DISTRITO FINANCIERO', F.subcenter.x, F.subcenter.z - F.subcenter.r + 190, { fill: '#2f5f7c' });
  label('SUBURBIOS', 3900, 3950, { fill: C.inkSoft, size: fsSmall });
  label('SUBURBIOS', 3900, -3900, { fill: C.inkSoft, size: fsSmall });
  label('SUBURBIOS', -3900, -3900, { fill: C.inkSoft, size: fsSmall });
  label('RÍO SCULTA', -3150, 780 + 170 * Math.sin(-3150 / 1500) - 160, { size: fsSmall, fill: '#2f6a80' });
  label('RÍO SCULTA', 3150, 780 + 170 * Math.sin(3150 / 1500) - 160, { size: fsSmall, fill: '#2f6a80' });
  label('RING BOULEVARD', 0, -F.rings[0] - 180, { size: fsSmall, fill: C.ink });
  label('ANILLO PERIFÉRICO', 0, -F.rings[1] - 180, { size: fsSmall, fill: C.ink });
  label('ACUEDUCTO', F.aqueduct.x - 250, (F.aqueduct.z0 + F.aqueduct.z1) / 2, { size: fsSmall, fill: '#8a6234', rot: -90 });
  for (const d of F.diagonals) {
    const isPaseo = d.name.indexOf('PASEO') === 0;
    const frac = isPaseo ? 0.62 : 0.14;
    const t = d.from + (d.to - d.from) * frac;
    const ang = (Math.atan2(d.dz, d.dx) * 180) / Math.PI;
    const norm = ang > 90 ? ang - 180 : ang < -90 ? ang + 180 : ang;
    const off = isPaseo ? 210 : -170;      // keep clear of the river
    label(d.name, d.x0 + d.dx * t, d.z0 + d.dz * t + off, { size: fsSmall, fill: '#9a6a20', rot: norm });
  }
}

// ---------- frame, ticks, north arrow, scale bar ----------
{
  push(`<rect x="${PAD}" y="${PAD}" width="${inner}" height="${inner}" fill="none" stroke="${C.ink}" stroke-width="1.6" opacity="0.55"/>`);
  const fsT = Math.round(SIZE * 0.0075);
  for (let km = -5; km <= 5; km++) {
    const v = km * 1000;
    if (Math.abs(v) > HALF) continue;
    const gx = X(v), gz = Z(v);
    push(`<path d="M ${gx.toFixed(1)} ${(PAD + inner).toFixed(1)} l 0 ${(SIZE * 0.006).toFixed(1)}" stroke="${C.inkSoft}" stroke-width="1"/>`);
    push(`<path d="M ${PAD} ${gz.toFixed(1)} l ${(-SIZE * 0.006).toFixed(1)} 0" stroke="${C.inkSoft}" stroke-width="1"/>`);
    if (km % 2 === 0 && km !== 0) {
      push(`<text x="${gx.toFixed(1)}" y="${(PAD + inner + SIZE * 0.022).toFixed(1)}" font-family="${FONT}" font-size="${fsT}" fill="${C.inkSoft}" text-anchor="middle">${km > 0 ? '+' : ''}${km} km</text>`);
      push(`<text x="${(PAD - SIZE * 0.011).toFixed(1)}" y="${(gz + fsT * 0.35).toFixed(1)}" font-family="${FONT}" font-size="${fsT}" fill="${C.inkSoft}" text-anchor="end">${km > 0 ? '+' : ''}${km}</text>`);
    }
  }
  // north arrow
  const nx = PAD + inner - SIZE * 0.035, ny = PAD + SIZE * 0.045, k = SIZE * 0.016;
  push(`<g><path d="M ${nx} ${ny - k} L ${nx + k * 0.55} ${ny + k * 0.7} L ${nx} ${ny + k * 0.3} L ${nx - k * 0.55} ${ny + k * 0.7} Z" fill="${C.ink}"/>
    <text x="${nx}" y="${ny + k * 1.7}" font-family="${FONT}" font-size="${Math.round(SIZE * 0.011)}" font-weight="700" fill="${C.ink}" text-anchor="middle">N</text></g>`);
}

// ---------- title block ----------
{
  const fsTitle = Math.round(SIZE * 0.026), fsSub = Math.round(SIZE * 0.0105);
  const x = PAD, y = PAD - SIZE * 0.030;
  push(`<text x="${x}" y="${y}" font-family="${FONT}" font-size="${fsTitle}" font-weight="700" fill="${C.ink}" letter-spacing="${(fsTitle * 0.12).toFixed(1)}">SCULTA CITY</text>`);
  push(`<text x="${x}" y="${y + fsSub * 1.5}" font-family="${FONT}" font-size="${fsSub}" fill="${C.inkSoft}" letter-spacing="${(fsSub * 0.16).toFixed(1)}">PLANO DE LA CIUDAD · 10 × 10 KM · 100 KM²</text>`);
}

// ---------- legend box (inside the frame, bottom-left — like a printed map) ----------
{
  const fsL = Math.round(SIZE * 0.0092);
  const sw = SIZE * 0.014;
  const pad = SIZE * 0.016;
  const rowH = fsL * 1.95;
  const colW = SIZE * 0.145;
  const items = [
    ['DOWNTOWN', '#dfe6ec'],
    ['CENTRO HISTÓRICO', C.historic],
    ['PARQUE CENTRAL', C.park],
    ['ZONA INDUSTRIAL', C.industrial],
    ['DISTRITO FINANCIERO', C.sub],
    ['RÍO SCULTA', C.water],
    ['AVENIDA DIAGONAL', C.diag],
    ['ACUEDUCTO', C.aqueduct],
  ];
  const rows = Math.ceil(items.length / 2);
  const boxW = colW * 2 + pad * 2;
  const boxH = rowH * rows + fsL * 3.6 + pad * 1.2;
  const bx = PAD + SIZE * 0.018;
  const by = PAD + inner - boxH - SIZE * 0.018;
  push(`<rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="${SIZE * 0.006}" fill="${C.paper}" opacity="0.94" stroke="${C.inkSoft}" stroke-width="1"/>`);
  push(`<text x="${bx + pad}" y="${by + pad + fsL * 0.4}" font-family="${FONT}" font-size="${Math.round(fsL * 1.05)}" font-weight="700" fill="${C.ink}" letter-spacing="${(fsL * 0.14).toFixed(1)}">REFERENCIAS</text>`);
  items.forEach(([txt, col], i) => {
    const c2 = i % 2, r2 = Math.floor(i / 2);
    const ix = bx + pad + c2 * colW;
    const iy = by + pad + fsL * 2.1 + r2 * rowH;
    push(`<rect x="${ix}" y="${iy - sw * 0.78}" width="${sw}" height="${sw * 0.78}" fill="${col}" stroke="${C.inkSoft}" stroke-width="0.7"/>`);
    push(`<text x="${ix + sw * 1.4}" y="${iy}" font-family="${FONT}" font-size="${fsL}" fill="${C.inkSoft}" letter-spacing="${(fsL * 0.06).toFixed(1)}">${esc(txt)}</text>`);
  });
  // scale bar inside the legend box
  const sy = by + boxH - pad * 0.55;
  const sx = bx + pad;
  const bw = M(1000);
  const t = SIZE * 0.004;
  push(`<path d="M ${sx} ${sy} h ${bw} M ${sx} ${sy - t} v ${t * 2} M ${sx + bw} ${sy - t} v ${t * 2}" stroke="${C.ink}" stroke-width="${Math.max(1.4, SIZE * 0.0015)}" fill="none"/>`);
  push(`<text x="${sx + bw + sw * 0.8}" y="${sy + fsL * 0.35}" font-family="${FONT}" font-size="${fsL}" font-weight="600" fill="${C.ink}">1 km</text>`);
}

push('</svg>');
const svg = P.join('\n');
mkdirSync('assets/map', { recursive: true });
writeFileSync('assets/map/city-map.svg', svg);
const info = await sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toFile(OUT);
console.log(`rendered ${OUT} ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)} kB · lots drawn=${LOTS.length}`);
