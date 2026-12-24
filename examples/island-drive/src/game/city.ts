import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, CustomBlending, CylinderGeometry, DstColorFactor, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OneFactor, PlaneGeometry, Quaternion, RepeatWrapping, SphereGeometry, SRGBColorSpace, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Assets } from './assets';
import { CITY_Y, CURB, PITCH, rng, ROAD_HW, STREETS, type World } from './layout';
import { GB } from './terrain';

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const NAMES = ['NORTHLINE', 'Café Miro', 'HALDEN & CO', 'Pharmacy', 'ATELIER 9', 'Bright Books', 'KAIYO SUSHI', 'Corner Deli', 'VELO WORKS', 'Lumen Optics', 'Rosso Trattoria', 'MERIDIAN BANK', 'Print House', 'OAK & IRON', 'Florist', 'The Reading Room'];
const TONE = ['#2c3236', '#5a3027', '#23372f', '#3a3a3c', '#6d6250', '#1f2b3d', '#4a4038', '#30343a'];

function shopTextures() {
  const W = 2048, H = 512, n = 8, cw = W / n;
  const paint = (glow: boolean) => (c: CanvasRenderingContext2D) => {
    const R = rng(17);
    c.fillStyle = glow ? '#000' : '#6b665f'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const x = i * cw, tone = TONE[i % TONE.length], warm = R() < 0.7, lit = R() < 0.85;
      if (!glow) { c.fillStyle = tone; c.fillRect(x + 14, 60, cw - 28, H - 60); }
      const win = (a: number, b: number, w: number, h: number) => {
        const g = c.createLinearGradient(0, b, 0, b + h);
        if (glow) { g.addColorStop(0, lit ? (warm ? '#ffd9a0' : '#e6efff') : '#0a0a0a'); g.addColorStop(1, lit ? (warm ? '#8a5a2c' : '#7486a0') : '#050505'); }
        else { g.addColorStop(0, '#2d353b'); g.addColorStop(1, '#14181b'); }
        c.fillStyle = g; c.fillRect(a, b, w, h);
        for (let k = 0; k < 9; k++) { // shelves and silhouettes
          const sx = a + R() * w * 0.9, sh = h * (0.15 + R() * 0.4), sw = 6 + R() * 22;
          c.fillStyle = glow ? 'rgba(20,12,8,.55)' : `rgba(${90 + R() * 90},${80 + R() * 80},${70 + R() * 70},.35)`;
          c.fillRect(sx, b + h - sh, Math.min(sw, a + w - sx), sh);
        }
        if (!glow) { c.strokeStyle = 'rgba(200,205,210,.35)'; c.lineWidth = 3; c.strokeRect(a, b, w, h); }
      };
      const door = i % 2 ? x + 34 : x + cw - 92;
      win(i % 2 ? x + 106 : x + 30, 190, cw - 136, 262);
      win(door, 190, 58, 306);
      if (!glow) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x + 14, 160, cw - 28, 12); c.fillStyle = '#9b968c'; c.fillRect(x, 0, 14, H); c.fillRect(x + cw - 14, 0, 14, H); c.fillStyle = '#8d887e'; c.fillRect(x, 28, cw, 30); }
      c.font = `600 ${i % 3 ? 34 : 38}px Georgia, serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = glow ? (lit ? '#ffe9c8' : '#111') : '#e9e2d2'; c.fillText(NAMES[i % NAMES.length], x + cw / 2, 116, cw - 48);
    }
  };
  return { d: canvas(W, H, paint(false)), e: canvas(W, H, paint(true)) };
}

function houseTextures() {
  const wall = (glow: boolean) => canvas(512, 256, (c) => {
    c.fillStyle = glow ? '#000' : '#fff'; c.fillRect(0, 0, 512, 256);
    if (!glow) for (let y = 0; y < 256; y += 9) { c.fillStyle = 'rgba(60,60,70,.13)'; c.fillRect(0, y, 512, 2); }
    for (let i = 0; i < 4; i++) {
      const x = i * 128 + 36;
      if (!glow) { c.fillStyle = '#f2efe8'; c.fillRect(x - 7, 53, 70, 118); }
      c.fillStyle = glow ? (i === 2 ? '#111' : '#ffcf8f') : '#26313a'; c.fillRect(x, 60, 56, 104);
      if (!glow) { const g = c.createLinearGradient(x, 60, x + 56, 164); g.addColorStop(0, 'rgba(190,215,235,.55)'); g.addColorStop(1, 'rgba(190,215,235,0)'); c.fillStyle = g; c.fillRect(x, 60, 56, 104); }
      c.fillStyle = glow ? '#000' : '#f2efe8'; c.fillRect(x + 26, 60, 4, 104); c.fillRect(x, 108, 56, 4);
    }
  });
  const roof = canvas(256, 256, (c) => {
    const R = rng(5);
    for (let y = 0; y < 256; y += 16) for (let x = -8; x < 256; x += 16) { const v = 70 + R() * 40; c.fillStyle = `rgb(${v * 1.05},${v * 0.92},${v * 0.86})`; c.fillRect(x + (y % 32 ? 8 : 0), y, 15, 15); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x, y + 14, 16, 2); }
  });
  return { d: wall(false), e: wall(true), roof };
}

export interface CityFx { emissive: { m: MeshStandardMaterial; day: number; night: number }[]; pool: MeshBasicMaterial; lampHead: MeshStandardMaterial; signals: MeshStandardMaterial[]; rotors: InstancedMesh; turb: World['turbines'] }

/** Signal phase for a node parity: 0 = NS green, 1 = NS yellow, 2 = EW green, 3 = EW yellow */
export const phase = (t: number, parity: number) => { const u = (t + parity * 13) % 26; return u < 10.5 ? 0 : u < 13 ? 1 : u < 23.5 ? 2 : 3; };

export function buildCity(w: World, a: Assets): { group: Group; fx: CityFx } {
  const g = new Group(), T = a.tex, R = rng(812);
  const add = (geo: BufferGeometry, mat: Material, cast = true) => { const m = new Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
  const emissive: CityFx['emissive'] = [];
  const fac = [['018B', 18], ['020B', 17], ['021B', 34], ['023B', 27], ['025B', 34], ['006', 24], ['002', 28]] as const;
  const mats = fac.map(([k], i) => {
    const m = new MeshStandardMaterial({ map: T[k + '_d'], normalMap: T[k + '_n'], roughnessMap: T[k + '_m'], metalnessMap: T[k + '_m'], roughness: i > 2 ? 0.75 : 1, metalness: i === 5 || i === 6 ? 0.9 : 0.75, envMapIntensity: 1.1 });
    if (i === 3 || i === 4) m.color.setScalar(1.7);
    if (T[k + '_e']) { m.emissiveMap = T[k + '_e']; m.emissive.set(0xffffff); emissive.push({ m, day: i === 2 || i === 3 || i === 4 ? 0.1 : 0, night: 1.15 }); }
    return m;
  });
  const shop = shopTextures();
  const shopM = new MeshStandardMaterial({ map: shop.d, emissiveMap: shop.e, emissive: 0xffffff, roughness: 0.45, metalness: 0.15 });
  emissive.push({ m: shopM, day: 0.12, night: 1.3 });
  const gb = mats.map(() => new GB()), sg = new GB(), roof = new GB(), metal = new GB();
  for (const b of w.buildings) {
    if (b.shop) { sg.box(b.x, b.y, b.z, b.w, b.h, b.d, 1, Math.floor(R() * 8) * 5, 1, 0, false); continue; }
    gb[b.style].box(b.x, b.y, b.z, b.w, b.h, b.d, fac[b.style][1], Math.floor(R() * 8) / 8, 1, 0, false);
    const y = b.y + b.h, t = 0.4;
    roof.box(b.x, y - 0.1, b.z, b.w - 0.2, 0.15, b.d - 0.2, 5);
    roof.box(b.x, y - 0.35, b.z + b.d / 2, b.w + 0.5, 1.2, t, 5); roof.box(b.x, y - 0.35, b.z - b.d / 2, b.w + 0.5, 1.2, t, 5);
    roof.box(b.x + b.w / 2, y - 0.35, b.z, t, 1.2, b.d, 5); roof.box(b.x - b.w / 2, y - 0.35, b.z, t, 1.2, b.d, 5);
    roof.box(b.x, b.y - 0.25, b.z, b.w + 0.5, 0.5, b.d + 0.5, 5);
    const nAC = 1 + Math.floor(R() * 4);
    for (let i = 0; i < nAC; i++) metal.box(b.x + (R() - 0.5) * b.w * 0.6, y, b.z + (R() - 0.5) * b.d * 0.6, 1.5 + R() * 4, 1 + R() * 2.4, 1.5 + R() * 3, 3);
    if (b.h > 40 && R() < 0.5) metal.box(b.x, y, b.z, 0.35, 10 + R() * 14, 0.35, 3);
  }
  gb.forEach((q, i) => q.p.length && add(q.build(), mats[i]));
  // storefront uv: 5 m tall, 8 shops over 40 m
  for (let i = 0; i < sg.u.length; i += 2) { sg.u[i] /= 40; sg.u[i + 1] /= 5; }
  add(sg.build(), shopM);
  add(roof.build(), new MeshStandardMaterial({ map: T.pave_d, color: 0xb9b6b0, roughness: 0.95 }));
  add(metal.build(), new MeshStandardMaterial({ color: 0x9aa0a4, metalness: 0.5, roughness: 0.55 }));

  // pavements, kerbs, parks
  const pave = new GB(), curb = new GB(), park = new GB(), nB = STREETS - 1, S = PITCH - ROAD_HW * 2;
  for (let i = 0; i < nB; i++) for (let j = 0; j < nB; j++) {
    const x = (i - nB / 2 + 0.5) * PITCH, z = (j - nB / 2 + 0.5) * PITCH, y = CITY_Y + CURB, h = S / 2, k = h - 0.3;
    const sq = (gb2: GB, r: number, yy: number, t: number) => gb2.quad([x - r, yy, z + r], [x + r, yy, z + r], [x + r, yy, z - r], [x - r, yy, z - r], [0, 0], [r * 2 / t, 0], [r * 2 / t, r * 2 / t], [0, r * 2 / t]);
    sq(pave, k, y, 3.2);
    const c0 = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
    for (let q = 0; q < 4; q++) {
      const A = c0[q], B = c0[(q + 1) % 4], P = (c: number[], r: number, yy: number) => [x + c[0] * r, yy, z + c[1] * r];
      curb.quad(P(A, h, CITY_Y - 0.05), P(B, h, CITY_Y - 0.05), P(B, h - 0.03, y), P(A, h - 0.03, y)); curb.quad(P(A, h - 0.03, y), P(B, h - 0.03, y), P(B, k, y), P(A, k, y));
    }
    if (w.parks.has(i * 16 + j)) for (const s of [-1, 1]) for (const t of [-1, 1]) {
      const r = 16, cx = x + s * 18.5, cz = z + t * 18.5, yy = y + 0.03;
      park.quad([cx - r, yy, cz + r], [cx + r, yy, cz + r], [cx + r, yy, cz - r], [cx - r, yy, cz - r], [0, 0], [6.4, 0], [6.4, 6.4], [0, 6.4]);
    }
  }
  add(pave.build(), new MeshStandardMaterial({ map: T.pave_d, normalMap: T.pave_n, color: 0xd2d0cc, roughness: 0.88 }), false);
  add(curb.build(), new MeshStandardMaterial({ color: 0xa7a59f, roughness: 0.9 }), false);
  add(park.build(), new MeshStandardMaterial({ map: T.grass_d, normalMap: T.grass_n, roughness: 1 }), false);

  // houses
  const ht = houseTextures(), wall = [0xe9e2d3, 0xc8d0d2, 0xb9543f, 0xd9c08c, 0x8fa39a].map((c) => {
    const m = new MeshStandardMaterial({ map: ht.d, emissiveMap: ht.e, emissive: 0xffffff, color: c, roughness: 0.85 }); emissive.push({ m, day: 0, night: 1.1 }); return m;
  });
  const wg = wall.map(() => new GB()), rg = new GB();
  for (const h of w.houses) {
    const c = Math.cos(h.yaw), s = Math.sin(h.yaw), q = wg[h.col], from = q.u.length;
    q.box(h.x, h.y - 1.2, h.z, h.w, h.h + 1.2, h.d, 1, 0, c, s, false);
    for (let i = from; i < q.u.length; i += 2) { q.u[i] /= 10; q.u[i + 1] = (q.u[i + 1] - 1.2) / 3.2; }
    const P = (x: number, y: number, z: number) => [h.x + x * c + z * s, h.y + y, h.z - x * s + z * c], X = h.w / 2, Z = h.d / 2, t = h.h + h.d * 0.42, o = 0.55, dy = o * 0.84;
    rg.quad(P(-X - o, h.h - dy, Z + o), P(X + o, h.h - dy, Z + o), P(X + o, t, 0), P(-X - o, t, 0), [0, 0], [h.w / 3, 0], [h.w / 3, 2], [0, 2]);
    rg.quad(P(X + o, h.h - dy, -Z - o), P(-X - o, h.h - dy, -Z - o), P(-X - o, t, 0), P(X + o, t, 0), [0, 0], [h.w / 3, 0], [h.w / 3, 2], [0, 2]);
    q.quad(P(X, h.h, Z), P(X, h.h, -Z), P(X, t - 0.05, 0), P(X, t - 0.05, 0), [0, 0], [0.02, 0], [0.02, 0.05], [0, 0.05]);
    q.quad(P(-X, h.h, -Z), P(-X, h.h, Z), P(-X, t - 0.05, 0), P(-X, t - 0.05, 0), [0, 0], [0.02, 0], [0.02, 0.05], [0, 0.05]);
  }
  wg.forEach((q, i) => q.p.length && add(q.build(), wall[i]));
  if (rg.p.length) add(rg.build(), new MeshStandardMaterial({ map: ht.roof, roughness: 0.9, side: 2 }));

  // street lamps
  const pole = new CylinderGeometry(0.06, 0.1, 7.6, 8); pole.translate(0, 3.8, 0);
  const arm = new CylinderGeometry(0.045, 0.05, 2.3, 6); arm.rotateZ(-Math.PI / 2 + 0.12); arm.translate(-1.1, 7.7, 0);
  const headG = new GB(); headG.box(-2.35, 7.78, 0, 0.75, 0.12, 0.3);
  const lampG = mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed(), headG.build().toNonIndexed()])!;
  const glowG = new PlaneGeometry(0.62, 0.22); glowG.rotateX(Math.PI / 2); glowG.translate(-2.35, 7.77, 0);
  const lampM = new MeshStandardMaterial({ color: 0x3d4245, metalness: 0.7, roughness: 0.45 });
  const lampHead = new MeshStandardMaterial({ color: 0x888888, emissive: 0xffd2a0, emissiveIntensity: 0 });
  const NL = w.lamps.length, iP = new InstancedMesh(lampG, lampM, NL), iH = new InstancedMesh(glowG, lampHead, NL);
  const poolT = canvas(128, 128, (c) => { const q = c.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.35, 'rgba(150,150,150,1)'); q.addColorStop(1, 'rgba(0,0,0,1)'); c.fillStyle = q; c.fillRect(0, 0, 128, 128); });
  // Multiplies what is already on the ground, so asphalt grain and markings stay visible under the light.
  const pool = new MeshBasicMaterial({ map: poolT, color: new Color(1, 0.72, 0.42), blending: CustomBlending, blendSrc: DstColorFactor, blendDst: OneFactor, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, fog: false });
  const pg = new PlaneGeometry(26, 26); pg.rotateX(-Math.PI / 2);
  const iL = new InstancedMesh(pg, pool, NL);
  const m4 = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), v = new Vector3(), one = new Vector3(1, 1, 1);
  w.lamps.forEach((l, i) => {
    // the arm reaches over the road, i.e. local -x rotated by yaw
    const yaw = l.yaw === 0 ? Math.PI : l.yaw === Math.PI ? 0 : l.yaw;
    q.setFromAxisAngle(up, yaw === -Math.PI / 2 ? Math.PI / 2 : yaw === Math.PI / 2 ? -Math.PI / 2 : yaw);
    m4.compose(v.set(l.x, CITY_Y + CURB, l.z), q, one); iP.setMatrixAt(i, m4); iH.setMatrixAt(i, m4);
    const o = new Vector3(-2.35, 0.03, 0).applyQuaternion(q); m4.makeTranslation(l.x + o.x, CITY_Y + CURB + 0.03, l.z + o.z); iL.setMatrixAt(i, m4);
  });
  iP.castShadow = true; iL.renderOrder = 2; g.add(iP, iH, iL);

  // traffic signals: far right corner of each approach
  const N2 = STREETS, posts: Matrix4[] = [], bulbs: Matrix4[][] = Array.from({ length: 12 }, () => []);
  for (let i = 0; i < N2; i++) for (let j = 0; j < N2; j++) for (let d = 0; d < 4; d++) {
    const dx = [1, 0, -1, 0][d], dz = [0, 1, 0, -1][d];
    const pi = i - dx, pj = j - dz; if (pi < 0 || pj < 0 || pi >= N2 || pj >= N2) continue;
    const X = (i - 4) * PITCH + dx * 9.2 - dz * 9.2, Z = (j - 4) * PITCH + dz * 9.2 + dx * 9.2;
    q.setFromAxisAngle(up, Math.atan2(-dx, -dz));
    const M = new Matrix4().compose(new Vector3(X, CITY_Y, Z), q.clone(), one); posts.push(M);
    const par = (i + j) % 2, ns = d % 2;
    for (let c = 0; c < 3; c++) for (const bx of [0, -4.3]) bulbs[par * 6 + ns * 3 + c].push(M.clone().multiply(new Matrix4().makeTranslation(bx, (bx ? 5.55 : 3.35) - c * 0.32, 0.17)));
  }
  const sg2 = new GB(); sg2.box(0, 0, 0, 0.16, 5.8, 0.16); sg2.box(-2.2, 5.6, 0, 4.4, 0.1, 0.1); sg2.box(0, 2.5, 0.02, 0.34, 1.06, 0.26); sg2.box(-4.3, 4.7, 0.02, 0.34, 1.06, 0.26);
  const iS = new InstancedMesh(sg2.build(), new MeshStandardMaterial({ color: 0x23272a, roughness: 0.6, metalness: 0.4 }), posts.length);
  posts.forEach((m, i) => iS.setMatrixAt(i, m)); iS.castShadow = true; g.add(iS);
  const bulbG = new SphereGeometry(0.115, 10, 8); bulbG.scale(1, 1, 0.5);
  const cols = [0xff2412, 0xffa010, 0x18ff6a], signals: MeshStandardMaterial[] = [];
  bulbs.forEach((l, k) => { const m = new MeshStandardMaterial({ color: 0x111111, emissive: cols[k % 3] }); signals.push(m); const im = new InstancedMesh(bulbG, m, l.length); l.forEach((x, i) => im.setMatrixAt(i, x)); g.add(im); });

  // wind turbines
  const tower = new CylinderGeometry(0.9, 1.7, 56, 20); tower.translate(0, 28, 0);
  const nac = new CylinderGeometry(1.2, 1.4, 6, 14); nac.rotateX(Math.PI / 2); nac.translate(0, 56.5, 0.5);
  const white = new MeshStandardMaterial({ color: 0xe8ebec, roughness: 0.4 });
  const iT = new InstancedMesh(mergeGeometries([tower, nac])!, white, w.turbines.length);
  const blade = new CylinderGeometry(0.15, 0.75, 27, 8); blade.scale(1, 1, 0.22); blade.translate(0, 14, 0);
  const rotG = mergeGeometries([0, 1, 2].map((k) => blade.clone().rotateZ((k * Math.PI * 2) / 3)))!;
  const rotors = new InstancedMesh(rotG, white, w.turbines.length); rotors.frustumCulled = false;
  w.turbines.forEach((t, i) => { q.setFromAxisAngle(up, t.yaw); iT.setMatrixAt(i, m4.compose(v.set(t.x, t.y, t.z), q, one)); });
  iT.castShadow = true; g.add(iT, rotors);
  return { group: g, fx: { emissive, pool, lampHead, signals, rotors, turb: w.turbines } };
}

const mm = new Matrix4(), qq = new Quaternion(), qr = new Quaternion(), vv = new Vector3(), oo = new Vector3(1, 1, 1), YY = new Vector3(0, 1, 0), ZZ = new Vector3(0, 0, 1);
export function updateCity(fx: CityFx, t: number, night: number) {
  for (const e of fx.emissive) e.m.emissiveIntensity = e.day + (e.night - e.day) * night;
  const lit = Math.max(0, night - 0.25) / 0.75; fx.pool.color.setRGB(26 * lit, 18.5 * lit, 11 * lit); fx.pool.visible = lit > 0.02;
  fx.lampHead.emissiveIntensity = night * 14;
  for (let par = 0; par < 2; par++) {
    const p = phase(t, par);
    for (let ns = 0; ns < 2; ns++) {
      const s = ns ? (p === 0 ? 2 : p === 1 ? 1 : 0) : p === 2 ? 2 : p === 3 ? 1 : 0;
      for (let c = 0; c < 3; c++) fx.signals[par * 6 + ns * 3 + c].emissiveIntensity = c === s ? 5 : 0.03;
    }
  }
  fx.turb.forEach((k, i) => {
    qq.setFromAxisAngle(YY, k.yaw); qr.setFromAxisAngle(ZZ, t * 1.1 + i * 1.3); vv.set(0, 0, 3.9).applyQuaternion(qq);
    fx.rotors.setMatrixAt(i, mm.compose(vv.set(k.x + vv.x, k.y + 56.5, k.z + vv.z), qq.multiply(qr), oo));
  });
  fx.rotors.instanceMatrix.needsUpdate = true;
}
export { AdditiveBlending };
