// AI traffic: cars drive the grid road network with lane keeping, speed
// control and car-following. Uses real Car Design Studio GLBs (lighter models).
import * as THREE from 'three';
import { loadCar } from './cars.js';

const LANE = 3.6;          // lane offset from centreline (right-hand traffic)
const SPEED = { min: 8, max: 16 };

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Traffic {
  constructor(scene, world, manifest) {
    this.scene = scene;
    this.world = world;
    this.cars = [];
    this.rnd = mulberry32(4242);
    // lighter GLBs for traffic (tris in manifest)
    this.pool = ['tidewater-63', 'tamarack-62', 'aeris-r09', 'regalia-l08', 'lumen-c05', 'vane-02']
      .filter((s) => manifest.some((m) => m.slug === s));
    this.manifest = manifest;
    this.count = 9;
  }

  async init() {
    const rigData = {};
    for (const slug of this.pool) {
      rigData[slug] = {
        auto: await (await fetch(`assets/cars/${slug}/rig_auto.json`)).json().catch(() => null),
        studio: await (await fetch(`assets/cars/${slug}/rig.json`)).json().catch(() => null),
      };
    }
    for (let i = 0; i < this.count; i++) {
      const slug = this.pool[i % this.pool.length];
      try {
        const rig = await loadCar(slug, rigData[slug].auto, rigData[slug].studio, {
          tag: `ai${i}`, noLights: true,
        });
        // paint override: tint paint materials per car for variety
        const tint = new THREE.Color().setHSL(this.rnd(), 0.55, 0.32 + this.rnd() * 0.35);
        for (const m of rig.roles.paint) {
          if (m.color) { m.color.copy(tint); }
        }
        rig.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
        this.scene.add(rig.root);
        const route = this.makeRoute();
        const car = {
          slug, rig,
          route, leg: 0,
          pos: new THREE.Vector3(),
          heading: 0,
          speed: SPEED.min + this.rnd() * (SPEED.max - SPEED.min),
          targetSpeed: 12,
          wheelSpin: 0,
          steer: 0,
          heightOff: 0,
        };
        this.placeOnRoute(car, true);
        this.cars.push(car);
      } catch (e) {
        console.warn('traffic spawn failed', slug, e);
      }
    }
  }

  /** random route: sequence of grid intersections */
  makeRoute() {
    const r = this.rnd;
    const xs = this.world.roadsX;
    const zs = this.world.roadsZ;
    const nodes = [];
    let xi = Math.floor(r() * xs.length);
    let zi = Math.floor(r() * zs.length);
    const steps = 5 + Math.floor(r() * 5);
    nodes.push([xi, zi]);
    let dir = r() < 0.5 ? 0 : 1; // 0: along x, 1: along z
    for (let i = 0; i < steps; i++) {
      if (dir === 0) {
        xi += r() < 0.5 ? 1 : -1;
        xi = Math.max(0, Math.min(xs.length - 1, xi));
      } else {
        zi += r() < 0.5 ? 1 : -1;
        zi = Math.max(0, Math.min(zs.length - 1, zi));
      }
      nodes.push([xi, zi]);
      // turn sometimes
      if (r() < 0.45) dir = 1 - dir;
    }
    return nodes;
  }

  /** waypoint in world space for route leg i -> i+1, right-hand lane */
  waypoint(route, leg) {
    const xs = this.world.roadsX, zs = this.world.roadsZ;
    const [ax, az] = route[leg];
    const [bx, bz] = route[leg + 1];
    const x1 = xs[ax], z1 = zs[az], x2 = xs[bx], z2 = zs[bz];
    const dx = Math.sign(x2 - x1), dz = Math.sign(z2 - z1);
    // travel direction; right-hand lane offset: right = dir rotated -90 (x,z)->(z? ) for y-up: right of (dx,dz) = (dz? )
    // forward f=(dx,dz); right r = (f.z, -f.x)?? cross(f, up)=(dz*? ) ... in xz plane with y up: right = (fz, -fx) rotated... use r=( -dz, dx )? check: f=+x(1,0): right should be -z? driving +x, right-hand side is -z? facing +x, up +y: right = f × up? no: right = forward × up = (1,0,0)×(0,1,0)=(0,0,-1)... wait (1,0,0)×(0,1,0) = (0*0-0*1, 0*0-1*0, 1*1-0*0)=(0,0,1)=+z?? cross formula: a×b = (a2b3-a3b2, a3b1-a1b3, a1b2-a2b1) with a=(1,0,0),b=(0,1,0): (0*0-0*1, 0*0-1*0, 1*1-0*0) = (0,0,1). Hmm forward×up = +z when forward=+x,up=+y. Facing +x with up +y: right hand... rotate: +x forward, +y up → +z is to the LEFT? Standard: in right-handed coords with y up, facing +x → left is +z? Let me think: facing -z (default three camera): right = +x ✓. forward=-z: (-0,0,-1)×(0,1,0) = (0*0-(-1)*1, (-1)*0-0*0, 0*1-0*0)=(1,0,0)=+x ✓ right. So right = forward × up. For f=(1,0,0): right=(0,0,1)?? computed above (0,0,1). Facing +x: right = +z?? Verify intuitively: face +x (east), up +y (sky): right hand points... south = -z? In right-handed: x east, y up, z south? if z is south then facing east, right = south = -z. Hmm but math gave +z. Coordinate check: right-handed: x×y=z. If x=east, y=up then z = x×y = east×up = ... east×up: with x=east,y=up,z=x×y. east×up direction: use north-east-up system: standard three.js: x right, y up, z toward viewer. Facing -z (out of screen... camera looks -z meaning object in front at -z): right = +x ✓. My formula right=f×up with f=(0,0,-1): (0,0,-1)×(0,1,0) = (0*0-(-1)*1, (-1)*0-0*0, 0*1-0*0) = (1,0,0) ✓. Now f=+x=(1,0,0): right=(1,0,0)×(0,1,0)=(0*0-0*1,0*0-1*0,1*1-0*0)=(0,0,1). So facing +x, right = +z. OK so in three.js coords facing east(+x): right is +z (which is "south" if we call -z north... whatever) — formula right=(fz*? ) general: f=(fx,0,fz): f×up = (fx,0,fz)×(0,1,0) = (0*0-fz*1, fz*0-fx*0, fx*1-0*0) = (-fz, 0, fx). Check f=(0,0,-1): (-(-1),0,0)=(1,0,0) ✓. So right = (-fz, fx).
    const fdx = dx, fdz = dz;
    const rx = -fdz, rz = fdx;
    const px = x1 + fdx * 0 + rx * LANE * 0; // start at node, offset lane
    // lane centre along the segment: offset perpendicular
    const segLen = Math.abs(x2 - x1) + Math.abs(z2 - z1);
    // build full waypoint list per leg: entry -> exit with lane offset
    return {
      from: new THREE.Vector3(x1, 0, z1),
      to: new THREE.Vector3(x2, 0, z2),
      dir: new THREE.Vector2(fdx, fdz),
      right: new THREE.Vector2(rx, rz),
      len: segLen,
    };
  }

  placeOnRoute(car, initial = false) {
    const leg = car.leg;
    const wp = this.waypoint(car.route, leg);
    const t = initial ? this.rnd() : 0.02;
    const p = wp.from.clone().lerp(wp.to, t);
    p.x += wp.right.x * LANE;
    p.z += wp.right.y * LANE;
    p.y = this.world.heightAt(p.x, p.z) + car.heightOff;
    car.pos.copy(p);
    car.heading = Math.atan2(wp.dir.x, wp.dir.y); // yaw: forward +Z convention? see below
    car.seg = wp;
    car.segT = t;
    car.segLen = Math.max(1, wp.len);
  }

  update(dt, playerPos) {
    for (const car of this.cars) {
      const wp = car.seg;
      if (!wp) { this.placeOnRoute(car, true); continue; }

      // --- car following: look ahead for player or AI ---
      let wantSpeed = car.targetSpeed;
      const ahead = this.aheadObstacle(car, playerPos);
      if (ahead !== null) wantSpeed = Math.min(wantSpeed, Math.max(0, (ahead - 9) * 1.6));
      // slow for turns at intersections (end of segment)
      const remain = (1 - car.segT) * car.segLen;
      if (remain < 16) wantSpeed = Math.min(wantSpeed, 6 + remain * 0.35);

      const accel = wantSpeed > car.speed ? 5.5 : -11;
      car.speed += Math.max(-14, Math.min(6, accel)) * dt;
      car.speed = Math.max(0, car.speed);

      // advance along segment (right-hand lane)
      car.segT += (car.speed * dt) / car.segLen;
      while (car.segT >= 1) {
        car.segT -= 1;
        car.leg++;
        if (car.leg >= car.route.length - 1) {
          car.route = this.makeRoute();
          car.leg = 0;
          car.targetSpeed = SPEED.min + this.rnd() * (SPEED.max - SPEED.min);
        }
        this.placeOnRoute(car, false);
        break;
      }
      const seg = car.seg;
      const p = seg.from.clone().lerp(seg.to, Math.min(1, car.segT));
      p.x += seg.right.x * LANE;
      p.z += seg.right.y * LANE;
      p.y = this.world.heightAt(p.x, p.z) + car.heightOff;
      // heading toward segment dir (smooth)
      const targetHeading = Math.atan2(seg.dir.x, seg.dir.y);
      let dh = targetHeading - car.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      car.heading += dh * Math.min(1, dt * 5);
      car.steer = THREE.MathUtils.clamp(dh * 1.4, -0.4, 0.4);

      car.pos.lerp(p, Math.min(1, dt * 12));
      car.pos.y = p.y;

      // apply to rig
      const root = car.rig.root;
      root.position.copy(car.pos);
      root.rotation.set(0, car.heading, 0);
      // wheels
      car.wheelSpin += (car.speed / Math.max(0.2, car.rig.dims.wheelRadius || 0.33)) * dt;
      for (const key of ['FL', 'FR', 'RL', 'RR']) {
        const c = car.rig.corners[key];
        if (!c || !c.apply) continue;
        c.apply(c.front ? car.steer : 0, car.wheelSpin, 0);
      }
    }
  }

  /** distance ahead to nearest obstacle (player or AI), or null */
  aheadObstacle(car, playerPos) {
    const fwd = new THREE.Vector2(Math.sin(car.heading), Math.cos(car.heading));
    let best = null;
    const check = (x, z) => {
      const dx = x - car.pos.x, dz = z - car.pos.z;
      const ahead = dx * fwd.x + dz * fwd.y;
      if (ahead > 0 && ahead < 60) {
        const lat = Math.abs(dx * fwd.y - dz * fwd.x);
        if (lat < 3.4) { if (best === null || ahead < best) best = ahead; }
      }
    };
    check(playerPos.x, playerPos.z);
    for (const o of this.cars) if (o !== car) check(o.pos.x, o.pos.z);
    return best;
  }

  /** nearest traffic car to a point (for minimap) */
  nearest(pos) {
    let best = null, bd = 1e9;
    for (const c of this.cars) {
      const d = c.pos.distanceToSquared(pos);
      if (d < bd) { bd = d; best = c; }
    }
    return best ? { dist: Math.sqrt(bd), car: best } : null;
  }
}
