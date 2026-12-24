// SCULTA Drive — entry point: renderer, world, vehicles, traffic, sky,
// post-processing, HUD, input and the game loop.
import * as THREE from 'three';
import { Input } from './input.js';
import { SPECS } from './specs.js';
import { loadManifest, loadCar } from './cars.js';
import { World } from './world.js';
import { loadCityTextures } from './textures.js';
import { Vehicle } from './vehicle.js';
import { SkyEnv } from './sky.js';
import { PostFX } from './postfx.js';
import { GameAudio } from './audio.js';
import { Traffic } from './traffic.js';
import { CameraRig } from './camera.js';
import { HUD } from './hud.js';
import { QUALITY_TIERS, tierById, pickInitialTier, nextTier, applyQuality } from './quality.js';

const canvas = document.getElementById('view');
const hud = new HUD();
const input = new Input();

// Surface runtime errors + shader-compile failures ON SCREEN so they can be
// screenshot without opening a console.
function showErr(text) {
  let el = document.getElementById('errbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'errbar';
    el.style.cssText = 'position:fixed;left:8px;top:110px;z-index:99;max-width:74vw;background:#7c1111;'
      + 'color:#fff;font:11px/1.45 ui-monospace,monospace;padding:7px 10px;border-radius:6px;'
      + 'white-space:pre-wrap;pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,.5)';
    document.body.appendChild(el);
  }
  el.textContent = String(text).slice(0, 600);
}
addEventListener('error', (e) => showErr(`ERROR: ${e.message}\n${(e.error?.stack || '').split('\n').slice(0, 4).join('\n')}`));
addEventListener('unhandledrejection', (e) => showErr(`REJECTION: ${e.reason?.message || e.reason}\n${(e.reason?.stack || '').split('\n').slice(0, 4).join('\n')}`));
const _consoleError = console.error.bind(console);
console.error = (...args) => {
  _consoleError(...args);
  const msg = args.map((a) => (a && a.message) || String(a)).join(' ').slice(0, 500);
  if (/THREE|shader|WebGL|GLSL|INVALID|error/i.test(msg)) showErr(`CONSOLE: ${msg}`);
};

// ?raw bypasses post-processing entirely (render straight to screen) — used to
// bisect "white frame" between scene/lighting and the composer chain.
const RAW_RENDER = new URLSearchParams(location.search).has('raw');

// On-screen debug line: proves which build is running, whether the loop is
// alive, how much is drawing, and where the camera is. NEVER allowed to throw
// — diagnostics must not be able to kill the game loop.
let FRAME_N = 0, dbgAcc = 0, dbgEl = null;
function dbgFrame(dt) {
  try {
    FRAME_N++;
    dbgAcc += dt;
    if (dbgEl && dbgAcc < 0.5) return;
    dbgAcc = 0;
    if (!dbgEl) {
      dbgEl = document.createElement('div');
      dbgEl.id = 'dbgline';
      dbgEl.style.cssText = 'position:fixed;left:8px;top:46px;z-index:98;font:10px ui-monospace,monospace;'
        + 'color:#9fd0ff;background:rgba(8,12,20,.72);padding:4px 8px;border-radius:5px;'
        + 'pointer-events:none;letter-spacing:.02em;white-space:pre-wrap;max-width:94vw;line-height:1.5';
      document.body.appendChild(dbgEl);
    }
    const info = renderer.info.render;
    const camD = playerRig ? camera.position.distanceTo(playerRig.root.position).toFixed(1) : '?';
    const camY = camera.position.y.toFixed(2);
    const carY = playerRig ? playerRig.root.position.y.toFixed(2) : '?';
    // Actual pixels off the framebuffer (GL y=0 is bottom): proves what the
    // "white" really is — 255,255,255 = blown out, blue = sky, gray = asphalt.
    let px = 'px ?';
    try {
      const gl = renderer.getContext();
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const probe = (fx, fy) => {
        const b = new Uint8Array(4);
        gl.readPixels((W * fx) | 0, (H * fy) | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
        return `${b[0]},${b[1]},${b[2]}`;
      };
      px = `px ctr ${probe(0.5, 0.5)} sky ${probe(0.5, 0.92)} gnd ${probe(0.5, 0.1)}`;
    } catch (e) { px = 'px err'; }
    dbgEl.textContent = `build ${typeof __BUILD !== 'undefined' ? __BUILD : '?'} · f ${FRAME_N} · dt ${(dt * 1000).toFixed(1)}ms`
      + ` · ${info.calls} calls · ${(info.triangles / 1000) | 0}k tris · camΔ ${camD}m · camY ${camY} carY ${carY}`
      + ` · ${px}` + (RAW_RENDER ? ' · RAW' : '');
  } catch (e) {
    try { if (dbgEl) dbgEl.textContent = `dbg error: ${e.message}`; } catch (_) { /* ignore */ }
  }
}

const isTouch = matchMedia('(pointer: coarse)').matches
  || ('ontouchstart' in window && Math.min(innerWidth, innerHeight) < 950);
if (isTouch) document.body.classList.add('touch');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  document.getElementById('loading-text').textContent = 'WebGL not available in this browser.';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.25, 2400);
camera.position.set(0, 6, -14);

const sky = new SkyEnv(renderer, scene);
const world = new World(scene);
const camRig = new CameraRig(camera, world);
const audio = new GameAudio();
const post = new PostFX(renderer, scene, camera);

let manifest = [];
let rigData = {};              // slug -> {auto, studio} (fetched once)
let vehicle = null;
let playerRig = null;
let traffic = null;
let currentSlug = null;

let gameHour = 10.5;
let timeFlow = true;
const TIME_RATE = 0.04;        // game-hours per real second (~10 min day)
let headlightsManual = false;  // null = auto
let aoOn = true;
let paused = true;             // menu open -> physics paused
let started = false;
let odoKm = 0;

// ---------------------------------------------------------------- graphics quality
// Manual Low/Balanced/High/Ultra/Max tiers (see src/quality.js). The choice is
// persisted, can be set from the menu panel or with ?q=<tier>, and cycled in
// game with G. There is deliberately NO silent auto-stepping any more — the
// player picks the tier their machine can handle.
let qualityId = pickInitialTier(typeof localStorage !== 'undefined' ? localStorage : null,
  typeof location !== 'undefined' ? location.search : '', isTouch);
let currentTier = tierById(qualityId);
function applyQualityNow(announce = false) {
  const applied = applyQuality(currentTier, {
    renderer, post, sky, camera, scene, traffic,
    width: innerWidth, height: innerHeight,
    devicePixelRatio: (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
  });
  aoOn = currentTier.ao;
  document.querySelectorAll('#perf-btns button').forEach((b) => b.classList.toggle('active', b.dataset.q === qualityId));
  const nowEl = document.getElementById('perf-now'); if (nowEl) nowEl.textContent = `· ${currentTier.label}`;
  const descEl = document.getElementById('perf-desc'); if (descEl) descEl.textContent = currentTier.desc;
  try { localStorage.setItem('sculta-quality-v1', qualityId); } catch { /* private mode */ }
  if (announce) hud.toast(`Graphics: ${currentTier.label} — ${Math.round(applied.dpr * 100)}% res · ${applied.shadowSize ? `${applied.shadowSize}px shadows` : 'shadows off'}`, 2.4);
  return applied;
}
function setQuality(id, announce = true) {
  qualityId = QUALITY_TIERS[id] ? id : 'high';
  currentTier = tierById(qualityId);
  applyQualityNow(announce);
}
document.querySelectorAll('#perf-btns button').forEach((b) => b.addEventListener('click', () => setQuality(b.dataset.q)));
applyQualityNow(false);

const PHYS_DT = 1 / 120;
let accumulator = 0;
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();

// ---------------------------------------------------------------- helpers
async function fetchRig(slug) {
  if (rigData[slug]) return rigData[slug];
  const [auto, studio] = await Promise.all([
    fetch(`assets/cars/${slug}/rig_auto.json`).then((r) => r.ok ? r.json() : null).catch(() => null),
    fetch(`assets/cars/${slug}/rig.json`).then((r) => r.ok ? r.json() : null).catch(() => null),
  ]);
  rigData[slug] = { auto, studio };
  return rigData[slug];
}

function specOf(slug) {
  return SPECS[slug] || SPECS['tidewater-63'];
}

async function spawnPlayer(slug, intro = true) {
  const spec = specOf(slug);
  hud.setLoading(0.15, `Preparing ${slug}…`);
  const rd = await fetchRig(slug);
  hud.setLoading(0.55, `Rigging ${slug}…`);

  // remove previous
  if (playerRig) scene.remove(playerRig.root);
  playerRig = await loadCar(slug, rd.auto, rd.studio, { spec, tag: 'player' });
  scene.add(playerRig.root);

  if (vehicle) vehicle.dispose?.();
  vehicle = new Vehicle(spec, playerRig, world);
  vehicle.onShift = () => audio.shift();
  vehicle.onBackfire = () => audio.backfire();
  vehicle.onImpact = (strength) => {
    audio.impact(strength);
    camRig.addShake(Math.min(0.4, strength * 0.35));
  };
  currentSlug = slug;
  audio.setSpec(spec);          // rebuild the engine voice for this car
  hud.el.carName.textContent = spec.name || slug;

  // spawn: intersection nearest origin, right lane heading +Z
  const lane = -3.6;
  const spawn = new THREE.Vector3(lane, 0, -46);
  spawn.y = world.heightAt(spawn.x, spawn.z);
  vehicle.reset(spawn, 0);

  camRig.snapNext = true;
  camRig.intro = intro ? 4.6 : 0;
  hud.setLoading(1);
  hud.showMenu(false);
  paused = false;
  if (intro) hud.toast(spec.name || slug, 3);
}

// ---------------------------------------------------------------- boot
async function boot() {
  hud.setLoading(0.04, 'Loading surface textures…');
  try { world.setCityTextures(await loadCityTextures('assets/textures/')); } catch (e) { /* procedural fallback */ }
  hud.setLoading(0.08, 'Building the city…');
  await new Promise((r) => setTimeout(r, 10));
  world.build();
  hud.setLoading(0.2, 'Loading generated city…');
  await world.loadCity('assets/map/city.glb');

  hud.setLoading(0.3, 'Fetching collection…');
  manifest = await loadManifest();
  hud.buildCarGrid(manifest, onPick);

  // default car for the menu backdrop
  await spawnPlayer(manifest[0]?.slug || 'vesper-k04', false);

  hud.setLoading(0.75, 'Starting traffic…');
  traffic = new Traffic(scene, world, manifest);
  await traffic.init();
  applyQualityNow(false);   // retune built-city materials + traffic count for the tier

  // pre-warm shaders + first frame
  hud.setLoading(0.95, 'Compiling shaders…');
  renderer.compile(scene, camera);
  hud.setLoading(1);
  hud.showMenu(true);
  paused = true;
  started = true;
  requestAnimationFrame(loop);
}

async function onPick(slug) {
  if (!paused) return;
  audio.init(); audio.resume();
  hud.el.menu.classList.add('hidden');
  try {
    await spawnPlayer(slug, true);
  } catch (e) {
    console.error(e);
    hud.toast('Failed to load car', 2.5);
    hud.showMenu(true);
  }
}

// ---------------------------------------------------------------- input
let brakeHold = 0;
let throttleHold = 0;

function handleInputs(dt) {
  input.begin();

  const help = document.getElementById('help');
  if (input.hit('KeyH') || input.hit('Slash')) help.classList.toggle('hidden');
  if (input.hit('Escape')) {
    if (hud.mapOpen) { hud.toggleMap(false); }
    else if (!help.classList.contains('hidden')) { help.classList.add('hidden'); }
    else if (paused) {
      // close the menu and resume the current car
      if (vehicle) { paused = false; hud.showMenu(false); camRig.snapNext = true; }
    } else {
      paused = true;
      hud.showMenu(true);
    }
  }

  if (input.hit('KeyG')) setQuality(nextTier(qualityId));

  const v = vehicle;
  if (!v || paused) return;

  const thr = input.throttle();
  const brk = input.brake();
  v.input.throttle = thr;
  v.input.steer = input.steer();
  v.input.handbrake = input.handbrake();

  // brake <-> reverse logic (auto gearbox)
  if (brk > 0) {
    brakeHold += dt;
    if (v.speed < 0.8 && brakeHold > 0.4 && v.gear !== -1 && v.gear !== 0) v.toReverse();
  } else brakeHold = 0;

  if (thr > 0) {
    throttleHold += dt;
    if (v.gear === -1 && v.speed > -0.4) v.toForward();
  } else throttleHold = 0;

  // manual gearbox
  if (input.hit('KeyE')) v.shiftUp();
  if (input.hit('KeyQ')) v.shiftDown();
  if (input.hit('KeyX')) {
    v.autoMode = !v.autoMode;
    hud.toast(v.autoMode ? 'Automatic' : 'Manual', 1.4);
  }

  if (input.hit('KeyC')) hud.toast(camRig.cycle().toUpperCase(), 1.2);
  if (input.hit('KeyR')) respawn();
  if (input.hit('KeyL')) {
    // cycle auto -> on -> off -> auto
    if (headlightsManual === null) headlightsManual = true;
    else if (headlightsManual === true) headlightsManual = false;
    else headlightsManual = null;
    hud.toast(headlightsManual === null ? 'Lights: auto' : headlightsManual ? 'Lights: on' : 'Lights: off', 1.4);
  }
  if (input.hit('KeyT')) { gameHour = (gameHour + 0.5) % 24; timeDirty = true; }
  if (input.hit('KeyY')) { gameHour = (gameHour + 23.5) % 24; timeDirty = true; }
  if (input.hit('KeyV')) { timeFlow = !timeFlow; hud.toast(timeFlow ? 'Time flows' : 'Time paused', 1.4); }
  if (input.hit('KeyO')) { aoOn = !aoOn; post.setAO(aoOn); hud.toast(aoOn ? 'AO on' : 'AO off', 1.2); }
  if (input.hit('KeyM')) { const open = hud.toggleMap(); hud.toast(open ? 'City map — 10 × 10 km' : 'Back to driving', 1.4); }
  if (input.hit('KeyU')) { audio.setMuted(!audio.muted); hud.toast(audio.muted ? 'Muted' : 'Sound on', 1.2); }
}
let timeDirty = false;

function respawn() {
  const p = vehicle.pos;
  const nr = world.nearestRoad(p.x, p.z);
  let x, z, yaw;
  if (nr.vertical) {
    // vertical road: drive +Z, right lane sits at x = road − 3.6
    x = nr.x - 3.6; z = p.z; yaw = 0;
  } else {
    // horizontal road: drive +X, right lane sits at z = road + 3.6
    x = p.x; z = nr.z + 3.6; yaw = Math.PI / 2;
  }
  const y = world.heightAt(x, z);
  vehicle.reset(new THREE.Vector3(x, y, z), yaw);
  camRig.snapNext = true;
  hud.toast('Reset', 1.2);
}

// ---------------------------------------------------------------- loop
let lastT = performance.now();
let fpsAccum = 0, fpsCount = 0, fpsShown = 0;
let hudAccum = 0;

function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - lastT) / 1000;
  lastT = now;
  if (dt > 0.06) dt = 0.06;
  if (dt <= 0) dt = 0.0001;

  // Updates are guarded: a thrown error must never block rendering/HUD — the
  // frame still draws and the red banner surfaces the failure.
  try {
  handleInputs(dt);

  // time of day
  if (timeFlow && !paused) {
    gameHour = (gameHour + dt * TIME_RATE) % 24;
    timeDirty = true;
  }
  if (timeDirty || gameHour !== sky.time) {
    sky.setTime(gameHour);
    world.setTimeOfDay(gameHour);
    renderer.toneMappingExposure = sky.exposure;
    timeDirty = false;
  }
  sky.setSunTarget(vehicle ? vehicle.pos : camera.position);

  // physics
  if (!paused && vehicle) {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= PHYS_DT && steps < 10) {
      vehicle.step(PHYS_DT);
      accumulator -= PHYS_DT;
      steps++;
    }
    if (steps >= 10) accumulator = 0;
    // odometer
    odoKm += Math.abs(vehicle.speed) * dt / 1000;
    // world bounds
    if (world.clampPosition(vehicle.pos)) vehicle.vel.multiplyScalar(0.92);
  }

  if (vehicle) vehicle.sync(dt);

  // traffic
  if (traffic && !paused) traffic.update(dt, vehicle.pos);

  // camera
  camRig.update(dt, vehicle, 0);

  // lights: auto headlights at night
  const nightOn = sky.night > 0.4;
  const lampsOn = headlightsManual === null ? nightOn : headlightsManual;
  if (playerRig) playerRig.lights.setHeadlights(lampsOn);
  const isBraking = !!vehicle && (vehicle.input.brake > 0.05 || (vehicle.speed > 1 && vehicle.input.throttle < 0.05));
  if (playerRig) playerRig.lights.setLamps(lampsOn, isBraking);
  if (traffic) {
    for (const t of traffic.cars) {
      t.rig.lights.setHeadlights(nightOn);
      t.rig.lights.setLamps(nightOn, false);
    }
  }

  // audio: player engine + positional AI traffic (doppler from the camera)
  if (audio.ready && vehicle) {
    const spec = specOf(currentSlug);
    audio.update({
      rpm: vehicle.rpm, redline: spec.redline, throttle: vehicle.input.throttle,
      load: vehicle.engineLoad ?? 0, speed: Math.abs(vehicle.speed),
      slip: vehicle.wheelSlipAvg ?? 0, surface: vehicle.surface,
      ev: !!(spec.ev || spec.engine.ev || spec.engine.type === 'ev'),
      cylinders: spec.engine.cylinders || 4, turbo: !!spec.engine.turbo,
      engineType: spec.engine.type, idle: spec.idle, klass: spec.klass,
      gear: vehicle.gear, limiter: vehicle.limiterCut > 0,
      exteriorFactor: camRig.mode === 'chase' || camRig.mode === 'orbit' ? 1 : 0,
      impact: 0, dt,
    });
    camera.getWorldDirection(_fwd);
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    audio.setListener(camera.position, _fwd, _up, dt);
    if (traffic) audio.updateTraffic(traffic.cars, dt);
  }
  } catch (e) {
    showErr(`UPDATE: ${e.message}\n${(e.stack || '').split('\n').slice(1, 4).join('\n')}`);
  }

  // render
  renderer.info.reset();
  if (RAW_RENDER || !currentTier.postfx) {
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  } else {
    post.render(dt);
  }
  dbgFrame(dt);

  // HUD
  hudAccum += dt;
  if (hudAccum > 0.06) {
    const spec = specOf(currentSlug || '');
    hud.update(hudAccum, {
      kmh: vehicle ? Math.abs(vehicle.speed) * 3.6 : 0,
      gear: vehicle ? vehicle.gearLabel : '–',
      rpmFrac: vehicle ? vehicle.rpm / Math.max(1, spec.redline) : 0,
      clock: `${String(Math.floor(gameHour)).padStart(2, '0')}:${String(Math.floor((gameHour % 1) * 60)).padStart(2, '0')}`,
      surface: vehicle ? vehicle.surface : '—',
      district: vehicle ? world.districtAt(vehicle.pos.x, vehicle.pos.z) : '—',
      carName: spec.name || '—',
      odo: odoKm,
      mode: vehicle ? (vehicle.autoMode ? 'AUTO' : 'MANUAL') + (spec.engine.ev ? ' · EV' : '') : '',
      ev: !!spec.engine.ev,
    });
    if (vehicle && traffic) {
      const view = {
        pos: vehicle.pos, headingYaw: () => Math.atan2(
          2 * (vehicle.quat.y * vehicle.quat.w + vehicle.quat.x * vehicle.quat.z),
          1 - 2 * (vehicle.quat.y * vehicle.quat.y + vehicle.quat.z * vehicle.quat.z)),
      };
      hud.drawMinimap(world, view, traffic);
      if (hud.mapOpen) hud.drawCityMap(world, view, traffic);
    }
    hudAccum = 0;
  }
}

// ---------------------------------------------------------------- events
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.resize(innerWidth, innerHeight, renderer.getPixelRatio());
});

// first user gesture unlocks audio
const unlock = () => { audio.init(); audio.resume(); removeEventListener('pointerdown', unlock); removeEventListener('keydown', unlock); };
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);

// ---------------------------------------------------------------- touch UI
// Buttons inject the same virtual keycodes the keyboard uses, so every
// gameplay path (reverse logic, manual shifts, camera…) works unchanged.
function setupTouch() {
  const bind = (id, code) => {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
      el.classList.add('active');
      input.virtual(code, true);
    };
    const up = (e) => {
      e.preventDefault();
      el.classList.remove('active');
      input.virtual(code, false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  bind('t-left', 'KeyA');
  bind('t-right', 'KeyD');
  bind('t-gas', 'KeyW');
  bind('t-brake', 'KeyS');
  bind('t-hand', 'Space');
  bind('t-up', 'KeyE');
  bind('t-down', 'KeyQ');
  bind('t-cam', 'KeyC');
  bind('t-menu', 'Escape');

  // menu overlay sits above the touch layer — give it its own resume path
  const resume = document.getElementById('menu-resume');
  resume?.addEventListener('click', () => {
    if (vehicle) { paused = false; hud.showMenu(false); camRig.snapNext = true; }
  });
}
setupTouch();

// (The old silent auto-downscaler was removed: quality is now the explicit
// Low/Balanced/High/Ultra/Max tier above — src/quality.js.)

boot().catch((e) => {
  console.error(e);
  document.getElementById('loading-text').textContent = `Boot failed: ${e.message}`;
});
