// Graphics quality tiers: Low / Balanced / High / Ultra / Max.
//
// One table drives everything a tier changes: render resolution cap, shadow
// size + filtering, post-processing (AO / bloom / SMAA), view distance (camera
// far plane + fog), active traffic cars, texture anisotropy and whether
// normal maps are sampled. applyQuality() is idempotent and null-safe so it
// can run before the world exists (sky/renderer only) and again after the
// city + traffic are built, when there are real materials to retune.

export const QUALITY_ORDER = ['low', 'balanced', 'high', 'ultra', 'max'];

export const QUALITY_TIERS = {
  low: {
    label: 'Low', desc: 'Fastest — 75% resolution, shadows/AO/post off, short view distance, 3 traffic cars, no normal maps',
    pixelRatio: 0.75, shadowSize: 0, shadowType: 'pcf', ao: false, bloom: false, smaa: false, postfx: false,
    far: 1000, fogNear: 180, fogFar: 720, traffic: 3, anisotropy: 1, normalMaps: false,
  },
  balanced: {
    label: 'Balanced', desc: 'For most laptops — full resolution, 1024 shadows, bloom+SMAA, no AO, 6 traffic cars',
    pixelRatio: 1, shadowSize: 1024, shadowType: 'pcf', ao: false, bloom: true, smaa: true, postfx: true,
    far: 1500, fogNear: 280, fogFar: 1150, traffic: 6, anisotropy: 4, normalMaps: true,
  },
  high: {
    label: 'High', desc: 'Sharp everywhere — 1.5x resolution, soft 2048 shadows, AO + bloom, 9 traffic cars',
    pixelRatio: 1.5, shadowSize: 2048, shadowType: 'soft', ao: true, bloom: true, smaa: true, postfx: true,
    far: 2400, fogNear: 420, fogFar: 1750, traffic: 9, anisotropy: 8, normalMaps: true,
  },
  ultra: {
    label: 'Ultra', desc: 'Native pixels, soft 2048 shadows, max anisotropy, longer view distance',
    pixelRatio: 2, shadowSize: 2048, shadowType: 'soft', ao: true, bloom: true, smaa: true, postfx: true,
    far: 3000, fogNear: 520, fogFar: 2150, traffic: 9, anisotropy: 16, normalMaps: true,
  },
  max: {
    label: 'Max', desc: 'Everything turned up — 4096 soft shadows, native resolution, longest view distance',
    pixelRatio: 3, shadowSize: 4096, shadowType: 'soft', ao: true, bloom: true, smaa: true, postfx: true,
    far: 3600, fogNear: 620, fogFar: 2650, traffic: 9, anisotropy: 16, normalMaps: true,
  },
};

export function tierById(id) {
  return QUALITY_TIERS[id] || QUALITY_TIERS.high;
}

/** stored / ?q= / default choice, in that priority order */
export function pickInitialTier(storage, search, isTouch) {
  try {
    const q = new URLSearchParams(search || '').get('q');
    if (q && QUALITY_TIERS[q]) return q;
  } catch { /* ignore */ }
  try {
    const saved = storage && storage.getItem('sculta-quality-v1');
    if (saved && QUALITY_TIERS[saved]) return saved;
  } catch { /* ignore */ }
  return isTouch ? 'balanced' : 'high';
}

export function nextTier(id) {
  const i = QUALITY_ORDER.indexOf(id);
  return QUALITY_ORDER[(i + 1) % QUALITY_ORDER.length] || 'high';
}

const MAP_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'envMap'];

/**
 * Apply a tier. ctx: { renderer, post, sky, camera, scene, traffic,
 *                      width, height, devicePixelRatio }
 * Returns the concrete values that were applied (for tests / HUD).
 */
export function applyQuality(tier, ctx) {
  const t = typeof tier === 'string' ? tierById(tier) : tier;
  const { renderer, post, sky, camera, scene, traffic } = ctx || {};
  const width = ctx.width || 1280, height = ctx.height || 720;
  const dpr = Math.min(ctx.devicePixelRatio || 1, t.pixelRatio);
  const applied = { dpr, shadowSize: t.shadowSize, far: t.far, traffic: t.traffic, anisotropy: t.anisotropy, normalMaps: t.normalMaps };

  // resolution
  if (renderer) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    const wantType = t.shadowType === 'soft' ? 2 /* PCFSoftShadowMap */ : 1 /* PCFShadowMap */;
    if (renderer.shadowMap && renderer.shadowMap.type !== wantType) { renderer.shadowMap.type = wantType; ctx._shadowTypeChanged = true; }
    renderer.shadowMap.enabled = true;
  }
  if (post && typeof post.resize === 'function') post.resize(width, height, dpr);

  // post-processing
  if (post) {
    if (typeof post.setAO === 'function') post.setAO(t.ao);
    if (post.bloom) post.bloom.enabled = t.bloom;
    if (post.smaa) post.smaa.enabled = t.smaa;
  }

  // sun shadows
  const sun = sky && sky.sun;
  if (sun) {
    if (t.shadowSize > 0) {
      if (sun.shadow.mapSize.x !== t.shadowSize) {
        sun.shadow.mapSize.set(t.shadowSize, t.shadowSize);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      sun.castShadow = true;
    } else {
      sun.castShadow = false;
    }
  }

  // view distance
  if (camera) {
    if (camera.far !== t.far) { camera.far = t.far; camera.updateProjectionMatrix(); }
  }
  if (scene && scene.fog) { scene.fog.near = t.fogNear; scene.fog.far = t.fogFar; }

  // traffic count (hide the rest — no respawn logic needed)
  if (traffic && Array.isArray(traffic.cars)) {
    traffic.cars.forEach((c, i) => { if (c && c.rig && c.rig.root) c.rig.root.visible = i < t.traffic; });
  }

  // texture anisotropy + normal maps (scene may be built already)
  if (scene && typeof scene.traverse === 'function') {
    const maxAniso = renderer && renderer.capabilities ? renderer.capabilities.getMaxAnisotropy() : 16;
    const aniso = Math.max(1, Math.min(t.anisotropy, maxAniso || t.anisotropy));
    applied.anisotropy = aniso;
    const seenTex = new Set();
    scene.traverse((o) => {
      const m = o && o.material;
      if (!m || Array.isArray(m)) return;
      let dirty = !!ctx._shadowTypeChanged;
      if (!t.normalMaps && m.normalMap) {
        m.userData._savedNormalMap = m.normalMap;
        m.normalMap = null;
        dirty = true;
      } else if (t.normalMaps && !m.normalMap && m.userData && m.userData._savedNormalMap) {
        m.normalMap = m.userData._savedNormalMap;
        dirty = true;
      }
      for (const slot of MAP_SLOTS) {
        const tex = slot === 'normalMap' && !t.normalMaps ? (m.userData && m.userData._savedNormalMap) : m[slot];
        if (tex && !seenTex.has(tex)) {
          seenTex.add(tex);
          if (tex.anisotropy !== aniso) { tex.anisotropy = aniso; tex.needsUpdate = true; }
        }
      }
      if (dirty) m.needsUpdate = true;
    });
  }
  return applied;
}
