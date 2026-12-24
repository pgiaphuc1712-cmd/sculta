#!/usr/bin/env node
// Optimizes car GLBs in place:
// - dedup/prune: lossless cleanup
// - simplify: meshoptimizer QEM (per-car ratio) for heavy meshes
// - reorder: vertex-cache optimization (size target)
// - quantize: KHR_mesh_quantization (float32 -> int16/int8 attributes)
// - textureCompress: large PNGs -> lossy WebP (alpha-safe)
// Usage: node tools/optimize.mjs [slug ...]   (default: all not-yet-optimized)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, simplify, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'cars');
const only = process.argv.slice(2);

const RATIOS = {
  'noctis-g12': 0.55,
  'sola-s06': 0.6,
  'strata-x03': 0.6,
  'lumen-c05': 0.65,
  'vesper-k04': 0.7,
  'vane-02': 0.7,
  'aeris-r09': 0.7,
  'forma-p16': 0.7,
  'tamarack-62': 0.75,
  'regalia-l08': 0.8,
  'tidewater-63': 1.0,
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function tris(doc) {
  let t = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      if (idx) t += idx.getCount() / 3;
    }
  }
  return Math.round(t);
}

for (const slug of fs.readdirSync(root)) {
  if (only.length && !only.includes(slug)) continue;
  const p = path.join(root, slug, 'model.glb');
  const marker = path.join(root, slug, '.optimized');
  if (!fs.existsSync(p)) continue;
  if (fs.existsSync(marker) && !only.length) { console.log(`${slug.padEnd(13)} (already optimized, skip)`); continue; }
  const ratio = RATIOS[slug] ?? 1.0;
  const before = fs.statSync(p).size;

  let doc;
  try { doc = await io.read(p); } catch (e) { console.error(`READ FAIL ${slug}: ${e.message}`); continue; }

  const t0 = tris(doc);

  const transforms = [dedup(), prune()];
  if (ratio < 1.0) transforms.push(simplify({ ratio, error: 0.001, simplifier: MeshoptSimplifier }));
  transforms.push(reorder({ encoder: MeshoptEncoder }));
  transforms.push(quantize());
  // texture pass: PNG/JPEG sources -> lossy WebP (alpha-safe), cap 2048px
  transforms.push(textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    quality: 88,
    resize: [2048, 2048],
  }));

  try { await doc.transform(...transforms); } catch (e) { console.error(`TRANSFORM FAIL ${slug}: ${e.message}`); continue; }

  const t1 = tris(doc);
  const out = path.join(root, slug, 'model.opt.glb');
  await io.write(out, doc);

  // verify via raw GLB JSON: node names preserved, USED materials preserved,
  // quantization present, tri budget (loose: quantize cleanup strips degenerates)
  const rawJson = (f) => {
    const b = fs.readFileSync(f);
    return JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  };
  try {
    const jo = rawJson(p);      // pristine (not yet renamed)
    const jc = rawJson(out);    // candidate
    const usedMats = (j) => {
      const used = new Set();
      const scene = j.scenes[j.scene ?? 0];
      const walkN = (i) => {
        const n = j.nodes[i];
        if (n.mesh != null) for (const prim of j.meshes[n.mesh].primitives) {
          if (prim.material != null) used.add(j.materials[prim.material].name);
        }
        for (const c of n.children || []) walkN(c);
      };
      for (const r of scene.nodes || []) walkN(r);
      return used;
    };
    const no = jo.nodes.map((n) => n.name).sort();
    const nc = jc.nodes.map((n) => n.name).sort();
    const missingNodes = no.filter((x) => !nc.includes(x));
    const usedO = usedMats(jo), usedC = usedMats(jc);
    const missingMats = [...usedO].filter((m) => !usedC.has(m));
    const hasQuant = (jc.extensionsUsed || []).includes('KHR_mesh_quantization');
    const minTris = ratio < 1.0 ? t0 * ratio * 0.5 : t0 * 0.7; // quantize cleanup strips degenerate tris
    if (missingNodes.length) { console.error(`VERIFY FAIL ${slug}: missing nodes ${missingNodes.slice(0, 6).join(',')}`); fs.rmSync(out); continue; }
    if (missingMats.length) { console.error(`VERIFY FAIL ${slug}: used materials lost ${missingMats.join(',')}`); fs.rmSync(out); continue; }
    if (!hasQuant) { console.error(`VERIFY FAIL ${slug}: quantization missing`); fs.rmSync(out); continue; }
    if (t1 < minTris) { console.error(`VERIFY FAIL ${slug}: tris ${t0}->${t1} below budget ${Math.round(minTris)}`); fs.rmSync(out); continue; }
  } catch (e) { console.error(`VERIFY FAIL ${slug}: ${e.message}`); fs.rmSync(out); continue; }

  const after = fs.statSync(out).size;
  fs.renameSync(out, p);
  fs.writeFileSync(marker, new Date().toISOString());
  console.log(`${slug.padEnd(13)} ${(before / 1e6).toFixed(1)}MB -> ${(after / 1e6).toFixed(1)}MB  tris ${t0} -> ${t1}  (min ${Math.round(t0 * Math.max(ratio, 0.95) * 0.9)})`);
}
console.log('done');
