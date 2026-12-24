// ---------------------------------------------------------------------------
// City generator — structured after real cities. Sources + reasoning are written
// up in CITY-DESIGN.md; the short version of what each feature is modelled on:
//
//   street hierarchy (local / avenue / boulevard)  -> Manhattan 1811 grid plan,
//                                                     Cerdà's Eixample (20/50/60 m)
//   diagonal avenues + monument roundabouts        -> Paseo de la Reforma (CDMX),
//                                                     Broadway, Avinguda Diagonal
//   historic centre: irregular lots, low rise,
//   cobbled streets, plaza + cathedral             -> Santiago de Querétaro,
//                                                     Centro Histórico (CDMX)
//   river: embankments, bridges, linear park       -> Río Querétaro, Viaducto
//   one large park carved out of the grid          -> Central Park, Chapultepec
//   aqueduct arcade you can drive through          -> Acueducto de Querétaro
//   two ring roads                                 -> Circuito Interior / Periférico
//   districts with their own grain + clustered
//   skyline (not a smooth decay)                   -> Roma/Condesa, Santa Fe
//
// Provides heightAt()/surfaceAt()/nearestRoad() for vehicle physics, an O(1)
// spatial hash of AABB colliders, and districtAt()/mapFeatures() for the HUD.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bakeCobbleTexture } from './textures.js';

// ---------- plan constants ----------
const GRID_S = 160;              // street pitch
const GRID_K = 31;               // streets at k*GRID_S -> -4960..4960 (10x10 km)
const CITY_R = GRID_K * GRID_S;  // 4960 — flat city extent
const WORLD_R = 6400;            // hard bound; hills + mountains beyond CITY_R
const CHUNK = 4;                 // blocks per chunk side (640 m) -> frustum culled
const CORE_R = 500;              // GLB downtown covers |x|,|z| < 500 (fallback below)
const SW = 1.8;                  // sidewalk width
const CURB_H = 0.12;
// street hierarchy (half-widths): the thing that makes a grid legible
const HALF_LOCAL = 5.5;          // 11 m carriageway
const HALF_AVENUE = 8.5;         // 17 m
const HALF_BLVD = 11.5;          // 23 m + tree median
const HALF_RING_IN = 11;         // inner ring boulevard
const HALF_RING_OUT = 12;        // outer ring road
const RING = 560;                // downtown ring boulevard
const OUTER_RING = 2560;         // second ring road
const LAMP_R = 2500;             // lit district
const TREE_R = 2600;             // street trees

// ---------- river (meandering E-W, north of downtown) ----------
const RIVER_HALF = 34;           // water half width
const RIVER_Y = -3.4;            // river bed
const WATER_Y = -2.5;            // water surface
const riverZ = (x) => 780 + 170 * Math.sin(x / 1500) + 60 * Math.sin(x / 600 + 1.3);
const riverDist = (x, z) => Math.abs(z - riverZ(x));

// ---------- districts ----------
const PARK = { x0: 950, x1: 2050, z0: 1120, z1: 2020 };        // "Parque Central"
const HILL = { x: 1760, z: 1810, h: 17, s: 175 };              // castle hill in the park
const LAKE = { x: 1290, z: 1560, r: 175 };                    // park lake
const HIST = { x0: -1560, x1: -520, z0: -520, z1: 700 };       // historic centre
const IND = { x0: -3900, x1: -1900, z0: -3500, z1: -1500 };   // industrial belt
const SUBCENTER = { x: 1950, z: -1550, r: 620 };              // secondary CBD
const MAIN_PLAZA = { x: -1290, z: -170, w: 150, d: 128 };     // Plaza de Armas
const AQUEDUCT = { x: -1780, z0: -1500, z1: 250 };            // aqueduct arcade
const HALF_HIST_STREET = 4.2;   // historic lanes are narrower still

// ---------- diagonal avenues (point + unit direction) ----------
const mkDiag = (name, x0, z0, ang, half, from, to, median) => ({
  name, x0, z0, dx: Math.cos(ang), dz: Math.sin(ang), half, from, to, median,
});
const DIAGS = [
  // Paseo Mayor: historic centre -> across the river -> into Parque Central
  mkDiag('PASEO MAYOR', -1180, 560, 0.36, 12, -260, 2560, true),
  // Calzada Sur: industrial belt -> southern grid
  mkDiag('CALZADA SUR', 600, -1500, -0.26, 9, -2200, 2200, false),
];
// monument roundabouts on the diagonals (glorietas)
const GLORIETAS = [
  { x: DIAGS[0].x0 + 980 * DIAGS[0].dx, z: DIAGS[0].z0 + 980 * DIAGS[0].dz, r: 30 },
  { x: DIAGS[0].x0 + 2050 * DIAGS[0].dx, z: DIAGS[0].z0 + 2050 * DIAGS[0].dz, r: 30 },
  { x: DIAGS[1].x0, z: DIAGS[1].z0, r: 26 },
];
// neighbourhood plazas (Querétaro has a constellation of small ones)
const PLAZAS = [
  { x: -1010, z: 400, r: 44 },
  { x: -1430, z: -430, r: 40 },
  { x: 1180, z: -880, r: 52 },
  { x: -880, z: 1520, r: 48 },
  { x: 2400, z: 300, r: 50 },
];

// ---------- helpers ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) {
  let f = 0, amp = 0.5, fx = x, fz = z;
  for (let i = 0; i < 4; i++) { f += amp * vnoise(fx, fz); fx *= 2.03; fz *= 2.01; amp *= 0.5; }
  return f;
}
const inRect = (x, z, r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const inRectM = (x, z, r, m) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;
/** street half-width of grid line k: every 4th is a boulevard, every 2nd an avenue */
const roadClassHalf = (k) => {
  const m = ((k % 4) + 4) % 4;
  return m === 0 ? HALF_BLVD : m === 2 ? HALF_AVENUE : HALF_LOCAL;
};
/** perpendicular distance to a diagonal avenue, or null when off its ends */
function diagDist(x, z, d) {
  const px = x - d.x0, pz = z - d.z0;
  const t = px * d.dx + pz * d.dz;
  if (t < d.from || t > d.to) return null;
  return Math.abs(px * d.dz - pz * d.dx);
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---------- textures ----------
function asphaltTexture() {
  const c = makeCanvas(512, 1024);
  const g = c.getContext('2d');
  g.fillStyle = '#2e2f31';
  g.fillRect(0, 0, 512, 1024);
  const rnd = mulberry32(7);
  for (let i = 0; i < 14000; i++) {
    const x = rnd() * 512, y = rnd() * 1024;
    const v = 34 + rnd() * 34;
    g.fillStyle = `rgba(${v},${v},${v + 2},${0.25 + rnd() * 0.4})`;
    g.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  for (let i = 0; i < 5; i++) {
    g.fillStyle = `rgba(20,20,22,${0.25 + rnd() * 0.2})`;
    g.fillRect(rnd() * 400, rnd() * 900, 60 + rnd() * 120, 80 + rnd() * 160);
  }
  const dash = (x, w, dashOn, dashOff, col) => {
    g.fillStyle = col;
    for (let y = 0; y < 1024; y += dashOn + dashOff) g.fillRect(x, y, w, dashOn);
  };
  g.fillStyle = 'rgba(230,230,225,0.92)';
  g.fillRect(10, 0, 7, 1024);
  g.fillRect(495, 0, 7, 1024);
  dash(251, 8, 200, 200, 'rgba(240,235,215,0.95)');
  dash(127, 6, 150, 250, 'rgba(235,235,230,0.85)');
  dash(381, 6, 150, 250, 'rgba(235,235,230,0.85)');
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function asphaltRoughness() {
  const c = makeCanvas(512, 1024);
  const g = c.getContext('2d');
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, 512, 1024);
  const rnd = mulberry32(17);
  for (let i = 0; i < 9000; i++) {
    const v = 210 + rnd() * 45;
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(rnd() * 512, rnd() * 1024, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let i = 0; i < 7; i++) {
    const v = 150 + rnd() * 40;
    g.fillStyle = `rgba(${v},${v},${v},0.45)`;
    g.fillRect(rnd() * 420, rnd() * 900, 60 + rnd() * 130, 70 + rnd() * 170);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}
function crosswalkTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#2b2c2e';
  g.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(91);
  for (let i = 0; i < 5000; i++) {
    const v = 36 + rnd() * 30;
    g.fillStyle = `rgba(${v},${v},${v + 2},0.5)`;
    g.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  const band = 100, inset = 108;
  g.fillStyle = 'rgba(236,236,228,0.92)';
  for (let y = 4; y < band; y += 34) {
    g.fillRect(inset, y, 512 - inset * 2, 17);
    g.fillRect(inset, 512 - band + y, 512 - inset * 2, 17);
  }
  for (let x = 4; x < band; x += 34) {
    g.fillRect(x, inset, 17, 512 - inset * 2);
    g.fillRect(512 - band + x, inset, 17, 512 - inset * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function concreteTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#9a978f';
  g.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(13);
  for (let i = 0; i < 8000; i++) {
    const v = 130 + rnd() * 60;
    g.fillStyle = `rgba(${v},${v - 3},${v - 10},0.35)`;
    g.fillRect(rnd() * 512, rnd() * 512, 2, 2);
  }
  g.strokeStyle = 'rgba(70,68,64,0.7)';
  g.lineWidth = 3;
  for (let i = 0; i <= 2; i++) {
    g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, 512); g.stroke();
    g.beginPath(); g.moveTo(0, i * 256); g.lineTo(512, i * 256); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
/** historic setts (cobbles) — Querétaro's centre is paved, not asphalted */
function cobbleTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#6d675e';
  g.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(41);
  const rows = 12, cols = 8, cw = 512 / cols, ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const v = 96 + rnd() * 52;
      g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      g.fillRect(col * cw + off + 1.5, r * ch + 1.5, cw - 3, ch - 3);
      g.fillStyle = `rgba(255,255,255,${0.04 + rnd() * 0.05})`;
      g.fillRect(col * cw + off + 2, r * ch + 2, cw - 4, ch * 0.3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
/** warm stone paving for plazas and the historic centre */
function plazaTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#b6a68c';
  g.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(23);
  const n = 4, s = 512 / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 168 + rnd() * 34;
      g.fillStyle = `rgb(${v},${v - 12},${v - 30})`;
      g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
  }
  for (let i = 0; i < 6000; i++) {
    const v = rnd() * 40 - 20;
    g.fillStyle = `rgba(${128 + v},${120 + v},${104 + v},0.12)`;
    g.fillRect(rnd() * 512, rnd() * 512, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function grassTexture() {
  const c = makeCanvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#4a6b35';
  g.fillRect(0, 0, 512, 512);
  const rnd = mulberry32(29);
  for (let i = 0; i < 22000; i++) {
    const x = rnd() * 512, y = rnd() * 512;
    const gr = 80 + rnd() * 70;
    g.fillStyle = `rgba(${40 + rnd() * 40},${gr},${30 + rnd() * 30},0.5)`;
    g.fillRect(x, y, 1 + rnd() * 2, 2 + rnd() * 3);
  }
  for (let i = 0; i < 10; i++) {
    g.fillStyle = `rgba(105,88,60,${0.12 + rnd() * 0.15})`;
    g.beginPath();
    g.ellipse(rnd() * 512, rnd() * 512, 20 + rnd() * 60, 15 + rnd() * 45, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Facade tiles. Kinds 1-5 are drawn into a 1024^2 canvas representing
 * 12 m x 13.6 m (3 window bays x 4 floors of 3.4 m); the wall base is the
 * matching ambientCG photo (concrete / brick / plaster) tiled at true
 * world scale, with windows, weathering and opening states painted over
 * it. Brick courses / plaster are drawn procedurally when the photo set
 * is missing. A normal and a roughness canvas are baked alongside (photo
 * relief under the windows, bevelled frames, smooth glass) and an
 * emissive canvas carries only the lit windows. Kind 0 uses the complete
 * Facade006 photo facade when loaded (24 m x 27.2 m tile: 14 panes x
 * 8 floors) with a generated night-emissive grid, else a drawn curtain wall.
 * 0 glass office, 1 concrete, 2 brick, 3 industrial panel,
 * 4 historic stucco, 5 warehouse
 */
export function facadeTextures(kind, P) {
  const S = 1024;
  const rnd = mulberry32(kind * 131 + 7);
  const walls = (P && P.walls) || {};
  const imgOf = (set) => (set && set.map && set.map.image) || null;
  const nImgOf = (set) => (set && set.normalMap && set.normalMap.image) || null;
  const rImgOf = (set) => (set && set.roughnessMap && set.roughnessMap.image) || null;
  const mk = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  // ---- kind 0 with the photo facade: map/normal/rough/metal straight from
  // ambientCG, emissive generated to match its measured 14x8 pane grid
  // (pane pitch 1024/14 x 1024/8, glass inset from the frame lines).
  if (kind === 0 && imgOf(walls.glass)) {
    const e = makeCanvas(S, S), eg = e.getContext('2d');
    eg.fillStyle = '#000'; eg.fillRect(0, 0, S, S);
    const er = mulberry32(99);
    const px = S / 14, py = S / 8;
    for (let rI = 0; rI < 8; rI++) {
      for (let cI = 0; cI < 14; cI++) {
        if (er() > 0.42) continue;
        const x = 5 + cI * px, y = 16 + rI * py, w = px - 10, h = py - 32;
        const grd = eg.createLinearGradient(x, y, x, y + h);
        if (er() < 0.82) {
          grd.addColorStop(0, 'rgba(255,216,154,0.95)');
          grd.addColorStop(1, 'rgba(230,168,90,0.9)');
        } else {
          grd.addColorStop(0, 'rgba(208,230,255,0.9)');
          grd.addColorStop(1, 'rgba(168,198,232,0.85)');
        }
        eg.fillStyle = grd; eg.fillRect(x, y, w, h);
        if (er() < 0.35) {           // blinds drawn halfway
          eg.fillStyle = 'rgba(18,24,32,0.8)';
          eg.fillRect(x, y + h * 0.6, w, h * 0.4);
        }
      }
    }
    return {
      map: walls.glass.map, normalMap: walls.glass.normalMap,
      roughnessMap: walls.glass.roughnessMap, metalnessMap: walls.glass.metalnessMap,
      emissiveMap: mk(e, true),
    };
  }

  const cA = makeCanvas(S, S), a = cA.getContext('2d');
  const cE = makeCanvas(S, S), e = cE.getContext('2d');
  const cN = makeCanvas(S, S), n = cN.getContext('2d');
  const cR = makeCanvas(S, S), r = cR.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);

  // ---- wall base ---------------------------------------------------------
  const photoSet = kind === 2 ? walls.brick : kind === 4 ? walls.plaster : (P && P.concrete);
  const photoImg = imgOf(photoSet);
  const photoN = nImgOf(photoSet), photoR = rImgOf(photoSet);
  // metres one photo tile covers: Brick051 is large-format (~1.5 m), the
  // concrete photo ~3 m, plaster trowel marks read at 6 m
  const photoM = kind === 2 ? 1.5 : kind === 4 ? 6 : 3;
  const tile = (g, img) => {
    if (!img) return false;
    const t = (S / 12) * photoM;
    for (let y = -t; y < S; y += t) {
      for (let x = -t; x < S; x += t) g.drawImage(img, 0, 0, img.width, img.height, x, y, t, t);
    }
    return true;
  };
  const speckle = (g, count, alpha) => {
    for (let i = 0; i < count; i++) {
      g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
      g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  };
  const blotch = (g, count, dark, light, aMax) => {
    for (let i = 0; i < count; i++) {
      const x = rnd() * S, y = rnd() * S, rad = 60 + rnd() * 220;
      const grd = g.createRadialGradient(x, y, 2, x, y, rad);
      const c = rnd() < 0.55 ? dark : light;
      grd.addColorStop(0, c.replace('A', String(0.05 + rnd() * aMax)));
      grd.addColorStop(1, c.replace('A', '0'));
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  };

  const BRICK_H = (S / 13.6) * 0.075, BRICK_W = (S / 12) * 0.24;   // px per course / brick
  if (photoImg) {
    tile(a, photoImg);
    // per-kind tint so all buildings of a kind share a family colour
    const tint = { 0: 'rgba(40,52,64,0.25)', 1: 'rgba(150,158,166,0.16)', 2: 'rgba(96,44,26,0.14)', 3: 'rgba(96,110,128,0.24)', 4: 'rgba(198,158,108,0.38)', 5: 'rgba(120,116,104,0.18)' }[kind];
    a.fillStyle = tint; a.fillRect(0, 0, S, S);
  } else if (kind === 2) {
    // procedural brick: stretcher bond, per-brick hue jitter on mortar
    a.fillStyle = '#8f8271'; a.fillRect(0, 0, S, S);
    let row = 0;
    for (let y = 0; y < S; y += BRICK_H, row++) {
      const off = (row % 2) * BRICK_W * 0.5;
      for (let x = -BRICK_W; x < S + BRICK_W; x += BRICK_W) {
        a.fillStyle = `hsl(${12 + rnd() * 14},${38 + rnd() * 16}%,${36 + rnd() * 16}%)`;
        a.fillRect(x + off + 1, y + 1, BRICK_W - 2, BRICK_H - 2);
      }
    }
  } else if (kind === 4) {
    a.fillStyle = '#c9a678'; a.fillRect(0, 0, S, S);
    blotch(a, 30, 'rgba(120,92,58,A)', 'rgba(232,208,170,A)', 0.16);
    speckle(a, 9000, 0.06);
    a.strokeStyle = 'rgba(84,62,40,0.3)'; a.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {                     // hairline cracks
      let x = rnd() * S, y = rnd() * S * 0.4;
      a.beginPath(); a.moveTo(x, y);
      for (let sLine = 0; sLine < 9; sLine++) { x += (rnd() - 0.5) * 26; y += 14 + rnd() * 30; a.lineTo(x, y); }
      a.stroke();
    }
  } else {
    const base = { 0: '#232d36', 1: '#a8aeb5', 3: '#70767e', 5: '#8f8c86' }[kind] || '#a8aeb5';
    a.fillStyle = base; a.fillRect(0, 0, S, S);
    blotch(a, 22, 'rgba(40,42,46,A)', 'rgba(226,230,234,A)', 0.12);
    speckle(a, 8000, 0.07);
    if (kind === 3) {                                  // industrial panels + rust
      for (let x = 0; x <= S; x += S / 8) {
        a.fillStyle = 'rgba(0,0,0,0.32)'; a.fillRect(x - 1, 0, 3, S);
        a.fillStyle = 'rgba(255,255,255,0.10)'; a.fillRect(x + 2, 0, 2, S);
      }
      for (let i = 0; i < 12; i++) {
        const x = rnd() * S, len = 80 + rnd() * 320, w = 5 + rnd() * 14;
        const grd = a.createLinearGradient(0, 0, 0, len);
        grd.addColorStop(0, 'rgba(122,78,48,0.34)');
        grd.addColorStop(1, 'rgba(122,78,48,0)');
        a.fillStyle = grd; a.fillRect(x, rnd() * S * 0.3, w, len);
      }
    }
    if (kind === 5) {                                  // patched warehouse panels
      for (let i = 0; i < 10; i++) {
        a.fillStyle = `rgba(${rnd() < 0.5 ? '60,58,52' : '196,192,182'},${0.10 + rnd() * 0.12})`;
        a.fillRect(rnd() * S, rnd() * S, 90 + rnd() * 260, 70 + rnd() * 200);
      }
    }
  }

  // normal base: photo relief, or neutral + drawn grooves
  if (!tile(n, photoN)) {
    n.fillStyle = 'rgb(128,128,255)'; n.fillRect(0, 0, S, S);
    n.fillStyle = 'rgba(94,94,255,0.8)';
    if (kind === 2) {
      let row = 0;
      for (let y = 0; y < S; y += BRICK_H, row++) {
        n.fillRect(0, y, S, 1.4);
        const off = (row % 2) * BRICK_W * 0.5;
        for (let x = -BRICK_W; x < S; x += BRICK_W) n.fillRect(x + off, y, 1.4, BRICK_H);
      }
    } else if (kind !== 4) {
      const step = S / (kind === 0 ? 4 : 3);
      for (let x = 0; x <= S; x += step) n.fillRect(x - 1, 0, 2.5, S);
      for (let y = 0; y <= S; y += S / 4) n.fillRect(0, y - 1, S, 2.5);
    }
  }
  // roughness base
  if (!tile(r, photoR)) {
    const v = { 0: 110, 1: 205, 2: 215, 3: 165, 4: 225, 5: 195 }[kind] || 205;
    r.fillStyle = `rgb(${v},${v},${v})`; r.fillRect(0, 0, S, S);
  }

  // ---- windows -----------------------------------------------------------
  const cols = kind === 0 ? 4 : kind === 5 ? 2 : 3, rows = 4;
  const cw = S / cols, ch = S / rows;
  const KP = {
    0: { wx: 0.06, wy: 0.16, ww: 0.88, wh: 0.58, frame: '#4c545c', lit: 0.42 },
    1: { wx: 0.3, wy: 0.16, ww: 0.4, wh: 0.52, frame: '#6e757d', lit: 0.38 },
    2: { wx: 0.31, wy: 0.16, ww: 0.38, wh: 0.62, frame: '#4a3828', lit: 0.38 },
    3: { wx: 0.09, wy: 0.2, ww: 0.82, wh: 0.4, frame: '#3f444b', lit: 0.25 },
    4: { wx: 0.32, wy: 0.14, ww: 0.36, wh: 0.6, frame: '#d8c9a8', lit: 0.42 },
    5: { wx: 0.13, wy: 0.13, ww: 0.74, wh: 0.32, frame: '#4c4f4c', lit: 0.2 },
  }[kind];
  const wins = [];
  for (let rw = 0; rw < rows; rw++) {
    for (let cl = 0; cl < cols; cl++) {
      const x0 = cl * cw, y0 = rw * ch;
      if (kind === 0) {                  // curtain wall: spandrel band per floor
        a.fillStyle = '#39434c'; a.fillRect(x0, y0 + ch * 0.76, cw, ch * 0.24);
        a.fillStyle = 'rgba(255,255,255,0.14)'; a.fillRect(x0, y0 + ch * 0.76, cw, 3);
      }
      if (kind === 4 && cl === 0) {      // string course between floors
        a.fillStyle = 'rgba(232,214,180,0.55)'; a.fillRect(0, y0, S, 7);
        a.fillStyle = 'rgba(70,50,30,0.35)'; a.fillRect(0, y0 + 7, S, 4);
      }
      if (kind === 1 && cl === 0) {      // concrete panel joints + formwork ties
        a.fillStyle = 'rgba(0,0,0,0.20)'; a.fillRect(0, y0, S, 3);
        a.fillStyle = 'rgba(0,0,0,0.14)';
        for (let tx = 40; tx < S; tx += 128) { a.beginPath(); a.ellipse(tx, y0 + ch * 0.55, 3, 3, 0, 0, Math.PI * 2); a.fill(); }
      }
      const wx = x0 + cw * KP.wx, wy = y0 + ch * KP.wy, ww = cw * KP.ww, wh = ch * KP.wh;
      const roll = rnd();
      const state = roll < KP.lit ? 'lit' : roll < KP.lit + 0.12 ? 'blinds' : roll < KP.lit + 0.2 ? 'curtain' : (rnd() < 0.06 ? 'open' : 'dark');
      const glow = (kind === 3 || kind === 5) ? ['#dff0ff', '#cfe4ff', '#e8f2ff'] : ['#ffd9a0', '#ffc47e', '#ffe3b0'];
      wins.push({ wx, wy, ww, wh, state, glow: glow[(rnd() * glow.length) | 0], ga: 0.45 + rnd() * 0.55 });

      // lintel / sill shadows on the wall
      if (kind === 2 || kind === 4) {
        a.fillStyle = kind === 4 ? '#dccdaa' : '#b3a58d';
        a.fillRect(wx - 9, wy - 13, ww + 18, 11);                       // stone lintel
        a.fillStyle = 'rgba(0,0,0,0.28)'; a.fillRect(wx - 9, wy - 2, ww + 18, 3);
      }
      const sg = a.createLinearGradient(0, wy + wh + 4, 0, wy + wh + 34);
      sg.addColorStop(0, 'rgba(0,0,0,0.22)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
      a.fillStyle = sg; a.fillRect(wx - 4, wy + wh + 4, ww + 8, 30);
      if (kind === 2) {
        a.fillStyle = kind === 4 ? '#dccdaa' : '#b3a58d';
        a.fillRect(wx - 6, wy + wh + 3, ww + 12, 7);
      }
      // frame + glass
      const fw = kind === 4 ? 8 : 5;
      a.fillStyle = KP.frame; a.fillRect(wx - fw, wy - fw, ww + fw * 2, wh + fw * 2);
      const gg = a.createLinearGradient(wx, wy, wx + ww * 0.35, wy + wh);
      if (state === 'lit') { gg.addColorStop(0, '#4d4030'); gg.addColorStop(1, '#181310'); }
      else if (state === 'open') { gg.addColorStop(0, '#0a0d10'); gg.addColorStop(1, '#05070a'); }
      else if (kind === 0) { gg.addColorStop(0, '#3d5a73'); gg.addColorStop(0.55, '#22384c'); gg.addColorStop(1, '#10161d'); }
      else { gg.addColorStop(0, '#33465a'); gg.addColorStop(0.55, '#1c2836'); gg.addColorStop(1, '#0c1118'); }
      a.fillStyle = gg; a.fillRect(wx, wy, ww, wh);
      if (state !== 'open') {
        // sky reflection streak + side sheen (fainter on lit glass)
        a.fillStyle = state === 'lit' ? 'rgba(190,215,240,0.07)' : 'rgba(190,215,240,0.13)';
        a.beginPath();
        a.moveTo(wx + ww * 0.12, wy + wh); a.lineTo(wx + ww * 0.42, wy);
        a.lineTo(wx + ww * 0.58, wy); a.lineTo(wx + ww * 0.28, wy + wh);
        a.closePath(); a.fill();
        if (state !== 'lit') { a.fillStyle = 'rgba(180,205,230,0.10)'; a.fillRect(wx + ww * 0.08, wy, ww * 0.1, wh); }
      }
      if (state === 'open') {           // swung casement edge
        a.fillStyle = 'rgba(200,215,230,0.35)';
        a.fillRect(wx + ww * 0.55, wy, 3, wh);
      }
      if (state === 'blinds') {
        a.fillStyle = 'rgba(214,220,226,0.5)';
        for (let y = wy + 4; y < wy + wh; y += 8) a.fillRect(wx + 2, y, ww - 4, 3);
        a.fillStyle = 'rgba(10,12,16,0.35)'; a.fillRect(wx, wy + wh * 0.55, ww, wh * 0.45);
      }
      if (state === 'curtain') {
        a.fillStyle = 'rgba(46,36,28,0.85)';
        a.fillRect(wx, wy, ww * 0.24, wh); a.fillRect(wx + ww * 0.76, wy, ww * 0.24, wh);
        a.fillStyle = 'rgba(230,220,200,0.12)'; a.fillRect(wx + ww * 0.44, wy, ww * 0.12, wh);
      }
      if (kind === 3 || kind === 5) {    // ribbon divided into industrial lights
        a.fillStyle = KP.frame;
        const bars = kind === 3 ? 2 : 3;
        for (let bI = 1; bI <= bars; bI++) a.fillRect(wx + (ww * bI) / (bars + 1) - 2, wy, 4, wh);
        a.fillRect(wx, wy + wh * 0.48, ww, 4);
      }
      if (kind === 0) {                  // centre mullion
        a.fillStyle = KP.frame; a.fillRect(wx + ww * 0.49, wy, ww * 0.02 + 2, wh);
      }
      if (kind === 4) {
        if (rnd() < 0.4) {               // painted timber shutters
          const sc = ['#4f6b5e', '#7a4a34', '#5d6a7a', '#8a5a3c'][(rnd() * 4) | 0];
          const sw = ww * 0.4;
          for (const sx of [wx - sw - 4, wx + ww + 4]) {
            a.fillStyle = sc; a.fillRect(sx, wy - 2, sw, wh + 4);
            a.fillStyle = 'rgba(0,0,0,0.3)';
            for (let sy = wy + 6; sy < wy + wh; sy += 9) a.fillRect(sx + 2, sy, sw - 4, 2.5);
          }
        }
        if (rnd() < 0.55) {              // Juliet balcony railing
          const ry = wy + wh * 0.52;
          a.fillStyle = 'rgba(12,10,8,0.5)'; a.fillRect(wx, ry, ww, wh * 0.48);
          a.fillStyle = '#26262a';
          for (let bx = wx + 3; bx < wx + ww; bx += 10) a.fillRect(bx, ry, 3, wh * 0.48);
          a.fillRect(wx - 3, ry - 3, ww + 6, 5);
          a.fillStyle = '#8a6a4c'; a.fillRect(wx - 7, wy + wh + 9, ww + 14, 7);
          a.fillStyle = 'rgba(0,0,0,0.3)'; a.fillRect(wx - 7, wy + wh + 16, ww + 14, 5);
        }
      }
      if (kind === 1 && rnd() < 0.18) {  // window AC unit under the sill
        const aw = ww * 0.55, ax = wx + (ww - aw) / 2, ay = wy + wh + 12;
        a.fillStyle = 'rgba(0,0,0,0.25)'; a.fillRect(ax, ay + 26, aw, 6);
        a.fillStyle = '#9aa0a6'; a.fillRect(ax, ay, aw, 27);
        a.fillStyle = '#3c4147'; a.beginPath(); a.ellipse(ax + aw / 2, ay + 13, 9, 9, 0, 0, Math.PI * 2); a.fill();
        a.fillStyle = 'rgba(255,255,255,0.35)'; a.fillRect(ax + 3, ay + 2, aw - 6, 3);
      }
      if (kind === 3 && rnd() < 0.25) {  // louvre vent under ribbon
        const vx = wx + ww * 0.3, vy = wy + wh + 12;
        a.fillStyle = '#454b52'; a.fillRect(vx, vy, ww * 0.4, 24);
        a.fillStyle = 'rgba(0,0,0,0.5)';
        for (let ly = vy + 3; ly < vy + 22; ly += 6) a.fillRect(vx + 3, ly, ww * 0.4 - 6, 2.5);
      }
      if (kind === 5 && rnd() < 0.2) {   // exhaust fan disc beside the ribbon
        const fx = x0 + cw * 0.82, fy = y0 + ch * 0.62;
        a.fillStyle = '#5d5f5c'; a.beginPath(); a.ellipse(fx, fy, 21, 21, 0, 0, Math.PI * 2); a.fill();
        a.strokeStyle = '#2e2f2e'; a.lineWidth = 4;
        a.beginPath(); a.ellipse(fx, fy, 15, 15, 0, 0, Math.PI * 2); a.stroke();
        a.fillStyle = '#33352f'; a.fillRect(fx - 13, fy - 2, 26, 4); a.fillRect(fx - 2, fy - 13, 4, 26);
      }
    }
    if (kind === 1) {
      // column joints once per row
      a.fillStyle = 'rgba(0,0,0,0.16)';
      for (let clB = 0; clB <= cols; clB++) a.fillRect(clB * cw - 1, rw * ch, 3, ch);
    }
  }
  // ---- normal + roughness window pass ------------------------------------
  for (const wn of wins) {
    const { wx, wy, ww, wh } = wn;
    const fw = kind === 4 ? 8 : 5;
    n.fillStyle = 'rgb(128,128,255)'; n.fillRect(wx, wy, ww, wh);
    n.fillStyle = 'rgb(172,172,255)'; n.fillRect(wx - fw, wy - fw, ww + fw * 2, 4);       // top bevel light
    n.fillStyle = 'rgb(150,150,255)'; n.fillRect(wx - fw, wy - fw, 4, wh + fw * 2);       // left
    n.fillStyle = 'rgb(86,86,255)'; n.fillRect(wx - fw, wy + wh + fw - 4, ww + fw * 2, 4); // bottom shade
    n.fillStyle = 'rgb(104,104,255)'; n.fillRect(wx + ww + fw - 4, wy - fw, 4, wh + fw * 2);
    if (kind === 2) { n.fillStyle = 'rgb(154,154,255)'; n.fillRect(wx - 6, wy + wh + 3, ww + 12, 5); }
    r.fillStyle = 'rgb(150,150,150)'; r.fillRect(wx - fw, wy - fw, ww + fw * 2, wh + fw * 2);
    r.fillStyle = 'rgb(58,58,58)'; r.fillRect(wx, wy, ww, wh);
  }
  if (kind === 0) {   // curtain-wall mullion relief in the normal map
    n.fillStyle = 'rgba(96,96,255,0.9)';
    for (let clB = 0; clB <= cols; clB++) n.fillRect(clB * cw - 2, 0, 4, S);
    for (let rwB = 0; rwB <= rows; rwB++) n.fillRect(0, rwB * ch - 2, S, 4);
  }

  // ---- emissive pass ------------------------------------------------------
  for (const wn of wins) {
    const { wx, wy, ww, wh } = wn;
    if (wn.state === 'lit' || wn.state === 'blinds') {
      const grd = e.createLinearGradient(wx, wy, wx, wy + wh);
      grd.addColorStop(0, wn.glow);
      grd.addColorStop(1, wn.glow);
      e.globalAlpha = wn.state === 'lit' ? wn.ga : wn.ga * 0.45;
      e.fillStyle = grd; e.fillRect(wx, wy, ww, wh);
      e.globalAlpha = 1;
      if (wn.state === 'blinds') {
        e.fillStyle = '#000';
        for (let y = wy + 4; y < wy + wh; y += 8) e.fillRect(wx, y, ww, 3);
      }
    }
  }

  // ---- weathering over everything ----------------------------------------
  for (const wn of wins) {           // drip streaks below sills
    if (rnd() > 0.3) continue;
    const len = 40 + rnd() * 80;
    const sy = wn.wy + wn.wh + 10;
    const grd = a.createLinearGradient(0, sy, 0, sy + len);
    grd.addColorStop(0, 'rgba(30,28,24,0.16)');
    grd.addColorStop(1, 'rgba(30,28,24,0)');
    a.fillStyle = grd;
    a.fillRect(wn.wx + wn.ww * 0.2, sy, wn.ww * 0.55, len);
  }
  blotch(a, 14, 'rgba(36,34,30,A)', 'rgba(232,230,224,A)', 0.08);
  speckle(a, 3000, 0.05);
  for (let i = 0; i < 6; i++) {      // faint vertical grime runs
    const x = rnd() * S, w = 24 + rnd() * 40;
    const grd = a.createLinearGradient(x, 0, x + w, 0);
    grd.addColorStop(0, 'rgba(40,38,34,0)');
    grd.addColorStop(0.5, 'rgba(40,38,34,0.045)');
    grd.addColorStop(1, 'rgba(40,38,34,0)');
    a.fillStyle = grd; a.fillRect(x, 0, w, S);
  }

  return { map: mk(cA, true), emissiveMap: mk(cE, true), normalMap: mk(cN, false), roughnessMap: mk(cR, false) };
}

function terracottaTexture() {
  const S = 512;
  const c = makeCanvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(777);
  g.fillStyle = '#7e3f2c'; g.fillRect(0, 0, S, S);
  const rowH = 36, tileW = 46;
  let row = 0;
  for (let y = 0; y < S; y += rowH, row++) {
    const off = (row % 2) * tileW * 0.5;
    for (let x = -tileW; x < S + tileW; x += tileW) {
      const grd = g.createLinearGradient(x + off, y, x + off + tileW, y);
      const l = 34 + rnd() * 12;
      grd.addColorStop(0, `hsl(${11 + rnd() * 9},42%,${l - 9}%)`);
      grd.addColorStop(0.5, `hsl(${11 + rnd() * 9},44%,${l}%)`);
      grd.addColorStop(1, `hsl(${11 + rnd() * 9},42%,${l - 10}%)`);
      g.fillStyle = grd;
      g.fillRect(x + off + 1, y + 1, tileW - 2, rowH - 2);
    }
    g.fillStyle = 'rgba(42,16,10,0.4)'; g.fillRect(0, y + rowH - 3, S, 3);
  }
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(30,12,8,0.10)' : 'rgba(255,214,190,0.08)';
    g.fillRect(rnd() * S, rnd() * S, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.repeat.set(10, 6);
  return tex;
}

function radialTexture(inner, outer) {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.colliders = [];        // {min:[x,y,z], max:[x,y,z]}
    this.colliderHash = new Map();
    this.colliderCell = 32;
    this._qstamp = 0;
    this.lamps = [];            // [x,z]
    this.buildings = [];        // block centres (minimap / layout dump)
    this.roadsX = [];           // vertical grid streets (const x)
    this.roadsZ = [];           // horizontal grid streets (const z)
    this.ringX = [-RING, RING];
    this.ringZ = [-RING, RING];
    this.ringRadius = RING;
    this.outerRingRadius = OUTER_RING;
    this.cityRadius = CITY_R;
    this.parkBlocks = new Set();
    this.plazaBlocks = new Set();
    this.plazaList = PLAZAS.map((p) => ({ ...p }));   // landmark plazas
    this.lots = [];             // per-lot footprints for tools/gen-city.mjs
    this.nightMats = [];
    this.facadeMats = [];
    this.chunkMap = new Map();
    this.chunkList = [];
    this.coreFallback = null;
    this.glassMats = [];
    this.lightPools = null;
    this.timeOfDay = 10.5;
    this.pbr = null;            // photo PBR sets (loadCityTextures), optional
    this.aqueduct = AQUEDUCT;
    this.parkRect = PARK;
    this.historicRect = HIST;
    this.industrialRect = IND;
    this.diagonals = DIAGS;

    // distant fog hides the world edge as the far plane kicks in
    scene.fog = new THREE.Fog(0xaab4c0, 1200, 2350);
    this.fogDay = new THREE.Color(0xbcc6d0);
    this.fogNight = new THREE.Color(0x0e1119);

    for (let k = -GRID_K; k <= GRID_K; k++) this.roadsX.push(k * GRID_S);
    for (let k = -GRID_K; k <= GRID_K; k++) this.roadsZ.push(k * GRID_S);
    // NOTE: build() runs explicitly in boot() (behind the loading UI).
  }

  /** photo PBR sets from src/textures.js — call before build() */
  setCityTextures(tex) { this.pbr = tex || null; }

  allRoadX() { return [...this.roadsX, ...this.ringX]; }
  allRoadZ() { return [...this.roadsZ, ...this.ringZ]; }

  // ---------- O(1) world queries ----------
  /** signed distance to the nearest road edge (<= 0 → standing on asphalt) */
  roadEdgeDist(x, z) {
    // inside Parque Central the grid is interrupted — only the Paseo drive runs in
    if (inRect(x, z, PARK)) {
      const s = diagDist(x, z, DIAGS[0]);
      return s === null ? 1e6 : s - DIAGS[0].half;
    }
    const kx = Math.round(x / GRID_S), kz = Math.round(z / GRID_S);
    let d = Math.min(
      Math.abs(x - kx * GRID_S) - roadClassHalf(kx),
      Math.abs(z - kz * GRID_S) - roadClassHalf(kz),
    );
    // square ring roads: the set max(|x|,|z|) = R
    const m = Math.max(Math.abs(x), Math.abs(z));
    d = Math.min(d, Math.abs(m - RING) - HALF_RING_IN, Math.abs(m - OUTER_RING) - HALF_RING_OUT);
    for (let i = 0; i < DIAGS.length; i++) {
      const s = diagDist(x, z, DIAGS[i]);
      if (s !== null) d = Math.min(d, s - DIAGS[i].half);
    }
    return d;
  }

  _inPlaza(x, z, pad = 0) {
    const p = MAIN_PLAZA;
    if (Math.abs(x - p.x) < p.w / 2 + pad && Math.abs(z - p.z) < p.d / 2 + pad) return true;
    for (const q of PLAZAS) {
      const dx = x - q.x, dz = z - q.z;
      if (dx * dx + dz * dz < (q.r + pad) * (q.r + pad)) return true;
    }
    for (const g of GLORIETAS) {
      const dx = x - g.x, dz = z - g.z;
      if (dx * dx + dz * dz < (g.r + pad) * (g.r + pad)) return true;
    }
    return false;
  }

  /** true when (x,z) sits on a road deck/embankment (so the river bed is suppressed) */
  _onDeck(x, z) { return this.roadEdgeDist(x, z) <= SW + 1.5; }

  /** ground height in metres (matches visuals exactly) — O(1) */
  heightAt(x, z) {
    let y = 0;
    // castle hill inside Parque Central
    if (inRect(x, z, PARK)) {
      const dx = x - HILL.x, dz = z - HILL.z;
      y += HILL.h * Math.exp(-(dx * dx + dz * dz) / (2 * HILL.s * HILL.s));
      // the lake bed
      const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
      if (dl < LAKE.r) y -= 1.3 * (1 - (dl / LAKE.r) ** 2);
    }
    // river channel — roads act as bridges/embankments over it
    const dr = riverDist(x, z);
    if (dr < RIVER_HALF + 18 && !this._onDeck(x, z)) {
      const t = THREE.MathUtils.clamp((dr - RIVER_HALF * 0.5) / (RIVER_HALF * 0.5 + 18), 0, 1);
      y += RIVER_Y * (1 - t * t * (3 - 2 * t));
    }
    // mountains ring the basin (as in the Valley of Mexico)
    const r = Math.hypot(x, z);
    if (r > CITY_R) {
      const m = Math.max(0, (r - CITY_R - 120) / 400);
      y += m * m * 26;
    }
    return y;
  }

  /** driving surface type — O(1) */
  surfaceAt(x, z) {
    const r = Math.hypot(x, z);
    if (r > CITY_R + 40) return 'grass';
    const inHist = inRect(x, z, HIST);
    const d = this.roadEdgeDist(x, z);
    if (d <= 0) return inHist ? 'cobble' : 'asphalt';
    if (d <= SW) return 'sidewalk';
    if (riverDist(x, z) < RIVER_HALF + 6) return 'water';
    if (inRect(x, z, PARK)) {
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) return 'water';
      return 'grass';
    }
    if (this._inPlaza(x, z)) return 'plaza';
    if (Math.abs(x) < CORE_R && Math.abs(z) < CORE_R) return 'plaza';  // downtown is paved
    if (inHist) return 'cobble';          // the historic centre is paved, not grassed
    return 'grass';
  }

  /** nearest road-snapped position (respawn / traffic) — O(1) */
  nearestRoad(x, z) {
    // diagonal avenues first (they are the widest)
    let best = null;
    for (const d of DIAGS) {
      const px = x - d.x0, pz = z - d.z0;
      const t = THREE.MathUtils.clamp(px * d.dx + pz * d.dz, d.from, d.to);
      const qx = d.x0 + d.dx * t, qz = d.z0 + d.dz * t;
      const dist = Math.hypot(x - qx, z - qz);
      if (!best || dist < best.dist) {
        best = { x: qx, z: qz, vertical: false, dist, dir: [d.dx, d.dz] };
      }
    }
    const kx = Math.round(x / GRID_S), kz = Math.round(z / GRID_S);
    const rx = kx * GRID_S, rz = kz * GRID_S;
    const dxr = Math.abs(x - rx), dzr = Math.abs(z - rz);
    if (dxr < best.dist) best = { x: rx, z, vertical: true, dist: dxr, dir: [0, 1] };
    if (dzr < best.dist) best = { x, z: rz, vertical: false, dist: dzr, dir: [1, 0] };
    // ring roads
    const m = Math.max(Math.abs(x), Math.abs(z));
    for (const [R, half] of [[RING, HALF_RING_IN], [OUTER_RING, HALF_RING_OUT]]) {
      const dr = Math.abs(m - R);
      if (dr - half < best.dist) {
        const px = THREE.MathUtils.clamp(x, -R, R), pz = THREE.MathUtils.clamp(z, -R, R);
        const onX = Math.abs(Math.abs(x) - R) < Math.abs(Math.abs(z) - R);
        best = onX
          ? { x: Math.sign(x || 1) * R, z: pz, vertical: true, dist: dr, dir: [0, 1] }
          : { x: px, z: Math.sign(z || 1) * R, vertical: false, dist: dr, dir: [1, 0] };
      }
    }
    return best;
  }

  /** which district a point is in — shown in the HUD */
  districtAt(x, z) {
    const r = Math.hypot(x, z);
    if (r > CITY_R + 200) return 'AFUERAS';
    if (inRect(x, z, PARK)) return 'PARQUE CENTRAL';
    if (inRect(x, z, HIST)) return 'CENTRO HISTÓRICO';
    if (inRect(x, z, IND)) return 'ZONA INDUSTRIAL';
    if (Math.hypot(x - SUBCENTER.x, z - SUBCENTER.z) < SUBCENTER.r) return 'DISTRITO FINANCIERO';
    for (const d of DIAGS) {
      const s = diagDist(x, z, d);
      if (s !== null && s < 90) return d.name;
    }
    if (this._inPlaza(x, z)) return 'PLAZA';
    if (riverDist(x, z) < RIVER_HALF + 90) return 'RIVERA DEL RÍO';
    if (Math.abs(Math.max(Math.abs(x), Math.abs(z)) - RING) < 70) return 'RING BOULEVARD';
    if (Math.abs(Math.max(Math.abs(x), Math.abs(z)) - OUTER_RING) < 80) return 'ANILLO PERIFÉRICO';
    if (r < 640) return 'DOWNTOWN';
    if (r < 1500) return 'COLONIAS CENTRO';
    if (r < OUTER_RING) return 'RESIDENCIAL';
    return 'SUBURBIOS';
  }

  /** plain-data description of the city plan (minimap + map renderer) */
  mapFeatures() {
    const river = [];
    for (let x = -CITY_R; x <= CITY_R; x += 120) river.push([x, riverZ(x)]);
    return {
      cityR: CITY_R,
      rings: [RING, OUTER_RING],
      river,
      riverHalf: RIVER_HALF,
      park: PARK,
      lake: LAKE,
      hill: HILL,
      historic: HIST,
      industrial: IND,
      subcenter: SUBCENTER,
      mainPlaza: MAIN_PLAZA,
      plazas: PLAZAS,
      glorietas: GLORIETAS,
      diagonals: DIAGS.map((d) => ({ ...d })),
      aqueduct: AQUEDUCT,
      coreR: CORE_R,
    };
  }

  build() {
    const rnd = mulberry32(1337);
    this._mats(rnd);
    this.buildGround();
    this.buildRoads();
    this.buildRiver();
    this.buildBlocks(rnd);
    this.buildPark(rnd);
    this.buildLandmarks(rnd);
    this.buildStreetlights();
    this.buildTrees(rnd);
  }

  _mats() {
    const P = this.pbr || {};
    const roadTex = P.road;
    const concTex = P.concrete;
    const grassTexSet = P.grass;
    this.m = {
      road: new THREE.MeshStandardMaterial({
        // real aggregate (photo) with the lane markings composited on top
        map: roadTex ? roadTex.map : asphaltTexture(),
        normalMap: roadTex ? roadTex.normalMap : null,
        roughnessMap: roadTex ? roadTex.roughnessMap : asphaltRoughness(),
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 1.0, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: -2,
      }),
      cobble: new THREE.MeshStandardMaterial({
        // setts ~0.45 m across an 8.4 m street / 6 m along it
        map: (() => { const t = bakeCobbleTexture(P.concrete ? P.concrete.map.image : null); t.repeat.set(2, 1.5); return t; })(),
        roughness: 0.95, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: -2,
      }),
      walk: new THREE.MeshStandardMaterial({
        // sidewalk ribbon: u spans the 1.8 m strip, v runs along at 8 m per unit
        map: concTex ? (() => {
          const t = concTex.map; t.repeat.set(1, 8 / (SW * 2)); return t;
        })() : concreteTexture(),
        normalMap: concTex ? concTex.normalMap : null,
        roughnessMap: concTex ? concTex.roughnessMap : null,
        roughness: 0.9, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: -2,
      }),
      plaza: new THREE.MeshStandardMaterial({
        map: plazaTexture(), roughness: 0.88, metalness: 0.02,
        polygonOffset: true, polygonOffsetFactor: -2,
      }),
      grass: new THREE.MeshStandardMaterial({
        map: grassTexSet ? grassTexSet.photo : null,
        color: grassTexSet ? 0x9fb98a : 0x4f7a3c, roughness: 0.97,
      }),
      parkGrass: new THREE.MeshStandardMaterial({
        map: grassTexSet ? grassTexSet.photo : null,
        color: grassTexSet ? 0x93ae7e : 0x4a7a38, roughness: 0.97,
      }),
      stone: new THREE.MeshStandardMaterial({ color: 0xc3ad8d, roughness: 0.92 }),
      stoneDark: new THREE.MeshStandardMaterial({ color: 0x8d7a63, roughness: 0.95 }),
      wall: new THREE.MeshStandardMaterial({ color: 0xb9a88e, roughness: 0.9 }),
      terracotta: new THREE.MeshStandardMaterial({ map: terracottaTexture(), roughness: 0.92 }),
      trim: (() => {
        // cornice slabs get the concrete photo when there is one (cloned so
        // the sidewalk repeat does not leak onto roofs)
        if (concTex && concTex.map && typeof concTex.map.clone === 'function') {
          const m = concTex.map.clone(); m.repeat.set(1, 1); m.needsUpdate = true;
          const nn = concTex.normalMap && typeof concTex.normalMap.clone === 'function' ? concTex.normalMap.clone() : null;
          if (nn) { nn.repeat.set(1, 1); nn.needsUpdate = true; }
          const rr = concTex.roughnessMap && typeof concTex.roughnessMap.clone === 'function' ? concTex.roughnessMap.clone() : null;
          if (rr) { rr.repeat.set(1, 1); rr.needsUpdate = true; }
          return new THREE.MeshStandardMaterial({ map: m, normalMap: nn, roughnessMap: rr, color: 0xcfc8ba, roughness: 0.92 });
        }
        return new THREE.MeshStandardMaterial({ color: 0xb0a696, roughness: 0.9 });
      })(),
      plinth: new THREE.MeshStandardMaterial({ color: 0x5b544c, roughness: 0.95 }),
      roofGrey: new THREE.MeshStandardMaterial({ color: 0x6f7276, roughness: 0.9 }),
      darkRoof: new THREE.MeshStandardMaterial({ color: 0x4c4a48, roughness: 0.9 }),
      dome: new THREE.MeshStandardMaterial({ color: 0x7a6a58, roughness: 0.6, metalness: 0.15 }),
      bronze: new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.45, metalness: 0.75 }),
      water: new THREE.MeshStandardMaterial({
        color: 0x1d3b42, roughness: 0.1, metalness: 0.45, envMapIntensity: 1.6,
      }),
      lake: new THREE.MeshStandardMaterial({
        color: 0x22505c, roughness: 0.08, metalness: 0.4, envMapIntensity: 1.4,
      }),
    };
  }

  // ---------- ground: adaptive grid so the river channel is actually carved ----------
  buildGround() {
    const OUT = WORLD_R * 1.25;
    const axis = (fine, coarse, R) => {
      const arr = [];
      for (let v = -OUT; v < -R; v += coarse) arr.push(v);
      for (let v = -R; v <= R; v += fine) arr.push(v);
      for (let v = R + coarse * 0.5; v <= OUT; v += coarse) arr.push(v);
      return arr;
    };
    // the river runs E-W: fine sampling across z (the carve), coarser along x
    const xs = axis(60, 170, CITY_R + 260);
    const zs = axis(22, 170, CITY_R + 260);
    const nx = xs.length, nz = zs.length;
    const pos = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    const idx = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = xs[i], z = zs[j];
        pos[k * 3] = x; pos[k * 3 + 1] = this.heightAt(x, z) - 0.03; pos[k * 3 + 2] = z;
        uv[k * 2] = x / 17; uv[k * 2 + 1] = z / 17;
      }
    }
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        // drop the quads in the middle of the river bed (water sits there instead)
        const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
        if (riverDist(cx, cz) < RIVER_HALF * 0.62 && !this._onDeck(cx, cz)) continue;
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const G = this.pbr && this.pbr.grass;
    let groundMat;
    if (G) {
      G.map.repeat.set(G.macroRepeat, G.macroRepeat);
      groundMat = new THREE.MeshStandardMaterial({
        map: G.map,
        normalMap: G.normalMap,
        roughnessMap: G.roughnessMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.97, metalness: 0,
      });
    } else {
      const grassTex = grassTexture();
      grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
      grassTex.repeat.set(1, 1);
      groundMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.96, metalness: 0 });
    }
    const ground = new THREE.Mesh(g, groundMat);
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.groundMesh = ground;
  }

  // ---------- roads ----------
  /** ribbon along an arbitrary direction, with optional park gap.
   *  NOTE: lateral unit is (dirz,-dirx) — the other handedness makes every
   *  east-west street face DOWN and vanish (bug in the first city build). */
  _ribbon(out, walkOut, cx, cz, dirx, dirz, from, to, half, opts = {}) {
    const stride = opts.stride || 8;
    const length = to - from;
    if (length <= 0.5) return;
    const segs = Math.max(1, Math.round(length / stride));
    const nx = dirz, nz = -dirx;             // lateral unit (upward normals)
    const mk = (offset, width, liftFn, yBase = 0.012) => {
      const g = new THREE.BufferGeometry();
      const verts = [], uvs = [], idx = [];
      for (let i = 0; i <= segs; i++) {
        const t = from + (length * i) / segs;
        for (let s = 0; s <= 1; s++) {
          const lat = offset + (s - 0.5) * width;
          const px = cx + dirx * t + nx * lat;
          const pz = cz + dirz * t + nz * lat;
          verts.push(px, liftFn(lat) + yBase, pz);
          uvs.push(s, t / 8);
        }
      }
      for (let i = 0; i < segs; i++) {
        const a = i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const crown = (lat) => {
      const t = 1 - (Math.min(half, Math.abs(lat)) / half) ** 2;
      return t * 0.05;
    };
    out.push(mk(0, half * 2, crown));
    if (opts.sidewalks !== false) {
      for (const side of [-1, 1]) {
        walkOut.push(mk(side * (half + SW / 2), SW, () => CURB_H));
      }
    }
    if (opts.median && opts.medianOut) {
      // planted centre median (Reforma) — flush enough to drive across
      opts.medianOut.push(mk(0, opts.median, () => 0.04, 0.012));
    }
  }

  buildRoads() {
    const roadGeoms = { road: [], cobble: [] };
    const walkGeoms = [];
    const medianGeoms = [];
    const interGeoms = [];
    const yUp = new THREE.Vector3(0, 1, 0);

    // grid streets: width by class, cobbles in the historic centre, gaps in the park
    const addGrid = (vertical, coord, k) => {
      const half = roadClassHalf(k);
      const dirx = vertical ? 0 : 1, dirz = vertical ? 1 : 0;
      const cx = vertical ? coord : 0, cz = vertical ? 0 : coord;
      const span = CITY_R + 20;
      // split around Parque Central (the grid stops at the park edge)
      const pieces = [[-span, span]];
      if (vertical && coord > PARK.x0 - half && coord < PARK.x1 + half) {
        pieces.length = 0; pieces.push([-span, PARK.z0 - 2], [PARK.z1 + 2, span]);
      } else if (!vertical && coord > PARK.z0 - half && coord < PARK.z1 + half) {
        pieces.length = 0; pieces.push([-span, PARK.x0 - 2], [PARK.x1 + 2, span]);
      }
      const hist = vertical
        ? coord > HIST.x0 - 4 && coord < HIST.x1 + 4
        : coord > HIST.z0 - 4 && coord < HIST.z1 + 4;
      for (const [a, b] of pieces) {
        // historic lanes are cobbled and narrower
        const h = hist ? HALF_HIST_STREET : half;
        const target = hist ? roadGeoms.cobble : roadGeoms.road;
        // split the run into historic / normal stretches
        if (hist) {
          const lo = vertical ? HIST.z0 : HIST.x0, hi = vertical ? HIST.z1 : HIST.x1;
          const s0 = Math.max(a, lo), s1 = Math.min(b, hi);
          if (s1 > s0) this._ribbon(target, walkGeoms, cx, cz, dirx, dirz, s0, s1, h, {});
          if (a < s0) this._ribbon(roadGeoms.road, walkGeoms, cx, cz, dirx, dirz, a, s0, half, { median: half === HALF_BLVD ? 3.6 : 0, medianOut: medianGeoms });
          if (b > s1) this._ribbon(roadGeoms.road, walkGeoms, cx, cz, dirx, dirz, s1, b, half, { median: half === HALF_BLVD ? 3.6 : 0, medianOut: medianGeoms });
        } else {
          this._ribbon(roadGeoms.road, walkGeoms, cx, cz, dirx, dirz, a, b, half, { median: half === HALF_BLVD ? 3.6 : 0, medianOut: medianGeoms });
        }
      }
    };
    for (let k = -GRID_K; k <= GRID_K; k++) addGrid(true, k * GRID_S, k);
    for (let k = -GRID_K; k <= GRID_K; k++) addGrid(false, k * GRID_S, k);

    // ring roads (square boulevards) — the grid is interrupted where they run
    for (const [R, half] of [[RING, HALF_RING_IN], [OUTER_RING, HALF_RING_OUT]]) {
      for (const s of [-1, 1]) {
        this._ribbon(roadGeoms.road, walkGeoms, s * R, 0, 0, 1, -R, R, half, { median: 4.2, medianOut: medianGeoms });
        this._ribbon(roadGeoms.road, walkGeoms, 0, s * R, 1, 0, -R, R, half, { median: 4.2, medianOut: medianGeoms });
      }
    }

    // diagonal avenues
    for (const d of DIAGS) {
      const nx = -d.dz, nz = d.dx;
      this._ribbon(roadGeoms.road, walkGeoms, d.x0 + nx * 0, d.z0 + nz * 0, d.dx, d.dz, d.from, d.to, d.half,
        { median: d.median ? 5 : 0, medianOut: medianGeoms, stride: 8 });
    }

    // intersections: crosswalk quads where grid streets actually cross
    for (let i = 0; i < this.roadsX.length; i++) {
      for (let j = 0; j < this.roadsZ.length; j++) {
        const rx = this.roadsX[i], rz = this.roadsZ[j];
        if (inRectM(rx, rz, PARK, 20)) continue;
        if (riverDist(rx, rz) < RIVER_HALF + 6) continue;
        const h = Math.max(roadClassHalf(Math.round(rx / GRID_S)), roadClassHalf(Math.round(rz / GRID_S)));
        const g = new THREE.PlaneGeometry(h * 2 + 0.4, h * 2 + 0.4, 2, 2);
        g.rotateX(-Math.PI / 2);
        g.translate(rx, 0.02, rz);
        const uvA = g.attributes.uv;
        for (let v = 0; v < uvA.count; v++) uvA.setXY(v, uvA.getX(v), uvA.getY(v));
        interGeoms.push(g);
      }
    }

    const add = (geoms, mat, shadow) => {
      if (!geoms.length) return null;
      const merged = mergeGeometries(geoms, false);
      if (!merged) return null;
      const m = new THREE.Mesh(merged, mat);
      m.receiveShadow = true;
      if (shadow) m.castShadow = true;
      this.scene.add(m);
      return m;
    };
    add(roadGeoms.road, this.m.road);
    add(roadGeoms.cobble, this.m.cobble);
    add(walkGeoms, this.m.walk);
    add(medianGeoms, this.m.grass);   // planted boulevard medians
    const interMat = new THREE.MeshStandardMaterial({
      map: crosswalkTexture(), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3,
    });
    add(interGeoms, interMat);

    // monument roundabouts (glorietas): paved disc + planted island + column
    const discGeoms = [], islandGeoms = [], columnGeoms = [], capGeoms = [];
    for (const gl of GLORIETAS) {
      const disc = new THREE.CircleGeometry(gl.r, 40);
      disc.rotateX(-Math.PI / 2);
      disc.translate(gl.x, 0.022, gl.z);
      discGeoms.push(disc);
      const island = new THREE.CylinderGeometry(gl.r * 0.3, gl.r * 0.34, 0.4, 24);
      island.translate(gl.x, 0.2, gl.z);
      islandGeoms.push(island);
      const col = new THREE.CylinderGeometry(0.9, 1.5, 17, 12);
      col.translate(gl.x, 8.6, gl.z);
      columnGeoms.push(col);
      const cap = new THREE.SphereGeometry(2.1, 16, 12);
      cap.translate(gl.x, 18.4, gl.z);
      capGeoms.push(cap);
      this.colliders.push({ min: [gl.x - 1.8, 0, gl.z - 1.8], max: [gl.x + 1.8, 20, gl.z + 1.8] });
    }
    add(discGeoms, this.m.road);
    add(islandGeoms, this.m.grass);
    add(columnGeoms, this.m.stone);
    add(capGeoms, this.m.bronze);
    this._yUp = yUp;
  }

  // ---------- river: water, embankment walls, bridge piers ----------
  buildRiver() {
    const step = 24;
    const pos = [], uv = [], idx = [];
    let n = 0;
    for (let x = -CITY_R; x <= CITY_R; x += step) {
      const z = riverZ(x);
      pos.push(x, WATER_Y, z - RIVER_HALF, x, WATER_Y, z + RIVER_HALF);
      uv.push(x / 30, 0, x / 30, 1);
      if (n > 0) {
        const a = (n - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const water = new THREE.Mesh(g, this.m.water);
    this.scene.add(water);
    this.riverMesh = water;

    // stone embankment walls, gapped where roads cross (bridges / quays)
    const wallPos = [], wallIdx = [];
    for (const side of [-1, 1]) {
      let prev = null;
      for (let x = -CITY_R; x <= CITY_R; x += step) {
        const z = riverZ(x) + side * (RIVER_HALF + 2.5);
        const kx = Math.round(x / GRID_S);
        let gapped = Math.abs(x - kx * GRID_S) < roadClassHalf(kx) + 2.5;
        for (const d of DIAGS) {
          const s = diagDist(x, z, d);
          if (s !== null && s < d.half + 2.5) gapped = true;
        }
        if (gapped) { prev = null; continue; }
        const base = wallPos.length / 3;
        wallPos.push(x, 0.55, z, x, -1.7, z);
        if (prev !== null) wallIdx.push(prev, base, prev + 1, prev + 1, base, base + 1);
        prev = base;
      }
    }
    if (wallPos.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
      wg.setIndex(wallIdx);
      wg.computeVertexNormals();
      const wallMat = this.m.stoneDark.clone();
      wallMat.side = THREE.DoubleSide;
      const walls = new THREE.Mesh(wg, wallMat);
      walls.receiveShadow = true;
      this.scene.add(walls);
    }

    // bridge piers under the roads that cross the river
    const pierGeoms = [];
    for (let k = -GRID_K; k <= GRID_K; k++) {
      const x = k * GRID_S;
      const z = riverZ(x);
      const half = roadClassHalf(k);
      for (const s of [-1, 1]) {
        const pier = new THREE.BoxGeometry(half * 1.5, 4.2, 2.4);
        pier.translate(x, -2.1, z + s * (RIVER_HALF * 0.5));
        pierGeoms.push(pier);
      }
    }
    if (pierGeoms.length) {
      const pm = new THREE.Mesh(mergeGeometries(pierGeoms, false), this.m.stoneDark);
      this.scene.add(pm);
    }
  }

  // ---------- buildings ----------
  buildBlocks(rnd) {
    const KINDS = 6;
    const facadeTex = [];
    const facadeMats = [];
    for (let k = 0; k < KINDS; k++) {
      const t = facadeTextures(k, this.pbr);
      facadeTex.push(t);
      const mat = new THREE.MeshStandardMaterial({
        map: t.map,
        normalMap: t.normalMap || null,
        roughnessMap: t.roughnessMap || null,
        metalnessMap: t.metalnessMap || null,
        normalScale: new THREE.Vector2(0.65, 0.65),
        emissiveMap: t.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0,
        roughness: t.roughnessMap ? 1 : k === 0 ? 0.35 : k >= 4 ? 0.92 : 0.85,
        metalness: t.metalnessMap ? 1 : k === 0 ? 0.55 : k === 3 ? 0.35 : k === 5 ? 0.15 : 0.05,
      });
      facadeMats.push(mat);
      this.nightMats.push({ mat, night: k === 5 ? 0.9 : 1.6, day: 0 });
    }
    this.facadeMats = facadeMats;
    this.facadeTex = facadeTex;

    const chunkOf = (ix, iz) => {
      const ci = Math.floor((ix + GRID_K) / CHUNK);
      const cj = Math.floor((iz + GRID_K) / CHUNK);
      const id = ci * 2048 + cj;
      let c = this.chunkMap.get(id);
      if (!c) {
        c = { ci, cj, geoms: Array.from({ length: KINDS }, () => []) };
        this.chunkMap.set(id, c);
        this.chunkList.push(c);
      }
      return c;
    };
    // downtown core is drawn by the Sculta GLB; hidden procedural fallback
    const coreGeoms = Array.from({ length: KINDS }, () => []);
    this.coreFallback = new THREE.Group();
    this.coreFallback.name = 'coreFallback';
    this.coreFallback.visible = false;
    this.scene.add(this.coreFallback);

    const roofGeoms = { terracotta: [], grey: [], dark: [] };
    const trimGeoms = [], plinthGeoms = [];
    const parkGeoms = { path: [], grass: [], water: [] };
    const plazaGeoms = [];

    // ---- per-district building rules (this is what kills the boring grid) ----
    const districtOf = (x, z) => {
      if (inRect(x, z, PARK)) return 'park';
      if (inRect(x, z, HIST)) return 'historic';
      if (inRect(x, z, IND)) return 'industrial';
      if (Math.hypot(x - SUBCENTER.x, z - SUBCENTER.z) < SUBCENTER.r) return 'subcenter';
      const r = Math.hypot(x, z);
      if (r < CORE_R) return 'core';
      if (r < 660) return 'downtownEdge';
      if (r < OUTER_RING) return 'residential';
      return 'suburb';
    };

    /** tallest allowed building at (x,z) — clustered skyline, not a smooth decay */
    const heightRange = (x, z) => {
      const kind = districtOf(x, z);
      const diagNear = this._diagClear(x, z);        // distance to nearest diagonal edge
      const m = Math.max(Math.abs(x), Math.abs(z));
      const ringNear = Math.min(Math.abs(m - RING), Math.abs(m - OUTER_RING));
      const frontage = diagNear < 110 ? 1 : ringNear < 80 ? 0.55 : 0;
      const noise = 0.78 + fbm(x / 620, z / 620) * 0.62;
      let lo, hi;
      switch (kind) {
        case 'core': lo = 55; hi = 150; break;
        case 'downtownEdge': lo = 26; hi = 90; break;
        case 'subcenter': lo = 26; hi = 86; break;
        case 'historic': lo = 6.5; hi = 13; break;
        case 'industrial': lo = 6.5; hi = 12; break;
        case 'park': lo = 0; hi = 0; break;
        case 'suburb': lo = 4; hi = 8; break;
        default: lo = 10; hi = 22; break;              // residential
      }
      // towers cluster along the diagonal avenues (avenue frontage premium)
      if (frontage > 0 && kind !== 'historic' && kind !== 'industrial') {
        hi *= 1 + frontage * 1.15;
        lo *= 1 + frontage * 0.4;
      }
      return [lo * noise, hi * noise];
    };

    // clearance test: keep lots off diagonals, rings, river, park, plazas, aqueduct
    const blocked = (px, pz, rad) => {
      if (inRectM(px, pz, PARK, rad + 4)) return true;
      if (riverDist(px, pz) < RIVER_HALF + 20 + rad) return true;
      if (this._inPlaza(px, pz, rad + 3)) return true;
      const m = Math.max(Math.abs(px), Math.abs(pz));
      if (Math.abs(m - RING) < HALF_RING_IN + rad + SW + 3) return true;
      if (Math.abs(m - OUTER_RING) < HALF_RING_OUT + rad + SW + 3) return true;
      for (const d of DIAGS) {
        const s = diagDist(px, pz, d);
        if (s !== null && s < d.half + rad + SW + 3) return true;
      }
      for (const g of GLORIETAS) {
        if (Math.hypot(px - g.x, pz - g.z) < g.r + rad + 2) return true;
      }
      if (Math.abs(px - AQUEDUCT.x) < 5 + rad && pz > AQUEDUCT.z0 - rad && pz < AQUEDUCT.z1 + rad) return true;
      return false;
    };

    const FLOOR = 3.4;
    const TILE_W = [24, 12, 12, 12, 12, 12], TILE_H = [27.2, 13.6, 13.6, 13.6, 13.6, 13.6];
    const uvScale = (geo, sx, sy) => {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
    };
    const pushBuilding = (target, px, pz, w0, d0, h0, kind, rot, roofKind) => {
      // snap to whole bays / floors: fenestration then lands flush at the
      // pavement and under the cornice instead of being sliced mid-window
      let w, d, h;
      if (kind === 0) {
        w = Math.max(24, Math.floor(w0 / 12) * 12);
        d = Math.max(24, Math.floor(d0 / 12) * 12);
      } else {
        w = Math.max(8, Math.floor(w0 / 4) * 4);
        d = Math.max(8, Math.floor(d0 / 4) * 4);
      }
      h = Math.max(FLOOR, Math.round(h0 / FLOOR) * FLOOR);
      const geo = new THREE.BoxGeometry(w, h, d);
      const uv = geo.attributes.uv;
      const tw = TILE_W[kind], th = TILE_H[kind];
      const scales = [
        [d / tw, h / th], [d / tw, h / th],
        [w / tw, d / th], [w / tw, d / th],
        [w / tw, h / th], [w / tw, h / th],
      ];
      for (let f = 0; f < 6; f++) {
        for (let v = 0; v < 4; v++) {
          const i = f * 4 + v;
          uv.setXY(i, uv.getX(i) * scales[f][0], uv.getY(i) * scales[f][1]);
        }
      }
      geo.rotateY(rot);
      geo.translate(px, h / 2, pz);
      target[kind].push(geo);
      // AABB of the (possibly rotated) footprint
      const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
      const bw = w * c + d * s, bd = w * s + d * c;
      this.colliders.push({ min: [px - bw / 2 - 0.3, 0, pz - bd / 2 - 0.3], max: [px + bw / 2 + 0.3, h, pz + bd / 2 + 0.3] });
      // position-seeded rng for roof dressing: does not disturb the shared
      // placement sequence, so the tuned city layout stays where it was
      const brnd = mulberry32(((px * 73856093) ^ (pz * 19349663) ^ (kind * 83492791)) >>> 0);
      // plinth: darker stone base course
      const plinth = new THREE.BoxGeometry(w + 0.3, 1.05, d + 0.3);
      uvScale(plinth, w / 17, 0.3);
      plinth.rotateY(rot);
      plinth.translate(px, 0.52, pz);
      plinthGeoms.push(plinth);
      // cornice / eaves slab: covers the facade-textured top face and reads
      // as a shadow line under the roof
      const slab = new THREE.BoxGeometry(w + 0.5, 0.45, d + 0.5);
      uvScale(slab, w / 17, d / 17);
      slab.rotateY(rot);
      slab.translate(px, h + 0.2, pz);
      trimGeoms.push(slab);
      if (roofKind === 'pitched') {
        // true pitched prism: ridge along the longer axis, apex up
        const alongX = w >= d;
        const span = (alongX ? d : w) + 0.9, len = (alongX ? w : d) + 0.9;
        const rh = Math.min(3.4, Math.max(1.7, span * 0.18));
        const R = span / 1.732;                    // 3-sided cylinder circumradius
        const prism = new THREE.CylinderGeometry(R, R, len, 3, 1);
        prism.rotateZ(Math.PI / 2);                // axis along X
        prism.rotateX(-Math.PI / 2);               // one vertex up
        prism.scale(1, rh / (1.5 * R), 1);         // squash to a shallow pitch
        if (!alongX) prism.rotateY(Math.PI / 2);   // ridge along Z instead
        prism.rotateY(rot);
        prism.translate(px, h + 0.24 + rh / 3, pz);
        roofGeoms.terracotta.push(prism);
        this.colliders.push({ min: [px - bw / 2, h, pz - bd / 2], max: [px + bw / 2, h + rh, pz + bd / 2] });
      } else {
        const ra = rnd(), rb = rnd(), rc = rnd();  // keep the shared-rng draw count of the old roof box
        const roofY = h + 0.42;
        if (h > 54) {                               // stepped crown on tall slabs
          const ch = 2.8 + brnd() * 1.8;
          const crown = new THREE.BoxGeometry(w * 0.44, ch, d * 0.44);
          uvScale(crown, w / 17, d / 17);
          crown.rotateY(rot);
          crown.translate(px + (brnd() - 0.5) * w * 0.12, roofY + ch / 2, pz + (brnd() - 0.5) * d * 0.12);
          roofGeoms.grey.push(crown);
        }
        const mh = 2 + ra * 3;
        const mech = new THREE.BoxGeometry(w * 0.3, mh, d * 0.3);
        uvScale(mech, w / 17, d / 17);
        mech.rotateY(rot);
        mech.translate(px + (rb - 0.5) * w * 0.4, roofY + mh / 2, pz + (rc - 0.5) * d * 0.4);
        roofGeoms.grey.push(mech);
        this.colliders.push({ min: [px - w * 0.2, h, pz - d * 0.2], max: [px + w * 0.2, h + 5, pz + d * 0.2] });
        const nAC = 1 + (brnd() < 0.55 ? 1 : 0);    // rooftop AC units
        for (let i = 0; i < nAC; i++) {
          const aw = 2.5 + brnd() * 3.5, ad = 2 + brnd() * 2, ah = 1.1 + brnd() * 0.9;
          const ac = new THREE.BoxGeometry(aw, ah, ad);
          uvScale(ac, aw / 17, ad / 17);
          ac.rotateY(rot + (brnd() - 0.5) * 0.3);
          ac.translate(px + (brnd() - 0.5) * w * 0.62, roofY + ah / 2, pz + (brnd() - 0.5) * d * 0.62);
          roofGeoms.dark.push(ac);
        }
      }
      this.lots.push({ x: px, z: pz, w, d, h, kind, rot });
    };

    const margin = HALF_LOCAL + SW + 2.2;   // setback from the street centreline

    for (let ix = -GRID_K; ix < GRID_K; ix++) {
      for (let iz = -GRID_K; iz < GRID_K; iz++) {
        const x0 = ix * GRID_S + margin;
        const x1 = (ix + 1) * GRID_S - margin;
        const z0 = iz * GRID_S + margin;
        const z1 = (iz + 1) * GRID_S - margin;
        const bw = x1 - x0, bd = z1 - z0;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const distC = Math.hypot(cx, cz);
        this.buildings.push({ x: cx, z: cz, w: bw, d: bd });

        const district = districtOf(cx, cz);
        if (district === 'park') { this.parkBlocks.add(`${ix},${iz}`); continue; }

        // ---- parks & plazas: structured, not sprinkled at random ----
        const superblock = ((ix % 4) + 4) % 4 === 0 && ((iz % 4) + 4) % 4 === 0;
        const parkRoll = rnd();
        if (district === 'residential' && (superblock ? parkRoll < 0.34 : parkRoll < 0.045)) {
          this.parkBlocks.add(`${ix},${iz}`);
          const gg = new THREE.BoxGeometry(bw, 0.24, bd);
          gg.translate(cx, -0.11, cz);
          parkGeoms.grass.push(gg);
          const path = new THREE.BoxGeometry(bw * 0.9, 0.06, 5);
          path.translate(cx, 0.0, cz);
          parkGeoms.path.push(path);
          const path2 = new THREE.BoxGeometry(5, 0.06, bd * 0.9);
          path2.translate(cx, 0.0, cz);
          parkGeoms.path.push(path2);
          const pond = new THREE.CircleGeometry(Math.min(bw, bd) * 0.15, 24);
          pond.rotateX(-Math.PI / 2);
          pond.translate(cx + bw * 0.18, 0.02, cz - bd * 0.16);
          parkGeoms.water.push(pond);
          continue;
        }
        if ((district === 'residential' || district === 'downtownEdge') && parkRoll > 0.985) {
          this.plazaBlocks.add(`${ix},${iz}`);
          const slab = new THREE.BoxGeometry(bw, 0.2, bd);
          slab.translate(cx, -0.08, cz);
          plazaGeoms.push(slab);
          continue;
        }

        const isCore = district === 'core';
        const target = isCore ? coreGeoms : chunkOf(ix, iz).geoms;

        // ---- industrial: big low sheds, wide yards ----
        if (district === 'industrial') {
          const n = bw > 120 && rnd() < 0.6 ? 2 : 1;
          for (let i = 0; i < n; i++) {
            const w = n === 1 ? bw * (0.5 + rnd() * 0.24) : bw * 0.42;
            const d = bd * (0.36 + rnd() * 0.26);
            const px = n === 1 ? cx + (rnd() - 0.5) * (bw - w) * 0.5 : x0 + bw * (0.27 + i * 0.46);
            const pz = cz + (rnd() - 0.5) * (bd - d) * 0.5;
            if (blocked(px, pz, Math.max(w, d) / 2)) continue;
            const h = 6.5 + rnd() * 6;
            pushBuilding(target, px, pz, w, d, h, 5, 0, 'flat');
          }
          continue;
        }

        // ---- historic centre: irregular, rotated, low-rise, terracotta ----
        if (district === 'historic') {
          const nx = 2 + (rnd() < 0.5 ? 1 : 0), nz = 2 + (rnd() < 0.4 ? 1 : 0);
          const cellW = bw / nx, cellD = bd / nz;
          for (let a = 0; a < nx; a++) {
            for (let b = 0; b < nz; b++) {
              if (rnd() < 0.1) continue;                     // patios / courtyards
              const padX = cellW * (0.06 + rnd() * 0.16);
              const padZ = cellD * (0.06 + rnd() * 0.16);
              const w = cellW - padX * 2, d = cellD - padZ * 2;
              const px = x0 + cellW * (a + 0.5) + (rnd() - 0.5) * 5;
              const pz = z0 + cellD * (b + 0.5) + (rnd() - 0.5) * 5;
              if (blocked(px, pz, Math.max(w, d) / 2)) continue;
              const [lo, hi] = heightRange(px, pz);
              const h = lo + rnd() * (hi - lo);
              const rot = (rnd() - 0.5) * 0.22;              // nothing is quite square
              pushBuilding(target, px, pz, w, d, h, 4, rot, rnd() < 0.72 ? 'pitched' : 'flat');
            }
          }
          continue;
        }

        // ---- suburbs: detached houses with gardens ----
        if (district === 'suburb') {
          const n = 2 + (rnd() < 0.45 ? 1 : 0);
          const cellW = bw / n, cellD = bd / 2;
          for (let a = 0; a < n; a++) {
            for (let b = 0; b < 2; b++) {
              if (rnd() < 0.12) continue;
              const w = cellW * (0.34 + rnd() * 0.2);
              const d = cellD * (0.34 + rnd() * 0.2);
              const px = x0 + cellW * (a + 0.5) + (rnd() - 0.5) * cellW * 0.2;
              const pz = z0 + cellD * (b + 0.5) + (rnd() - 0.5) * cellD * 0.2;
              if (blocked(px, pz, Math.max(w, d) / 2)) continue;
              const h = 3.6 + rnd() * 3.4;
              pushBuilding(target, px, pz, w, d, h, rnd() < 0.5 ? 4 : 2, (rnd() - 0.5) * 0.1, 'pitched');
            }
          }
          continue;
        }

        // ---- residential / downtown / subcenter: perimeter block with courtyard ----
        const lotsX = bw > 92 ? 2 : 1;
        const lotsZ = bd > 92 ? 2 : 1;
        const cellW = bw / lotsX, cellD = bd / lotsZ;
        const courtyard = district === 'residential' && lotsX === 2 && lotsZ === 2 && rnd() < 0.55;
        const skipA = Math.floor(rnd() * 2), skipB = Math.floor(rnd() * 2);
        for (let lx = 0; lx < lotsX; lx++) {
          for (let lz = 0; lz < lotsZ; lz++) {
            if (courtyard && lx === skipA && lz === skipB) continue;   // Cerdà's inner garden
            if (rnd() < (district === 'residential' ? 0.14 : 0.1)) continue;
            const padX = cellW * (0.08 + rnd() * 0.1);
            const padZ = cellD * (0.08 + rnd() * 0.1);
            const w = cellW - padX * 2;
            const d = cellD - padZ * 2;
            const px = x0 + cellW * (lx + 0.5) + (rnd() - 0.5) * 4;
            const pz = z0 + cellD * (lz + 0.5) + (rnd() - 0.5) * 4;
            if (blocked(px, pz, Math.max(w, d) / 2)) continue;
            const [lo, hi] = heightRange(px, pz);
            let h = lo + rnd() * (hi - lo);
            // towers come in clusters, not evenly spread
            if (hi > 40) h *= 0.6 + fbm(px / 300, pz / 300) * 0.85;
            let kind;
            if (district === 'residential') kind = rnd() < 0.55 ? 2 : (rnd() < 0.6 ? 1 : 4);
            else if (h > 34) kind = rnd() < 0.6 ? 0 : 1;
            else kind = rnd() < 0.5 ? 2 : (rnd() < 0.6 ? 1 : 3);
            const pitched = district === 'residential' && h < 16 && rnd() < 0.3;
            pushBuilding(target, px, pz, w, d, h, kind, 0, pitched ? 'pitched' : 'flat');
          }
        }
      }
    }

    // live chunk meshes — three.js frustum-culls them automatically
    for (const c of this.chunkList) {
      for (let k = 0; k < KINDS; k++) {
        if (!c.geoms[k].length) continue;
        const merged = mergeGeometries(c.geoms[k], false);
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, facadeMats[k]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = true;
        this.scene.add(mesh);
      }
    }
    for (let k = 0; k < KINDS; k++) {
      if (!coreGeoms[k].length) continue;
      const merged = mergeGeometries(coreGeoms[k], false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, facadeMats[k]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.coreFallback.add(mesh);
    }

    // roofs, parks, plazas
    const add = (geoms, mat, shadow) => {
      if (!geoms.length) return;
      const merged = mergeGeometries(geoms, false);
      if (!merged) return;
      const m = new THREE.Mesh(merged, mat);
      if (shadow) m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    };
    add(roofGeoms.terracotta, this.m.terracotta, true);
    add(roofGeoms.grey, this.m.roofGrey, true);
    add(roofGeoms.dark, this.m.darkRoof, true);
    add(trimGeoms, this.m.trim, true);
    add(plinthGeoms, this.m.plinth, false);
    add(parkGeoms.path, this.m.walk, false);
    add(parkGeoms.grass, this.m.parkGrass, false);
    this.parkWaterMat = this.m.lake;
    add(parkGeoms.water, this.parkWaterMat, false);
    add(plazaGeoms, this.m.plaza, false);

    // historic centre ground is paved stone, not grass (Querétaro)
    const histSlab = new THREE.BoxGeometry(HIST.x1 - HIST.x0, 0.16, HIST.z1 - HIST.z0);
    histSlab.translate((HIST.x0 + HIST.x1) / 2, -0.06, (HIST.z0 + HIST.z1) / 2);
    const histMesh = new THREE.Mesh(histSlab, this.m.plaza);
    histMesh.receiveShadow = true;
    this.scene.add(histMesh);

    // ---- landmark plazas (Querétaro's constellation) ----
    const plazaDiscs = [];
    for (const p of PLAZAS) {
      const disc = new THREE.CircleGeometry(p.r, 28);
      disc.rotateX(-Math.PI / 2);
      disc.translate(p.x, 0.03, p.z);
      plazaDiscs.push(disc);
    }
    const mp = new THREE.BoxGeometry(MAIN_PLAZA.w, 0.3, MAIN_PLAZA.d);
    mp.translate(MAIN_PLAZA.x, -0.1, MAIN_PLAZA.z);
    plazaDiscs.push(mp);
    add(plazaDiscs, this.m.plaza, false);

    // ---- outskirts farmhouses on the mountain slopes ----
    const houseGeoms = [];
    for (let i = 0; i < 90; i++) {
      const ang = rnd() * Math.PI * 2;
      const r = CITY_R + 60 + rnd() * 340;
      const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      let near = false;
      for (const rx of this.roadsX) if (Math.abs(x - rx) < HALF_LOCAL + 14) near = true;
      for (const rz of this.roadsZ) if (Math.abs(z - rz) < HALF_LOCAL + 14) near = true;
      if (near) continue;
      const w = 9 + rnd() * 8, d = 8 + rnd() * 7, h = 4 + rnd() * 4;
      const y = this.heightAt(x, z);
      const g = new THREE.BoxGeometry(w, h, d);
      const uv = g.attributes.uv;
      const scales = [[d / 4, h / 3.4], [d / 4, h / 3.4], [w / 4, d / 3.4], [w / 4, d / 3.4], [w / 4, h / 3.4], [w / 4, h / 3.4]];
      for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
        const idx = f * 4 + v;
        uv.setXY(idx, uv.getX(idx) * scales[f][0], uv.getY(idx) * scales[f][1]);
      }
      g.translate(x, y + h / 2, z);
      houseGeoms.push(g);
      this.colliders.push({ min: [x - w / 2, y, z - d / 2], max: [x + w / 2, y + h, z + d / 2] });
    }
    if (houseGeoms.length) {
      const hmat = new THREE.MeshStandardMaterial({
        map: facadeTex[4].map, emissiveMap: facadeTex[4].emissiveMap,
        emissive: new THREE.Color(0xffffff), emissiveIntensity: 0,
        roughness: 0.92, metalness: 0.03,
      });
      this.nightMats.push({ mat: hmat, night: 1.5, day: 0 });
      const hm = new THREE.Mesh(mergeGeometries(houseGeoms, false), hmat);
      hm.castShadow = true; hm.receiveShadow = true;
      this.scene.add(hm);
    }

    this.buildColliderHash();
  }

  /** distance to the nearest diagonal avenue edge (Infinity when off-axis) */
  _diagClear(x, z) {
    let best = Infinity;
    for (const d of DIAGS) {
      const s = diagDist(x, z, d);
      if (s !== null) best = Math.min(best, s - d.half);
    }
    return best;
  }

  // ---------- Parque Central: lake, winding paths, lawns ----------
  buildPark(rnd) {
    const pathGeoms = [];
    // winding paths (sampled curves)
    const curvePath = (fn, width, n = 90) => {
      const pts = [];
      for (let i = 0; i <= n; i++) pts.push(fn(i / n));
      const verts = [], uvs = [], idx = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const q = pts[Math.min(pts.length - 1, i + 1)];
        const o = pts[Math.max(0, i - 1)];
        let dx = q[0] - o[0], dz = q[1] - o[1];
        const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        const nx = -dz, nz = dx;
        const y = this.heightAt(p[0], p[1]) + 0.05;
        verts.push(p[0] + nx * width, y, p[1] + nz * width, p[0] - nx * width, y, p[1] - nz * width);
        uvs.push(0, i * 0.4, 1, i * 0.4);
        if (i > 0) {
          const a = (i - 1) * 2;
          // wound so the path faces up (the other order vanishes from above)
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      pathGeoms.push(g);
    };
    const P = PARK;
    // main promenade from the Paseo entrance to the castle hill
    curvePath((t) => [P.x0 + 60 + t * (P.x1 - P.x0 - 140), P.z0 + 300 + Math.sin(t * 3.1) * 160], 3.4);
    // loop around the lake
    curvePath((t) => {
      const a = t * Math.PI * 2;
      return [LAKE.x + Math.cos(a) * (LAKE.r + 46), LAKE.z + Math.sin(a) * (LAKE.r + 40)];
    }, 2.6, 120);
    // cross path
    curvePath((t) => [P.x0 + 180 + t * (P.x1 - P.x0 - 420), P.z0 + 120 + Math.sin(t * 2.2 + 1) * 240], 2.8);
    if (pathGeoms.length) {
      const m = new THREE.Mesh(mergeGeometries(pathGeoms, false), this.m.walk);
      m.receiveShadow = true;
      this.scene.add(m);
    }
    // lake
    const lake = new THREE.CircleGeometry(LAKE.r, 48);
    lake.rotateX(-Math.PI / 2);
    lake.translate(LAKE.x, 0.05, LAKE.z);
    const lm = new THREE.Mesh(lake, this.m.lake);
    this.scene.add(lm);
    // lake shore (slightly larger stone ring)
    const shore = new THREE.RingGeometry(LAKE.r, LAKE.r + 12, 48);
    shore.rotateX(-Math.PI / 2);
    shore.translate(LAKE.x, 0.035, LAKE.z);
    const sm = new THREE.Mesh(shore, this.m.stoneDark);
    sm.receiveShadow = true;
    this.scene.add(sm);
  }

  // ---------- landmarks: cathedral, palace, monuments, castle, aqueduct ----------
  buildLandmarks(rnd) {
    const stone = this.m.stone, stoneDark = this.m.stoneDark, bronze = this.m.bronze;
    const push = (geoms, mat, shadow = true) => {
      if (!geoms.length) return;
      const merged = mergeGeometries(geoms, false);
      if (!merged) return;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = shadow; m.receiveShadow = true;
      this.scene.add(m);
    };
    const box = (arr, w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); arr.push(g); };
    const collider = (x, z, w, d, h, y0 = 0) =>
      this.colliders.push({ min: [x - w / 2, y0, z - d / 2], max: [x + w / 2, y0 + h, z + d / 2] });

    const stoneG = [], darkG = [], bronzeG = [], roofG = [], lightG = [];

    // ---- Plaza de Armas: cathedral (east), palace (north), monument (centre) ----
    const P = MAIN_PLAZA;
    const cxE = P.x + P.w / 2 + 16;            // cathedral sits on the east side
    {
      const w = 30, d = 20, h = 17;
      box(stoneG, w, h, d, cxE, 0, P.z);
      collider(cxE, P.z, w, d, h);
      // twin towers + dome
      for (const s of [-1, 1]) {
        const tx = cxE + s * (w / 2 - 3);
        box(stoneG, 6.5, 30, 6.5, tx, 0, P.z - d / 2 + 3);
        const cap = new THREE.ConeGeometry(4.6, 7, 4);
        cap.rotateY(Math.PI / 4);
        cap.translate(tx, 33.5, P.z - d / 2 + 3);
        darkG.push(cap);
        collider(tx, P.z - d / 2 + 3, 6.5, 6.5, 37);
      }
      const dome = new THREE.SphereGeometry(8, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2);
      dome.translate(cxE, h, P.z);
      darkG.push(dome);
      const drum = new THREE.CylinderGeometry(8, 8, 3, 20);
      drum.translate(cxE, h + 1.5, P.z);
      stoneG.push(drum);
      // lit facade at night
      box(lightG, w * 0.7, h * 0.55, 0.4, cxE, 1.5, P.z - d / 2 - 0.2);
    }
    {
      // palace (north side): long two-storey arcade
      const w = 62, d = 15, h = 12;
      const pz = P.z - P.d / 2 - 12;
      box(stoneG, w, h, d, P.x, 0, pz);
      collider(P.x, pz, w, d, h);
      const roof = new THREE.CylinderGeometry(3, 3, w, 3);
      roof.rotateZ(Math.PI / 2);
      roof.translate(P.x, h + 1.2, pz);
      roofG.push(roof);
      for (let i = -4; i <= 4; i++) box(darkG, 2.2, 4.2, 0.8, P.x + i * 6.6, 0.2, pz + d / 2 + 0.3);
      box(lightG, w * 0.8, 3, 0.3, P.x, 6.5, pz + d / 2 + 0.25);
    }
    {
      // monument column in the plaza centre (Ángel-style)
      const col = new THREE.CylinderGeometry(1.1, 1.9, 15, 12);
      col.translate(P.x, 7.5, P.z);
      stoneG.push(col);
      const fig = new THREE.ConeGeometry(1.9, 3.4, 8);
      fig.translate(P.x, 16.7, P.z);
      bronzeG.push(fig);
      const base = new THREE.CylinderGeometry(4.2, 4.8, 1.1, 16);
      base.translate(P.x, 0.55, P.z);
      stoneG.push(base);
      collider(P.x, P.z, 8, 8, 19);
    }

    // ---- small plaza furniture: fountain + trees ring (Jardín Zenea style) ----
    for (const p of PLAZAS) {
      const basin = new THREE.CylinderGeometry(p.r * 0.16, p.r * 0.19, 1.0, 18);
      basin.translate(p.x, 0.5, p.z);
      stoneG.push(basin);
      const jet = new THREE.ConeGeometry(0.9, 2.6, 10);
      jet.translate(p.x, 2.1, p.z);
      darkG.push(jet);
      collider(p.x, p.z, p.r * 0.34, p.r * 0.34, 3);
    }

    // ---- Parque Central: castle on the hill + museum at the Paseo entrance ----
    {
      const y = this.heightAt(HILL.x, HILL.z);
      const cw = 34, cd = 26, ch = 13;
      box(stoneG, cw, ch, cd, HILL.x, y, HILL.z);
      collider(HILL.x, HILL.z, cw, cd, ch, y);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const tx = HILL.x + sx * (cw / 2 - 2), tz = HILL.z + sz * (cd / 2 - 2);
        box(stoneG, 7, ch + 7, 7, tx, y, tz);
        const cone = new THREE.ConeGeometry(5, 6, 4);
        cone.rotateY(Math.PI / 4);
        cone.translate(tx, y + ch + 10, tz);
        darkG.push(cone);
        collider(tx, tz, 7, 7, ch + 13, y);
      }
      // museum / palace at the avenue entrance to the park
      const d = DIAGS[0];
      const mx = d.x0 + d.dx * (d.to - 60), mz = d.z0 + d.dz * (d.to - 60);
      box(stoneG, 46, 11, 24, mx, 0, mz);
      collider(mx, mz, 46, 24, 11);
      const mroof = new THREE.BoxGeometry(50, 1.4, 28);
      mroof.translate(mx, 11.7, mz);
      roofG.push(mroof);
      box(lightG, 40, 4, 0.3, mx, 4, mz + 12.2);
    }

    // ---- aqueduct arcade (Acueducto de Querétaro): drive through the arches ----
    {
      const A = AQUEDUCT;
      const span = 16;
      const pierG = [], archG = [], chanG = [];
      for (let z = A.z0; z <= A.z1; z += span) {
        // leave the arches open where streets cross (as the real one does)
        const kz = Math.round(z / GRID_S);
        const gap = Math.abs(z - kz * GRID_S) < roadClassHalf(kz) + 4;
        if (!gap) {
          box(pierG, 2.6, 10.4, 2.0, A.x, 0, z);
          collider(A.x, z, 2.6, 2.0, 11);
          // arch to the next pier
          const arch = new THREE.TorusGeometry(span * 0.5 - 1.2, 0.95, 6, 14, Math.PI);
          arch.rotateY(Math.PI / 2);
          arch.translate(A.x, 9.6, z + span * 0.5);
          archG.push(arch);
        }
      }
      const len = A.z1 - A.z0;
      box(chanG, 3.0, 1.8, len, A.x, 10.2, (A.z0 + A.z1) / 2);
      const pm = mergeGeometries(pierG.concat(chanG), false);
      if (pm) { const m = new THREE.Mesh(pm, stone); m.castShadow = true; m.receiveShadow = true; this.scene.add(m); }
      if (archG.length) {
        const am = new THREE.Mesh(mergeGeometries(archG, false), stone);
        am.castShadow = true;
        this.scene.add(am);
      }
    }

    push(stoneG, stone);
    push(darkG, stoneDark);
    push(bronzeG, bronze);
    push(roofG, this.m.terracotta);
    // night uplighting on the landmarks
    if (lightG.length) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x2a2622, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.8,
      });
      this.nightMats.push({ mat, night: 2.2, day: 0 });
      const m = new THREE.Mesh(mergeGeometries(lightG, false), mat);
      this.scene.add(m);
    }
  }

  // ---------- streetlights ----------
  buildStreetlights() {
    const poleGeoms = [], headGeoms = [], poolSpots = [];
    const stride = 80;
    const addLamps = (cx, cz, dirx, dirz, from, to, half) => {
      for (let t = from; t <= to; t += stride) {
        for (const side of [-1, 1]) {
          const nx = -dirz, nz = dirx;
          const off = half + 0.9;
          const x = cx + dirx * t + nx * side * off;
          const z = cz + dirz * t + nz * side * off;
          if (inRect(x, z, PARK)) continue;
          if (riverDist(x, z) < RIVER_HALF + 3) continue;
          const kx = Math.round(x / GRID_S), kz = Math.round(z / GRID_S);
          if (Math.abs(x - kx * GRID_S) < 15 && Math.abs(z - kz * GRID_S) < 15) continue;
          const y = this.heightAt(x, z);
          const pole = new THREE.CylinderGeometry(0.09, 0.13, 7.2, 8);
          pole.translate(x, y + 3.6, z);
          poleGeoms.push(pole);
          const arm = new THREE.BoxGeometry(1.9, 0.12, 0.16);
          arm.translate(x + nx * side * -0.95, y + 7.1, z + nz * side * -0.95);
          poleGeoms.push(arm);
          const head = new THREE.BoxGeometry(0.55, 0.18, 0.9);
          head.translate(x + nx * side * -1.8, y + 7.0, z + nz * side * -1.8);
          headGeoms.push(head);
          const hx = x + nx * side * -1.8, hz = z + nz * side * -1.8;
          poolSpots.push([hx, hz, y + 0.03]);
          this.lamps.push([hx, hz]);
        }
      }
    };
    // grid streets inside the lit district, offset by their own class width
    for (let k = -GRID_K; k <= GRID_K; k++) {
      const c = k * GRID_S;
      const half = roadClassHalf(k);
      if (Math.abs(c) <= LAMP_R) {
        addLamps(c, 0, 0, 1, -LAMP_R, LAMP_R, half);
        addLamps(0, c, 1, 0, -LAMP_R, LAMP_R, half);
      }
    }
    // ring roads stay fully lit
    for (const [R, half] of [[RING, HALF_RING_IN], [OUTER_RING, HALF_RING_OUT]]) {
      for (const s of [-1, 1]) {
        addLamps(s * R, 0, 0, 1, -R, R, half);
        addLamps(0, s * R, 1, 0, -R, R, half);
      }
    }
    // diagonal avenues
    for (const d of DIAGS) {
      const nx = -d.dz, nz = d.dx;
      const cx = d.x0, cz = d.z0;
      for (let t = d.from; t <= d.to; t += stride) {
        for (const side of [-1, 1]) {
          const off = d.half + 0.9;
          const x = cx + d.dx * t + nx * side * off;
          const z = cz + d.dz * t + nz * side * off;
          if (inRect(x, z, PARK)) continue;
          const y = this.heightAt(x, z);
          const pole = new THREE.CylinderGeometry(0.1, 0.14, 8.4, 8);
          pole.translate(x, y + 4.2, z);
          poleGeoms.push(pole);
          const head = new THREE.BoxGeometry(0.6, 0.2, 1.1);
          head.translate(x + nx * side * -1.9, y + 8.3, z + nz * side * -1.9);
          headGeoms.push(head);
          poolSpots.push([x + nx * side * -1.9, z + nz * side * -1.9, y + 0.03]);
          this.lamps.push([x, z]);
        }
      }
    }

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3d4147, roughness: 0.6, metalness: 0.7 });
    if (poleGeoms.length) {
      const m = new THREE.Mesh(mergeGeometries(poleGeoms, false), poleMat);
      m.castShadow = true;
      this.scene.add(m);
    }
    this.lampHeadMat = new THREE.MeshStandardMaterial({
      color: 0x222426, emissive: 0xffc98a, emissiveIntensity: 0, roughness: 0.5,
    });
    this.nightMats.push({ mat: this.lampHeadMat, night: 4.5, day: 0 });
    if (headGeoms.length) {
      const m = new THREE.Mesh(mergeGeometries(headGeoms, false), this.lampHeadMat);
      this.scene.add(m);
    }
    if (poolSpots.length) {
      const geo = new THREE.PlaneGeometry(11, 11);
      geo.rotateX(-Math.PI / 2);
      const tex = radialTexture('rgba(255,205,140,0.85)', 'rgba(255,205,140,0)');
      const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      });
      this.poolMat = mat;
      const inst = new THREE.InstancedMesh(geo, mat, poolSpots.length);
      const m4 = new THREE.Matrix4();
      poolSpots.forEach((p, i) => {
        m4.makeTranslation(p[0], p[1] + 0.02, p[2]);
        inst.setMatrixAt(i, m4);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.renderOrder = 3;
      this.scene.add(inst);
      this.lightPools = inst;
    }
  }

  // ---------- trees: boulevard medians, river banks, park, streets ----------
  buildTrees(rnd) {
    const trunkGeoms = [], leafGeoms = [], leaf2Geoms = [];
    const spots = [];
    const addTree = (x, z, s, y) => spots.push([x, z, s, y === undefined ? this.heightAt(x, z) : y]);
    const clear = (x, z, pad) => this.roadEdgeDist(x, z) > pad && !this._inPlaza(x, z, pad);

    // 1. boulevard medians (Reforma's green strip) + avenue street trees
    for (let k = -GRID_K; k <= GRID_K; k++) {
      const c = k * GRID_S;
      if (Math.abs(c) > TREE_R) continue;
      const half = roadClassHalf(k);
      const blvd = half === HALF_BLVD;
      for (let t = -TREE_R; t <= TREE_R; t += blvd ? 26 : 55) {
        const tt = t + (rnd() - 0.5) * 8;
        // vertical street at x = c
        if (!inRect(c, tt, PARK) && riverDist(c, tt) > RIVER_HALF + 4) {
          const kz = Math.round(tt / GRID_S);
          if (Math.abs(tt - kz * GRID_S) > HALF_BLVD + 6) {
            if (blvd) addTree(c, tt, 0.7 + rnd() * 0.25);
            else if (rnd() < 0.45) {
              const side = rnd() < 0.5 ? -1 : 1;
              addTree(c + side * (half + SW + 1.5), tt, 0.8 + rnd() * 0.4);
            }
          }
        }
        // horizontal street at z = c
        if (!inRect(tt, c, PARK) && riverDist(tt, c) > RIVER_HALF + 4) {
          const kx = Math.round(tt / GRID_S);
          if (Math.abs(tt - kx * GRID_S) > HALF_BLVD + 6) {
            if (blvd) addTree(tt, c, 0.7 + rnd() * 0.25);
            else if (rnd() < 0.45) {
              const side = rnd() < 0.5 ? -1 : 1;
              addTree(tt, c + side * (half + SW + 1.5), 0.8 + rnd() * 0.4);
            }
          }
        }
      }
    }
    // 2. Paseo Mayor: double row in the median (the Reforma allée)
    {
      const d = DIAGS[0];
      for (let t = d.from + 40; t <= d.to - 40; t += 24) {
        const nx = -d.dz, nz = d.dx;
        for (const side of [-1, 1]) {
          const x = d.x0 + d.dx * t + nx * side * 1.9;
          const z = d.z0 + d.dz * t + nz * side * 1.9;
          if (inRect(x, z, PARK)) continue;
          if (riverDist(x, z) < RIVER_HALF + 6) continue;
          if (this._inPlaza(x, z, 6)) continue;
          addTree(x, z, 0.85 + rnd() * 0.3);
        }
      }
    }
    // 3. river banks: linear park on both sides
    for (let x = -CITY_R + 200; x <= CITY_R - 200; x += 21) {
      const kx = Math.round(x / GRID_S);
      if (Math.abs(x - kx * GRID_S) < roadClassHalf(kx) + 6) continue;
      for (const side of [-1, 1]) {
        if (rnd() < 0.22) continue;
        const z = riverZ(x) + side * (RIVER_HALF + 12 + rnd() * 8);
        if (this.roadEdgeDist(x, z) < 3) continue;
        addTree(x, z, 0.9 + rnd() * 0.6);
      }
    }
    // 4. Parque Central: dense planting, thinner on the lawns
    for (let i = 0; i < 1500; i++) {
      const x = PARK.x0 + rnd() * (PARK.x1 - PARK.x0);
      const z = PARK.z0 + rnd() * (PARK.z1 - PARK.z0);
      const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
      if (dl < LAKE.r + 14) continue;
      if (this.roadEdgeDist(x, z) < 4) continue;
      const dense = fbm(x / 210, z / 210);
      if (dense < 0.42 && rnd() < 0.72) continue;      // keep open lawns
      addTree(x, z, 1.0 + rnd() * 1.1);
    }
    // 5. historic centre: plaza trees (a real Jardín)
    for (const p of PLAZAS) {
      const n = Math.round(p.r * 0.7);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = p.x + Math.cos(a) * (p.r * 0.78);
        const z = p.z + Math.sin(a) * (p.r * 0.78);
        addTree(x, z, 0.8 + rnd() * 0.3);
      }
    }
    // 6. outskirts forest on the lower slopes
    for (let i = 0; i < 460; i++) {
      const ang = rnd() * Math.PI * 2;
      const r = CITY_R + 40 + rnd() * 460;
      const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      let near = false;
      for (const rx of this.roadsX) if (Math.abs(x - rx) < HALF_LOCAL + 10) near = true;
      for (const rz of this.roadsZ) if (Math.abs(z - rz) < HALF_LOCAL + 10) near = true;
      if (near) continue;
      addTree(x, z, 1.1 + rnd() * 1.6);
    }

    for (const [x, z, s, y] of spots) {
      const th = (2.4 + s) * 1.4;
      const trunk = new THREE.CylinderGeometry(0.16 * s, 0.26 * s, th, 6);
      trunk.translate(x, y + th / 2, z);
      trunkGeoms.push(trunk);
      const leaf = new THREE.IcosahedronGeometry(2.1 * s, 1);
      leaf.scale(1, 1.25, 1);
      leaf.translate(x, y + th + 1.1 * s, z);
      (rnd() < 0.5 ? leafGeoms : leaf2Geoms).push(leaf);
    }
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4633, roughness: 0.95 });
    if (trunkGeoms.length) {
      const m = new THREE.Mesh(mergeGeometries(trunkGeoms, false), trunkMat);
      m.castShadow = true;
      this.scene.add(m);
    }
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7031, roughness: 0.9 });
    if (leafGeoms.length) {
      const m = new THREE.Mesh(mergeGeometries(leafGeoms, false), leafMat);
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
    }
    const leaf2Mat = new THREE.MeshStandardMaterial({ color: 0x4d7a37, roughness: 0.92 });
    if (leaf2Geoms.length) {
      const m = new THREE.Mesh(mergeGeometries(leaf2Geoms, false), leaf2Mat);
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  // ---------- collider spatial hash ----------
  buildColliderHash() {
    const CELL = this.colliderCell;
    const hash = new Map();
    for (const a of this.colliders) {
      const c0x = Math.floor(a.min[0] / CELL), c0z = Math.floor(a.min[2] / CELL);
      const c1x = Math.floor(a.max[0] / CELL), c1z = Math.floor(a.max[2] / CELL);
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cz = c0z; cz <= c1z; cz++) {
          const k = (cx * 73856093) ^ (cz * 19349663);
          let arr = hash.get(k);
          if (!arr) { arr = []; hash.set(k, arr); }
          arr.push(a);
        }
      }
    }
    this.colliderHash = hash;
  }

  /** colliders overlapping a small window around (x,z) — O(1) */
  collidersNear(x, z, radius = 30) {
    const out = [];
    const c = this.colliderCell;
    const r = Math.ceil((radius || 30) / c) + 1;
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    const stamp = (this._qstamp = (this._qstamp + 1) | 0) || 1;
    const hash = this.colliderHash;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const arr = hash.get(((cx + dx) * 73856093) ^ ((cz + dz) * 19349663));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const a = arr[i];
          if (a._qstamp === stamp) continue;
          a._qstamp = stamp;
          out.push(a);
        }
      }
    }
    return out;
  }

  /** Load the Sculta-generated city GLB (tools/gen-city.mjs). On failure the
   *  procedural downtown fallback becomes visible. */
  async loadCity(url) {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const src = gltf.scene;
      src.updateMatrixWorld(true);
      const byMat = new Map();
      src.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
        const key = o.material?.name || 'default';
        if (!byMat.has(key)) byMat.set(key, { mat: o.material, geoms: [] });
        byMat.get(key).geoms.push(g);
        o.geometry.dispose();
      });
      this.glassMats = [];
      const root = new THREE.Group();
      root.name = 'city';
      for (const { mat, geoms } of byMat.values()) {
        const merged = mergeGeometries(geoms, false);
        geoms.forEach((g) => g.dispose());
        if (!merged) { console.warn('city merge failed for', mat?.name); continue; }
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
          const t = mat[key];
          if (t) { t.anisotropy = 8; t.needsUpdate = true; }
        }
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
        if (/glass/i.test(mat?.name || '')) {
          mat.emissive = new THREE.Color(0xffd9a0);
          mat.emissiveIntensity = 0;
          mat.envMapIntensity = 1.7;
          this.glassMats.push(mat);
        }
      }
      if (!root.children.length) throw new Error('no meshes merged');
      this.scene.add(root);
      this.cityRoot = root;
      if (this.coreFallback) this.coreFallback.visible = false;
      return true;
    } catch (e) {
      console.warn('city GLB unavailable — procedural downtown remains:', e.message);
      if (this.coreFallback) this.coreFallback.visible = true;
      return false;
    }
  }

  /** dayNight: 0 = full day, 1 = full night */
  setTimeOfDay(h) {
    this.timeOfDay = h;
    const night = THREE.MathUtils.clamp(
      Math.max(
        THREE.MathUtils.smoothstep(h, 19.5, 21.0),
        1 - THREE.MathUtils.smoothstep(h, 5.0, 6.8),
      ), 0, 1);
    this.night = night;
    if (this.scene.fog) this.scene.fog.color.copy(this.fogDay).lerp(this.fogNight, night);
    for (const { mat, night: ni, day } of this.nightMats) {
      mat.emissiveIntensity = day + (ni - day) * night;
    }
    if (this.glassMats) {
      for (const m of this.glassMats) m.emissiveIntensity = night * 1.6;
    }
    if (this.poolMat) this.poolMat.opacity = night * 0.5;
    if (this.parkWaterMat) this.parkWaterMat.envMapIntensity = 1.4 - night * 0.9;
    return night;
  }

  /** keep car inside the world */
  clampPosition(pos) {
    const r = Math.hypot(pos.x, pos.z);
    if (r > WORLD_R) {
      pos.x *= WORLD_R / r;
      pos.z *= WORLD_R / r;
      return true;
    }
    return false;
  }
}
