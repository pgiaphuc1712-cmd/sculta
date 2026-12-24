#!/usr/bin/env node
// Auto-derives per-car rig data from the GLB itself:
//  - wheel centres (world bbox of each Wheel_XX subtree)
//  - forward axis/sign + lateral axis (from FL/FR vs RL/RR positions)
//  - material roles: paint / glass / lamps / body (by name convention)
// Writes assets/cars/<slug>/rig_auto.json and updates manifest.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', 'assets', 'cars');

function loadGlb(p) {
  const buf = fs.readFileSync(p);
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
}

function makeMath() {
  const mul = (m, v) => {
    const [x, y, z] = v;
    return [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
  };
  const compose = (t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) => {
    const [x, y, z, w] = r;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    return [
      (1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0,
      (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
      (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ];
  };
  const mulM = (a, b) => {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  };
  return { mul, compose, mulM };
}

function analyze(carDir) {
  const glbPath = path.join(carDir, 'model.glb');
  const j = loadGlb(glbPath);
  const { mul, compose, mulM } = makeMath();

  // world matrix per node + subtree bboxes
  const world = new Array(j.nodes.length).fill(null);
  const childrenOf = j.nodes.map(() => []);
  j.nodes.forEach((n, i) => (n.children || []).forEach((c) => { childrenOf[c] = childrenOf[c]; childrenOf[i].push(c); }));
  const visit = (i, parent) => {
    const n = j.nodes[i];
    const local = compose(n.translation, n.rotation, n.scale);
    world[i] = parent ? mulM(parent, local) : local;
    for (const c of n.children || []) visit(c, world[i]);
  };
  const scene = j.scenes[j.scene ?? 0];
  for (const r of scene.nodes || []) visit(r, null);

  const subtreeIdx = (i, out = []) => { out.push(i); for (const c of j.nodes[i].children || []) subtreeIdx(c, out); return out; };

  const primBBox = (meshIdx, m, box) => {
    for (const prim of j.meshes[meshIdx].primitives) {
      const acc = j.accessors[prim.attributes.POSITION];
      if (!acc?.min) continue;
      for (let k = 0; k < 8; k++) {
        const p = mul(m, [k & 1 ? acc.max[0] : acc.min[0], k & 2 ? acc.max[1] : acc.min[1], k & 4 ? acc.max[2] : acc.min[2]]);
        for (let a = 0; a < 3; a++) { if (p[a] < box.min[a]) box.min[a] = p[a]; if (p[a] > box.max[a]) box.max[a] = p[a]; }
      }
    }
  };
  const newBox = () => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
  const boxCenter = (b) => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];

  // ---- wheels ----
  const corners = {};
  for (const key of ['FL', 'FR', 'RL', 'RR']) {
    let idx = j.nodes.findIndex((n) => n.name === `Wheel_${key}`);
    if (idx < 0) idx = j.nodes.findIndex((n) => n.name === `Tyre_${key}` || n.name === `Tire_${key}`);
    if (idx < 0) continue;
    const box = newBox();
    for (const i of subtreeIdx(idx)) if (j.nodes[i].mesh != null) primBBox(j.nodes[i].mesh, world[i], box);
    const centre = boxCenter(box);
    corners[key] = {
      centre: centre.map((v) => +v.toFixed(4)),
      spinNode: j.nodes[idx].name,
      radius: +(((box.max[1] - box.min[1]) / 2)).toFixed(4),
      // steer candidates: nodes carrying this corner suffix outside the spin subtree
      steerNodes: j.nodes
        .map((n, i) => ({ n, i }))
        .filter(({ n, i }) =>
          n.name && new RegExp(`(?:^|[\\s_])${key}$`).test(n.name) &&
          !subtreeIdx(idx).includes(i))
        .map(({ n }) => n.name),
    };
  }

  // ---- orientation from wheel layout ----
  const FL = corners.FL?.centre, FR = corners.FR?.centre, RL = corners.RL?.centre, RR = corners.RR?.centre;
  let forward = [0, 0, 1], lateral = [0, 0, 1], longAxis = 2, frontSign = 1;
  if (FL && RL) {
    const d = [FL[0] - RL[0], 0, FL[2] - RL[2]];
    longAxis = Math.abs(d[0]) > Math.abs(d[2]) ? 0 : 2;
    frontSign = Math.sign(d[longAxis]) || 1;
    forward = [0, 0, 0]; forward[longAxis] = frontSign;
    lateral = [0, 0, 0]; lateral[longAxis === 0 ? 2 : 0] = 1; // +width axis (left/right sign not needed for spin axis)
  }
  // spin axis = up x forward (positive rotation => rolling forward)
  const spinAxis = [forward[2] * 0 - 0 * 0, 0 * 0 - 0 * forward[2], 0 * forward[1] - 1 * 0];
  // up=(0,1,0) x F=(fx,0,fz) = (1*fz - 0*0, 0*fx - 0*fz, 0*0 - 1*fx) = (fz, 0, -fx)
  const axis = [forward[2], 0, -forward[0]];

  // ---- whole-car bbox ----
  const carBox = newBox();
  j.nodes.forEach((n, i) => { if (n.mesh != null && world[i]) primBBox(n.mesh, world[i], carBox); });
  const size = [carBox.max[0] - carBox.min[0], carBox.max[1] - carBox.min[1], carBox.max[2] - carBox.min[2]].map((v) => +v.toFixed(4));

  // ---- material roles ----
  const mats = (j.materials || []).map((m) => m.name || '');
  const roles = { paint: [], glass: [], lamps: [], body: [] };
  for (const name of mats) {
    const n = name.trim();
    if (/^Paint[_ ]|^(?:01)\s*\|/i.test(n)) roles.paint.push(name);
    else if (/glass|smoked sapphire|visor|windscreen|fused silica|optical cover|ceramic frit|reflector|prism|optic\b/i.test(n) && !/DRL|light/i.test(n)) roles.glass.push(name);
    else if (/DRL|light guide|honey light|footlight|Lamp\b|LED|electroluminescent|\bOLED\b|instruments|telemetry|amber|Marker|Light_|Lens_|Lamp_|ruby|ion DRL|airbrake LED|number\b/i.test(n)) roles.lamps.push(name);
    else roles.body.push(name);
  }
  // Forma-style liveries: treat explicit livery/base-paint names as paint
  for (const name of mats) {
    if (/^Livery\s|^Launch Pearl|^(?:Ink|Fire|Milk)\s*\|/i.test(name.trim()) && !roles.paint.includes(name)) roles.paint.push(name);
  }

  return {
    corners,
    forward: forward.map((v) => +v.toFixed(3)),
    spinAxis: axis.map((v) => +v.toFixed(3)),
    longAxis,
    frontSign,
    size,
    bbox: { min: carBox.min.map((v) => +v.toFixed(4)), max: carBox.max.map((v) => +v.toFixed(4)) },
    roles,
    materialNames: mats,
  };
}

const manifestPath = path.join(root, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
for (const entry of manifest) {
  const dir = path.join(root, entry.slug);
  const rig = analyze(dir);
  fs.writeFileSync(path.join(dir, 'rig_auto.json'), JSON.stringify(rig, null, 2));
  entry.rigAuto = {
    forward: rig.forward,
    spinAxis: rig.spinAxis,
    size: rig.size,
    wheels: Object.keys(rig.corners),
    paint: rig.roles.paint,
    glass: rig.roles.glass,
    lamps: rig.roles.lamps,
  };
  const c = rig.corners;
  const wb = c.FL && c.RL ? +(Math.abs((c.FL.centre[rig.longAxis] + c.FR.centre[rig.longAxis]) / 2 - (c.RL.centre[rig.longAxis] + c.RR.centre[rig.longAxis]) / 2)).toFixed(3) : null;
  console.log(`${entry.slug.padEnd(13)} fwd=${rig.forward} axis=${rig.spinAxis} size=${rig.size.join('x')} wheelbase=${wb} paint=[${rig.roles.paint}] lamps=[${rig.roles.lamps.length}] glass=[${rig.roles.glass.length}] steerFL=${c.FL?.steerNodes.length ?? 0}`);
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('manifest updated');
