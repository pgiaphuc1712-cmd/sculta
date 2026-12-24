// Build lightweight Island Drive editions of two Sculta cars:
//   gt slot      <- tamarack-62  (RWD V8 classic racer)
//   concept slot <- regalia-l08  (AWD V12 gran turismo)
// Simplify geometry (meshopt), compress, rotate so the nose faces -Z (the
// sample game's car convention), and rename materials to the names its
// buildCar()/lodType() already understand (Body_Color / Glass / Headlight /
// Taillight / Tires). Wheel + steering node names are left untouched —
// src/game/sculta-rigs.ts in island-drive carries the rig data.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { EXTTextureWebP, EXTMeshoptCompression, KHRMaterialsClearcoat, KHRMaterialsSheen,
  KHRMaterialsSpecular, KHRMaterialsTransmission, KHRMaterialsIridescence, KHRMaterialsAnisotropy,
  KHRLightsPunctual, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, weld, simplify, prune, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

const JOBS = [
  { slug: 'tamarack-62', out: 'ferrari.glb', ratio: 0.5 },
  { slug: 'tamarack-62', out: 'ferrari_lod.glb', ratio: 0.015, lod: true },
  { slug: 'regalia-l08', out: 'concept.glb', ratio: 0.3 },
  { slug: 'regalia-l08', out: 'concept_lod.glb', ratio: 0.015, lod: true },
];
function countTris(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const idx = prim.getIndices();
    n += (idx ? idx.getCount() : prim.getAttribute('POSITION')?.getCount() || 0) / 3;
  }
  return Math.round(n);
}
if (MeshoptSimplifier.ready) await MeshoptSimplifier.ready;
if (MeshoptEncoder.ready) await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTTextureWebP, EXTMeshoptCompression, KHRMaterialsClearcoat, KHRMaterialsSheen,
    KHRMaterialsSpecular, KHRMaterialsTransmission, KHRMaterialsIridescence, KHRMaterialsAnisotropy,
    KHRLightsPunctual, KHRMeshQuantization])
  .registerDependencies({ sharp });
const OUT = new URL('../../island-drive/src/assets/car/', import.meta.url).pathname;

function quatMul(a, b) { // a * b (apply b first), [x,y,z,w]
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by,
          aw * by - ax * bz + ay * bw + az * bx,
          aw * bz + ax * by - ay * bx + az * bw,
          aw * bw - ax * bx - ay * by - az * bz];
}
function rotateRoot(doc, rig) {
  const [fx, , fz] = rig.forward;
  const th = Math.atan2(fx, -fz);   // Ry(th) maps forward -> (0,0,-1)
  const ry = [0, Math.sin(th / 2), 0, Math.cos(th / 2)];
  const c = Math.cos(th), s = Math.sin(th);
  for (const scene of doc.getRoot().listScenes()) {
    for (const node of scene.listChildren()) {
      const [tx, ty, tz] = node.getTranslation();
      node.setTranslation([c * tx + s * tz, ty, -s * tx + c * tz]);
      node.setRotation(quatMul(ry, node.getRotation()));
    }
  }
}
function renameMaterials(doc, rig) {
  const paint = new Set(rig.roles.paint || []);
  const glass = new Set(rig.roles.glass || []);
  const lamps = new Set(rig.roles.lamps || []);
  for (const m of doc.getRoot().listMaterials()) {
    const n = m.getName();
    if (paint.has(n)) m.setName('Body_Color');
    else if (glass.has(n)) m.setName('Glass');
    else if (lamps.has(n)) {
      if (/red|ruby/i.test(n)) m.setName('Taillight');
      else if (/headlight|projector|DRL|LED_White|Lens_Clear|Light_White|honey|ion/i.test(n)) m.setName('Headlight');
    } else if (/tail/i.test(n) && /light|lamp/i.test(n)) m.setName('Taillight');
    else if (/tire|tyre/i.test(n)) m.setName('Tires');
  }
}
function stripTextures(doc) {
  for (const m of doc.getRoot().listMaterials()) {
    m.setBaseColorTexture(null);
    m.setMetallicRoughnessTexture(null);
    m.setNormalTexture(null);
    m.setEmissiveTexture(null);
    m.setOcclusionTexture(null);
    for (const slot of ['baseColorTexture', 'metallicRoughnessTexture', 'normalTexture', 'emissiveTexture', 'occlusionTexture']) {
      try { m.setTexture(slot, null); } catch { /* older key names */ }
    }
  }
}

for (const job of JOBS) {
  const src = `assets/cars/${job.slug}/model.glb`;
  const rig = JSON.parse(fs.readFileSync(`assets/cars/${job.slug}/rig_auto.json`, 'utf8'));
  const doc = await io.read(src);
  const trisBefore = countTris(doc);
  await doc.transform(dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: job.ratio, error: job.lod ? 0.02 : 0.002 }));
  renameMaterials(doc, rig);
  rotateRoot(doc, rig);
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: job.lod ? [256, 256] : [1024, 1024], quality: job.lod ? 68 : 82 }),
    prune({ keepAttributes: true }),
  );
  const outPath = OUT + job.out;
  await io.write(outPath, doc);
  const trisAfter = countTris(doc);
  console.log(`${job.slug} -> ${job.out}: tris ${trisBefore} -> ${trisAfter}, file ${(fs.statSync(outPath).size / 1048576).toFixed(2)} MB`);
}
console.log('done, wrote to', OUT);
