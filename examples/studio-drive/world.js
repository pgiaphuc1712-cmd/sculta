// Studio Drive — open world: heightfield terrain, road network (with terrain
// carving), city blocks with colliders, instanced nature, sky/sea/clouds.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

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
// street trees: deterministic sidewalk positions shared by the ground texture (tree pits) and buildWorld
function streetTreePts() {
  const pts = [];
  const nearIsect = (v) => { const m = (((v + 460) % 46) + 46) % 46; return m < 8.8 || m > 37.2; };
  for (let k = 0; k <= 20; k++) {
    const c = -460 + k * 46;
    const avenue = (c === 0);
    for (let t = -449; t <= 449; t += 11.5) {
      if (nearIsect(t)) continue;
      if (Math.abs(c) < 30 && Math.abs(t) < 30) continue;
      const ph = Math.floor((t + 449) / 11.5);
      if (avenue) { pts.push([c - 6.3, t], [c + 6.3, t + 5.75]); }
      else if ((ph + k) % 2 === 0) pts.push([c + (k % 2 ? 6.25 : -6.25), t]);
    }
    for (let t = -449; t <= 449; t += 11.5) {
      if (nearIsect(t)) continue;
      if (Math.abs(t) < 30 && Math.abs(c) < 30) continue;
      const ph = Math.floor((t + 449) / 11.5);
      if (avenue) { pts.push([t, c - 6.3], [t + 5.75, c + 6.3]); }
      else if ((ph + k) % 2 === 0) pts.push([t, c + (k % 2 ? 6.25 : -6.25)]);
    }
  }
  return pts;
}
function cityGroundTexture() {
  // 940 m across 4096 px: streets every 46 m, street width 10 m, sidewalks with slab joints, worn markings
  const S = 4096;
  return canvasTex(S, S, (g) => {
    const pxm = S / 940;
    const X = (wx) => (wx + 470) * pxm;
    let ls = 777; const lrnd = () => (ls = (ls * 16807) % 2147483647) / 2147483647;
    const treePts = streetTreePts();
    g.fillStyle = '#4e5257'; g.fillRect(0, 0, S, S);
    // sidewalk/kerb bands (14 m centred on each street)
    g.fillStyle = '#84898f';
    for (let k = 0; k <= 20; k++) { const px = X(-460 + k * 46); g.fillRect(px - 7 * pxm, 0, 14 * pxm, S); g.fillRect(0, px - 7 * pxm, S, 14 * pxm); }
    // sidewalk slab joints (every 2 m along the band) + kerb edge highlight
    g.strokeStyle = 'rgba(30,32,36,0.20)'; g.lineWidth = 1.2;
    for (let k = 0; k <= 20; k++) {
      const px = X(-460 + k * 46);
      g.beginPath();
      for (let t = -460; t <= 460; t += 2) { g.moveTo(px - 7 * pxm, X(t)); g.lineTo(px - 5 * pxm, X(t)); g.moveTo(px + 5 * pxm, X(t)); g.lineTo(px + 7 * pxm, X(t)); }
      g.stroke();
      g.beginPath();
      for (let t = -460; t <= 460; t += 2) { g.moveTo(X(t), px - 7 * pxm); g.lineTo(X(t), px - 5 * pxm); g.moveTo(X(t), px + 5 * pxm); g.lineTo(X(t), px + 7 * pxm); }
      g.stroke();
      g.strokeStyle = 'rgba(222,226,230,0.35)';
      g.beginPath(); g.moveTo(px - 5 * pxm, 0); g.lineTo(px - 5 * pxm, S); g.moveTo(px + 5 * pxm, 0); g.lineTo(px + 5 * pxm, S); g.stroke();
      g.strokeStyle = 'rgba(30,32,36,0.20)';
    }
    // block pavements with slab grid
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
      const cx = -437 + i * 46, cz = -437 + j * 46;
      const tint = lrnd();
      g.fillStyle = tint < 0.5 ? '#7d8287' : (tint < 0.8 ? '#787d82' : '#83878b');
      g.fillRect(X(cx - 16), X(cz - 16), 32 * pxm, 32 * pxm);
      g.strokeStyle = 'rgba(40,42,46,0.16)'; g.lineWidth = 1;
      g.beginPath();
      for (let t = -16; t <= 16; t += 2) { g.moveTo(X(cx + t), X(cz - 16)); g.lineTo(X(cx + t), X(cz + 16)); g.moveTo(X(cx - 16), X(cz + t)); g.lineTo(X(cx + 16), X(cz + t)); }
      g.stroke();
    }
    // tree pits
    g.fillStyle = '#38332b';
    for (const [tx, tz] of treePts) g.fillRect(X(tx - 0.75), X(tz - 0.75), 1.5 * pxm, 1.5 * pxm);
    g.strokeStyle = 'rgba(205,210,215,0.5)'; g.lineWidth = 1.4;
    g.beginPath();
    for (const [tx, tz] of treePts) g.rect(X(tx - 0.75), X(tz - 0.75), 1.5 * pxm, 1.5 * pxm);
    g.stroke();
    // asphalt streets
    g.fillStyle = '#2f3338';
    for (let k = 0; k <= 20; k++) { const px = X(-460 + k * 46); g.fillRect(px - 5 * pxm, 0, 10 * pxm, S); g.fillRect(0, px - 5 * pxm, S, 10 * pxm); }
    // asphalt patching + cracks
    for (let i = 0; i < 900; i++) {
      const vert = lrnd() < 0.5, c = -460 + ((lrnd() * 21) | 0) * 46, t = -460 + lrnd() * 920;
      g.fillStyle = lrnd() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.10)';
      const w0 = (2 + lrnd() * 6) * pxm, l0 = (3 + lrnd() * 12) * pxm;
      if (vert) g.fillRect(X(c) - w0 / 2, X(t), w0, l0); else g.fillRect(X(t), X(c) - w0 / 2, l0, w0);
    }
    g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1.1;
    for (let i = 0; i < 260; i++) {
      let x = -460 + lrnd() * 920, z = -460 + lrnd() * 920;
      g.beginPath(); g.moveTo(X(x), X(z));
      for (let s2 = 0; s2 < 4; s2++) { x += (lrnd() - 0.5) * 7; z += (lrnd() - 0.5) * 7; g.lineTo(X(x), X(z)); }
      g.stroke();
    }
    // manholes
    for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) {
      const wx = -460 + a * 46, wz = -460 + b * 46;
      for (const [ox, oz] of [[2.6, 2.6], [-2.6, -2.6]]) {
        g.fillStyle = '#23262a'; g.beginPath(); g.arc(X(wx + ox), X(wz + oz), 0.42 * pxm, 0, 7); g.fill();
        g.strokeStyle = 'rgba(160,166,172,0.55)'; g.lineWidth = 1.2; g.stroke();
      }
    }
    // double yellow (worn) + white lane dashes
    for (let k = 0; k <= 20; k++) {
      const px = X(-460 + k * 46);
      g.fillStyle = 'rgba(196,162,60,0.78)';
      for (let t = -460; t < 460; t += 6) {
        if (lrnd() < 0.12) continue;
        g.fillRect(px - 0.5 * pxm, X(t), 0.16 * pxm, 6 * pxm); g.fillRect(px + 0.34 * pxm, X(t), 0.16 * pxm, 6 * pxm);
        g.fillRect(X(t), px - 0.5 * pxm, 6 * pxm, 0.16 * pxm); g.fillRect(X(t), px + 0.34 * pxm, 6 * pxm, 0.16 * pxm);
      }
      g.fillStyle = 'rgba(232,235,238,0.5)';
      for (let t = -458; t < 458; t += 7) {
        if (lrnd() < 0.15) continue;
        const m = ((t + 460) % 46 + 46) % 46;
        if (m < 9 || m > 37) continue;
        g.fillRect(px - 2.55 * pxm, X(t), 0.14 * pxm, 3 * pxm); g.fillRect(px + 2.45 * pxm, X(t), 0.14 * pxm, 3 * pxm);
        g.fillRect(X(t), px - 2.55 * pxm, 3 * pxm, 0.14 * pxm); g.fillRect(X(t), px + 2.45 * pxm, 3 * pxm, 0.14 * pxm);
      }
    }
    // plaza radial paving
    const pcx = X(0), pcz = X(0);
    for (let r2 = 25; r2 > 8.5; r2 -= 2.6) {
      g.fillStyle = ((r2 / 2.6) | 0) % 2 ? '#7e848a' : '#757b81';
      g.beginPath(); g.arc(pcx, pcz, r2 * pxm, 0, 7); g.fill();
    }
    g.fillStyle = '#6d7278'; g.beginPath(); g.arc(pcx, pcz, 8.5 * pxm, 0, 7); g.fill();
    g.strokeStyle = 'rgba(40,42,46,0.28)'; g.lineWidth = 1.2;
    g.beginPath();
    for (let a2 = 0; a2 < 24; a2++) { const th = a2 * Math.PI / 12; g.moveTo(pcx + Math.cos(th) * 8.5 * pxm, pcz + Math.sin(th) * 8.5 * pxm); g.lineTo(pcx + Math.cos(th) * 25 * pxm, pcz + Math.sin(th) * 25 * pxm); }
    g.stroke();
    g.strokeStyle = '#a8adb2'; g.lineWidth = 0.5 * pxm;
    g.beginPath(); g.arc(pcx, pcz, 25 * pxm, 0, 7); g.stroke();
    g.beginPath(); g.arc(pcx, pcz, 8.5 * pxm, 0, 7); g.stroke();
    // zebra crosswalks (worn) + stop lines
    for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) {
      const wx = -460 + a * 46, wz = -460 + b * 46;
      if (Math.abs(wx) < 24 && Math.abs(wz) < 24) continue;
      const ix = X(wx), iz = X(wz);
      for (let px0 = ix - 5 * pxm + 0.4 * pxm; px0 < ix + 5 * pxm - 0.6 * pxm; px0 += 1.35 * pxm) {
        g.fillStyle = `rgba(235,238,240,${0.45 + lrnd() * 0.3})`;
        g.fillRect(px0, iz - 7.4 * pxm, 0.75 * pxm, 2.4 * pxm);
        g.fillRect(px0, iz + 5 * pxm, 0.75 * pxm, 2.4 * pxm);
      }
      for (let pz0 = iz - 5 * pxm + 0.4 * pxm; pz0 < iz + 5 * pxm - 0.6 * pxm; pz0 += 1.35 * pxm) {
        g.fillStyle = `rgba(235,238,240,${0.45 + lrnd() * 0.3})`;
        g.fillRect(ix - 7.4 * pxm, pz0, 2.4 * pxm, 0.75 * pxm);
        g.fillRect(ix + 5 * pxm, pz0, 2.4 * pxm, 0.75 * pxm);
      }
      g.fillStyle = 'rgba(235,238,240,0.55)';
      const sw2 = 5 * pxm;
      g.fillRect(ix + 5 * pxm + 1 * pxm, iz - sw2, 0.35 * pxm, sw2); g.fillRect(ix - 5 * pxm - 1.35 * pxm, iz, 0.35 * pxm, sw2);
      g.fillRect(ix - sw2, iz + 5 * pxm + 1 * pxm, sw2, 0.35 * pxm); g.fillRect(ix, iz - 5 * pxm - 1.35 * pxm, sw2, 0.35 * pxm);
    }
    // grime speckle
    for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(0,0,0,${lrnd() * 0.09})`; g.fillRect(lrnd() * S, lrnd() * S, 3.5, 3.5); }
    for (let i = 0; i < 10000; i++) { g.fillStyle = `rgba(255,255,255,${lrnd() * 0.05})`; g.fillRect(lrnd() * S, lrnd() * S, 3, 3); }
  });
}
const FACADE_TW = 16, FACADE_TH = 16; // metres per facade tile — windows stay real-world sized via UV scaling
const FACADE_STYLES = [
  { name: 'glass', bases: ['#66788a', '#55626e', '#71808c'], rough: 0.24, metal: 0.2 },
  { name: 'stone', bases: ['#a79d8e', '#9c9284', '#b2a998'], rough: 0.92 },
  { name: 'brick', bases: ['#8a5a44', '#7e5040', '#94624c'], rough: 0.96 },
  { name: 'panel', bases: ['#9aa0a2', '#8b9093', '#a6a196'], rough: 0.9 },
];
function mkTex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function facadeStyleTexture(style, base, seed) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const ce = document.createElement('canvas'); ce.width = 512; ce.height = 512;
  const ge = ce.getContext('2d'); ge.fillStyle = '#000'; ge.fillRect(0, 0, 512, 512);
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const name = style.name;
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  if (name === 'stone') {
    for (let y = 0; y < 512; y += 42) {
      const off = ((y / 42) | 0) % 2 ? 64 : 0;
      for (let x = -64; x < 512; x += 128) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rnd() * 0.06})`;
        g.fillRect(x + off, y, 128, 42);
      }
    }
    g.strokeStyle = 'rgba(52,48,42,0.35)'; g.lineWidth = 2;
    g.beginPath();
    for (let y = 0; y <= 512; y += 42) { g.moveTo(0, y); g.lineTo(512, y); }
    for (let r2 = 0; r2 < 13; r2++) { const y = r2 * 42, off = r2 % 2 ? 64 : 0; for (let x = off; x <= 512; x += 128) { g.moveTo(x, y); g.lineTo(x, y + 42); } }
    g.stroke();
  } else if (name === 'brick') {
    g.strokeStyle = 'rgba(226,208,190,0.30)'; g.lineWidth = 1.4; g.beginPath();
    for (let y = 0; y <= 512; y += 10) { g.moveTo(0, y); g.lineTo(512, y); }
    for (let r2 = 0; r2 < 52; r2++) { const y = r2 * 10, off = r2 % 2 ? 17 : 0; for (let x = off; x <= 512; x += 34) { g.moveTo(x, y); g.lineTo(x, y + 10); } }
    g.stroke();
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,220,200' : '30,12,6'},${rnd() * 0.10})`; g.fillRect(rnd() * 512, rnd() * 512, 3, 2); }
  } else if (name === 'panel') {
    g.strokeStyle = 'rgba(38,40,44,0.42)'; g.lineWidth = 2.4; g.beginPath();
    for (let x = 0; x <= 512; x += 128) { g.moveTo(x, 0); g.lineTo(x, 512); }
    for (let y = 0; y <= 512; y += 170) { g.moveTo(0, y); g.lineTo(512, y); }
    g.stroke();
    g.fillStyle = 'rgba(40,42,46,0.35)';
    for (let x = 64; x < 512; x += 128) for (let y = 85; y < 512; y += 170) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(60,62,66,${rnd() * 0.08})`; g.fillRect(rnd() * 512, rnd() * 512, 4, 3); }
  } else { // glass curtain wall
    g.fillStyle = '#232f3a'; g.fillRect(0, 0, 512, 512);
  }
  const cols = 8, rows = 5; // 2 m bays, 3.2 m floors over the 16 m tile
  const cw = 512 / cols, fh = 512 / rows;
  for (let r2 = 0; r2 < rows; r2++) for (let c2 = 0; c2 < cols; c2++) {
    const big = name === 'glass';
    const mx = big ? 3 : 15, my = big ? 10 : 15;
    const ww = cw - mx * 2, wh = fh - my * 2 - 6;
    const x = c2 * cw + mx, y = r2 * fh + my;
    const litP = rnd() < (name === 'glass' ? 0.26 : 0.22);
    const warm = rnd() < 0.75;
    if (!big) { g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(x - 3, y + wh + 4, ww + 6, 5); g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x - 3, y - 6, ww + 6, 4); }
    g.fillStyle = name === 'glass' ? '#39434c' : '#2e2a26';
    g.fillRect(x - 3, y - 3, ww + 6, wh + 6);
    const gr = g.createLinearGradient(x, y, x, y + wh);
    if (litP) { gr.addColorStop(0, warm ? '#c9ab7d' : '#a9bdd2'); gr.addColorStop(1, warm ? '#a3804f' : '#74879e'); }
    else if (name === 'glass') { const tone = 0.75 + rnd() * 0.5; gr.addColorStop(0, `rgb(${(74 * tone) | 0},${(96 * tone) | 0},${(112 * tone) | 0})`); gr.addColorStop(1, `rgb(${(38 * tone) | 0},${(52 * tone) | 0},${(64 * tone) | 0})`); }
    else { gr.addColorStop(0, '#54626c'); gr.addColorStop(1, '#333d45'); }
    g.fillStyle = gr; g.fillRect(x, y, ww, wh);
    const roll = rnd();
    if (!litP && roll < 0.35) { g.fillStyle = 'rgba(190,215,235,0.20)'; g.fillRect(x + ww * 0.12, y, ww * 0.3, wh); }
    else if (roll < 0.3) { g.fillStyle = 'rgba(240,238,230,0.55)'; for (let yy = y + 3; yy < y + wh * 0.6; yy += 5) g.fillRect(x + 2, yy, ww - 4, 2); }
    else if (roll < 0.5) { g.fillStyle = 'rgba(235,230,218,0.42)'; g.fillRect(x, y + wh * 0.55, ww, wh * 0.45); }
    g.fillStyle = 'rgba(20,22,26,0.65)';
    g.fillRect(x + ww / 2 - 1.5, y, 3, wh);
    if (big) g.fillRect(x, y + wh * 0.42, ww, 3);
    if (litP) { ge.fillStyle = warm ? '#ffc978' : '#bcd6ff'; ge.fillRect(x, y, ww, wh); if (roll < 0.4) { ge.fillStyle = 'rgba(0,0,0,0.45)'; ge.fillRect(x, y, ww, wh * 0.4); } }
  }
  if (name === 'glass') {
    g.fillStyle = 'rgba(150,168,182,0.5)';
    for (let x = 0; x <= 512; x += 64) g.fillRect(x - 2, 0, 5, 512);
    g.fillStyle = 'rgba(12,16,20,0.55)';
    for (let y = 0; y <= 512; y += fh) g.fillRect(0, y - 3, 512, 6);
  }
  for (let i = 0; i < 26; i++) { const x0 = rnd() * 512; g.fillStyle = `rgba(30,28,24,${0.04 + rnd() * 0.06})`; g.fillRect(x0, rnd() * 200, 3 + rnd() * 9, 150 + rnd() * 300); }
  { const ao = g.createLinearGradient(0, 512, 0, 396); ao.addColorStop(0, 'rgba(24,22,18,0.20)'); ao.addColorStop(1, 'rgba(24,22,18,0)'); g.fillStyle = ao; g.fillRect(0, 396, 512, 116); }
  const map = mkTex(c), emis = mkTex(ce);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; emis.wrapS = emis.wrapT = THREE.RepeatWrapping;
  return { map, emissive: emis };
}
// ---------- world construction ----------
export const colliders = [];
export const SUN_DIR = new THREE.Vector3(-0.52, 0.66, 0.34).normalize();
let clouds = null;
let fallsTex = null, fallsMist = null, beamRef = null, peopleDyn = null;
let tlMats = null, fountainTex = null, plazaArt = null;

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
  { // fine grain overlay so streets/sidewalks stay crisp up close (edge-faded via alphaMap)
    const detailTexC = canvasTex(512, 512, (g) => {
      g.clearRect(0, 0, 512, 512);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = Math.random() < 0.6 ? `rgba(18,19,22,${0.05 + Math.random() * 0.16})` : `rgba(225,228,232,${0.04 + Math.random() * 0.10})`;
        g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
      }
      g.strokeStyle = 'rgba(20,21,24,0.20)'; g.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        let x = Math.random() * 512, y = Math.random() * 512;
        g.beginPath(); g.moveTo(x, y);
        for (let s2 = 0; s2 < 4; s2++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; g.lineTo(x, y); }
        g.stroke();
      }
    });
    detailTexC.wrapS = detailTexC.wrapT = THREE.RepeatWrapping; detailTexC.repeat.set(220, 220);
    const fadeTex = canvasTex(256, 256, (g) => {
      const gr = g.createRadialGradient(128, 128, 88, 128, 128, 182);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#000000');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    });
    const detail = new THREE.Mesh(new THREE.PlaneGeometry(940, 940), new THREE.MeshBasicMaterial({ map: detailTexC, alphaMap: fadeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    detail.rotation.x = -Math.PI / 2; detail.position.y = 0.045; detail.renderOrder = 2;
    scene.add(detail);
  }

  // ---------- city rebuild: merged-geometry buildings, districts, streetscape ----------
  let seed = 4242; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1);
  const facadeMats = [];
  const styleMats = FACADE_STYLES.map((st, si) => st.bases.map((b, vi) => {
    const t = facadeStyleTexture(st, b, 9100 + si * 517 + vi * 733);
    const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: st.rough, metalness: st.metal || 0, envMapIntensity: st.name === 'glass' ? 1.6 : 0.5 });
    facadeMats.push(m); return m;
  }));
  const pickStyleMat = (si) => styleMats[si][(rnd() * 3) | 0];
  const trimMat = new THREE.MeshStandardMaterial({ color: '#b7b1a5', roughness: 0.8 });
  const plinthMat = new THREE.MeshStandardMaterial({ color: '#686d72', roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#424549', roughness: 1 });
  const metalMat = new THREE.MeshStandardMaterial({ color: '#33373c', roughness: 0.5, metalness: 0.65 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6e5136', roughness: 0.9 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.85 });
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#2f4a26', roughness: 1 });
  const gravelMat = new THREE.MeshStandardMaterial({ color: '#a79b84', roughness: 1 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: '#5a0f0f', emissive: '#ff2a1e', emissiveIntensity: 0 });
  const storeTex = canvasTex(512, 128, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#3d4a54'); gr.addColorStop(0.75, '#2c363e'); gr.addColorStop(1, '#20262c');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 128);
    g.fillStyle = 'rgba(190,215,235,0.13)'; g.fillRect(30, 8, 90, 60);
    g.fillStyle = '#161b20'; g.fillRect(0, 104, 512, 24);
  });
  const storeGlow = canvasTex(512, 128, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 128);
    const gr = g.createLinearGradient(0, 18, 0, 104);
    gr.addColorStop(0, '#8a5a28'); gr.addColorStop(0.55, '#c98a3e'); gr.addColorStop(1, '#7a4e22');
    g.fillStyle = gr; g.fillRect(10, 18, 492, 86);
    g.fillStyle = 'rgba(60,32,10,0.55)';
    g.fillRect(10, 52, 492, 7); g.fillRect(10, 78, 492, 7);
    g.fillStyle = '#ffd9a0';
    for (let x = 42; x < 512; x += 74) { g.beginPath(); g.arc(x, 26, 4, 0, 7); g.fill(); }
    g.fillStyle = '#000';
    for (let x = 84; x < 512; x += 86) g.fillRect(x - 4, 14, 8, 94);
    g.fillRect(0, 0, 512, 12); g.fillRect(0, 104, 512, 24);
  });
  const storeMat = new THREE.MeshStandardMaterial({ map: storeTex, emissiveMap: storeGlow, emissive: '#ffb45e', emissiveIntensity: 0, roughness: 0.16, metalness: 0.2, envMapIntensity: 1.5 });
  facadeMats.push(storeMat);
  const shelterGlassMat = new THREE.MeshStandardMaterial({ color: '#a8c8da', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32, envMapIntensity: 1.4 });
  const artMat = new THREE.MeshStandardMaterial({ color: '#ccd2da', metalness: 0.95, roughness: 0.22, envMapIntensity: 1.6 });
  const grassTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#557c3e'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'; g.fillRect(i * 32, 0, 32, 256); }
    for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${(40 + Math.random() * 60) | 0},${(90 + Math.random() * 70) | 0},40,${Math.random() * 0.25})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  });
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping; grassTex.repeat.set(3, 3);
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });
  const waterMat = new THREE.MeshStandardMaterial({ color: '#2f6f8e', roughness: 0.12, metalness: 0.05 });
  const roofBoxMat = new THREE.MeshStandardMaterial({ color: '#6a6e73', roughness: 0.9 });
  const neonMats = [], streakMats = [];
  function cityNeonMat(text, col, vertical = false) {
    const W2 = vertical ? 160 : 512, H2 = vertical ? 1024 : 128;
    const tex = canvasTex(W2, H2, (g) => {
      g.clearRect(0, 0, W2, H2);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.translate(W2 / 2, H2 / 2);
      if (vertical) g.rotate(Math.PI / 2);
      let fs = vertical ? 84 : 64;
      g.font = '700 ' + fs + 'px Arial, sans-serif';
      while (g.measureText(text).width > (vertical ? 950 : 480) && fs > 20) { fs -= 4; g.font = '700 ' + fs + 'px Arial, sans-serif'; }
      g.shadowColor = col; g.shadowBlur = 26; g.fillStyle = col;
      g.fillText(text, 0, 0); g.fillText(text, 0, 0);
      g.lineWidth = 4; g.strokeStyle = col; g.strokeText(text, 0, 0);
      g.shadowBlur = 6; g.fillStyle = '#ffffff'; g.fillText(text, 0, 0);
    });
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    neonMats.push(m);
    return m;
  }
  const crownMat = new THREE.MeshBasicMaterial({ color: '#ffdfae' });
  neonMats.push(crownMat);
  const awningMats = [['#7a3b34', '#e8ddc8'], ['#2f5d50', '#e8e2cc'], ['#33526e', '#cfd8de']].map(([c1, c2]) => {
    const tx = canvasTex(128, 64, (g) => {
      for (let x = 0; x < 128; x += 16) { g.fillStyle = (x / 16) % 2 ? c1 : c2; g.fillRect(x, 0, 16, 64); }
      const gr = g.createLinearGradient(0, 0, 0, 64);
      gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
    });
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(3, 1);
    return new THREE.MeshStandardMaterial({ map: tx, roughness: 0.9 });
  });
  function signTexture(text, bg = '#1d232a', fg = '#f3e5bd') {
    return canvasTex(512, 128, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
      g.strokeStyle = fg; g.globalAlpha = 0.85; g.lineWidth = 4; g.strokeRect(10, 10, 492, 108); g.globalAlpha = 1;
      let fs = 52; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '700 ' + fs + 'px Georgia, serif';
      while (g.measureText(text).width > 452 && fs > 18) { fs -= 3; g.font = '700 ' + fs + 'px Georgia, serif'; }
      g.fillStyle = fg; g.fillText(text, 256, 66);
    });
  }
  const SHOP_NAMES = ['CAFÉ LUMIÈRE', 'RAMEN-YA', 'BOOKS & CO', 'FLORIST', 'BAKERY NO.9', 'VINYL RECORDS', 'OPTICA', 'PIZZERIA', 'PHARMACIE', 'DELI MARKET', 'SUSHI KAI', 'ATELIER 9', 'HOTEL ASTOR', 'BAR NEON', 'TABAC', 'FLEURS'];
  const signMats = SHOP_NAMES.map(n => { const tx = signTexture(n); const m = new THREE.MeshStandardMaterial({ map: tx, emissiveMap: tx, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.55 }); facadeMats.push(m); return m; });
  const busSignMat = (() => { const tx = signTexture('BUS', '#2456a8', '#ffffff'); const m = new THREE.MeshStandardMaterial({ map: tx, emissiveMap: tx, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 }); facadeMats.push(m); return m; })();
  const NEON_NAMES = [['HOTEL', '#ff5a7a'], ['BAR', '#5ab0ff'], ['RAMEN', '#ffb03a'], ['CLUB NEON', '#c07aff'], ['24H', '#4fe3c0'], ['JAZZ', '#ff8a5a'], ['KARAOKE', '#7aff6a'], ['NOODLE', '#ff5a7a']];
  const neonBladeMats = NEON_NAMES.map(([n, c]) => cityNeonMat(n, c, true));
  const streakTexC = canvasTex(64, 256, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
    const gr2 = g.createLinearGradient(0, 0, 64, 0);
    gr2.addColorStop(0, 'rgba(0,0,0,1)'); gr2.addColorStop(0.25, 'rgba(0,0,0,0)'); gr2.addColorStop(0.75, 'rgba(0,0,0,0)'); gr2.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr2; g.fillRect(0, 0, 64, 256);
  });
  const shopStreakMats = ['#ff9e4f', '#ff5a7a', '#5ab0ff'].map(col => {
    const m = new THREE.MeshBasicMaterial({ map: streakTexC, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    streakMats.push(m); return m;
  });

  // merged-geometry buckets, one mesh per material for the whole city
  const buckets = new Map();
  const B = (mat) => { let a = buckets.get(mat); if (!a) { a = []; buckets.set(mat, a); } return a; };
  function scaleBoxUV(g, w, h, d, ou, ov) {
    const uv = g.attributes.uv;
    const FW = [d, d, w, w, w, w], FH = [h, h, d, d, h, h];
    for (let i = 0; i < uv.count; i++) {
      const f = (i / 4) | 0;
      uv.setXY(i, uv.getX(i) * FW[f] / FACADE_TW + ou, uv.getY(i) * FH[f] / FACADE_TH + ov);
    }
    uv.needsUpdate = true;
  }
  function putBox(mat, w, h, d, x, y, z, ry = 0, rx = 0, uv = false, ou = 0, ov = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (uv) scaleBoxUV(g, w, h, d, ou, ov);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    B(mat).push(g);
  }
  function putCyl(mat, rt, rb, h, seg, x, y, z, rx = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rz) g.rotateZ(rz);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    B(mat).push(g);
  }
  function putCone(mat, r, h, seg, x, y, z) {
    const g = new THREE.ConeGeometry(r, h, seg);
    g.translate(x, y, z);
    B(mat).push(g);
  }
  function putPlane(mat, w, h, x, y, z, ry = 0, flat = false) {
    const g = new THREE.PlaneGeometry(w, h);
    if (flat) { g.rotateX(-Math.PI / 2); if (ry) g.rotateY(ry); }
    else if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    B(mat).push(g);
  }
  function putDisc(mat, r, seg, x, y, z) {
    const g = new THREE.CircleGeometry(r, seg);
    g.rotateX(-Math.PI / 2);
    g.translate(x, y, z);
    B(mat).push(g);
  }

  const FACES = { pz: { dx: 0, dz: 1, ry: 0 }, nz: { dx: 0, dz: -1, ry: Math.PI }, px: { dx: 1, dz: 0, ry: Math.PI / 2 }, nx: { dx: -1, dz: 0, ry: -Math.PI / 2 } };
  const roofBoxes = [], antennas = [], beacons = [], bushes = [], benches = [], parkTrees = [];
  const planterSpots = [], binPts = [], hydrantPts = [], newsPts = [];
  const lampPts = [];

  function neonBlade(bx, bz, bw, bd, face) {
    const F = FACES[face];
    const L = F.dx ? bd : bw;
    const along = (rnd() - 0.5) * (L * 0.5);
    const cxp = bx + F.dx * (bw / 2) + (F.dx ? 0 : along);
    const czp = bz + F.dz * (bd / 2) + (F.dz ? 0 : along);
    const mat = neonBladeMats[(rnd() * neonBladeMats.length) | 0];
    const by = 5.6 + rnd() * 2.4;
    const ox = cxp + F.dx * 0.85, oz = czp + F.dz * 0.85;
    putBox(metalMat, 0.16, 4.8, 1.15, ox, by, oz, F.ry);
    putBox(metalMat, 0.12, 0.12, 1.0, cxp + F.dx * 0.45, by + 2.1, czp + F.dz * 0.45, F.ry);
    const tx2 = -F.dz, tz2 = F.dx;
    const sry = F.ry + Math.PI / 2;
    putPlane(mat, 1.05, 4.6, ox + tx2 * 0.1, by, oz + tz2 * 0.1, sry);
    putPlane(mat, 1.05, 4.6, ox - tx2 * 0.1, by, oz - tz2 * 0.1, sry);
  }
  function addShopfront(bx, bz, bw, bd, face) {
    const F = FACES[face];
    const L = F.dx ? bd : bw;
    const cxp = bx + F.dx * (bw / 2), czp = bz + F.dz * (bd / 2);
    const glassLen = Math.max(3, L * 0.86 - 1.2);
    putBox(storeMat, glassLen, 2.5, 0.16, cxp + F.dx * 0.3, 1.5, czp + F.dz * 0.3, F.ry);
    const nPier = Math.max(2, Math.round(glassLen / 3.2));
    for (let i = 0; i <= nPier; i++) {
      const t = -glassLen / 2 + (glassLen * i) / nPier;
      putBox(trimMat, 0.34, 2.7, 0.3, cxp + F.dx * 0.3 + (F.dx ? 0 : t), 1.55, czp + F.dz * 0.3 + (F.dz ? 0 : t), F.ry);
    }
    const sm = signMats[(rnd() * signMats.length) | 0];
    putBox(metalMat, glassLen + 0.5, 0.95, 0.14, cxp + F.dx * 0.32, 3.25, czp + F.dz * 0.32, F.ry);
    putPlane(sm, glassLen, 0.85, cxp + F.dx * 0.42, 3.25, czp + F.dz * 0.42, F.ry);
    if (rnd() < 0.75) {
      const am = awningMats[(rnd() * awningMats.length) | 0];
      putBox(am, glassLen * 0.92, 0.07, 1.5, cxp + F.dx * 0.95, 2.95, czp + F.dz * 0.95, F.ry, 0.42);
    }
    putBox(metalMat, 2.3, 2.9, 0.22, cxp + F.dx * 0.34, 1.45, czp + F.dz * 0.34, F.ry);
    putBox(storeMat, 1.7, 2.4, 0.1, cxp + F.dx * 0.46, 1.3, czp + F.dz * 0.46, F.ry);
    putBox(trimMat, 3.4, 0.14, 1.35, cxp + F.dx * 0.8, 3.32, czp + F.dz * 0.8, F.ry);
    {
      const sm2 = shopStreakMats[rnd() < 0.72 ? 0 : (rnd() < 0.5 ? 1 : 2)];
      putPlane(sm2, glassLen * 0.72, 10, cxp + F.dx * 5.2, 0.055, czp + F.dz * 5.2, F.ry, true);
    }
    if (rnd() < 0.62) neonBlade(bx, bz, bw, bd, face);
  }
  function addBuilding(bx, bz, bw, bd, bh, opt = {}) {
    const si = opt.style !== undefined ? opt.style : (rnd() * 4) | 0;
    const mat = opt.mat || pickStyleMat(si);
    const ou = rnd() * 3, ov = rnd() * 3;
    const shops = opt.shops || [];
    for (const f of shops) addShopfront(bx, bz, bw, bd, f);
    putBox(plinthMat, bw + 0.5, 3.4, bd + 0.5, bx, 1.7, bz);
    const f1 = bh > 52 ? 0.62 : bh > 24 ? 0.74 : 1;
    const tiers = [{ w: bw, d: bd, h: bh * f1 }];
    if (bh > 24) tiers.push({ w: bw * 0.74, d: bd * 0.74, h: bh * 0.26 });
    if (bh > 52) tiers.push({ w: bw * 0.52, d: bd * 0.52, h: bh * 0.12 });
    let y = 3.0;
    tiers.forEach((t, ti) => {
      putBox(mat, t.w, t.h, t.d, bx, y + t.h / 2, bz, 0, 0, true, ou + ti * 0.37, ov + ti * 0.61);
      if (si !== 0) {
        for (const sx of [-1, 1]) for (const sz of [-1, 1])
          putBox(trimMat, 0.55, t.h, 0.55, bx + sx * (t.w / 2 - 0.18), y + t.h / 2, bz + sz * (t.d / 2 - 0.18));
      }
      putBox(ti === tiers.length - 1 ? trimMat : metalMat, t.w + 0.55, 0.42, t.d + 0.55, bx, y + t.h + 0.12, bz);
      y += t.h;
    });
    const roofY = y + 0.33;
    const topT = tiers[tiers.length - 1];
    putBox(roofMat, Math.max(2, topT.w - 0.5), 0.18, Math.max(2, topT.d - 0.5), bx, roofY + 0.06, bz);
    if (opt.bays && si !== 0) {
      const faces = shops.length ? shops : ['pz', 'px'];
      for (const f of faces) {
        const F = FACES[f]; const L = F.dx ? bd : bw;
        const nB = Math.max(1, Math.round(L / 9));
        const bh2 = Math.min(tiers[0].h * 0.72, bh - 6);
        if (bh2 < 4) continue;
        for (let i = 0; i < nB; i++) {
          const t = nB === 1 ? 0 : -L * 0.3 + (L * 0.6 * i) / (nB - 1);
          const px2 = bx + F.dx * (bw / 2 + 0.32) + (F.dx ? 0 : t);
          const pz2 = bz + F.dz * (bd / 2 + 0.32) + (F.dz ? 0 : t);
          putBox(mat, F.dx ? 0.85 : 3.4, bh2, F.dx ? 3.4 : 0.85, px2, 3.4 + bh2 / 2, pz2, 0, 0, true, ou + 0.5, ov + 0.5);
          putBox(trimMat, F.dx ? 1.2 : 3.9, 0.3, F.dx ? 3.9 : 1.2, px2, 3.4 + bh2 + 0.15, pz2);
        }
      }
    }
    const nBox = bh > 30 ? 2 + (rnd() * 2 | 0) : 1 + (rnd() * 2 | 0);
    for (let i = 0; i < nBox; i++) roofBoxes.push({ x: bx + (rnd() - 0.5) * topT.w * 0.55, y: roofY, z: bz + (rnd() - 0.5) * topT.d * 0.55, sx: 1.6 + rnd() * 3.2, sy: 1.1 + rnd() * 1.7, sz: 1.6 + rnd() * 3.2, r: (rnd() * 0.5 - 0.25) + (rnd() < 0.5 ? 0 : Math.PI / 2) });
    const nVent = 1 + (rnd() * 2 | 0);
    for (let i = 0; i < nVent; i++) {
      const vx = bx + (rnd() - 0.5) * topT.w * 0.7, vz = bz + (rnd() - 0.5) * topT.d * 0.7;
      putCyl(metalMat, 0.32, 0.42, 1.3, 8, vx, roofY + 0.65, vz);
      putCone(metalMat, 0.55, 0.5, 8, vx, roofY + 1.5, vz);
    }
    if (opt.waterTower || (bh < 48 && rnd() < 0.16)) {
      const wx2 = bx + topT.w * 0.28 * (rnd() < 0.5 ? -1 : 1), wz2 = bz + topT.d * 0.28 * (rnd() < 0.5 ? -1 : 1);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) putCyl(metalMat, 0.09, 0.09, 3.4, 5, wx2 + sx * 1.05, roofY + 1.7, wz2 + sz * 1.05);
      putCyl(woodMat, 1.55, 1.7, 2.7, 10, wx2, roofY + 4.7, wz2);
      putCone(metalMat, 1.95, 1.3, 10, wx2, roofY + 6.7, wz2);
    }
    if (roofY > 38 && rnd() < 0.55) {
      const ah = 5 + rnd() * 9;
      antennas.push({ x: bx, y: roofY, z: bz, h: ah });
      beacons.push({ x: bx, y: roofY + ah + 0.3, z: bz });
    }
    const pad = (opt.bays ? 0.55 : 0) + 0.25;
    colliders.push({ x0: bx - bw / 2 - pad, x1: bx + bw / 2 + pad, z0: bz - bd / 2 - pad, z1: bz + bd / 2 + pad });
    return roofY;
  }
  function addPark(cx, cz) {
    putPlane(grassMat, 31.5, 31.5, cx, 0.06, cz, 0, true);
    putPlane(gravelMat, 31.5, 2.8, cx, 0.09, cz, 0, true);
    putPlane(gravelMat, 31.5, 2.8, cx, 0.09, cz, Math.PI / 2, true);
    putDisc(gravelMat, 4.6, 20, cx, 0.1, cz);
    for (const sgn of [-1, 1]) {
      putBox(hedgeMat, 29, 0.65, 0.5, cx, 0.36, cz + sgn * 2.1);
      putBox(hedgeMat, 0.5, 0.65, 29, cx + sgn * 2.1, 0.36, cz);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      putBox(plinthMat, 5.2, 0.35, 2.2, cx + sx * 9, 0.18, cz + sz * 5.5);
      for (let i = 0; i < 7; i++) bushes.push({ x: cx + sx * 9 + (rnd() - 0.5) * 4.4, y: 0.32, z: cz + sz * 5.5 + (rnd() - 0.5) * 1.5, s: 0.3 + rnd() * 0.22, r: rnd() * 6.28, c: rnd(), flower: true });
    }
    const nb = 4 + (rnd() * 3 | 0);
    for (let i = 0; i < nb; i++) { const a = (i / nb) * Math.PI * 2 + rnd() * 0.4; benches.push({ x: cx + Math.cos(a) * 6.4, z: cz + Math.sin(a) * 6.4, r: -a - Math.PI / 2 }); }
    if (rnd() < 0.55) {
      putCyl(stoneMat, 3.4, 3.7, 0.5, 18, cx, 0.25, cz);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; putCyl(metalMat, 0.09, 0.11, 2.9, 6, cx + Math.cos(a) * 2.9, 1.95, cz + Math.sin(a) * 2.9); }
      putCone(woodMat, 3.9, 1.7, 18, cx, 4.2, cz);
      putCyl(metalMat, 0.06, 0.06, 1.0, 6, cx, 5.4, cz);
      colliders.push({ x0: cx - 2.8, x1: cx + 2.8, z0: cz - 2.8, z1: cz + 2.8 });
    } else {
      putBox(stoneMat, 2.2, 1.0, 2.2, cx, 0.5, cz);
      const knot = new THREE.TorusKnotGeometry(1.15, 0.3, 90, 12);
      knot.rotateX(0.4); knot.translate(cx, 2.3, cz);
      B(artMat).push(knot);
      colliders.push({ x0: cx - 1.5, x1: cx + 1.5, z0: cz - 1.5, z1: cz + 1.5 });
    }
    const nt = 4 + (rnd() * 3 | 0);
    for (let i = 0; i < nt; i++) parkTrees.push({ x: cx + (rnd() - 0.5) * 27, z: cz + (rnd() - 0.5) * 27, s: 0.8 + rnd() * 0.6, r: rnd() * 6.28, c: rnd(), c2: rnd() });
    const nsh = 8 + (rnd() * 5 | 0);
    for (let i = 0; i < nsh; i++) bushes.push({ x: cx + (rnd() - 0.5) * 29, y: 0, z: cz + (rnd() - 0.5) * 29, s: 0.7 + rnd() * 1.0, r: rnd() * 6.28, c: rnd() });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lampPts.push([cx + sx * 14.5, cz + sz * 14.5, -sx * 0.7, -sz * 0.7]);
  }
  function clampOff(off, half) { const lim = Math.max(0, 16.2 - half); return Math.max(-lim, Math.min(lim, off)); }
  function buildBlock(cx, cz) {
    const r = Math.hypot(cx, cz);
    const downtown = r < 178, mid = !downtown && r < 322;
    const neonQ = cx > 30 && cz > 30 && r < 345;
    const parkP = downtown ? 0.05 : mid ? 0.11 : 0.19;
    if (rnd() < parkP) { addPark(cx, cz); return; }
    if (rnd() < 0.045) {
      putPlane(gravelMat, 30, 30, cx, 0.055, cz, 0, true);
      for (let i = 0; i < 3; i++) parkTrees.push({ x: cx + (rnd() - 0.5) * 24, z: cz + (rnd() - 0.5) * 24, s: 0.8 + rnd() * 0.7, r: rnd() * 6.28, c: rnd(), c2: rnd() });
      return;
    }
    let style;
    const sr = rnd();
    if (neonQ) style = sr < 0.55 ? 2 : sr < 0.8 ? 1 : 3;
    else if (downtown) style = sr < 0.48 ? 0 : sr < 0.74 ? 1 : 3;
    else if (mid) style = sr < 0.34 ? 1 : sr < 0.68 ? 2 : sr < 0.88 ? 3 : 0;
    else style = sr < 0.5 ? 2 : sr < 0.78 ? 3 : 1;
    const heightFor = (big) => {
      if (neonQ) return 6.5 + rnd() * 9;
      if (downtown) return big ? 42 + rnd() * rnd() * 62 : 26 + rnd() * 42;
      if (mid) return 13 + Math.pow(rnd(), 1.4) * 34;
      return 7 + Math.pow(rnd(), 1.5) * 15;
    };
    const aveFaces = [];
    if (cx === -23) aveFaces.push('px'); else if (cx === 23) aveFaces.push('nx');
    if (cz === -23) aveFaces.push('pz'); else if (cz === 23) aveFaces.push('nz');
    const aveBlock = aveFaces.length > 0;
    const shopsFor = (allowAve) => {
      const f = [];
      if (allowAve) f.push(...aveFaces);
      if (neonQ) f.push('pz', 'px');
      if (downtown && rnd() < 0.55) f.push('pz');
      return [...new Set(f)];
    };
    const layoutR = rnd();
    if (downtown && layoutR < 0.55) {
      const w = 23 + rnd() * 8, d = 23 + rnd() * 8;
      addBuilding(cx + clampOff((rnd() - 0.5) * 3, w / 2), cz + clampOff((rnd() - 0.5) * 3, d / 2), w, d, heightFor(true), { style, shops: shopsFor(true), bays: style !== 0 && rnd() < 0.4 });
    } else if (layoutR < 0.78) {
      const horiz = rnd() < 0.5;
      for (const sgn of [-1, 1]) {
        const along = 22 + rnd() * 7, across = 12 + rnd() * 3;
        const bw = horiz ? along : across, bd = horiz ? across : along;
        addBuilding(cx + (horiz ? clampOff(0, bw / 2) : clampOff(sgn * 9.6, bw / 2)), cz + (horiz ? clampOff(sgn * 9.6, bd / 2) : clampOff(0, bd / 2)), bw, bd, heightFor(false), { style, shops: shopsFor(aveBlock || rnd() < 0.7), bays: style !== 0 && rnd() < 0.45 });
      }
    } else {
      for (const ox of [-8.4, 8.4]) for (const oz of [-8.4, 8.4]) {
        const w = 12 + rnd() * 3.4, d = 12 + rnd() * 3.4;
        if (rnd() < 0.12) continue;
        addBuilding(cx + clampOff(ox + (rnd() - 0.5) * 1.6, w / 2), cz + clampOff(oz + (rnd() - 0.5) * 1.6, d / 2), w, d, heightFor(false) * (0.75 + rnd() * 0.5), { style: rnd() < 0.75 ? style : (rnd() * 4) | 0, shops: shopsFor(aveBlock || rnd() < 0.5), bays: style !== 0 && rnd() < 0.4 });
      }
    }
  }

  // landmark tower: stepped glass tiers, lit crown band, spire
  {
    const lx = 23, lz = -161;
    const mat = styleMats[0][0];
    putBox(plinthMat, 36.5, 3.4, 36.5, lx, 1.7, lz);
    for (const f of ['pz', 'nz', 'px', 'nx']) addShopfront(lx, lz, 36.5, 36.5, f);
    const tiers = [{ w: 35, h: 52 }, { w: 25, h: 30 }, { w: 15, h: 20 }];
    let y = 3.0;
    tiers.forEach((t, ti) => {
      putBox(mat, t.w, t.h, t.w, lx, y + t.h / 2, lz, 0, 0, true, ti * 0.37, ti * 0.61);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) putBox(metalMat, 0.7, t.h, 0.7, lx + sx * (t.w / 2 - 0.2), y + t.h / 2, lz + sz * (t.w / 2 - 0.2));
      putBox(metalMat, t.w + 0.6, 0.5, t.w + 0.6, lx, y + t.h + 0.15, lz);
      y += t.h;
    });
    putBox(crownMat, 15.8, 1.6, 15.8, lx, y + 0.9, lz);
    putCyl(metalMat, 0.28, 0.9, 3.5, 10, lx, y + 3.4, lz);
    putCyl(metalMat, 0.03, 0.22, 11, 8, lx, y + 10.2, lz);
    beacons.push({ x: lx, y: y + 15.9, z: lz });
    roofBoxes.push({ x: lx - 11, y: 55.4, z: lz - 11, sx: 4, sy: 2, sz: 4, r: 0.2 });
    roofBoxes.push({ x: lx + 11, y: 55.4, z: lz + 11, sx: 3.4, sy: 1.6, sz: 3.4, r: -0.3 });
    roofBoxes.push({ x: lx - 8, y: 85.4, z: lz + 8, sx: 3, sy: 1.8, sz: 3, r: 0.5 });
    colliders.push({ x0: lx - 18.3, x1: lx + 18.3, z0: lz - 18.3, z1: lz + 18.3 });
  }

  // plaza: two-tier fountain with falling water, sculpture, benches, planters
  {
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.3, 1.15, 28), stoneMat);
    basin.position.y = 0.57; basin.castShadow = true; basin.receiveShadow = true; scene.add(basin);
    const coping = new THREE.Mesh(new THREE.TorusGeometry(6.9, 0.3, 10, 36), trimMat);
    coping.rotation.x = Math.PI / 2; coping.position.y = 1.18; coping.castShadow = true; scene.add(coping);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(6.1, 6.1, 0.14, 28), waterMat);
    water.position.y = 1.1; scene.add(water);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.65, 3.0, 14), stoneMat);
    pillar.position.y = 2.3; pillar.castShadow = true; scene.add(pillar);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.0, 0.55, 20), trimMat);
    bowl.position.y = 3.85; bowl.castShadow = true; scene.add(bowl);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.6, 14, 10), stoneMat);
    orb.position.y = 4.4; orb.castShadow = true; scene.add(orb);
    fountainTex = canvasTex(128, 128, (g) => {
      g.clearRect(0, 0, 128, 128);
      for (let i = 0; i < 90; i++) {
        const x0 = Math.random() * 128, w0 = 1 + Math.random() * 2.5, y0 = Math.random() * 128, len = 20 + Math.random() * 50;
        const gr = g.createLinearGradient(0, y0, 0, y0 + len);
        gr.addColorStop(0, 'rgba(215,238,255,0)'); gr.addColorStop(0.5, 'rgba(215,238,255,0.8)'); gr.addColorStop(1, 'rgba(215,238,255,0)');
        g.fillStyle = gr; g.fillRect(x0, y0, w0, len);
      }
    });
    fountainTex.wrapS = fountainTex.wrapT = THREE.RepeatWrapping; fountainTex.repeat.set(6, 1.5);
    const sheetMat = new THREE.MeshBasicMaterial({ map: fountainTex, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const sheet = new THREE.Mesh(new THREE.CylinderGeometry(1.72, 2.5, 2.5, 20, 1, true), sheetMat);
    sheet.position.y = 2.35; scene.add(sheet);
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.5, 1.3, 10, 1, true), sheetMat);
    jet.position.y = 4.9; scene.add(jet);
    const foam = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.35, 8, 24), new THREE.MeshBasicMaterial({ color: '#eef6fb', transparent: true, opacity: 0.35, depthWrite: false }));
    foam.rotation.x = Math.PI / 2; foam.position.y = 1.16; scene.add(foam);
    colliders.push({ x0: -7.2, x1: 7.2, z0: -7.2, z1: 7.2 });
    // modern sculpture on a plinth, NW of the fountain
    putBox(stoneMat, 3.2, 1.0, 3.2, -15, 0.5, -15);
    putCyl(metalMat, 0.18, 0.24, 1.1, 8, -15, 1.5, -15);
    plazaArt = new THREE.Mesh(new THREE.TorusKnotGeometry(1.6, 0.42, 120, 16), artMat);
    plazaArt.position.set(-15, 3.1, -15); plazaArt.rotation.x = 0.35; plazaArt.castShadow = true; scene.add(plazaArt);
    colliders.push({ x0: -16.8, x1: -13.2, z0: -16.8, z1: -13.2 });
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      benches.push({ x: Math.cos(a) * 10.5, z: Math.sin(a) * 10.5, r: -a - Math.PI / 2 });
      const pa = a + Math.PI / 8, px = Math.cos(pa) * 15.5, pz = Math.sin(pa) * 15.5;
      planterSpots.push({ x: px, z: pz, r: -pa - Math.PI / 2 });
      bushes.push({ x: px, y: 0.72, z: pz, s: 1.15, r: pa, c: 0.4 });
      bushes.push({ x: px + Math.cos(pa + 1.7) * 1.1, y: 0.72, z: pz + Math.sin(pa + 1.7) * 1.1, s: 0.8, r: pa + 1, c: 0.15, flower: true });
    }
    for (const [tx, tz] of [[15, 15], [-15, 15], [15, -15], [-19, -11]])
      parkTrees.push({ x: tx, z: tz, s: 0.85 + rnd() * 0.3, r: rnd() * 6.28, c: rnd(), c2: rnd() });
    for (const [lx2, lz2] of [[17, 0], [-17, 0], [0, 17], [0, -17]])
      lampPts.push([lx2, lz2, -Math.sign(lx2 || 1) * (lx2 ? 1 : 0), -Math.sign(lz2 || 1) * (lz2 ? 1 : 0)]);
  }

  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
    const cx = -437 + i * 46, cz = -437 + j * 46;
    if (Math.abs(cx) < 30 && Math.abs(cz) < 30) continue; // spawn plaza
    if (cx === 23 && cz === -161) continue; // landmark tower site
    buildBlock(cx, cz);
  }

  // street trees from the shared deterministic list
  for (const [tx, tz] of streetTreePts()) parkTrees.push({ x: tx, z: tz, s: 0.78 + rnd() * 0.42, r: rnd() * 6.28, c: rnd(), c2: rnd() });

  // bus shelters on the two avenues
  function addShelter(sx, sz, ry) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const W = (ox, oz) => [sx + ox * c + oz * s, sz - ox * s + oz * c];
    for (const px2 of [-1.95, 1.95]) for (const pz2 of [-0.72, 0.72]) { const q = W(px2, pz2); putCyl(metalMat, 0.05, 0.06, 2.55, 6, q[0], 1.28, q[1]); }
    { const q = W(0, 0); putBox(metalMat, 4.5, 0.1, 2.0, q[0], 2.62, q[1], ry); }
    { const q = W(0, -0.72); putPlane(shelterGlassMat, 4.3, 1.75, q[0], 1.35, q[1], ry); }
    for (const px2 of [-2.0, 2.0]) { const q = W(px2, -0.15); putPlane(shelterGlassMat, 1.25, 1.75, q[0], 1.35, q[1], ry + Math.PI / 2); }
    const qb = W(0, -0.3);
    benches.push({ x: qb[0], z: qb[1], r: ry });
    const qp = W(2.55, 0.55);
    putCyl(metalMat, 0.05, 0.06, 3.1, 6, qp[0], 1.55, qp[1]);
    putPlane(busSignMat, 0.72, 0.72, qp[0], 2.85, qp[1], ry);
  }
  {
    const nearIsect2 = (v) => { const m = (((v + 460) % 46) + 46) % 46; return m < 9 || m > 37; };
    for (let t = -420; t <= 420; t += 96) {
      if (Math.abs(t) < 30 || nearIsect2(t)) continue;
      addShelter(-5.9, t, Math.PI / 2);
      if (!nearIsect2(t + 48) && Math.abs(t + 48) >= 30) addShelter(5.9, t + 48, -Math.PI / 2);
      if (!nearIsect2(t + 24) && Math.abs(t + 24) >= 30) addShelter(t + 24, -5.9, 0);
      if (!nearIsect2(t + 72) && Math.abs(t + 72) >= 30) addShelter(t + 72, 5.9, Math.PI);
    }
  }

  // corner furniture: bins, hydrants, news boxes
  for (let k1 = 0; k1 <= 20; k1++) for (let k2 = 0; k2 <= 20; k2++) {
    const sx = -460 + k1 * 46, sz = -460 + k2 * 46;
    if (Math.abs(sx) < 24 && Math.abs(sz) < 24) continue;
    if (rnd() < 0.55) binPts.push([sx + 6.35, sz + 6.35]);
    if (rnd() < 0.3) binPts.push([sx - 6.35, sz - 6.35]);
    if (rnd() < 0.22) hydrantPts.push([sx + 6.5, sz - 6.5]);
    if (rnd() < 0.3) newsPts.push([sx - 6.45, sz + 6.45]);
  }

  // distant skyline ring for horizon depth
  {
    let placedSky = 0, guardSky = 0;
    while (placedSky < 130 && guardSky++ < 2600) {
      const a = rnd() * Math.PI * 2, rad = 980 + rnd() * 300;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (x > 640 && x < 1080 && z > 1020 && z < 1260) continue;
      if (x > -1400 && x < -260 && z > 360 && z < 730) continue;
      if (Math.hypot(x - 1020, z + 700) < 200) continue;
      const hb = baseHeight(x, z); if (hb < 3) continue;
      if (nearestRoad(x, z).d < 95) continue;
      const w = 26 + rnd() * 30, d = 26 + rnd() * 30, h = 38 + Math.pow(rnd(), 1.4) * 95;
      putBox(pickStyleMat((rnd() * 4) | 0), w, h, d, x, hb - 1.5 + h / 2, z, rnd() * 0.6, 0, true, rnd() * 3, rnd() * 3);
      placedSky++;
    }
  }

  // raised sidewalk kerbs along every street (merged, slab-textured, breaks at intersections)
  const curbTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#8b9096'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '40,42,46'},${Math.random() * 0.10})`; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
    g.strokeStyle = 'rgba(48,50,54,0.55)'; g.lineWidth = 3; g.strokeRect(1, 1, 254, 254);
    g.fillStyle = 'rgba(48,50,54,0.35)'; g.fillRect(0, 250, 256, 6);
  });
  curbTex.wrapS = curbTex.wrapT = THREE.RepeatWrapping;
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.95 });
  function putCurb(cx, cz, horiz) {
    const len = 32, wid = 2.1, hh = 0.14;
    const g = new THREE.BoxGeometry(horiz ? len : wid, hh, horiz ? wid : len);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) { if (((i / 4) | 0) === 2) uv.setXY(i, uv.getX(i) * (horiz ? len / 2 : 1), uv.getY(i) * (horiz ? 1 : len / 2)); }
    uv.needsUpdate = true;
    g.translate(cx, hh / 2 + 0.02, cz);
    B(curbMat).push(g);
  }
  for (let k = 0; k <= 20; k++) {
    const c = -460 + k * 46;
    for (let b = 0; b < 20; b++) {
      const bc = -437 + b * 46;
      if (Math.abs(c) < 8 && Math.abs(bc) < 24) continue; // plaza frontage stays open paving
      putCurb(c - 6.0, bc, false); putCurb(c + 6.0, bc, false);
      putCurb(bc, c - 6.0, true); putCurb(bc, c + 6.0, true);
    }
  }

  // street lights: ring + intersection corners + avenues, arm-and-head geometry
  const ringDef = ROAD_DEFS[0];
  for (let i = 0; i < ringDef.samples.length; i += 7) {
    const s = ringDef.samples[i];
    for (const sg of [1, -1]) {
      const px2 = -s.dz * sg, pz2 = s.dx * sg;
      lampPts.push([s.x + px2 * 8.8, s.z + pz2 * 8.8, -px2, -pz2]);
    }
  }
  for (let k1 = 0; k1 <= 20; k1++) for (let k2 = 0; k2 <= 20; k2++) {
    const sx = -460 + k1 * 46, sz = -460 + k2 * 46;
    if (Math.abs(sx) < 24 && Math.abs(sz) < 24) continue;
    lampPts.push([sx + 6.6, sz + 6.6, -0.7, -0.7], [sx - 6.6, sz - 6.6, 0.7, 0.7]);
  }
  for (let t = -448; t <= 448; t += 23) {
    if (Math.abs(t) < 27) continue;
    const m = (((t + 460) % 46) + 46) % 46; if (m < 8 || m > 38) continue;
    lampPts.push([-6.55, t, 1, 0], [6.55, t + 11.5, -1, 0], [t, -6.55, 0, 1], [t + 11.5, 6.55, 0, -1]);
  }
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: '#fff3cf', emissive: '#ffedb8', emissiveIntensity: 0.7 });
  {
    const poleParts = [];
    const pole1 = new THREE.CylinderGeometry(0.07, 0.12, 6.9, 7); pole1.translate(0, 3.45, 0); poleParts.push(pole1);
    const armG = new THREE.CylinderGeometry(0.045, 0.045, 2.3, 6); armG.rotateZ(Math.PI / 2 - 0.18); armG.translate(1.05, 6.95, 0); poleParts.push(armG);
    const poleGeo = mergeGeometries(poleParts);
    const headGeo = new THREE.BoxGeometry(0.7, 0.13, 0.26); headGeo.translate(2.05, 7.06, 0);
    const poles = new THREE.InstancedMesh(poleGeo, metalMat, lampPts.length);
    const heads = new THREE.InstancedMesh(headGeo, lampHeadMat, lampPts.length);
    const dummy = new THREE.Object3D();
    lampPts.forEach((p, i) => {
      dummy.position.set(p[0], heightAt(p[0], p[1]), p[1]);
      dummy.rotation.set(0, Math.atan2(-p[3], p[2]), 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix); heads.setMatrixAt(i, dummy.matrix);
    });
    poles.castShadow = true;
    scene.add(poles, heads);
  }
  const poolTex = canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  const lampPoolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: '#ffbe6a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  {
    const poolGeo = new THREE.CircleGeometry(5.6, 20); poolGeo.rotateX(-Math.PI / 2);
    const pools = new THREE.InstancedMesh(poolGeo, lampPoolMat, lampPts.length);
    const dummyP = new THREE.Object3D();
    lampPts.forEach((p, i) => {
      const dl = Math.hypot(p[2], p[3]) || 1;
      dummyP.position.set(p[0] + p[2] / dl * 1.3, heightAt(p[0], p[1]) + 0.06, p[1] + p[3] / dl * 1.3);
      dummyP.rotation.set(0, 0, 0); dummyP.scale.set(1, 1, 1); dummyP.updateMatrix();
      pools.setMatrixAt(i, dummyP.matrix);
    });
    pools.renderOrder = 5;
    scene.add(pools);
  }

  // traffic signals on the avenues (animated two-phase, see updateWorld)
  {
    const tlHeads = { ns: [], ew: [] };
    const addTL = (ix, iz) => {
      tlHeads.ns.push({ x: ix + 2.8, z: iz - 7.4, fx: 0, fz: -1 });
      putCyl(metalMat, 0.09, 0.13, 6.4, 7, ix + 7.4, 3.2, iz - 7.4);
      putCyl(metalMat, 0.05, 0.05, 4.8, 6, ix + 5.0, 6.35, iz - 7.4, 0, Math.PI / 2);
      tlHeads.ew.push({ x: ix - 7.4, z: iz + 2.8, fx: -1, fz: 0 });
      putCyl(metalMat, 0.09, 0.13, 6.4, 7, ix - 7.4, 3.2, iz + 7.4);
      putCyl(metalMat, 0.05, 0.05, 4.8, 6, ix - 7.4, 6.35, iz + 5.0, Math.PI / 2, 0);
    };
    for (let k = 0; k <= 20; k++) {
      const c = -460 + k * 46;
      if (c !== 0) { addTL(0, c); addTL(c, 0); }
    }
    tlMats = { ns: {}, ew: {} };
    const dummy = new THREE.Object3D();
    for (const ax of ['ns', 'ew']) {
      const headsArr = tlHeads[ax];
      for (const hd of headsArr) {
        const ry = Math.atan2(hd.fx, hd.fz);
        putBox(metalMat, 0.36, 1.08, 0.3, hd.x, 5.55, hd.z, ry);
        putCyl(metalMat, 0.04, 0.04, 0.7, 6, hd.x, 6.35, hd.z);
      }
      for (const col of ['red', 'amber', 'green']) {
        const m = new THREE.MeshBasicMaterial({ color: '#221111' });
        tlMats[ax][col] = m;
        const inst = new THREE.InstancedMesh(new THREE.CircleGeometry(0.115, 12), m, headsArr.length);
        headsArr.forEach((hd, i) => {
          const ry = Math.atan2(hd.fx, hd.fz);
          const dy = col === 'red' ? 0.33 : col === 'amber' ? 0 : -0.33;
          dummy.position.set(hd.x + hd.fx * 0.17, 5.55 + dy, hd.z + hd.fz * 0.17);
          dummy.rotation.set(0, ry, 0);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        scene.add(inst);
      }
    }
  }

  // flush merged buckets into one mesh per material
  for (const [mat, arr] of buckets) {
    if (!arr.length) continue;
    const g = mergeGeometries(arr, false);
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = !mat.transparent;
    mesh.receiveShadow = true;
    mesh.renderOrder = mat.transparent ? 4 : 0;
    scene.add(mesh);
  }
  buckets.clear();

  // instanced rooftop clutter, antennas, beacons, bushes, benches and street furniture
  {
    const dummy = new THREE.Object3D();
    const fillInst = (geo, mat, list, fn, shadow = true) => {
      if (!list.length) return null;
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, idx) => { fn(it); dummy.updateMatrix(); m.setMatrixAt(idx, dummy.matrix); });
      m.castShadow = shadow; m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    fillInst(new THREE.BoxGeometry(1, 1, 1), roofBoxMat, roofBoxes, it => {
      dummy.position.set(it.x, it.y + it.sy / 2, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(it.sx, it.sy, it.sz);
    });
    const antG = new THREE.CylinderGeometry(0.05, 0.1, 1, 5); antG.translate(0, 0.5, 0);
    fillInst(antG, metalMat, antennas, it => {
      dummy.position.set(it.x, it.y, it.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, it.h, 1);
    });
    fillInst(new THREE.SphereGeometry(0.32, 8, 6), beaconMat, beacons, it => {
      dummy.position.set(it.x, it.y, it.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    });
    if (bushes.length) {
      const bm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1 }), bushes.length);
      const bc = new THREE.Color();
      bushes.forEach((it, idx) => {
        dummy.position.set(it.x, it.y + 0.42 * it.s, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(it.s * 1.5, it.s * 0.8, it.s * 1.5);
        dummy.updateMatrix(); bm.setMatrixAt(idx, dummy.matrix);
        if (it.flower) bc.setHSL([0.95, 0.08, 0.13, 0.75, 0.55][(rnd() * 5) | 0], 0.72, 0.55 + rnd() * 0.12);
        else bc.setHSL(0.27 + it.c * 0.07, 0.42, 0.26 + it.c * 0.13);
        bm.setColorAt(idx, bc);
      });
      bm.castShadow = true; scene.add(bm);
    }
    const bgSeat = new THREE.BoxGeometry(1.9, 0.09, 0.52); bgSeat.translate(0, 0.46, 0);
    const bgBack = new THREE.BoxGeometry(1.9, 0.55, 0.08); bgBack.translate(0, 0.82, -0.27);
    const benchWoodG = mergeGeometries([bgSeat, bgBack]);
    const lg1 = new THREE.BoxGeometry(0.09, 0.46, 0.5); lg1.translate(-0.8, 0.23, 0);
    const lg2 = new THREE.BoxGeometry(0.09, 0.46, 0.5); lg2.translate(0.8, 0.23, 0);
    const benchIronG = mergeGeometries([lg1, lg2]);
    const benchFn = it => { dummy.position.set(it.x, 0, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(1, 1, 1); };
    fillInst(benchWoodG, woodMat, benches, benchFn);
    fillInst(benchIronG, metalMat, benches, benchFn);
    fillInst(new THREE.BoxGeometry(3.2, 0.75, 1.1), stoneMat, planterSpots, it => {
      dummy.position.set(it.x, 0.38, it.z); dummy.rotation.set(0, it.r, 0); dummy.scale.set(1, 1, 1);
    });
    fillInst(new THREE.CylinderGeometry(0.3, 0.36, 0.85, 10), new THREE.MeshStandardMaterial({ color: '#2e4a38', roughness: 0.7, metalness: 0.3 }), binPts, it => {
      dummy.position.set(it[0], 0.43, it[1]); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    });
    {
      const hp = [];
      const hb1 = new THREE.CylinderGeometry(0.16, 0.19, 0.55, 8); hb1.translate(0, 0.28, 0); hp.push(hb1);
      const hb2 = new THREE.SphereGeometry(0.17, 8, 6); hb2.translate(0, 0.62, 0); hp.push(hb2);
      const hb3 = new THREE.CylinderGeometry(0.07, 0.07, 0.44, 6); hb3.rotateZ(Math.PI / 2); hb3.translate(0, 0.42, 0); hp.push(hb3);
      fillInst(mergeGeometries(hp), new THREE.MeshStandardMaterial({ color: '#b03028', roughness: 0.45, metalness: 0.25 }), hydrantPts, it => {
        dummy.position.set(it[0], 0, it[1]); dummy.rotation.set(0, rnd() * 3, 0); dummy.scale.set(1, 1, 1);
      });
    }
    {
      const nm = fillInst(new THREE.BoxGeometry(0.55, 0.95, 0.5), new THREE.MeshStandardMaterial({ roughness: 0.6 }), newsPts, it => {
        dummy.position.set(it[0], 0.48, it[1]); dummy.rotation.set(0, rnd() * 0.6 + (rnd() < 0.5 ? 0 : Math.PI / 2), 0); dummy.scale.set(1, 1, 1);
      });
      if (nm) {
        const ncol = new THREE.Color();
        const palette = ['#b03a30', '#2f5d8a', '#c8a028', '#3a7a4a', '#8a8f94', '#5a4a7a'];
        newsPts.forEach((it, i) => nm.setColorAt(i, ncol.set(palette[(rnd() * palette.length) | 0])));
      }
    }
  }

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
  // neonMats/streakMats are declared in the city section above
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
    towerSign.position.set(5.2, 30, -161); towerSign.rotation.y = -Math.PI / 2; scene.add(towerSign);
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
      { type: 'line', x0: -5.75, z0: -300, x1: -5.75, z1: 300, len: 600, n: 12 },
      { type: 'line', x0: 5.75, z0: -300, x1: 5.75, z1: 300, len: 600, n: 12 },
      { type: 'line', x0: -300, z0: -5.75, x1: 300, z1: -5.75, len: 600, n: 10 },
      { type: 'line', x0: -300, z0: 5.75, x1: 300, z1: 5.75, len: 600, n: 10 },
    ];
    const walkers = [];
    for (const p of paths) for (let i = 0; i < p.n; i++) {
      walkers.push({ p, t: rnd(), a: rnd() * 6.283, dir: rnd() < 0.5 ? -1 : 1, sp: 1.0 + rnd() * 0.7, ph: rnd() * 6.28, sc: 0.92 + rnd() * 0.16 });
    }
    const statics = [];
    for (let i = 0; i < 54; i++) {
      const vert = rnd() < 0.6;
      const off = (rnd() < 0.5 ? -1 : 1) * (5.5 + rnd() * 0.9);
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
  const NT = 10200;
  const trunkParts = [];
  const tr1 = new THREE.CylinderGeometry(0.15, 0.3, 2.9, 6); tr1.translate(0, 1.45, 0); trunkParts.push(tr1);
  const br1 = new THREE.CylinderGeometry(0.05, 0.1, 1.6, 5); br1.rotateZ(0.7); br1.translate(0.45, 2.9, 0); trunkParts.push(br1);
  const br2 = new THREE.CylinderGeometry(0.04, 0.09, 1.4, 5); br2.rotateX(-0.65); br2.translate(-0.15, 3.1, -0.4); trunkParts.push(br2);
  const fl1 = new THREE.CylinderGeometry(0.3, 0.44, 0.55, 7); fl1.translate(0, 0.27, 0); trunkParts.push(fl1);
  const trunkG = mergeGeometries(trunkParts);
  const canParts = [];
  const cn1 = new THREE.IcosahedronGeometry(1.85, 1); cn1.translate(0, 4.3, 0); cn1.scale(1, 1.15, 1); canParts.push(cn1);
  const cn2 = new THREE.IcosahedronGeometry(1.25, 1); cn2.translate(1.2, 3.7, 0.4); canParts.push(cn2);
  const cn3 = new THREE.IcosahedronGeometry(1.05, 1); cn3.translate(-0.95, 5.2, -0.5); canParts.push(cn3);
  const cn4 = new THREE.IcosahedronGeometry(0.9, 1); cn4.translate(0.25, 5.8, 0.7); canParts.push(cn4);
  const cn5 = new THREE.IcosahedronGeometry(0.95, 1); cn5.translate(-0.4, 3.6, 1.15); canParts.push(cn5);
  const canG = mergeGeometries(canParts);
  { // jitter vertices (position-hashed so shared corners stay welded) + bake under-canopy shading
    const posA = canG.attributes.position;
    const colA = new Float32Array(posA.count * 3);
    const cTop = new THREE.Color('#a5cf7d'), cBot = new THREE.Color('#55763f'), cTmpC = new THREE.Color();
    for (let i = 0; i < posA.count; i++) {
      const x = posA.getX(i), y = posA.getY(i), z = posA.getZ(i);
      const hh = Math.abs(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453) % 1;
      const j = 1 + (hh - 0.5) * 0.34;
      posA.setXYZ(i, x * j, y + (hh - 0.5) * 0.22, z * j);
      const t2 = Math.min(1, Math.max(0, (y - 2.6) / 4.4));
      cTmpC.copy(cBot).lerp(cTop, t2 * (0.75 + hh * 0.35));
      colA[i * 3] = cTmpC.r; colA[i * 3 + 1] = cTmpC.g; colA[i * 3 + 2] = cTmpC.b;
    }
    canG.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    canG.computeVertexNormals();
    posA.needsUpdate = true;
  }
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: '#5a4530', roughness: 1 }), NT);
  const canopies = new THREE.InstancedMesh(canG, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, vertexColors: true }), NT);
  const cTmp = new THREE.Color();
  let placed = 0, guard = 0;
  while (placed < NT - 2200 && guard++ < NT * 6) {
    const x = (rnd() - 0.5) * 2900, z = (rnd() - 0.5) * 2900;
    if (Math.abs(x) < 495 && Math.abs(z) < 495) continue;
    if (x > 680 && x < 1040 && z > 1040 && z < 1220) continue; // harbour yard
    const h = heightAt(x, z);
    if (h < 0.4 || h > 54) continue;
    if (nearestRoad(x, z).d < 13) continue;
    const g = gradientAt(x, z);
    if (Math.hypot(g.x, g.z) > 0.42) continue;
    const s = 0.7 + rnd() * 0.95;
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    M4.compose(new THREE.Vector3(x, h - 0.15, z), Q, new THREE.Vector3(s, s * (0.85 + rnd() * 0.4), s));
    trunks.setMatrixAt(placed, M4); canopies.setMatrixAt(placed, M4);
    canopies.setColorAt(placed, cTmp.setHSL(0.29 + rnd() * 0.06, 0.42, 0.3 + rnd() * 0.16));
    placed++;
  }
  for (const pt of parkTrees) {
    if (placed >= NT) break;
    const h = heightAt(pt.x, pt.z);
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pt.r);
    M4.compose(new THREE.Vector3(pt.x, h - 0.15, pt.z), Q, new THREE.Vector3(pt.s, pt.s, pt.s));
    trunks.setMatrixAt(placed, M4); canopies.setMatrixAt(placed, M4);
    canopies.setColorAt(placed, cTmp.setHSL(0.29 + pt.c * 0.06, 0.42, 0.3 + pt.c2 * 0.16));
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
  return { skyUniforms, lampHeadMat, lampPoolMat, facadeMats, starMat, cloudMats, beaconMat, roadMat: rMat, cityGroundMat, neonMats, streakMats, terrainMesh: terrain, groundMesh: ground };
}

export function updateWorld(dt) {
  if (!clouds) return;
  for (const c of clouds.children) { c.position.x += dt * 3.2; if (c.position.x > 1600) c.position.x = -1600; }
  if (fallsTex) fallsTex.offset.y -= dt * 1.35;
  if (fallsMist) { const ms = 15 + Math.sin(performance.now() * 0.0016) * 2.2; fallsMist.scale.set(ms, ms * 0.5, 1); }
  if (beamRef) beamRef.rotation.y += dt * 0.45;
  if (fountainTex) fountainTex.offset.y -= dt * 1.5;
  if (plazaArt) plazaArt.rotation.y += dt * 0.15;
  if (tlMats) {
    const p = (performance.now() / 1000) % 18;
    const setAx = (ax, g, a) => { tlMats[ax].green.color.set(g ? '#2fe66a' : '#0e2b17'); tlMats[ax].amber.color.set(a ? '#ffb020' : '#2b1e08'); tlMats[ax].red.color.set((!g && !a) ? '#ff3525' : '#2b100d'); };
    setAx('ns', p < 8, p >= 8 && p < 9.5);
    setAx('ew', p >= 9.5 && p < 17, p >= 17);
  }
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
