// Headless checks for the Low/Balanced/High/Ultra/Max graphics tiers:
// every tier applies the right resolution cap, shadow settings, post toggles,
// view distance, traffic count, anisotropy and normal-map handling.
import { QUALITY_ORDER, QUALITY_TIERS, tierById, pickInitialTier, nextTier, applyQuality } from '../src/quality.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

ok(QUALITY_ORDER.join(',') === 'low,balanced,high,ultra,max', 'five tiers in order');
const res = QUALITY_ORDER.map((id) => QUALITY_TIERS[id].pixelRatio);
ok(res.every((v, i) => i === 0 || v > res[i - 1]), `pixel-ratio caps increase: ${res.join(' < ')}`);
const far = QUALITY_ORDER.map((id) => QUALITY_TIERS[id].far);
ok(far.every((v, i) => i === 0 || v > far[i - 1]), `view distance increases: ${far.join(' < ')}`);
ok(QUALITY_TIERS.low.shadowSize === 0 && !QUALITY_TIERS.low.postfx && !QUALITY_TIERS.low.normalMaps, 'low: no shadows/post/normal maps');
ok(QUALITY_TIERS.max.shadowSize === 4096 && QUALITY_TIERS.max.pixelRatio >= 2, 'max: 4096 shadows, native pixels');
ok(tierById('nope') === QUALITY_TIERS.high, 'unknown tier falls back to high');
ok(nextTier('low') === 'balanced' && nextTier('max') === 'low', 'G-key cycle wraps max -> low');
const store = { getItem: () => 'ultra' };
ok(pickInitialTier(store, '?q=low', false) === 'low', '?q= beats saved choice');
ok(pickInitialTier(store, '', false) === 'ultra', 'saved choice used');
ok(pickInitialTier(null, '', true) === 'balanced' && pickInitialTier(null, '', false) === 'high', 'defaults: touch balanced, desktop high');

// --- stub scene graph ---
function tex(aniso = 8) { return { anisotropy: aniso, needsUpdate: false }; }
function mat(withNormal = true) {
  return { map: tex(), normalMap: withNormal ? tex() : null, roughnessMap: tex(), needsUpdate: false, userData: {} };
}
const mats = [mat(), mat(), mat(false)];
const scene = {
  fog: { near: 0, far: 0 },
  traverse(fn) { for (const m of mats) fn({ material: m }); },
};
const renderer = {
  _pr: 1, _size: null, _type: 2, disposed: 0,
  setPixelRatio(v) { this._pr = v; },
  setSize(w, h) { this._size = [w, h]; },
  shadowMap: { get type() { return this._t ?? 2; }, set type(v) { this._t = v; } },
  capabilities: { getMaxAnisotropy: () => 16 },
};
renderer.shadowMap.type = 2;
const post = { ao: null, setAO(v) { this.ao = v; }, bloom: { enabled: true }, smaa: { enabled: true }, res: null, resize(w, h, d) { this.res = [w, h, d]; } };
const sun = { castShadow: true, shadow: { mapSize: { x: 2048, y: 2048, set(x, y) { this.x = x; this.y = y; } }, map: { dispose() { renderer.disposed++; } } } };
const camera = { far: 2400, updateProjectionMatrix() { this.proj = true; } };
const traffic = { cars: Array.from({ length: 9 }, () => ({ rig: { root: { visible: true } } })) };
const ctx = () => ({ renderer, post, sky: { sun }, camera, scene, traffic, width: 1920, height: 1080, devicePixelRatio: 2 });

let a = applyQuality('low', ctx());
ok(a.dpr === 0.75 && renderer._pr === 0.75, 'low caps pixel ratio at 0.75');
ok(sun.castShadow === false, 'low disables sun shadows');
ok(post.ao === false && post.bloom.enabled === false && post.smaa.enabled === false, 'low disables AO/bloom/SMAA');
ok(camera.far === 1000 && scene.fog.far === 720, 'low shortens view distance');
ok(traffic.cars.filter((c) => c.rig.root.visible).length === 3, 'low shows 3 traffic cars');
ok(mats[0].normalMap === null && mats[0].userData._savedNormalMap, 'low drops normal maps (saved)');
ok(mats[0].map.anisotropy === 1, 'low sets anisotropy 1');

a = applyQuality('balanced', ctx());
ok(a.dpr === 1 && sun.castShadow && sun.shadow.mapSize.x === 1024, 'balanced: 1x res, 1024 shadows');
ok(post.bloom.enabled && !post.ao, 'balanced: bloom on, AO off');
ok(mats[0].normalMap && mats[0].normalMap.anisotropy === 4, 'balanced: normal maps restored, aniso 4');
ok(traffic.cars.filter((c) => c.rig.root.visible).length === 6, 'balanced shows 6 traffic cars');
ok(renderer.disposed >= 1, 'shadow resize disposed the old shadow map');

a = applyQuality('max', ctx());
ok(a.dpr === 2 && sun.shadow.mapSize.x === 4096, 'max: native dpr (capped by device), 4096 shadows');
ok(post.ao && post.bloom.enabled && post.smaa.enabled, 'max: all post on');
ok(camera.far === 3600 && mats[0].map.anisotropy === 16, 'max: longest view, aniso 16');
ok(traffic.cars.every((c) => c.rig.root.visible), 'max shows all 9 traffic cars');

a = applyQuality('high', ctx());
ok(a.dpr === 1.5 && sun.shadow.mapSize.x === 2048 && a.anisotropy === 8, 'high: 1.5x, 2048 shadows, aniso 8');

console.log(fails ? `\n${fails} FAILURES` : '\nALL QUALITY CHECKS PASSED');
process.exit(fails ? 1 : 0);
