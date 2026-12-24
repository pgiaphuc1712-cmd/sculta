import {
  BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, Group, Matrix4, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry,
  RGFormat, ShaderMaterial, Sphere, Vector2, Vector3, type Camera, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Assets } from './assets';
import { CELL, CITY_HALF, CITY_Y, HALF, N, PITCH, ROAD_HW, STREETS, type World } from './layout';

/** Uniforms shared by every custom shader in the world. */
export const U = {
  uWet: { value: 0 }, uTime: { value: 0 }, uNight: { value: 0 }, uCam: { value: new Vector3() },
  uFogC: { value: new Color() }, uFogD: { value: 0.0003 }, uSun: { value: new Vector3(0, 1, 0) }, uSunC: { value: new Color() },
  uSky: { value: null as Texture | null }, uSkyK: { value: 1 }, uHeight: { value: null as Texture | null }, uSkyT: { value: new Color(1, 1, 1) },
  tRef: { value: null as Texture | null }, uRefM: { value: new Matrix4() }, uRefK: { value: 0 },
};
type Shader = WebGLProgramParametersWithUniforms;

/** Builds indexed geometry from quads. */
export class GB {
  p: number[] = []; n: number[] = []; u: number[] = []; i: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], ua = [0, 0], ub = [1, 0], uc = [1, 1], ud = [0, 1]) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let x = e1[1] * e2[2] - e1[2] * e2[1], y = e1[2] * e2[0] - e1[0] * e2[2], z = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    const k = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d); for (let q = 0; q < 4; q++) this.n.push(x, y, z);
    this.u.push(...ua, ...ub, ...uc, ...ud); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /** Box with uv in metres / tile. c,s rotate about y. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, tile = 1, off = 0, c = 1, s = 0, top = true) {
    const P = (x: number, y: number, z: number) => [cx + x * c + z * s, y, cz - x * s + z * c];
    const X = w / 2, Z = d / 2, y1 = y0 + h, v0 = 0, v1 = h / tile;
    const side = (a: number[], b: number[], len: number, o: number) =>
      this.quad(P(a[0], y0, a[1]), P(b[0], y0, b[1]), P(b[0], y1, b[1]), P(a[0], y1, a[1]), [o, v0], [o + len / tile, v0], [o + len / tile, v1], [o, v1]);
    side([-X, Z], [X, Z], w, off); side([X, Z], [X, -Z], d, off + 0.25); side([X, -Z], [-X, -Z], w, off + 0.5); side([-X, -Z], [-X, Z], d, off + 0.75);
    if (top) this.quad(P(-X, y1, Z), P(X, y1, Z), P(X, y1, -Z), P(-X, y1, -Z), [0, 0], [w / tile, 0], [w / tile, d / tile], [0, d / tile]);
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.u), 2));
    g.setIndex(this.i.length > 65535 ? new BufferAttribute(new Uint32Array(this.i), 1) : this.i);
    return g;
  }
}

const NOISE = /* glsl */ `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
`;
const V_HEAD = 'varying vec3 vW;varying vec3 vWN;\n';
const V_BODY = '#include <worldpos_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vWN=normal;';

export function heightTexture(w: World) {
  const d = new Float32Array(N * N * 2);
  for (let i = 0; i < N * N; i++) { d[i * 2] = w.grassH[i]; d[i * 2 + 1] = w.grassM[i]; }
  const t = new DataTexture(d, N, N, RGFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter; t.needsUpdate = true;
  U.uHeight.value = t;
}

const CH = 64;
export class Terrain {
  group = new Group();
  private chunks: { m: Mesh; x: number; z: number; lod: number }[] = [];
  private index: BufferAttribute[] = [];
  constructor(w: World, a: Assets) {
    const T = a.tex;
    const mat = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    mat.onBeforeCompile = (s: Shader) => {
      Object.assign(s.uniforms, { uWet: U.uWet, tG: { value: T.grass_d }, tGn: { value: T.grass_n }, tG2: { value: T.grass2_d }, tR: { value: T.rock_d }, tRn: { value: T.rock_n }, tS: { value: T.sand_d }, tF: { value: T.forest_d } });
      s.vertexShader = V_HEAD + 'attribute float aF;varying float vF;\n' + s.vertexShader.replace('#include <worldpos_vertex>', V_BODY + 'vF=aF;');
      s.fragmentShader = V_HEAD + 'varying float vF;uniform float uWet;uniform sampler2D tG,tGn,tG2,tR,tRn,tS,tF;float gRough;vec3 gN;\n' + NOISE + s.fragmentShader
        .replace('#include <map_fragment>', /* glsl */ `
          vec3 wn=normalize(vWN); vec2 p=vW.xz; float dist=length(cameraPosition-vW);
          float n1=vn(p*.013), n2=vn(p*.09), n3=vn(p*.6);
          float farK=smoothstep(30.,260.,dist);
          vec3 g=mix(texture2D(tG,p*.21).rgb,texture2D(tG,p*.031+.3).rgb,farK*.75+.1);
          vec3 g2=mix(texture2D(tG2,p*.17).rgb,texture2D(tG2,p*.027).rgb,farK*.75+.1);
          vec3 gr=mix(g*vec3(1.2,1.22,1.3),g2*vec3(.70,.92,.50),smoothstep(.4,.85,n1*.65+n2*.35));
          gr*=.75+.5*n2*.6+.2*n1;
          vec3 fo=mix(texture2D(tF,p*.19).rgb,texture2D(tF,p*.03).rgb,farK*.6)*vec3(.72,.82,.62);
          gr=mix(gr,fo,smoothstep(.45,.95,vF)*(.55+.45*n2)*.8);
          vec3 sa=mix(texture2D(tS,p*.2).rgb,texture2D(tS,p*.04).rgb,.4)*vec3(1.42,1.32,1.12);
          vec3 bw=pow(abs(wn),vec3(5.)); bw/=bw.x+bw.y+bw.z;
          vec3 rk=texture2D(tR,vW.zy*.09).rgb*bw.x+texture2D(tR,p*.09).rgb*bw.y+texture2D(tR,vW.xy*.09).rgb*bw.z;
          rk=mix(rk,texture2D(tR,vW.zy*.021+vW.xy*.004).rgb,.35);
          rk=mix(vec3(dot(rk,vec3(.33))),rk,.42)*vec3(.98,.95,.92);
          float sl=1.-wn.y;
          float kr=smoothstep(.13,.27,sl+(n2-.5)*.09+(n3-.5)*.04+smoothstep(150.,260.,vW.y)*.12);
          float ks=smoothstep(5.6,3.6,vW.y+(n2-.5)*2.);
          vec3 c=mix(mix(gr,sa,ks),rk,kr);
          float wetS=max(uWet,smoothstep(1.3,.3,vW.y));
          c*=mix(1.,.62,wetS);
          diffuseColor.rgb*=c;
          gRough=mix(.96,.62,wetS);
          vec3 tg=texture2D(tGn,p*.21).xyz*2.-1., tr=texture2D(tRn,mix(p,vW.zy,step(.5,bw.x))*.09).xyz*2.-1.;
          float nk=1.-smoothstep(60.,320.,dist)*.8;
          vec2 dn=mix(tg.xy*.7*(1.-ks*.6),tr.xy*1.25,kr)*nk;
          gN=normalize(wn+vec3(dn.x,0.,-dn.y));`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
        .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);');
    };
    // one shared index per level of detail over full resolution vertices, plus a skirt to hide cracks
    const side = CH + 1, base = side * side;
    for (const st of [1, 2, 4, 8]) {
      const ix: number[] = [];
      for (let j = 0; j < CH; j += st) for (let i = 0; i < CH; i += st) {
        const a0 = j * side + i, b = a0 + st, c = a0 + st * side, d = c + st;
        ix.push(a0, c, b, b, c, d);
      }
      for (let i = 0; i < CH; i += st) {
        const e = (a0: number, b: number, sa: number, sb: number) => ix.push(a0, b, sa, b, sb, sa);
        e(i, i + st, base + i, base + i + st);
        e((CH) * side + i + st, CH * side + i, base + side + i + st, base + side + i);
        e((i + st) * side, i * side, base + side * 2 + i + st, base + side * 2 + i);
        e(i * side + CH, (i + st) * side + CH, base + side * 3 + i, base + side * 3 + i + st);
      }
      this.index.push(new BufferAttribute(new Uint16Array(ix), 1));
    }
    const H = w.height, nc = (N - 1) / CH;
    for (let cz = 0; cz < nc; cz++) for (let cx = 0; cx < nc; cx++) {
      const nv = base + side * 4, p = new Float32Array(nv * 3), nr = new Float32Array(nv * 3), f = new Float32Array(nv);
      let mn = 1e9, mx = -1e9;
      const put = (o: number, i: number, j: number, drop: number) => {
        const gx = cx * CH + i, gz = cz * CH + j, k = gz * N + gx, y = H[k];
        p[o * 3] = gx * CELL - HALF; p[o * 3 + 1] = y - drop; p[o * 3 + 2] = gz * CELL - HALF;
        const x = H[gz * N + Math.max(gx - 1, 0)] - H[gz * N + Math.min(gx + 1, N - 1)], z = H[Math.max(gz - 1, 0) * N + gx] - H[Math.min(gz + 1, N - 1) * N + gx], l = Math.hypot(x, CELL * 2, z);
        nr[o * 3] = x / l; nr[o * 3 + 1] = (CELL * 2) / l; nr[o * 3 + 2] = z / l;
        f[o] = w.forest[k]; mn = Math.min(mn, y); mx = Math.max(mx, y);
      };
      for (let j = 0; j <= CH; j++) for (let i = 0; i <= CH; i++) put(j * side + i, i, j, 0);
      for (let i = 0; i <= CH; i++) { put(base + i, i, 0, 6); put(base + side + i, i, CH, 6); put(base + side * 2 + i, 0, i, 6); put(base + side * 3 + i, CH, i, 6); }
      if (mx < -20) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('normal', new BufferAttribute(nr, 3)); g.setAttribute('aF', new BufferAttribute(f, 1));
      g.setIndex(this.index[3]);
      const x = (cx + 0.5) * CH * CELL - HALF, z = (cz + 0.5) * CH * CELL - HALF;
      g.boundingSphere = new Sphere(new Vector3(x, (mn + mx) / 2, z), Math.hypot(CH * CELL * 0.71, (mx - mn) / 2 + 6));
      const m = new Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.group.add(m); this.chunks.push({ m, x, z, lod: 3 });
    }
  }
  update(cam: Camera, q: number) {
    for (const c of this.chunks) {
      const d = Math.max(Math.abs(cam.position.x - c.x), Math.abs(cam.position.z - c.z)) - (CH * CELL) / 2;
      const l = d < 260 * q ? 0 : d < 620 * q ? 1 : d < 1300 * q ? 2 : 3;
      if (l !== c.lod) { c.lod = l; c.m.geometry.setIndex(this.index[l]); }
    }
  }
}

function roadMaterial(a: Assets) {
  const T = a.tex, mat = new MeshStandardMaterial({ roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, { uWet: U.uWet, uTime: U.uTime, tD: { value: T.road_d }, tN: { value: T.road_n }, tRo: { value: T.road_r }, tS: { value: T.sand_d }, tG: { value: T.grass_d }, tRef: U.tRef, uRefM: U.uRefM, uRefK: U.uRefK });
    s.vertexShader = V_HEAD + 'attribute vec3 aRoad;varying vec3 vR;\n' + s.vertexShader.replace('#include <worldpos_vertex>', V_BODY + 'vR=aRoad;');
    s.fragmentShader = V_HEAD + 'varying vec3 vR;uniform float uWet,uTime;uniform sampler2D tD,tN,tRo,tS,tG,tRef;uniform mat4 uRefM;uniform float uRefK;float gRough,gPud;vec3 gN;\n' + NOISE + /* glsl */ `
      float band(float x,float c,float w){float a=fwidth(x)*.75+.004;return 1.-smoothstep(w-a,w+a,abs(x-c));}
      float dash(float v,float per,float on){float a=fwidth(v)+.01;float m=abs(mod(v,per)-per*.5);return mix(1.-smoothstep(on*.5-a,on*.5+a,m),on/per,smoothstep(per*.15,per*.5,a));}
      ` + s.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 p=vW.xz; float L=vR.x,V=vR.y,len=vR.z,al=abs(L); float dist=length(cameraPosition-vW);
        float n1=vn(p*.05),n2=vn(p*.4),n4=vn(vec2(L*1.4,V*.02));
        vec3 as=mix(texture2D(tD,p*.23).rgb,texture2D(tD,p*.061+.37).rgb,.4);
        float ro=texture2D(tRo,p*.23).r;
        as*=mix(.62,.9,n1)*(.92+.16*n2);
        float lane=al<3.65?abs(al-1.9):abs(al-5.4);
        if(len>-.5){as*=1.-.16*(1.-smoothstep(.0,.35,abs(lane-.82)))*(.5+n4);as*=1.-.10*(1.-smoothstep(0.,.5,lane));}
        // sealed cracks and patches
        float cr=abs(vn(p*.32+vn(p*1.3)*.6)-.5); as*=1.-.45*(1.-smoothstep(.004,.012,cr))*smoothstep(.55,.7,n1)*(1.-smoothstep(20.,70.,dist));
        float wear=.55+.45*smoothstep(.25,.6,vn(p*2.7)*.6+vn(p*9.)*.4);
        float w=0.,y=0.;
        if(len>-.5){
          float e=len>.5?min(V,len-V):100.; float body=smoothstep(8.,8.1,e);
          y=(band(al,.17,.065))*body;
          w=band(al,3.68,.07)*dash(V,12.,4.)*body;
          if(len<.5) w+=band(al,7.25,.085);
          if(len>.5){
            float cw=step(1.4,e)*step(e,4.6);
            w+=cw*(1.-smoothstep(.24,.27,abs(mod(L+.5,1.)-.5)))*step(al,7.4);
            float side=V<len*.5?-1.:1.; w+=band(e,6.2,.22)*step(.25,L*side);
          }
        }
        as=mix(as,vec3(.72,.72,.70),clamp(w,0.,1.)*wear*.9); as=mix(as,vec3(.74,.47,.07),clamp(y,0.,1.)*wear*.92);
        float sh=smoothstep(7.75,8.25,al+(n2-.5)*.5)*step(-.5,-abs(len));
        vec3 dirt=mix(texture2D(tS,p*.3).rgb*.85,texture2D(tG,p*.21).rgb,smoothstep(8.8,10.5,al+n2));
        vec3 c=mix(as,dirt,sh);
        float pud=uWet*smoothstep(.5,.72,n1*.7+n2*.3)*(1.-sh);
        gPud=pud;c*=mix(1.,.5,uWet);
        diffuseColor.rgb*=c;
        gRough=mix(mix(.72,.98,ro),mix(.34,.05,pud),uWet*(1.-sh*.7));
        vec3 tn=texture2D(tN,p*.23).xyz*2.-1.; float nk=(1.-smoothstep(15.,90.,dist))*(1.-pud*.95)*.8;
        gN=normalize(normalize(vWN)+vec3(tn.x,0.,-tn.y)*nk);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);')
      .replace('#include <opaque_fragment>', /* glsl */ `
        if(uRefK>0.&&abs(vW.y-${CITY_Y}.)<.3){
          vec4 rp=uRefM*vec4(vW,1.); vec2 ru=rp.xy/rp.w+gN.xz*.05; vec3 rc=vec3(0.); float tw=0.;
          float sp=mix(.075,.004,gPud), jt=h21(gl_FragCoord.xy);
          for(int i=0;i<9;i++){float o=(float(i)+jt)/9.-.35;float k=1.-abs(o)*.9;rc+=min(textureLod(tRef,ru+vec2(sin(float(i)*2.4)*.12,o)*sp,mix(3.2,.4,gPud)).rgb,vec3(6.))*k;tw+=k;}
          float fr=.035+.965*pow(1.-clamp(dot(normalize(cameraPosition-vW),vec3(0.,1.,0.)),0.,1.),4.);
          outgoingLight=mix(outgoingLight,rc/tw,clamp(fr*mix(.75,1.15,gPud)*uRefK,0.,.92));
        }
        #include <opaque_fragment>`);
  };
  return mat;
}

export function buildRoads(w: World, a: Assets) {
  const g = new Group(), mat = roadMaterial(a);
  const make = (p: number[], n: number[], r: number[], ix: number[]) => {
    const b = new BufferGeometry();
    b.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); b.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
    b.setAttribute('aRoad', new BufferAttribute(new Float32Array(r), 3)); b.setIndex(ix);
    const m = new Mesh(b, mat); m.receiveShadow = true; g.add(m);
  };
  const X = [-12, -8.3, 8.3, 12], Y = [-1.6, 0, 0, -1.6];
  const railGB = new GB(), postGB = new GB();
  for (const r of w.roads) {
    const total = r.closed ? r.n : r.n - 1, SEG = 40;
    for (let s = 0; s < total; s += SEG) {
      const p: number[] = [], n: number[] = [], rd: number[] = [], ix: number[] = [], cnt = Math.min(SEG, total - s);
      for (let k = 0; k <= cnt; k++) {
        const i = (s + k) % r.n, j0 = r.closed ? (i - 1 + r.n) % r.n : Math.max(i - 1, 0), j1 = r.closed ? (i + 1) % r.n : Math.min(i + 1, r.n - 1);
        const gr = (r.y[j1] - r.y[j0]) / (2 * r.step), l = Math.hypot(1, gr);
        for (let q = 0; q < 4; q++) {
          p.push(r.x[i] - r.tz[i] * X[q], r.y[i] + Y[q], r.z[i] + r.tx[i] * X[q]);
          n.push((-gr * r.tx[i]) / l, 1 / l, (-gr * r.tz[i]) / l); rd.push(X[q], (s + k) * r.step, 0);
        }
        if (k < cnt) for (let q = 0; q < 3; q++) { const o = k * 4 + q; ix.push(o, o + 1, o + 4, o + 1, o + 5, o + 4); }
      }
      // winding: lateral axis points right of travel
      make(p, n, rd, ix);
    }
    for (const sd of [-1, 1]) {
      const f = sd < 0 ? r.railL : r.railR, o = (ROAD_HW + 0.75) * sd;
      for (let i = 0; i < total; i++) {
        const j = (i + 1) % r.n;
        if (!f[i]) continue;
        const at = (k: number, y: number, e: number) => [r.x[k] - r.tz[k] * (o + e * sd), r.y[k] + y, r.z[k] + r.tx[k] * (o + e * sd)];
        for (let h = 0; h < 2; h++) { // two posts per segment
          const t = h / 2, x = at(i, 0, 0.1), x2 = at(j, 0, 0.1);
          postGB.box(x[0] + (x2[0] - x[0]) * t, x[1] - 0.8 + (x2[1] - x[1]) * t, x[2] + (x2[2] - x[2]) * t, 0.11, 1.5, 0.11);
        }
        if (!f[j]) continue;
        const prof = [[0.42, 0.02], [0.5, -0.05], [0.58, 0.03], [0.66, 0.03], [0.74, -0.05], [0.8, 0.02]];
        for (let k = 0; k < prof.length - 1; k++) {
          const A = at(i, prof[k][0], prof[k][1]), B = at(j, prof[k][0], prof[k][1]), C = at(j, prof[k + 1][0], prof[k + 1][1]), D = at(i, prof[k + 1][0], prof[k + 1][1]);
          if (sd > 0) railGB.quad(B, A, D, C); else railGB.quad(A, B, C, D);
        }
      }
    }
  }
  const steel = new MeshStandardMaterial({ color: 0xb4bac0, metalness: 0.85, roughness: 0.42, side: 2 });
  for (const q of [railGB, postGB]) { const m = new Mesh(q.build(), steel); m.castShadow = m.receiveShadow = true; g.add(m); }

  // city grid
  const p: number[] = [], n: number[] = [], rd: number[] = [], ix: number[] = [];
  const quad = (c: number[][], r: number[][]) => { const k = p.length / 3; c.forEach((v, i) => { p.push(v[0], CITY_Y, v[1]); n.push(0, 1, 0); rd.push(...r[i]); }); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const L = (i: number) => (i - (STREETS - 1) / 2) * PITCH, len = PITCH - ROAD_HW * 2, h = ROAD_HW;
  for (let i = 0; i < STREETS; i++) for (let j = 0; j < STREETS; j++) {
    const x = L(i), z = L(j), no = [0, 0, -1];
    quad([[x - h, z - h], [x - h, z + h], [x + h, z + h], [x + h, z - h]], [no, no, no, no]);
    if (j < STREETS - 1) quad([[x - h, z + h], [x - h, z + h + len], [x + h, z + h + len], [x + h, z + h]], [[8, 0, len], [8, len, len], [-8, len, len], [-8, 0, len]]);
    if (i < STREETS - 1) quad([[x + h, z - h], [x + h, z + h], [x + h + len, z + h], [x + h + len, z - h]], [[-8, 0, len], [8, 0, len], [8, len, len], [-8, len, len]]);
  }
  make(p, n, rd, ix);
  // sloping verge around the city slab
  const v = new GB(), c = CITY_HALF, e = c + 9, y0 = CITY_Y - 0.02, y1 = CITY_Y - 1.7;
  v.quad([-c, y0, c], [-e, y1, e], [e, y1, e], [c, y0, c]); v.quad([c, y0, c], [e, y1, e], [e, y1, -e], [c, y0, -c]);
  v.quad([c, y0, -c], [e, y1, -e], [-e, y1, -e], [-c, y0, -c]); v.quad([-c, y0, -c], [-e, y1, -e], [-e, y1, e], [-c, y0, c]);
  const vg = new Mesh(v.build(), new MeshStandardMaterial({ color: 0x4c5138, roughness: 1 })); vg.receiveShadow = true; g.add(vg);
  return g;
}

export const SKY_GLSL = /* glsl */ `
uniform sampler2D uSky;uniform float uSkyK;uniform vec3 uFogC;uniform vec3 uSun;uniform vec3 uSunC;uniform vec3 uSkyT;
vec3 skyCol(vec3 d){
  float u=atan(d.z,d.x)*.15915494+.5, v=asin(clamp(d.y,0.,1.))*.63661977;
  vec3 c=textureGrad(uSky,vec2(u,clamp(v,.002,.998)),vec2(0.),vec2(0.)).rgb;
  float m=max(c.r,max(c.g,c.b)); c*=1.+1.6*pow(m,6.);
  return mix(uFogC,c*uSkyK*uSkyT,smoothstep(.0,.13,d.y));
}`;

export function buildOcean(a: Assets) {
  const mat = new ShaderMaterial({
    uniforms: { ...U, tN: { value: a.tex.rock_n } }, transparent: true,
    vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: /* glsl */ `varying vec3 vW;uniform float uTime,uFogD,uNight;uniform sampler2D tN,uHeight;` + SKY_GLSL + NOISE + /* glsl */ `
      float hAt(vec2 p){vec2 q=clamp((p+${HALF}.)/${CELL}.,0.,${N - 2}.);ivec2 i=ivec2(q);vec2 f=fract(q);
        return mix(mix(texelFetch(uHeight,i,0).r,texelFetch(uHeight,i+ivec2(1,0),0).r,f.x),mix(texelFetch(uHeight,i+ivec2(0,1),0).r,texelFetch(uHeight,i+ivec2(1,1),0).r,f.x),f.y);}
      void main(){
        vec3 V=cameraPosition-vW;float dist=length(V);V/=dist;vec2 p=vW.xz;
        float inside=step(max(abs(p.x),abs(p.y)),${HALF - 8}.);
        float dep=mix(40.,max(0.,-hAt(p)),inside);
        vec2 n=(texture2D(tN,p*.013+uTime*vec2(.006,.004)).xy+texture2D(tN,p.yx*.031-uTime*vec2(.011,.007)).xy+texture2D(tN,p*.11+uTime*vec2(.02,-.017)).xy*.8-1.4)*.5;
        n+=vec2(cos(p.x*.09+p.y*.05+uTime*.9),sin(p.y*.08-p.x*.03+uTime*.7))*.05;
        n/=1.+dist*.0012;
        vec3 N=normalize(vec3(n.x,1.,n.y));
        float F=.02+.98*pow(1.-max(dot(N,V),0.),5.);
        vec3 R=reflect(-V,N);R.y=abs(R.y)+.02;
        vec3 sky=skyCol(normalize(R));
        float amb=dot(uFogC,vec3(.33));
        vec3 body=mix(vec3(.10,.38,.36),vec3(.006,.05,.085),smoothstep(.0,9.,dep))*(amb*.9+.02);
        vec3 c=mix(body,sky,min(F,.85));
        vec3 H=normalize(V+uSun);c+=uSunC*pow(max(dot(N,H),0.),420.)*1.6;
        float foam=smoothstep(1.3,0.,dep+sin(uTime*.8+vn(p*.05)*9.)*.35)*smoothstep(.35,.7,vn(p*.9+uTime*.3)*.6+vn(p*3.)*.5);
        foam+=smoothstep(.62,.8,vn(p*.06+uTime*.05)*vn(p*.5-uTime*.12)*1.7)*.25*smoothstep(3.,12.,dep);
        c=mix(c,vec3(.9)*(amb*1.1+.02),clamp(foam,0.,.85));
        float al=max(smoothstep(0.,2.2,dep),foam);
        float f=1.-exp(-dist*dist*uFogD*uFogD);
        gl_FragColor=vec4(mix(c,uFogC,f),mix(al,1.,step(40.,dep)));
      }`,
  });
  const g = new PlaneGeometry(13000, 13000); g.rotateX(-Math.PI / 2);
  const m = new Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 1;
  return m;
}
export const V2 = Vector2;
