// GLB loading + wheel rig + lights.
//
// rig_auto.json (authoritative): corners {key: {centre, spinNode, radius,
// steerNodes}}, forward, spinAxis, longAxis, size, roles {paint, glass, lamps}.
// studio rig.json (tidewater/tamarack): corner {centre, spin[], fixed[]} lists.
//
// Every corner node (spin roots + steer nodes) is transformed per frame as a
// rigid body about the wheel centre in rig-root space: steer = yaw about Y,
// spin = rotation about spinAxis. This works for nested and multi-root wheels
// (tamarack rims, tidewater uprights) without reparenting.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const Y_AXIS = new THREE.Vector3(0, 1, 0);

const loader = new GLTFLoader();
const cache = new Map();

export async function loadManifest() {
  const res = await fetch('assets/cars/manifest.json');
  if (!res.ok) throw new Error('manifest.json not found');
  return res.json();
}

async function loadGLTF(url) {
  if (cache.has(url)) return cache.get(url);
  const p = loader.loadAsync(url).then((gltf) => {
    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m) {
            m.envMapIntensity = 1.0;
            const texs = [m.map, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.alphaMap];
            for (const t of texs) if (t) t.anisotropy = 8;
          }
        }
      }
    });
    return gltf;
  });
  cache.set(url, p);
  return p;
}

function findByName(scene, name) {
  let found = null;
  scene.traverse((o) => { if (!found && o.name === name) found = o; });
  return found;
}

function ancestorNames(node) {
  const out = [];
  let p = node.parent;
  while (p) { out.push(p.name); p = p.parent; }
  return out;
}

function parseColor(c) {
  const s = String(c).replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((x) => x + x).join('') : s, 16);
  return new THREE.Color((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
}

function classifyMaterials(mats, rigAuto) {
  const roles = rigAuto?.roles || {};
  const lampSet = new Set(roles.lamps || []);
  const glassSet = new Set(roles.glass || []);
  const paintSet = new Set(roles.paint || []);
  const out = { lampAll: [], glass: [], paint: [], tail: [], head: [], interior: [], wheels: [] };
  for (const m of mats) {
    const n = m.name || '';
    if (glassSet.has(n) || (!lampSet.size && /glass|visor|windscreen|windshield/i.test(n))) { out.glass.push(m); continue; }
    if (paintSet.has(n) || (!lampSet.size && /paint|body|lacquer|metallic/i.test(n))) { out.paint.push(m); continue; }
    if (lampSet.has(n) || /drl|headlamp|headlight|taillight|tail light|brakelight|foglamp|reverse/i.test(n)) {
      out.lampAll.push(m);
      // front vs rear for brake-light logic
      if (/(ion|white|xenon|head|drl|fog|spot|daytime)/i.test(n) && !/(ruby|red|tail|brake|rear)/i.test(n)) out.head.push(m);
      else out.tail.push(m);
      continue;
    }
    if (/seat|dash|dashboard|carpet|interior|cockpit|headliner|mat_|floor mat/i.test(n)) { out.interior.push(m); continue; }
    if (/tire|tyre|rim|wheel|hub|spoke|rotor|disc|caliper|brake/i.test(n)) { out.wheels.push(m); continue; }
  }
  return out;
}

function dimsFrom(rigAuto, r) {
  const bbox = rigAuto?.bbox || r?.bbox;
  const size = rigAuto?.size;
  const longAxis = rigAuto?.longAxis ?? 0;
  const latAxis = longAxis === 0 ? 2 : 0;
  let length, width, height;
  if (size) {
    length = size[longAxis]; width = size[latAxis]; height = size[1];
  } else if (bbox) {
    const spans = [bbox.max[0] - bbox.min[0], bbox.max[1] - bbox.min[1], bbox.max[2] - bbox.min[2]];
    length = spans[longAxis]; width = spans[latAxis]; height = spans[1];
  } else if (size) { // manifest size_m [L, H, W] ordering varies; fall to below
    length = 4.5; width = 1.9; height = 1.3;
  } else {
    length = 4.5; width = 1.9; height = 1.3;
  }
  // per-corner metrics from centres (rig space)
  const c = rigAuto?.corners || {};
  const lat = (p) => p[latAxis], lng = (p) => p[longAxis];
  let wheelbase = null, trackF = null, trackR = null, wheelRadius = null;
  if (c.FL && c.RL) {
    wheelbase = Math.abs(lng(c.FL.centre) - lng(c.RL.centre));
    trackF = Math.abs(lat(c.FL.centre) - lat(c.FR.centre));
    trackR = Math.abs(lat(c.RL.centre) - lat(c.RR.centre));
    const radii = [c.FL, c.FR, c.RL, c.RR].map((x) => x.radius).filter((v) => v > 0.05);
    wheelRadius = radii.length ? radii.reduce((a, b) => a + b, 0) / radii.length : null;
  }
  return { length, width, height, wheelbase, trackF, trackR, wheelRadius, longAxis, latAxis };
}

/**
 * loadCar(slug, rigAuto, rigStudio, opts) -> rig
 */
export async function loadCar(slug, rigAuto, rigStudio, opts = {}) {
  const gltf = await loadGLTF(`assets/cars/${slug}/model.glb`);
  const scene = skeletonClone(gltf.scene);

  // per-instance material clones (textures stay shared): traffic tints and
  // per-car lamp/brake states must not leak across instances or the cache
  const matMap = new Map();
  const cloneMat = (m) => {
    if (!m) return m;
    if (matMap.has(m)) return matMap.get(m);
    const c = m.clone();
    matMap.set(m, c);
    return c;
  };
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(cloneMat) : cloneMat(o.material);
  });

  scene.updateMatrixWorld(true);

  const r = null;
  const forward = rigAuto?.forward ? new THREE.Vector3(...rigAuto.forward).normalize() : new THREE.Vector3(0, 0, 1);
  const spinAxis = rigAuto?.spinAxis
    ? new THREE.Vector3(...rigAuto.spinAxis).normalize()
    : new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), forward).normalize();

  const modelYaw = Math.atan2(-forward.x, forward.z);
  scene.rotation.y = modelYaw;
  scene.updateMatrixWorld(true);

  // gather materials
  const mats = [];
  scene.traverse((o) => {
    if (o.isMesh) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) if (m && !mats.includes(m)) mats.push(m);
    }
  });

  const roles = classifyMaterials(mats, rigAuto);
  applyPaint(roles.paint, opts.paint ?? opts.paintHex, opts.noTint);
  applyGlass(roles.glass);
  applyLamp(roles.lampAll, rigAuto, rigStudio);

  // ---------- corners ----------
  const studioBy = {};
  if (rigStudio && Array.isArray(rigStudio.corners)) {
    for (const c of rigStudio.corners) studioBy[c.key] = c;
  }
  const raCorners = rigAuto?.corners || {};
  const dims = dimsFrom(rigAuto, r);

  const corners = {};
  for (const key of ['FL', 'FR', 'RL', 'RR']) {
    const ra = raCorners[key];
    const st = studioBy[key];
    const centre = st?.centre
      ? new THREE.Vector3(...st.centre)
      : ra?.centre
        ? new THREE.Vector3(...ra.centre)
        : null;
    if (!centre) continue;

    // --- spin roots ---
    let spinNames = [];
    if (st?.spin?.length) spinNames = [...st.spin];
    else if (ra?.spinNode) spinNames = [ra.spinNode];
    const spinNodes = spinNames.map((n) => findByName(scene, n)).filter(Boolean);
    // prune: drop nodes that are descendants of other spin nodes
    const spinTop = spinNodes.filter((n) => !spinNodes.some((m) => m !== n && isDescendant(n, m)));
    // also drop spin nodes that live under a steer node? NO — steer carries them (correct).

    // --- steer nodes ---
    let steerNames = [];
    if (st?.fixed?.length) steerNames = st.fixed.filter((n) => /caliper|upright|spindle/i.test(n));
    else if (ra?.steerNodes) steerNames = ra.steerNodes.filter((n) => /caliper|upright|spindle/i.test(n) && cornerSuffix(n, key));
    let steerNodes = steerNames.map((n) => findByName(scene, n)).filter(Boolean);
    // drop steer nodes that are descendants of other steer nodes (rotate topmost only)
    steerNodes = steerNodes.filter((n) => !steerNodes.some((m) => m !== n && isDescendant(n, m)));
    // drop steer nodes inside the spin subtree (they spin — e.g. tidewater Rim under list overlap)
    steerNodes = steerNodes.filter((n) => !spinTop.some((s) => isDescendant(n, s) || n === s));
    const front = key[0] === 'F';

    // --- build part list: spin roots (front ones also steer) + steer nodes ---
    const parts = [];
    const byNode = new Map();
    const addPart = (node, doSpin, doSteer) => {
      if (!node) return;
      const existing = byNode.get(node);
      if (existing) {
        existing.spin = existing.spin || doSpin;
        existing.steer = existing.steer || doSteer;
        return;
      }
      const p = { node, spin: doSpin, steer: doSteer };
      byNode.set(node, p);
      parts.push(p);
    };
    for (const n of spinTop) addPart(n, true, front);
    for (const n of steerNodes) addPart(n, false, true);

    if (!parts.length) continue;

    // cache rest transforms in rig-root space (scene is the root: scene.rotation=yaw applied)
    const invScene = new THREE.Matrix4().copy(scene.matrixWorld).invert();
    for (const p of parts) {
      p.node.updateWorldMatrix(true, false);
      p.rest = new THREE.Matrix4().multiplyMatrices(invScene, p.node.matrixWorld);
      p.parentRest = null;
    }
    // depth sort (ancestors first)
    parts.sort((a, b) => depthOf(a.node) - depthOf(b.node));

    corners[key] = {
      key, front, centre, radius: st ? Math.max(0.1, centre.y) : (ra?.radius || 0.33),
      parts,
      spinAxis,
      // runtime state
      steer: 0, spin: 0, suspension: 0,
      baseY: centre.y,
      apply(steerAngle, spinAngle, extraY = 0) {
        if (!this.parts.length) return;
        const doSteer = Math.abs(steerAngle) > 1e-5;
        const doSpin = Math.abs(spinAngle) > 1e-5 || this._spinInit !== true;
        if (!doSteer && !doSpin && this._applied && this._appliedY === extraY) return;
        this._spinInit = true;
        this._applied = true;
        this._appliedY = extraY;

        // combined rigid transform about the corner centre in root space
        const c = _v1.copy(this.centre); c.y += extraY;
        const m = _m1.identity();
        const mTrans = _m2.makeTranslation(c.x, c.y, c.z);
        const mTransI = _m3.makeTranslation(-c.x, -c.y, -c.z);
        if (doSteer) {
          const q = _q1.setFromAxisAngle(Y_AXIS, steerAngle);
          _m4.makeRotationFromQuaternion(q);
          m.multiply(mTrans).multiply(_m4).multiply(mTransI);
        }
        if (doSpin) {
          const q = _q2.setFromAxisAngle(this.spinAxis, spinAngle);
          _m4.makeRotationFromQuaternion(q);
          m.multiply(mTrans).multiply(_m4).multiply(mTransI);
        }
        // m = D about c

        // apply to each part: desired scene-space = D * rest; convert via current parent chain
        for (const p of this.parts) {
          _m5.multiplyMatrices(m, p.rest); // desired in scene space
          parentRootLocal(p.node, scene, _m6);
          _m7.copy(_m6).invert().multiply(_m5);
          _m7.decompose(p.node.position, p.node.quaternion, p.node.scale);
          p.node.updateMatrix();
        }
      },
    };
  }

  // ---------- lights ----------
  const lights = {
    headlights: [],
    cones: [],
    tailMats: roles.tail,
    lampAll: roles.lampAll,
    baseEmissive: new Map(),
    on: false,
    braking: false,
    setHeadlights(on) {
      if (this.on === on) return;
      this.on = on;
      for (const l of this.headlights) l.intensity = on ? 340 : 0;
      for (const c of this.cones) c.material.opacity = on ? 0.055 : 0;
      for (const m of this.lampAll) {
        if (this.tailMats.includes(m)) continue; // tails handled by setLamps
        const b = this.baseEmissive.get(m);
        if (m.emissive) m.emissiveIntensity = on ? Math.max(1.6, b ?? 1) : Math.max(b ?? 0.02, 0.05);
      }
    },
    setLamps(on, braking = false) {
      if (this.on !== on || this.braking !== braking) {
        this.on = on; this.braking = braking;
        for (const l of this.headlights) l.intensity = on ? 340 : 0;
        for (const c of this.cones) c.material.opacity = on ? 0.055 : 0;
      }
      for (const m of this.lampAll) {
        const b = this.baseEmissive.get(m) ?? 0.02;
        const isTail = this.tailMats.includes(m);
        let target = b;
        if (isTail) target = braking ? Math.max(1.9, b) : on ? Math.max(0.55 * (b || 1), 0.25) : b;
        else target = on ? Math.max(2.2, b) : Math.max(b, 0.05);
        if (m.emissive) m.emissiveIntensity = target;
      }
    },
  };
  for (const m of roles.lampAll) {
    if (!m.emissive) continue;
    lights.baseEmissive.set(m, m.emissiveIntensity ?? 1);
    const em = m.emissive.clone();
    // rear-ish red for tail classification already via roles; front lamps stay white
    m.emissive.copy(em);
    m.emissiveIntensity = 0.02;
  }

  // headlight spots + cones (skipped for AI traffic — they only need emissives)
  const headlightMats = roles.head.length ? roles.head : roles.lampAll.slice(0, 2);
  for (const m of (opts.noLights ? [] : headlightMats.slice(0, 2))) {
    const spot = new THREE.SpotLight(0xffffff, 0, 130, THREE.MathUtils.degToRad(31), 0.42, 1.1);
    spot.castShadow = false;
    scene.add(spot, spot.target);
    spot.position.set(0, dims.height * 0.6, dims.length * 0.47);
    spot.target.position.set(0, -dims.height * 0.1, dims.length * 0.47 + 40);
    lights.headlights.push(spot);

    const coneGeo = new THREE.CylinderGeometry(0.28, 6.2, 38, 22, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xfff2d8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, dims.height * 0.45, dims.length * 0.47 + 18.5);
    cone.raycast = () => {};
    scene.add(cone);
    lights.cones.push(cone);
  }

  // ---------- rig root ----------
  const root = new THREE.Group();
  root.name = `car_${slug}_${opts.tag || 'x'}`;
  root.add(scene);

  return {
    slug,
    root,
    scene,
    corners,
    dims,
    modelYaw,
    spinAxis,
    forward,
    lights,
    materials: mats,
    roles,
  };
}

// helpers ------------------------------------------------------------------
const _v1 = new THREE.Vector3();
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _m3 = new THREE.Matrix4();
const _m4 = new THREE.Matrix4();
const _m5 = new THREE.Matrix4();
const _m6 = new THREE.Matrix4();
const _m7 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

function isDescendant(node, maybeAncestor) {
  let p = node.parent;
  while (p) { if (p === maybeAncestor) return true; p = p.parent; }
  return false;
}

function cornerSuffix(name, key) {
  return new RegExp(`[\\s_]${key}$`, 'i').test(name) || name.endsWith(key);
}

function depthOf(node) {
  let d = 0, p = node.parent;
  while (p) { d++; p = p.parent; }
  return d;
}

/** product of current local matrices from node's parent up to (excluding) scene root's parent */
function parentRootLocal(node, scene, out) {
  out.identity();
  const stack = [];
  let p = node.parent;
  while (p && p !== scene) { stack.push(p); p = p.parent; }
  for (let i = stack.length - 1; i >= 0; i--) {
    stack[i].updateMatrix();
    out.multiply(stack[i].matrix);
  }
  return out;
}

function applyPaint(mats, hex, noTint) {
  if (noTint) return;
  if (hex == null) return;
  const col = typeof hex === 'number' ? new THREE.Color(hex) : parseColor(hex);
  for (const m of mats) {
    if (!m.color) continue;
    if (m.map) m.color.multiply(col);
    else m.color.copy(col);
  }
}

function applyGlass(mats) {
  for (const m of mats) {
    m.transparent = true;
    if (m.opacity != null && m.opacity > 0.4) m.opacity = 0.38;
    m.depthWrite = false;
    m.roughness = Math.min(m.roughness ?? 0.1, 0.08);
    m.metalness = 0;
    m.envMapIntensity = 1.6;
    m.side = THREE.DoubleSide;
  }
}

function applyLamp(mats, rigAuto, rigStudio) {
  for (const m of mats) {
    if (m.emissive) m.emissiveIntensity = 0.02;
    else if (m.color) m.emissive = m.color.clone().multiplyScalar(0.6);
    m.roughness = 0.15;
    m.metalness = 0;
    // studio rig CAR_CFG toggle values (tidewater/tamarack)
    if (rigStudio && /red|ruby|tail|brake/i.test(m.name || '')) m.emissiveIntensity = 0.02;
  }
}

export function disposeCar(rig) {
  // materials are shared with the cache — do NOT dispose here; just detach.
  if (rig.root.parent) rig.root.parent.remove(rig.root);
}
