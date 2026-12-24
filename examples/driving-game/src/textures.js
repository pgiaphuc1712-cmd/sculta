// Photo-based PBR surfaces (ambientCG, CC0 — see assets/textures/LICENSE.txt).
//
// The photos are composited at load time into the exact UV layout the road and
// ground meshes use, so nothing is stretched and no extra geometry is needed:
//
//   road  : u spans the carriageway, v runs along it (1 unit = 8 m). We tile the
//           asphalt photo at ~4 m, add macro wear (patches, polish, tyre tracks,
//           oil) and then paint the lane markings on top with erosion — so the
//           markings sit on real aggregate instead of a flat grey fill.
//   grass : a 4x4 tile of the photo with per-tile hue/brightness drift plus soft
//           blotches, which hides the tiling that a single photo would show over
//           a 10 km ground plane.
//
// Every loader failure returns null and world.js falls back to its procedural
// canvas textures, so the game still runs with no assets at all.
import * as THREE from 'three';

const ROAD_TILE_M = 4;      // asphalt photo covers 4 m
const ROAD_W = 14;          // nominal carriageway width the canvas represents
const ROAD_L = 8;           // metres of road per texture repeat (matches ribbon UVs)
const GRASS_TILE_M = 4;     // grass photo covers 4 m inside the macro canvas

function loadTex(loader, url, { srgb = false, repeat = 1 } = {}) {
  return new Promise((resolve) => {
    loader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (Array.isArray(repeat)) t.repeat.set(repeat[0], repeat[1]);
      else t.repeat.set(repeat, repeat);
      resolve(t);
    }, undefined, () => resolve(null));
  });
}

function imgFrom(tex) { return tex && tex.image ? tex.image : null; }

function canvasTex(canvas, { srgb = true, repeat = [1, 1] } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(repeat[0], repeat[1]);
  return t;
}

/** deterministic noise so the road looks the same every run */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- road
/** asphalt photo -> road surface with wear + painted markings (see header) */
export function bakeRoadTexture(photo) {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(1337);

  // 1. tile the photo at world scale
  const iw = photo.width, ih = photo.height;
  const tw = (ROAD_TILE_M / ROAD_W) * S;    // px per photo tile across the road
  const th = (ROAD_TILE_M / ROAD_L) * S;    // px per photo tile along the road
  for (let y = 0; y < S; y += th) {
    for (let x = 0; x < S; x += tw) g.drawImage(photo, 0, 0, iw, ih, x, y, tw, th);
  }

  // 2. macro wear: broad tonal drift so the tiling never reads as a grid
  g.globalAlpha = 1;
  for (let i = 0; i < 26; i++) {
    const x = r() * S, y = r() * S, rad = 60 + r() * 190;
    const dark = r() < 0.55;
    const grd = g.createRadialGradient(x, y, 2, x, y, rad);
    grd.addColorStop(0, dark ? 'rgba(18,18,20,0.20)' : 'rgba(150,150,150,0.10)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // repair patches (darker, fresher asphalt)
  for (let i = 0; i < 5; i++) {
    const w = 90 + r() * 220, h = 120 + r() * 300;
    const x = r() * (S - w), y = r() * (S - h);
    g.fillStyle = `rgba(26,26,28,${0.22 + r() * 0.16})`;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(12,12,14,0.35)';
    g.lineWidth = 2;
    g.strokeRect(x, y, w, h);
  }
  // tyre polish tracks in the wheel paths (u ~0.28 and 0.72 of the carriageway)
  for (const u of [0.3, 0.7]) {
    const x = u * S;
    const grd = g.createLinearGradient(x - 70, 0, x + 70, 0);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.5, 'rgba(190,190,195,0.10)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(x - 70, 0, 140, S);
  }
  // oil drip stain down the centre of each lane
  for (const u of [0.25, 0.75]) {
    for (let i = 0; i < 7; i++) {
      const x = u * S + (r() - 0.5) * 40, y = r() * S;
      g.fillStyle = `rgba(20,18,16,${0.10 + r() * 0.12})`;
      g.beginPath();
      g.ellipse(x, y, 6 + r() * 16, 10 + r() * 30, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  // cracks (thin dark polylines)
  g.strokeStyle = 'rgba(14,14,16,0.5)';
  for (let i = 0; i < 7; i++) {
    g.lineWidth = 0.8 + r() * 1.6;
    let x = r() * S, y = r() * S;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 7; k++) { x += (r() - 0.5) * 130; y += (r() - 0.5) * 130; g.lineTo(x, y); }
    g.stroke();
  }

  // 3. painted markings (they sit on top of all that wear)
  const paint = (x, w, dashOn, dashOff, col) => {
    g.fillStyle = col;
    for (let y = -dashOff; y < S; y += dashOn + dashOff) g.fillRect(x, y, w, dashOn);
  };
  // edge lines
  g.fillStyle = 'rgba(232,232,226,0.9)';
  g.fillRect(S * 0.022, 0, S * 0.011, S);
  g.fillRect(S * 0.967, 0, S * 0.011, S);
  // centre dashes (warm white) 4 m on / 4 m off
  paint(S * 0.494, S * 0.012, S * 0.5, S * 0.5, 'rgba(238,232,206,0.92)');
  // lane dashes 3 m on / 5 m off
  paint(S * 0.244, S * 0.010, S * 0.375, S * 0.625, 'rgba(232,232,226,0.82)');
  paint(S * 0.746, S * 0.010, S * 0.375, S * 0.625, 'rgba(232,232,226,0.82)');

  // 4. erode the paint: chips, tyre scrub, dirt
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = r() * S;
    // only chip near the painted bands
    const u = x / S;
    const nearPaint = Math.abs(u - 0.5) < 0.03 || Math.abs(u - 0.25) < 0.03 ||
      Math.abs(u - 0.75) < 0.03 || u < 0.045 || u > 0.955;
    if (!nearPaint) continue;
    g.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.5})`;
    g.fillRect(x, y, 1 + r() * 3, 1 + r() * 5);
  }
  g.globalCompositeOperation = 'source-over';
  // dust film over everything
  for (let i = 0; i < 3000; i++) {
    const v = 120 + r() * 90;
    g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.05)`;
    g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  return canvasTex(c);
}

// ---------------------------------------------------------------- grass
/** grass photo -> macro tile with hue/brightness drift (hides the tiling) */
export function bakeGrassMacro(photo) {
  const T = 1024;          // canvas
  const N = 4;             // 4x4 photo tiles
  const c = document.createElement('canvas');
  c.width = c.height = T;
  const g = c.getContext('2d');
  const r = rng(90210);
  const cell = T / N;
  const iw = photo.width, ih = photo.height;
  // 1. the photo, tiled
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) g.drawImage(photo, 0, 0, iw, ih, i * cell, j * cell, cell, cell);
  }
  // 2. per-tile drift drawn as SOFT radial blobs, never as flat rects — flat
  //    per-tile tints leave a visible checkerboard across a 10 km ground plane
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const cx = (i + 0.25 + r() * 0.5) * cell, cy = (j + 0.25 + r() * 0.5) * cell;
      const rad = cell * (0.55 + r() * 0.55);
      const hue = (r() - 0.5) * 0.10;
      const light = 0.9 + r() * 0.22;
      const grd = g.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
      if (hue > 0) {
        grd.addColorStop(0, `rgba(196,204,124,${Math.abs(hue) * 1.5})`);
        grd.addColorStop(1, 'rgba(196,204,124,0)');
      } else {
        grd.addColorStop(0, `rgba(58,104,58,${Math.abs(hue) * 1.8})`);
        grd.addColorStop(1, 'rgba(58,104,58,0)');
      }
      g.fillStyle = grd;
      g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      const lg = g.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
      if (light < 1) {
        lg.addColorStop(0, `rgba(22,42,18,${(1 - light) * 1.1})`);
        lg.addColorStop(1, 'rgba(22,42,18,0)');
      } else {
        lg.addColorStop(0, `rgba(214,222,152,${(light - 1) * 1.0})`);
        lg.addColorStop(1, 'rgba(214,222,152,0)');
      }
      g.fillStyle = lg;
      g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
  }
  // soft macro blotches (soil showing through, clover, wear)
  for (let i = 0; i < 40; i++) {
    const x = r() * T, y = r() * T, rad = 40 + r() * 150;
    const brown = r() < 0.35;
    const grd = g.createRadialGradient(x, y, 2, x, y, rad);
    grd.addColorStop(0, brown ? 'rgba(120,104,72,0.30)' : 'rgba(150,190,110,0.20)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // mower stripes: soft bands, not hard-edged bars
  for (let i = 0; i < N * 2; i++) {
    const y = (i * T) / (N * 2), h = T / (N * 2);
    const grd = g.createLinearGradient(0, y, 0, y + h);
    const a = i % 2 ? 0.05 : 0.035;
    grd.addColorStop(0, `rgba(255,255,255,0)`);
    grd.addColorStop(0.5, i % 2 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`);
    grd.addColorStop(1, `rgba(255,255,255,0)`);
    g.fillStyle = grd;
    g.fillRect(0, y, T, h);
  }
  return canvasTex(c);
}

// ---------------------------------------------------------------- cobble
/** historic setts: real relief from noise, worn crowns, dirt in the joints */
export function bakeCobbleTexture(photo) {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(4242);
  if (photo) {
    const tiles = 4, t = S / tiles;
    for (let j = 0; j < tiles; j++) {
      for (let i = 0; i < tiles; i++) g.drawImage(photo, 0, 0, photo.width, photo.height, i * t, j * t, t, t);
    }
  } else {
    g.fillStyle = '#6d675e'; g.fillRect(0, 0, S, S);
  }
  // setts: staggered rows with individual tone + worn top edge
  const rows = 14, cols = 9, ch = S / rows, cw = S / cols;
  for (let row = 0; row < rows; row++) {
    const off = (row % 2) * cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + off, y = row * ch;
      const v = 0.82 + r() * 0.36;
      g.fillStyle = `rgba(${Math.round(118 * v)},${Math.round(112 * v)},${Math.round(100 * v)},0.34)`;
      g.fillRect(x + 2, y + 2, cw - 4, ch - 4);
      // worn highlight on the crown
      const grd = g.createLinearGradient(x, y, x, y + ch);
      grd.addColorStop(0, 'rgba(230,225,210,0.16)');
      grd.addColorStop(0.35, 'rgba(255,255,255,0.02)');
      grd.addColorStop(1, 'rgba(20,18,16,0.22)');
      g.fillStyle = grd;
      g.fillRect(x + 2, y + 2, cw - 4, ch - 4);
      // joint shadow
      g.strokeStyle = 'rgba(28,25,22,0.55)';
      g.lineWidth = 2.2;
      g.strokeRect(x + 1, y + 1, cw - 2, ch - 2);
    }
  }
  // dirt + damp patches
  for (let i = 0; i < 3000; i++) {
    const v = 60 + r() * 90;
    g.fillStyle = `rgba(${v},${v - 4},${v - 10},0.10)`;
    g.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 3);
  }
  for (let i = 0; i < 12; i++) {
    const x = r() * S, y = r() * S, rad = 50 + r() * 130;
    const grd = g.createRadialGradient(x, y, 2, x, y, rad);
    grd.addColorStop(0, 'rgba(30,26,22,0.22)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return canvasTex(c);
}

// ---------------------------------------------------------------- loader
/**
 * Load the photo sets and bake the composite maps world.js consumes.
 * Returns { road:{map,normalMap,roughnessMap,normalRepeat}, grass:{...},
 *           concrete:{...}, walls:{ brick, plaster, glass } } — any entry
 * may be null (missing files resolve null and world.js draws procedurally).
 */
export async function loadCityTextures(base = 'assets/textures/') {
  const loader = new THREE.TextureLoader();
  const [aC, aN, aR, gC, gN, gR, cC, cN, cR,
         bC, bN, bR, pC, pN, pR, xC, xN, xR, xM] = await Promise.all([
    loadTex(loader, base + 'asphalt_color.jpg', { srgb: true }),
    loadTex(loader, base + 'asphalt_normal.jpg'),
    loadTex(loader, base + 'asphalt_roughness.jpg'),
    loadTex(loader, base + 'grass_color.jpg', { srgb: true }),
    loadTex(loader, base + 'grass_normal.jpg'),
    loadTex(loader, base + 'grass_roughness.jpg'),
    loadTex(loader, base + 'concrete_color.jpg', { srgb: true }),
    loadTex(loader, base + 'concrete_normal.jpg'),
    loadTex(loader, base + 'concrete_roughness.jpg'),
    // building walls: brick + plaster are wall bases for drawn windows,
    // glass (Facade006) is a complete office-tower facade, grid and all
    loadTex(loader, base + 'brick_color.jpg', { srgb: true }),
    loadTex(loader, base + 'brick_normal.jpg'),
    loadTex(loader, base + 'brick_roughness.jpg'),
    loadTex(loader, base + 'plaster_color.jpg', { srgb: true }),
    loadTex(loader, base + 'plaster_normal.jpg'),
    loadTex(loader, base + 'plaster_roughness.jpg'),
    loadTex(loader, base + 'glass_color.jpg', { srgb: true }),
    loadTex(loader, base + 'glass_normal.jpg'),
    loadTex(loader, base + 'glass_roughness.jpg'),
    loadTex(loader, base + 'glass_metalness.jpg'),
  ]);

  const out = { road: null, grass: null, concrete: null, walls: { brick: null, plaster: null, glass: null } };

  if (aC) {
    // photo tiles every ROAD_TILE_M inside the composite -> matching repeats
    const repU = ROAD_W / ROAD_TILE_M, repV = ROAD_L / ROAD_TILE_M;
    out.road = {
      map: bakeRoadTexture(imgFrom(aC)),
      normalMap: aN,
      roughnessMap: aR,
      normalRepeat: [repU, repV],
      photo: aC,
    };
    if (aN) aN.repeat.set(repU, repV);
    if (aR) aR.repeat.set(repU, repV);
  }
  if (gC) {
    out.grass = {
      map: bakeGrassMacro(imgFrom(gC)),
      normalMap: gN,
      roughnessMap: gR,
      photo: gC,
      // ground UVs are world/17 -> repeat so the 16 m macro canvas lands right
      macroRepeat: 17 / (4 * GRASS_TILE_M),
      detailRepeat: 17 / GRASS_TILE_M,
    };
    if (gN) gN.repeat.set(17 / GRASS_TILE_M, 17 / GRASS_TILE_M);
    if (gR) gR.repeat.set(17 / GRASS_TILE_M, 17 / GRASS_TILE_M);
  }
  if (cC) {
    out.concrete = { map: cC, normalMap: cN, roughnessMap: cR };
    if (cN) cN.repeat.set(1, 1);
    if (cR) cR.repeat.set(1, 1);
  }
  if (bC) out.walls.brick = { map: bC, normalMap: bN, roughnessMap: bR };
  if (pC) out.walls.plaster = { map: pC, normalMap: pN, roughnessMap: pR };
  if (xC) out.walls.glass = { map: xC, normalMap: xN, roughnessMap: xR, metalnessMap: xM };
  return out;
}
