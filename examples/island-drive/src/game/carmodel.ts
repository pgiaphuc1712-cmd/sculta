import { Box3, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Quaternion, Vector3, type Material } from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarId } from './car-specs';
import type { CarSpec, Vehicle } from './vehicle';
import { SCULTA_RIGS } from './sculta-rigs';
import { GB } from './terrain';

export interface CarView { root: Group; paint: Material[]; paintBase: Color[]; tail: MeshStandardMaterial[]; head: MeshStandardMaterial[]; wheels: { pivot: Group; spin: Group }[]; steering: Object3D | null; steerAxis: Vector3; steerBase: Quaternion; eye: Vector3; glass: Material[]; mats: Material[] }

export function buildCar(id: CarId, source: Group, spec: CarSpec): CarView {
  const src = source.clone(true), root = new Group();
  const model = new Group(); model.add(src); root.add(model);
  // Keep the studio GLB materials as-is (that IS the livery, exactly like the
  // main game): only glass/lamp behaviour is adjusted. One clone per distinct
  // material so per-view lamp/paint state cannot leak across cars.
  const paint: Material[] = [], tail: MeshStandardMaterial[] = [], head: MeshStandardMaterial[] = [], glass: Material[] = [];
  const cache = new Map<Material, Material>();
  const cloneOnce = (m: Material): Material => {
    let c = cache.get(m);
    if (!c) { c = m.clone(); cache.set(m, c); }
    return c;
  };
  const kindOf = (n: string): 'paint' | 'glass' | 'head' | 'tail' | null => {
    if (/Body_Color|Paint 1/.test(n)) return 'paint';
    if (/Glass_Gray|^Glass$/.test(n)) return 'glass';
    if (/Headlight|Projector|DRL|LED/.test(n)) return 'head';
    if (/Taillight|Brakelight|indicator/i.test(n)) return 'tail';
    return null;
  };
  src.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    m.material = Array.isArray(m.material) ? mats.map((x) => cloneOnce(x)) : cloneOnce(mats[0]);
    const kinds = mats.map((x) => kindOf((x as MeshStandardMaterial).name ?? ''));
    if (kinds.includes('glass')) m.castShadow = false;
    m.receiveShadow = true;
    mats.forEach((x, i) => {
      const c = cache.get(x)! as MeshStandardMaterial, k = kinds[i];
      if (k === 'paint') { paint.push(c); return; }
      if (k === 'glass') {
        c.transparent = true; c.opacity = 0.38; c.depthWrite = false;
        c.roughness = Math.min(c.roughness ?? 0.1, 0.08); c.metalness = 0;
        c.envMapIntensity = 1.6; c.side = 2; glass.push(c); return;
      }
      if (k === 'head' || k === 'tail') {
        c.roughness = 0.15; c.metalness = 0;
        if (c.emissive) c.emissiveIntensity = 0.02; (k === 'head' ? head : tail).push(c); return;
      }
      c.envMapIntensity = /Interior|Leather|Carpet|Floormat|Panel/.test(c.name ?? '') ? 0.35 : 1;
      if (/metal_gray|Rim/.test(c.name ?? '')) { c.metalness = 0.9; c.roughness = 0.32; }
      if (/chrome/.test(c.name ?? '')) { c.metalness = 1; c.roughness = 0.12; }
    });
  });
  const paintBase = paint.map((m) => (m as MeshStandardMaterial).color.clone());
  // put the nose at -z, tyres on the ground and the axles where the physics expects them
  src.updateMatrixWorld(true);
  // Sculta cars: wheel/steering node names come from each car's rig_auto.json
  // corner table (see sculta-rigs.ts). Both GLBs are pre-rotated nose-to--Z.
  const rig = SCULTA_RIGS[id];
  const names = rig.spin;
  const find = (n: string) => { let r: Object3D | null = null; src.traverse((o) => { if (o.name === n) r = o; }); return r as Object3D | null; };
  const centre = (o: Object3D) => new Box3().setFromObject(o).getCenter(new Vector3());
  const nodes = names.map((n) => find(n)!);
  // GLBs are pre-rotated nose-to--Z. Place from the rig's rotated wheel
  // centres (not bounding boxes) so every wheel spins about its true centre
  // and the axles land exactly where this car's physics expects them.
  const [zf, zr] = [rig.centres[0][2], rig.centres[2][2]];
  const sc = (spec.rear - spec.front) / (zr - zf);
  model.scale.setScalar(sc);
  // wheel centres sit at -0.2 in root space at droop (x = 0); poseCar raises
  // each wheel by its compression (the physics wheel reference is 0.1 above COM)
  model.position.set(-((rig.centres[0][0] + rig.centres[1][0]) / 2) * sc, -0.2 - ((rig.centres[0][1] + rig.centres[2][1]) / 2) * sc, spec.front - zf * sc);
  root.updateMatrixWorld(true);
  const wheels = nodes.map((n, wi) => {
    const pivot = new Group(), spin = new Group();
    const cc = rig.centres[wi];
    pivot.position.set(cc[0] * sc + model.position.x, cc[1] * sc + model.position.y, cc[2] * sc + model.position.z);
    pivot.add(spin); root.add(pivot); root.updateMatrixWorld(true);
    spin.attach(n);
    for (const xn of rig.spinExtra[wi]) { const x = find(xn); if (x) spin.attach(x); }
    for (const xn of rig.still[wi]) { const x = find(xn); if (x) pivot.attach(x); }
    return { pivot, spin };
  });
  // steering wheel: group its parts (rim, spokes, hub...) so they turn together
  const steerParts = rig.steerWheel.map((n) => find(n)).filter((x): x is Object3D => !!x);
  let steering: Object3D | null = null;
  if (steerParts.length) {
    const p = new Group(); p.position.copy(centre(steerParts[0])); root.add(p); root.updateMatrixWorld(true);
    steerParts.forEach((x) => p.attach(x)); steering = p;
  }
  const c = steering ? centre(steering) : new Vector3(-0.38, 0.55, -0.45);
  const eye = new Vector3(c.x, c.y + 0.24, c.z + 0.45);
  return { root, paint, paintBase, tail, head, wheels, steering, steerAxis: new Vector3(0, 0.4, 0.92).normalize(), steerBase: steering ? steering.quaternion.clone() : new Quaternion(), eye, glass, mats: [...cache.values()] };
}

/** Retints the primary paint material(s). `null` restores the studio livery
 *  (the factory paint exactly as shipped in the GLB). */
export function applyCarPaint(view: CarView, hex: number | null) {
  view.paint.forEach((m, i) => {
    const sm = m as MeshStandardMaterial;
    if (!sm.color) return;
    if (hex == null) sm.color.copy(view.paintBase[i]);
    else sm.color.set(hex);
  });
}

const qa = new Quaternion(), X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
export function poseCar(c: CarView, v: Vehicle, night: number) {
  c.wheels.forEach((w, i) => {
    const s = v.wheels[i];
    // s.y is suspension compression (0 = droop, ~0.06-0.10 at rest): the wheel
    // stays planted on the ground, so relative to the body it rises by x
    w.pivot.position.y += (-0.2 + s.y - w.pivot.position.y) * 0.4;
    w.pivot.quaternion.setFromAxisAngle(Y, -s.steer); w.spin.quaternion.setFromAxisAngle(X, -s.spin);
  });
  if (c.steering) c.steering.quaternion.copy(c.steerBase).multiply(qa.setFromAxisAngle(c.steerAxis, -v.steer * 4.5));
  const b = v.braking > 0.05 || v.hand ? 1 : 0;
  c.tail.forEach((m) => (m.emissiveIntensity = b * 5 + night * 0.9));
  c.head.forEach((m) => (m.emissiveIntensity = 0.15 + night * 5));
}

// ------------------------------------------------------------------ traffic bodies
export interface TrafficPart { geo: BufferGeometry; mat: Material; painted: boolean }
export interface TrafficType { parts: TrafficPart[]; hx: number; hz: number; h: number; mass: number }

export function trafficMaterials() {
  return {
    paint: new MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.4, clearcoat: 0.9, clearcoatRoughness: 0.06 }),
    glass: new MeshStandardMaterial({ color: 0x080b0d, metalness: 0.55, roughness: 0.05, envMapIntensity: 1.3 }),
    dark: new MeshStandardMaterial({ color: 0x15171a, roughness: 0.75 }),
    rim: new MeshStandardMaterial({ color: 0x9da2a6, metalness: 0.9, roughness: 0.35 }),
    head: new MeshStandardMaterial({ color: 0xdfe5e8, emissive: 0xf4f1e6, roughness: 0.15, metalness: 0.2 }),
    tail: new MeshStandardMaterial({ color: 0x5a0505, emissive: 0xff1a0a, roughness: 0.2 }),
  };
}
type TM = ReturnType<typeof trafficMaterials>;

/** Low-poly versions of the two detailed car models. */
export function lodType(src: Group, M: TM, wantLen: number, mass = 1450): TrafficType {
  const g: Record<string, BufferGeometry[]> = {};
  src.updateMatrixWorld(true);
  const w = src.clone(true); w.updateMatrixWorld(true);
  const box = new Box3().setFromObject(w), sz = box.getSize(new Vector3()), ce = box.getCenter(new Vector3());
  const s = wantLen / sz.z, T = new Matrix4().makeScale(s, s, s).multiply(new Matrix4().makeTranslation(-ce.x, -box.min.y, -ce.z));
  let hz = 0, hn = 0;
  w.traverse((o) => {
    const m = o as Mesh; if (!m.isMesh) return;
    const n = (m.material as Material).name;
    const k = /Body_Color|Paint 1/.test(n) ? 'paint' : /Glass_Gray|^Glass/.test(n) ? 'glass' : /Taillight|Brakel/.test(n) ? 'tail' : /Projector|LED|Headl/.test(n) ? 'head' : /metal_gray|Rim/.test(n) ? 'rim' : 'dark';
    const src2 = m.geometry, p = src2.getAttribute('position'), a = new Float32Array(p.count * 3), v = new Vector3(), Q = T.clone().multiply(m.matrixWorld);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(Q); a.set([v.x, v.y, v.z], i * 3); if (k === 'head') { hz += v.z; hn++; } }
    let b = new BufferGeometry(); b.setAttribute('position', new BufferAttribute(a, 3)); if (src2.index) b.setIndex(src2.index.clone());
    b = toCreasedNormals(b, 0.75); (g[k] ??= []).push(b);
  });
  const flip = hn && hz / hn > 0, parts = Object.entries(g).map(([k, l]) => { const x = mergeVertices(mergeGeometries(l)!); if (flip) x.rotateY(Math.PI); return { geo: x, mat: M[k as keyof TM], painted: k === 'paint' }; });
  return { parts, hx: (sz.x * s) / 2 - 0.06, hz: wantLen / 2, h: sz.y * s, mass };
}

/** Everyday vehicles lofted from side profiles. */
export function lofted(kind: 'sedan' | 'suv' | 'van' | 'truck', M: TM): TrafficType {
  const D = {
    sedan: { L: 4.7, W: 1.84, sill: 0.26, belt: 0.93, roof: 1.44, hood: 0.86, nose: 0.66, g: [-0.95, -0.2, 1.15, 1.85], tail: 0.98, wb: 2.78, r: 0.33 },
    suv: { L: 4.65, W: 1.92, sill: 0.34, belt: 1.08, roof: 1.7, hood: 1.04, nose: 0.82, g: [-1.0, -0.35, 1.85, 2.2], tail: 1.1, wb: 2.72, r: 0.37 },
    van: { L: 5.3, W: 2.0, sill: 0.34, belt: 1.2, roof: 2.1, hood: 1.12, nose: 0.86, g: [-1.95, -1.1, 2.5, 2.62], tail: 1.2, wb: 3.2, r: 0.36 },
    truck: { L: 8.2, W: 2.36, sill: 0.5, belt: 1.55, roof: 2.55, hood: 1.5, nose: 1.3, g: [-3.95, -3.65, -2.0, -1.95], tail: 1.0, wb: 4.7, r: 0.48 },
  }[kind];
  const H = D.L / 2, W = D.W / 2, sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const st = [0, 0.03, 0.09, 0.18, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 0.96, 0.99, 1], pos: number[] = [], ix: number[] = [], K = 11;
  st.forEach((f) => {
    const z = -H + f * D.L, nose = sm(0, 0.1, f), end = sm(1, 0.93, f);
    const top = f < 0.5 ? D.nose + (D.hood - D.nose) * sm(0, 0.16, f) + (D.belt - D.hood) * sm(0.12, 0.34, f) : D.belt + (D.tail - D.belt) * sm(0.6, 0.95, f) - 0.1 * (1 - end);
    const w = W * (0.8 + 0.2 * nose) * (0.92 + 0.08 * end), bot = D.sill + 0.12 * (1 - nose) + 0.12 * (1 - end), h = top - bot;
    const prof = [[0.93, 0], [0.985, 0.1], [1, 0.5], [0.975, 0.78], [0.88, 0.95], [0, 1.02]];
    for (let q = 0; q < K; q++) { const m = q <= 5 ? prof[q] : prof[10 - q], sg = q <= 5 ? -1 : 1; pos.push(sg * m[0] * w, bot + m[1] * h, z); }
  });
  for (let i = 0; i < st.length - 1; i++) for (let q = 0; q < K - 1; q++) { const a = i * K + q; ix.push(a, a + K, a + 1, a + 1, a + K, a + K + 1); }
  const cap = (o: number, f: boolean) => { for (let q = 1; q < K - 1; q++) if (f) ix.push(o, o + q, o + q + 1); else ix.push(o, o + q + 1, o + q); };
  cap(0, true); cap((st.length - 1) * K, false);
  let b = new BufferGeometry(); b.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); b.setIndex(ix);
  b = toCreasedNormals(b, 1.05);
  const bodyC = b.clone(); bodyC.deleteAttribute('uv');
  const paint = new GB(), glass = new GB(), dark = new GB(), head = new GB(), tail = new GB(), rim: BufferGeometry[] = [], tyres: BufferGeometry[] = [];
  const [A, B, C, E] = D.g, wb = W * 0.92, wr = W * 0.76, y0 = D.belt - 0.03, y1 = D.roof - 0.07;
  const P = (s: number, z: number, y: number, w: number) => [s * w, y, z];
  const Q = [P(-1, A, y0, wb), P(1, A, y0, wb), P(1, B, y1, wr), P(-1, B, y1, wr), P(-1, E, y0, wb), P(1, E, y0, wb), P(1, C, y1, wr), P(-1, C, y1, wr)];
  const side = kind === 'van' ? 0.36 : 1; // vans have solid rear panels
  const mix = (a: number[], c: number[], t: number) => a.map((v, i) => v + (c[i] - v) * t);
  glass.quad(Q[1], Q[0], Q[3], Q[2]); glass.quad(Q[4], Q[5], Q[6], Q[7]);
  const s0 = mix(Q[0], Q[4], side), s1 = mix(Q[3], Q[7], side), r0 = mix(Q[1], Q[5], side), r1 = mix(Q[2], Q[6], side);
  glass.quad(Q[0], s0, s1, Q[3]); glass.quad(r0, Q[1], Q[2], r1);
  if (side < 1) { paint.quad(s0, Q[4], Q[7], s1); paint.quad(Q[5], r0, r1, Q[6]); }
  // roof with a bevel, and pillars standing just proud of the glass
  const yr = D.roof, rw = wr - 0.09;
  const R = [P(-1, B + 0.16, yr, rw), P(1, B + 0.16, yr, rw), P(1, C - 0.12, yr, rw), P(-1, C - 0.12, yr, rw)];
  paint.quad(R[3], R[2], R[1], R[0]); paint.quad(Q[2], Q[3], R[0], R[1]); paint.quad(Q[7], Q[6], R[2], R[3]); paint.quad(Q[3], Q[7], R[3], R[0]); paint.quad(Q[6], Q[2], R[1], R[2]);
  const bar = (a: number[], c: number[], w: number, m: GB) => { const sg = Math.sign(a[0]), o = 0.012 * sg; const q = [[a[0] + o, a[1], a[2] - w], [a[0] + o, a[1], a[2] + w], [c[0] + o, c[1], c[2] + w], [c[0] + o, c[1], c[2] - w]]; if (sg < 0) m.quad(q[0], q[1], q[2], q[3]); else m.quad(q[1], q[0], q[3], q[2]); };
  for (const [a, c, d, e] of [[Q[0], Q[3], Q[4], Q[7]], [Q[1], Q[2], Q[5], Q[6]]]) { bar(a, c, 0.05, paint); bar(d, e, 0.08, paint); if (kind !== 'truck') { bar(mix(a, d, 0.45), mix(c, e, 0.38), 0.045, dark); if (kind !== 'van') bar(mix(a, d, 0.82), mix(c, e, 0.86), 0.05, paint); } }
  if (kind === 'truck') { paint.box(0, 0.95, 1.05, 2.4, 2.55, 6.0); dark.box(0, 0.55, 1, 1.0, 0.4, 5.8); }
  dark.box(0, D.sill - 0.08, 0, D.W * 0.86, 0.2, D.L * 0.9);
  dark.box(0, D.sill + 0.06, -H + 0.03, D.W * 0.62, 0.2, 0.1); dark.box(0, D.nose - 0.1, -H + 0.04, D.W * 0.42, 0.09, 0.1);
  dark.box(0, D.sill + 0.05, H - 0.04, D.W * 0.7, 0.16, 0.1); paint.box(0, D.sill + 0.42, H + 0.0, 0.52, 0.12, 0.02);
  const zt = kind === 'truck' ? H + 0.0 : H - 0.06, yt = kind === 'van' ? 1.05 : kind === 'truck' ? 0.72 : D.tail - 0.24;
  for (const s of [-1, 1]) {
    head.box(s * W * 0.7, D.nose - 0.13, -H + 0.07, W * 0.32, 0.13, 0.16); tail.box(s * W * 0.72, yt, zt, W * 0.32, kind === 'van' ? 0.34 : 0.13, 0.12);
    paint.box(s * (W + 0.06), D.belt - 0.02, A + 0.42, 0.2, 0.13, 0.09);
    for (const z of [-D.wb / 2, D.wb / 2]) {
      const arch = new CylinderGeometry(D.r + 0.065, D.r + 0.065, 0.12, 22); arch.rotateZ(Math.PI / 2); arch.translate(s * (W - 0.05), D.r + 0.02, z);
      const ty = new CylinderGeometry(D.r, D.r, 0.22, 22); ty.rotateZ(Math.PI / 2); ty.translate(s * (W - 0.085), D.r, z);
      const rm = new CylinderGeometry(D.r * 0.66, D.r * 0.58, 0.03, 10); rm.rotateZ(-s * Math.PI / 2); rm.translate(s * (W + 0.03), D.r, z);
      const hub = new CylinderGeometry(D.r * 0.16, D.r * 0.16, 0.05, 8); hub.rotateZ(Math.PI / 2); hub.translate(s * (W + 0.03), D.r, z);
      tyres.push(ty.toNonIndexed(), arch.toNonIndexed()); rim.push(rm.toNonIndexed(), hub.toNonIndexed());
    }
  }
  const strip = (g: BufferGeometry) => { const x = g.index ? g.toNonIndexed() : g; x.deleteAttribute('uv'); return x; };
  const parts: TrafficPart[] = [
    { geo: mergeGeometries([bodyC, strip(paint.build())])!, mat: M.paint, painted: true }, { geo: strip(glass.build()), mat: M.glass, painted: false },
    { geo: mergeGeometries([strip(dark.build()), ...tyres.map(strip)])!, mat: M.dark, painted: false }, { geo: mergeGeometries(rim.map(strip))!, mat: M.rim, painted: false },
    { geo: strip(head.build()), mat: M.head, painted: false }, { geo: strip(tail.build()), mat: M.tail, painted: false },
  ];
  return { parts, hx: W, hz: H, h: D.roof, mass: kind === 'truck' ? 6500 : kind === 'van' ? 2100 : 1500 };
}
export const PAINTS = [0xb9bcbe, 0x0b0c0d, 0x3d4144, 0x7c8184, 0x0f2140, 0x560d0d, 0x6b6656, 0x142a21, 0xd3d0c8, 0x25303b].map((c) => new Color(c));
