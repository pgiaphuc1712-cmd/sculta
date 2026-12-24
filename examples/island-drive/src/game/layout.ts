// Pure world description: heightfield, road network, city plan, colliders and ground queries.
// No rendering code in here so it can be tested headless.

export const HALF = 2048;
export const CELL = 4;
export const N = (HALF * 2) / CELL + 1;
export const ROAD_HW = 8;
export const PITCH = 96;
export const STREETS = 9;
export const CITY_HALF = ((STREETS - 1) / 2) * PITCH + ROAD_HW;
export const CITY_Y = 14;
export const CURB = 0.16;
export const LANES = [2.0, 5.5];

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const PERM = (() => {
  const r = rng(7731);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return new Uint8Array([...p, ...p]);
})();
export function noise(x: number, y: number) {
  const X = Math.floor(x), Y = Math.floor(y);
  const fx = x - X, fy = y - Y;
  const g = (ix: number, iy: number, dx: number, dy: number) => {
    const a = (PERM[(PERM[ix & 255] + iy) & 255] / 256) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return 1.5 * lerp(
    lerp(g(X, Y, fx, fy), g(X + 1, Y, fx - 1, fy), u),
    lerp(g(X, Y + 1, fx, fy - 1), g(X + 1, Y + 1, fx - 1, fy - 1), u), v);
}
export function fbm(x: number, y: number, o = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; }
  return s;
}
function ridged(x: number, y: number, o = 5) {
  let s = 0, a = 0.5, w = 1;
  for (let i = 0; i < o; i++) {
    let n = 1 - Math.abs(noise(x, y)); n *= n * w; w = clamp(n * 1.6, 0, 1);
    s += n * a; x = x * 2.1 + 5.3; y = y * 2.1 + 1.7; a *= 0.48;
  }
  return s;
}

const coastR = (th: number) => 1720 + 150 * noise(Math.cos(th) * 2 + 9, Math.sin(th) * 2 + 4);
function rawHeight(x: number, z: number) {
  const r = Math.hypot(x, z), th = Math.atan2(z, x);
  const coast = coastR(th) + 45 * noise(x / 160, z / 160);
  let h = 22 + 26 * fbm(x / 620 + 3, z / 620, 5) + 5 * fbm(x / 90, z / 90, 3);
  const mt = smooth(520, 1250, -z + 180 * noise(x / 500, z / 500)) * smooth(1850, 1150, r) * smooth(-1750, -600, x + 200) ;
  h += mt * (400 * ridged(x / 780 + 1.3, z / 780 + 2.1) - 40);
  h += mt * smooth(60, 160, h) * (46 * (ridged(x / 150, z / 150, 4) - 0.45) + 9 * noise(x / 24, z / 24));
  const mt2 = smooth(700, 1200, x) * smooth(1800, 1200, r) * smooth(-300, 200, z);
  h += mt2 * 95 * ridged(x / 520 + 8, z / 520);
  h = Math.max(h, 7 + 2 * noise(x / 60, z / 60));
  const land = smooth(coast + 70, coast - 170, r);
  h = lerp(-32, h, land * land * (1.6 - 0.6 * land));
  const c = Math.max(Math.abs(x), Math.abs(z)) - CITY_HALF;
  return lerp(CITY_Y, h, smooth(15, 300, c));
}

export interface Road {
  name: string; closed: boolean; n: number; len: number; step: number;
  x: Float32Array; y: Float32Array; z: Float32Array; tx: Float32Array; tz: Float32Array;
  railL: Uint8Array; railR: Uint8Array;
}

type P2 = [number, number];
function spline(pts: P2[], closed: boolean, step: number) {
  const n = pts.length, out: P2[] = [], fine: P2[] = [];
  const at = (i: number) => (closed ? pts[((i % n) + n) % n] : pts[clamp(i, 0, n - 1)]);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 60; k++) {
      const t = k / 60, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      fine.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  fine.push(closed ? fine[0] : pts[n - 1]);
  let total = 0;
  for (let i = 1; i < fine.length; i++) total += Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]);
  const cnt = Math.round(total / step), ds = total / cnt;
  let acc = 0, target = 0;
  for (let i = 1; i < fine.length; i++) {
    const a = fine[i - 1], b = fine[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (target <= acc + l + 1e-6 && out.length <= cnt) {
      const t = l ? (target - acc) / l : 0;
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
      target += ds;
    }
    acc += l;
  }
  while (out.length < cnt + 1) out.push(fine[fine.length - 1]);
  if (closed) out.pop();
  for (let it = 0; it < 70; it++) {
    const c = out.map((p) => [p[0], p[1]] as P2), m = out.length;
    for (let i = closed ? 0 : 6; i < (closed ? m : m - 6); i++) {
      const a = c[(i - 1 + m) % m], b = c[(i + 1) % m];
      out[i] = [(a[0] + 2 * c[i][0] + b[0]) / 4, (a[1] + 2 * c[i][1] + b[1]) / 4];
    }
  }
  return { pts: out, len: total, step: ds };
}

function makeRoad(name: string, ctrl: P2[], closed: boolean, y0?: number, y1?: number): Road {
  const { pts, len, step } = spline(ctrl, closed, 6);
  const n = pts.length;
  const w = (i: number) => (closed ? ((i % n) + n) % n : clamp(i, 0, n - 1));
  let h: Float32Array = Float32Array.from(pts, (p) => Math.max(5, rawHeight(p[0], p[1])));
  const pin = () => { if (y0 !== undefined) for (let i = 0; i < 4; i++) h[i] = y0; if (y1 !== undefined) for (let i = 0; i < 4; i++) h[n - 1 - i] = y1; };
  pin();
  for (let pass = 0; pass < 5; pass++) {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = -12; k <= 12; k++) s += h[w(i + k)];
      o[i] = s / 25;
    }
    h = o; pin();
  }
  // Limit the gradient: average of the lower and upper Lipschitz envelopes, then respect pinned ends.
  const mg = 0.085 * step, lo = h.slice(), hi = h.slice();
  for (let lap = 0; lap < 2; lap++) {
    for (let i = closed ? 0 : 1; i < n; i++) { const j = w(i - 1); lo[i] = Math.min(lo[i], lo[j] + mg); hi[i] = Math.max(hi[i], hi[j] - mg); }
    for (let i = n - (closed ? 1 : 2); i >= 0; i--) { const j = w(i + 1); lo[i] = Math.min(lo[i], lo[j] + mg); hi[i] = Math.max(hi[i], hi[j] - mg); }
  }
  for (let i = 0; i < n; i++) {
    h[i] = (lo[i] + hi[i]) / 2;
    if (y0 !== undefined) h[i] = clamp(h[i], y0 - mg * i, y0 + mg * i);
    if (y1 !== undefined) h[i] = clamp(h[i], y1 - mg * (n - 1 - i), y1 + mg * (n - 1 - i));
  }
  for (let pass = 0; pass < 14; pass++) {
    const o = h.slice();
    for (let i = 0; i < n; i++) o[i] = (h[w(i - 1)] + 2 * h[i] + h[w(i + 1)]) / 4;
    h = o;
    if (y0 !== undefined) h[0] = h[1] = y0;
    if (y1 !== undefined) h[n - 1] = h[n - 2] = y1;
  }
  const r: Road = {
    name, closed, n, len, step, x: new Float32Array(n), y: h, z: new Float32Array(n),
    tx: new Float32Array(n), tz: new Float32Array(n), railL: new Uint8Array(n), railR: new Uint8Array(n),
  };
  for (let i = 0; i < n; i++) {
    r.x[i] = pts[i][0]; r.z[i] = pts[i][1];
    const a = pts[w(i - 1)], b = pts[w(i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    r.tx[i] = (b[0] - a[0]) / l; r.tz[i] = (b[1] - a[1]) / l;
  }
  return r;
}

export interface Collider { kind: 0 | 1; x: number; z: number; hx: number; hz: number; c: number; s: number; y0: number; y1: number }
export interface Building { x: number; z: number; w: number; d: number; y: number; h: number; style: number; shop: boolean; roof: boolean }
export interface House { x: number; z: number; y: number; yaw: number; w: number; d: number; h: number; col: number }
export interface Tree { x: number; y: number; z: number; s: number; r: number; k: number }
export interface Ground { h: number; surf: number; road: number; lat: number; idx: number }

export class World {
  height = new Float32Array(N * N);
  roadDist = new Float32Array(N * N).fill(1e3);
  forest = new Float32Array(N * N);
  grassH = new Float32Array(N * N);
  grassM = new Float32Array(N * N);
  roads: Road[] = [];
  buildings: Building[] = [];
  houses: House[] = [];
  trees: Tree[] = [];
  lamps: { x: number; z: number; yaw: number }[] = [];
  turbines: { x: number; y: number; z: number; yaw: number }[] = [];
  parks = new Set<number>();
  private segHash = new Map<number, number[]>();
  private colHash = new Map<number, Collider[]>();
  private g: Ground = { h: 0, surf: 0, road: -1, lat: 0, idx: 0 };

  constructor() {
    this.buildRoads();
    this.buildTerrain();
    this.buildCity();
    this.buildCountry();
    this.buildRails();
    this.buildGrassMask();
  }

  private buildRoads() {
    const ring: P2[] = [];
    const m = 22;
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2;
      const r = coastR(a) - 125 + 60 * noise(i * 0.83 + 2, 5.5) + (i % 2 ? 26 : -26);
      ring.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const R = makeRoad('Coast Highway', ring, true);
    this.roads.push(R);
    const spoke = (name: string, sx: number, sz: number, dx: number, dz: number, amp: number, waves: number) => {
      // aim for the ring point best aligned with the exit direction
      let bi = 0, bd = -1e9;
      for (let i = 0; i < R.n; i++) {
        const d = ((R.x[i] - sx) * dx + (R.z[i] - sz) * dz) / Math.hypot(R.x[i] - sx, R.z[i] - sz);
        if (d > bd) { bd = d; bi = i; }
      }
      const ex = R.x[bi], ez = R.z[bi];
      let nx = -R.tz[bi], nz = R.tx[bi];
      if (nx * dx + nz * dz > 0) { nx = -nx; nz = -nz; }
      const e: P2 = [ex + nx * (ROAD_HW - 0.6), ez + nz * (ROAD_HW - 0.6)];
      const a: P2 = [sx + dx * 90, sz + dz * 90], b: P2 = [ex + nx * 110, ez + nz * 110];
      const pts: P2[] = [[sx, sz], [sx + dx * 35, sz + dz * 35], a];
      const px = -dz, pz = dx;
      for (let i = 1; i <= waves; i++) {
        const t = i / (waves + 1), o = amp * (i % 2 ? 1 : -1);
        pts.push([lerp(a[0], b[0], t) + px * o, lerp(a[1], b[1], t) + pz * o]);
      }
      pts.push(b, [ex + nx * 45, ez + nz * 45], e);
      this.roads.push(makeRoad(name, pts, false, CITY_Y, R.y[bi] - 0.02));
    };
    spoke('Summit Pass', 0, -CITY_HALF, 0, -1, 190, 3);
    spoke('Harbour Road', CITY_HALF, 96, 1, 0, 60, 2);
    spoke('Valley Road', -96, CITY_HALF, 0, 1, 75, 2);
    spoke('West Parkway', -CITY_HALF, 0, -1, 0, 50, 3);
    this.roads.forEach((r, ri) => {
      for (let i = 0; i < (r.closed ? r.n : r.n - 1); i++) {
        const cx = Math.floor(r.x[i] / 16), cz = Math.floor(r.z[i] / 16);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const k = (cx + a + 512) * 1024 + cz + b + 512;
          let l = this.segHash.get(k);
          if (!l) this.segHash.set(k, (l = []));
          l.push(ri * 65536 + i);
        }
      }
    });
  }

  private buildTerrain() {
    const roadY = new Float32Array(N * N);
    for (const r of this.roads) {
      for (let i = 0; i < r.n; i++) for (let sub = 0; sub < 2; sub++) {
        const j = r.closed ? (i + 1) % r.n : Math.min(i + 1, r.n - 1), t = sub / 2;
        const x = lerp(r.x[i], r.x[j], t), z = lerp(r.z[i], r.z[j], t), y = lerp(r.y[i], r.y[j], t);
        const gx = Math.round((x + HALF) / CELL), gz = Math.round((z + HALF) / CELL), R = 20;
        for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
          const ix = gx + a, iz = gz + b;
          if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
          const d = Math.hypot(ix * CELL - HALF - x, iz * CELL - HALF - z), k = iz * N + ix;
          if (d < this.roadDist[k]) { this.roadDist[k] = d; roadY[k] = y; }
        }
      }
    }
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const x = ix * CELL - HALF, z = iz * CELL - HALF, k = iz * N + ix;
      let h = rawHeight(x, z);
      const d = this.roadDist[k];
      if (d < 78) {
        const w = clamp(Math.abs(h - roadY[k]) * 2.2, 8, 50);
        h = lerp(roadY[k] - 0.35, h, smooth(ROAD_HW + 7, ROAD_HW + 9 + w, d));
      }
      const c = Math.max(Math.abs(x), Math.abs(z)) - CITY_HALF;
      if (c < 14) h = lerp(CITY_Y - 0.6, h, smooth(1, 14, c));
      this.height[k] = h;
      this.forest[k] = clamp(smooth(-0.05, 0.22, fbm(x / 330 + 40, z / 330 + 11, 4)), 0, 1);
    }
  }

  terrain(x: number, z: number) {
    const u = clamp((x + HALF) / CELL, 0, N - 1.001), v = clamp((z + HALF) / CELL, 0, N - 1.001);
    const i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * N + i, H = this.height;
    const b = H[k + 1], c = H[k + N];
    if (fx + fz < 1) return H[k] + fx * (b - H[k]) + fz * (c - H[k]);
    const d = H[k + N + 1];
    return d + (1 - fx) * (c - d) + (1 - fz) * (b - d);
  }
  sample(a: Float32Array, x: number, z: number) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, N - 1), j = clamp(Math.round((z + HALF) / CELL), 0, N - 1);
    return a[j * N + i];
  }
  slope(x: number, z: number) {
    return Math.hypot(this.terrain(x + 3, z) - this.terrain(x - 3, z), this.terrain(x, z + 3) - this.terrain(x, z - 3)) / 6;
  }

  /** Height and surface under a point. surf: 0 asphalt, 1 pavement, 2 grass, 3 sand, 4 rock. Result object is reused. */
  ground(x: number, z: number): Ground {
    const g = this.g;
    g.road = -1; g.lat = 0; g.idx = 0;
    const ax = Math.abs(x), az = Math.abs(z);
    if (ax <= CITY_HALF && az <= CITY_HALF) {
      const mx = Math.abs(((((x + PITCH / 2) % PITCH) + PITCH) % PITCH) - PITCH / 2) - ROAD_HW;
      const mz = Math.abs(((((z + PITCH / 2) % PITCH) + PITCH) % PITCH) - PITCH / 2) - ROAD_HW;
      const e = Math.min(mx, mz);
      if (e > 0) { g.h = CITY_Y + CURB * clamp(e / 0.25, 0, 1); g.surf = 1; if (e > 4 && this.parks.has(this.blockId(x, z))) g.surf = 2; }
      else { g.h = CITY_Y; g.surf = 0; }
      return g;
    }
    const t = this.terrain(x, z);
    g.h = t; g.surf = t < 4.2 ? 3 : 2;
    const list = this.segHash.get((Math.floor(x / 16) + 512) * 1024 + Math.floor(z / 16) + 512);
    if (list) {
      let best = 1e9, by = 0, bl = 0, br = -1, bi = 0;
      for (const e of list) {
        const r = this.roads[e >> 16], i = e & 65535, j = r.closed ? (i + 1) % r.n : i + 1;
        const dx = r.x[j] - r.x[i], dz = r.z[j] - r.z[i];
        const f = clamp(((x - r.x[i]) * dx + (z - r.z[i]) * dz) / (dx * dx + dz * dz), 0, 1);
        const px = x - r.x[i] - dx * f, pz = z - r.z[i] - dz * f, d = Math.hypot(px, pz);
        if (d < best) { best = d; by = lerp(r.y[i], r.y[j], f); br = e >> 16; bi = i; bl = px * -dz + pz * dx > 0 ? d : -d; }
      }
      if (best < ROAD_HW + 4) {
        const y = by - Math.max(0, best - ROAD_HW) * 0.4;
        g.road = br; g.lat = bl; g.idx = bi;
        if (y >= t) { g.h = y; g.surf = best < ROAD_HW + 0.3 ? 0 : 2; }
      }
    }
    return g;
  }

  blockId(x: number, z: number) {
    return Math.floor((x + CITY_HALF - ROAD_HW) / PITCH) * 16 + Math.floor((z + CITY_HALF - ROAD_HW) / PITCH);
  }

  addCollider(c: Collider) {
    const r = Math.hypot(c.hx, c.hz);
    for (let a = Math.floor((c.x - r) / 32); a <= Math.floor((c.x + r) / 32); a++)
      for (let b = Math.floor((c.z - r) / 32); b <= Math.floor((c.z + r) / 32); b++) {
        const k = (a + 512) * 1024 + b + 512;
        let l = this.colHash.get(k);
        if (!l) this.colHash.set(k, (l = []));
        l.push(c);
      }
  }
  collidersNear(x: number, z: number, out: Set<Collider>) {
    out.clear();
    for (let a = Math.floor((x - 5) / 32); a <= Math.floor((x + 5) / 32); a++)
      for (let b = Math.floor((z - 5) / 32); b <= Math.floor((z + 5) / 32); b++)
        this.colHash.get((a + 512) * 1024 + b + 512)?.forEach((c) => out.add(c));
  }
  private circle(x: number, z: number, r: number, y0: number, h: number) {
    this.addCollider({ kind: 0, x, z, hx: r, hz: r, c: 1, s: 0, y0, y1: y0 + h });
  }

  private buildCity() {
    const R = rng(4242), nB = STREETS - 1;
    [[2, 2], [5, 4], [1, 6], [6, 1], [3, 5]].forEach(([a, b]) => this.parks.add(a * 16 + b));
    for (let bx = 0; bx < nB; bx++) for (let bz = 0; bz < nB; bz++) {
      const cx = (bx - nB / 2 + 0.5) * PITCH, cz = (bz - nB / 2 + 0.5) * PITCH;
      if (this.parks.has(bx * 16 + bz)) {
        for (let i = 0; i < 26; i++) {
          const x = cx + (R() - 0.5) * 64, z = cz + (R() - 0.5) * 64;
          if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
          this.trees.push({ x, y: CITY_Y + CURB - 0.1, z, s: 0.7 + R() * 0.4, r: R() * 6.28, k: R() < 0.5 ? 0 : 1 });
          this.circle(x, z, 0.35, CITY_Y, 8);
        }
        continue;
      }
      const d = Math.hypot(cx, cz), split = R();
      const lots: [number, number, number, number][] = [];
      const L = 68;
      if (split < 0.18 && d < 230) lots.push([0, 0, 54, 54]);
      else if (split < 0.5) { const q = R() < 0.5; for (const s of [-1, 1]) lots.push(q ? [s * 17.5, 0, 32, L] : [0, s * 17.5, L, 32]); }
      else for (const s of [-1, 1]) for (const t of [-1, 1]) lots.push([s * 17.5, t * 17.5, 32, 32]);
      for (const [lx, lz, w0, d0] of lots) {
        const w = w0 - R() * 3, dd = d0 - R() * 3;
        const tall = Math.exp(-((d / 240) ** 2));
        const H = 14 + R() * 16 + tall * (30 + R() * 115);
        const x = cx + lx, z = cz + lz;
        const style = H > 65 ? [1, 3, 5, 6, 2, 4][Math.floor(R() * 6)] : [0, 0, 1, 2, 4, 5, 3][Math.floor(R() * 7)];
        this.addCollider({ kind: 1, x, z, hx: w / 2, hz: dd / 2, c: 1, s: 0, y0: CITY_Y - 2, y1: CITY_Y + 200 });
        const y = CITY_Y + CURB;
        this.buildings.push({ x, z, w, d: dd, y, h: 5, style, shop: true, roof: false });
        if (H > 55 && R() < 0.7) {
          const h1 = H * (0.35 + R() * 0.25), k = 0.72 + R() * 0.1;
          this.buildings.push({ x, z, w, d: dd, y: y + 5, h: h1, style, shop: false, roof: true });
          this.buildings.push({ x, z, w: w * k, d: dd * k, y: y + 5 + h1, h: H - h1, style, shop: false, roof: true });
          if (R() < 0.5) this.buildings.push({ x, z, w: w * k * 0.6, d: dd * k * 0.6, y: y + 5 + H, h: 8 + R() * 14, style, shop: false, roof: true });
        } else this.buildings.push({ x, z, w, d: dd, y: y + 5, h: H, style, shop: false, roof: true });
      }
    }
    // street lamps and street trees along each block edge
    for (let i = 0; i < STREETS; i++) for (let b = 0; b < nB; b++) {
      const line = (i - (STREETS - 1) / 2) * PITCH, mid = (b - nB / 2 + 0.5) * PITCH;
      for (const s of [-1, 1]) {
        if (Math.abs(line + s * 10) > CITY_HALF) continue;
        for (const o of [-22, 22]) {
          const u = mid + o * s * (s > 0 ? 1 : -1) + s * 5, w = line + s * (ROAD_HW + 0.9);
          this.lamps.push({ x: w, z: u, yaw: s > 0 ? Math.PI : 0 }, { x: u, z: w, yaw: s > 0 ? Math.PI / 2 : -Math.PI / 2 });
          this.circle(w, u, 0.14, CITY_Y, 8); this.circle(u, w, 0.14, CITY_Y, 8);
        }
        for (const o of [-12, 12]) {
          if (R() < 0.75) this.streetTree(line + s * (ROAD_HW + 2.2), mid + o, R);
          if (R() < 0.75) this.streetTree(mid + o, line + s * (ROAD_HW + 2.2), R);
        }
      }
    }
  }
  private streetTree(x: number, z: number, R: () => number) {
    this.trees.push({ x, y: CITY_Y + CURB - 0.08, z, s: 0.42 + R() * 0.14, r: R() * 6.28, k: 1 });
    this.circle(x, z, 0.2, CITY_Y, 5);
  }

  private buildCountry() {
    const R = rng(99);
    // houses along the spoke roads and the ring
    this.roads.forEach((r, ri) => {
      if (ri === 1) return;
      for (let i = 14; i < r.n - 14; i += ri === 0 ? 17 : 8) {
        if (R() < (ri === 0 ? 0.6 : 0.3)) continue;
        const s = R() < 0.5 ? -1 : 1, off = 27 + R() * 16;
        const x = r.x[i] - r.tz[i] * s * off, z = r.z[i] + r.tx[i] * s * off, y = this.terrain(x, z);
        if (y < 6 || y > 110 || this.slope(x, z) > 0.22 || this.sample(this.roadDist, x, z) < 22) continue;
        if (this.houses.some((h) => Math.hypot(h.x - x, h.z - z) < 30)) continue;
        const h: House = { x, z, y: y - 0.4, yaw: Math.atan2(-r.tz[i], r.tx[i]) + (s > 0 ? 0 : Math.PI), w: 11 + R() * 5, d: 8 + R() * 2, h: R() < 0.5 ? 3.6 : 6.4, col: Math.floor(R() * 5) };
        this.houses.push(h);
        this.addCollider({ kind: 1, x, z, hx: h.w / 2, hz: h.d / 2, c: Math.cos(h.yaw), s: Math.sin(h.yaw), y0: y - 2, y1: y + 9 });
      }
    });
    for (let i = 0; i < 400 && this.turbines.length < 9; i++) {
      const x = -1500 + R() * 1100, z = 250 + R() * 1100, y = this.terrain(x, z);
      if (y < 14 || this.sample(this.roadDist, x, z) < 60 || Math.max(Math.abs(x), Math.abs(z)) < 560 || this.turbines.some((t) => Math.hypot(t.x - x, t.z - z) < 170)) continue;
      this.turbines.push({ x, y: y - 0.5, z, yaw: 0.6 });
      this.circle(x, z, 2.2, y - 2, 60);
    }
    for (let tries = 0; tries < 60000 && this.trees.length < 13000; tries++) {
      const x = (R() * 2 - 1) * 1880, z = (R() * 2 - 1) * 1880;
      const dens = this.sample(this.forest, x, z);
      if (R() > dens * 0.95 + 0.035) continue;
      if (Math.max(Math.abs(x), Math.abs(z)) < CITY_HALF + 18 || this.sample(this.roadDist, x, z) < ROAD_HW + 9) continue;
      const y = this.terrain(x, z);
      if (y < 6 || y > 225 || this.slope(x, z) > 0.75) continue;
      if (this.houses.some((h) => Math.hypot(h.x - x, h.z - z) < 13)) continue;
      const pine = R() < smooth(35, 95, y) * 0.85 + 0.1;
      const s = 0.75 + R() * 0.6;
      this.trees.push({ x, y: y - 0.25, z, s, r: R() * 6.28, k: pine ? 2 : R() < 0.55 ? 0 : 1 });
      this.circle(x, z, 0.35 * s, y - 1, 10);
    }
  }

  private buildRails() {
    const ring = this.roads[0];
    this.roads.forEach((r, ri) => {
      for (const s of [-1, 1]) {
        const f = s < 0 ? r.railL : r.railR, raw = new Uint8Array(r.n);
        for (let i = 0; i < r.n; i++) {
          let low = 1e9;
          for (const o of [18, 26, 34]) low = Math.min(low, this.terrain(r.x[i] - r.tz[i] * s * o, r.z[i] + r.tx[i] * s * o));
          raw[i] = r.y[i] - low > 3.2 || low < 1 ? 1 : 0;
        }
        for (let i = 0; i < r.n; i++) {
          let c = 0;
          for (let k = -5; k <= 5; k++) c += raw[r.closed ? (i + k + r.n) % r.n : clamp(i + k, 0, r.n - 1)];
          f[i] = c > 2 ? 1 : 0;
          if (ri > 0 && (i < 7 || i > r.n - 8)) f[i] = 0;
          if (ri === 0) for (let q = 1; q < this.roads.length; q++) {
            const e = this.roads[q];
            if (Math.hypot(ring.x[i] - e.x[e.n - 1], ring.z[i] - e.z[e.n - 1]) < 27) f[i] = 0;
          }
        }
      }
    });
  }

  private buildGrassMask() {
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const k = iz * N + ix, x = ix * CELL - HALF, z = iz * CELL - HALF, h = this.height[k];
      let m = 0, y = h;
      const c = Math.max(Math.abs(x), Math.abs(z)) - CITY_HALF;
      if (c < 6) {
        if (c < 0 && this.parks.has(this.blockId(x, z))) {
          const ex = Math.abs(((((x + PITCH / 2) % PITCH) + PITCH) % PITCH) - PITCH / 2), ez = Math.abs(((((z + PITCH / 2) % PITCH) + PITCH) % PITCH) - PITCH / 2);
          y = CITY_Y + CURB;
          if (Math.min(ex, ez) > 15.5 && Math.abs(ex - 48) > 3.9 && Math.abs(ez - 48) > 3.9) m = 0.7;
        }
      } else if (this.roadDist[k] > ROAD_HW + 5.5 && h > 5 && h < 190)
        m = (1 - smooth(0.4, 0.62, this.slope(x, z))) * smooth(5, 7.5, h) * smooth(190, 130, h) * (0.65 + 0.35 * noise(x / 25, z / 25));
      this.grassH[k] = y; this.grassM[k] = clamp(m, 0, 1);
    }
  }

  /** Nearest drivable spot (position + heading) to a world coordinate. */
  nearestRoadPoint(x: number, z: number) {
    if (Math.max(Math.abs(x), Math.abs(z)) < CITY_HALF) {
      const line = clamp(Math.round(x / PITCH), -4, 4) * PITCH;
      const zz = clamp(z, -CITY_HALF + 10, CITY_HALF - 10);
      return { x: line + LANES[0], y: CITY_Y, z: zz, yaw: 0 };
    }
    let b = 1e9, br = this.roads[0], bi = 0;
    for (const r of this.roads) for (let i = 0; i < r.n; i++) {
      const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2;
      if (d < b) { b = d; br = r; bi = i; }
    }
    return this.roadPose(br, bi, LANES[0]);
  }
  roadPose(r: Road, i: number, lat: number) {
    return { x: r.x[i] - r.tz[i] * lat, y: r.y[i], z: r.z[i] + r.tx[i] * lat, yaw: Math.atan2(-r.tx[i], -r.tz[i]) };
  }
}
