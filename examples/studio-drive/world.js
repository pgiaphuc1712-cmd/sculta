// Studio Drive — open world: heightfield terrain, road network (with terrain
// carving), city blocks with colliders, instanced nature, sky/sea/clouds.
import * as THREE from 'three';

// ---------- value noise ----------
function hash2(ix, iz) {
  let n = (ix * 374761393 + iz * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(ix, iz), hash2(ix + 1, iz), sx), lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), sx), sz);
}
function fbm(x, z, oct = 3) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, z * f); a *= 0.5; f *= 2.13; }
  return v; // ~0..1
}

// ---------- base terrain (before road carving) ----------
export function baseHeight(x, z) {
  let h = (fbm(x * 0.0016 + 3.1, z * 0.0016 - 1.7) - 0.5) * 15
        + (fbm(x * 0.008 - 5.2, z * 0.008 + 8.4) - 0.5) * 3.2
        + (vnoise(x * 0.03, z * 0.03) - 0.5) * 0.5;
  const r = Math.hypot(x, z);
  // mountain rim around the whole map, proudest to the north-east
  const rim = sstep(820, 1520, r);
  const peaks = fbm(x * 0.0011 + 7.3, z * 0.0011 - 2.1);
  const neBias = 0.65 + 0.7 * sstep(-200, 900, (x - z) * 0.7071);
  h += rim * (14 + 78 * peaks) * neBias;
  // the big north-east summit the pass climbs
  const dPeak = Math.hypot(x - 1080, z + 1080);
  const pd = dPeak / 430; h += 62 * Math.exp(-(pd * pd));
  // southern coastline: shelf, then drop under the sea
  h = lerp(h, -1.2 + (fbm(x * 0.006, z * 0.006) - 0.5) * 2.4, sstep(980, 1180, z));
  h = lerp(h, -7.5, sstep(1150, 1420, z));
  // city plateau
  const dx = Math.max(Math.abs(x) - 300, 0), dz = Math.max(Math.abs(z) - 300, 0);
  const dc = Math.hypot(dx, dz);
  h *= sstep(300, 435, dc);
  // rocky islet off the harbour (bridge destination)
  {
    const di = Math.hypot(x - 545, z - 1210);
    if (di < 70) h += 4.2 * Math.exp(-((di / 24) ** 2));
  }
  // harbour pad: levelled container yard on the south-east shore
  {
    const px = Math.max(700 - x, 0, x - 1020), pz = Math.max(1060 - z, 0, z - 1200);
    const pd = Math.hypot(px, pz);
    if (pd < 35) h = lerp(h, 1.1, 1 - sstep(0, 35, pd));
  }
  return h;
}

// ---------- road network definition ----------
function roundedRect(hw, hd, r, step) {
  const pts = [];
  const corners = [[hw - r, -hd + r, 0], [hw - r, hd - r, 1], [-hw + r, hd - r, 2], [-hw + r, -hd + r, 3]];
  // walk: start mid north straight, go clockwise
  const seg = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step));
    for (let i = 0; i < n; i++) pts.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n]);
  };
  const arc = (cx, cz, a0) => {
    const n = Math.round((Math.PI / 2) * r / step);
    for (let i = 0; i < n; i++) { const a = a0 + (Math.PI / 2) * i / n; pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  };
  seg(-(hw - r), -hd, hw - r, -hd);
  arc(hw - r, -hd + r, -Math.PI / 2);
  seg(hw, -(hd - r), hw, hd - r);
  arc(hw - r, hd - r, 0);
  seg(hw - r, hd, -(hw - r), hd);
  arc(-(hw - r), hd - r, Math.PI / 2);
  seg(-hw, hd - r, -hw, -(hd - r));
  arc(-(hw - r), -hd + r, Math.PI);
  return pts;
}
function curvePts(list, step = 6) {
  const v = list.map(p => new THREE.Vector3(p[0], 0, p[1]));
  const c = new THREE.CatmullRomCurve3(v, false, 'centripetal', 0.5);
  return c.getSpacedPoints(Math.max(8, Math.round(c.getLength() / step))).map(p => [p.x, p.z]);
}

const ROAD_DEFS = [
  { id: 'ring', width: 13, closed: true, pts: roundedRect(620, 620, 230, 7) },
  { id: 'north', width: 9, pts: curvePts([[0, -290], [0, -450], [0, -620]]) },
  { id: 'southcoast', width: 9, pts: curvePts([[0, 290], [0, 470], [0, 620], [0, 780], [0, 950]]) },
  { id: 'east', width: 9, pts: curvePts([[290, 0], [450, 0], [620, 0]]) },
  { id: 'west', width: 9, pts: curvePts([[-290, 0], [-480, 10], [-620, 40], [-800, 90], [-960, 180], [-1150, 300]]) },
  { id: 'coast', width: 8, pts: curvePts([[-1280, 1010], [-850, 915], [-400, 960], [0, 950], [400, 910], [820, 970], [1280, 1020]]) },
  { id: 'pass', width: 7.5, pts: curvePts([[620, -340], [745, -415], [880, -505], [845, -640], [845, -665], [965, -705], [905, -845], [905, -868], [1045, -885], [1015, -1015], [1125, -1085], [1190, -1185]]) },
  { id: 'airport', width: 26, pts: curvePts([[-1300, 560], [-825, 560], [-350, 560]]) },
  { id: 'airportlink', width: 7, pts: curvePts([[-350, 560], [-180, 562], [2, 560]]) },
  { id: 'harbourlink', width: 7, pts: curvePts([[880, 982], [878, 1040], [876, 1105]]) },
];

// ---------- road samples + spatial hash ----------
const CELL = 24;
const samples = [];          // {x,z,h,dx,dz,road}
const hash = new Map();
const key = (cx, cz) => cx + ',' + cz;

function buildRoads() {
  for (const def of ROAD_DEFS) {
    const pts = def.pts;
    const n = pts.length;
    const hs = pts.map(p => baseHeight(p[0], p[1]));
    // smooth the elevation profile (moving average, then grade clamp)
    const win = 10, sm = new Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let k = -win; k <= win; k++) {
        let j = i + k;
        if (def.closed) j = ((j % n) + n) % n; else if (j < 0 || j >= n) continue;
        s += hs[j]; c++;
      }
      sm[i] = s / c;
    }
    const MX = 0.5;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < n; i++) { const d = sm[i] - sm[i - 1]; if (d > MX) sm[i] = sm[i - 1] + MX; else if (d < -MX) sm[i] = sm[i - 1] - MX; }
      if (def.closed) { const d = sm[0] - sm[n - 1]; if (Math.abs(d) > MX) sm[0] = sm[n - 1] + Math.sign(d) * MX; }
      for (let i = n - 2; i >= 0; i--) { const d = sm[i] - sm[i + 1]; if (d > MX) sm[i] = sm[i + 1] + MX; else if (d < -MX) sm[i] = sm[i + 1] - MX; }
    }
    def.samples = pts.map((p, i) => {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      if (!def.closed) { dx = (pts[Math.min(i + 1, n - 1)][0] - pts[Math.max(i - 1, 0)][0]); dz = (pts[Math.min(i + 1, n - 1)][1] - pts[Math.max(i - 1, 0)][1]); }
      const L = Math.hypot(dx, dz) || 1;
      return { x: p[0], z: p[1], h: sm[i], dx: dx / L, dz: dz / L, road: def };
    });
    for (const s of def.samples) {
      samples.push(s);
      const k = key(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
      if (!hash.has(k)) hash.set(k, []);
      hash.get(k).push(s);
    }
  }
}
buildRoads();

export function nearestRoad(x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = null, bestD2 = Infinity;
  for (let ring = 0; ring <= 3; ring++) {
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
      if (ring > 0 && Math.abs(i) < ring && Math.abs(j) < ring) continue;
      const cell = hash.get(key(cx + i, cz + j));
      if (!cell) continue;
      for (const s of cell) { const d2 = (s.x - x) ** 2 + (s.z - z) ** 2; if (d2 < bestD2) { bestD2 = d2; best = s; } }
    }
    if (best && Math.sqrt(bestD2) < ring * CELL) break;
  }
  return best ? { d: Math.sqrt(bestD2), h: best.h, s: best } : { d: Infinity, h: 0, s: null };
}

export function heightAt(x, z) {
  const dx = Math.max(Math.abs(x) - 460, 0), dz = Math.max(Math.abs(z) - 460, 0);
  if (Math.hypot(dx, dz) < 200) { // city plateau — but keep road ribbons seated on the ground
    const nr = nearestRoad(x, z);
    return nr.d < 30 ? lerp(nr.h, 0, sstep(7.5, 24, nr.d)) : 0;
  }
  const b = baseHeight(x, z);
  const nr = nearestRoad(x, z);
  let h = nr.d < 30 ? lerp(nr.h, b, sstep(7.5, 24, nr.d)) : b;
  // harbour bridge causeway deck (drivable, stays above the water)
  if (x > 538 && x < 712 && Math.abs(z - 1210) < 5.5) h = lerp(2.3, 1.1, sstep(688, 712, x));
  return h;
}
export function gradientAt(x, z) {
  const e = 1.6;
  return { x: (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), z: (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e) };
}

// ---------- canvas textures ----------
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function roadTexture() {
  return canvasTex(512, 512, (g) => { g.scale(2, 2);
    g.fillStyle = '#33373c'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const v = 120 + Math.random() * 80 | 0;
      g.fillStyle = `rgba(${v},${v + 4},${v + 8},${Math.random() * 0.13})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6);
    }
    g.fillStyle = 'rgba(235,238,240,0.92)'; g.fillRect(7, 0, 7, 256); g.fillRect(242, 0, 7, 256);
    g.fillStyle = 'rgba(245,245,245,0.95)'; g.fillRect(122, 18, 12, 110); // dash: 6m of 12m tile
  });
}
function cityGroundTexture() {
  // 620 m across 4096 px: streets every 46 m, street width 10 m
  const S = 4096;
  return canvasTex(S, S, (g) => {
    const pxm = S / 940, sw = 10 * pxm;
    g.fillStyle = '#5b6066'; g.fillRect(0, 0, S, S); // sidewalk base
    // per-block paving tint variation
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
      const bx = (-437 + i * 46 + 470) * pxm, bz = (-437 + j * 46 + 470) * pxm, bs = 35 * pxm;
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      g.fillRect(bx - bs / 2, bz - bs / 2, bs, bs);
    }
    // street beds (kerb band) then asphalt; streets aligned so block centres fall at -253 + k*46
    g.fillStyle = '#767c82';
    for (let k = 0; k <= 20; k++) {
      const wx = -460 + k * 46, px = (wx + 470) * pxm, bw2 = 14 * pxm;
      g.fillRect(px - bw2 / 2, 0, bw2, S);
      g.fillRect(0, px - bw2 / 2, S, bw2);
    }
    g.fillStyle = '#2f3338';
    for (let k = 0; k <= 20; k++) {
      const wx = -460 + k * 46, px = (wx + 470) * pxm;
      g.fillRect(px - sw / 2, 0, sw, S);
      g.fillRect(0, px - sw / 2, S, sw);
    }
    // double yellow centre lines
    g.fillStyle = 'rgba(194,161,58,0.8)';
    const lw = Math.max(1.5, 0.32 * pxm);
    for (let k = 0; k <= 20; k++) {
      const wx = -460 + k * 46, px = (wx + 470) * pxm;
      g.fillRect(px - 0.55 * pxm - lw / 2, 0, lw, S); g.fillRect(px + 0.55 * pxm - lw / 2, 0, lw, S);
      g.fillRect(0, px - 0.55 * pxm - lw / 2, S, lw); g.fillRect(0, px + 0.55 * pxm - lw / 2, S, lw);
    }
    // plaza roundabout paving
    const pc = 470 * pxm;
    g.fillStyle = '#7d838a';
    g.beginPath(); g.arc(pc, pc, 25 * pxm, 0, 7); g.fill();
    g.strokeStyle = '#a8adb2'; g.lineWidth = 0.6 * pxm;
    g.beginPath(); g.arc(pc, pc, 25 * pxm, 0, 7); g.stroke();
    g.fillStyle = '#6d7278';
    g.beginPath(); g.arc(pc, pc, 8.5 * pxm, 0, 7); g.fill();
    // zebra crosswalks at intersections
    g.fillStyle = 'rgba(235,238,240,0.72)';
    const cw = 2.4 * pxm;
    for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) {
      const wx = -460 + a * 46, wz = -460 + b * 46;
      if (Math.abs(wx) < 24 && Math.abs(wz) < 24) continue; // plaza
      const ix = (wx + 470) * pxm, iz = (wz + 470) * pxm;
      for (let x = ix - sw / 2 + 0.4 * pxm; x < ix + sw / 2 - 0.6 * pxm; x += 1.3 * pxm) {
        g.fillRect(x, iz - sw / 2 - cw, 0.7 * pxm, cw);
        g.fillRect(x, iz + sw / 2, 0.7 * pxm, cw);
      }
      for (let z = iz - sw / 2 + 0.4 * pxm; z < iz + sw / 2 - 0.6 * pxm; z += 1.3 * pxm) {
        g.fillRect(ix - sw / 2 - cw, z, cw, 0.7 * pxm);
        g.fillRect(ix + sw / 2, z, cw, 0.7 * pxm);
      }
    }
    // grime speckle over everything
    for (let i = 0; i < 30000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * S, Math.random() * S, 4, 4); }
    for (let i = 0; i < 12000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * S, Math.random() * S, 4, 4); }
  });
}
const FACADE_BASES = ['#8d8a84', '#7a7268', '#9a948c', '#6f7a80', '#a08b74', '#5f6a72', '#8a6f63', '#b8bcc0', '#4e5a66', '#97a3ad', '#77685a', '#6d7f8c'];
function mkTex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function facadeTexture(base, seed, styleIdx = 0) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
  const g = c.getContext('2d'); g.scale(2, 2);
  const ce = document.createElement('canvas'); ce.width = 512; ce.height = 1024;
  const ge = ce.getContext('2d'); ge.scale(2, 2);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 512);
  g.fillStyle = base; g.fillRect(0, 0, 256, 512);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const st = ((styleIdx % 3) + 3) % 3;
  const cfg = st === 1 ? { sx: 8, sy: 10, dx: 28, dy: 30, w: 22, h: 24, lit: 0.22, dark: ['#2e4a5a', '#47697c', '#5d8296'] }
    : st === 2 ? { sx: 14, sy: 16, dx: 22, dy: 24, w: 12, h: 14, lit: 0.3, dark: ['#3a3f45', '#57534b'] }
    : { sx: 12, sy: 14, dx: 30, dy: 30, w: 20, h: 20, lit: 0.34, dark: ['#2c3944', '#42525f'] };
  for (let y = cfg.sy; y < 470; y += cfg.dy) {
    if (st === 1) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y - 3, 256, 2); }
    for (let x = cfg.sx; x + cfg.w < 256; x += cfg.dx) {
      const lit = rnd() < cfg.lit;
      if (lit) {
        g.fillStyle = '#ffd98a'; ge.fillStyle = '#ffca7a';
        ge.fillRect(x, y, cfg.w, cfg.h);
      } else {
        g.fillStyle = cfg.dark[(rnd() * cfg.dark.length) | 0];
      }
      g.fillRect(x, y, cfg.w, cfg.h);
      g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x, y, cfg.w, 4);
    }
  }
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 474, 256, 38);
  g.fillStyle = '#141a20'; g.fillRect(108, 480, 40, 32);
  g.fillStyle = 'rgba(180,220,240,0.5)'; g.fillRect(112, 484, 32, 12);
  return { map: mkTex(c), emissive: mkTex(ce) };
}

// ---------- world construction ----------
export const colliders = [];
export const SUN_DIR = new THREE.Vector3(-0.52, 0.66, 0.34).normalize();
let clouds = null;
let fallsTex = null, fallsMist = null, beamRef = null, peopleDyn = null;

export function buildWorld(scene, maxAniso = 8) {
  // sky dome (uniform-driven so the game can run a day cycle)
  const skyUniforms = {
    topColor: { value: new THREE.Color('#2f6ab8') },
    horizonColor: { value: new THREE.Color('#cfe4ee') },
    sunColor: { value: new THREE.Color('#fff2d8') },
    sunGlow: { value: 1.0 },
    sunDir: { value: SUN_DIR.clone() },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3600, 24, 14), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: skyUniforms,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 sunDir; uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 sunColor; uniform float sunGlow;
      void main(){
        vec3 d = normalize(vP);
        float h = clamp(d.y, -0.05, 1.0);
        vec3 col = mix(horizonColor, topColor, smoothstep(0.02, 0.5, h));
        float s = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s, 220.0) * 1.6 + pow(s, 7.0) * 0.14) * sunGlow;
        gl_FragColor = vec4(col, 1.0);
      }`
  }));
  scene.add(sky);
  // stars (fade in at night via material opacity)
  const starPos = [];
  for (let i = 0; i < 900; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 0.92);
    starPos.push(3400 * Math.sin(ph) * Math.cos(th), 3400 * Math.cos(ph) + 60, 3400 * Math.sin(ph) * Math.sin(th));
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: '#cfe0ff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  scene.add(new THREE.Points(starGeo, starMat));

  // terrain
  const SIZE = 3100, SEG = 256;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  tg.computeVertexNormals();
  const colors = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color('#c2a878'), cSandWet = new THREE.Color('#8a7a5c');
  const cGrassA = new THREE.Color('#5f8f4b'), cGrassB = new THREE.Color('#7fae57'), cDry = new THREE.Color('#9aa05e');
  const cRock = new THREE.Color('#7e7a73'), cSnow = new THREE.Color('#d5dbdd'), cConcrete = new THREE.Color('#9a9a94');
  const nrm = tg.attributes.normal, tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i);
    const moist = fbm(x * 0.004 + 9, z * 0.004 - 4);
    tmp.copy(cGrassA).lerp(cGrassB, moist);
    if (fbm(x * 0.002 - 3, z * 0.002 + 6) > 0.62) tmp.lerp(cDry, 0.55);
    tmp.lerp(cSand, sstep(1.6, 0.3, y) * sstep(720, 960, z)); // beaches only on the south shore
    { const ppx = Math.max(700 - x, 0, x - 1020), ppz = Math.max(1060 - z, 0, z - 1200); const ppd = Math.hypot(ppx, ppz); if (ppd < 35) tmp.lerp(cConcrete, (1 - sstep(0, 35, ppd)) * 0.85); }
    if (x > 538 && x < 712 && Math.abs(z - 1210) < 7) tmp.lerp(cConcrete, 0.8);
    tmp.lerp(cSandWet, sstep(-0.4, -2.4, y));
    tmp.lerp(cRock, sstep(0.86, 0.68, ny) * 0.9 + sstep(38, 62, y) * 0.55);
    tmp.lerp(cSnow, sstep(78, 105, y) * sstep(0.9, 0.75, ny));
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const detailTex = canvasTex(1024, 1024, (g) => { g.scale(4, 4);
    g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 150 + Math.random() * 105 | 0;
      g.fillStyle = `rgba(${v},${v},${v},${0.25 + Math.random() * 0.4})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  });
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.repeat.set(420, 420); detailTex.anisotropy = maxAniso;
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: detailTex, vertexColors: true, roughness: 1, metalness: 0 }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // sea
  const sea = new THREE.Mesh(new THREE.CircleGeometry(2800, 48), new THREE.MeshStandardMaterial({ color: '#2e6f9e', roughness: 0.28, metalness: 0.05, transparent: true, opacity: 0.94 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -2.2;
  scene.add(sea);

  // road ribbons
  const rTex = roadTexture();
  rTex.wrapT = THREE.RepeatWrapping; rTex.anisotropy = maxAniso;
  const rMat = new THREE.MeshStandardMaterial({ map: rTex, roughness: 0.96, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const def of ROAD_DEFS) {
    const S = def.samples, n = S.length, w2 = def.width / 2;
    const verts = [], uvs = [], idx = [];
    let arc = 0;
    const rows = def.closed ? n + 1 : n;
    for (let i = 0; i < rows; i++) {
      const s = S[i % n];
      if (i > 0) arc += Math.hypot(s.x - S[(i - 1) % n].x, s.z - S[(i - 1) % n].z);
      const px = -s.dz, pz = s.dx;
      const lx = s.x + px * w2, lz = s.z + pz * w2, rx = s.x - px * w2, rz = s.z - pz * w2;
      verts.push(lx, heightAt(lx, lz) + 0.07, lz, rx, heightAt(rx, rz) + 0.07, rz);
      uvs.push(0, arc / 12, 1, arc / 12);
      if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, rMat);
    m.receiveShadow = true;
    scene.add(m);
  }

  // city ground + buildings
  const cityGroundMat = new THREE.MeshStandardMaterial({ map: cityGroundTexture(), roughness: 0.97 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(940, 940), cityGroundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = 0.03; ground.receiveShadow = true;
  scene.add(ground);

  const facades = FACADE_BASES.map((b, i) => facadeTexture(b, 1234 + i * 777, i));
  const facadeMats = [];
  const topMat = new THREE.MeshStandardMaterial({ color: '#4c4f52', roughness: 1 });
  const parkMat = new THREE.MeshStandardMaterial({ color: '#4a7a3a', roughness: 1 });
  const pathMat = new THREE.MeshStandardMaterial({ color: '#98917f', roughness: 1 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.85 });
  const roofBoxMat = new THREE.MeshStandardMaterial({ color: '#6a6e73', roughness: 0.9 });
  const benchMat = new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 1 });
  const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: '#5a0f0f', emissive: '#ff2a1e', emissiveIntensity: 0 });
  const waterMat = new THREE.MeshStandardMaterial({ color: '#2f6f8e', roughness: 0.12, metalness: 0.05 });
  const roofBoxes = [], antennas = [], beacons = [], bushes = [], benches = [], parkTrees = [];
  let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const boxMats = side => [side, side, topMat, topMat, side, side];
  function addBuilding(bx, bz, bw, bd, bh) {
    const f = facades[(rnd() * facades.length) | 0];
    const side = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 });
    facadeMats.push(side);
    let baseY = 0, fpw = bw, fpd = bd;
    if (rnd() < 0.4) {
      const ph = 5, pw = Math.min(bw * 1.18, bw + 2), pd = Math.min(bd * 1.18, bd + 2);
      const pod = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), boxMats(side));
      pod.position.set(bx, ph / 2, bz); pod.castShadow = true; pod.receiveShadow = true;
      scene.add(pod);
      baseY = ph; fpw = pw; fpd = pd;
    }
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), boxMats(side));
    b.position.set(bx, baseY + bh / 2, bz); b.castShadow = true; b.receiveShadow = true;
    scene.add(b);
    let roofY = baseY + bh;
    if (bh > 34 && rnd() < 0.65) {
      const tw = bw * 0.62, td = bd * 0.62, th = bh * (0.3 + rnd() * 0.25);
      const tier = new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), boxMats(side));
      tier.position.set(bx, roofY + th / 2, bz); tier.castShadow = true; tier.receiveShadow = true;
      scene.add(tier);
      roofY += th;
    }
    const nClutter = rnd() < 0.8 ? 1 + (rnd() * 2 | 0) : 0;
    for (let k = 0; k < nClutter; k++) {
      roofBoxes.push({ x: bx + (rnd() - 0.5) * bw * 0.55, y: roofY, z: bz + (rnd() - 0.5) * bd * 0.55, sx: 1.5 + rnd() * 3, sy: 1 + rnd() * 1.6, sz: 1.5 + rnd() * 3, r: rnd() * 0.4 });
    }
    if (roofY > 42 && rnd() < 0.5) {
      const ax = bx + (rnd() - 0.5) * bw * 0.3, az = bz + (rnd() - 0.5) * bd * 0.3, ah = 5 + rnd() * 8;
      antennas.push({ x: ax, y: roofY, z: az, h: ah });
      beacons.push({ x: ax, y: roofY + ah + 0.3, z: az });
    }
    colliders.push({ x0: bx - fpw / 2, x1: bx + fpw / 2, z0: bz - fpd / 2, z1: bz + fpd / 2 });
  }
  function addPark(cx, cz) {
    const green = new THREE.Mesh(new THREE.PlaneGeometry(38, 38), parkMat);
    green.rotation.x = -Math.PI / 2; green.position.set(cx, 0.055, cz); green.receiveShadow = true;
    scene.add(green);
    for (const rot of [0, Math.PI / 2]) {
      const path = new THREE.Mesh(new THREE.PlaneGeometry(38, 3.2), pathMat);
      path.rotation.set(-Math.PI / 2, 0, rot); path.position.set(cx, 0.07, cz); path.receiveShadow = true;
      scene.add(path);
    }
    const nb = 10 + (rnd() * 6 | 0);
    for (let k = 0; k < nb; k++) bushes.push({ x: cx + (rnd() - 0.5) * 32, y: 0, z: cz + (rnd() - 0.5) * 32, s: 0.7 + rnd() * 1.1, r: rnd() * 6.28, c: rnd() });
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; benches.push({ x: cx + Math.cos(a) * 9, z: cz + Math.sin(a) * 9, r: -a - Math.PI / 2 }); }
    const nt = 3 + (rnd() * 3 | 0);
    for (let k = 0; k < nt; k++) parkTrees.push({ x: cx + (rnd() - 0.5) * 30, z: cz + (rnd() - 0.5) * 30, s: 0.85 + rnd() * 0.9, r: rnd() * 6.28, c: rnd(), c2: rnd() });
  }
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
    const cx = -437 + i * 46, cz = -437 + j * 46;
    if (Math.abs(cx) < 30 && Math.abs(cz) < 30) continue; // spawn plaza
    if (cx === 23 && cz === -161) continue; // landmark tower site
    if ((i * 7 + j * 11) % 13 === 0) { addPark(cx, cz); continue; }
    if (rnd() < 0.08) continue; // vacant block
    const centreBoost = 1 - Math.hypot(cx, cz) / 460;
    const kind = rnd();
    if (kind < 0.30) {
      for (const ox of [-9.5, 9.5]) for (const oz of [-9.5, 9.5]) {
        addBuilding(cx + ox + (rnd() - 0.5) * 2, cz + oz + (rnd() - 0.5) * 2, 12 + rnd() * 4, 12 + rnd() * 4, 8 + Math.pow(rnd(), 1.6) * 30 * (0.55 + centreBoost * 0.8));
      }
    } else if (kind < 0.55) {
      const horiz = rnd() < 0.5;
      for (const sgn of [-1, 1]) {
        const s1 = 13 + rnd() * 4, s2 = 20 + rnd() * 8;
        addBuilding(cx + (horiz ? sgn * 9.5 : 0), cz + (horiz ? 0 : sgn * 9.5), horiz ? s1 : s2, horiz ? s2 : s1, 9 + Math.pow(rnd(), 1.7) * 42 * (0.5 + centreBoost * 0.85));
      }
    } else {
      addBuilding(cx + (rnd() - 0.5) * 4, cz + (rnd() - 0.5) * 4, 20 + rnd() * 14, 20 + rnd() * 14, 9 + Math.pow(rnd(), 1.8) * 58 * (0.45 + centreBoost));
    }
  }

  // landmark tower (glass, stepped, beacon-crowned)
  {
    const lx = 23, lz = -161, f = facades[1];
    const lside = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.75 });
    facadeMats.push(lside);
    const tiers = [[36, 62], [26, 36], [16, 24]];
    let ty = 0;
    for (const [ts, th] of tiers) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ts, th, ts), boxMats(lside));
      m.position.set(lx, ty + th / 2, lz); m.castShadow = true; m.receiveShadow = true;
      scene.add(m); ty += th;
    }
    roofBoxes.push({ x: lx - 13, y: 62, z: lz - 13, sx: 4, sy: 2, sz: 4, r: 0.2 });
    roofBoxes.push({ x: lx + 13, y: 62, z: lz + 13, sx: 3.4, sy: 1.6, sz: 3.4, r: -0.3 });
    antennas.push({ x: lx, y: ty, z: lz, h: 15 });
    beacons.push({ x: lx, y: ty + 15.3, z: lz });
    colliders.push({ x0: lx - 18, x1: lx + 18, z0: lz - 18, z1: lz + 18 });
  }

  // plaza roundabout fountain
  {
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7, 1.1, 24), stoneMat);
    basin.position.y = 0.55; basin.castShadow = true; basin.receiveShadow = true; scene.add(basin);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(5.9, 5.9, 0.14, 24), waterMat);
    water.position.y = 1.08; scene.add(water);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 3.0, 12), stoneMat);
    pillar.position.y = 2.2; pillar.castShadow = true; scene.add(pillar);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 0.9, 0.5, 16), stoneMat);
    bowl.position.y = 3.8; bowl.castShadow = true; scene.add(bowl);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), stoneMat);
    orb.position.y = 4.35; orb.castShadow = true; scene.add(orb);
    colliders.push({ x0: -6.8, x1: 6.8, z0: -6.8, z1: 6.8 });
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      benches.push({ x: Math.cos(a) * 10.5, z: Math.sin(a) * 10.5, r: -a - Math.PI / 2 });
      const pa = a + Math.PI / 8, px = Math.cos(pa) * 15, pz = Math.sin(pa) * 15;
      const planter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.75, 1.1), stoneMat);
      planter.position.set(px, 0.4, pz); planter.rotation.y = -pa - Math.PI / 2;
      planter.castShadow = true; planter.receiveShadow = true; scene.add(planter);
      bushes.push({ x: px, y: 0.78, z: pz, s: 1.15, r: pa, c: 0.4 });
    }
  }

  // instanced rooftop clutter, antennas, beacons, bushes, benches
  {
    const dummy = new THREE.Object3D();
    const fillInst = (geo, mat, list, fn) => {
      if (!list.length) return;
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, idx) => { fn(it); dummy.updateMatrix(); m.setMatrixAt(idx, dummy.matrix); });
      m.castShadow = true;
      scene.add(m);
    };
    fillInst(new THREE.BoxGeometry(1, 1, 1), roofBoxMat, roofBoxes, it => {
      dummy.position.set(it.x, it.y + it.sy / 2, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(it.sx, it.sy, it.sz);
    });
    const antG = new THREE.CylinderGeometry(0.05, 0.1, 1, 5); antG.translate(0, 0.5, 0);
    fillInst(antG, roofBoxMat, antennas, it => {
      dummy.position.set(it.x, it.y, it.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, it.h, 1);
    });
    fillInst(new THREE.SphereGeometry(0.32, 8, 6), beaconMat, beacons, it => {
      dummy.position.set(it.x, it.y, it.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    });
    if (bushes.length) {
      const bm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), bushMat, bushes.length);
      const bc = new THREE.Color();
      bushes.forEach((it, idx) => {
        dummy.position.set(it.x, it.y + 0.42 * it.s, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(it.s * 1.5, it.s * 0.8, it.s * 1.5);
        dummy.updateMatrix(); bm.setMatrixAt(idx, dummy.matrix);
        bm.setColorAt(idx, bc.setHSL(0.27 + it.c * 0.07, 0.42, 0.26 + it.c * 0.13));
      });
      bm.castShadow = true; scene.add(bm);
    }
    fillInst(new THREE.BoxGeometry(1.9, 0.5, 0.55), benchMat, benches, it => {
      dummy.position.set(it.x, 0.3, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(1, 1, 1);
    });
  }

  // street lights along the ring
  const ring = ROAD_DEFS[0];
  const lampPts = [];
  for (let i = 0; i < ring.samples.length; i += 8) {
    const s = ring.samples[i];
    for (const sideSign of [1, -1]) {
      lampPts.push([s.x - s.dz * sideSign * 8.6, s.z + s.dx * sideSign * 8.6, -s.dz * sideSign, s.dx * sideSign]);
    }
  }
  // city street lamps at intersection corners
  for (let k1 = 0; k1 <= 20; k1++) for (let k2 = 0; k2 <= 20; k2++) {
    const sx = -460 + k1 * 46, sz = -460 + k2 * 46;
    if (Math.abs(sx) > 470 || Math.abs(sz) > 470) continue;
    lampPts.push([sx + 7, sz + 7, 0, 1], [sx - 7, sz - 7, 0, 1]);
  }
  const poleG = new THREE.CylinderGeometry(0.07, 0.1, 7.5, 6); poleG.translate(0, 3.75, 0);
  const headG = new THREE.SphereGeometry(0.24, 8, 6); headG.translate(0, 7.5, 0);
  const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: '#3c4147', roughness: 0.7, metalness: 0.6 }), lampPts.length);
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: '#fff3cf', emissive: '#ffedb8', emissiveIntensity: 0.7 });
  const heads = new THREE.InstancedMesh(headG, lampHeadMat, lampPts.length);
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1);
  lampPts.forEach((p, i) => {
    const y = heightAt(p[0], p[1]);
    Q.setFromAxisAngle(V.set(0, 1, 0).clone(), Math.atan2(p[2], p[3]) - Math.atan2(0, 1));
    M4.compose(new THREE.Vector3(p[0], y, p[1]), Q, Sc);
    poles.setMatrixAt(i, M4); heads.setMatrixAt(i, M4);
  });
  poles.castShadow = true;
  scene.add(poles, heads);

  // airport (runway road def) + harbour + coast-road houses
  {
    const hangarMat = new THREE.MeshStandardMaterial({ color: '#7a8288', roughness: 0.8, metalness: 0.25 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.9 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#e8eaec', roughness: 0.8 });
    const addBox = (x, z, w, h, d, mat, ry = 0) => {
      const c = Math.cos(ry), sn = Math.sin(ry);
      const ex = (Math.abs(w * c) + Math.abs(d * sn)) / 2, ez = (Math.abs(w * sn) + Math.abs(d * c)) / 2;
      const baseY = Math.min(heightAt(x - ex, z - ez), heightAt(x + ex, z - ez), heightAt(x - ex, z + ez), heightAt(x + ex, z + ez)) - 0.3;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, baseY + h / 2, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true;
      scene.add(m);
      colliders.push({ x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez });
      return m;
    };
    for (const hx of [-1080, -980, -880]) {
      addBox(hx, 515, 44, 13, 30, hangarMat);
      addBox(hx, 530.4, 30, 9, 0.8, darkMat);
    }
    {
      const tx = -720, tz = 515, ty = heightAt(tx, tz);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3, 17, 10), hangarMat);
      shaft.position.set(tx, ty + 8.5, tz); shaft.castShadow = true; scene.add(shaft);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 7), darkMat);
      cab.position.set(tx, ty + 18.6, tz); cab.castShadow = true; scene.add(cab);
      colliders.push({ x0: tx - 3, x1: tx + 3, z0: tz - 3, z1: tz + 3 });
    }
    for (const [fx, fz] of [[-640, 522], [-622, 522]]) {
      const fy = heightAt(fx, fz);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 6, 14), whiteMat);
      tank.position.set(fx, fy + 3, fz); tank.castShadow = true; tank.receiveShadow = true; scene.add(tank);
      colliders.push({ x0: fx - 4.5, x1: fx + 4.5, z0: fz - 4.5, z1: fz + 4.5 });
    }
    const ad = new THREE.Object3D();
    const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(14, 0.08, 0.9), whiteMat, 24);
    for (let i = 0; i < 24; i++) {
      const x = -1240 + i * 40;
      ad.position.set(x, heightAt(x, 560) + 0.1, 560); ad.rotation.set(0, 0, 0); ad.scale.set(1, 1, 1); ad.updateMatrix();
      dashes.setMatrixAt(i, ad.matrix);
    }
    scene.add(dashes);
    for (const tx2 of [-1288, -362]) {
      const th = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 22), whiteMat);
      th.position.set(tx2, heightAt(tx2, 560) + 0.1, 560); scene.add(th);
    }
    const edgePts = [];
    for (let x = -1290; x <= -360; x += 45) edgePts.push([x, 545.5], [x, 574.5]);
    const edgeLights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 8, 6), lampHeadMat, edgePts.length);
    edgePts.forEach((pt, i) => {
      ad.position.set(pt[0], heightAt(pt[0], pt[1]) + 0.45, pt[1]); ad.rotation.set(0, 0, 0); ad.scale.set(1, 1, 1); ad.updateMatrix();
      edgeLights.setMatrixAt(i, ad.matrix);
    });
    scene.add(edgeLights);

    // roadside houses along the coast road
    const houseMats = ['#b09a7a', '#8a7f74', '#a8a29a', '#96796a', '#7d8a94'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));
    const roofMatH = new THREE.MeshStandardMaterial({ color: '#5d4a3a', roughness: 1 });
    const coastDef = ROAD_DEFS.find(d => d.id === 'coast');
    let houseIdx = 0;
    for (let i = 6; i < coastDef.samples.length - 6; i += 10) {
      const smp = coastDef.samples[i]; if (!smp) continue;
      const sgn = (houseIdx++ % 2 === 0) ? 1 : -1;
      const hx = smp.x - smp.dz * sgn * 15, hz = smp.z + smp.dx * sgn * 15;
      const hy = heightAt(hx, hz);
      if (hy < 0.6 || hy > 30) continue;
      const gr = gradientAt(hx, hz); if (Math.hypot(gr.x, gr.z) > 0.3) continue;
      const ry = Math.atan2(smp.dx, smp.dz);
      const hw2 = 8, hd2 = 6.5, hh2 = 3.6;
      const house = new THREE.Mesh(new THREE.BoxGeometry(hw2, hh2, hd2), houseMats[(rnd() * houseMats.length) | 0]);
      house.position.set(hx, hy + hh2 / 2 - 0.1, hz); house.rotation.y = ry; house.castShadow = true; house.receiveShadow = true;
      scene.add(house);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 2.3, 4), roofMatH);
      roof.position.set(hx, hy + hh2 + 1.05, hz); roof.rotation.y = ry + Math.PI / 4; roof.scale.set(6.1, 1, 5.0); roof.castShadow = true;
      scene.add(roof);
      const cc2 = Math.cos(ry), cs2 = Math.sin(ry);
      const ex2 = (Math.abs(hw2 * cc2) + Math.abs(hd2 * cs2)) / 2, ez2 = (Math.abs(hw2 * cs2) + Math.abs(hd2 * cc2)) / 2;
      colliders.push({ x0: hx - ex2, x1: hx + ex2, z0: hz - ez2, z1: hz + ez2 });
    }

    // harbour: container stacks + pier on the south-east shore
    const contColors = ['#b0503a', '#3a6b8a', '#4a7a52', '#8a7a3a', '#6a5a7a', '#9a9a9a'];
    const contSpots = [];
    let guard2 = 0;
    while (contSpots.length < 34 && guard2++ < 800) {
      const x = 720 + rnd() * 260, z = 1080 + rnd() * 100;
      const h = heightAt(x, z);
      if (h < 0.7 || h > 4) continue;
      let ok = true;
      for (const c of contSpots) if (Math.abs(c.x - x) < 17 && Math.abs(c.z - z) < 11) { ok = false; break; }
      if (!ok) continue;
      contSpots.push({ x, z, h, ry: (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.04, lvl: rnd() < 0.45 ? 2 : 1 });
    }
    {
      const contMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(12, 2.6, 2.45), new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.3 }), Math.max(1, contSpots.length * 2));
      const col = new THREE.Color(); let ci = 0;
      for (const c of contSpots) {
        for (let l = 0; l < c.lvl; l++) {
          ad.position.set(c.x, c.h + 1.3 + l * 2.62, c.z); ad.rotation.set(0, c.ry, 0); ad.scale.set(1, 1, 1); ad.updateMatrix();
          contMesh.setMatrixAt(ci, ad.matrix);
          contMesh.setColorAt(ci, col.set(contColors[(rnd() * contColors.length) | 0]));
          ci++;
        }
        const alongX = Math.abs(Math.cos(c.ry)) > 0.5;
        const w2 = alongX ? 12 : 2.45, d2 = alongX ? 2.45 : 12;
        colliders.push({ x0: c.x - w2 / 2, x1: c.x + w2 / 2, z0: c.z - d2 / 2, z1: c.z + d2 / 2 });
      }
      contMesh.count = ci; contMesh.castShadow = true; contMesh.receiveShadow = true;
      scene.add(contMesh);
    }
    {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(10, 1.6, 130), stoneMat);
      pier.position.set(880, 1.4, 1235); pier.castShadow = true; pier.receiveShadow = true; scene.add(pier);
      colliders.push({ x0: 875, x1: 885, z0: 1170, z1: 1300 });
      for (let pz = 1185; pz <= 1290; pz += 25) {
        for (const px2 of [876, 884]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 3.4, 8), darkMat);
          post.position.set(px2, 0.4, pz); scene.add(post);
        }
      }
      for (const [bx2, bz2, bry] of [[866, 1242, 0.12], [894, 1272, -0.08], [866, 1296, 0.2]]) {
        const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.6, 9), whiteMat);
        hull.position.set(bx2, 0.55, bz2); hull.rotation.y = bry; hull.castShadow = true; scene.add(hull);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 3), darkMat);
        cabin.position.set(bx2, 1.9, bz2 - 0.8); cabin.rotation.y = bry; scene.add(cabin);
      }
    }
    // bridge causeway to the islet lighthouse
    {
      const railMat2 = new THREE.MeshStandardMaterial({ color: '#8a8f94', roughness: 0.6, metalness: 0.4 });
      for (const rz2 of [1204.6, 1215.4]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(145, 0.7, 0.5), railMat2);
        rail.position.set(617, 2.75, rz2); rail.castShadow = true; scene.add(rail);
        colliders.push({ x0: 547, x1: 688, z0: rz2 - 0.3, z1: rz2 + 0.3 });
      }
      for (let lx = 560; lx <= 680; lx += 29) {
        for (const lz2 of [1205.8, 1214.2]) {
          const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 4.4, 6), darkMat);
          lp.position.set(lx, 4.4, lz2); scene.add(lp);
          const lh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), lampHeadMat);
          lh.position.set(lx, 6.65, lz2); scene.add(lh);
        }
      }
      const iy = heightAt(545, 1210);
      const lhBody = new THREE.Group();
      const bandCols = ['#e8eaec', '#b0402f'];
      for (let bi = 0; bi < 4; bi++) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(2.6 - bi * 0.25, 2.85 - bi * 0.25, 3.4, 14), new THREE.MeshStandardMaterial({ color: bandCols[bi % 2], roughness: 0.7 }));
        band.position.y = iy + 1.7 + bi * 3.4; band.castShadow = true; lhBody.add(band);
      }
      const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 2.2, 10), darkMat);
      lampRoom.position.y = iy + 14.6; lhBody.add(lampRoom);
      const lampBall = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), new THREE.MeshStandardMaterial({ color: '#fff2c0', emissive: '#ffd76a', emissiveIntensity: 2.2 }));
      lampBall.position.y = iy + 14.6; lhBody.add(lampBall);
      const beamPivot = new THREE.Group(); beamPivot.position.set(545, iy + 14.6, 1210); scene.add(beamPivot);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(3.2, 46, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.set(23, 0, 0); beam.rotation.z = Math.PI / 2;
      beamPivot.add(beam); beamRef = beamPivot;
      lhBody.position.set(545, 0, 1210); scene.add(lhBody);
      colliders.push({ x0: 541, x1: 549, z0: 1206, z1: 1214 });
    }
  }

  // neon signs: ring-road gantries + landmark tower blade (made-up names)
  const neonMats = [], streakMats = [];
  const neonTex = (text, col, vertical = false) => {
    const W2 = vertical ? 160 : 512, H2 = vertical ? 1024 : 128;
    return canvasTex(W2, H2, (g) => {
      g.clearRect(0, 0, W2, H2);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.translate(W2 / 2, H2 / 2);
      if (vertical) g.rotate(Math.PI / 2);
      let fs = vertical ? 78 : 64;
      g.font = '700 ' + fs + 'px Arial, sans-serif';
      while (g.measureText(text).width > (vertical ? 950 : 480) && fs > 20) { fs -= 4; g.font = '700 ' + fs + 'px Arial, sans-serif'; }
      g.shadowColor = col; g.shadowBlur = 26; g.fillStyle = col;
      g.fillText(text, 0, 0); g.fillText(text, 0, 0);
      g.lineWidth = 4; g.strokeStyle = col; g.strokeText(text, 0, 0);
      g.shadowBlur = 6; g.fillStyle = '#ffffff';
      g.fillText(text, 0, 0);
    });
  };
  const neonSignMat = (text, col, vertical = false) => {
    const m = new THREE.MeshBasicMaterial({ map: neonTex(text, col, vertical), transparent: true, side: THREE.DoubleSide, depthWrite: false });
    neonMats.push(m); return m;
  };
  {
    const postMat = new THREE.MeshStandardMaterial({ color: '#3c4147', roughness: 0.6, metalness: 0.6 });
    const gantryTexts = ['STUDIO DRIVE', 'APEX GP', 'TURBO 4', 'NEON CITY', 'VANE RACING', 'FORMA WORKS'];
    const gantryCols = ['#ff5a7a', '#ffb03a', '#4fe3c0', '#5ab0ff', '#c07aff', '#7aff6a'];
    const streakTexG = canvasTex(64, 256, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(1, 'rgba(255,255,255,0.9)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
      const gr2 = g.createLinearGradient(0, 0, 64, 0);
      gr2.addColorStop(0, 'rgba(0,0,0,1)'); gr2.addColorStop(0.5, 'rgba(0,0,0,0)'); gr2.addColorStop(1, 'rgba(0,0,0,1)');
      g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr2; g.fillRect(0, 0, 64, 256);
    });
    const ringSamples = ROAD_DEFS[0].samples;
    for (let gi = 0; gi < 6; gi++) {
      const smp = ringSamples[Math.floor((gi + 0.5) * ringSamples.length / 6)];
      const grp = new THREE.Group(); grp.position.set(smp.x, smp.h, smp.z); grp.rotation.y = Math.atan2(smp.dx, smp.dz); scene.add(grp);
      for (const sx of [-8.6, 8.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.2, 0.5), postMat);
        post.position.set(sx, 3.6, 0); post.castShadow = true; grp.add(post);
      }
      const beamG = new THREE.Mesh(new THREE.BoxGeometry(17.8, 0.7, 0.7), postMat);
      beamG.position.set(0, 7.0, 0); beamG.castShadow = true; grp.add(beamG);
      const backPanel = new THREE.Mesh(new THREE.BoxGeometry(16.4, 3.4, 0.25), new THREE.MeshStandardMaterial({ color: '#14181d', roughness: 0.85 }));
      backPanel.position.set(0, 5.6, 0); grp.add(backPanel);
      const sMat = neonSignMat(gantryTexts[gi], gantryCols[gi]);
      const signA = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.2), sMat);
      signA.position.set(0, 5.6, -0.45); signA.rotation.y = Math.PI; grp.add(signA);
      const signB = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.2), sMat);
      signB.position.set(0, 5.6, 0.45); grp.add(signB);
      const sm = new THREE.MeshBasicMaterial({ map: streakTexG, color: gantryCols[gi], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      streakMats.push(sm);
      const streak = new THREE.Mesh(new THREE.PlaneGeometry(7, 26), sm);
      streak.rotation.x = -Math.PI / 2; streak.position.set(0, 0.12, -16); grp.add(streak);
      const streak2 = new THREE.Mesh(new THREE.PlaneGeometry(7, 26), sm);
      streak2.rotation.x = -Math.PI / 2; streak2.rotation.z = Math.PI; streak2.position.set(0, 0.12, 16); grp.add(streak2);
    }
    const towerSign = new THREE.Mesh(new THREE.PlaneGeometry(10, 46), neonSignMat('STUDIO DRIVE', '#ff5a7a', true));
    towerSign.position.set(12, 80, -161); towerSign.rotation.y = -Math.PI / 2; scene.add(towerSign);
  }

  // waterfall on the NE pass slope
  {
    const fx = 1020, fz = -700, fy = heightAt(fx, fz);
    const rockMat = new THREE.MeshStandardMaterial({ color: '#6a6e73', roughness: 1, flatShading: true });
    const cliff = new THREE.Mesh(new THREE.DodecahedronGeometry(10, 0), rockMat);
    cliff.scale.set(1.5, 1.5, 1.0); cliff.position.set(fx + 7, fy + 10, fz - 5); cliff.rotation.set(0.4, 0.7, 0.2); cliff.castShadow = true; scene.add(cliff);
    const cliff2 = new THREE.Mesh(new THREE.DodecahedronGeometry(8, 0), rockMat);
    cliff2.scale.set(1.2, 1.8, 1.0); cliff2.position.set(fx + 11, fy + 17, fz - 11); cliff2.rotation.set(0.2, 1.9, 0.5); cliff2.castShadow = true; scene.add(cliff2);
    fallsTex = canvasTex(128, 256, (g) => {
      g.clearRect(0, 0, 128, 256);
      for (let i = 0; i < 46; i++) {
        const x0 = rnd() * 128, w0 = 1 + rnd() * 3, y0 = rnd() * 256, len = 40 + rnd() * 90;
        const gr = g.createLinearGradient(0, y0, 0, y0 + len);
        gr.addColorStop(0, 'rgba(210,235,255,0)'); gr.addColorStop(0.5, 'rgba(210,235,255,0.75)'); gr.addColorStop(1, 'rgba(210,235,255,0)');
        g.fillStyle = gr; g.fillRect(x0, y0, w0, len);
      }
    });
    fallsTex.wrapS = fallsTex.wrapT = THREE.RepeatWrapping;
    const falls = new THREE.Mesh(new THREE.PlaneGeometry(9, 24), new THREE.MeshBasicMaterial({ map: fallsTex, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    falls.position.set(fx - 7, fy + 12, fz + 1); falls.rotation.y = -1.15; falls.rotation.x = -0.06; scene.add(falls);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(10, 20), new THREE.MeshStandardMaterial({ color: '#2f6f8e', roughness: 0.15, metalness: 0.05 }));
    pond.rotation.x = -Math.PI / 2; pond.position.set(fx - 10, fy + 0.3, fz + 5); scene.add(pond);
    const mistTex = canvasTex(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      gr.addColorStop(0, 'rgba(230,242,252,0.55)'); gr.addColorStop(1, 'rgba(230,242,252,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    });
    fallsMist = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.5, depthWrite: false }));
    fallsMist.scale.set(16, 8, 1); fallsMist.position.set(fx - 8, fy + 2.2, fz + 4); scene.add(fallsMist);
    colliders.push({ x0: fx - 4, x1: fx + 14, z0: fz - 8, z1: fz + 4 });
  }

  // pedestrians: fountain-ring + sidewalk walkers, plus static figures
  {
    const lowerG = new THREE.CylinderGeometry(0.17, 0.23, 0.95, 7); lowerG.translate(0, 0.475, 0);
    const upperG = new THREE.CylinderGeometry(0.19, 0.16, 0.62, 7); upperG.translate(0, 1.26, 0);
    const headG = new THREE.SphereGeometry(0.14, 8, 6); headG.translate(0, 1.72, 0);
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const paths = [
      { type: 'circle', cx: 0, cz: 0, r: 12.5, n: 10 },
      { type: 'line', x0: -10.5, z0: -300, x1: -10.5, z1: 300, len: 600, n: 12 },
      { type: 'line', x0: 10.5, z0: -300, x1: 10.5, z1: 300, len: 600, n: 12 },
      { type: 'line', x0: -300, z0: -10.5, x1: 300, z1: -10.5, len: 600, n: 10 },
      { type: 'line', x0: -300, z0: 10.5, x1: 300, z1: 10.5, len: 600, n: 10 },
    ];
    const walkers = [];
    for (const p of paths) for (let i = 0; i < p.n; i++) {
      walkers.push({ p, t: rnd(), a: rnd() * 6.283, dir: rnd() < 0.5 ? -1 : 1, sp: 1.0 + rnd() * 0.7, ph: rnd() * 6.28, sc: 0.92 + rnd() * 0.16 });
    }
    const statics = [];
    for (let i = 0; i < 54; i++) {
      const vert = rnd() < 0.6;
      const off = (rnd() < 0.5 ? -1 : 1) * (10.5 + rnd() * 2);
      const along = (rnd() - 0.5) * 640;
      statics.push({ x: vert ? off : along, z: vert ? along : off, ry: rnd() * 6.28, sc: 0.9 + rnd() * 0.18 });
    }
    const NW = walkers.length, NT2 = NW + statics.length;
    const lowers = new THREE.InstancedMesh(lowerG, bodyMat, NT2);
    const uppers = new THREE.InstancedMesh(upperG, bodyMat, NT2);
    const heads = new THREE.InstancedMesh(headG, skinMat, NT2);
    const palette = ['#7a4a3a', '#3a5a7a', '#5a6e46', '#8a7a5a', '#6a3a5a', '#4a4a52', '#a05a3a', '#38606a'].map(c => new THREE.Color(c));
    const skins = ['#e8c39a', '#c89878', '#8a5f43', '#6b4630', '#f0d0b0'].map(c => new THREE.Color(c));
    const M0 = new THREE.Matrix4(), Q0 = new THREE.Quaternion(), E0 = new THREE.Euler(), V0 = new THREE.Vector3(), S0 = new THREE.Vector3();
    for (let i = 0; i < NT2; i++) {
      lowers.setColorAt(i, palette[(rnd() * palette.length) | 0]);
      uppers.setColorAt(i, palette[(rnd() * palette.length) | 0]);
      heads.setColorAt(i, skins[(rnd() * skins.length) | 0]);
    }
    statics.forEach((st, j) => {
      const i = NW + j;
      E0.set(0, st.ry, 0); Q0.setFromEuler(E0); V0.set(st.x, 0, st.z); S0.set(st.sc, st.sc, st.sc);
      M0.compose(V0, Q0, S0);
      lowers.setMatrixAt(i, M0); uppers.setMatrixAt(i, M0); heads.setMatrixAt(i, M0);
    });
    lowers.castShadow = uppers.castShadow = true;
    scene.add(lowers, uppers, heads);
    peopleDyn = { lowers, uppers, heads, walkers, statics };
  }

  // trees + rocks (instanced)
  const NT = 6200;
  const trunkG = new THREE.CylinderGeometry(0.16, 0.3, 2.8, 6); trunkG.translate(0, 1.4, 0);
  const canG = new THREE.IcosahedronGeometry(2.3, 1); canG.translate(0, 4.4, 0); canG.scale(1, 1.25, 1);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: '#5a4530', roughness: 1 }), NT);
  const canopies = new THREE.InstancedMesh(canG, new THREE.MeshStandardMaterial({ roughness: 1 }), NT);
  const cTmp = new THREE.Color();
  let placed = 0, guard = 0;
  while (placed < NT - 200 && guard++ < NT * 6) {
    const x = (rnd() - 0.5) * 2900, z = (rnd() - 0.5) * 2900;
    if (Math.abs(x) < 495 && Math.abs(z) < 495) continue;
    if (x > 680 && x < 1040 && z > 1040 && z < 1220) continue; // harbour yard
    const h = heightAt(x, z);
    if (h < 0.4 || h > 54) continue;
    if (nearestRoad(x, z).d < 13) continue;
    const g = gradientAt(x, z);
    if (Math.hypot(g.x, g.z) > 0.42) continue;
    const s = 0.75 + rnd() * 1.5;
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    M4.compose(new THREE.Vector3(x, h - 0.15, z), Q, new THREE.Vector3(s, s * (0.85 + rnd() * 0.4), s));
    trunks.setMatrixAt(placed, M4); canopies.setMatrixAt(placed, M4);
    canopies.setColorAt(placed, cTmp.setHSL(0.29 + rnd() * 0.06, 0.42, 0.3 + rnd() * 0.14));
    placed++;
  }
  for (const pt of parkTrees) {
    if (placed >= NT) break;
    const h = heightAt(pt.x, pt.z);
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pt.r);
    M4.compose(new THREE.Vector3(pt.x, h - 0.15, pt.z), Q, new THREE.Vector3(pt.s, pt.s, pt.s));
    trunks.setMatrixAt(placed, M4); canopies.setMatrixAt(placed, M4);
    canopies.setColorAt(placed, cTmp.setHSL(0.29 + pt.c * 0.06, 0.42, 0.3 + pt.c2 * 0.14));
    placed++;
  }
  trunks.count = canopies.count = placed;
  canopies.castShadow = true;
  scene.add(trunks, canopies);

  const NR = 700;
  const rockG = new THREE.DodecahedronGeometry(1, 0);
  const rocks = new THREE.InstancedMesh(rockG, new THREE.MeshStandardMaterial({ color: '#7e7a73', roughness: 1, flatShading: true }), NR);
  let rp = 0; guard = 0;
  while (rp < NR && guard++ < NR * 8) {
    const x = (rnd() - 0.5) * 2900, z = (rnd() - 0.5) * 2900;
    if (Math.abs(x) < 495 && Math.abs(z) < 495) continue;
    if (x > 680 && x < 1040 && z > 1040 && z < 1220) continue; // harbour yard
    const h = heightAt(x, z);
    if (h < 0.2 || nearestRoad(x, z).d < 10) continue;
    const s = 0.6 + rnd() * rnd() * 3.2;
    Q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
    M4.compose(new THREE.Vector3(x, h + s * 0.25, z), Q, new THREE.Vector3(s, s * 0.75, s));
    rocks.setMatrixAt(rp++, M4);
  }
  rocks.count = rp; rocks.castShadow = true;
  scene.add(rocks);

  // clouds (soft sprites — hard-edged spheres read as discs against the sky)
  clouds = new THREE.Group();
  const cloudTexture = canvasTex(256, 128, (g) => {
    g.clearRect(0, 0, 256, 128);
    for (let i = 0; i < 16; i++) {
      const cx = 50 + rnd() * 156, cy = 48 + rnd() * 34, r = 20 + rnd() * 34;
      const gr = g.createRadialGradient(cx, cy, 2, cx, cy, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    }
  });
  const cloudMats = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.SpriteMaterial({ map: cloudTexture, transparent: true, opacity: 0.55, depthWrite: false, fog: false, rotation: (rnd() - 0.5) * 0.5 });
    cloudMats.push(m);
    const sp = new THREE.Sprite(m);
    sp.scale.set(300 + rnd() * 340, 80 + rnd() * 80, 1);
    sp.position.set((rnd() - 0.5) * 2900, 270 + rnd() * 130, (rnd() - 0.5) * 2900);
    clouds.add(sp);
  }
  scene.add(clouds);
  return { skyUniforms, lampHeadMat, facadeMats, starMat, cloudMats, beaconMat, roadMat: rMat, cityGroundMat, neonMats, streakMats, terrainMesh: terrain, groundMesh: ground };
}

export function updateWorld(dt) {
  if (!clouds) return;
  for (const c of clouds.children) { c.position.x += dt * 3.2; if (c.position.x > 1600) c.position.x = -1600; }
  if (fallsTex) fallsTex.offset.y -= dt * 1.35;
  if (fallsMist) { const ms = 15 + Math.sin(performance.now() * 0.0016) * 2.2; fallsMist.scale.set(ms, ms * 0.5, 1); }
  if (beamRef) beamRef.rotation.y += dt * 0.45;
  if (peopleDyn) {
    const P2 = peopleDyn;
    if (!P2._m) { P2._m = new THREE.Matrix4(); P2._q = new THREE.Quaternion(); P2._e = new THREE.Euler(); P2._v = new THREE.Vector3(); P2._s = new THREE.Vector3(); }
    const now = performance.now() * 0.006;
    P2.walkers.forEach((w, i) => {
      let x, z, ry;
      if (w.p.type === 'circle') {
        w.a += w.dir * w.sp * dt / w.p.r;
        x = w.p.cx + Math.cos(w.a) * w.p.r; z = w.p.cz + Math.sin(w.a) * w.p.r;
        ry = Math.atan2(-Math.sin(w.a) * w.dir, Math.cos(w.a) * w.dir);
      } else {
        w.t += w.dir * w.sp * dt / w.p.len;
        if (w.t > 1) { w.t = 1; w.dir = -1; } else if (w.t < 0) { w.t = 0; w.dir = 1; }
        x = w.p.x0 + (w.p.x1 - w.p.x0) * w.t; z = w.p.z0 + (w.p.z1 - w.p.z0) * w.t;
        ry = Math.atan2((w.p.x1 - w.p.x0) * w.dir, (w.p.z1 - w.p.z0) * w.dir);
      }
      const y = Math.abs(Math.sin(now + w.ph)) * 0.05;
      P2._e.set(0, ry, 0); P2._q.setFromEuler(P2._e); P2._v.set(x, y, z); P2._s.set(w.sc, w.sc, w.sc);
      P2._m.compose(P2._v, P2._q, P2._s);
      P2.lowers.setMatrixAt(i, P2._m); P2.uppers.setMatrixAt(i, P2._m); P2.heads.setMatrixAt(i, P2._m);
    });
    P2.lowers.instanceMatrix.needsUpdate = true;
    P2.uppers.instanceMatrix.needsUpdate = true;
    P2.heads.instanceMatrix.needsUpdate = true;
  }
}

// traffic path = ring samples (closed), with arc-length table
const ringDef = ROAD_DEFS[0];
export const ringPath = (() => {
  const S = ringDef.samples, n = S.length;
  const cum = [0];
  for (let i = 1; i <= n; i++) { const a = S[i - 1], b = S[i % n]; cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z)); }
  return {
    total: cum[n], samples: S, cum,
    at(s) {
      s = ((s % this.total) + this.total) % this.total;
      let lo = 0, hi = n;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (this.cum[mid] < s) lo = mid + 1; else hi = mid; }
      const i = Math.max(1, lo), a = S[i - 1], b = S[i % n];
      const segLen = this.cum[i] - this.cum[i - 1] || 1, t = (s - this.cum[i - 1]) / segLen;
      return {
        x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), h: lerp(a.h, b.h, t),
        dx: b.dx, dz: b.dz,
      };
    }
  };
})();

// data for the minimap
export const miniLines = ROAD_DEFS.map(d => ({
  pts: d.samples.filter((_, i) => i % 3 === 0).map(s => [s.x, s.z]),
  closed: !!d.closed,
}));
export const CITY_RECT = 460;
