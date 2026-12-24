// Headless smoke test: builds the city twice — once on the procedural fallback
// textures and once with a stubbed photo-PBR set — and checks normals, counts
// and that nothing throws. Run: node tools/smoke-world.mjs
import * as THREE from 'three';

function ctxStub(canvas) {
  const grad = { addColorStop() {} };
  return new Proxy({ canvas }, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient') return () => grad;
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'getImageData' || p === 'createImageData') {
        return (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, (w | 0) * (h | 0) * 4)), width: w, height: h });
      }
      return () => undefined;
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}
globalThis.window = globalThis;
globalThis.document = {
  createElement(tag) {
    if (tag !== 'canvas') return {};
    const c = { width: 1, height: 1, style: {} };
    c.getContext = () => ctxStub(c);
    c.toDataURL = () => 'data:,';
    return c;
  },
};

const { World } = await import('../src/world.js');

function fakeTex() {
  const t = new THREE.Texture();
  t.image = { width: 1024, height: 1024 };
  return t;
}
const fakePBR = () => ({
  road: { map: fakeTex(), normalMap: fakeTex(), roughnessMap: fakeTex(), normalRepeat: [3.5, 2], photo: fakeTex() },
  grass: { map: fakeTex(), normalMap: fakeTex(), roughnessMap: fakeTex(), photo: fakeTex(), macroRepeat: 1.0625, detailRepeat: 4.25 },
  concrete: { map: fakeTex(), normalMap: fakeTex(), roughnessMap: fakeTex() },
});

function count(scene) {
  let meshes = 0, tris = 0, down = 0, roadMats = 0;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const n = g.attributes.normal;
    if (n && o.userData && o.userData.ground) {
      for (let i = 0; i < n.count; i += Math.max(1, (n.count / 200) | 0)) {
        if (n.getY(i) < -0.5) { down++; break; }
      }
    }
    if (o.material && o.material.normalMap && o.material.normalScale) roadMats++;
  });
  return { meshes, tris: Math.round(tris), down, roadMats };
}

for (const [label, pbr] of [['procedural fallback', null], ['photo PBR', fakePBR()]]) {
  const scene = new THREE.Scene();
  const world = new World(scene);
  if (pbr) world.setCityTextures(pbr);
  const t0 = Date.now();
  world.build();
  const ms = Date.now() - t0;
  const c = count(scene);
  console.log(`[${label}] build ${ms}ms | meshes ${c.meshes} | tris ${c.tris} | downward-normal ${c.down} | normal-mapped mats ${c.roadMats} | lots ${world.lots.length} | colliders ${world.colliders.length}`);
  if (c.down !== 0) { console.error('FAIL: downward-facing ground geometry'); process.exit(1); }
}

// surface + material sanity on the photo path
const scene = new THREE.Scene();
const world = new World(scene);
world.setCityTextures(fakePBR());
world.build();
const m = world.m;
console.log('road.normalMap?', !!m.road.normalMap, '| road.roughnessMap?', !!m.road.roughnessMap,
  '| walk.normalMap?', !!m.walk.normalMap, '| ground normalMap?',
  (() => { let g = null; scene.traverse((o) => { if (o.isMesh && o.material.normalMap && o.geometry.type === 'PlaneGeometry') g = o.material; }); return !!g; })());
console.log('surfaces:', [[0, 0], [400, 410], [1000, 1500]].map(([x, z]) => `${x},${z}=${world.surfaceAt(x, z)}`).join(' '));
console.log('OK');
