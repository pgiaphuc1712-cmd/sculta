import { Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { Assets } from './assets';
import { lodType, lofted, PAINTS, trafficMaterials, type TrafficType } from './carmodel';
import { CAR_ORDER, CAR_SPECS } from './car-specs';
import { phase } from './city';
import { CITY_HALF, CITY_Y, clamp, LANES, lerp, PITCH, rng, ROAD_HW, STREETS, type World } from './layout';
import { boxBox, type Vehicle } from './vehicle';

const DX = [1, 0, -1, 0], DZ = [0, 1, 0, -1], HALF_S = (STREETS - 1) / 2;
interface Car {
  type: number; slot: number; x: number; y: number; z: number; yaw: number; pitch: number; v: number; vmax: number;
  mode: 0 | 1; // 0 city grid, 1 highway
  i: number; j: number; d: number; lane: number; nd: number; turn: boolean; s: number; len: number; p: number[];
  road: number; dir: number; rs: number;
  hit: boolean; vx: number; vz: number; w: number; rest: number; wait: number;
}

export class Traffic {
  group = new Group(); cars: Car[] = [];
  private types: TrafficType[] = []; private meshes: InstancedMesh[][] = []; private M = trafficMaterials();
  private R = rng(Date.now() & 65535);
  private t = 0;
  constructor(private w: World, a: Assets, public count: number) {
    // everyday lofted bodies + a low-poly copy of every Sculta car in the garage
    this.types = [lofted('sedan', this.M), lofted('suv', this.M), lofted('van', this.M), lofted('truck', this.M),
      ...CAR_ORDER.map((slug) => lodType(a.car[`${slug}_lod`], this.M, CAR_SPECS[slug].hz * 2, CAR_SPECS[slug].mass))];
    // weighted pool: everyday bodies most often, every Sculta car appears too
    const mix = [0, 1, 0, 2, 4, 1, 0, 3, 1, 0, 5, 1, 0, 2, 6, 0, 7, 1, 8, 0, 9, 2, 10, 0, 11, 1, 12, 0, 13, 2, 14, 0], slots = this.types.map(() => 0);
    for (let n = 0; n < 56; n++) {
      const type = mix[n % mix.length];
      this.cars.push({ type, slot: slots[type]++, x: 0, y: -100, z: 0, yaw: 0, pitch: 0, v: 0, vmax: 12, mode: 0, i: 0, j: 0, d: 0, lane: 0, nd: 0, turn: false, s: 0, len: 1, p: [], road: 0, dir: 1, rs: 0, hit: false, vx: 0, vz: 0, w: 0, rest: 0, wait: 0 });
    }
    this.types.forEach((t, k) => {
      this.meshes.push(t.parts.map((p) => {
        const m = new InstancedMesh(p.geo, p.mat, Math.max(1, slots[k])); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
        if (p.painted) for (let i = 0; i < slots[k]; i++) m.setColorAt(i, k === 5 ? PAINTS[(i * 5 + 5) % 10] : PAINTS[(i * 3 + k * 2) % PAINTS.length]);
        this.group.add(m); return m;
      }));
    });
  }

  private setSeg(c: Car) { // straight between two intersections
    const x = (c.i - HALF_S) * PITCH, z = (c.j - HALF_S) * PITCH, dx = DX[c.d], dz = DZ[c.d], l = LANES[c.lane];
    const ox = -dz * l, oz = dx * l, h = ROAD_HW + 1;
    c.p = [x + dx * h + ox, z + dz * h + oz, 0, 0, x + dx * (PITCH - h) + ox, z + dz * (PITCH - h) + oz];
    c.len = PITCH - h * 2; c.turn = false;
  }
  private setTurn(c: Car) {
    c.i += DX[c.d]; c.j += DZ[c.d];
    const o: number[] = [];
    for (const e of [c.d, c.d, (c.d + 1) % 4, (c.d + 3) % 4]) { const a = c.i + DX[e], b = c.j + DZ[e]; if (a >= 0 && b >= 0 && a < STREETS && b < STREETS) o.push(e); }
    c.nd = o[Math.floor(this.R() * o.length)];
    const x0 = c.p[4], z0 = c.p[5], dx = DX[c.d], dz = DZ[c.d], od = c.d; c.d = c.nd; this.setSeg(c); c.d = od;
    const x1 = c.p[0], z1 = c.p[1], k = (x1 - x0) * dx + (z1 - z0) * dz, f = c.nd === c.d ? 0.5 : 1;
    c.p = [x0, z0, x0 + dx * k * f, z0 + dz * k * f, x1, z1]; c.len = Math.hypot(x1 - x0, z1 - z0) * (f < 1 ? 1 : 1.12); c.turn = true;
  }

  private spawn(c: Car, px: number, pz: number, force: boolean) {
    const R = this.R;
    for (let k = 0; k < 14; k++) {
      c.hit = false; c.wait = 0; c.pitch = 0;
      const inCity = Math.max(Math.abs(px), Math.abs(pz)) < CITY_HALF + 120 && R() < 0.75;
      if (inCity) {
        c.mode = 0; c.i = Math.floor(R() * STREETS); c.j = Math.floor(R() * STREETS); c.d = Math.floor(R() * 4); c.lane = R() < 0.5 ? 0 : 1;
        const a = c.i + DX[c.d], b = c.j + DZ[c.d]; if (a < 0 || b < 0 || a >= STREETS || b >= STREETS || this.types[c.type].mass > 5000) { if (this.types[c.type].mass < 5000) continue; else c.mode = 1; }
      } else c.mode = 1;
      if (c.mode === 0) { this.setSeg(c); c.s = R() * c.len * 0.8; c.vmax = 10 + R() * 4; }
      else {
        // pick a highway point near the player
        let best = 0, bi = 0, bd = 1e9;
        this.w.roads.forEach((r, ri) => { for (let q = 0; q < r.n; q += 4) { const d = Math.abs(Math.hypot(r.x[q] - px, r.z[q] - pz) - 160 - R() * 420) + R() * 60; if (d < bd) { bd = d; best = ri; bi = q; } } });
        c.road = best; c.rs = bi * this.w.roads[best].step; c.dir = R() < 0.5 ? 1 : -1; c.lane = this.types[c.type].mass > 2000 ? 1 : R() < 0.4 ? 0 : 1; c.vmax = c.lane ? 19 + R() * 4 : 25 + R() * 5;
        const r = this.w.roads[best]; if (!r.closed && (c.rs < 90 || c.rs > r.len - 90)) continue;
      }
      c.v = c.vmax * 0.8; this.place(c);
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d < (force ? 45 : 170) || d > 650) continue;
      if (this.cars.some((o) => o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 14)) continue;
      return;
    }
    c.y = -100; c.x = 1e5;
  }

  private place(c: Car) {
    if (c.mode === 0) {
      const t = clamp(c.s / c.len, 0, 1), p = c.p; let dx: number, dz: number;
      if (c.turn) {
        const u = 1 - t; c.x = u * u * p[0] + 2 * u * t * p[2] + t * t * p[4]; c.z = u * u * p[1] + 2 * u * t * p[3] + t * t * p[5];
        dx = u * (p[2] - p[0]) + t * (p[4] - p[2]); dz = u * (p[3] - p[1]) + t * (p[5] - p[3]);
      } else { c.x = lerp(p[0], p[4], t); c.z = lerp(p[1], p[5], t); dx = p[4] - p[0]; dz = p[5] - p[1]; }
      c.y = CITY_Y; c.yaw = Math.atan2(-dx, -dz);
    } else {
      const r = this.w.roads[c.road], f = c.rs / r.step, a = Math.floor(f), i = r.closed ? ((a % r.n) + r.n) % r.n : clamp(a, 0, r.n - 2), j = r.closed ? (i + 1) % r.n : i + 1, t = f - a;
      const tx = lerp(r.tx[i], r.tx[j], t) * c.dir, tz = lerp(r.tz[i], r.tz[j], t) * c.dir, l = LANES[c.lane];
      c.x = lerp(r.x[i], r.x[j], t) - tz * l; c.z = lerp(r.z[i], r.z[j], t) + tx * l; c.y = lerp(r.y[i], r.y[j], t);
      c.yaw = Math.atan2(-tx, -tz); c.pitch = Math.atan((r.y[j] - r.y[i]) / r.step) * c.dir;
    }
  }

  reset(px: number, pz: number) { this.cars.forEach((c, i) => { if (i < this.count) this.spawn(c, px, pz, true); else { c.x = 1e5; c.y = -100; } }); }

  update(dt: number, time: number, pl: Vehicle, night: number) {
    this.t += dt;
    const px = pl.pos.x, pz = pl.pos.z;
    this.M.head.emissiveIntensity = 0.1 + night * 5; this.M.tail.emissiveIntensity = 0.12 + night * 2;
    for (let n = 0; n < this.cars.length; n++) {
      const c = this.cars[n];
      if (n >= this.count) { c.x = 1e5; c.y = -100; continue; }
      const T = this.types[c.type], d = Math.hypot(c.x - px, c.z - pz);
      if (d > 720 || c.y < -50) { if (this.R() < dt * 3) this.spawn(c, px, pz, false); if (c.y < -50) continue; }
      if (c.hit) {
        const sp = Math.hypot(c.vx, c.vz), dec = Math.min(sp, 7 * dt);
        if (sp > 0.01) { c.vx -= (c.vx / sp) * dec; c.vz -= (c.vz / sp) * dec; }
        c.w *= Math.exp(-dt * 1.8); c.x += c.vx * dt; c.z += c.vz * dt; c.yaw += c.w * dt;
        const g = this.w.ground(c.x, c.z).h; c.y += (g - c.y) * Math.min(1, dt * 10); c.rest += dt;
        if (g < 0.5 || (c.rest > 25 && d > 130)) { c.y = -100; c.x = 1e5; }
      } else {
        const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
        let tgt = c.mode === 0 && c.turn && c.nd !== c.d ? 5.5 : c.vmax, gap = 1e9, gv = 0;
        const look = 9 + c.v * 1.9;
        const see = (x: number, z: number, hz: number, vx: number, vz: number, wide: number) => {
          const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, l = Math.abs(dx * -fz + dz * fx);
          if (f > 0 && f < look && l < wide) { const q = f - hz - T.hz; if (q < gap) { gap = q; gv = vx * fx + vz * fz; } }
        };
        for (const o of this.cars) if (o !== c && o.y > -50) {
          const ox = -Math.sin(o.yaw), oz = -Math.cos(o.yaw);
          if (!o.hit && Math.abs(ox * fx + oz * fz) < 0.5 && c.wait > 6) continue;
          see(o.x, o.z, this.types[o.type].hz, o.hit ? o.vx : ox * o.v, o.hit ? o.vz : oz * o.v, 1.75);
        }
        see(px, pz, pl.spec.hz, pl.vel.x, pl.vel.z, 1.8);
        if (c.mode === 0 && !c.turn) {
          const ni = c.i + DX[c.d], nj = c.j + DZ[c.d], ph = phase(time, (((ni + nj) % 2) + 2) % 2), ns = c.d % 2, rem = c.len - c.s - T.hz - 0.4 - 4.2;
          const go = ns ? ph === 0 : ph === 2, amber = ns ? ph === 1 : ph === 3;
          if (rem > -1 && (!go && !(amber && rem < c.v * 1.1)) && rem < gap - 2) { gap = rem + 2; gv = 0; }
        }
        if (gap < 1e8) tgt = Math.min(tgt, Math.max(0, gv + Math.sqrt(Math.max(0, gap - 2.2) * 5.4) - (gap < 2.2 ? 3 : 0)));
        c.v += clamp(tgt - c.v, -8.5 * dt, 2.6 * dt); if (c.v < 0) c.v = 0;
        c.wait = c.v < 0.3 ? c.wait + dt : 0;
        if (c.mode === 0) {
          c.s += c.v * dt;
          if (c.s >= c.len) { c.s -= c.len; if (c.turn) { c.d = c.nd; this.setSeg(c); } else this.setTurn(c); }
        } else {
          const r = this.w.roads[c.road]; c.rs += c.v * c.dir * dt;
          if (r.closed) c.rs = ((c.rs % r.len) + r.len) % r.len;
          else if (c.rs < 12 || c.rs > r.len - 16) {
            // hand over at the ends: spokes feed the city, everything else is recycled
            if (d > 90) { c.y = -100; c.x = 1e5; continue; }
            c.rs = clamp(c.rs, 12, r.len - 16); c.v = 0;
          }
        }
        this.place(c);
      }
      this.touch(c, T, pl);
    }
    this.sync();
  }

  private touch(c: Car, T: TrafficType, p: Vehicle) {
    const dx = p.pos.x - c.x, dz = p.pos.z - c.z;
    if (dx * dx + dz * dz > 64 || Math.abs(p.pos.y - c.y) > 2.2) return;
    const yaw = p.yaw(), r = boxBox(p.pos.x, p.pos.z, p.spec.hx, p.spec.hz, Math.cos(yaw), Math.sin(yaw), c.x, c.z, T.hx, T.hz, Math.cos(c.yaw), Math.sin(c.yaw));
    if (!r) return;
    const nx = r.nx, nz = r.nz, px = r.px, pz = r.pz;
    if (!c.hit) { c.vx = -Math.sin(c.yaw) * c.v; c.vz = -Math.cos(c.yaw) * c.v; c.w = 0; c.pitch = 0; }
    const ratio = T.mass / (T.mass + p.spec.mass), depth = r.depth;
    const j = p.resolve(nx, nz, depth, px, pz, c.vx, c.vz, ratio) * ratio;
    c.x -= nx * depth * (1 - ratio); c.z -= nz * depth * (1 - ratio);
    if (j > 350) {
      c.hit = true; c.rest = 0; c.v = 0;
      c.vx -= (nx * j) / T.mass; c.vz -= (nz * j) / T.mass;
      const rx = px - c.x, rz = pz - c.z; c.w = clamp(c.w + (rz * -nx - rx * -nz) * j / (T.mass * 2.4), -4, 4);
    }
  }

  private mm = new Matrix4(); private q = new Quaternion(); private q2 = new Quaternion(); private one = new Vector3(1, 1, 1); private v = new Vector3(); private Y = new Vector3(0, 1, 0); private X = new Vector3(1, 0, 0);
  private sync() {
    for (const c of this.cars) {
      this.q.setFromAxisAngle(this.Y, c.yaw).multiply(this.q2.setFromAxisAngle(this.X, c.pitch));
      this.mm.compose(this.v.set(c.x, c.y, c.z), this.q, this.one);
      for (const m of this.meshes[c.type]) m.setMatrixAt(c.slot, this.mm);
    }
    for (const l of this.meshes) for (const m of l) m.instanceMatrix.needsUpdate = true;
  }
}
