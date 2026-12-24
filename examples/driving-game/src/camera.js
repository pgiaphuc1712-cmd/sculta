// Camera: chase (spring), hood, cockpit, cinematic orbit + cinematic intro.
import * as THREE from 'three';

const MODES = ['chase', 'hood', 'cockpit', 'orbit'];

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.mode = 'chase';
    this.pos = new THREE.Vector3(0, 5, -10);
    this.look = new THREE.Vector3();
    this.shake = 0;
    this.fovBase = 62;
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._cv = new THREE.Vector3();   // dedicated scratch for collision sweep —
    this._cv2 = new THREE.Vector3();  // must NOT alias _v (fwd) or the chase
                                      // camera looks backwards
    this._q = new THREE.Quaternion();
    this.orbitAngle = 0;
    this.snapNext = true;
    this.intro = 0; // >0 while cinematic intro runs
    // chase feel (fuji-drift style): smoothed trailing heading, accel surge,
    // and a small horizon bank derived from yaw rate
    this.camYaw = null;
    this._prevYaw = null;
    this._prevSpeed = 0;
    this.surge = 0;
    this._v3 = new THREE.Vector3();
  }

  cycle() {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    this.snapNext = true;
    return this.mode;
  }

  set(mode) { this.mode = mode; this.snapNext = true; }

  update(dt, vehicle, speedFrac) {
    const cam = this.camera;
    const carPos = vehicle.pos;
    const carQuat = vehicle.quat;
    const fwd = this._v.set(0, 0, 1).applyQuaternion(carQuat);
    const up = this._v2.set(0, 1, 0);

    const speed = vehicle.speed;
    const sf = Math.min(1, speed / 45);

    if (this.intro > 0) {
      // cinematic: orbit low around the car, then hand over
      this.intro -= dt;
      this.orbitAngle += dt * 0.42;
      const r = 9.5 + (1 - Math.min(1, this.intro / 5)) * 4;
      const target = new THREE.Vector3(
        carPos.x + Math.sin(this.orbitAngle) * r,
        carPos.y + 1.6 + Math.sin(this.orbitAngle * 0.6) * 0.7,
        carPos.z + Math.cos(this.orbitAngle) * r,
      );
      this.pos.lerp(target, Math.min(1, dt * 5));
      this.look.lerp(carPos.clone().add(new THREE.Vector3(0, 0.7, 0)), Math.min(1, dt * 6));
      cam.position.copy(this.pos);
      cam.lookAt(this.look);
      cam.fov += (52 - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
      if (this.intro <= 0) this.snapNext = true;
      return;
    }

    if (this.mode === 'orbit') {
      this.orbitAngle += dt * (0.25 + sf * 0.3);
      const r = 11 + sf * 4;
      const target = new THREE.Vector3(
        carPos.x + Math.sin(this.orbitAngle) * r,
        carPos.y + 3.2,
        carPos.z + Math.cos(this.orbitAngle) * r,
      );
      this.pos.lerp(target, Math.min(1, dt * 3));
      this.look.lerp(carPos, Math.min(1, dt * 5));
      cam.position.copy(this.pos);
      cam.lookAt(this.look);
      cam.fov += (55 - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'hood' || this.mode === 'cockpit') {
      const dims = vehicle.rig.dims;
      const local = this.mode === 'hood'
        ? new THREE.Vector3(0, dims.height * 0.78, dims.length * 0.12)
        : new THREE.Vector3(dims.width * -0.18, dims.height * 0.62, dims.length * 0.02);
      const world = local.applyQuaternion(carQuat).add(carPos);
      if (this.snapNext || this.mode === 'cockpit') {
        this.pos.copy(world);
        this.snapNext = false;
      } else {
        this.pos.lerp(world, Math.min(1, dt * 18));
      }
      cam.position.copy(this.pos);
      // look ahead with slight steering influence
      const lookTarget = carPos.clone()
        .addScaledVector(fwd, 22)
        .addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(carQuat), vehicle.steerAngle * -9)
        .add(new THREE.Vector3(0, dims.height * 0.35, 0));
      this.look.lerp(lookTarget, Math.min(1, dt * 10));
      cam.lookAt(this.look);
      const targetFov = 66 + sf * 20;
      cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 4);
      cam.updateProjectionMatrix();
      this.exterior = false;
      return;
    }

    // ---- chase ----
    this.exterior = true;

    // Smoothed trailing heading: the boom follows the VELOCITY direction
    // (chassis yaw when nearly stopped), filtered over time — slides and
    // snaps don't whip the view around (fuji-drift cameraYaw idea).
    const yawNow = Math.atan2(fwd.x, fwd.z);
    const vFwd = speed > 1e-3
      ? (vehicle.vel.x * fwd.x + vehicle.vel.z * fwd.z) / speed : 1;
    const velYaw = (speed > 2.5 && vFwd > 0.15)
      ? Math.atan2(vehicle.vel.x, vehicle.vel.z) : yawNow;
    if (this.camYaw === null) this.camYaw = velYaw;
    let dYaw = velYaw - this.camYaw;
    if (dYaw > Math.PI) dYaw -= Math.PI * 2;
    if (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.camYaw += dYaw * Math.min(1, dt * (2.2 + sf * 2.5));
    const trail = this._v3.set(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));

    // Acceleration surge: pull back under power, tuck in under braking.
    const accel = (speed - this._prevSpeed) / Math.max(dt, 1e-4);
    this._prevSpeed = speed;
    this.surge += (Math.max(-10, Math.min(16, accel)) - this.surge) * Math.min(1, dt * 2.5);

    const back = 6.4 + sf * 3.4 + this.surge * 0.1;
    const height = 2.15 + sf * 0.6;
    const carBack = carPos.clone().addScaledVector(trail, -back);
    // lead the camera slightly toward where the car is going
    const velDir = vehicle.vel.lengthSq() > 4 ? vehicle.vel.clone().normalize() : fwd;
    const target = new THREE.Vector3(
      THREE.MathUtils.lerp(carBack.x, carBack.x + velDir.x * 2.2, sf),
      carPos.y + height,
      THREE.MathUtils.lerp(carBack.z, carBack.z + velDir.z * 2.2, sf),
    );
    // keep above ground
    const gy = this.world.heightAt(target.x, target.z) + 1.1;
    if (target.y < gy) target.y = gy;

    if (this.snapNext) {
      this.pos.copy(target);
      this.look.copy(carPos);
      this.snapNext = false;
    } else {
      const stiff = 5.5 + sf * 3.5;
      this.pos.x += (target.x - this.pos.x) * Math.min(1, dt * stiff);
      this.pos.y += (target.y - this.pos.y) * Math.min(1, dt * (stiff * 0.75));
      this.pos.z += (target.z - this.pos.z) * Math.min(1, dt * stiff);
    }

    // camera collision with buildings: sample along -> target
    this.resolveCameraCollision(carPos);

    const lookTarget = carPos.clone().addScaledVector(fwd, 6 + sf * 8).add(new THREE.Vector3(0, 1.1, 0));
    this.look.lerp(lookTarget, Math.min(1, dt * (7 + sf * 4)));
    cam.position.copy(this.pos);
    cam.lookAt(this.look);

    // Subtle horizon bank into the turn (yaw rate × speed, capped ~3°).
    if (this._prevYaw === null) this._prevYaw = yawNow;
    let dYr = yawNow - this._prevYaw;
    if (dYr > Math.PI) dYr -= Math.PI * 2;
    if (dYr < -Math.PI) dYr += Math.PI * 2;
    this._prevYaw = yawNow;
    const bank = THREE.MathUtils.clamp((dYr / Math.max(dt, 1e-4)) * speed * 0.004, -0.05, 0.05);
    cam.rotateZ(bank);

    // shake from impacts / kerbs
    if (this.shake > 0.001) {
      const s = this.shake;
      cam.position.x += (Math.random() - 0.5) * s * 0.5;
      cam.position.y += (Math.random() - 0.5) * s * 0.4;
      cam.position.z += (Math.random() - 0.5) * s * 0.5;
      this.shake *= Math.pow(0.0018, dt);
    }

    const targetFov = this.fovBase + sf * 24;
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 4.5);
    cam.updateProjectionMatrix();
  }

  resolveCameraCollision(carPos) {
    // pull camera in if a collider sits between car and camera
    const dir = this._cv.copy(this.pos).sub(carPos);
    const dist = dir.length();
    if (dist < 1e-3) return;
    dir.multiplyScalar(1 / dist);
    const steps = Math.min(14, Math.ceil(dist / 0.8));
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * dist;
      const p = this._cv2.copy(carPos).addScaledVector(dir, t);
      let hit = false;
      // O(1) broad-phase: only colliders in the ray sample's nearby cells
      const near = this.world.collidersNear(p.x, p.z, 1.5);
      for (const c of near) {
        if (p.x > c.min[0] - 0.4 && p.x < c.max[0] + 0.4 &&
            p.z > c.min[2] - 0.4 && p.z < c.max[2] + 0.4 &&
            p.y > c.min[1] - 0.4 && p.y < c.max[1] + 0.4) { hit = true; break; }
      }
      if (hit) {
        const pull = Math.max(2.2, t - 0.7);
        this.pos.copy(carPos).addScaledVector(dir, pull);
        break;
      }
    }
    // ground clamp
    const gy = this.world.heightAt(this.pos.x, this.pos.z) + 0.6;
    if (this.pos.y < gy) this.pos.y = gy;
  }

  addShake(v) { this.shake = Math.min(0.6, this.shake + v); }
}
