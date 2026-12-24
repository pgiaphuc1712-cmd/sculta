// Visual check for facadeTextures(): node has no canvas, so this installs a
// recording 2D context, runs the REAL facadeTextures() from src/world.js,
// converts the captured draw calls to SVG and rasterizes with sharp.
// Output: .preview/facades-color.png + .preview/facades-emissive.png
// (grid order: 0 glass, 1 concrete, 2 brick / 3 industrial, 4 historic, 5 warehouse)
import fs from 'node:fs';
import sharp from 'sharp';

const f1 = (n) => Math.round(n * 10) / 10;
function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
function parseColor(c) {
  if (typeof c !== 'string') return null;
  let m = c.match(/^rgba\(([^)]+)\)$/);
  if (m) { const p = m[1].split(',').map(Number); return [`rgb(${p[0]},${p[1]},${p[2]})`, p[3]]; }
  m = c.match(/^hsl\(([^)]+)\)$/);
  if (m) { const p = m[1].split(',').map(Number); const [r, g, b] = hslToRgb(p[0], p[1], p[2]); return [`rgb(${r},${g},${b})`, 1]; }
  return [c, 1];
}
class Grad {
  constructor(kind, x0, y0, x1, y1, r1) { Object.assign(this, { kind, x0, y0, x1, y1, r1, stops: [] }); }
  addColorStop(o, c) { this.stops.push([o, c]); }
}
class RecCtx {
  constructor(cv) {
    this.cv = cv;
    this.fillStyle = '#000'; this.strokeStyle = '#000';
    this.lineWidth = 1; this.globalAlpha = 1;
    this.path = []; this.ellipseP = null;
  }
  _paint(style) {
    if (style instanceof Grad) {
      if (style._id === undefined) {
        style._id = 'g' + this.cv._defs.length;
        const stops = style.stops.map(([o, c]) => {
          const pc = parseColor(c) || [c, 1];
          return `<stop offset="${o}" stop-color="${pc[0]}" stop-opacity="${f1(pc[1])}"/>`;
        }).join('');
        this.cv._defs.push(style.kind === 'r'
          ? `<radialGradient id="${style._id}" gradientUnits="userSpaceOnUse" cx="${f1(style.x1)}" cy="${f1(style.y1)}" r="${f1(style.r1)}">${stops}</radialGradient>`
          : `<linearGradient id="${style._id}" gradientUnits="userSpaceOnUse" x1="${f1(style.x0)}" y1="${f1(style.y0)}" x2="${f1(style.x1)}" y2="${f1(style.y1)}">${stops}</linearGradient>`);
      }
      return [`url(#${style._id})`, 1];
    }
    return parseColor(style) || [style, 1];
  }
  fillRect(x, y, w, h) {
    const [fill, ao] = this._paint(this.fillStyle);
    this.cv._body.push(`<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="${fill}" fill-opacity="${f1(ao * this.globalAlpha)}"/>`);
  }
  drawImage(img, s0, s1, sw, sh, x, y, w, h) {
    this.cv._body.push(`<image href="${img._uri}" x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" preserveAspectRatio="none" opacity="${f1(this.globalAlpha)}"/>`);
  }
  createLinearGradient(x0, y0, x1, y1) { return new Grad('l', x0, y0, x1, y1); }
  createRadialGradient(x0, y0, r0, x1, y1, r1) { return new Grad('r', x0, y0, x1, y1, r1); }
  beginPath() { this.path = []; this.ellipseP = null; }
  moveTo(x, y) { this.path.push(['M', x, y]); }
  lineTo(x, y) { this.path.push(['L', x, y]); }
  closePath() { this.path.push(['Z']); }
  ellipse(x, y, rx, ry) { this.ellipseP = [x, y, rx, ry]; }
  _pathD() { return this.path.map(([t, x, y]) => t === 'Z' ? 'Z' : `${t}${f1(x)},${f1(y)}`).join(' '); }
  fill() {
    const [fill, ao] = this._paint(this.fillStyle);
    if (this.ellipseP) {
      const [x, y, rx, ry] = this.ellipseP;
      this.cv._body.push(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${fill}" fill-opacity="${f1(ao * this.globalAlpha)}"/>`);
    } else if (this.path.length) {
      this.cv._body.push(`<path d="${this._pathD()}" fill="${fill}" fill-opacity="${f1(ao * this.globalAlpha)}"/>`);
    }
    this.path = []; this.ellipseP = null;
  }
  stroke() {
    const [col, ao] = this._paint(this.strokeStyle);
    if (this.ellipseP) {
      const [x, y, rx, ry] = this.ellipseP;
      this.cv._body.push(`<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="none" stroke="${col}" stroke-opacity="${f1(ao * this.globalAlpha)}" stroke-width="${this.lineWidth}"/>`);
    } else if (this.path.length) {
      this.cv._body.push(`<path d="${this._pathD()}" fill="none" stroke="${col}" stroke-opacity="${f1(ao * this.globalAlpha)}" stroke-width="${this.lineWidth}"/>`);
    }
    this.path = []; this.ellipseP = null;
  }
}
class FakeCanvas {
  constructor() { this.width = 0; this.height = 0; this._body = []; this._defs = []; this._ctx = new RecCtx(this); }
  getContext() { return this._ctx; }
  svg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><defs>${this._defs.join('')}</defs>${this._body.join('')}</svg>`;
  }
}
function photoImg(file) {
  const uri = 'data:image/jpeg;base64,' + fs.readFileSync(file).toString('base64');
  return { width: 1024, height: 1024, _uri: uri };
}
const set = (base) => ({
  map: { image: photoImg(`assets/textures/${base}_color.jpg`) },
  normalMap: { image: photoImg(`assets/textures/${base}_normal.jpg`) },
  roughnessMap: { image: photoImg(`assets/textures/${base}_roughness.jpg`) },
});
const P = {
  concrete: set('concrete'),
  walls: {
    brick: set('brick'),
    plaster: set('plaster'),
    glass: { ...set('glass'), metalnessMap: { image: photoImg('assets/textures/glass_metalness.jpg') } },
  },
};
globalThis.document = { createElement: () => new FakeCanvas() };
const { facadeTextures } = await import('../src/world.js');

async function sheet(which) {
  const W = 512, tiles = [];
  for (let k = 0; k < 6; k++) {
    const t = facadeTextures(k, P);
    const tex = which === 'color' ? t.map : t.emissiveMap;
    let buf;
    if (tex.image instanceof FakeCanvas) {
      buf = await sharp(Buffer.from(tex.image.svg())).resize(W, W).png().toBuffer();
    } else {
      buf = await sharp(Buffer.from(tex.image._uri.split(',')[1], 'base64')).resize(W, W).png().toBuffer();
    }
    tiles.push({ input: buf, left: (k % 3) * W, top: Math.floor(k / 3) * W });
  }
  const out = `.preview/facades-${which}.png`;
  await sharp({ create: { width: W * 3, height: W * 2, channels: 3, background: '#191919' } })
    .composite(tiles).png().toFile(out);
  console.log('wrote', out);
}
await sheet('color');
await sheet('emissive');
