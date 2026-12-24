import {
  Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, Quaternion, Scene, Vector3, WebGLRenderTarget, type Camera, type Material, type MeshPhongMaterial, type WebGLProgramParametersWithUniforms, type WebGLRenderer,
} from 'three';
import { Tree as EzTree } from '@dgreenheck/ez-tree';
import { CELL, HALF, rng, type Tree, type World } from './layout';
import { U } from './terrain';

type Shader = WebGLProgramParametersWithUniforms;
const NEAR = 105, CAP = 170;
interface Species { trunk: InstancedMesh; leaves: InstancedMesh; imp: Mesh; list: Tree[]; h: number; w: number }

function makeSpecies(preset: string, seed: number, target: number, tint: number, tweak: (o: EzTree['options']) => void) {
  const t = new EzTree(); t.loadPreset(preset); t.options.seed = seed; tweak(t.options); t.generate();
  const bg = t.branchesMesh.geometry as BufferGeometry, lg = t.leavesMesh.geometry as BufferGeometry;
  const box = new Box3().setFromBufferAttribute(lg.getAttribute('position') as BufferAttribute), s = target / box.max.y;
  bg.scale(s, s, s); lg.scale(s, s, s);
  box.min.multiplyScalar(s); box.max.multiplyScalar(s);
  // soften foliage lighting: point the leaf normals away from the crown centre
  const p = lg.getAttribute('position'), n = lg.getAttribute('normal'), c = box.getCenter(new Vector3()), v = new Vector3(), m = new Vector3();
  c.y -= (box.max.y - box.min.y) * 0.2;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p as BufferAttribute, i).sub(c).normalize(); m.fromBufferAttribute(n as BufferAttribute, i);
    v.addScaledVector(m, 0.35 * Math.sign(m.dot(v) || 1)); v.y += 0.25; v.normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
  const bm = t.branchesMesh.material as MeshPhongMaterial, lm = t.leavesMesh.material as MeshPhongMaterial;
  const trunk = new MeshStandardMaterial({ map: bm.map, normalMap: bm.normalMap, color: bm.color, roughness: 0.95 });
  const leaf = new MeshStandardMaterial({ map: lm.map, color: new Color(tint), alphaTest: 0.42, side: DoubleSide, roughness: 1, envMapIntensity: 0.8 });
  leaf.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec3 ip=instanceMatrix[3].xyz; float sw=sin(uTime*1.3+ip.x*.2+position.y*.4)*.05+sin(uTime*3.1+position.x*1.7+ip.z)*.02; transformed.xz+=sw*vec2(1.,.6)*smoothstep(0.,6.,position.y);
      #endif`);
    // keep one lighting side so crossed leaf cards do not flicker between lit and unlit
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse=reflectedLight.directDiffuse*1.05+reflectedLight.indirectDiffuse*.55+diffuseColor.rgb*.03*smoothstep(.02,.3,reflectedLight.indirectDiffuse.g*8.);');
  };
  return { bg, lg, trunk, leaf, box };
}

export class Vegetation {
  group = new Group();
  private sp: Species[] = [];
  private cells = new Map<number, Tree[]>();
  private last = new Vector3(1e9, 0, 0);
  grass: Mesh;
  stats: number[] = [];
  constructor(w: World, renderer: WebGLRenderer, grassCount: number) {
    const defs = [
      makeSpecies('Oak Medium', 35729, 15, 0xb9c596, (o) => { o.leaves.count = 13; o.leaves.size = 3.0; }),
      makeSpecies('Ash Medium', 4121, 14, 0xc4cc9a, (o) => { o.leaves.count = Math.round(o.leaves.count * 0.7); o.leaves.size *= 1.2; }),
      makeSpecies('Pine Medium', 13977, 19, 0xaebfa4, (o) => { o.branch.children[0] = 70; o.leaves.count = 20; o.leaves.size = 1.9; o.branch.sections[1] = 4; o.branch.segments[1] = 3; }),
    ];
    for (const t of w.trees) { const k = this.key(t.x, t.z); let l = this.cells.get(k); if (!l) this.cells.set(k, (l = [])); l.push(t); }
    defs.forEach((d, k) => {
      this.stats.push((d.bg.index?.count ?? 0) / 3, (d.lg.index?.count ?? 0) / 3);
      const list = w.trees.filter((t) => t.k === k);
      const trunk = new InstancedMesh(d.bg, d.trunk, CAP), leaves = new InstancedMesh(d.lg, d.leaf, CAP);
      for (const m of [trunk, leaves]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.group.add(m); }
      const ww = Math.max(-d.box.min.x, d.box.max.x, -d.box.min.z, d.box.max.z) * 1.05, hh = d.box.max.y * 1.03;
      const imp = this.impostor(renderer, d, list, ww, hh);
      this.group.add(imp);
      this.sp.push({ trunk, leaves, imp, list, h: hh, w: ww });
    });
    this.grass = this.makeGrass(grassCount); this.group.add(this.grass);
  }
  private key(x: number, z: number) { return Math.floor((x + HALF) / 64) * 256 + Math.floor((z + HALF) / 64); }

  private impostor(r: WebGLRenderer, d: ReturnType<typeof makeSpecies>, list: Tree[], w: number, h: number) {
    const V = 4, S = 384, rt = new WebGLRenderTarget(S * V, S * 2, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 4 });
    const sc = new Scene(), cam = new OrthographicCamera(-w, w, h, 0, 0.1, 200), g = new Group();
    g.add(new Mesh(d.bg, new MeshBasicMaterial({ map: d.trunk.map, color: d.trunk.color.clone().multiplyScalar(0.75) })), new Mesh(d.lg, new MeshBasicMaterial({ map: d.leaf.map, color: d.leaf.color, alphaTest: 0.35, side: DoubleSide })));
    sc.add(g); cam.position.set(0, 0, 80); cam.lookAt(0, 0, 0);
    const old = r.getClearColor(new Color()), oa = r.getClearAlpha(), oac = r.autoClear;
    r.setRenderTarget(rt); r.setClearColor(new Color(0.055, 0.075, 0.025), 0); r.clear(); r.autoClear = false;
    for (let i = 0; i < V; i++) { g.rotation.y = (i / V) * Math.PI * 2; rt.viewport.set(i * S, 0, S, S * 2); r.setRenderTarget(rt); r.render(sc, cam); }
    r.setRenderTarget(null); r.setClearColor(old, oa); r.autoClear = oac;
    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    const I = new Float32Array(list.length * 4), K = new Float32Array(list.length * 2);
    list.forEach((t, i) => { I.set([t.x, t.y, t.z, t.s], i * 4); K.set([Math.floor(t.r * 3.3) % V, 0.82 + ((t.r * 37) % 1) * 0.32], i * 2); });
    geo.setAttribute('aI', new InstancedBufferAttribute(I, 4)); geo.setAttribute('aK', new InstancedBufferAttribute(K, 2)); geo.instanceCount = list.length;
    const mat = new MeshStandardMaterial({ map: rt.texture, alphaTest: 0.3, roughness: 0.9, side: DoubleSide });
    mat.onBeforeCompile = (s: Shader) => {
      s.uniforms.uCam = U.uCam;
      s.vertexShader = 'attribute vec4 aI;attribute vec2 aK;varying float vT;uniform vec3 uCam;\n' + s.vertexShader
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv=vec2((uv.x*.98+.01+aK.x)/${V}.,uv.y);vT=aK.y;`)
        .replace('#include <defaultnormal_vertex>', `vec3 toC=uCam-aI.xyz; float dd=length(toC); vec2 f=normalize(toC.xz); vec3 rt=vec3(f.y,0.,-f.x);
          vec3 transformedNormal=normalize((viewMatrix*vec4(normalize(rt*position.x*.9+vec3(f.x,0.,f.y)*.45+vec3(0.,.25+position.y*.6,0.)),0.)).xyz);`)
        .replace('#include <project_vertex>', `vec3 wp=aI.xyz+(rt*position.x*${w.toFixed(3)}+vec3(0.,position.y*${h.toFixed(3)},0.))*aI.w; if(dd<${(NEAR - 4).toFixed(1)})wp=vec3(0.,-9999.,0.); vec4 mvPosition=viewMatrix*vec4(wp,1.); gl_Position=projectionMatrix*mvPosition;`)
        .replace('#include <worldpos_vertex>', '').replace('#include <shadowmap_vertex>', '');
      s.fragmentShader = 'varying float vT;\n' + s.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb=diffuseColor.rgb/max(diffuseColor.a,.35)*vT*vec3(.78,.72,.7);')
        .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse+=reflectedLight.indirectDiffuse*.8;');
    };
    const m = new Mesh(geo, mat); m.frustumCulled = false; return m;
  }

  private makeGrass(count: number) {
    const geo = new InstancedBufferGeometry(), p: number[] = [], ix: number[] = [], R = rng(3);
    for (let b = 0; b < 8; b++) {
      const a = R() * 6.28, r = 0.05 + R() * 0.32, ox = Math.cos(a * 3) * r, oz = Math.sin(a * 3) * r, dx = Math.cos(a) * 0.011, dz = Math.sin(a) * 0.011, h = 0.12 + R() * 0.17, lx = (R() - 0.5) * 0.3, lz = (R() - 0.5) * 0.3, k = p.length / 3;
      p.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox - dx * 0.8 + lx * 0.3, h * 0.55, oz - dz * 0.8 + lz * 0.3, ox + dx * 0.8 + lx * 0.3, h * 0.55, oz + dz * 0.8 + lz * 0.3, ox + lx, h, oz + lz);
      ix.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4);
    }
    geo.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); geo.setAttribute('normal', new BufferAttribute(new Float32Array(p.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3)); geo.setIndex(ix);
    const o = new Float32Array(count * 4); for (let i = 0; i < o.length; i++) o[i] = R();
    geo.setAttribute('aO', new InstancedBufferAttribute(o, 4)); geo.instanceCount = count;
    const TILE = 74, mat = new MeshStandardMaterial({ roughness: 0.85, side: DoubleSide });
    mat.onBeforeCompile = (s: Shader) => {
      Object.assign(s.uniforms, { uTime: U.uTime, uCam: U.uCam, uHeight: U.uHeight });
      s.vertexShader = 'attribute vec4 aO;uniform float uTime;uniform vec3 uCam;uniform highp sampler2D uHeight;varying vec3 vG;\n' + s.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
        vec2 c=mod(aO.xy*${TILE}.-uCam.xz,${TILE}.)-${TILE / 2}.; vec2 wp=c+uCam.xz;
        vec2 q=(wp+${HALF}.)/${CELL}.; ivec2 iq=ivec2(floor(q)); vec2 f=fract(q);
        vec2 A=texelFetch(uHeight,iq,0).rg,B=texelFetch(uHeight,iq+ivec2(1,0),0).rg,C=texelFetch(uHeight,iq+ivec2(0,1),0).rg,D=texelFetch(uHeight,iq+ivec2(1,1),0).rg;
        vec2 hm=f.x+f.y<1.?A+f.x*(B-A)+f.y*(C-A):D+(1.-f.x)*(C-D)+(1.-f.y)*(B-D);
        float r=length(c), sc=step(aO.z*.9+.04,hm.y)*(1.-smoothstep(20.,${TILE * 0.5}.,r+aO.w*6.))*(.6+.75*fract(aO.w*7.3));
        float an=aO.w*6.28; mat2 ro=mat2(cos(an),-sin(an),sin(an),cos(an));
        vec3 transformed=position*sc; transformed.xz=ro*transformed.xz*1.5;
        float wv=sin(uTime*1.7+wp.x*.35+wp.y*.22)*.6+sin(uTime*3.7+wp.x*1.1)*.25; transformed.xz+=wv*.22*position.y*position.y*sc*vec2(3.,2.);
        transformed+=vec3(wp.x,hm.x-.02,wp.y); if(sc<.01)transformed=vec3(0.,-9999.,0.);
        vG=mix(vec3(.062,.078,.02),mix(vec3(.125,.165,.04),vec3(.21,.195,.075),fract(aO.w*3.7)*.6),smoothstep(0.,.24,position.y));`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal=normalize(vec3(sin(aO.w*40.)*.35,1.,cos(aO.w*40.)*.35));');
      s.fragmentShader = 'varying vec3 vG;\n' + s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb=vG;').replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
    };
    const m = new Mesh(geo, mat); m.frustumCulled = false; m.receiveShadow = true; return m;
  }
  setGrass(n: number) { (this.grass.geometry as InstancedBufferGeometry).instanceCount = n; this.grass.visible = n > 0; }

  update(cam: Camera) {
    if (cam.position.distanceToSquared(this.last) < 9) return;
    this.last.copy(cam.position); U.uCam.value.copy(cam.position);
    const cnt = [0, 0, 0], q = new Quaternion(), up = new Vector3(0, 1, 0), m = new Matrix4(), s = new Vector3(), v = new Vector3();
    const near: { t: Tree; d: number }[] = [];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      for (const t of this.cells.get(this.key(cam.position.x + a * 64, cam.position.z + b * 64)) ?? []) {
        const d = Math.hypot(t.x - cam.position.x, t.y - cam.position.y, t.z - cam.position.z);
        if (d < NEAR) near.push({ t, d });
      }
    }
    near.sort((x, y) => x.d - y.d);
    for (const { t } of near) {
      if (cnt[t.k] >= CAP) continue;
      m.compose(v.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.r), s.setScalar(t.s));
      this.sp[t.k].trunk.setMatrixAt(cnt[t.k], m); this.sp[t.k].leaves.setMatrixAt(cnt[t.k]++, m);
    }
    this.sp.forEach((x, i) => { for (const y of [x.trunk, x.leaves]) { y.count = cnt[i]; y.visible = cnt[i] > 0; y.instanceMatrix.needsUpdate = true; } });
  }
}
export type { Material };
