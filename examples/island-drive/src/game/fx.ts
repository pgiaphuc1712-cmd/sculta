import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicMaterial, NormalBlending, Points, ShaderMaterial, Uniform, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { Effect, EffectAttribute } from 'postprocessing';
import { U } from './terrain';
import type { Vehicle } from './vehicle';

const NP = 420;
/** Tyre smoke, dust, spray and sparks. */
export class Particles {
  points: Points;
  private p = new Float32Array(NP * 3); private a = new Float32Array(NP * 4); private c = new Float32Array(NP * 3); private v = new Float32Array(NP * 3); private life = new Float32Array(NP); private max = new Float32Array(NP).fill(1); private size = new Float32Array(NP * 2); private kind = new Uint8Array(NP); private op = new Float32Array(NP);
  private k = 0;
  constructor() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.p, 3).setUsage(DynamicDrawUsage)); g.setAttribute('aP', new BufferAttribute(this.a, 4).setUsage(DynamicDrawUsage)); g.setAttribute('aC', new BufferAttribute(this.c, 3).setUsage(DynamicDrawUsage));
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, uniforms: { uH: { value: 800 }, uFogC: U.uFogC, uSunC: U.uSunC },
      vertexShader: 'attribute vec4 aP;attribute vec3 aC;varying vec4 vP;varying vec3 vC;uniform float uH;void main(){vP=aP;vC=aC;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(uH*aP.x*projectionMatrix[1][1]*.5/max(-m.z,.4),700.);if(aP.y<=0.)gl_Position=vec4(2.,2.,2.,1.);}',
      fragmentShader: `varying vec4 vP;varying vec3 vC;uniform vec3 uFogC,uSunC;
        float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){vec2 q=gl_PointCoord*2.-1.;float r=length(q);if(r>1.)discard;
        if(vP.w>.5){float s=smoothstep(1.,0.,r);gl_FragColor=vec4(vec3(9.,4.2,1.1)*s,s*vP.y);return;}
        float d=smoothstep(1.,.15,r)*(.45+.75*n(q*2.3+vP.z*17.)*n(q*4.1-vP.z*9.)*1.6);vec3 L=uFogC*.75+uSunC*.13*(1.-q.y*.5)+.004;gl_FragColor=vec4(vC*L,d*vP.y);}`,
    });
    this.points = new Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  emit(kind: 0 | 1, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, col: number[], op: number) {
    const i = (this.k = (this.k + 1) % NP); this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.life[i] = this.max[i] = life; this.size.set([s0, s1], i * 2); this.c.set(col, i * 3); this.kind[i] = kind; this.op[i] = op; this.a[i * 4 + 2] = Math.random();
  }
  sparks(x: number, y: number, z: number, vel: Vector3, n: number) { for (let i = 0; i < n; i++) this.emit(1, x, y, z, vel.x * 0.5 + (Math.random() - 0.5) * 7, 1 + Math.random() * 5, vel.z * 0.5 + (Math.random() - 0.5) * 7, 0.25 + Math.random() * 0.5, 0.07, 0.02, [1, 1, 1], 1); }
  car(v: Vehicle, wet: number) {
    v.wheels.forEach((w, i) => {
      if (!w.grounded) return;
      const s = v.speed, g = w.surf >= 2;
      const rnd = () => Math.random() - 0.5;
      if (g && s > 4 && Math.random() < Math.min(0.75, s / 45)) this.emit(0, w.contact.x + rnd() * 0.2, w.contact.y + 0.1, w.contact.z + rnd() * 0.2, v.vel.x * 0.25 + rnd(), 0.5 + Math.random() * 1.2, v.vel.z * 0.25 + rnd(), 0.9 + Math.random() * 0.8, 0.35, 2.4, w.surf === 3 ? [0.85, 0.72, 0.52] : [0.46, 0.38, 0.26], (0.28 + w.slip * 0.2) * (1 - wet * 0.8));
      else if (!g && wet < 0.5 && w.slip > 0.3 && Math.random() < w.slip * 0.9) this.emit(0, w.contact.x + rnd() * 0.25, w.contact.y + 0.12, w.contact.z + rnd() * 0.25, v.vel.x * 0.18 + rnd() * 1.4, 0.4 + Math.random(), v.vel.z * 0.18 + rnd() * 1.4, 1.4 + Math.random() * 1.3, 0.5, 3.6, [0.92, 0.92, 0.95], 0.2 + 0.22 * Math.min(1, w.slip));
      else if (wet > 0.5 && !g && s > 9 && i > 1 && Math.random() < 0.8) this.emit(0, w.contact.x, w.contact.y + 0.15, w.contact.z, v.vel.x * 0.55 + rnd(), 1 + Math.random() * 1.4 + s * 0.02, v.vel.z * 0.55 + rnd(), 0.55 + Math.random() * 0.4, 0.4, 2.1, [0.8, 0.85, 0.9], Math.min(0.26, s / 130));
    });
  }
  update(dt: number, h: number) {
    (this.points.material as ShaderMaterial).uniforms.uH.value = h;
    for (let i = 0; i < NP; i++) {
      if (this.life[i] <= 0) { this.a[i * 4 + 1] = 0; continue; }
      this.life[i] -= dt; const t = 1 - Math.max(0, this.life[i]) / this.max[i], k = i * 3, sp = this.kind[i];
      const dr = Math.exp(-dt * (sp ? 0.6 : 1.8)); this.v[k] *= dr; this.v[k + 2] *= dr; if (sp) this.v[k + 1] -= 9.8 * dt; else this.v[k + 1] *= Math.exp(-dt * 0.8);
      for (let q = 0; q < 3; q++) this.p[k + q] += this.v[k + q] * dt;
      this.a[i * 4] = this.size[i * 2] + (this.size[i * 2 + 1] - this.size[i * 2]) * Math.sqrt(t); this.a[i * 4 + 1] = this.op[i] * (1 - t) * (sp ? 1 : Math.min(1, t * 9)); this.a[i * 4 + 3] = sp;
    }
    for (const n of ['position', 'aP', 'aC']) this.points.geometry.getAttribute(n).needsUpdate = true;
  }
}

const NS = 1600;
export class Skids {
  mesh: Mesh; private p = new Float32Array(NS * 12); private c = new Float32Array(NS * 16); private k = 0; private last: (null | { x: number; y: number; z: number; ax: number; az: number; o: number })[] = [null, null, null, null];
  constructor() {
    const g = new BufferGeometry(), ix = new Uint32Array(NS * 6);
    for (let i = 0; i < NS; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    g.setAttribute('position', new BufferAttribute(this.p, 3)); g.setAttribute('color', new BufferAttribute(this.c, 4)); g.setIndex(new BufferAttribute(ix, 1));
    this.mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10, side: 2 })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
  }
  update(v: Vehicle, wet: number) {
    let dirty = false;
    v.wheels.forEach((w, i) => {
      const o = w.grounded && w.surf < 2 && w.slip > 0.22 ? Math.min(0.62, w.slip * 0.6) * (1 - wet * 0.75) : w.grounded && w.surf >= 2 && v.speed > 2 ? 0.3 : 0;
      const l = this.last[i]; if (!o) { this.last[i] = null; return; }
      const x = w.contact.x, y = w.contact.y + 0.022, z = w.contact.z;
      if (!l) { this.last[i] = { x, y, z, ax: 0, az: 0, o }; return; }
      const dx = x - l.x, dz = z - l.z, d = Math.hypot(dx, dz); if (d < 0.22) return;
      if (d > 4) { this.last[i] = null; return; }
      const ax = (-dz / d) * 0.13, az = (dx / d) * 0.13, k = this.k; this.k = (k + 1) % NS;
      const bx = l.ax || ax, bz = l.az || az;
      this.p.set([l.x - bx, l.y, l.z - bz, l.x + bx, l.y, l.z + bz, x + ax, y, z + az, x - ax, y, z - az], k * 12);
      const g = w.surf >= 2 ? [0.06, 0.045, 0.025] : [0.012, 0.012, 0.013]; for (let q = 0; q < 4; q++) this.c.set([...g, q < 2 ? l.o : o], (k * 4 + q) * 4);
      this.last[i] = { x, y, z, ax, az, o }; dirty = true;
    });
    if (dirty) { this.mesh.geometry.getAttribute('position').needsUpdate = true; this.mesh.geometry.getAttribute('color').needsUpdate = true; }
  }
}

export function makeRain() {
  const N = 9000, g = new InstancedBufferGeometry(), o = new Float32Array(N * 3); for (let i = 0; i < o.length; i++) o[i] = Math.random();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aO', new InstancedBufferAttribute(o, 3)); g.instanceCount = N;
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uFogC: U.uFogC, uVel: { value: new Vector3() } },
    vertexShader: `attribute vec3 aO;uniform float uTime;uniform vec3 uVel;varying float vA;void main(){vec3 B=vec3(36.,22.,36.);vec3 fall=vec3(1.2,-13.,.6);
      vec3 p=mod(aO*B+fall*uTime-cameraPosition,B)-B*.5+cameraPosition; vec3 dir=normalize(fall-uVel*.8); float len=.42+length(uVel)*.012;
      vec3 V=normalize(cameraPosition-p);vec3 s=normalize(cross(dir,V))*.0065;vec3 w=p+s*position.x-dir*position.y*len;vA=smoothstep(18.,6.,length(p-cameraPosition))*smoothstep(.6,2.,length(p-cameraPosition));gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: 'varying float vA;uniform vec3 uFogC;void main(){gl_FragColor=vec4(uFogC*1.25+.02,vA*.3);}',
  });
  const r = new Mesh(g, m); r.frustumCulled = false; r.renderOrder = 6; r.visible = false; return r;
}

/** Camera motion blur from depth reprojection; the player's car is masked out so it stays sharp. */
export class MotionBlur extends Effect {
  constructor() {
    super('MotionBlur', /* glsl */ `
      uniform mat4 uInv;uniform mat4 uPrev;uniform mat4 uCarI;uniform float uAmt;uniform vec3 uBox;
      vec3 wp(const in vec2 uv,const in float d){vec4 w=uInv*vec4(vec3(uv,d)*2.-1.,1.);return w.xyz/w.w;}
      bool isCar(const in vec3 w){vec3 l=abs((uCarI*vec4(w,1.)).xyz);return all(lessThan(l,uBox));}
      void mainImage(const in vec4 inputColor,const in vec2 uv,const in float depth,out vec4 outputColor){
        vec3 w=wp(uv,depth); if(uAmt<.01||isCar(w)){outputColor=inputColor;return;}
        vec4 p=uPrev*vec4(w,1.);vec2 v=(uv-(p.xy/p.w*.5+.5))*uAmt;float l=length(v);if(l<.0008){outputColor=inputColor;return;}
        v*=min(1.,.035/l);float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
        vec3 c=inputColor.rgb;float n=1.;
        for(int i=0;i<9;i++){vec2 u=uv+v*((float(i)+j)/9.-.5);float d=readDepth(u);if(isCar(wp(u,d)))continue;c+=texture2D(inputBuffer,u).rgb;n++;}
        outputColor=vec4(c/n,inputColor.a);}`, {
      attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([['uInv', new Uniform(new Matrix4())], ['uPrev', new Uniform(new Matrix4())], ['uCarI', new Uniform(new Matrix4())], ['uAmt', new Uniform(1)], ['uBox', new Uniform(new Vector3(1.25, 1.1, 2.6))]]),
    });
  }
  private vp = new Matrix4();
  frame(cam: PerspectiveCamera, car: Matrix4, amt: number) {
    const u = this.uniforms; cam.updateMatrixWorld();
    (u.get('uPrev')!.value as Matrix4).copy(this.vp); this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    (u.get('uInv')!.value as Matrix4).copy(this.vp).invert(); (u.get('uCarI')!.value as Matrix4).copy(car).invert(); u.get('uAmt')!.value = amt;
  }
}
export { Vector2 };
