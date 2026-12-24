// One-shot optimizer for assets/map/city.glb: weld the dense boolean-cut
// geometry and run meshoptimizer QEM so the browser download stays sane.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('assets/map/city.glb');

let tris = 0;
doc.getRoot().listMeshes().forEach((m) => m.listPrimitives().forEach((p) => {
  const ind = p.getIndices();
  tris += (ind ? ind.getCount() : p.getAttribute('POSITION').getCount()) / 3;
}));
console.log(`before: ${Math.round(tris)} tris`);

await doc.transform(
  dedup(),
  weld(),
  simplify({ ratio: 0.4, error: 0.002, simplifier: MeshoptSimplifier }),
  prune(),
);

tris = 0;
doc.getRoot().listMeshes().forEach((m) => m.listPrimitives().forEach((p) => {
  const ind = p.getIndices();
  tris += (ind ? ind.getCount() : p.getAttribute('POSITION').getCount()) / 3;
}));
console.log(`after:  ${Math.round(tris)} tris`);

await io.write('assets/map/city.glb', doc);
console.log('wrote assets/map/city.glb');
