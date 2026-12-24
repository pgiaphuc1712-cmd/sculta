// Studio Drive — open-world driving game over the Car Design Studio cars.
// Arcade-dynamic vehicle model (world-space velocity decomposed per frame),
// terrain following, chase/near/hood cameras, ring-road traffic, garage.
import * as THREE from 'three';
import { buildWorld, updateWorld, heightAt, nearestRoad, colliders, ringPath, miniLines, CITY_RECT } from './world.js';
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

const W = buildWorld(scene, renderer.capabilities.getMaxAnisotropy());

// image-based lighting: PMREM environment generated from a miniature sky
// (gives paint/glass/metal their real reflections)
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 14), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#2f6ab8') }, horizonColor: { value: new THREE.Color('#cfe4ee') },
      sunColor: { value: new THREE.Color('#fff2d8') }, sunGlow: { value: 1.0 },
      sunDir: { value: new THREE.Vector3(-0.52, 0.66, 0.34).normalize() },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 sunDir; uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 sunColor; uniform float sunGlow;
      void main(){ vec3 d = normalize(vP); float h = clamp(d.y, -0.05, 1.0);
        vec3 col = mix(horizonColor, topColor, smoothstep(0.02, 0.5, h));
        float s2 = max(dot(d, sunDir), 0.0);
        col += sunColor * (pow(s2, 220.0) * 1.6 + pow(s2, 7.0) * 0.14) * sunGlow;
        gl_FragColor = vec4(col, 1.0); }`,
  }));
  envScene.add(envSky);
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(90, 24), new THREE.MeshBasicMaterial({ color: '#5f7a4a' }));
  envGround.rotation.x = -Math.PI / 2; envGround.position.y = -2;
  envScene.add(envGround);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
}

// ---------- time of day (presets, smoothly cross-faded) ----------
const TOD = [
  { name: 'Day',    el: 42, az: 303, sunCol: '#fff2d8', sunInt: 2.7, sunGlow: 1.0, hemiInt: 0.95, hemiSky: '#cfe6ff', hemiGnd: '#9a8f74',
    fogCol: '#d8e7ef', fogNear: 220, fogFar: 1750, top: '#2f6ab8', hor: '#cfe4ee', exposure: 1.06, streetEm: 0.7, winEm: 0.0, envInt: 0.5, night: 0, cloud: '#ffffff' },
  { name: 'Golden', el: 11, az: 268, sunCol: '#ffb066', sunInt: 2.3, sunGlow: 1.25, hemiInt: 0.55, hemiSky: '#b8c8e8', hemiGnd: '#8a7a5e',
    fogCol: '#eac9a2', fogNear: 160, fogFar: 1250, top: '#3a5a9e', hor: '#f6c98a', exposure: 1.08, streetEm: 1.3, winEm: 0.35, envInt: 0.42, night: 0.15, cloud: '#ffd7a8' },
  { name: 'Dusk',   el: 2,  az: 276, sunCol: '#ff7a3c', sunInt: 0.9, sunGlow: 1.3, hemiInt: 0.36, hemiSky: '#5a6a9e', hemiGnd: '#4a4238',
    fogCol: '#8a6468', fogNear: 110, fogFar: 900, top: '#1d2f66', hor: '#e07a4d', exposure: 1.0, streetEm: 2.2, winEm: 0.9, envInt: 0.25, night: 0.55, cloud: '#9a6a66' },
  { name: 'Night',  el: 35, az: 60,  sunCol: '#9db8e8', sunInt: 0.35, sunGlow: 0.5, hemiInt: 0.22, hemiSky: '#223350', hemiGnd: '#141a14',
    fogCol: '#0c1626', fogNear: 80, fogFar: 720, top: '#050a18', hor: '#16233a', exposure: 0.95, streetEm: 2.6, winEm: 1.35, envInt: 0.16, night: 1, cloud: '#2c3a58' },
];
// weather: clear / light rain / heavy rain (wet surfaces, rain, grip)
const WEATHERS = [
  { name: 'Clear', wet: 0, rain: 0, fogMul: 1, gripMul: 1 },
  { name: 'Light rain', wet: 0.55, rain: 0.45, fogMul: 0.7, gripMul: 0.85 },
  { name: 'Heavy rain', wet: 1, rain: 1, fogMul: 0.48, gripMul: 0.68 },
];
let weatherIdx = 0, wetCur = 0;
const rainFogCol = new THREE.Color('#8794a2');
function setWeather(i, snap = false) {
  weatherIdx = ((i % WEATHERS.length) + WEATHERS.length) % WEATHERS.length;
  if (snap) wetCur = WEATHERS[weatherIdx].wet;
  if (rainGain && AC) rainGain.gain.setTargetAtTime(WEATHERS[weatherIdx].rain * 0.12, AC.currentTime, 0.5);
  document.querySelectorAll('.wxBtn').forEach(b => b.classList.toggle('on', +b.dataset.wx === weatherIdx));
  todLastLabel = '';
  flashMsg('Weather: ' + WEATHERS[weatherIdx].name + ' — V changes weather');
}
let todIdx = 0;
const curSunDir = new THREE.Vector3(-0.52, 0.66, 0.34).normalize();
let nightF = 0;
function todTrack() {
  const t = TOD[todIdx];
  return {
    el: t.el, az: t.az, sunInt: t.sunInt, sunGlow: t.sunGlow, hemiInt: t.hemiInt,
    fogNear: t.fogNear, fogFar: t.fogFar, exposure: t.exposure, streetEm: t.streetEm,
    winEm: t.winEm, envInt: t.envInt, night: t.night,
    sunCol: new THREE.Color(t.sunCol), fogCol: new THREE.Color(t.fogCol),
    top: new THREE.Color(t.top), hor: new THREE.Color(t.hor),
    hemiSky: new THREE.Color(t.hemiSky), hemiGnd: new THREE.Color(t.hemiGnd), cloud: new THREE.Color(t.cloud),
  };
}
let todCur = todTrack();
let todLastLabel = '';
function applyTod(dt) {
  const tgt = todTrack();
  const k = dt > 0 ? 1 - Math.exp(-dt * 1.1) : 1;
  for (const f of ['el', 'az', 'sunInt', 'sunGlow', 'hemiInt', 'fogNear', 'fogFar', 'exposure', 'streetEm', 'winEm', 'envInt', 'night']) {
    todCur[f] += (tgt[f] - todCur[f]) * k;
  }
  for (const f of ['sunCol', 'fogCol', 'top', 'hor', 'hemiSky', 'hemiGnd', 'cloud']) todCur[f].lerp(tgt[f], k);
  const el = todCur.el * Math.PI / 180, az = todCur.az * Math.PI / 180;
  curSunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  sun.intensity = todCur.sunInt; sun.color.copy(todCur.sunCol);
  hemi.intensity = todCur.hemiInt; hemi.color.copy(todCur.hemiSky); hemi.groundColor.copy(todCur.hemiGnd);
  wetCur += (WEATHERS[weatherIdx].wet - wetCur) * Math.min(1, dt * 0.7 + (dt > 2 ? 1 : 0));
  const fogScale = 1 - (1 - WEATHERS[weatherIdx].fogMul) * wetCur;
  scene.fog.color.copy(todCur.fogCol).lerp(rainFogCol, wetCur * 0.4);
  scene.fog.near = todCur.fogNear * fogScale; scene.fog.far = todCur.fogFar * fogScale;
  sun.intensity *= 1 - wetCur * 0.5;
  renderer.toneMappingExposure = todCur.exposure * (1 - wetCur * 0.1);
  const su = W.skyUniforms;
  su.topColor.value.copy(todCur.top); su.horizonColor.value.copy(todCur.hor);
  su.sunColor.value.copy(todCur.sunCol); su.sunGlow.value = todCur.sunGlow;
  su.sunDir.value.copy(curSunDir);
  W.lampHeadMat.emissiveIntensity = todCur.streetEm;
  if (W.lampPoolMat) W.lampPoolMat.opacity = todCur.night * 0.34;
  for (const m of W.facadeMats) m.emissiveIntensity = todCur.winEm;
  W.starMat.opacity = todCur.night * 0.9 * (1 - wetCur * 0.85);
  if (W.neonMats) { const ns = (0.28 + todCur.night * 2.3) * (1 + wetCur * 0.3); for (const m of W.neonMats) m.color.setRGB(ns, ns, ns); }
  if (W.streakMats) for (const m of W.streakMats) m.opacity = todCur.night * wetCur * 0.8;
  if (W.roadMat) { W.roadMat.roughness = 0.96 - wetCur * 0.62; W.roadMat.metalness = wetCur * 0.14; W.roadMat.envMapIntensity = 0.45 + wetCur * 1.6; }
  if (W.cityGroundMat) { W.cityGroundMat.roughness = 0.97 - wetCur * 0.52; W.cityGroundMat.envMapIntensity = 0.4 + wetCur * 1.3; }
  if (W.beaconMat) W.beaconMat.emissiveIntensity = todCur.night * 2.6 * (Math.sin(performance.now() * 0.003) > 0.15 ? 1 : 0.08);
  if (W.cloudMats) for (const m of W.cloudMats) m.color.copy(todCur.cloud);
  if ('environmentIntensity' in scene) scene.environmentIntensity = todCur.envInt;
  nightF = todCur.night;
  for (const m of trafficGlowMats) m.opacity = nightF * 0.85;
  const label = CAMS[camIdx] + ' · ' + TOD[todIdx].name + (weatherIdx ? ' · ' + WEATHERS[weatherIdx].name : '');
  if (label !== todLastLabel) { todLastLabel = label; $('camName').textContent = label; }
}
function cycleTod() {
  todIdx = (todIdx + 1) % TOD.length;
  flashMsg(TOD[todIdx].name + ' — press T to change time');
}

// glow sprite texture (shared) + registry for night-time light glows
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const trafficGlowMats = [];
function glowSprite(color, scale) {
  const m = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const sp = new THREE.Sprite(m);
  sp.scale.set(scale, scale, 1);
  return { sp, m };
}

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
  const frontMats = [];
  for (const sx of [-0.62, 0.62]) {
    const fw = glowSprite('#ffe9b0', 1.7);
    fw.sp.position.set(sx, 0.78, -built.length / 2 - 0.02);
    g.add(fw.sp); frontMats.push(fw.m);
  }
  const rear = glowSprite('#ff2418', 2.4);
  rear.sp.position.set(0, 0.78, built.length / 2 + 0.08);
  carGroup.add(rear.sp);
  headlights = { group: g, spots, on: false, frontMats, rearMat: rear.m };
}

function cycleGarageCar(dir) {
  const i = CARS.findIndex(c => c.id === P.def.id);
  setPlayerCar(CARS[(i + dir + CARS.length) % CARS.length]);
}

let _carSwitchToken = 0;
async function setPlayerCar(def) {
  const tk = ++_carSwitchToken;
  P.def = def;
  const st0 = $('carStatus'); if (st0) st0.textContent = 'Loading ' + def.name + '…';
  renderGarageSelection();
  const built = await loadCar(def);
  if (tk !== _carSwitchToken) return; // superseded by a newer switch
  P.built = built;
  carGroup.clear();
  carGroup.add(built.group);
  attachHeadlights(def, built);
  // reset wheel visuals
  for (const w of built.rig) { w.pivot.rotation.y = 0; w.spinner.setRotationFromAxisAngle(w.spinAxis, 0); }
  $('hudCar').textContent = def.name;
  $('hudCarSub').textContent = def.sub;
  const st1 = $('carStatus'); if (st1) st1.textContent = '';
  renderGarageSelection();
}

// ---------- traffic ----------
const traffic = [];
const TRAFFIC_PLAN = [
  { car: 'tidewater', s: 120, dir: 1, speed: 21 },
  { car: 'aeris', s: 420, dir: 1, speed: 23 },
  { car: 'tamarack', s: 720, dir: 1, speed: 24 },
  { car: 'sola', s: 1020, dir: 1, speed: 22 },
  { car: 'regalia', s: 1320, dir: 1, speed: 20 },
  { car: 'vesper2', s: 1620, dir: 1, speed: 23 },
  { car: 'tidewater', s: 1900, dir: 1, speed: 22 },
  { car: 'aeris', s: 2200, dir: 1, speed: 24 },
  { car: 'tamarack', s: 2500, dir: 1, speed: 25 },
  { car: 'tidewater', s: 300, dir: -1, speed: 22 },
  { car: 'sola', s: 600, dir: -1, speed: 21 },
  { car: 'regalia', s: 900, dir: -1, speed: 19 },
  { car: 'vesper2', s: 1200, dir: -1, speed: 22 },
  { car: 'tidewater', s: 1500, dir: -1, speed: 23 },
  { car: 'aeris', s: 1800, dir: -1, speed: 24 },
  { car: 'regalia', s: 2100, dir: -1, speed: 20 },
  { car: 'tamarack', s: 2400, dir: -1, speed: 25 },
  { car: 'sola', s: 2700, dir: -1, speed: 22 },
];
async function spawnTraffic() {
  const templates = {};
  for (const plan of TRAFFIC_PLAN) {
    if (!templates[plan.car]) templates[plan.car] = await loadCar(CARS.find(c => c.id === plan.car));
    const t = cloneTraffic(templates[plan.car]);
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.add(t.group);
    for (const sx of [-0.62, 0.62]) {
      const fw = glowSprite('#ffe9b0', 1.5); fw.sp.position.set(sx, 0.72, -t.length / 2 - 0.05); g.add(fw.sp); trafficGlowMats.push(fw.m);
      const rw = glowSprite('#ff2418', 1.15); rw.sp.position.set(sx, 0.74, t.length / 2 + 0.05); g.add(rw.sp); trafficGlowMats.push(rw.m);
    }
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
  for (const w of t.rig) w.spinner.setRotationFromAxisAngle(w.spinAxis, -t.dist / w.radius);
  t.x = x; t.z = z;
}

// ---------- input ----------
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, hb: false, nitro: false };
addEventListener('keydown', e => {
  if (e.repeat) return;
  keys[e.code] = true;
  ensureAudio();
  if (e.code === 'KeyC') cycleCamera();
  if (e.code === 'KeyT') cycleTod();
  if (e.code === 'KeyV') setWeather(weatherIdx + 1);
  if (e.code === 'KeyX' && mode === 'drive') toggleTour();
  if (e.code === 'KeyG' || e.code === 'Tab') { e.preventDefault(); mode === 'drive' ? enterGarage() : exitGarage(); }
  if (e.code === 'KeyR' && mode === 'drive') { if (e.shiftKey) retryHome(); else resetToRoad(); }
  if (e.code === 'KeyL' && headlights) toggleLights();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyH') $('help').classList.toggle('hidden');
  if (e.code === 'Enter' && mode === 'garage') exitGarage();
  if (e.code === 'Escape' && mode === 'garage') exitGarage();
  if (mode === 'garage') {
    const digitMap = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8, Digit0: 9 };
    if (e.code in digitMap && CARS[digitMap[e.code]]) setPlayerCar(CARS[digitMap[e.code]]);
    else if (!e.repeat && (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'BracketRight')) cycleGarageCar(1);
    else if (!e.repeat && (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'BracketLeft')) cycleGarageCar(-1);
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
function gamepadState() {
  try {
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gps) {
      if (!gp) continue;
      const ax = gp.axes[0] || 0;
      return {
        left: Math.max(0, -ax), right: Math.max(0, ax),
        throttle: gp.buttons[7] ? gp.buttons[7].value : 0,
        brake: (gp.buttons[6] && gp.buttons[6].value > 0.08) ? 1 : 0,
        handbrake: !!(gp.buttons[0] && gp.buttons[0].pressed),
        nitro: !!(gp.buttons[5] && gp.buttons[5].pressed),
      };
    }
  } catch (e) { /* no gamepad available */ }
  return { left: 0, right: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };
}
const input = () => {
  const gp = gamepadState();
  return {
    throttle: Math.max((keys.KeyW || keys.ArrowUp || touch.gas) ? 1 : 0, gp.throttle),
    brake: (keys.KeyS || keys.ArrowDown || touch.brake || gp.brake) ? 1 : 0,
    left: Math.max((keys.KeyA || keys.ArrowLeft || touch.left) ? 1 : 0, Math.abs(gp.left) > 0.14 ? gp.left : 0),
    right: Math.max((keys.KeyD || keys.ArrowRight || touch.right) ? 1 : 0, Math.abs(gp.right) > 0.14 ? gp.right : 0),
    handbrake: (keys.Space || touch.hb || gp.handbrake) ? 1 : 0,
    nitro: (keys.ShiftLeft || keys.ShiftRight || touch.nitro || gp.nitro) ? 1 : 0,
  };
};
for (const [id, prop] of [['tLeft', 'left'], ['tRight', 'right'], ['tGas', 'gas'], ['tBrake', 'brake'], ['tHb', 'hb'], ['tNitro', 'nitro']]) {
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
  if (!built) return { vF: 0, vR: 0, offroad: false };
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

  // engine / brake / reverse — discrete gears with a torque cut on upshift
  let aLong = 0;
  const kmhAbs = Math.abs(vF) * 3.6;
  let gearNow = 1;
  while (gearNow < 6 && kmhAbs > GEAR_BANDS[gearNow]) gearNow++;
  if (gearNow > (P._gear || 1)) P._cut = 0.14;
  P._gear = gearNow;
  if (P._cut > 0) P._cut -= dt;
  const gearF = [1, 0.95, 0.88, 0.8, 0.7, 0.58][gearNow - 1] * (P._cut > 0 ? 0.12 : 1);
  if (inp.throttle) aLong += def.accel0 * gearF * Math.pow(Math.max(0, 1 - vF / vmax), 0.7);
  // nitro burst (Shift): meter drains while held, short cooldown after release
  P._nitroCd = Math.max(0, (P._nitroCd || 0) - dt);
  if (inp.nitro && !P._boosting && P._nitroCd <= 0 && (P._nitro || 0) > 0) P._boosting = true;
  if (P._boosting) {
    if (!inp.nitro || (P._nitro || 0) <= 0) { P._boosting = false; P._nitroCd = 2.5; }
    else { P._nitro = Math.max(0, P._nitro - 45 * dt); aLong += 7.5; }
  }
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

  // surface model: tarmac / shoulder / dirt / sand / shallows shape grip + drag
  const rd = nearestRoad(P.pos.x, P.pos.z);
  const inCity = Math.abs(P.pos.x) < CITY_RECT + 10 && Math.abs(P.pos.z) < CITY_RECT + 10;
  const onRoad = inCity || (rd.s && rd.d <= rd.s.road.width / 2 + 1);
  const onShoulder = !onRoad && rd.s && rd.d <= rd.s.road.width / 2 + 3.5;
  const gy = heightAt(P.pos.x, P.pos.z);
  const sand = !onRoad && P.pos.z > 700 && gy < 1.8;
  const shallow = gy < -0.35;
  let surfGrip = 1, surfDrag = 0;
  if (shallow) { surfGrip = 0.35; surfDrag = 1.5; }
  else if (sand) { surfGrip = 0.58; surfDrag = 0.85; }
  else if (onShoulder) { surfGrip = 0.85; surfDrag = 0.35; }
  else if (!onRoad) { surfGrip = 0.72; surfDrag = 0.55; }
  if (surfDrag) P.vel.multiplyScalar(Math.exp(-surfDrag * dt));
  const offroad = !onRoad;

  // handbrake hold: parked car stays parked on a slope
  if (inp.handbrake && !inp.throttle && Math.abs(vF) < 1.2) P.vel.addScaledVector(_F, -vF);

  // yaw (kinematic bicycle, smoothed) + drift boost on handbrake
  let yawT = vF / built.wheelbase * Math.tan(P.steer);
  if (inp.handbrake) yawT *= 1.45;
  yawT = clamp(yawT, -1.7, 1.7);
  const yawResp = lerp(9.5, 5.0, sstep(0, vmax, Math.abs(vF)));
  P.yawRate += (yawT - P.yawRate) * Math.min(1, dt * yawResp);
  P.heading += P.yawRate * dt;

  // lateral grip kill (in the NEW heading frame)
  const sin2 = Math.sin(P.heading), cos2 = Math.cos(P.heading);
  _F.set(-sin2, 0, -cos2); _R.set(cos2, 0, -sin2);
  vF = P.vel.dot(_F);
  const vR = P.vel.dot(_R);
  const gripRate = (inp.handbrake ? 1.15 : def.grip * 0.9 * (0.9 + (def.aero || 0.4) * Math.pow(Math.abs(vF) / vmax, 2) * 1.7) * surfGrip) * (1 - 0.34 * wetCur);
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
      P._hitT = 0;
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

  // drift scoring v2: metres at >=9deg & >6 m/s, +0.5x per opposite-side transition (Fuji-style rules)
  {
    P._hitT = (P._hitT === undefined ? 99 : P._hitT + dt);
    const vs = Math.abs(vF), vl = Math.abs(vR);
    const slipDeg = vs > 0.5 ? Math.atan2(vl, vs) * 180 / Math.PI : 0;
    P._slipDeg = slipDeg;
    if (vs > 6 && slipDeg >= 9) {
      const side = vR >= 0 ? 1 : -1;
      const distDelta = vs * dt;
      if (P._driftSide !== side) {
        if (P._driftSide !== undefined && (P._lastDriftDist || 0) >= 8 && (P._driftGapT || 99) < 2) {
          P._driftChain = Math.min(3, (P._driftChain || 1) + 0.5);
        }
        P._driftSide = side; P._curDriftDist = 0;
      }
      P._curDriftDist = (P._curDriftDist || 0) + distDelta;
      P._lastDriftDist = P._curDriftDist;
      P._driftGapT = 0;
      const rate = (1.5 + vs * 0.07) * (1 + slipDeg / 40) * (P._driftChain || 1);
      P._driftScore = (P._driftScore || 0) + distDelta * rate;
      P._driftShow = 1.8;
      P._nitro = Math.min(100, (P._nitro || 0) + 17 * dt);
    } else {
      P._driftGapT = (P._driftGapT || 0) + dt;
      if (P._driftGapT > 2) { P._driftChain = 1; P._driftSide = undefined; P._curDriftDist = 0; }
      P._driftShow = Math.max(0, (P._driftShow || 0) - dt);
    }
    if (P._hitT < 0.3) P._driftChain = 1;
  }
  return { vF, vR, offroad };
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
    w.spinner.setRotationFromAxisAngle(w.spinAxis, -P.dist / w.radius);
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
const CAMS = ['Chase', 'Near', 'Hood', 'Cockpit'];
let camIdx = 0;
const camPos = new THREE.Vector3(6, 4, 10);
const camLook = new THREE.Vector3();
let shake = 0;
function cycleCamera() {
  camIdx = (camIdx + 1) % CAMS.length;
  flashMsg(CAMS[camIdx] + ' camera');
}
function snapCamera() {
  P.ySm = heightAt(P.pos.x, P.pos.z);
  const fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
  camPos.set(P.pos.x - fx * 10.5, P.ySm + 3.4, P.pos.z - fz * 10.5);
  camLook.set(P.pos.x, P.ySm + 1.1, P.pos.z);
}
function driveCamera(dt, vF, tNow) {
  const fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
  if (CAMS[camIdx] === 'Cockpit') {
    const local = new THREE.Vector3(-0.38, 1.17, P.built ? P.built.length * 0.05 : 0.2);
    const wp = carGroup.localToWorld(local.clone());
    camera.position.copy(wp);
    camera.lookAt(wp.x + fx * 26, wp.y - 1.7, wp.z + fz * 26);
    if (Math.abs(camera.fov - 66) > 0.05) { camera.fov = 66; camera.updateProjectionMatrix(); }
    return;
  }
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
  { const minY = heightAt(camera.position.x, camera.position.z) + 0.7;
    if (camera.position.y < minY) camera.position.y = minY; }
  camera.lookAt(camLook);
  const targetFov = 62 + sstep(0, P.def.topKmh / 3.6, Math.abs(vF)) * 10 + (P._boosting ? 7 : 0);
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
  if (!P._home) P._home = { x: P.pos.x, z: P.pos.z, h: P.heading };
  snapCamera();
  if (camera.fov !== 62) { camera.fov = 62; camera.updateProjectionMatrix(); }
}
function renderGarageSelection() {
  document.querySelectorAll('.carCard').forEach(el => {
    const sel = el.dataset.id === P.def.id;
    el.classList.toggle('sel', sel);
    if (sel) el.scrollIntoView({ block: 'nearest' });
  });
  const cc = $('carCounter');
  if (cc) cc.textContent = (CARS.findIndex(c => c.id === P.def.id) + 1) + ' / ' + CARS.length;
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
  document.querySelectorAll('.wxBtn').forEach(b => b.onclick = () => { ensureAudio(); setWeather(+b.dataset.wx); });
}

// ---------- engine audio ----------
let AC = null, engOsc = null, engSub = null, engGain = null, engFilter = null, muted = false;
let windGain = null, skidGain = null, intakeGain = null, intakeFilter = null, rainGain = null;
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
    // shared noise buffer → wind, tyre skid, intake layers
    const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const mkNoise = () => { const src = AC.createBufferSource(); src.buffer = nb; src.loop = true; src.start(); return src; };
    const bpWind = AC.createBiquadFilter(); bpWind.type = 'bandpass'; bpWind.frequency.value = 480; bpWind.Q.value = 0.5;
    windGain = AC.createGain(); windGain.gain.value = 0;
    mkNoise().connect(bpWind); bpWind.connect(windGain); windGain.connect(AC.destination);
    const bpSkid = AC.createBiquadFilter(); bpSkid.type = 'bandpass'; bpSkid.frequency.value = 950; bpSkid.Q.value = 1.8;
    skidGain = AC.createGain(); skidGain.gain.value = 0;
    mkNoise().connect(bpSkid); bpSkid.connect(skidGain); skidGain.connect(AC.destination);
    intakeFilter = AC.createBiquadFilter(); intakeFilter.type = 'lowpass'; intakeFilter.frequency.value = 500;
    intakeGain = AC.createGain(); intakeGain.gain.value = 0;
    mkNoise().connect(intakeFilter); intakeFilter.connect(intakeGain); intakeGain.connect(AC.destination);
    const lpRain = AC.createBiquadFilter(); lpRain.type = 'lowpass'; lpRain.frequency.value = 900;
    rainGain = AC.createGain(); rainGain.gain.value = WEATHERS[weatherIdx].rain * 0.12;
    mkNoise().connect(lpRain); lpRain.connect(rainGain); rainGain.connect(AC.destination);
  } catch (e) { AC = null; }
}
function toggleMute() {
  muted = !muted;
  flashMsg(muted ? 'Sound off' : 'Sound on');
}
function audioUpdate(rpm01, throttle, kmh = 0, vLat = 0, hb = false) {
  if (!AC) return;
  const t = AC.currentTime;
  const f = 48 + rpm01 * 270;
  engOsc.frequency.setTargetAtTime(f, t, 0.06);
  engSub.frequency.setTargetAtTime(f / 2, t, 0.06);
  engFilter.frequency.setTargetAtTime(420 + rpm01 * 2900 + throttle * 500, t, 0.08);
  engGain.gain.setTargetAtTime(muted ? 0 : 0.045 + rpm01 * 0.075 + throttle * 0.035, t, 0.09);
  windGain.gain.setTargetAtTime(muted ? 0 : Math.min(0.16, Math.pow(kmh / 310, 2) * 0.16), t, 0.18);
  let skid = 0;
  if (kmh > 18 && Math.abs(vLat) > 2.4) skid = Math.min(0.2, (Math.abs(vLat) - 2.4) * 0.045);
  else if (hb && kmh > 25) skid = 0.13;
  skidGain.gain.setTargetAtTime(muted ? 0 : skid, t, 0.05);
  intakeFilter.frequency.setTargetAtTime(340 + rpm01 * 1150, t, 0.08);
  intakeGain.gain.setTargetAtTime(muted ? 0 : throttle * 0.055 + rpm01 * 0.018, t, 0.09);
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
const GEAR_BANDS = [0, 55, 95, 140, 190, 250, 340];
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
  const dr = $('drift');
  if (dr) {
    const show = (P._driftShow || 0) > 0 && (P._driftScore || 0) > 0;
    dr.classList.toggle('hidden', !show);
    if (show) {
      $('driftScore').textContent = Math.round(P._driftScore);
      $('driftChain').textContent = Math.round(P._slipDeg || 0) + '° · ×' + (P._driftChain || 1).toFixed(1) + ' CHAIN';
    }
  }
  const nf = $('nitroFill');
  if (nf) {
    nf.style.width = (P._nitro || 0) + '%';
    nf.style.background = P._boosting ? '#7df0ff' : ((P._nitroCd || 0) > 0 ? '#5a6a72' : '#ffb03a');
  }
  const lapEl = $('lap');
  if (lapEl) lapEl.textContent = P._lapArmed ? ('LAP ' + fmtLap(P._lapTime || 0) + ' · BEST ' + (P._lapBest ? fmtLap(P._lapBest) : '—')) : (P._lapBest ? ('BEST LAP ' + fmtLap(P._lapBest)) : 'RING LAP — cross the start line');
  return rpm;
}

// ---------- rain, tyre smoke, movie tour ----------
const RAIN_MAX = 2600;
const rainTex = (() => {
  const c = document.createElement('canvas'); c.width = 16; c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(7, 0, 2, 64);
  return new THREE.CanvasTexture(c);
})();
const rainPos = new Float32Array(RAIN_MAX * 3);
const rainSpd = new Float32Array(RAIN_MAX);
for (let i = 0; i < RAIN_MAX; i++) {
  rainPos[i * 3] = (Math.random() - 0.5) * 70;
  rainPos[i * 3 + 1] = Math.random() * 45;
  rainPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
  rainSpd[i] = 24 + Math.random() * 10;
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMat = new THREE.PointsMaterial({ size: 0.55, map: rainTex, transparent: true, opacity: 0, depthWrite: false, color: '#cfe0ef', sizeAttenuation: true });
const rainPts = new THREE.Points(rainGeo, rainMat);
rainPts.frustumCulled = false; rainPts.visible = false;
scene.add(rainPts);
let rainLevel = 0;
function updateRain(dt) {
  rainLevel += (WEATHERS[weatherIdx].rain - rainLevel) * Math.min(1, dt * 2.2);
  rainPts.visible = rainLevel > 0.02;
  if (!rainPts.visible) return;
  rainMat.opacity = rainLevel * 0.42;
  rainGeo.setDrawRange(0, Math.floor(RAIN_MAX * (0.25 + rainLevel * 0.75)));
  const fall = (26 + rainLevel * 16) * dt;
  for (let i = 0; i < RAIN_MAX; i++) {
    let y = rainPos[i * 3 + 1] - rainSpd[i] * dt - fall * 0.3;
    if (y < 0) y += 45;
    rainPos[i * 3 + 1] = y;
    rainPos[i * 3] -= dt * 2.5 * rainLevel;
    if (rainPos[i * 3] < -35) rainPos[i * 3] += 70;
  }
  rainGeo.attributes.position.needsUpdate = true;
  rainPts.position.set(camera.position.x, Math.max(camera.position.y - 20, 0), camera.position.z);
}
const smokePool = [];
for (let i = 0; i < 36; i++) {
  const sm = new THREE.SpriteMaterial({ map: glowTex, color: '#9aa0a4', transparent: true, opacity: 0, depthWrite: false });
  const sp = new THREE.Sprite(sm); sp.scale.set(0.7, 0.7, 1); sp.visible = false; scene.add(sp);
  smokePool.push({ sp, life: 0, vx: 0, vy: 0, vz: 0 });
}
let smokeIdx = 0;
const _wv = new THREE.Vector3();
function updateSmoke(dt) {
  const slipping = (P._driftShow || 0) > 0.4 && Math.abs(P._vLat || 0) > 2.4;
  if (slipping && P.built) {
    for (const w of P.built.rig) {
      if (w.front) continue;
      w.spinner.getWorldPosition(_wv);
      const s = smokePool[smokeIdx++ % smokePool.length];
      s.life = 0.75; s.sp.visible = true;
      s.sp.position.set(_wv.x, _wv.y + 0.15, _wv.z);
      s.vx = (Math.random() - 0.5) * 1.2; s.vy = 0.9 + Math.random() * 0.7; s.vz = (Math.random() - 0.5) * 1.2;
      s.sp.scale.set(0.7, 0.7, 1);
    }
  }
  for (const s of smokePool) {
    if (s.life <= 0) continue;
    s.life -= dt;
    if (s.life <= 0) { s.sp.visible = false; s.sp.material.opacity = 0; continue; }
    s.sp.position.x += s.vx * dt; s.sp.position.y += s.vy * dt; s.sp.position.z += s.vz * dt;
    const k = 1 - s.life / 0.75;
    const sc = 0.7 + k * 1.9; s.sp.scale.set(sc, sc, 1);
    s.sp.material.opacity = 0.32 * (1 - k);
  }
}
let tourOn = false, tourS = 0, tourAngle = 0;
function toggleTour() {
  if (tourOn) { tourOn = false; snapCamera(); flashMsg('Tour ended — you have the wheel'); return; }
  let best = Infinity, bi = 0;
  ringPath.samples.forEach((smpl, i) => { const d = (smpl.x - P.pos.x) ** 2 + (smpl.z - P.pos.z) ** 2; if (d < best) { best = d; bi = i; } });
  tourS = ringPath.cum[bi];
  tourAngle = Math.atan2(camera.position.x - P.pos.x, camera.position.z - P.pos.z);
  tourOn = true;
  flashMsg('Movie tour — press WASD or X to take over');
}
function tourStep(dt, tNow) {
  if (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight || keys.Space) {
    tourOn = false; snapCamera(); flashMsg('You have the wheel'); return;
  }
  const speed = 11;
  tourS += speed * dt;
  const p = ringPath.at(tourS), pa = ringPath.at(tourS + 9), pb = ringPath.at(tourS - 9);
  const rx = -p.dz, rz = p.dx;
  P.pos.set(p.x + rx * 3.0, 0, p.z + rz * 3.0);
  P.heading = Math.atan2(-p.dx, -p.dz);
  const fx = -Math.sin(P.heading), fz = -Math.cos(P.heading);
  P.vel.set(fx * speed, 0, fz * speed);
  P.dist = tourS;
  let dH = Math.atan2(-pa.dx, -pa.dz) - Math.atan2(-pb.dx, -pb.dz);
  while (dH > Math.PI) dH -= 2 * Math.PI;
  while (dH < -Math.PI) dH += 2 * Math.PI;
  P.steer = clamp(dH * 1.4, -0.8, 0.8);
  P.yawRate = 0;
  poseCar(dt, speed, 0);
  tourAngle += dt * 0.1;
  const r = 14 + Math.sin(tNow * 0.11) * 3.5;
  const hh = P.ySm + 3.4 + Math.sin(tNow * 0.19 + 1.3) * 1.9;
  camera.position.set(P.pos.x + Math.sin(tourAngle) * r, hh, P.pos.z + Math.cos(tourAngle) * r);
  camera.lookAt(P.pos.x, P.ySm + 1.15, P.pos.z);
  if (Math.abs(camera.fov - 55) > 0.05) { camera.fov += (55 - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix(); }
}

// ---------- skid marks, ring lap timer, practice placement ----------
const SKID_MAX = 6000;
const skidGeo = new THREE.PlaneGeometry(0.34, 1.15); skidGeo.rotateX(-Math.PI / 2);
const skidMesh = new THREE.InstancedMesh(skidGeo, new THREE.MeshBasicMaterial({ color: '#0b0b0d', transparent: true, opacity: 0.5, depthWrite: false }), SKID_MAX);
skidMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
skidMesh.count = 0; skidMesh.frustumCulled = false; skidMesh.renderOrder = 2;
scene.add(skidMesh);
const skidState = { idx: 0, count: 0, last: {} };
const _sm = new THREE.Matrix4(), _sq = new THREE.Quaternion(), _se = new THREE.Euler(), _sv = new THREE.Vector3(), _ss = new THREE.Vector3(1, 1, 1);
function updateSkids() {
  if (!P.built || mode !== 'drive' || tourOn) return;
  const slipping = (P._driftShow || 0) > 0.3 || (P._hb && Math.abs(P.vel.length()) > 4);
  if (!slipping) return;
  for (const w of P.built.rig) {
    if (w.front) continue;
    w.spinner.getWorldPosition(_wv);
    const key = w.spinner.uuid;
    const lp = skidState.last[key];
    if (lp && Math.hypot(_wv.x - lp.x, _wv.z - lp.z) < 0.75) continue;
    skidState.last[key] = { x: _wv.x, z: _wv.z };
    _se.set(0, P.heading, 0); _sq.setFromEuler(_se);
    _sv.set(_wv.x, heightAt(_wv.x, _wv.z) + 0.04, _wv.z);
    _sm.compose(_sv, _sq, _ss);
    skidMesh.setMatrixAt(skidState.idx, _sm);
    skidState.idx = (skidState.idx + 1) % SKID_MAX;
    skidState.count = Math.min(SKID_MAX, skidState.count + 1);
    skidMesh.count = skidState.count;
    skidMesh.instanceMatrix.needsUpdate = true;
  }
}
window.__skids = skidState;
let lapIdx = -1, lapCum = 0, lapTime = 0, lapBest = 0, lapArmed = false;
function fmtLap(t) { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }
function updateLap(dt) {
  const S = ringPath.samples, n = S.length;
  let bi = 0, bd = Infinity;
  for (let i = 0; i < n; i++) { const dx = S[i].x - P.pos.x, dz = S[i].z - P.pos.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; bi = i; } }
  if (lapIdx < 0 || P._lapReset) { lapIdx = bi; lapCum = bi; lapTime = 0; lapArmed = false; P._lapReset = false; }
  else {
    let di = bi - lapIdx;
    if (di > n / 2) di -= n; else if (di < -n / 2) di += n;
    if (Math.abs(di) > n * 0.25) { lapIdx = bi; lapCum = bi; lapTime = 0; lapArmed = false; }
    else {
      const prevK = Math.floor(lapCum / n);
      lapCum += di; lapIdx = bi;
      const newK = Math.floor(lapCum / n);
      if (Math.abs(P.vel.length()) > 0.5) lapTime += dt;
      if (newK > prevK) {
        if (lapArmed && lapTime > 5) lapBest = lapBest ? Math.min(lapBest, lapTime) : lapTime;
        lapArmed = true; lapTime = 0;
      } else if (newK < prevK) { lapArmed = false; lapTime = 0; }
    }
  }
  P._lapTime = lapTime; P._lapBest = lapBest; P._lapArmed = lapArmed; P._lapCum = lapCum; P._lapBi = lapIdx;
}
function retryHome() {
  if (!P._home) { resetToRoad(); return; }
  P.pos.set(P._home.x, 0, P._home.z); P.heading = P._home.h;
  P.vel.set(0, 0, 0); P.yawRate = 0; P.steer = 0; P._gear = 1; P._cut = 0; P._lapReset = true;
  snapCamera();
  flashMsg('Back to start — Shift+R retries');
}
// click the ground to place the car there for corner practice
const _ray = new THREE.Raycaster();
let _downT = 0, _downX = 0, _downY = 0;
renderer.domElement.addEventListener('pointerdown', e => { _downT = performance.now(); _downX = e.clientX; _downY = e.clientY; });
renderer.domElement.addEventListener('pointerup', e => {
  if (mode !== 'drive' || tourOn) return;
  if (performance.now() - _downT > 350 || Math.hypot(e.clientX - _downX, e.clientY - _downY) > 6) return;
  const r = renderer.domElement.getBoundingClientRect();
  const nd = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  _ray.setFromCamera(nd, camera);
  const hits = _ray.intersectObjects([W.terrainMesh, W.groundMesh].filter(Boolean), false);
  if (!hits.length) return;
  const p = hits[0].point;
  if (Math.hypot(p.x, p.z) > 1460) return;
  P.pos.set(p.x, 0, p.z);
  const nr = nearestRoad(p.x, p.z);
  if (nr.s && nr.d < 30) P.heading = Math.atan2(-nr.s.dx, -nr.s.dz);
  P.vel.set(0, 0, 0); P.yawRate = 0; P.steer = 0; P._gear = 1; P._cut = 0; P._lapReset = true;
  snapCamera();
  flashMsg('Practice spot set — W to drive · Shift+R retries here');
});

// ---------- main loop ----------
let last = performance.now(), hudTimer = 0;
const STEP = 1 / 120;
let acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const tNow = now / 1000;
  updateWorld(dt);
  updateRain(dt); updateSmoke(dt); updateSkids();
  for (const t of traffic) trafficPose(t, dt);

  applyTod(Math.min(dt, 0.05));
  const inp = input();
  let vF = P.vel.length() * Math.sign(P.vel.dot(new THREE.Vector3(-Math.sin(P.heading), 0, -Math.cos(P.heading))) || 1);
  if (mode === 'drive') {
    updateLap(Math.max(dt, 1e-4));
    if (tourOn) { tourStep(Math.max(dt, 1e-4), tNow); }
    else {
    // fixed-step accumulator: stable physics at any frame rate
    acc += Math.min(dt, 0.25);
    const prevV = vF;
    let steps = 0;
    let lastVR = 0;
    while (acc >= STEP && steps < 8) { const r = physicsStep(STEP, inp); vF = r.vF; lastVR = r.vR || 0; acc -= STEP; steps++; }
    if (headlights) {
      for (const m of headlights.frontMats) m.opacity = headlights.on ? 0.3 + nightF * 0.65 : 0;
      headlights.rearMat.opacity = clamp(0.15 + nightF * 0.6 + (inp.brake ? 0.55 : 0) + (inp.handbrake ? 0.3 : 0), 0, 1);
    }
    P._vLat = lastVR; P._hb = !!inp.handbrake;
    if (steps >= 8) acc = 0;
    const simDt = Math.max(steps * STEP, 1e-4);
    const aEst = (vF - prevV) / simDt;
    poseCar(Math.max(dt, 1e-4), vF, aEst);
    driveCamera(dt, vF, tNow);
    }
  } else {
    poseCar(Math.max(dt, 1e-4), 0, 0);
    garageCamera(dt);
  }
  sun.position.copy(carGroup.position).addScaledVector(curSunDir, 190);
  sun.target.position.copy(carGroup.position);
  sun.target.updateMatrixWorld();

  hudTimer += dt;
  if (hudTimer > 0.1) {
    hudTimer = 0;
    if (mode === 'drive') {
      const rpm = hudUpdate(vF, inp.throttle);
      audioUpdate(rpm, inp.throttle, Math.abs(P.vel.length() * 3.6), P._vLat || 0, P._hb || false);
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
    flashMsg('Press ENTER to roll out · T time · V weather · X tour');
  } catch (e) {
    $('loading').querySelector('p').textContent = 'Failed to load cars: ' + e.message;
    console.error(e);
  }
  window.__P = P; window.__traffic = traffic; window.__snap = snapCamera; window.__ring = ringPath; window.__trafficPose = trafficPose; window.__h = heightAt; window.__nr = nearestRoad; window.__cam = camera;
  window.__cycleCar = d => cycleGarageCar(d);
  window.__todSnap = i => { todIdx = ((i % TOD.length) + TOD.length) % TOD.length; todLastLabel = ''; applyTod(10); }; window.__weather = i => setWeather(i, true);
  window.__sim = (secs, inp) => {
    const n = Math.round(secs / STEP); let r = { vF: 0 };
    for (let i = 0; i < n; i++) r = physicsStep(STEP, inp);
    poseCar(STEP, r.vF, 0);
    updateSkids();
    return { x: P.pos.x, z: P.pos.z, kmh: Math.abs(P.vel.length() * 3.6), heading: P.heading, vF: r.vF };
  };
  requestAnimationFrame(loop);
})();
