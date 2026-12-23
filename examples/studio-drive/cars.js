// Studio Drive — car registry + GLB loader with wheel steering/spin rig.
// Each GLB is yaw-normalised so the car faces -Z (three.js convention),
// grounded at y=0, centred at the origin. Wheel corner groups are reparented
// into steer pivots; spinner groups rotate about the axle (local X).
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
