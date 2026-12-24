// Renders preview PNGs of the load-time composite textures built in
// src/textures.js (same parameters, drawn with sharp so we can eyeball the
// result headlessly). Run: node tools/preview-textures.mjs
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

// keep in sync with src/textures.js
const ROAD_TILE_M = 4, ROAD_W = 14, ROAD_L = 8, GRASS_TILE_M = 4;
const T = 'assets/textures/';
mkdirSync('.preview', { recursive: true });

// ---- road: asphalt photo tiled at world scale + painted lane markings
{
  const S = 1024;
  const tw = Math.round((ROAD_TILE_M / ROAD_W) * S);   // 293 px per photo tile across
  const th = Math.round((ROAD_TILE_M / ROAD_L) * S);   // 512 px per photo tile along
  const tiles = [];
  for (let y = 0; y < S; y += th) {
    for (let x = 0; x + tw <= S; x += tw) tiles.push({ input: await sharp(T + 'asphalt_color.jpg').resize(tw, th).toBuffer(), left: x, top: y });
    const x = Math.floor(S / tw) * tw;                 // partial tile at the right edge
    if (x < S) tiles.push({ input: await sharp(T + 'asphalt_color.jpg').resize(S - x, th, { fit: 'cover' }).toBuffer(), left: x, top: y });
  }
  // markings, same u positions as bakeRoadTexture()
  const line = (u, w, dash) => {
    if (!dash) return `<rect x="${u * S}" y="0" width="${w * S}" height="${S}" fill="rgba(232,232,226,0.92)"/>`;
    let out = '';
    for (let y = 0; y < S; y += (dash.on + dash.off) * S) {
      out += `<rect x="${u * S}" y="${y}" width="${w * S}" height="${dash.on * S}" fill="${dash.col}"/>`;
    }
    return out;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">
    ${line(0.022, 0.011)}${line(0.967, 0.011)}
    ${line(0.494, 0.012, { on: 0.5, off: 0.5, col: 'rgba(238,232,206,0.92)' })}
    ${line(0.244, 0.010, { on: 0.375, off: 0.625, col: 'rgba(232,232,226,0.82)' })}
    ${line(0.746, 0.010, { on: 0.375, off: 0.625, col: 'rgba(232,232,226,0.82)' })}
  </svg>`;
  await sharp({ create: { width: S, height: S, channels: 3, background: { r: 40, g: 40, b: 42 } } })
    .composite([...tiles, { input: Buffer.from(svg) }])
    .png().toFile('.preview/road-composite.png');
  console.log('road composite: photo tile = ' + tw + 'x' + th + ' px of ' + S + ' (= ' + ROAD_TILE_M + ' m across a ' + ROAD_W + ' m carriageway, ' + ROAD_L + ' m long)');
}

// ---- grass: 4x4 photo tiles with per-tile hue/brightness drift
{
  const S = 1024, N = 4, cell = S / N;
  const tiles = [];
  let seed = 90210;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  // photo tiles first, then soft radial drift blobs (mirrors bakeGrassMacro)
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      tiles.push({ input: await sharp(T + 'grass_color.jpg').resize(cell, cell).toBuffer(), left: i * cell, top: j * cell });
    }
  }
  const blobs = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const cx = (i + 0.25 + rnd() * 0.5) * cell, cy = (j + 0.25 + rnd() * 0.5) * cell;
      const rad = cell * (0.55 + rnd() * 0.55);
      const hue = (rnd() - 0.5) * 0.10, light = 0.9 + rnd() * 0.22;
      blobs.push({ cx, cy, rad, hue, light });
    }
  }
  const defs = blobs.map((b, k) => {
    const c1 = b.hue > 0 ? `rgba(196,204,124,${Math.abs(b.hue) * 1.5})` : `rgba(58,104,58,${Math.abs(b.hue) * 1.8})`;
    const c2 = b.light < 1 ? `rgba(22,42,18,${(1 - b.light) * 1.1})` : `rgba(214,222,152,${(b.light - 1) * 1.0})`;
    return `<radialGradient id="h${k}"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c1.replace(/,[^,]*\)/, ',0)')}"/></radialGradient>
            <radialGradient id="l${k}"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c2.replace(/,[^,]*\)/, ',0)')}"/></radialGradient>`;
  }).join('');
  const circles = blobs.map((b, k) =>
    `<circle cx="${b.cx}" cy="${b.cy}" r="${b.rad}" fill="url(#h${k})"/><circle cx="${b.cx}" cy="${b.cy}" r="${b.rad}" fill="url(#l${k})"/>`).join('');
  tiles.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs>${defs}</defs>${circles}</svg>`) });
  await sharp({ create: { width: S, height: S, channels: 3, background: { r: 60, g: 90, b: 50 } } })
    .composite(tiles).png().toFile('.preview/grass-macro.png');
  console.log('grass macro: ' + N + 'x' + N + ' tiles, each ' + GRASS_TILE_M + ' m -> ' + N * GRASS_TILE_M + ' m per repeat');
}
console.log('wrote .preview/road-composite.png and .preview/grass-macro.png');
