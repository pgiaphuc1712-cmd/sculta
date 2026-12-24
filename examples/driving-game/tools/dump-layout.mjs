// Runs world.js headless (DOM-canvas stub) and dumps the deterministic city
// layout — lot footprints, plazas, parks — for tools/gen-city.mjs.
import { writeFileSync, mkdirSync } from 'node:fs';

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
const THREE = await import('three');

const world = new World(new THREE.Scene());
world.build();

// Only the GLB downtown core goes into layout.json — the 100 km procedural city
// is rendered from buildBlocks and must not be baked into city.glb.
const inCore = (b) => Math.abs(b.x) < 500 && Math.abs(b.z) < 500;
const lots = world.lots.filter(inCore);
const blocks = world.buildings.filter(inCore);
const blockKey = (k) => {
  const [ix, iz] = k.split(',').map(Number);
  return Math.abs((ix + 0.5) * 160) < 500 && Math.abs((iz + 0.5) * 160) < 500;
};
const plazas = [...world.plazaBlocks].filter(blockKey);
const parks = [...world.parkBlocks].filter(blockKey);

mkdirSync('assets/map', { recursive: true });
const layout = {
  lots,
  plazas,
  parks,
  blocks,
  colliders: world.colliders.length,
};
writeFileSync('assets/map/layout.json', JSON.stringify(layout));
console.log(`lots=${lots.length} plazas=${plazas.length} parks=${parks.length} blocks=${blocks.length} colliders=${world.colliders.length}`);
