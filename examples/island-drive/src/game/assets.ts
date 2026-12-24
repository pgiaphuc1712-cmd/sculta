import {
  DataTexture, EquirectangularReflectionMapping, FloatType, ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter,
  NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, type Group, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const images = {
  ...import.meta.glob('../assets/tex/*.jpg', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob('../assets/fac/*.jpg', { eager: true, query: '?url', import: 'default' }),
  ...import.meta.glob('../assets/sky/*.jpg', { eager: true, query: '?url', import: 'default' }),
} as Record<string, string>;
const hdrs = import.meta.glob('../assets/sky/*.hdr', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const cars = import.meta.glob('../assets/car/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const key = (p: string) => p.split('/').pop()!.replace(/\.\w+$/, '');

export type SkyId = 'day' | 'sunset' | 'overcast' | 'night';
export interface SkyData { env: DataTexture; sun: Vector3; horizon: Vector3 }
export interface Assets { tex: Record<string, Texture>; sky: Record<SkyId, SkyData>; car: Record<string, Group> }

function prepareSky(t: DataTexture): SkyData {
  const { data, width: w, height: h } = t.image as unknown as { data: Float32Array; width: number; height: number };
  let best = -1, bi = 0, bj = 0;
  const hz = new Vector3();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 4, l = data[k] + data[k + 1] + data[k + 2];
    if (l > best && j < h * 0.495) { best = l; bi = i; bj = j; }
  }
  // HDRLoader flips nothing: row 0 is the zenith.
  const row = Math.floor(h * 0.475);
  for (let i = 0; i < w; i++) { const k = (row * w + i) * 4; hz.x += Math.min(data[k], 3) / w; hz.y += Math.min(data[k + 1], 3) / w; hz.z += Math.min(data[k + 2], 3) / w; }
  const u = (bi + 0.5) / w, v = 1 - (bj + 0.5) / h;
  const phi = (u - 0.5) * Math.PI * 2, th = (v - 0.5) * Math.PI;
  const sun = new Vector3(Math.cos(phi) * Math.cos(th), Math.sin(th), Math.sin(phi) * Math.cos(th));
  // Image based light: sun is removed (a real light replaces it) and the lower half becomes ground bounce.
  const cap = 6;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 4;
    for (let c = 0; c < 3; c++) data[k + c] = Math.min(data[k + c], cap);
    if (j > h * 0.5) {
      const f = Math.min(1, (j - h * 0.5) / (h * 0.02));
      data[k] += (hz.x * 0.24 - data[k]) * f; data[k + 1] += (hz.y * 0.23 - data[k + 1]) * f; data[k + 2] += (hz.z * 0.19 - data[k + 2]) * f;
    }
  }
  t.mapping = EquirectangularReflectionMapping; t.needsUpdate = true;
  return { env: t, sun, horizon: hz };
}

export async function loadAssets(progress: (f: number) => void): Promise<Assets> {
  const out: Assets = { tex: {}, sky: {} as Assets['sky'], car: {} };
  const bmp = new ImageBitmapLoader(); bmp.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const hdr = new HDRLoader().setDataType(FloatType);
  const jobs: (() => Promise<void>)[] = [];
  for (const [p, url] of Object.entries(images)) jobs.push(async () => {
    const t = new Texture(await bmp.loadAsync(url)), n = key(p), sky = p.includes('/sky/');
    t.flipY = false;
    t.colorSpace = /_[nmr]$/.test(n) ? NoColorSpace : SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = sky ? LinearFilter : LinearMipmapLinearFilter; t.generateMipmaps = !sky;
    t.anisotropy = sky ? 1 : 8; t.needsUpdate = true;
    out.tex[n] = t;
  });
  for (const [p, url] of Object.entries(hdrs)) jobs.push(async () => { out.sky[key(p) as SkyId] = prepareSky((await hdr.loadAsync(url)) as DataTexture); });
  // This archive ships JPG skies instead of HDRs: synthesise a float env from
  // each photo (brightest region = sun, so prepareSky still finds it).
  for (const [p, url] of Object.entries(images)) {
    if (!p.includes('/sky/')) continue;
    jobs.push(async () => {
      const img = new Image(); img.src = url; await img.decode();
      const w = 512, h = 256, cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx = cv.getContext('2d')!; cx.drawImage(img, 0, 0, w, h);
      const src = cx.getImageData(0, 0, w, h).data;
      const k = key(p), boost = k === 'night' ? 0.5 : k === 'overcast' ? 1.6 : 3;
      const data = new Float32Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const o = i * 4, lin = (v: number) => Math.pow(v / 255, 2.2) * boost;
        data[o] = lin(src[o]); data[o + 1] = lin(src[o + 1]); data[o + 2] = lin(src[o + 2]); data[o + 3] = 1;
      }
      out.sky[k as SkyId] = prepareSky(new DataTexture(data, w, h, RGBAFormat, FloatType));
    });
  }
  for (const [p, url] of Object.entries(cars)) jobs.push(async () => { out.car[key(p)] = (await gltf.loadAsync(url)).scene as unknown as Group; });
  let done = 0; const total = jobs.length;
  const worker = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) { await j(); progress(++done / total); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}
