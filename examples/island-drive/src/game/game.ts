import {
  BackSide, Color, CylinderGeometry, DirectionalLight, DoubleSide, FogExp2, Group, HalfFloatType, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Plane,
  Quaternion, Scene, ShaderMaterial, SphereGeometry, SpotLight, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, type InstancedMesh, type MeshStandardMaterial,
} from 'three';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { loadAssets, loadCar, type Assets, type SkyId } from './assets';
import { CAR_ORDER, CAR_SPECS, DEFAULT_CAR, type CarId } from './car-specs';
import { GameAudio } from './audio';
import { applyCarPaint, buildCar, poseCar, type CarView } from './carmodel';
import { buildCity, updateCity, type CityFx } from './city';
import { makeRain, MotionBlur, Particles, Skids } from './fx';
import { CITY_HALF, CITY_Y, clamp, HALF, LANES, lerp, N, smooth, World } from './layout';
import { buildOcean, buildRoads, heightTexture, SKY_GLSL, Terrain, U } from './terrain';
import { Traffic } from './traffic';
import { Vegetation } from './vegetation';
import { Vehicle, type Input } from './vehicle';

export type Quality = 'low' | 'balanced' | 'high' | 'ultra' | 'max';
export type Conditions = 'day' | 'sunset' | 'rain' | 'night' | 'nightrain';
export type Mode = 'menu' | 'drive' | 'pause' | 'map';
interface Look { sky: SkyId; sun: number; sunC: number; env: number; bg: number; fog: number; fogC: number; exp: number; night: number; wet: number }
const LOOKS: Record<Conditions, Look> = {
  day: { sky: 'day', sun: 4.4, sunC: 0xfff1dc, env: 1.15, bg: 0.95, fog: 0.00026, fogC: 0.72, exp: 1.22, night: 0, wet: 0 },
  sunset: { sky: 'sunset', sun: 3.4, sunC: 0xffa35c, env: 0.85, bg: 1.0, fog: 0.00042, fogC: 0.8, exp: 1.0, night: 0.3, wet: 0 },
  rain: { sky: 'overcast', sun: 0.35, sunC: 0xdfe8f0, env: 0.8, bg: 0.8, fog: 0.0011, fogC: 0.8, exp: 0.9, night: 0.12, wet: 1 },
  night: { sky: 'night', sun: 0.22, sunC: 0x9db8e8, env: 0.35, bg: 0.12, fog: 0.00045, fogC: 0.12, exp: 1.0, night: 1, wet: 0 },
  nightrain: { sky: 'night', sun: 0.06, sunC: 0x9db8e8, env: 0.35, bg: 0.05, fog: 0.0016, fogC: 0.13, exp: 1.0, night: 1, wet: 1 },
};
const QUAL: Record<Quality, { shadow: number; ao: number; mb: boolean; grass: number; dpr: number; cars: number; lod: number; msaa: number }> = {
  low: { shadow: 1024, ao: 0, mb: false, grass: 0, dpr: 0.75, cars: 18, lod: 0.6, msaa: 0 },
  balanced: { shadow: 2048, ao: 0, mb: true, grass: 26000, dpr: 1, cars: 30, lod: 0.8, msaa: 0 },
  high: { shadow: 4096, ao: 1, mb: true, grass: 60000, dpr: 1.25, cars: 42, lod: 1, msaa: 4 },
  ultra: { shadow: 4096, ao: 2, mb: true, grass: 110000, dpr: 2, cars: 56, lod: 1.5, msaa: 4 },
  max: { shadow: 4096, ao: 2, mb: true, grass: 150000, dpr: 2, cars: 72, lod: 2, msaa: 4 },
};
export const CAMS = ['Chase', 'Far chase', 'Bonnet', 'Cockpit', 'Trackside'];
export const COLORS = [0xa80a0a, 0xe8a200, 0x0b3d91, 0x0d5c3f, 0xe6e7e8, 0x101113, 0x5b6166, 0xc94a12];
const GMAX = 110000;

export class Game {
  renderer: WebGLRenderer; scene = new Scene(); cam = new PerspectiveCamera(58, 1, 0.12, 7000);
  world!: World; veh!: Vehicle; traffic!: Traffic; audio = new GameAudio();
  mode: Mode = 'menu'; quality: Quality = 'high'; conditions: Conditions = 'day'; carId: CarId = DEFAULT_CAR; color: number | null = null; camMode = 0;
  mapCanvas!: HTMLCanvasElement; fps = 60; ready = false; toast = { text: '', t: 0 };
  race: { on: boolean; count: number; t: number; cp: number; total: number; splits: number[]; best: number; done: number } = { on: false, count: 0, t: 0, cp: 0, total: 14, splits: [], best: Number(localStorage.getItem('island-best') || 0), done: 0 };
  odo = 0; top = 0; touch: Input = { throttle: 0, brake: 0, steer: 0, hand: false }; onMode: (m: Mode) => void = () => {}; onQuality: (q: Quality) => void = () => {};
  private assets!: Assets; private views = {} as Partial<Record<CarId, CarView>>; private terrain!: Terrain; private veg!: Vegetation; private cityFx!: CityFx;
  private sun = new DirectionalLight(0xffffff, 3); private sunDir = new Vector3(0, 1, 0); private spot = new SpotLight(0xf3f6ff, 0, 130, 0.62, 0.55, 1.4); private spotT = new Object3D();
  private dome!: Mesh; private roadsG!: Group; private refRT = new WebGLRenderTarget(640, 360, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter }); private refCam = new PerspectiveCamera(); private rain = makeRain(); private parts = new Particles(); private skids = new Skids(); private gate = new Group();
  private composer!: EffectComposer; private ao!: any; private mb = new MotionBlur(); private mbPass!: EffectPass; private tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  private keys = new Set<string>(); private steerK = 0; private acc = 0; private last = 0; private time = 0; private scale = 1; private slow = 0; private wall = 0;
  private pPos = new Vector3(); private pQuat = new Quaternion(); private carM = new Matrix4(); private camPos = new Vector3(); private camYaw = 0; private shake = 0; private track = new Vector3(1e9, 0, 0); private orbit = 0.6; private padPrev: boolean[] = [];
  private drag = { on: false, x: 0, y: 0, yaw: 0, pitch: 0, idle: 9 };

  constructor(private el: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas: el, antialias: false, stencil: false, powerPreference: 'high-performance' });
    const r = this.renderer; r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap; r.info.autoReset = false;
  }

  async init(progress: (f: number, label: string) => void) {
    const wait = () => new Promise((r) => setTimeout(r, 20));
    progress(0.02, 'Loading textures and cars');
    this.assets = await loadAssets((f) => progress(0.02 + f * 0.4, 'Loading textures and cars'));
    progress(0.44, 'Shaping the island'); await wait();
    const a = this.assets, w = (this.world = new World());
    heightTexture(w);
    progress(0.6, 'Laying asphalt'); await wait();
    this.terrain = new Terrain(w, a); this.roadsG = buildRoads(w, a); this.scene.add(this.terrain.group, this.roadsG, buildOcean(a)); U.tRef.value = this.refRT.texture;
    progress(0.68, 'Raising the city'); await wait();
    const c = buildCity(w, a); this.cityFx = c.fx; this.scene.add(c.group);
    progress(0.76, 'Growing forests'); await wait();
    this.veg = new Vegetation(w, this.renderer, GMAX); this.scene.add(this.veg.group);
    progress(0.86, 'Filling the roads'); await wait();
    this.traffic = new Traffic(w, a, 42); this.scene.add(this.traffic.group);
    // hero models load lazily on selection; only the default car is built now
    this.veh = new Vehicle(w, CAR_SPECS[DEFAULT_CAR]);
    await this.setCar(DEFAULT_CAR);
    this.dome = new Mesh(new SphereGeometry(6000, 48, 24), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { ...U },
      vertexShader: 'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader: 'varying vec3 vD;' + SKY_GLSL + 'void main(){gl_FragColor=vec4(skyCol(normalize(vD)),1.);}',
    }));
    this.dome.frustumCulled = false; this.dome.renderOrder = -10; this.scene.add(this.dome, this.rain, this.parts.points, this.skids.mesh);
    this.sun.castShadow = true; const s = this.sun.shadow; s.camera.left = s.camera.bottom = -125; s.camera.right = s.camera.top = 125; s.camera.near = 10; s.camera.far = 900; s.bias = -0.0002; s.normalBias = 0.06;
    this.scene.add(this.sun, this.sun.target, this.spot, this.spotT); this.spot.target = this.spotT; this.scene.fog = new FogExp2(0xffffff, 0.0003);
    const beam = new MeshBasicMaterial({ color: new Color(3.2, 1.1, 0.25), transparent: true, opacity: 0.4, depthWrite: false, side: DoubleSide });
    for (const x of [-9.4, 9.4]) { const m = new Mesh(new CylinderGeometry(0.16, 0.16, 26, 10, 1, true), beam); m.position.set(x, 13, 0); this.gate.add(m); }
    const bar = new Mesh(new CylinderGeometry(0.1, 0.1, 18.8, 8), beam); bar.rotation.z = Math.PI / 2; bar.position.y = 7; this.gate.add(bar); this.gate.visible = false; this.scene.add(this.gate);
    this.buildComposer(); this.buildMap();
    this.setColor(this.color); this.setConditions('day'); this.setQuality(this.quality); this.menuSpot();
    this.listen(); this.resize();
    progress(0.94, 'Compiling shaders'); await wait();
    this.terrain.update(this.cam, 1); this.frame(0.016); progress(1, 'Ready'); this.ready = true;
    this.last = performance.now(); this.renderer.setAnimationLoop((t) => this.loop(t));
  }

  private buildComposer() {
    const c = (this.composer = new EffectComposer(this.renderer, { frameBufferType: HalfFloatType, multisampling: 0 }));
    c.addPass(new RenderPass(this.scene, this.cam));
    this.ao = new (N8AOPostPass as any)(this.scene, this.cam, 100, 100); Object.assign(this.ao.configuration, { aoRadius: 1.6, distanceFalloff: 1.2, intensity: 2.6, halfRes: true, gammaCorrection: false }); this.ao.setQualityMode('Medium'); c.addPass(this.ao);
    this.mbPass = new EffectPass(this.cam, this.mb); c.addPass(this.mbPass);
    c.addPass(new EffectPass(this.cam, new BloomEffect({ intensity: 0.55, luminanceThreshold: 1.1, luminanceSmoothing: 0.4, mipmapBlur: true, radius: 0.72 }), new VignetteEffect({ darkness: 0.36, offset: 0.32 }), this.tone));
    c.addPass(new EffectPass(this.cam, new SMAAEffect({ preset: SMAAPreset.HIGH })));
  }

  private buildMap() {
    const S = 1024, c = (this.mapCanvas = document.createElement('canvas')); c.width = c.height = S; const g = c.getContext('2d')!, im = g.createImageData(S, S), w = this.world;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = Math.floor((x / S) * (N - 1)), j = Math.floor((y / S) * (N - 1)), k = j * N + i, h = w.height[k], d = clamp((w.height[k + 1] - h + (w.height[k + N] - h)) * 0.09, -0.35, 0.35), o = (y * S + x) * 4;
      let q: number[];
      if (h < 0) { const t = clamp(-h / 30, 0, 1); q = [lerp(58, 22, t), lerp(96, 44, t), lerp(112, 62, t)]; }
      else if (h < 4) q = [196, 181, 142];
      else { const f = w.forest[k], t = clamp(h / 230, 0, 1); q = [lerp(118, 72, f) + t * 60, lerp(128, 96, f) + t * 30, lerp(84, 62, f) + t * 60]; }
      for (let e = 0; e < 3; e++) im.data[o + e] = q[e] * (1 - d); im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0); const P = (v: number) => ((v + HALF) / (HALF * 2)) * S;
    g.fillStyle = '#8d8b86'; g.fillRect(P(-CITY_HALF), P(-CITY_HALF), P(CITY_HALF) - P(-CITY_HALF), P(CITY_HALF) - P(-CITY_HALF));
    g.fillStyle = '#5f5d5a'; for (const b of w.buildings) if (b.shop) g.fillRect(P(b.x - b.w / 2), P(b.z - b.d / 2), (b.w / 4), b.d / 4);
    g.strokeStyle = '#f3efe6'; g.lineJoin = 'round';
    for (let i = -4; i <= 4; i++) { g.lineWidth = 2.6; g.beginPath(); g.moveTo(P(i * 96), P(-CITY_HALF)); g.lineTo(P(i * 96), P(CITY_HALF)); g.moveTo(P(-CITY_HALF), P(i * 96)); g.lineTo(P(CITY_HALF), P(i * 96)); g.stroke(); }
    for (const [col, lw] of [['#3a3733', 7], ['#f3efe6', 4.4]] as const) for (const r of w.roads) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); for (let i = 0; i < r.n; i++) g.lineTo(P(r.x[i]), P(r.z[i])); if (r.closed) g.closePath(); g.stroke(); }
  }

  // ---------------------------------------------------------------- settings
  /** Switches physics + sound immediately and builds the hero model on first
   *  selection (cached afterwards); the previous car stays visible until ready. */
  async setCar(id: CarId) {
    this.carId = id; this.veh.setSpec(CAR_SPECS[id]); this.audio.setCar(id);
    if (!this.views[id]) {
      const v = buildCar(id, await loadCar(id), CAR_SPECS[id]);
      this.views[id] = v; this.scene.add(v.root);
    }
    // every car opens in its factory livery; a swatch tint is a per-session repaint
    this.color = null;
    for (const v of Object.values(this.views)) applyCarPaint(v, null);
    for (const k of CAR_ORDER) { const w = this.views[k]; if (w) w.root.visible = k === id; }
  }
  /** `null` = factory livery; a hex repaints the primary paint of every built car. */
  setColor(c: number | null) { this.color = c; for (const v of Object.values(this.views)) applyCarPaint(v, c); }
  setConditions(id: Conditions) {
    this.conditions = id; const l = LOOKS[id], s = this.assets.sky[l.sky], sc = this.scene;
    sc.environment = s.env; sc.environmentIntensity = l.env; U.uSky.value = this.assets.tex[l.sky]; U.uSkyK.value = l.bg;
    U.uFogC.value.setRGB(s.horizon.x, s.horizon.y, s.horizon.z).multiplyScalar(l.fogC); if (l.sky === 'night') { U.uFogC.value.setRGB(0.012, 0.016, 0.026); U.uSkyT.value.setRGB(0.55, 0.72, 1.15); } else U.uSkyT.value.set(0xffffff); U.uFogD.value = l.fog; (sc.fog as FogExp2).color.copy(U.uFogC.value); (sc.fog as FogExp2).density = l.fog;
    this.sunDir.copy(s.sun); if (this.sunDir.y < 0.13) { this.sunDir.y = 0.13; this.sunDir.normalize(); } if (l.sky === 'overcast' || l.sky === 'night') { this.sunDir.y = Math.max(this.sunDir.y, 0.6); this.sunDir.normalize(); }
    this.sun.color.set(l.sunC); this.sun.intensity = l.sun; U.uSun.value.copy(this.sunDir); U.uSunC.value.set(l.sunC).multiplyScalar(l.sun);
    U.uNight.value = l.night; U.uWet.value = l.wet; this.veh.wet = l.wet; this.rain.visible = l.wet > 0; this.renderer.toneMappingExposure = l.exp;
    this.spot.intensity = l.night > 0.5 ? 520 : l.night > 0.2 ? 90 : 0; this.spot.visible = l.night > 0.2;
  }
  setQuality(q: Quality) {
    this.quality = q; const o = QUAL[q]; this.scale = 1; this.slow = 0;
    if (this.sun.shadow.mapSize.x !== o.shadow) { this.sun.shadow.mapSize.set(o.shadow, o.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    if (this.composer.multisampling !== o.msaa) this.composer.multisampling = o.msaa; this.ao.enabled = o.ao > 0; this.ao.configuration.halfRes = o.ao < 2; this.mbPass.enabled = o.mb; this.veg.setGrass(o.grass); this.traffic.count = o.cars; this.resize();
  }
  setMode(m: Mode) {
    if (m === 'drive' && this.mode === 'menu') this.spawnCity();
    if (m === 'menu') { this.race.on = false; this.gate.visible = false; this.menuSpot(); }
    this.mode = m; this.keys.clear(); this.onMode(m);
  }
  say(t: string) { this.toast = { text: t, t: 2.6 }; }
  private putCar(p: { x: number; y: number; z: number; yaw: number }) { this.veh.place(p.x, p.y, p.z, p.yaw); this.veh.damage = 0; this.camYaw = p.yaw; this.camPos.set(p.x + Math.sin(p.yaw) * 7, p.y + 2.4, p.z + Math.cos(p.yaw) * 7); this.track.set(1e9, 0, 0); this.traffic.reset(p.x, p.z); }
  private menuSpot() { // a coastal stretch with the ocean and hills behind
    const r = this.world.roads[0]; let bi = 0, bs = -1e9; for (let i = 0; i < r.n; i += 3) { const sc = r.railR[i] + r.railL[i] + (r.y[i] > 12 && r.y[i] < 40 ? 1 : 0) + smooth(0.2, 1, r.z[i] / 1500) * 0.5; if (sc > bs) { bs = sc; bi = i; } }
    this.putCar(this.world.roadPose(r, bi, 5.2));
  }
  private spawnCity() { this.putCar({ x: LANES[0], y: 14, z: 330, yaw: 0 }); }
  teleport(x: number, z: number) { this.race.on = false; this.gate.visible = false; this.putCar(this.world.nearestRoadPoint(x, z)); }
  respawn() {
    const v = this.veh, p = this.world.nearestRoadPoint(v.pos.x, v.pos.z);
    if (Math.max(Math.abs(p.x), Math.abs(p.z)) < CITY_HALF) { if (Math.cos(v.yaw()) < 0) { p.yaw = Math.PI; p.x -= LANES[0] * 2; } }
    else if (Math.cos(p.yaw - v.yaw()) < 0) { const d = LANES[0] * 2, q = p.yaw; p.x -= Math.cos(q) * d; p.z += Math.sin(q) * d; p.yaw += Math.PI; }
    this.veh.place(p.x, p.y, p.z, p.yaw); this.veh.damage = 0;
  }
  startRace() {
    const r = this.world.roads[0]; this.putCar(this.world.roadPose(r, 4, LANES[0])); this.race = { ...this.race, on: true, count: 3.99, t: 0, cp: 0, splits: [], done: 0 }; this.camMode = Math.min(this.camMode, 3); this.placeGate();
    if (this.mode !== 'drive') { this.mode = 'drive'; this.onMode('drive'); }
  }
  private cpIndex(k: number) { const r = this.world.roads[0]; return Math.floor(((k + 1) / this.race.total) * r.n + 4) % r.n; }
  private placeGate() { const r = this.world.roads[0], i = this.cpIndex(this.race.cp); this.gate.visible = true; this.gate.position.set(r.x[i], r.y[i], r.z[i]); this.gate.rotation.y = Math.atan2(-r.tx[i], -r.tz[i]); }
  gatePos() { return this.race.on ? this.gate.position : null; }
  private raceTick(dt: number) {
    const R = this.race; if (R.done > 0) { R.done -= dt; if (R.done <= 0) R.on = false; return; } if (!R.on) return;
    if (R.count > 0) { const a = Math.floor(R.count); R.count -= dt; const b = Math.floor(R.count); if (b !== a && b >= 0) this.audio.chime(b === 0 ? 880 : 440); if (R.count <= 0.99) R.count = 0; return; }
    R.t += dt; const g = this.gate.position, v = this.veh.pos;
    if (Math.hypot(g.x - v.x, g.z - v.z) < 12) {
      R.splits.push(R.t); R.cp++; this.audio.chime(660);
      if (R.cp >= R.total) { const nb = !R.best || R.t < R.best; if (nb) { R.best = R.t; localStorage.setItem('island-best', String(R.t)); } this.say(nb ? 'New best lap' : 'Lap complete'); R.done = 7; this.gate.visible = false; } else this.placeGate();
    }
  }

  // ---------------------------------------------------------------- input
  private listen() {
    addEventListener('resize', () => this.resize());
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && this.mode !== 'drive') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && this.mode === 'drive') e.preventDefault();
      if (e.repeat) return; this.keys.add(e.code);
      const m = this.mode;
      if (e.code === 'Escape' || e.code === 'KeyP') { if (m === 'drive') this.setMode('pause'); else if (m === 'pause' || m === 'map') this.setMode('drive'); }
      if (e.code === 'KeyM' && (m === 'drive' || m === 'map')) this.setMode(m === 'map' ? 'drive' : 'map');
      if (m !== 'drive') return;
      if (e.code === 'KeyC') this.nextCam();
      if (e.code === 'KeyR') this.respawn();
      if (e.code === 'KeyT') { if (this.race.on) { this.race.on = false; this.gate.visible = false; this.say('Time trial ended'); } else this.startRace(); }
      if (e.code === 'KeyN') this.nextWeather();
      if (e.code === 'KeyG') { this.veh.tc = !this.veh.tc; this.say(`Traction control ${this.veh.tc ? 'on' : 'off'}`); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); if (this.mode === 'drive') this.setMode('pause'); });
    const d = this.drag;
    this.el.addEventListener('pointerdown', (e) => { d.on = true; d.x = e.clientX; d.y = e.clientY; }); addEventListener('pointerup', () => (d.on = false));
    addEventListener('pointermove', (e) => { if (!d.on) return; d.yaw -= (e.clientX - d.x) * 0.006; d.pitch = clamp(d.pitch + (e.clientY - d.y) * 0.004, -0.25, 0.9); d.x = e.clientX; d.y = e.clientY; d.idle = 0; });
  }
  nextCam() { this.camMode = (this.camMode + 1) % CAMS.length; this.track.set(1e9, 0, 0); this.say(CAMS[this.camMode]); }
  nextWeather() { const l: Conditions[] = ['day', 'sunset', 'rain', 'night', 'nightrain'], n = l[(l.indexOf(this.conditions) + 1) % 5]; this.setConditions(n); this.say({ day: 'Midday', sunset: 'Sunset', rain: 'Rain', night: 'Night', nightrain: 'Night rain' }[n]); }
  private input(dt: number): Input {
    const k = this.keys, h = (...c: string[]) => c.some((x) => k.has(x)), t = this.touch;
    let thr = h('KeyW', 'ArrowUp') ? 1 : t.throttle, br = h('KeyS', 'ArrowDown') ? 1 : t.brake, st = (h('KeyD', 'ArrowRight') ? 1 : 0) - (h('KeyA', 'ArrowLeft') ? 1 : 0) + t.steer, hand = h('Space') || t.hand, analog = false;
    const pad = navigator.getGamepads?.().find((p) => p && p.mapping === 'standard');
    if (pad) {
      const x = pad.axes[0]; if (Math.abs(x) > 0.08) { st = Math.sign(x) * ((Math.abs(x) - 0.08) / 0.92) ** 1.5; analog = true; } thr = Math.max(thr, pad.buttons[7].value); br = Math.max(br, pad.buttons[6].value); hand ||= pad.buttons[0].pressed;
      const e = (i: number) => pad.buttons[i].pressed && !this.padPrev[i]; if (e(3)) this.nextCam(); if (e(1)) this.respawn(); if (e(9)) this.setMode('pause'); this.padPrev = pad.buttons.map((b) => b.pressed);
    }
    st = clamp(st, -1, 1); const rate = analog ? 12 : Math.abs(st) > Math.abs(this.steerK) || Math.sign(st) !== Math.sign(this.steerK) ? 3.6 : 6; this.steerK += clamp(st - this.steerK, -rate * dt, rate * dt);
    return { throttle: thr, brake: br, steer: this.steerK, hand };
  }

  // ---------------------------------------------------------------- loop
  resize() {
    if (!this.composer) return; const w = innerWidth, h = innerHeight; this.renderer.setPixelRatio(Math.min(devicePixelRatio * (QUAL[this.quality].dpr < 1 ? QUAL[this.quality].dpr : 1), QUAL[this.quality].dpr) * this.scale);
    this.renderer.setSize(w, h); const pr = this.renderer.getPixelRatio() * 0.5; this.refRT.setSize(Math.max(64, Math.round(w * pr)), Math.max(64, Math.round(h * pr))); this.composer.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  private loop(t: number) {
    const raw = (t - this.last) / 1000; this.last = t; const dt = clamp(raw, 0.001, 0.1);
    this.fps = lerp(this.fps, 1 / Math.max(raw, 0.001), 0.05);
    // resolution follows the frame rate so slower GPUs stay playable
    if (this.mode === 'drive' && raw < 0.4) { this.slow = this.fps < 45 ? this.slow + raw : this.fps > 57 ? this.slow - raw * 0.4 : this.slow * 0.98; if (this.slow > 2 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.1); this.slow = 0; this.resize(); } else if (this.slow > 4 && this.quality !== 'low') { const l: Quality[] = ['low', 'balanced', 'high', 'ultra', 'max']; this.setQuality(l[l.indexOf(this.quality) - 1]); this.onQuality(this.quality); this.say(`Graphics lowered to ${this.quality} for a steady frame rate`); } else if (this.slow < -6 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.05); this.slow = 0; this.resize(); } }
    this.frame(dt);
  }

  /** Advances and draws one frame. */
  frame(dt: number) {
    const v = this.veh, live = this.mode === 'drive', run = live || this.mode === 'menu', wet = U.uWet.value; this.wall += dt; v.hits.length = 0;
    if (run) {
      this.time += dt; U.uTime.value = this.time;
      const inp = live && !(this.race.on && this.race.count > 0) ? this.input(dt) : { throttle: 0, brake: live ? 1 : 0, steer: 0, hand: true };
      this.acc = Math.min(this.acc + dt, 0.12); const H = 1 / 120; while (this.acc >= H) { v.step(inp, H); this.acc -= H; }
      this.traffic.update(dt, this.time, v, U.uNight.value); this.raceTick(dt);
      if (live) { this.odo += v.speed * dt; this.top = Math.max(this.top, v.speed); if (v.pos.y < -1.6 || Math.max(Math.abs(v.pos.x), Math.abs(v.pos.z)) > HALF - 30) { this.respawn(); this.say('Recovered from the water'); } if (v.upsideT > 2.2) this.respawn(); }
      for (const h of v.hits) { this.shake = Math.min(1, this.shake + h.impulse / 14000); if (h.impulse > 1800) this.parts.sparks(h.x, h.y, h.z, v.vel, Math.min(24, 4 + h.impulse / 900)); }
      if (live) { this.parts.car(v, wet); this.skids.update(v, wet); } this.parts.update(dt, this.renderer.domElement.height);
      updateCity(this.cityFx, this.time, U.uNight.value);
    }
    this.toast.t = Math.max(0, this.toast.t - dt);
    v.matrix(clamp(this.acc * 120, 0, 1), this.carM, this.pPos, this.pQuat);
    const cv = this.views[this.carId]; if (cv) { cv.root.position.copy(this.pPos); cv.root.quaternion.copy(this.pQuat); poseCar(cv, v, U.uNight.value); }
    const f = new Vector3(0, 0, -1).applyQuaternion(this.pQuat); if (this.spot.visible) { this.spot.position.copy(this.pPos).addScaledVector(f, 2.1); this.spot.position.y += 0.25; this.spotT.position.copy(this.pPos).addScaledVector(f, 26); this.spotT.position.y -= 1.0; }
    this.camera(dt, f); U.uCam.value.copy(this.cam.position); this.dome.position.copy(this.cam.position);
    // shadow window follows the view, snapped to texels so edges do not crawl
    const look = this.cam.getWorldDirection(new Vector3()); look.y = 0; look.normalize(); const c = this.pPos.clone().addScaledVector(look, 55), tx = 250 / this.sun.shadow.mapSize.x, sx = new Vector3(0, 1, 0).cross(this.sunDir).normalize(), sy = this.sunDir.clone().cross(sx), a = Math.round(c.dot(sx) / tx) * tx, b = Math.round(c.dot(sy) / tx) * tx, d = c.dot(this.sunDir);
    this.sun.target.position.copy(sx).multiplyScalar(a).addScaledVector(sy, b).addScaledVector(this.sunDir, d); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 450);
    this.terrain.update(this.cam, QUAL[this.quality].lod); this.veg.update(this.cam); (this.rain.material as ShaderMaterial).uniforms.uVel.value.copy(v.vel);
    this.mb.frame(this.cam, this.carM, run && this.camMode < 4 && this.mode === 'drive' ? clamp(0.011 / dt, 0.2, 1) : 0);
    this.audio.update(v, this.camMode === 3, wet, live);
    this.renderer.info.reset(); this.reflect(); this.composer.render(dt);
  }

  /** Mirrors the scene in the flat city streets while they are wet. */
  private reflect() {
    const c = this.cam, p = c.position, Y = CITY_Y, on = U.uWet.value > 0.5 && this.quality !== 'low' && Math.max(Math.abs(p.x), Math.abs(p.z)) < CITY_HALF + 40 && p.y > Y + 0.1;
    U.uRefK.value = on ? 1 : 0; if (!on) return;
    const v = this.refCam, look = c.getWorldDirection(new Vector3()), up = new Vector3(0, 1, 0).applyQuaternion(c.quaternion);
    v.position.set(p.x, 2 * Y - p.y, p.z); v.up.set(up.x, -up.y, up.z); v.lookAt(p.x + look.x, 2 * Y - p.y - look.y, p.z + look.z);
    v.near = c.near; v.far = 1500; v.updateMatrixWorld(); v.projectionMatrix.copy(c.projectionMatrix);
    U.uRefM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // oblique near plane: drop everything below street level
    const pl = new Plane(new Vector3(0, 1, 0), -Y - 0.02).applyMatrix4(v.matrixWorldInverse), k = new Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), m = v.projectionMatrix, e = m.elements;
    const q = new Vector4((Math.sign(k.x) + e[8]) / e[0], (Math.sign(k.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); k.multiplyScalar(2 / k.dot(q)); e[2] = k.x; e[6] = k.y; e[10] = k.z + 1; e[14] = k.w;
    v.projectionMatrixInverse.copy(m).invert();
    const hide = [this.roadsG, this.veg.grass, this.rain, this.parts.points, this.skids.mesh, this.terrain.group], was = hide.map((o) => o.visible), r = this.renderer; hide.forEach((o) => (o.visible = false));
    const au = r.shadowMap.autoUpdate, ac = r.autoClear; r.shadowMap.autoUpdate = false; r.autoClear = true; r.setRenderTarget(this.refRT); r.render(this.scene, v); r.setRenderTarget(null); r.shadowMap.autoUpdate = au; r.autoClear = ac;
    hide.forEach((o, i) => (o.visible = was[i]));
  }

  private blocked(from: Vector3, to: Vector3) { // keeps the chase camera out of buildings
    const W = this.world; let t = 1; for (let i = 1; i <= 8; i++) { const x = lerp(from.x, to.x, i / 8), z = lerp(from.z, to.z, i / 8); this.near.clear(); W.collidersNear(x, z, this.near); for (const c of this.near) if (c.kind === 1) { const dx = x - c.x, dz = z - c.z; if (Math.abs(dx * c.c - dz * c.s) < c.hx + 0.4 && Math.abs(dx * c.s + dz * c.c) < c.hz + 0.4 && to.y < c.y1) { t = Math.min(t, (i - 1) / 8); } } } return t;
  }
  private near = new Set<Parameters<World['addCollider']>[0]>();
  private camera(dt: number, f: Vector3) {
    const v = this.veh, c = this.cam, p = this.pPos, s = v.speed, cv = this.views[this.carId], D = this.drag; let fov = 58, near = 0.25;
    D.idle += dt; if (D.idle > 1.6 && s > 2 && !D.on) { D.yaw *= Math.exp(-dt * 3); D.pitch *= Math.exp(-dt * 3); }
    this.shake *= Math.exp(-dt * 5);
    cv?.glass.forEach((g) => (g.opacity = this.camMode === 3 && this.mode !== 'menu' ? 0.08 : 0.42));
    if (this.mode === 'menu') {
      this.orbit += dt * 0.09; const a = v.yaw() + this.orbit + D.yaw, r = 6.4;
      c.position.set(p.x + Math.sin(a) * r, p.y + 0.75 + D.pitch * 2 + Math.sin(this.orbit * 0.7) * 0.25, p.z + Math.cos(a) * r);
      const side = new Vector3(Math.cos(a), 0, -Math.sin(a)); const k = c.aspect > 1.1 ? -1.35 : 0; c.lookAt(p.x + side.x * k, p.y + 0.15 + (c.aspect > 1.1 ? 0 : -0.7), p.z + side.z * k); fov = c.aspect > 1.1 ? 42 : 62;
    } else if (this.camMode <= 1) {
      const far = this.camMode === 1, dist = (far ? 8.6 : 5.9) + s * 0.012, h = far ? 2.9 : 1.75;
      let want = Math.atan2(-f.x, -f.z); if (s > 5 && v.forwardSpeed() > 2) { const vy = Math.atan2(-v.vel.x, -v.vel.z); want += clamp(Math.atan2(Math.sin(vy - want), Math.cos(vy - want)), -0.7, 0.7) * 0.55; }
      this.camYaw += Math.atan2(Math.sin(want - this.camYaw), Math.cos(want - this.camYaw)) * (1 - Math.exp(-dt * (4.2 + s * 0.05)));
      const a = this.camYaw + D.yaw + (this.keys.has('KeyB') ? Math.PI : 0), slope = clamp(f.y, -0.3, 0.3);
      const t = new Vector3(p.x + Math.sin(a) * dist * Math.cos(D.pitch), p.y + h - 0.3 - slope * dist * 0.75 + Math.sin(D.pitch) * dist, p.z + Math.cos(a) * dist * Math.cos(D.pitch)), look = new Vector3(p.x, p.y + 0.62, p.z);
      const k = Math.max(0.3, this.blocked(look, t)); t.lerpVectors(look, t, k); t.y = Math.max(t.y, this.world.ground(t.x, t.z).h + 0.5, 0.6);
      this.camPos.y += (t.y - this.camPos.y) * (1 - Math.exp(-dt * 9)); this.camPos.x = t.x; this.camPos.z = t.z; if (Math.abs(this.camPos.y - t.y) > 4) this.camPos.y = t.y;
      c.position.copy(this.camPos); look.addScaledVector(new Vector3(-Math.sin(a), 0, -Math.cos(a)), 3.2); look.y += 0.18; c.up.set(0, 1, 0); c.lookAt(look); fov = 56 + clamp(s / 85, 0, 1) * 20;
    } else if (this.camMode === 4) {
      if (this.track.distanceTo(p) > 85) { const dir = s > 2 ? v.vel.clone().normalize() : f.clone(), side = Math.random() < 0.5 ? -1 : 1, q = p.clone().addScaledVector(dir, 48); const inC = Math.max(Math.abs(q.x), Math.abs(q.z)) < CITY_HALF; const o = inC ? 8.8 : 11; q.x += -dir.z * side * o; q.z += dir.x * side * o; q.y = Math.max(this.world.ground(q.x, q.z).h, 0) + 1.1 + Math.random() * 2.2; this.track.copy(q); }
      c.position.copy(this.track); c.lookAt(p.x, p.y + 0.2, p.z); fov = clamp(1100 / Math.max(this.track.distanceTo(p), 10), 13, 62);
    } else {
      const e = this.camMode === 2 || !cv ? new Vector3(0, 0.55, -0.75) : cv.eye.clone(); c.position.copy(e.applyQuaternion(this.pQuat).add(p)); const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), D.yaw + (this.keys.has('KeyB') ? Math.PI : 0) - v.steer * 0.25); const q2 = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.045 - D.pitch);
      c.quaternion.copy(this.pQuat).multiply(q).multiply(q2); fov = (this.camMode === 3 ? 66 : 62) + clamp(s / 85, 0, 1) * 13; near = 0.08;
    }
    const sh = this.shake * 0.12 + (this.mode === 'drive' && this.camMode < 4 ? smooth(35, 90, s) * 0.006 + (v.wheels.some((w) => w.grounded && w.surf > 1) ? Math.min(s, 25) * 0.0007 : 0) : 0);
    if (sh > 0.0004) { c.position.x += Math.sin(this.wall * 61) * sh; c.position.y += Math.sin(this.wall * 73 + 1) * sh; c.rotateZ(Math.sin(this.wall * 47) * sh * 0.12); }
    if (Math.abs(c.fov - fov) > 0.02 || c.near !== near) { c.fov = near !== c.near ? fov : lerp(c.fov, fov, 1 - Math.exp(-dt * 5)); c.near = near; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
  }
}
export type { InstancedMesh, MeshStandardMaterial };
