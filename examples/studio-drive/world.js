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
  const dx = Math.max(Math.abs(x) - 300, 0), dz = Math.max(Math.abs(z) - 300, 0);
  if (Math.hypot(dx, dz) < 300) return 0; // city plateau exact
  const b = baseHeight(x, z);
  const nr = nearestRoad(x, z);
  if (nr.d < 30) return lerp(nr.h, b, sstep(7.5, 24, nr.d));
  return b;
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
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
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
  const S = 4096, K = S / 2048;
  return canvasTex(S, S, (g) => {
    g.fillStyle = '#5b6066'; g.fillRect(0, 0, S, S); // sidewalk base
    for (let i = 0; i < 30000; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * S, Math.random() * S, 4, 4); }
    for (let i = 0; i < 12000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * S, Math.random() * S, 4, 4); }
    const pxm = S / 620, sw = 10 * pxm;
    // streets aligned so block centres fall at -253 + k*46 (world) -> px = (w+310)*pxm
    g.fillStyle = '#2f3338';
    for (let k = 0; k <= 13; k++) {
      const wx = -276 + k * 46, px = (wx + 310) * pxm;
      g.fillRect(px - sw / 2, 0, sw, S);
      g.fillRect(0, px - sw / 2, S, sw);
    }
    g.fillStyle = 'rgba(240,240,240,0.85)';
    for (let k = 0; k <= 13; k++) {
      const wx = -276 + k * 46, px = (wx + 310) * pxm;
      for (let s = 24 * K; s < S; s += 64 * K) { g.fillRect(px - 2 * K, s, 4 * K, 26 * K); g.fillRect(s, px - 2 * K, 26 * K, 4 * K); }
    }
  });
}
const FACADE_BASES = ['#8d8a84', '#7a7268', '#9a948c', '#6f7a80', '#a08b74', '#5f6a72'];
function mkTex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function facadeTexture(base, seed) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512;
  const g = c.getContext('2d');
  const ce = document.createElement('canvas'); ce.width = 256; ce.height = 512;
  const ge = ce.getContext('2d');
  ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 512);
  g.fillStyle = base; g.fillRect(0, 0, 256, 512);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 14; y < 470; y += 30) for (let x = 12; x < 240; x += 30) {
    const lit = rnd() < 0.34;
    if (lit) {
      g.fillStyle = '#ffd98a'; ge.fillStyle = '#ffca7a';
      ge.fillRect(x, y, 20, 20);
    } else {
      g.fillStyle = rnd() < 0.5 ? '#2c3944' : '#42525f';
    }
    g.fillRect(x, y, 20, 20);
    g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x, y, 20, 4);
  }
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 474, 256, 38);
  return { map: mkTex(c), emissive: mkTex(ce) };
}

// ---------- world construction ----------
export const colliders = [];
export const SUN_DIR = new THREE.Vector3(-0.52, 0.66, 0.34).normalize();
let clouds = null;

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
  const cRock = new THREE.Color('#7e7a73'), cSnow = new THREE.Color('#d5dbdd');
  const nrm = tg.attributes.normal, tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i);
    const moist = fbm(x * 0.004 + 9, z * 0.004 - 4);
    tmp.copy(cGrassA).lerp(cGrassB, moist);
    if (fbm(x * 0.002 - 3, z * 0.002 + 6) > 0.62) tmp.lerp(cDry, 0.55);
    tmp.lerp(cSand, sstep(1.6, 0.3, y) * sstep(720, 960, z)); // beaches only on the south shore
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
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(620, 620), new THREE.MeshStandardMaterial({ map: cityGroundTexture(), roughness: 0.97 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = 0.03; ground.receiveShadow = true;
  scene.add(ground);

  const facades = FACADE_BASES.map((b, i) => facadeTexture(b, 1234 + i * 777));
  const facadeMats = [];
  const topMat = new THREE.MeshStandardMaterial({ color: '#4c4f52', roughness: 1 });
  let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
    const cx = -253 + i * 46, cz = -253 + j * 46;
    if (Math.abs(cx) < 30 && Math.abs(cz) < 30) continue; // spawn plaza
    if (rnd() < 0.08) continue; // vacant block
    const w = 20 + rnd() * 14, d = 20 + rnd() * 14;
    const centreBoost = 1 - Math.hypot(cx, cz) / 460;
    const h = 9 + Math.pow(rnd(), 1.8) * 58 * (0.45 + centreBoost);
    const f = facades[(rnd() * facades.length) | 0];
    const side = new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 });
    facadeMats.push(side);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, side, topMat, topMat, side, side]);
    b.position.set(cx + (rnd() - 0.5) * 4, h / 2, cz + (rnd() - 0.5) * 4);
    b.castShadow = true; b.receiveShadow = true;
    scene.add(b);
    colliders.push({ x0: b.position.x - w / 2, x1: b.position.x + w / 2, z0: b.position.z - d / 2, z1: b.position.z + d / 2 });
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

  // trees + rocks (instanced)
  const NT = 6000;
  const trunkG = new THREE.CylinderGeometry(0.16, 0.3, 2.8, 6); trunkG.translate(0, 1.4, 0);
  const canG = new THREE.IcosahedronGeometry(2.3, 1); canG.translate(0, 4.4, 0); canG.scale(1, 1.25, 1);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: '#5a4530', roughness: 1 }), NT);
  const canopies = new THREE.InstancedMesh(canG, new THREE.MeshStandardMaterial({ roughness: 1 }), NT);
  const cTmp = new THREE.Color();
  let placed = 0, guard = 0;
  while (placed < NT && guard++ < NT * 6) {
    const x = (rnd() - 0.5) * 2900, z = (rnd() - 0.5) * 2900;
    if (Math.abs(x) < 335 && Math.abs(z) < 335) continue;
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
  trunks.count = canopies.count = placed;
  canopies.castShadow = true;
  scene.add(trunks, canopies);

  const NR = 700;
  const rockG = new THREE.DodecahedronGeometry(1, 0);
  const rocks = new THREE.InstancedMesh(rockG, new THREE.MeshStandardMaterial({ color: '#7e7a73', roughness: 1, flatShading: true }), NR);
  let rp = 0; guard = 0;
  while (rp < NR && guard++ < NR * 8) {
    const x = (rnd() - 0.5) * 2900, z = (rnd() - 0.5) * 2900;
    if (Math.abs(x) < 335 && Math.abs(z) < 335) continue;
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
  return { skyUniforms, lampHeadMat, facadeMats, starMat, cloudMats };
}

export function updateWorld(dt) {
  if (!clouds) return;
  for (const c of clouds.children) { c.position.x += dt * 3.2; if (c.position.x > 1600) c.position.x = -1600; }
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
export const CITY_RECT = 300;
