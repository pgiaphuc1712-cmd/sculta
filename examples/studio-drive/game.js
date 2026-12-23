// Studio Drive — open-world driving game over the Car Design Studio cars.
// Arcade-dynamic vehicle model (world-space velocity decomposed per frame),
// terrain following, chase/near/hood cameras, ring-road traffic, garage.
import * as THREE from 'three';
import { buildWorld, updateWorld, heightAt, nearestRoad, colliders, ringPath, miniLines, CITY_RECT, SUN_DIR } from './world.js';
import { CARS, loadCar, cloneTraffic } from './cars.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd8e7ef, 220, 1750);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 6000);

const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x9a8f74, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d4, 2.7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -60; sun.shadow.camera.right = 60;
sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60;
sun.shadow.camera.near = 20; sun.shadow.camera.far = 420;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);

buildWorld(scene);

// ---------- player state ----------
const SPAWN = { x: 0, z: 235, heading: 0 };
const P = {
  pos: new THREE.Vector3(SPAWN.x, 0, SPAWN.z),
  vel: new THREE.Vector3(),
  heading: SPAWN.heading,
  yawRate: 0, steer: 0, dist: 0,
  pitchSm: 0, rollSm: 0, ySm: 0,
  def: CARS[0], built: null,
};
P.ySm = heightAt(P.pos.x, P.pos.z);

const carGroup = new THREE.Group();
carGroup.rotation.order = 'YXZ';
scene.add(carGroup);

let headlights = null;
function attachHeadlights(def, built) {
  if (headlights) { carGroup.remove(headlights.group); headlights = null; }
  const g = new THREE.Group();
  const spots = [];
  for (const sx of [-0.62, 0.62]) {
    const sp = new THREE.SpotLight(0xffe9c4, 0, 85, 0.52, 0.65, 1.4);
    sp.position.set(sx, 0.78, -built.length / 2 + 0.15);
    sp.target.position.set(sx * 1.6, 0.1, -built.length / 2 - 30);
    g.add(sp, sp.target);
    spots.push(sp);
  }
  g.visible = false;
  carGroup.add(g);
  headlights = { group: g, spots, on: false };
}

async function setPlayerCar(def) {
  P.def = def;
  const built = await loadCar(def);
  P.built = built;
  carGroup.clear();
  carGroup.add(built.group);
  attachHeadlights(def, built);
  // reset wheel visuals
  for (const w of built.rig) { w.pivot.rotation.y = 0; w.spinner.rotation.x = 0; }
  $('hudCar').textContent = def.name;
  $('hudCarSub').textContent = def.sub;
  renderGarageSelection();
}

// ---------- traffic ----------
const traffic = [];
const TRAFFIC_PLAN = [
  { car: 'tidewater', s: 300, dir: 1, speed: 21 },
  { car: 'tamarack', s: 1250, dir: 1, speed: 24 },
  { car: 'regalia', s: 2300, dir: 1, speed: 20 },
  { car: 'tidewater', s: 800, dir: -1, speed: 22 },
  { car: 'tamarack', s: 1750, dir: -1, speed: 25 },
  { car: 'regalia', s: 2900, dir: -1, speed: 19 },
];
async function spawnTraffic() {
  const templates = {};
  for (const plan of TRAFFIC_PLAN) {
    if (!templates[plan.car]) templates[plan.car] = await loadCar(CARS.find(c => c.id === plan.car));
    const t = cloneTraffic(templates[plan.car]);
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.add(t.group);
    scene.add(g);
    traffic.push({ ...plan, group: g, rig: t.rig, dist: 0, len: t.length });
  }
}
function trafficPose(t, dt) {
  t.s += t.dir * t.speed * dt;
  const p = ringPath.at(t.s);
  const dx = p.dx * t.dir, dz = p.dz * t.dir;
  const rx = -dz, rz = dx; // right of travel
  const x = p.x + rx * 3.1, z = p.z + rz * 3.1;
  const heading = Math.atan2(-dx, -dz);
  const fx = -Math.sin(heading), fz = -Math.cos(heading);
  const wb = 2.9;
  const hF = heightAt(x + fx * wb / 2, z + fz * wb / 2), hR = heightAt(x - fx * wb / 2, z - fz * wb / 2);
  const hL = heightAt(x - rz * 0.85, z + rx * 0.85), hRt = heightAt(x + rz * 0.85, z - rx * 0.85);
  t.group.position.set(x, (hF + hR) / 2 + 0.02, z);
  t.group.rotation.y = heading;
  t.group.rotation.x = Math.atan2(hF - hR, wb);
  t.group.rotation.z = Math.atan2(hRt - hL, 1.7);
  t.dist += t.speed * dt;
  for (const w of t.rig) w.spinner.rotation.x = -t.dist / w.radius;
  t.x = x; t.z = z;
}

// ---------- input ----------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, hb: false };
addEventListener('keydown', e => {
  if (e.repeat) return;
  keys[e.code] = true;
  ensureAudio();
  if (e.code === 'KeyC') cycleCamera();
  if (e.code === 'KeyG' || e.code === 'Tab') { e.preventDefault(); mode === 'drive' ? enterGarage() : exitGarage(); }
  if (e.code === 'KeyR' && mode === 'drive') resetToRoad();
  if (e.code === 'KeyL' && headlights) toggleLights();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyH') $('help').classList.toggle('hidden');
  if (e.code === 'Enter' && mode === 'garage') exitGarage();
  if (e.code === 'Escape' && mode === 'garage') exitGarage();
  if (mode === 'garage' && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
    setPlayerCar(CARS[+e.code.slice(-1) - 1]);
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const input = () => ({
  throttle: (keys.KeyW || keys.ArrowUp || touch.gas) ? 1 : 0,
  brake: (keys.KeyS || keys.ArrowDown || touch.brake) ? 1 : 0,
  left: (keys.KeyA || keys.ArrowLeft || touch.left) ? 1 : 0,
  right: (keys.KeyD || keys.ArrowRight || touch.right) ? 1 : 0,
  handbrake: (keys.Space || touch.hb) ? 1 : 0,
});
for (const [id, prop] of [['tLeft', 'left'], ['tRight', 'right'], ['tGas', 'gas'], ['tBrake', 'brake'], ['tHb', 'hb']]) {
  const el = $(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); touch[prop] = true; ensureAudio(); });
  el.addEventListener('pointerup', () => touch[prop] = false);
  el.addEventListener('pointerleave', () => touch[prop] = false);
  el.addEventListener('pointercancel', () => touch[prop] = false);
}

// ---------- physics ----------
const _F = new THREE.Vector3(), _R = new THREE.Vector3();
function physicsStep(dt, inp) {
  const def = P.def, built = P.built;
  if (!built) return { vF: 0, offroad: false };
  const sin = Math.sin(P.heading), cos = Math.cos(P.heading);
  _F.set(-sin, 0, -cos); _R.set(cos, 0, -sin);
  let vF = P.vel.dot(_F);
  const vmax = def.topKmh / 3.6;

  // steering (speed-sensitive)
  const steerIn = inp.left - inp.right;
  const maxSteer = lerp(0.60, 0.075, sstep(0, vmax * 0.72, Math.abs(vF)));
  const steerTarget = steerIn * maxSteer;
  const rate = Math.abs(steerTarget) > Math.abs(P.steer) ? 3.4 : 4.2;
  P.steer += clamp(steerTarget - P.steer, -rate * dt, rate * dt);

  // engine / brake / reverse
  let aLong = 0;
  if (inp.throttle) aLong += def.accel0 * Math.pow(Math.max(0, 1 - vF / vmax), 0.7);
  if (inp.brake) {
    if (vF > 0.4) aLong -= def.brake;
    else aLong -= 4.2 * Math.max(0, 1 + vF / 9); // reverse up to ~32 km/h
  }
  if (inp.handbrake && vF > 0) aLong -= 5.5;
  // drag + rolling resistance
  aLong -= 0.00018 * vF * Math.abs(vF);
  if (!inp.throttle && !inp.brake) aLong -= Math.sign(vF) * Math.min(Math.abs(vF) / Math.max(dt, 1e-4), 0.55);
  P.vel.addScaledVector(_F, aLong * dt);

  // slope gravity (planar)
  const e = 1.4;
  const gx = (heightAt(P.pos.x + e, P.pos.z) - heightAt(P.pos.x - e, P.pos.z)) / (2 * e);
  const gz = (heightAt(P.pos.x, P.pos.z + e) - heightAt(P.pos.x, P.pos.z - e)) / (2 * e);
  P.vel.x += -gx * 9.81 * 0.55 * dt;
  P.vel.z += -gz * 9.81 * 0.55 * dt;

  // off-road drag (city streets are paved: always "on-road" downtown)
  const rd = nearestRoad(P.pos.x, P.pos.z);
  const inCity = Math.abs(P.pos.x) < 310 && Math.abs(P.pos.z) < 310;
  const offroad = !inCity && (!rd.s || rd.d > rd.s.road.width / 2 + 2.5);
  if (offroad) P.vel.multiplyScalar(Math.exp(-0.55 * dt));

  // handbrake hold: parked car stays parked on a slope
  if (inp.handbrake && !inp.throttle && Math.abs(vF) < 1.2) P.vel.addScaledVector(_F, -vF);

  // yaw (kinematic bicycle, smoothed) + drift boost on handbrake
  let yawT = vF / built.wheelbase * Math.tan(P.steer);
  if (inp.handbrake) yawT *= 1.45;
  yawT = clamp(yawT, -1.7, 1.7);
  P.yawRate += (yawT - P.yawRate) * Math.min(1, dt * 7.5);
  P.heading += P.yawRate * dt;

  // lateral grip kill (in the NEW heading frame)
  const sin2 = Math.sin(P.heading), cos2 = Math.cos(P.heading);
  _F.set(-sin2, 0, -cos2); _R.set(cos2, 0, -sin2);
  vF = P.vel.dot(_F);
  const vR = P.vel.dot(_R);
  const gripRate = inp.handbrake ? 1.15 : def.grip * 0.9;
  P.vel.addScaledVector(_R, -vR * (1 - Math.exp(-gripRate * dt)));

  P.pos.x += P.vel.x * dt;
  P.pos.z += P.vel.z * dt;
  P.dist += vF * dt;

  // building collisions (AABB push-out)
  const cr = 1.7;
  for (const c of colliders) {
    if (P.pos.x > c.x0 - cr && P.pos.x < c.x1 + cr && P.pos.z > c.z0 - cr && P.pos.z < c.z1 + cr) {
      const dl = P.pos.x - (c.x0 - cr), dr = (c.x1 + cr) - P.pos.x;
      const dn = P.pos.z - (c.z0 - cr), ds = (c.z1 + cr) - P.pos.z;
      const m = Math.min(dl, dr, dn, ds);
      if (m === dl) { P.pos.x = c.x0 - cr; P.vel.x = -Math.abs(P.vel.x) * 0.25; }
      else if (m === dr) { P.pos.x = c.x1 + cr; P.vel.x = Math.abs(P.vel.x) * 0.25; }
      else if (m === dn) { P.pos.z = c.z0 - cr; P.vel.z = -Math.abs(P.vel.z) * 0.25; }
      else { P.pos.z = c.z1 + cr; P.vel.z = Math.abs(P.vel.z) * 0.25; }
      shake = Math.min(1, shake + 0.7);
    }
  }
  // traffic collisions (circles)
  for (const t of traffic) {
    if (t.x === undefined) continue;
    const dx = P.pos.x - t.x, dz = P.pos.z - t.z, d2 = dx * dx + dz * dz;
    if (d2 < 3.6 * 3.6 && d2 > 1e-6) {
      const d = Math.sqrt(d2), push = (3.6 - d) / d;
      P.pos.x += dx * push; P.pos.z += dz * push;
      const vn = P.vel.x * dx / d + P.vel.z * dz / d;
      if (vn < 0) { P.vel.x -= 1.4 * vn * dx / d; P.vel.z -= 1.4 * vn * dz / d; }
      shake = Math.min(1, shake + 0.5);
    }
  }
  // world edge
  const rr = Math.hypot(P.pos.x, P.pos.z);
  if (rr > 1470) { const s = 1470 / rr; P.pos.x *= s; P.pos.z *= s; P.vel.multiplyScalar(0.98); }

  return { vF, offroad };
}

function poseCar(dt, vF, aLongEst) {
  const built = P.built;
  if (!built) return;
  const wb = built.wheelbase, tr = built.track;
  const sin = Math.sin(P.heading), cos = Math.cos(P.heading);
  const fx = -sin, fz = -cos, rx = cos, rz = -sin;
  const sample = (lx, lz) => heightAt(P.pos.x + rx * lx - fx * lz, P.pos.z + rz * lx - fz * lz);
  // local: +x right, -z forward => front axle lz=-wb/2
  const hFL = sample(-tr / 2, -wb / 2), hFR = sample(tr / 2, -wb / 2);
  const hRL = sample(-tr / 2, wb / 2), hRR = sample(tr / 2, wb / 2);
  const hF = (hFL + hFR) / 2, hR = (hRL + hRR) / 2, hL = (hFL + hRL) / 2, hRt = (hFR + hRR) / 2;
  const groundY = (hF + hR) / 2 + 0.02;
  P.ySm += (groundY - P.ySm) * Math.min(1, dt * 16);
  const pitchT = Math.atan2(hF - hR, wb);
  const rollT = Math.atan2(hRt - hL, tr);
  // body dynamics: squat under accel, dive under braking, roll in corners
  const pitchDyn = clamp(-aLongEst * 0.0045, -0.05, 0.06);
  const rollDyn = clamp(P.yawRate * vF * 0.0016, -0.09, 0.09);
  P.pitchSm += (pitchT + pitchDyn - P.pitchSm) * Math.min(1, dt * 9);
  P.rollSm += (rollT + rollDyn - P.rollSm) * Math.min(1, dt * 9);
  carGroup.position.set(P.pos.x, P.ySm, P.pos.z);
  carGroup.rotation.y = P.heading;
  carGroup.rotation.x = P.pitchSm;
  carGroup.rotation.z = P.rollSm;
  // wheels
  for (const w of built.rig) {
    if (w.front) w.pivot.rotation.y = P.steer * 0.92;
    w.spinner.rotation.x = -P.dist / w.radius;
  }
}

function resetToRoad() {
  const nr = nearestRoad(P.pos.x, P.pos.z);
  if (!nr.s) return;
  P.pos.set(nr.s.x, 0, nr.s.z);
  P.heading = Math.atan2(-nr.s.dx, -nr.s.dz);
  P.vel.set(0, 0, 0); P.yawRate = 0; P.steer = 0;
  P.ySm = heightAt(P.pos.x, P.pos.z);
  snapCamera();
}

// ---------- cameras ----------
const CAMS = ['Chase', 'Near', 'Hood'];
let camIdx = 0;
const camPos = new THREE.Vector3(6, 4, 10);
const camLook = new THREE.Vector3();
let shake = 0;
function cycleCamera() {
  camIdx = (camIdx + 1) % CAMS.length;
  $('camName').textContent = CAMS[camIdx];
  flashMsg(CAMS[camIdx] + ' camera');
}
function snapCamera() {
  const fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
  camPos.set(P.pos.x - fx * 10.5, P.ySm + 3.4, P.pos.z - fz * 10.5);
  camLook.set(P.pos.x, P.ySm + 1.1, P.pos.z);
}
function driveCamera(dt, vF, tNow) {
  const fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
  if (CAMS[camIdx] === 'Hood') {
    const local = new THREE.Vector3(0, 1.22, -(P.built ? P.built.length * 0.18 : 1));
    const wp = carGroup.localToWorld(local.clone());
    camera.position.copy(wp);
    camera.lookAt(wp.x + fx * 30, wp.y - 2.6, wp.z + fz * 30);
    return;
  }
  const near = CAMS[camIdx] === 'Near';
  const dist = near ? 6.4 : 10.5 + Math.abs(vF) * 0.028;
  const hgt = near ? 2.1 : 3.3;
  const want = new THREE.Vector3(P.pos.x - fx * dist, P.ySm + hgt, P.pos.z - fz * dist);
  const k = 1 - Math.exp(-dt * (near ? 9 : 5.2));
  camPos.lerp(want, k);
  const lookWant = new THREE.Vector3(P.pos.x + fx * 5, P.ySm + 1.15, P.pos.z + fz * 5);
  camLook.lerp(lookWant, 1 - Math.exp(-dt * 10));
  camera.position.copy(camPos);
  if (shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * shake * 0.5;
    camera.position.y += (Math.random() - 0.5) * shake * 0.4;
    shake *= Math.exp(-dt * 5);
  }
  camera.lookAt(camLook);
  const targetFov = 62 + sstep(0, P.def.topKmh / 3.6, Math.abs(vF)) * 10;
  if (Math.abs(camera.fov - targetFov) > 0.05) { camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
}
let garageAngle = 0.6;
function garageCamera(dt) {
  garageAngle += dt * 0.14;
  const r = 9.2;
  camera.position.set(
    P.pos.x + Math.sin(garageAngle) * r,
    P.ySm + 2.3 + Math.sin(garageAngle * 0.7) * 0.5,
    P.pos.z + Math.cos(garageAngle) * r);
  camera.lookAt(P.pos.x, P.ySm + 0.85, P.pos.z);
  if (Math.abs(camera.fov - 55) > 0.05) { camera.fov = 55; camera.updateProjectionMatrix(); }
}

// ---------- modes / garage ----------
let mode = 'garage';
function enterGarage() {
  mode = 'garage';
  P.vel.set(0, 0, 0); P.yawRate = 0; P.steer = 0;
  garageAngle = Math.atan2(camera.position.x - P.pos.x, camera.position.z - P.pos.z);
  $('garage').classList.remove('hidden');
  $('hud').classList.add('hidden');
}
function exitGarage() {
  mode = 'drive';
  $('garage').classList.add('hidden');
  $('hud').classList.remove('hidden');
  snapCamera();
  if (camera.fov !== 62) { camera.fov = 62; camera.updateProjectionMatrix(); }
}
function renderGarageSelection() {
  document.querySelectorAll('.carCard').forEach(el => {
    el.classList.toggle('sel', el.dataset.id === P.def.id);
  });
}
function buildGarageUI() {
  const list = $('carList');
  CARS.forEach((def, i) => {
    const card = document.createElement('button');
    card.className = 'carCard';
    card.dataset.id = def.id;
    card.innerHTML = `<b>${def.name}</b><small>${def.sub}</small>
      <div class="stats">${def.stats.map(s => `<span><em>${s[0]}</em>${s[1]}</span>`).join('')}</div>
      <p>${def.blurb}</p><kbd>${i + 1}</kbd>`;
    card.onclick = () => { ensureAudio(); setPlayerCar(def); };
    list.appendChild(card);
  });
  $('driveBtn').onclick = () => { ensureAudio(); exitGarage(); };
}

// ---------- engine audio ----------
let AC = null, engOsc = null, engSub = null, engGain = null, engFilter = null, muted = false;
function ensureAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engFilter = AC.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 700; engFilter.Q.value = 2.2;
    engGain = AC.createGain(); engGain.gain.value = 0.0;
    engOsc = AC.createOscillator(); engOsc.type = 'sawtooth'; engOsc.frequency.value = 60;
    engSub = AC.createOscillator(); engSub.type = 'square'; engSub.frequency.value = 30;
    const subG = AC.createGain(); subG.gain.value = 0.55;
    engOsc.connect(engFilter); engSub.connect(subG); subG.connect(engFilter);
    engFilter.connect(engGain); engGain.connect(AC.destination);
    engOsc.start(); engSub.start();
  } catch (e) { AC = null; }
}
function toggleMute() {
  muted = !muted;
  flashMsg(muted ? 'Sound off' : 'Sound on');
}
function audioUpdate(rpm01, throttle) {
  if (!AC) return;
  const t = AC.currentTime;
  const f = 48 + rpm01 * 270;
  engOsc.frequency.setTargetAtTime(f, t, 0.06);
  engSub.frequency.setTargetAtTime(f / 2, t, 0.06);
  engFilter.frequency.setTargetAtTime(420 + rpm01 * 2900 + throttle * 500, t, 0.08);
  engGain.gain.setTargetAtTime(muted ? 0 : 0.045 + rpm01 * 0.075 + throttle * 0.035, t, 0.09);
}
function toggleLights() {
  if (!headlights) return;
  headlights.on = !headlights.on;
  headlights.group.visible = headlights.on;
  for (const s of headlights.spots) s.intensity = headlights.on ? 320 : 0;
  flashMsg(headlights.on ? 'Lights on' : 'Lights off');
}

// ---------- HUD ----------
function flashMsg(txt) {
  const el = $('flash');
  el.textContent = txt;
  el.classList.add('show');
  clearTimeout(flashMsg._t);
  flashMsg._t = setTimeout(() => el.classList.remove('show'), 1400);
}
const GEAR_BANDS = [0, 14, 27, 42, 58, 76, 200];
function gearAndRpm(speedKmh, vF, throttle) {
  let gear = 1;
  while (gear < 6 && speedKmh > GEAR_BANDS[gear]) gear++;
  const lo = GEAR_BANDS[gear - 1], hi = GEAR_BANDS[gear];
  let rpm = clamp((speedKmh - lo) / (hi - lo), 0, 1);
  if (speedKmh < 2) rpm = 0.14 + throttle * 0.62;
  return { gear, rpm };
}
function drawMinimap() {
  const cv = $('mini'), g = cv.getContext('2d');
  const W = cv.width, H = cv.height, S = W / 3100;
  const X = x => (x + 1550) * S, Y = z => (z + 1550) * S;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(10,22,34,0.82)'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(120,150,135,0.5)';
  g.fillRect(X(-CITY_RECT), Y(-CITY_RECT), CITY_RECT * 2 * S, CITY_RECT * 2 * S);
  g.strokeStyle = 'rgba(160,195,220,0.85)'; g.lineWidth = 1.4;
  for (const line of miniLines) {
    g.beginPath();
    line.pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])));
    if (line.closed) g.closePath();
    g.stroke();
  }
  g.fillStyle = '#ffb03a';
  for (const t of traffic) if (t.x !== undefined) { g.beginPath(); g.arc(X(t.x), Y(t.z), 2.2, 0, 7); g.fill(); }
  // player arrow (world -Z is up on the map => heading 0 points up)
  const px = X(P.pos.x), py = Y(P.pos.z);
  g.save(); g.translate(px, py); g.rotate(-P.heading);
  g.fillStyle = '#ff6a4d';
  g.beginPath(); g.moveTo(0, -6); g.lineTo(4.2, 4.5); g.lineTo(-4.2, 4.5); g.closePath(); g.fill();
  g.restore();
}
function hudUpdate(vF, throttle) {
  const kmh = Math.abs(P.vel.length() * 3.6);
  const { gear, rpm } = gearAndRpm(kmh, vF, throttle);
  $('speed').textContent = Math.round(kmh);
  $('gear').textContent = vF < -0.5 ? 'R' : (kmh < 1 ? 'N' : gear);
  $('rpmFill').style.width = (rpm * 100).toFixed(1) + '%';
  $('rpmFill').style.background = rpm > 0.85 ? '#ff5a3c' : rpm > 0.65 ? '#ffb03a' : '#4fe3c0';
  return rpm;
}

// ---------- main loop ----------
let last = performance.now(), hudTimer = 0;
const STEP = 1 / 60;
let acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const tNow = now / 1000;
  updateWorld(dt);
  for (const t of traffic) trafficPose(t, dt);

  const inp = input();
  let vF = P.vel.length() * Math.sign(P.vel.dot(new THREE.Vector3(-Math.sin(P.heading), 0, -Math.cos(P.heading))) || 1);
  if (mode === 'drive') {
    // fixed-step accumulator: stable physics at any frame rate
    acc += Math.min(dt, 0.25);
    const prevV = vF;
    let steps = 0;
    while (acc >= STEP && steps < 6) { const r = physicsStep(STEP, inp); vF = r.vF; acc -= STEP; steps++; }
    if (steps >= 6) acc = 0;
    const simDt = Math.max(steps * STEP, 1e-4);
    const aEst = (vF - prevV) / simDt;
    poseCar(Math.max(dt, 1e-4), vF, aEst);
    driveCamera(dt, vF, tNow);
  } else {
    poseCar(Math.max(dt, 1e-4), 0, 0);
    garageCamera(dt);
  }
  sun.position.copy(carGroup.position).addScaledVector(SUN_DIR, 190);
  sun.target.position.copy(carGroup.position);
  sun.target.updateMatrixWorld();

  hudTimer += dt;
  if (hudTimer > 0.1) {
    hudTimer = 0;
    if (mode === 'drive') {
      const rpm = hudUpdate(vF, inp.throttle);
      audioUpdate(rpm, inp.throttle);
      drawMinimap();
    } else {
      audioUpdate(0.13, 0);
    }
  }
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- boot ----------
(async () => {
  buildGarageUI();
  try {
    await setPlayerCar(CARS[0]);
    await spawnTraffic();
    poseCar(0.016, 0, 0);
    snapCamera();
    $('loading').classList.add('done');
    setTimeout(() => $('loading').remove(), 900);
    flashMsg('Press ENTER or DRIVE to roll out');
  } catch (e) {
    $('loading').querySelector('p').textContent = 'Failed to load cars: ' + e.message;
    console.error(e);
  }
  window.__P = P; window.__traffic = traffic; window.__snap = snapCamera; window.__ring = ringPath; window.__trafficPose = trafficPose;
  window.__sim = (secs, inp) => {
    const n = Math.round(secs * 60); let r = { vF: 0 };
    for (let i = 0; i < n; i++) r = physicsStep(STEP, inp);
    poseCar(STEP, r.vF, 0);
    return { x: P.pos.x, z: P.pos.z, kmh: Math.abs(P.vel.length() * 3.6), heading: P.heading, vF: r.vF };
  };
  requestAnimationFrame(loop);
})();
