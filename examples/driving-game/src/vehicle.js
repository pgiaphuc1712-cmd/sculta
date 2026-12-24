// Realistic vehicle dynamics: rigid body + 4-wheel raycast suspension +
// combined-slip (Pacejka-style) tire model + engine/gearbox/drivetrain +
// aerodynamics + anti-roll bars + OBB collisions against the world.
import * as THREE from 'three';
import { torqueAt } from './specs.js';

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
const WHEEL_INERTIA = 1.35;      // kg m^2 per wheel (incl. brake disc)
const SUBSTEP = 1 / 120;

// Pacejka-ish coefficients
const B_LONG = 11, C_LONG = 1.62, D_LONG = 1.0;
const B_LAT = 8.2, C_LAT = 1.38, D_LAT = 1.0;
const KAPPEAK = 0.14;            // slip ratio at peak longitudinal force
const ALPHA_PEAK = 0.13;         // slip angle (rad) at peak lateral force

// grip (mu) and rolling resistance (crr) per surface. cobble = historic
// setts, plaza = stone paving, water = river bed (cars bog down and crawl).
const SURFACE_MU = {
  asphalt: 1.0, sidewalk: 0.9, cobble: 0.88, plaza: 0.95, dirt: 0.78, grass: 0.55, gravel: 0.7, water: 0.3,
};
const SURFACE_CRR = {
  asphalt: 0.014, sidewalk: 0.018, cobble: 0.024, plaza: 0.017, dirt: 0.045, grass: 0.07, gravel: 0.05, water: 0.35,
};

export class Vehicle {
  constructor(spec, rig, world) {
    this.spec = spec;
    this.rig = rig;
    this.world = world;
    const dims = rig.dims;
    this.dims = dims;

    this.mass = spec.mass;
    const L = dims.length, W = dims.width, H = dims.height;
    // body inertia (box approximation, body frame: +Z forward, +Y up)
    const m = this.mass;
    this.I = new THREE.Vector3(
      (m / 12) * (H * H + W * W) * 1.15, // roll (X)
      (m / 12) * (H * H + L * L) * 1.25, // yaw  (Y)
      (m / 12) * (W * W + L * L) * 1.05, // pitch (Z)
    );

    // suspension tuning from corner weights (natural freq ~1.9 Hz road, ~2.4 Hz race)
    const race = spec.mu >= 1.4;
    const f0 = race ? 2.35 : (spec.travel ? 2.15 : 1.9);
    const zeta = race ? 0.42 : 0.34;
    const restLen = spec.travel || 0.22;
    const compStatic = GRAVITY / Math.pow(2 * Math.PI * f0, 2); // ride-height compression at rest

    // wheel mounts in body space (root space: +Z forward).
    // Mount = authored wheel centre raised to the suspension top, so the car
    // rests exactly at its authored pose (compression = compStatic).
    this.wheels = [];
    const keys = ['FL', 'FR', 'RL', 'RR'];
    const yawModel = rig.modelYaw || 0;
    for (const key of keys) {
      const c = rig.corners[key];
      if (!c) continue;
      const mount = c.centre.clone();
      mount.y += restLen - compStatic;
      mount.applyAxisAngle(new THREE.Vector3(0, 1, 0), yawModel);
      this.wheels.push({
        key,
        front: key.startsWith('F'),
        left: key.endsWith('L'),
        drive: spec.drive === 'awd' || (spec.drive === 'rwd' ? !key.startsWith('F') : key.startsWith('F')),
        mount,                       // suspension-top force point, relative to CoG, body space
        radius: c.radius || dims.wheelRadius,
        restLen,
        minLen: 0.05,
        compStatic,
        k: 0, c: 0,
        compression: compStatic, prevSpringLen: restLen - compStatic,
        contact: false, groundY: 0, surface: 'asphalt',
        Fz: 0, Fx: 0, Fy: 0,
        omega: 0, spin: 0,           // wheel angular vel (rad/s), visual angle
        steer: 0,
        skid: 0,
      });
    }
    for (const w of this.wheels) {
      const corner = (m * GRAVITY) / 4;
      w.k = (corner / GRAVITY) * Math.pow(2 * Math.PI * f0, 2);
      w.c = 2 * zeta * Math.sqrt(w.k * (corner / GRAVITY));
    }
    // anti-roll stiffness
    this.karb = (m * GRAVITY) / 4 * 9; // N per m of travel diff
    this.abs = !!spec.abs;
    this.tc = !!spec.tc;

    // state
    this.pos = new THREE.Vector3(0, 0.6, 0);
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.angVel = new THREE.Vector3(); // world frame
    this.speed = 0;

    // powertrain
    this.rpm = spec.ev ? 0 : spec.idle;
    this.gear = 1;                   // 0 = neutral, -1 = reverse
    this.gearIdx = 0;                // index into gears
    this.autoMode = true;
    this.shiftTimer = 0;
    this.clutch = 1;
    this.limiterCut = 0;

    // controls (set externally each frame)
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.steerAngle = 0;
    this.absActive = false;
    this.tcActive = false;
    this.tcFactor = 1;
    this.escActive = false;
    this.engineLoad = 0;
    this.wheelSlipAvg = 0;
    this.impact = 0;                 // set on collision, consumed by audio
    this.traveled = 0;
    this.odometer = 0;
    this.surface = 'asphalt';
    this.airborne = true;

    // events
    this.onShift = null;
    this.onBackfire = null;
    this.onImpact = null;
    this.onTireSkid = null;

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, 1, 0);
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
  }

  reset(pos, yaw = 0) {
    this.pos.copy(pos);
    this.quat.setFromAxisAngle(this._up, yaw);
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    this.rpm = this.spec.ev ? 0 : this.spec.idle;
    this.gearIdx = 0;
    this.gear = 1;
    for (const w of this.wheels) { w.omega = 0; w.compression = w.compStatic; w.kappa = 0; w.esc = 0; }
    this.impact = 0;
  }

  get forwardSpeed() {
    this._fwd.set(0, 0, 1).applyQuaternion(this.quat);
    return this.vel.dot(this._fwd);
  }

  /** one fixed physics step (dt = SUBSTEP) */
  step(dt) {
    const spec = this.spec;
    const world = this.world;
    const q = this.quat;

    // body axes
    const fwd = this._fwd.set(0, 0, 1).applyQuaternion(q);
    const right = this._right.set(1, 0, 0).applyQuaternion(q);
    const up = this._v.set(0, 1, 0).applyQuaternion(q);

    const vFwd = this.vel.dot(fwd);
    const vLat = this.vel.dot(right);
    this.speed = this.vel.length();
    this.surface = world.surfaceAt(this.pos.x, this.pos.z);

    // steering: speed-sensitive lock
    const steerMax = 0.56 / (1 + Math.abs(vFwd) * 0.045);
    const targetSteer = this.input.steer * Math.max(0.16, steerMax);
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 9);
    for (const w of this.wheels) w.steer = w.front ? this.steerAngle : 0;

    // ---------- electronic stability control ----------
    // brake the side opposite an excessive yaw rate (real-world ESC)
    const expectedYaw = Math.abs(vFwd) > 2
      ? (vFwd * this.steerAngle) / Math.max(1.6, this.dims.wheelbase * 0.9)
      : 0;
    const yawErr = this.angVel.y - expectedYaw;
    this.escActive = false;
    if (this.speed > 5 && Math.abs(yawErr) > 0.42) {
      this.escActive = true;
      const escT = Math.min(spec.brake * 0.55, (Math.abs(yawErr) - 0.42) * spec.brake * 1.6);
      for (const w of this.wheels) {
        const isLeft = w.key[1] === 'L';
        // braking the left side yields positive yaw — counter spinning-left on the right side
        const onSide = yawErr > 0 ? !isLeft : isLeft;
        w.esc = onSide ? escT * (w.front ? 1 : 0.35) : 0;
      }
    } else {
      for (const w of this.wheels) w.esc = 0;
    }

    // ---------- suspension + tire forces ----------
    const force = this._v2.set(0, -this.mass * GRAVITY, 0); // gravity (start with gravity, add rest)
    const torque = new THREE.Vector3();
    let contacts = 0;
    let slipSum = 0;

    const carUp = up;

    for (const w of this.wheels) {
      const mountW = this.pos.clone().add(w.mount.clone().applyQuaternion(q));
      const groundY = world.heightAt(mountW.x, mountW.z);
      const surface = world.surfaceAt(mountW.x, mountW.z);
      w.surface = surface;

      // spring length along -carUp from mount to wheel centre
      const distToGround = (mountW.y - groundY);           // along world Y (approx)
      const springLen = distToGround - w.radius;
      const inContact = springLen <= w.restLen && springLen > -w.radius; // wheel can't pass through ground

      let Fz = 0;
      if (inContact) {
        contacts++;
        const sLen = Math.max(w.minLen, springLen);
        const comp = w.restLen - sLen;
        const dComp = (w.prevSpringLen - sLen) / dt; // compression rate
        Fz = w.k * comp + w.c * Math.max(-2, Math.min(4, dComp));
        Fz = Math.max(0, Math.min(Fz, this.mass * GRAVITY * 2.2));
        w.contact = true;
        w.compression = comp;
        w.groundY = groundY;
      } else {
        w.contact = false;
        w.compression = Math.max(0, w.compression - dt * 2);
        Fz = 0;
      }
      w.prevSpringLen = inContact ? Math.max(w.minLen, springLen) : w.restLen;
      w.Fz = Fz;

      // suspension force acts along the ground normal (crowned/sloped roads
      // push the car back toward the centre instead of only vertically)
      if (Fz > 0) {
        const e = 0.5;
        const dhdx = (world.heightAt(mountW.x + e, mountW.z) - world.heightAt(mountW.x - e, mountW.z)) / (2 * e);
        const dhdz = (world.heightAt(mountW.x, mountW.z + e) - world.heightAt(mountW.x, mountW.z - e)) / (2 * e);
        const n = w._n || (w._n = new THREE.Vector3());
        n.set(-dhdx, 1, -dhdz).normalize();
        const fUp = n.clone().multiplyScalar(Fz);
        // apply at mount point relative to CoG
        const r = w.mount.clone().applyQuaternion(q);
        force.add(fUp);
        torque.add(r.clone().cross(fUp));
      }

      // ---------- tire forces ----------
      if (Fz > 1) {
        // wheel basis: steer about carUp
        const ws = w.steer;
        const wheelFwd = fwd.clone().multiplyScalar(Math.cos(ws)).add(right.clone().multiplyScalar(Math.sin(ws)));
        const wheelRight = right.clone().multiplyScalar(Math.cos(ws)).sub(fwd.clone().multiplyScalar(Math.sin(ws)));
        // project onto ground plane (world up)
        wheelFwd.y = 0; wheelFwd.normalize();
        wheelRight.y = 0; wheelRight.normalize();

        const vAtContact = this.vel.clone()
          .add(this.angVel.clone().cross(carUp.clone().multiplyScalar(0))) // CoG vel (contact lever handled via torque below)
        ;
        // velocity of contact point: v + ω × r (r from CoG to contact)
        const rC = w.mount.clone().applyQuaternion(q).add(carUp.clone().multiplyScalar(-(w.restLen - w.compression)));
        const vCP = this.vel.clone().add(this.angVel.clone().cross(rC));
        const vLong = vCP.dot(wheelFwd);
        const vLatC = vCP.dot(wheelRight);

        // slip
        const R = w.radius;
        const denom = Math.max(Math.abs(vLong), 1.2);
        const kappa = (w.omega * R - vLong) / denom;
        const alpha = Math.atan2(vLatC, Math.max(Math.abs(vLong), 0.8));

        const muSurf = (SURFACE_MU[surface] ?? 1) * spec.mu;
        const loadSens = 1 - 0.00012 * Math.max(0, Fz - this.mass * GRAVITY / 4);
        const mu = muSurf * loadSens;

        // handbrake locks rear
        const hb = this.input.handbrake && !w.front;
        let kEff = kappa, aEff = alpha;
        if (hb) { kEff = Math.max(kEff, -0.5); aEff = Math.sign(aEff || 1) * 0.35; }

        // normalized slip -> magic formula
        const sx = kEff / KAPPEAK;
        const sy = aEff / ALPHA_PEAK;
        const mag = Math.hypot(sx, sy) || 1e-6;
        const fxN = D_LONG * Math.sin(C_LONG * Math.atan(B_LONG * mag));
        const fyN = D_LAT * Math.sin(C_LAT * Math.atan(B_LAT * mag));

        let Fx = mu * Fz * fxN * (sx / mag);
        let Fy = -mu * Fz * fyN * (sy / mag); // opposes lateral slip

        // friction circle
        const maxF = mu * Fz * 1.02;
        const magF = Math.hypot(Fx, Fy);
        if (magF > maxF) { const s = maxF / magF; Fx *= s; Fy *= s; }

        // ABS: release brake pressure when locking
        w.skid = Math.min(1, Math.abs(kEff) * 1.6 + Math.abs(sy) * 0.28);
        w.kappa = kEff;
        slipSum += w.skid;

        // ---------- wheel spin dynamics ----------
        let Tdrive = 0;
        const gearRatio = this.currentRatio;
        const final = spec.final;
        if (w.drive && this.gear !== 0 && this.clutch > 0.02) {
          // torque delivered through drivetrain (split among driven wheels)
          const drivenCount = this.wheels.filter((x) => x.drive).length;
          const eff = spec.efficiency ?? 0.9;
          // gearRatio (= currentRatio) already includes the final drive
          Tdrive = (this.engineTorque * Math.max(0, this.clutch) * gearRatio * eff) / drivenCount;
          if (this.spec.ev) Tdrive = (this.evTorque * Math.max(0, this.clutch)) / drivenCount;
        }
        let Tbrake = 0;
        const brakeCmd = this.input.brake;
        // spec.brake is scaled up: catalogue figures are chassis-level, we need
        // per-wheel torque capable of reaching the tyre limit (~1.1 g).
        let bT = brakeCmd * spec.brake * 1.7 / this.wheels.length;
        if (this.abs && brakeCmd > 0 && kappa < -0.28) { bT *= 0.35; this.absActive = true; }
        if (hb) bT = Math.max(bT, spec.brake * 0.85 / this.wheels.length);
        Tbrake = bT + (w.esc || 0);
        if (w.contact === false) Tbrake *= 0.2;

        // engine braking when off throttle in gear
        const rollingResist = SURFACE_CRR[surface] * Fz * R;

        let dOmega = (Tdrive - Fx * R - Math.sign(w.omega) * (rollingResist + Tbrake) - w.omega * 0.05) / WHEEL_INERTIA;
        if (Math.abs(w.omega) < 0.05 && Tdrive < Tbrake + rollingResist) {
          // hold still under brake
          if (Tdrive < Tbrake) w.omega = 0;
          else w.omega += dOmega * dt;
        } else {
          w.omega += dOmega * dt;
        }
        if (hb && Math.abs(w.omega) < 1.5 && brakeCmd < 0.1) w.omega *= 0.9;

        // rolling constraint blend at very low slip (avoid drift when parked)
        if (Math.abs(vLong) < 2 && !hb && brakeCmd < 0.05 && Math.abs(w.omega) * R < 3) {
          const target = vLong / R;
          w.omega += (target - w.omega) * Math.min(1, dt * 6);
        }

        // apply tire forces at contact point
        const contactForce = wheelFwd.clone().multiplyScalar(Fx).add(wheelRight.clone().multiplyScalar(Fy));
        force.add(contactForce);
        const rF = rC.clone();
        torque.add(rF.cross(contactForce));
      } else {
        // free wheel deceleration (air / brake drag)
        w.omega *= (1 - dt * 0.4);
        w.skid = 0;
      }
    }

    this.airborne = contacts === 0;
    this.wheelSlipAvg = this.wheels.length ? slipSum / this.wheels.length : 0;

    // ---------- anti-roll bars ----------
    const pair = (a, b) => {
      const wa = this.wheels.find((w) => w.key === a), wb = this.wheels.find((w) => w.key === b);
      if (!wa || !wb || !wa.contact || !wb.contact) return;
      const diff = wa.compression - wb.compression;
      const f = diff * this.karb;
      const rA = wa.mount.clone().applyQuaternion(q);
      const rB = wb.mount.clone().applyQuaternion(q);
      torque.add(rA.cross(carUp.clone().multiplyScalar(f)));
      torque.add(rB.cross(carUp.clone().multiplyScalar(-f)));
    };
    pair('FL', 'FR'); pair('RL', 'RR');

    // ---------- aerodynamics ----------
    const v2 = this.speed * this.speed;
    const drag = 0.5 * AIR_DENSITY * spec.cd * spec.area * v2;
    force.add(this.vel.clone().normalize().multiplyScalar(-drag * Math.min(1, this.speed / 0.5)));
    // downforce per axle (acts along -carUp at axle points)
    const dfF = 0.5 * AIR_DENSITY * spec.clA[0] * v2;
    const dfR = 0.5 * AIR_DENSITY * spec.clA[1] * v2;
    const axleF = new THREE.Vector3(0, 0, this.dims.wheelbase / 2).applyQuaternion(q);
    const axleR = new THREE.Vector3(0, 0, -this.dims.wheelbase / 2).applyQuaternion(q);
    torque.add(axleF.cross(carUp.clone().multiplyScalar(-dfF)));
    torque.add(axleR.cross(carUp.clone().multiplyScalar(-dfR)));
    force.add(carUp.clone().multiplyScalar(-(dfF + dfR)));

    // ---------- engine / gearbox ----------
    this.updatePowertrain(dt, vFwd);

    // ---------- collisions ----------
    this.resolveCollisions(fwd, right, up);

    // ---------- integrate linear ----------
    this.vel.addScaledVector(force, dt / this.mass);
    // rolling resistance / surface drag when no input (grass drag)
    if (this.surface !== 'asphalt' && contacts > 0) {
      const extra = (SURFACE_CRR[this.surface] ?? 0.02) * this.mass * GRAVITY * 0.6;
      if (this.speed > 0.05) this.vel.addScaledVector(this.vel.clone().normalize(), -extra * dt / this.mass);
    }

    this.pos.addScaledVector(this.vel, dt);

    // ---------- integrate angular ----------
    // world torque -> body frame
    const invQ = q.clone().invert();
    const tBody = torque.applyQuaternion(invQ);
    const wBody = this.angVel.applyQuaternion(invQ);
    wBody.x += (tBody.x / this.I.x) * dt;
    wBody.y += (tBody.y / this.I.y) * dt;
    wBody.z += (tBody.z / this.I.z) * dt;
    // damping
    wBody.multiplyScalar(1 - dt * 0.45);
    this.angVel.copy(wBody.applyQuaternion(q));

    const w = this.angVel;
    const wLen = w.length();
    if (wLen > 1e-6) {
      const dq = new THREE.Quaternion().setFromAxisAngle(w.clone().normalize(), wLen * dt);
      this.quat.premultiply(dq).normalize();
    }

    // keep above ground even without wheel contact (crash recovery).
    // equilibrium CoG sits at ground level (model origin = wheel contact plane),
    // so only intervene when genuinely sunk into the terrain.
    const gy = world.heightAt(this.pos.x, this.pos.z);
    const minY = gy - 0.06;
    if (this.pos.y < minY) {
      this.pos.y = minY;
      if (this.vel.y < 0) this.vel.y *= -0.15;
    }

    // odometer
    this.odometer += Math.abs(vFwd) * dt;
    this.traveled = vFwd;

    // visual steering smoothing done in sync()
    this._prevVLong = vFwd;
  }

  get currentRatio() {
    const s = this.spec;
    if (this.gear === -1) return -s.gears[0] * s.final * 0.85;
    if (this.gear === 0) return 0;
    return s.gears[this.gearIdx] * s.final;
  }

  get engineTorque() {
    const s = this.spec;
    const rpm = this.rpm;
    if (rpm > s.redline + 200) return 0;
    let t = torqueAt(s, rpm);
    // throttle modulation + engine braking
    const th = this.input.throttle;
    const braking = (1 - th) * (rpm / s.redline) * (s.ev ? 30 : 90);
    t = t * th * (this.tcFactor ?? 1) - braking * (th < 0.2 ? 1 : 0.25);
    // rev limiter fuel-cut (no torque, not engine braking)
    if (this.limiterCut > 0) t = 0;
    return Math.max(-120, t);
  }

  get evTorque() {
    const s = this.spec;
    const t = torqueAt(s, this.rpm) * this.input.throttle;
    return t;
  }

  updatePowertrain(dt, vFwd) {
    const s = this.spec;
    const wheelR = this.dims.wheelRadius;

    // average driven-wheel speed -> engine rpm (kinematic clutch)
    const driven = this.wheels.filter((w) => w.drive);
    const avgOmega = driven.length ? driven.reduce((a, w) => a + w.omega, 0) / driven.length : 0;
    const ratio = this.currentRatio;

    let targetRpm;
    if (s.ev) {
      targetRpm = Math.abs(avgOmega) * s.final * 60 / (2 * Math.PI);
      targetRpm = Math.min(targetRpm, s.redline);
      if (this.gear === 0 && this.input.throttle > 0) targetRpm = Math.min(s.redline, 3000 + this.input.throttle * 6000);
      this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 14);
      this.engineLoad = this.input.throttle;
    } else if (this.gear !== 0 && Math.abs(ratio) > 0.01) {
      targetRpm = Math.abs(avgOmega * ratio) * 60 / (2 * Math.PI);
      const minRpm = this.idleManaged(dt);
      // clutch slip at low speed
      const slipRpm = minRpm + 400;
      if (targetRpm < slipRpm) {
        this.clutch = Math.max(0.15, this.clutch + dt * (this.input.throttle > 0.1 ? 1.2 : -0.8));
        targetRpm = Math.max(targetRpm, minRpm);
        // idle governor feeds a little torque to move off
        this.rpm += (Math.max(targetRpm, minRpm) - this.rpm) * Math.min(1, dt * 6);
        if (this.input.throttle > 0.05 && this.gear !== -1) this.rpm += (slipRpm - this.rpm) * dt * 3.5;
      } else {
        this.clutch = Math.min(1, this.clutch + dt * 4);
        this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 18);
      }
    } else {
      // neutral / clutch out: free-rev with throttle
      this.clutch = 0;
      const minRpm = this.idleManaged(dt);
      const target = Math.max(minRpm, minRpm + this.input.throttle * (s.redline - minRpm) * 0.95);
      const revRate = this.input.throttle > 0.1 ? 6 : 8;
      this.rpm += (target - this.rpm) * Math.min(1, dt * revRate);
    }
    this.rpm = Math.max(s.ev ? 0 : s.idle * 0.9, Math.min(this.rpm, s.redline + 300));

    // ---------- traction control ----------
    // spec.tc=false cars (semi-slick race builds) tolerate more slip but still
    // get a fallback so they cannot pin the limiter in a permanent burnout.
    {
      const limit = this.tc ? 0.16 : 0.55;
      let slip = 0;
      for (const w of this.wheels) {
        if (w.drive && w.contact && w.kappa != null) slip = Math.max(slip, Math.abs(w.kappa));
      }
      const cutting = slip > limit && this.input.throttle > 0.25 && this.speed > 1.5;
      const floor = this.tc ? 0.3 : 0.5;
      const target = cutting ? Math.max(floor, 1 - (slip - limit) * 2.4) : 1;
      this.tcFactor += (target - this.tcFactor) * Math.min(1, dt * (cutting ? 14 : 5));
      this.tcActive = cutting;
    }

    // rev limiter state
    if (this.limiterCut > 0) this.limiterCut--;
    else if (!s.ev && this.rpm >= s.redline) { this.limiterCut = 5; }

    this.engineLoad = this.input.throttle;

    // auto gearbox
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (this.autoMode && this.gear > 0 && this.shiftTimer <= 0 && !s.ev) {
      const r = this.rpm / s.redline;
      if (r >= s.shiftUp && this.gearIdx < s.gears.length - 1 && this.input.throttle > 0.15) {
        this.gearIdx++; this.shiftTimer = 0.28; this.onShift?.(this.gearIdx + 1, false);
      } else if (r <= s.shiftDown && this.gearIdx > 0 && this.input.throttle < 0.85) {
        this.gearIdx--; this.shiftTimer = 0.24; this.onShift?.(this.gearIdx + 1, false);
        if (this.rpm / s.redline > 0.85) this.onBackfire?.();
      }
    }
    // manual shift requests handled by main via shiftUp/shiftDown
  }

  idleManaged(dt) {
    // simple idle governor
    return this.spec.idle;
  }

  shiftUp() {
    const s = this.spec;
    if (this.gear === -1) { this.gear = 1; this.gearIdx = 0; this.onShift?.(1, false); return; }
    if (this.gearIdx < s.gears.length - 1) { this.gearIdx++; this.gear = 1; this.shiftTimer = 0.2; this.onShift?.(this.gearIdx + 1, false); }
  }
  shiftDown() {
    const s = this.spec;
    if (this.gearIdx > 0) { this.gearIdx--; this.gear = 1; this.shiftTimer = 0.2; this.onShift?.(this.gearIdx + 1, false); }
  }
  toReverse() {
    if (this.forwardSpeed < 1.5) { this.gear = -1; this.gearIdx = 0; this.onShift?.('R', true); }
  }
  toForward() {
    if (this.gear === -1) { this.gear = 1; this.gearIdx = 0; this.onShift?.(1, false); }
  }
  neutral() { this.gear = 0; this.onShift?.('N', false); }

  /** manual gearbox: returns gear label for HUD */
  get gearLabel() {
    if (this.gear === -1) return 'R';
    if (this.gear === 0) return 'N';
    if (this.spec.ev) return 'D';
    return String(this.gearIdx + 1);
  }

  resolveCollisions(fwd, right, up) {
    // O(1) broad-phase: only colliders in nearby hash cells
    const R = Math.max(this.dims.length, this.dims.width) * 0.75 + 2;
    const colliders = this.world.collidersNear(this.pos.x, this.pos.z, R);
    if (!colliders.length) return;
    const half = new THREE.Vector3(this.dims.width / 2, this.dims.height / 2, this.dims.length / 2);
    const corners = [];
    for (let i = 0; i < 8; i++) {
      // model origin sits at the ground plane: OBB spans y in [0, height]
      const local = new THREE.Vector3(
        (i & 1 ? half.x : -half.x) * 0.94,
        (i & 2 ? half.y : -half.y) * 0.94 + half.y,
        (i & 4 ? half.z : -half.z) * 0.96,
      );
      corners.push(local.applyQuaternion(this.quat).add(this.pos));
    }
    // broadphase: colliders near car (already filtered by collidersNear)
    const p = this.pos;
    for (const c of colliders) {
      if (p.x < c.min[0] - R || p.x > c.max[0] + R) continue;
      if (p.z < c.min[2] - R || p.z > c.max[2] + R) continue;
      if (p.y > c.max[1] + R || p.y + this.dims.height < c.min[1] - R) continue;
      for (const cw of corners) {
        if (cw.x > c.min[0] && cw.x < c.max[0] && cw.y > c.min[1] && cw.y < c.max[1] && cw.z > c.min[2] && cw.z < c.max[2]) {
          // penetration depths to each face
          const dx = Math.min(cw.x - c.min[0], c.max[0] - cw.x);
          const dy = Math.min(cw.y - c.min[1], c.max[1] - cw.y);
          const dz = Math.min(cw.z - c.min[2], c.max[2] - cw.z);
          let nx = 0, ny = 0, nz = 0, depth;
          if (dx <= dy && dx <= dz) { depth = dx; nx = cw.x - (c.min[0] + c.max[0]) / 2 > 0 ? 1 : -1; }
          else if (dy <= dz) { depth = dy; ny = cw.y - (c.min[1] + c.max[1]) / 2 > 0 ? 1 : -1; }
          else { depth = dz; nz = cw.z - (c.min[2] + c.max[2]) / 2 > 0 ? 1 : -1; }
          const n = new THREE.Vector3(nx, ny, nz);
          // positional correction
          this.pos.addScaledVector(n, depth * 0.6);
          // impulse
          const r = cw.clone().sub(this.pos);
          const vAt = this.vel.clone().add(this.angVel.clone().cross(r));
          const vn = vAt.dot(n);
          if (vn < 0) {
            const e = 0.25;
            // effective mass at contact (approx: use linear only + angular damp)
            const j = -(1 + e) * vn * this.mass * 0.85;
            this.vel.addScaledVector(n, j / this.mass);
            // spin the car a bit from offset impact
            this.angVel.addScaledVector(r.clone().cross(n.clone().multiplyScalar(j * 0.06)), 1 / this.mass);
            const impact = Math.min(1, -vn / 14);
            if (impact > 0.08) {
              this.impact = Math.max(this.impact, impact);
              this.onImpact?.(impact, cw);
            }
            // friction: kill tangential a little
            const vTan = vAt.sub(n.clone().multiplyScalar(vn));
            this.vel.addScaledVector(vTan, -0.12 / this.mass * this.mass * 0.2);
          }
          this.angVel.multiplyScalar(0.96);
        }
      }
    }
  }

  /** sync visual rig (called each render frame) */
  sync(dt) {
    const rig = this.rig;
    rig.root.position.copy(this.pos);
    rig.root.quaternion.copy(this.quat);
    for (const w of this.wheels) {
      const c = rig.corners[w.key];
      if (!c || !c.apply) continue;
      // rolling: positive omega => rolling forward
      w.spin += w.omega * dt;
      // rigid transform of all corner parts about the wheel centre:
      // steer (yaw), spin (about spinAxis) and suspension travel (extraY)
      c.apply(w.steer, w.spin, w.compression - w.compStatic);
    }
  }
}
