// Studio Drive — car registry + GLB loader with wheel steering/spin rig.
// Each GLB is yaw-normalised so the car faces -Z (three.js convention),
// grounded at y=0, centred at the origin. Wheel corner groups are reparented
// into steer pivots; spinners rotate about the axle axis (per-car, yaw-corrected).
import * as THREE from 'three';
import { GLTFLoader } from './vendor/addons/loaders/GLTFLoader.js';

export const CARS = [
  {
    id: 'forma', name: 'FORMA P-16 II', sub: 'Hybrid V6 · Factory Works',
    file: 'cars/Forma-P16-II.glb', yawFix: -Math.PI / 2,
    hp: 1020, topKmh: 340, accel0: 11.6, brake: 10.5, grip: 9.5, aero: 1.0,
    blurb: 'The works hypercar. Front electric axle, twin-turbo V6, and the Issue 06 continuous-blade tail lights.',
    stats: [['Power', '1,020 hp'], ['0–100 km/h', '2.6 s'], ['Top speed', '340 km/h'], ['Layout', 'Hybrid V6 · AWD']],
  },
  {
    id: 'tamarack', name: 'TAMARACK 62', sub: 'V8 Oval Racer',
    file: 'cars/Tamarack-62.glb', yawFix: Math.PI / 2,
    hp: 880, topKmh: 330, accel0: 10.4, brake: 10, grip: 8.2, aero: 0.9,
    blurb: 'Big-block oval racer with a cooling circuit you can watch work. Long legs, loud exhaust, narrow seat.',
    stats: [['Power', '880 hp'], ['0–100 km/h', '3.0 s'], ['Top speed', '330 km/h'], ['Layout', 'V8 · RWD']],
  },
  {
    id: 'tidewater', name: 'TIDEWATER 63', sub: 'V8 Oval Racer',
    file: 'cars/Tidewater-63.glb', yawFix: Math.PI,
    hp: 820, topKmh: 315, accel0: 9.6, brake: 9.5, grip: 7.8, aero: 0.55,
    blurb: 'The ’63 tidewater teal single-seater. Radiator-fed flathead-heart V8, built for the banked ovals.',
    stats: [['Power', '820 hp'], ['0–100 km/h', '3.3 s'], ['Top speed', '315 km/h'], ['Layout', 'V8 · RWD']],
  },
  {
    id: 'regalia', name: 'REGALIA L-08', sub: 'V12 Grand Tourer',
    file: 'cars/Regalia.glb', yawFix: -Math.PI / 2,
    hp: 650, topKmh: 300, accel0: 8.4, brake: 10, grip: 9, aero: 0.22,
    blurb: 'Coachbuilt V12 flagship with crown insignia and air suspension. Effortless pace, first-class cabin.',
    stats: [['Power', '650 hp'], ['0–100 km/h', '3.9 s'], ['Top speed', '300 km/h'], ['Layout', 'V12 · AWD']],
  },
  {
    id: 'forma1', name: 'FORMA P16', sub: 'Hybrid V6 · Factory Works',
    file: 'cars/Forma-P16.glb', yawFix: -Math.PI / 2,
    hp: 900, topKmh: 325, accel0: 10.8, brake: 10.2, grip: 9.2, aero: 0.85,
    blurb: 'The original P16 works racer. Same hybrid V6 heart as the II, sharper and less civilised.',
    stats: [['Power', '900 hp'], ['0–100 km/h', '2.9 s'], ['Top speed', '325 km/h'], ['Layout', 'Hybrid V6 · AWD']],
  },
  {
    id: 'vane2', name: 'VANE 02 II', sub: 'V10 Supercar',
    file: 'cars/Vane-02-II.glb', yawFix: -Math.PI / 2,
    hp: 720, topKmh: 322, accel0: 9.8, brake: 10.2, grip: 9.1, aero: 0.7,
    blurb: 'Naturally aspirated V10 with a racing-school chassis. Screams to the redline, begs for corner speed.',
    stats: [['Power', '720 hp'], ['0–100 km/h', '3.1 s'], ['Top speed', '322 km/h'], ['Layout', 'V10 · RWD']],
  },
  {
    id: 'noctis3', name: 'NOCTIS G12 III', sub: 'V12 Grand Tourer',
    file: 'cars/Noctis-G12-III.glb', yawFix: -Math.PI / 2,
    hp: 780, topKmh: 328, accel0: 9.8, brake: 10.2, grip: 9.0, aero: 0.5,
    blurb: 'Third-generation night-road missile. V12 pace with coupe manners and a long, low silhouette.',
    stats: [['Power', '780 hp'], ['0–100 km/h', '3.4 s'], ['Top speed', '328 km/h'], ['Layout', 'V12 · RWD']],
  },
  {
    id: 'noctis2', name: 'NOCTIS G12 II', sub: 'V12 Grand Tourer',
    file: 'cars/Noctis-G12-II.glb', yawFix: -Math.PI / 2,
    hp: 700, topKmh: 315, accel0: 9.2, brake: 10, grip: 8.8, aero: 0.4,
    blurb: 'The II refined the G12 formula: more power, better aero, same moonless intent.',
    stats: [['Power', '700 hp'], ['0–100 km/h', '3.7 s'], ['Top speed', '315 km/h'], ['Layout', 'V12 · RWD']],
  },
  {
    id: 'aeris2', name: 'AERIS R09 II', sub: 'V8 Sports Coupé',
    file: 'cars/Aeris-R09-II.glb', yawFix: -Math.PI / 2,
    hp: 640, topKmh: 305, accel0: 9.4, brake: 9.8, grip: 8.8, aero: 0.55,
    blurb: 'Second evolution of the R09: harder springs, bigger wing, sharper throttle. A proper club racer.',
    stats: [['Power', '640 hp'], ['0–100 km/h', '3.6 s'], ['Top speed', '305 km/h'], ['Layout', 'V8 · RWD']],
  },
  {
    id: 'aeris', name: 'AERIS R09', sub: 'V8 Sports Coupé',
    file: 'cars/Aeris-R09.glb', yawFix: -Math.PI / 2,
    hp: 560, topKmh: 290, accel0: 8.8, brake: 9.5, grip: 8.4, aero: 0.45,
    blurb: 'The original R09 sports coupé. Balanced chassis, honest steering, a V8 that warms up like summer.',
    stats: [['Power', '560 hp'], ['0–100 km/h', '4.2 s'], ['Top speed', '290 km/h'], ['Layout', 'V8 · RWD']],
  },
  {
    id: 'vesper2', name: 'VESPER K04 II', sub: 'V8 Grand Tourer',
    file: 'cars/Vesper-K04-II.glb', yawFix: -Math.PI / 2,
    hp: 610, topKmh: 300, accel0: 9.0, brake: 9.8, grip: 8.7, aero: 0.4,
    blurb: 'Evening-shift grand tourer with triple running lights and a long-legged V8. Cross-county lazy, never slow.',
    stats: [['Power', '610 hp'], ['0–100 km/h', '3.9 s'], ['Top speed', '300 km/h'], ['Layout', 'V8 · RWD']],
  },
  {
    id: 'sola2', name: 'SOLA S06 II', sub: 'V6 Road GT',
    file: 'cars/Sola-S06-II.glb', yawFix: -Math.PI / 2,
    hp: 600, topKmh: 305, accel0: 9.2, brake: 9.7, grip: 8.8, aero: 0.45,
    blurb: 'The II turned the S06 into a sharper road GT: more boost, better dampers, same sunny disposition.',
    stats: [['Power', '600 hp'], ['0–100 km/h', '3.8 s'], ['Top speed', '305 km/h'], ['Layout', 'V6 · RWD']],
  },
  {
    id: 'sola', name: 'SOLA S06', sub: 'V6 Road GT',
    file: 'cars/Sola-S06.glb', yawFix: -Math.PI / 2,
    hp: 520, topKmh: 292, accel0: 8.6, brake: 9.4, grip: 8.5, aero: 0.35,
    blurb: 'A sun-chasing road GT with a silky V6. Built for the coast road at golden hour.',
    stats: [['Power', '520 hp'], ['0–100 km/h', '4.4 s'], ['Top speed', '292 km/h'], ['Layout', 'V6 · RWD']],
  },
  {
    id: 'lumen2', name: 'LUMEN C05 II', sub: 'Inline-6 GT',
    file: 'cars/Lumen-C05-II.glb', yawFix: -Math.PI / 2,
    hp: 540, topKmh: 288, accel0: 8.8, brake: 9.5, grip: 8.9, aero: 0.35,
    blurb: 'Refined second take on the C05: sealed-beam face, telemetry dash, silkier six.',
    stats: [['Power', '540 hp'], ['0–100 km/h', '4.3 s'], ['Top speed', '288 km/h'], ['Layout', 'I6 · RWD']],
  },
  {
    id: 'lumen', name: 'LUMEN C05', sub: 'Inline-6 GT',
    file: 'cars/Lumen-C05.glb', yawFix: -Math.PI / 2,
    hp: 480, topKmh: 275, accel0: 8.2, brake: 9.2, grip: 8.6, aero: 0.3,
    blurb: 'The first C05: a calm, precise GT with a telemetry-bright cabin and an easy gait.',
    stats: [['Power', '480 hp'], ['0–100 km/h', '4.8 s'], ['Top speed', '275 km/h'], ['Layout', 'I6 · RWD']],
  },
  {
    id: 'strata2', name: 'STRATA X03 II', sub: 'Twin-Turbo Utility GT',
    file: 'cars/Strata-X03-II.glb', yawFix: -Math.PI / 2,
    hp: 630, topKmh: 272, accel0: 9.0, brake: 9.3, grip: 7.9, aero: 0.2,
    blurb: 'Tall, boxy and quick: the X03 II hauls seven and the horizon in the same breath.',
    stats: [['Power', '630 hp'], ['0–100 km/h', '4.1 s'], ['Top speed', '272 km/h'], ['Layout', 'V8 TT · AWD']],
  },
  {
    id: 'strata', name: 'STRATA X03', sub: 'Twin-Turbo Utility GT',
    file: 'cars/Strata-X03.glb', yawFix: -Math.PI / 2,
    hp: 560, topKmh: 260, accel0: 8.4, brake: 9.0, grip: 7.6, aero: 0.15,
    blurb: 'The original high-riding X03. Light bars blazing, it treats the mountain pass like a driveway.',
    stats: [['Power', '560 hp'], ['0–100 km/h', '4.6 s'], ['Top speed', '260 km/h'], ['Layout', 'V8 TT · AWD']],
  },
];

const CORNERS = ['FL', 'FR', 'RL', 'RR'];
const loader = new GLTFLoader();
const cache = new Map();

function wheelTargets(scene) {
  // outermost nodes named Wheel_/Tyre_/Tire_ + corner, per corner
  const found = { FL: [], FR: [], RL: [], RR: [] };
  scene.traverse(o => {
    const m = /^((wheel|tyre|tire)[_\.]?(FL|FR|RL|RR))(\.\d+)?$/i.exec(o.name || '');
    if (m) found[m[3].toUpperCase()].push(o);
  });
  for (const c of CORNERS) {
    // drop any node that is a descendant of another kept node
    found[c] = found[c].filter(o => !found[c].some(p => p !== o && p.getObjectById(o.id) === o));
    // getObjectById searches subtree — verify descendant properly:
    found[c] = found[c].filter(o => !found[c].some(p => { let hit = false; p.traverse(q => { if (q === o && p !== o) hit = true; }); return hit; }));
  }
  return found;
}

export async function loadCar(def) {
  if (cache.has(def.id)) return cloneRigged(cache.get(def.id));
  const gltf = await loader.loadAsync(def.file);
  const inner = gltf.scene;
  const wrap = new THREE.Group();
  wrap.rotation.y = def.yawFix;
  wrap.add(inner);
  wrap.updateMatrixWorld(true);
  // centre + ground using the normalised bounds
  const box = new THREE.Box3().setFromObject(wrap);
  const centre = box.getCenter(new THREE.Vector3());
  inner.position.set(-centre.x, -box.min.y, -centre.z);
  wrap.updateMatrixWorld(true);

  // wheel rig: pivot (steer, Y) -> spinner (spin, X) -> original wheel nodes
  const targets = wheelTargets(wrap);
  const rigInfo = [];
  for (const corner of CORNERS) {
    const nodes = targets[corner];
    if (!nodes.length) continue;
    const ub = new THREE.Box3();
    for (const nd of nodes) ub.union(new THREE.Box3().setFromObject(nd));
    if (ub.isEmpty()) continue;
    const cWorld = ub.getCenter(new THREE.Vector3());
    const cLocal = wrap.worldToLocal(cWorld.clone());
    const pivot = new THREE.Group();
    pivot.name = 'SD_PIVOT_' + corner;
    pivot.position.copy(cLocal);
    const spinner = new THREE.Group();
    spinner.name = 'SD_SPIN_' + corner;
    pivot.add(spinner);
    // Spin axis in pivot (wrap) space that maps to world +X (the axle) after
    // the yawFix rotation. rotation.x alone is wrong for cars whose GLB
    // length runs along X: local X is longitudinal there, so the wheel
    // tumbles end-over-end instead of rolling.
    const _ax = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -def.yawFix);
    spinner.userData.spinAx = _ax.x; spinner.userData.spinAy = _ax.y; spinner.userData.spinAz = _ax.z;
    wrap.add(pivot);
    for (const nd of nodes) spinner.attach(nd);
    const size = ub.getSize(new THREE.Vector3());
    pivot.userData.radius = Math.max(0.22, size.y / 2);
    rigInfo.push({ corner, front: corner[0] === 'F', radius: pivot.userData.radius });
  }

  wrap.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  const dims = box.getSize(new THREE.Vector3());
  const pivots = {};
  wrap.traverse(o => { if (o.name.startsWith('SD_PIVOT_')) pivots[o.name.slice(9)] = o; });
  // pivot.position is in wrap (GLB) space; convert to normalised car space
  // (forward -Z) via the yaw fix so wheelbase/track come out meaningful.
  const rotM = new THREE.Matrix4().makeRotationY(def.yawFix);
  for (const o of Object.values(pivots)) {
    const n = o.position.clone().applyMatrix4(rotM);
    o.userData.nx = n.x; o.userData.nz = n.z;
  }
  const P = c => pivots[c] ? { x: pivots[c].userData.nx, z: pivots[c].userData.nz } : null;
  let wheelbase = 3.0, track = 1.7;
  if (P('FL') && P('RL')) wheelbase = Math.abs(P('FL').z - P('RL').z);
  if (P('FL') && P('FR')) track = Math.abs(P('FL').x - P('FR').x);

  const built = {
    group: wrap, rig: collectRig(wrap),
    length: dims.z, width: dims.x, wheelbase, track,
  };
  cache.set(def.id, built);
  return built;
}

// collect steer pivots + spinners from a built (or cloned) car group
export function collectRig(group) {
  const rig = [];
  group.traverse(o => {
    if (o.name.startsWith('SD_PIVOT_')) {
      const corner = o.name.slice(9);
      const spinner = o.children.find(c => c.name.startsWith('SD_SPIN_'));
      if (spinner) rig.push({
        pivot: o, spinner, front: corner[0] === 'F',
        spinAxis: new THREE.Vector3(spinner.userData.spinAx ?? 1, spinner.userData.spinAy ?? 0, spinner.userData.spinAz ?? 0),
        radius: o.userData.radius || 0.35,
        z: o.userData.nz ?? o.position.z, x: o.userData.nx ?? o.position.x,
      });
    }
  });
  return rig;
}

function cloneRigged(built) {
  const group = built.group.clone(true);
  group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group, rig: collectRig(group), length: built.length, width: built.width, wheelbase: built.wheelbase, track: built.track };
}

// clone for traffic: no shadows, cheap
export function cloneTraffic(built) {
  const group = built.group.clone(true);
  group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return { group, rig: collectRig(group), length: built.length, width: built.width, wheelbase: built.wheelbase, track: built.track };
}
