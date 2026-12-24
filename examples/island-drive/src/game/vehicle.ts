import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, lerp, ROAD_HW, smooth, type Collider, type World } from './layout';

export interface CarSpec {
  name: string; eng: string; drive: string; mass: number; hx: number; hz: number; front: number; rear: number; track: number; radius: number;
  torque: number; curve: [number, number][]; idle: number; redline: number; gears: number[]; final: number;
  grip: number; drag: number; downforce: number; awd: number; brake: number; ev: boolean; colour: number;
}

/** Real torque at `rpm` from the car's measured curve (linear between points,
 *  clamped to the ends) — replaces the sample's single generic curve. */
export function torqueAt(s: CarSpec, rpm: number): number {
  const c = s.curve;
  if (rpm <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) {
    if (rpm <= c[i][0]) { const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]); return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t; }
  }
  return c[c.length - 1][1];
}

export interface Input { throttle: number; brake: number; steer: number; hand: boolean }
export interface Wheel {
  local: Vector3; steer: number; x: number; load: number; omega: number; spin: number; slip: number;
  contact: Vector3; surf: number; grounded: boolean; y: number;
}
const MU = [1, 0.95, 0.58, 0.48, 0.7];
const ROLL = [0.012, 0.015, 0.075, 0.14, 0.05];
const G = 9.81, REST = 0.3, K = 47000, C = 4300, ARB = 15000, COM = 0.46;

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3(), fwd = new Vector3(), side = new Vector3(), nrm = new Vector3(), up = new Vector3(), pt = new Vector3(), force = new Vector3(), torq = new Vector3(), q1 = new Quaternion(), inv = new Quaternion();

export interface Hit { impulse: number; x: number; y: number; z: number }

export class Vehicle {
  pos = new Vector3(); quat = new Quaternion(); vel = new Vector3(); ang = new Vector3();
  prevPos = new Vector3(); prevQuat = new Quaternion();
  wheels: Wheel[] = [];
  rpm = 900; gear = 1; reverse = false; throttle = 0; braking = 0; steer = 0; shiftT = 0;
  hits: Hit[] = []; damage = 0; tc = true; wet = 0; upsideT = 0; hand = false;
  onRoadT = 0;
  private inertia = new Vector3();
  private near = new Set<Collider>();

  constructor(public world: World, public spec: CarSpec) { this.setSpec(spec); }
  setSpec(s: CarSpec) {
    this.spec = s;
    const m = s.mass / 12, l = s.hz * 2, w = s.hx * 2, h = 1.15;
    this.inertia.set(m * (h * h + l * l), m * (w * w + l * l) * 1.05, m * (h * h + w * w) * 1.25);
    this.wheels = [[-1, s.front], [1, s.front], [-1, s.rear], [1, s.rear]].map(([a, z]) => ({
      local: new Vector3(a * s.track, 0.1, z), steer: 0, x: 0, load: 0, omega: 0, spin: 0, slip: 0, contact: new Vector3(), surf: 0, grounded: false, y: 0,
    }));
  }
  place(x: number, y: number, z: number, yaw: number) {
    this.pos.set(x, y + COM + 0.08, z); this.quat.setFromAxisAngle(v1.set(0, 1, 0), yaw);
    this.vel.set(0, 0, 0); this.ang.set(0, 0, 0); this.gear = 1; this.reverse = false; this.steer = 0; this.upsideT = 0;
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
    this.wheels.forEach((w) => { w.omega = 0; w.slip = 0; });
  }
  get speed() { return this.vel.length(); }
  forwardSpeed() { return this.vel.dot(fwd.set(0, 0, -1).applyQuaternion(this.quat)); }

  /** r: offset from centre of mass */
  impulse(j: Vector3, r: Vector3) {
    this.vel.addScaledVector(j, 1 / this.spec.mass);
    v4.crossVectors(r, j);
    this.applyAng(v4, 1);
  }
  private applyAng(t: Vector3, dt: number) {
    inv.copy(this.quat).invert();
    t.applyQuaternion(inv); t.x /= this.inertia.x; t.y /= this.inertia.y; t.z /= this.inertia.z;
    this.ang.addScaledVector(t.applyQuaternion(this.quat), dt);
  }

  step(inp: Input, dt: number) {
    const s = this.spec, W = this.world;
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
    const vf = this.forwardSpeed();
    // --- gearbox direction: brake at standstill selects reverse
    let thr = inp.throttle, brk = inp.brake;
    if (this.reverse) {
      if (inp.throttle > 0.05 && vf > -1) this.reverse = false;
      [thr, brk] = [inp.brake, inp.throttle];
    } else if (inp.brake > 0.05 && inp.throttle < 0.05 && vf < 0.6) { this.reverse = true; [thr, brk] = [inp.brake, inp.throttle]; }
    this.throttle = lerp(this.throttle, thr, 1 - Math.exp(-dt * 14));
    this.braking = brk; this.hand = inp.hand;

    // --- steering, limited to what the tyres can use at this speed
    const wb = s.rear - s.front, sp = Math.max(Math.abs(vf), 3);
    const maxSteer = clamp(Math.atan((wb * s.grip * G) / (sp * sp)) + 0.075, 0.08, 0.6);
    const vs = this.vel.dot(side.set(1, 0, 0).applyQuaternion(this.quat));
    let target = inp.steer * maxSteer;
    if (vf > 6) {
      const beta = Math.atan2(vs, vf);
      if (Math.abs(beta) > 0.09) target += clamp((Math.abs(beta) - 0.09) * Math.sign(beta) * 0.8, -0.45, 0.45);
    }
    this.steer += clamp(target - this.steer, -dt * 2.6, dt * 2.6);

    // --- powertrain
    const ratio = (this.reverse ? 2.9 : s.gears[this.gear - 1]) * s.final;
    const wheelRpm = (Math.abs(vf) / s.radius) * ratio * 9.549;
    const spinExtra = Math.max(this.wheels[2].slip, this.wheels[3].slip) * this.throttle * 900;
    const launch = this.throttle * 3400 * smooth(9, 0, Math.abs(vf));
    let rpmT = Math.max(s.idle + launch, wheelRpm + spinExtra);
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (!this.reverse && this.shiftT <= 0) {
      const next = this.gear;
      if (wheelRpm > s.redline * 0.955 && this.gear < s.gears.length) this.gear++;
      else if (this.gear > 1) {
        const lower = (Math.abs(vf) / s.radius) * s.gears[this.gear - 2] * s.final * 9.549;
        if (lower < s.redline * lerp(0.42, 0.8, Math.max(this.throttle, brk * 0.8))) this.gear--;
      }
      if (next !== this.gear) this.shiftT = 0.14;
    }
    rpmT = Math.min(rpmT, s.redline);
    this.rpm = lerp(this.rpm, rpmT, 1 - Math.exp(-dt * 12));
    // torque comes from this car's own measured curve, not a shared formula
    let engine = this.shiftT > 0.04 ? 0 : (torqueAt(s, this.rpm) * this.throttle * ratio * 0.88) / s.radius;
    if (wheelRpm > s.redline * 1.01) engine = 0;
    if (this.throttle < 0.05) engine = -s.torque * 0.11 * ratio / s.radius * clamp(Math.abs(vf) / 5, 0, 1);
    if (this.reverse) engine = vf < -14 ? 0 : -engine;

    // --- forces
    up.set(0, 1, 0).applyQuaternion(this.quat);
    force.set(0, -G * s.mass, 0); torq.set(0, 0, 0);
    const v = this.speed;
    force.addScaledVector(this.vel, -s.drag * v);
    force.addScaledVector(up, -s.downforce * vf * vf); // downforce scales with this car's CdA
    let grounded = 0;
    const wheels = this.wheels;
    for (const w of wheels) {
      v1.copy(w.local).applyQuaternion(this.quat);
      pt.copy(this.pos).add(v1);
      const g = W.ground(pt.x, pt.z);
      const rough = g.surf >= 2 ? (Math.sin(pt.x * 2.1) * Math.sin(pt.z * 1.7) + Math.sin(pt.x * 5.3 + pt.z * 4.1) * 0.4) * (g.surf === 3 ? 0.03 : 0.022) : 0;
      const h = g.h + rough; w.surf = g.surf;
      const e = 0.35;
      nrm.set(h - rough - W.ground(pt.x + e, pt.z).h, e, h - rough - W.ground(pt.x, pt.z + e).h);
      if (nrm.y / nrm.length() < 0.75) nrm.set(0, 1, 0); // kerbs are ridden, not walls
      nrm.normalize();
      const uy = Math.max(up.y, 0.2), dist = (pt.y - h) / uy;
      const x = REST + s.radius - dist;
      w.x = clamp(x, 0, 0.24);
      w.grounded = x > 0 && up.y > 0.2;
      w.contact.set(pt.x - up.x * dist, h, pt.z - up.z * dist);
      if (w.grounded) {
        grounded++;
        v2.crossVectors(this.ang, v1).add(this.vel);
        const vn = v2.dot(nrm);
        w.load = clamp(K * x + (x > 0.17 ? (x - 0.17) * 160000 : 0) - C * vn, 0, 30000);
      } else w.load = 0;
    }
    for (const a of [0, 2]) {
      const d = (wheels[a].x - wheels[a + 1].x) * ARB;
      if (wheels[a].grounded) wheels[a].load = Math.max(0, wheels[a].load + d);
      if (wheels[a + 1].grounded) wheels[a + 1].load = Math.max(0, wheels[a + 1].load - d);
    }
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], front = i < 2;
      w.steer = front ? this.steer : 0;
      w.y = w.x; // suspension compression in metres (0 = droop) for the visual wheel travel
      if (!w.grounded) { w.omega = lerp(w.omega, this.throttle * 80, dt); w.slip = 0; w.spin += w.omega * dt; continue; }
      v1.copy(w.contact).sub(this.pos);
      const g2 = W.ground(w.contact.x, w.contact.z);
      const surf = g2.surf;
      q1.setFromAxisAngle(up, -w.steer);
      fwd.set(0, 0, -1).applyQuaternion(this.quat).applyQuaternion(q1);
      const h0 = g2.h, hx = W.ground(w.contact.x + 0.35, w.contact.z).h, hz = W.ground(w.contact.x, w.contact.z + 0.35).h;
      nrm.set(h0 - hx, 0.35, h0 - hz).normalize(); if (nrm.y < 0.75) nrm.set(0, 1, 0);
      fwd.addScaledVector(nrm, -fwd.dot(nrm)).normalize();
      side.crossVectors(fwd, nrm).normalize();
      v2.crossVectors(this.ang, v1).add(this.vel);
      const vl = v2.dot(fwd), vt = v2.dot(side);
      const mu = s.grip * MU[surf] * (surf < 2 ? 1 - this.wet * 0.27 : 1 - this.wet * 0.15) * (front ? 0.97 : 1.05) * clamp(1.12 - w.load / 42000, 0.75, 1.1);
      const Fm = mu * w.load, mw = s.mass / 4;
      const share = front ? s.awd / 2 : (1 - s.awd) / 2;
      let fx = engine * share, locked = false;
      const usedLat = clamp(Math.abs(w.slip) * 0.35, 0, 0.5);
      if (this.tc && engine > 0) fx = Math.min(fx, Fm * (0.99 - usedLat * 0.55));
      const br = brk * s.mass * G * s.brake * 1.25 * (front ? 0.31 : 0.19) + (this.throttle < 0.05 && brk < 0.05 && Math.abs(vf) < 0.8 ? 900 : 0);
      if (br > 0) fx += clamp(-vl * mw / dt * 0.6, -Math.min(br, Fm * 0.96), Math.min(br, Fm * 0.96));
      if (inp.hand && !front) { fx = clamp(-vl * mw / dt * 0.6, -Fm * 0.62, Fm * 0.62); locked = Math.abs(vl) > 1; }
      fx -= clamp(vl * 40, -1, 1) * w.load * ROLL[surf];
      const over = Math.abs(fx) / (Fm + 1);
      const alpha = Math.atan2(vt, Math.abs(vl) + 0.6);
      const peak = Math.sin(1.45 * Math.atan(11 * alpha));
      let lat = -Fm * peak * Math.sqrt(Math.max(0.12, 1 - Math.min(over, 1) ** 2));
      if (locked) lat *= 0.42;
      const cap = (Math.abs(vt) * mw / dt) * 0.55;
      lat = clamp(lat, -cap, cap);
      if (over > 1) fx = Math.sign(fx) * Fm * 0.86;
      const slipL = over > 1 ? clamp(over - 1, 0, 1.5) : 0;
      w.slip = lerp(w.slip, clamp(Math.max(slipL, (Math.abs(alpha) - 0.13) * 4.5, locked ? 0.9 : 0) * clamp(v / 4, engine > 0 && slipL > 0 ? 0.6 : 0, 1), 0, 1.5), 1 - Math.exp(-dt * 20));
      const om = locked ? 0 : (vl / s.radius) * (1 + slipL * 0.8) + (slipL > 0 ? Math.sign(fx) * slipL * 25 : 0);
      w.omega = lerp(w.omega, om, 1 - Math.exp(-dt * 30)); w.spin += w.omega * dt;
      v3.copy(fwd).multiplyScalar(fx).addScaledVector(side, lat);
      force.add(v3).addScaledVector(nrm, w.load);
      torq.add(v4.crossVectors(v1, v2.copy(nrm).multiplyScalar(w.load)));
      // tyre forces act slightly above the contact patch (roll-centre approximation)
      v1.addScaledVector(up, 0.24);
      torq.add(v4.crossVectors(v1, v3));
    }
    this.vel.addScaledVector(force, dt / s.mass);
    this.applyAng(torq, dt);
    if (grounded) {
      this.ang.y *= Math.exp(-dt * 0.9);
      if (v < 0.25 && this.throttle < 0.04) { this.vel.x *= 0.9; this.vel.z *= 0.9; this.ang.multiplyScalar(0.9); }
    } else this.ang.multiplyScalar(Math.exp(-dt * 0.5));
    if (this.ang.length() > 7) this.ang.setLength(7);
    this.pos.addScaledVector(this.vel, dt);
    const a = this.ang.length();
    if (a > 1e-6) this.quat.premultiply(q1.setFromAxisAngle(v1.copy(this.ang).divideScalar(a), a * dt)).normalize();
    this.bodyGround();
    this.collide();
    this.upsideT = up.y < 0.35 && v < 4 ? this.upsideT + dt : 0;
  }

  private contactImpulse(n: Vector3, r: Vector3, rest: number, fr: number) {
    v2.crossVectors(this.ang, r).add(this.vel);
    const vn = v2.dot(n);
    if (vn >= 0) return 0;
    v3.crossVectors(r, n);
    const k = 1 / this.spec.mass + v3.lengthSq() / this.inertia.y;
    const j = (-(1 + rest) * vn) / k;
    const t = v2.addScaledVector(n, -vn), tl = t.length();
    force.copy(n).multiplyScalar(j);
    if (tl > 0.01) force.addScaledVector(t, -Math.min(j * fr, (tl / k) * 0.5) / tl);
    this.impulse(force, r);
    return j;
  }

  private bodyGround() {
    const s = this.spec;
    for (let i = 0; i < 8; i++) {
      const top = i > 3;
      v1.set((i & 1 ? 1 : -1) * s.hx * (top ? 0.6 : 0.9), top ? 0.72 : -0.24, (i & 2 ? 1 : -1) * s.hz * (top ? 0.35 : 0.95)).applyQuaternion(this.quat);
      const x = this.pos.x + v1.x, y = this.pos.y + v1.y, z = this.pos.z + v1.z, h = this.world.ground(x, z).h;
      if (y < h) {
        const e = 0.4;
        nrm.set(h - this.world.ground(x + e, z).h, e, h - this.world.ground(x, z + e).h).normalize();
        this.pos.y += Math.min(h - y, 0.25) * 0.5;
        pt.copy(v1);
        const j = this.contactImpulse(nrm, pt, 0.05, 0.35);
        if (j > 5000) this.hits.push({ impulse: j, x, y: h, z });
      }
    }
  }

  /** Separates the car from an obstacle and applies the crash impulse; n points towards the car. */
  resolve(nx: number, nz: number, depth: number, px: number, pz: number, ovx = 0, ovz = 0, massRatio = 1) {
    this.pos.x += nx * depth * massRatio; this.pos.z += nz * depth * massRatio;
    this.vel.x -= ovx; this.vel.z -= ovz;
    nrm.set(nx, 0, nz); pt.set(px - this.pos.x, 0, pz - this.pos.z);
    const j = this.contactImpulse(nrm, pt, 0.12, 0.3) ;
    if (massRatio < 1) { this.vel.addScaledVector(nrm, (-j / this.spec.mass) * (1 - massRatio)); }
    this.vel.x += ovx; this.vel.z += ovz;
    if (j > 700) { this.hits.push({ impulse: j * massRatio, x: px, y: this.pos.y, z: pz }); this.damage = Math.min(1, this.damage + j / 60000); }
    return j;
  }

  private collide() {
    const s = this.spec, W = this.world, hx = s.hx, hz = s.hz;
    const yaw = this.yaw(), c = Math.cos(yaw), sn = Math.sin(yaw);
    W.collidersNear(this.pos.x, this.pos.z, this.near);
    for (const o of this.near) {
      if (this.pos.y - 0.4 > o.y1 || this.pos.y + 0.7 < o.y0) continue;
      const dx = this.pos.x - o.x, dz = this.pos.z - o.z;
      if (o.kind === 0) {
        // circle in car space
        const lx = -dx * c + dz * sn, lz = -dx * sn - dz * c;
        const qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz);
        const ex = qx - lx, ez = qz - lz, d = Math.hypot(ex, ez);
        if (d > o.hx) continue;
        let nx: number, nz: number, depth: number;
        if (d > 1e-4) { nx = ex / d; nz = ez / d; depth = o.hx - d; }
        else { const a = hx - Math.abs(lx), b = hz - Math.abs(lz); if (a < b) { nx = -Math.sign(lx) || 1; nz = 0; depth = a + o.hx; } else { nx = 0; nz = -Math.sign(lz) || 1; depth = b + o.hx; } }
        this.resolve(nx * c + nz * sn, -nx * sn + nz * c, depth, o.x, o.z);
      } else {
        const r = boxBox(this.pos.x, this.pos.z, hx, hz, c, sn, o.x, o.z, o.hx, o.hz, o.c, o.s);
        if (r) this.resolve(r.nx, r.nz, r.depth, r.px, r.pz);
      }
    }
    // guard rails
    for (let i = 0; i < 4; i++) {
      const ox = (i & 1 ? 1 : -1) * hx, oz = (i & 2 ? 1 : -1) * hz;
      const x = this.pos.x + ox * c + oz * sn, z = this.pos.z - ox * sn + oz * c;
      const g = W.ground(x, z);
      if (g.road < 0) continue;
      const lat = Math.abs(g.lat), line = ROAD_HW + 0.55;
      if (lat < line || lat > line + 1.6) continue;
      const r = W.roads[g.road], sg = Math.sign(g.lat), k = g.idx;
      if (!(sg < 0 ? r.railL : r.railR)[k] || this.pos.y > r.y[k] + 1.5 || this.pos.y < r.y[k] - 0.6) continue;
      const pg = W.ground(this.pos.x, this.pos.z);
      if (pg.road >= 0 && Math.abs(pg.lat) > line + 0.3) continue;
      this.resolve(r.tz[k] * sg, -r.tx[k] * sg, lat - line, x, z);
    }
  }
  yaw() { fwd.set(0, 0, -1).applyQuaternion(this.quat); return Math.atan2(-fwd.x, -fwd.z); }

  matrix(alpha: number, m: Matrix4, p: Vector3, q: Quaternion) {
    p.lerpVectors(this.prevPos, this.pos, alpha); q.slerpQuaternions(this.prevQuat, this.quat, alpha);
    return m.compose(p, q, v1.set(1, 1, 1));
  }
}

const out = { nx: 0, nz: 0, depth: 0, px: 0, pz: 0 };
/** 2D oriented box overlap; local x axis = (c,-s), local z axis = (s,c) in (x,z). Normal points from B to A. */
export function boxBox(ax: number, az: number, ahx: number, ahz: number, ac: number, as: number, bx: number, bz: number, bhx: number, bhz: number, bc: number, bs: number) {
  const dx = ax - bx, dz = az - bz;
  const axes = [[ac, -as], [as, ac], [bc, -bs], [bs, bc]];
  let best = 1e9;
  for (const [x, z] of axes) {
    const ra = ahx * Math.abs(x * ac - z * as) + ahz * Math.abs(x * as + z * ac);
    const rb = bhx * Math.abs(x * bc - z * bs) + bhz * Math.abs(x * bs + z * bc);
    const d = dx * x + dz * z, o = ra + rb - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) { best = o; const sg = d >= 0 ? 1 : -1; out.nx = x * sg; out.nz = z * sg; out.depth = o; }
  }
  // contact: average of corners of each box inside the other
  let px = 0, pz = 0, n = 0;
  for (let i = 0; i < 4; i++) {
    const sx = i & 1 ? 1 : -1, sz = i & 2 ? 1 : -1;
    let x = ax + sx * ahx * ac + sz * ahz * as, z = az - sx * ahx * as + sz * ahz * ac;
    let rx = x - bx, rz = z - bz;
    if (Math.abs(rx * bc - rz * bs) <= bhx + 0.05 && Math.abs(rx * bs + rz * bc) <= bhz + 0.05) { px += x; pz += z; n++; }
    x = bx + sx * bhx * bc + sz * bhz * bs; z = bz - sx * bhx * bs + sz * bhz * bc;
    rx = x - ax; rz = z - az;
    if (Math.abs(rx * ac - rz * as) <= ahx + 0.05 && Math.abs(rx * as + rz * ac) <= ahz + 0.05) { px += x; pz += z; n++; }
  }
  if (n) { out.px = px / n; out.pz = pz / n; } else { out.px = ax - out.nx * ahx; out.pz = az - out.nz * ahx; }
  return out;
}
