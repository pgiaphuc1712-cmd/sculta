// Headless audio harness: a minimal WebAudio stub that really renders buffers,
// so we can run the engine synthesis and inspect the waveforms it produces.
// Run: node tools/smoke-audio.mjs
const TAU = Math.PI * 2;

class Param {
  constructor(v = 0) { this.value = v; this.calls = 0; }
  setValueAtTime(v) { this.value = v; this.calls++; return this; }
  setTargetAtTime(v) { this.value = v; this.calls++; return this; }
  exponentialRampToValueAtTime(v) { this.value = v; this.calls++; return this; }
  linearRampToValueAtTime(v) { this.value = v; this.calls++; return this; }
  cancelScheduledValues() { return this; }
}
class Node {
  constructor(ctx) { this.ctx = ctx; this.to = []; }
  connect(d) { this.to.push(d); return d; }
  disconnect() {}
}
class Gain extends Node { constructor(c) { super(c); this.gain = new Param(1); } }
class Filter extends Node {
  constructor(c) { super(c); this.type = 'lowpass'; this.frequency = new Param(350); this.Q = new Param(1); this.gain = new Param(0); }
}
class Osc extends Node {
  constructor(c) { super(c); this.type = 'sine'; this.frequency = new Param(440); this.started = false; }
  start() { this.started = true; }
  stop() { this.started = false; }
}
class BufSrc extends Node {
  constructor(c) { super(c); this.buffer = null; this.loop = false; this.playbackRate = new Param(1); this.started = false; }
  start() { this.started = true; }
  stop() { this.started = false; }
}
class Shaper extends Node { constructor(c) { super(c); this.curve = null; this.oversample = 'none'; } }
class Comp extends Node {
  constructor(c) {
    super(c);
    this.threshold = new Param(-24); this.knee = new Param(30); this.ratio = new Param(12);
    this.attack = new Param(0.003); this.release = new Param(0.25);
  }
}
class Panner extends Node {
  constructor(c) {
    super(c); this.panningModel = 'equalpower'; this.distanceModel = 'inverse';
    this.refDistance = 1; this.rolloffFactor = 1; this.maxDistance = 10000;
    this.positionX = new Param(0); this.positionY = new Param(0); this.positionZ = new Param(0);
  }
  setPosition(x, y, z) { this.positionX.value = x; this.positionY.value = y; this.positionZ.value = z; }
}
class Buf {
  constructor(ch, len, sr) {
    this.numberOfChannels = ch; this.length = len; this.sampleRate = sr;
    this._d = new Float32Array(len);
  }
  getChannelData() { return this._d; }
}
class Ctx {
  constructor() {
    this.sampleRate = 44100; this.currentTime = 0; this.state = 'running';
    this.destination = new Node(this);
    this.listener = {
      positionX: new Param(0), positionY: new Param(0), positionZ: new Param(0),
      forwardX: new Param(0), forwardY: new Param(0), forwardZ: new Param(-1),
      upX: new Param(0), upY: new Param(1), upZ: new Param(0),
    };
  }
  createGain() { return new Gain(this); }
  createBiquadFilter() { return new Filter(this); }
  createOscillator() { return new Osc(this); }
  createBufferSource() { return new BufSrc(this); }
  createWaveShaper() { return new Shaper(this); }
  createDynamicsCompressor() { return new Comp(this); }
  createPanner() { return new Panner(this); }
  createBuffer(ch, len, sr) { return new Buf(ch, len, sr); }
  resume() { this.state = 'running'; }
  suspend() { this.state = 'suspended'; }
}
globalThis.window = globalThis;
globalThis.AudioContext = Ctx;
globalThis.document = { createElement: () => ({}) };

const { GameAudio, renderEngineCycle, engineSignature } = await import('../src/audio.js');
const { SPECS, CAR_ORDER } = await import('../src/specs.js');

// ---------------------------------------------------------- waveform analysis
/** magnitude of the DFT bin nearest `freq` (Goertzel-ish direct evaluation) */
function magAt(data, sr, freq) {
  const N = Math.min(data.length, 16384);
  let re = 0, im = 0;
  const w = (TAU * freq) / sr;
  for (let i = 0; i < N; i++) {
    re += data[i] * Math.cos(w * i);
    im -= data[i] * Math.sin(w * i);
  }
  return (2 * Math.sqrt(re * re + im * im)) / N;
}
/** energy that is NOT on a firing order — i.e. roughness / burble.
 *  f0 = the 720° cycle frequency; clean engines put their energy on multiples
 *  of the firing frequency (every 8th multiple of f0 for a V8). */
function burbleRatio(d, sr, fire, cyl) {
  const f0 = fire / cyl;          // the 720° cycle rate (rpm/120)
  // orders = multiples of the firing frequency; everything else is roughness
  let order = 0, sub = 0;
  for (let k = 1; k <= 40; k++) {
    const f = f0 * k;
    if (f > sr / 2.2) break;
    const m = magAt(d, sr, f);
    if (k % cyl === 0) order += m; else sub += m;   // orders sit on multiples of the firing freq
  }
  return sub / (order + 1e-9);
}
function rms(data) { let s = 0; for (let i = 0; i < data.length; i++) s += data[i] * data[i]; return Math.sqrt(s / data.length); }
function peak(data) { let p = 0; for (let i = 0; i < data.length; i++) p = Math.max(p, Math.abs(data[i])); return p; }

const ctx = new Ctx();
const RPM = 3000;
console.log('--- engine-cycle rendering @ ' + RPM + ' rpm (1 cycle = 720°, 2 revs) ---');
console.log('key      firingHz   pulses/cyc   peak    rms     fireMag   halfOrderMag  ratio');
const results = {};
for (const key of ['i4', 'i6', 'f6', 'v8cross', 'v8flat', 'v10', 'v12']) {
  const sig = { key, cylinders: { i4: 4, i6: 6, f6: 6, v8cross: 8, v8flat: 8, v10: 10, v12: 12 }[key] };
  const buf = renderEngineCycle(ctx, sig, RPM, 1);
  const d = buf.getChannelData(0);
  const cyl = sig.cylinders;
  const fire = (RPM / 60) * (cyl / 2);          // firing frequency of a 4-stroke
  const half = fire / 2;                        // half-order: the burble component
  const fm = magAt(d, buf.sampleRate, fire);
  const hm = magAt(d, buf.sampleRate, half);
  const ratio = burbleRatio(d, buf.sampleRate, fire, cyl);
  results[key] = { buf, d, fire, fm, hm, ratio };
  console.log(
    key.padEnd(9),
    fire.toFixed(1).padStart(8),
    String(cyl).padStart(10),
    peak(d).toFixed(3).padStart(7),
    rms(d).toFixed(3).padStart(7),
    fm.toFixed(4).padStart(9),
    hm.toFixed(4).padStart(12),
    results[key].ratio.toFixed(3).padStart(7),
  );
}

// assertions that prove the synthesis is physically meaningful
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
for (const key of Object.keys(results)) {
  const r = results[key];
  if (!(peak(r.d) > 0.5 && peak(r.d) <= 1.0)) fail(`${key}: peak ${peak(r.d)} not normalised`);
  if (!(rms(r.d) > 0.05)) fail(`${key}: buffer is (nearly) silent`);
  if (!(r.fm > 0.01)) fail(`${key}: no energy at the firing frequency ${r.fire} Hz`);
}
// the V8 burble: a crossplane must carry far more non-firing-order energy than
// a flat-plane, which fires evenly and therefore shrieks cleanly
const cross = results.v8cross.ratio, flat = results.v8flat.ratio;
console.log(`\nnon-firing-order energy: crossplane V8 ${cross.toFixed(3)}  |  flat-plane V8 ${flat.toFixed(3)}  -> burble ${(cross / flat).toFixed(2)}x`);
if (!(cross > flat * 1.5)) fail('crossplane V8 does not burble more than flat-plane');
// ...and the real signature: even engines concentrate their energy ON the firing
// order, while a crossplane V8 smears it across sub-orders (that IS the burble)
const r4 = results.i4, r6 = results.f6, rC = results.v8cross, rF = results.v8flat;
console.log(`firing-order strength: i4 ${r4.fm.toFixed(3)} | f6 ${r6.fm.toFixed(3)} | flat-plane V8 ${rF.fm.toFixed(3)} | crossplane V8 ${rC.fm.toFixed(3)}`);
if (!(r4.fm > rC.fm * 2)) fail('an i4 should sit far harder on its firing order than a crossplane V8');
if (!(rF.fm > rC.fm * 1.8)) fail('a flat-plane V8 should be cleaner than a crossplane V8');
if (!(r4.ratio < rC.ratio && r6.ratio < rC.ratio)) fail('even-firing engines should be cleaner than a crossplane V8');
// a V12 fires twice as often as an i4 at the same rpm
if (!(results.v12.fire > results.i4.fire * 2.9)) fail('V12 firing frequency wrong');

// ---------------------------------------------------------- full GameAudio run
const audio = new GameAudio();
audio.init();
if (!audio.ready) fail('audio did not init');
audio.setSpec(SPECS['vesper-k04']);           // crossplane-ish turbo V8
console.log(`\nplayer engine voice: key=${audio.sig.key} cylinders=${audio.sig.cylinders} turbo=${audio.sig.turbo} bands=${audio.voice.bands.length}`);

// simulate a full pull: idle -> redline -> shift -> overrun -> limiter
let maxGain = 0, pops = 0;
const realPop = audio._pop.bind(audio);
audio._pop = (s) => { pops++; realPop(s); };
const dt = 1 / 60;
let rpm = 900, gear = 1, speed = 0;
for (let f = 0; f < 600; f++) {
  const throttle = f < 380 ? 1 : 0;
  const limiter = rpm > 7300;
  rpm = throttle ? Math.min(7700, rpm + 26) : Math.max(900, rpm - 34);
  speed = Math.max(0, speed + (throttle ? 0.5 : -0.2));
  if (rpm > 7300 && throttle) { gear = Math.min(6, gear + 1); rpm = 5200; audio.shift(); }
  ctx.currentTime += dt;
  audio.update({
    rpm, redline: 7600, throttle, load: throttle * 0.9, speed, slip: f % 97 === 0 ? 0.8 : 0,
    surface: 'asphalt', ev: false, cylinders: 8, turbo: true, engineType: 'v8',
    idle: 850, klass: 'Hypercar', gear, limiter, exteriorFactor: 1, impact: 0, dt,
  });
  maxGain = Math.max(maxGain, audio.engineGain.gain.value);
}
await new Promise((r) => setTimeout(r, 400));   // crackle pops are scheduled with setTimeout
console.log(`simulated 10 s pull: engineGain peaked ${maxGain.toFixed(3)}, overrun pops ${pops}, boost ${audio._boost.toFixed(3)}, last rpm ${rpm.toFixed(0)}, redline ${audio.sig.redline}`);
if (!(maxGain > 0.2)) fail('engine gain stayed silent during a full-throttle pull');
if (!(pops > 0)) fail('no overrun crackle was generated on lift-off');
audio.backfire(); audio.blowoff(); audio.thump(0.5); audio.impact(0.8);

// every car in the garage must build a voice without throwing
for (const slug of CAR_ORDER) {
  audio.setSpec(SPECS[slug]);
  if (!audio.voice) fail(`${slug}: no voice`);
  const s = SPECS[slug];
  ctx.currentTime += dt;
  audio.update({
    rpm: s.idle + 2500, redline: s.redline, throttle: 0.8, load: 0.7, speed: 20,
    slip: 0, surface: 'asphalt', ev: !!s.engine.ev, cylinders: s.engine.cylinders,
    turbo: !!s.engine.turbo, engineType: s.engine.type, idle: s.idle, klass: s.klass,
    gear: 3, limiter: false, exteriorFactor: 1, impact: 0, dt,
  });
}
console.log(`all ${CAR_ORDER.length} cars build and drive a voice OK`);

// ---------------------------------------------------------- traffic voices
audio.setSpec(SPECS['lumen-c05']);
audio.setListener({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, dt);
const cars = [
  { slug: 'regalia-l08', pos: { x: 4, y: 0, z: -12 }, speed: 12 },
  { slug: 'aeris-r09', pos: { x: -4, y: 0, z: -30 }, speed: 15 },
  { slug: 'tidewater-63', pos: { x: 4, y: 0, z: -90 }, speed: 10 },
  { slug: 'lumen-c05', pos: { x: 200, y: 0, z: 200 }, speed: 9 },   // out of range
];
for (let f = 0; f < 60; f++) {
  ctx.currentTime += dt;
  // traffic approaches then passes
  cars[0].pos.z += 12 * dt; cars[1].pos.z += 15 * dt; cars[2].pos.z += 10 * dt;
  audio.setListener({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, dt);
  audio.updateTraffic(cars, dt);
}
console.log(`traffic voices: ${audio._traffic.size} created`);
const evV = audio._traffic.get('aeris-r09:1');
const near = audio._traffic.get('regalia-l08:0'), far = audio._traffic.get('lumen-c05:3');
console.log(`  near car gain ${near.g.gain.value.toFixed(3)} doppler-ish rate ${near.src.playbackRate.value.toFixed(3)} lp ${near.lp.frequency.value.toFixed(0)}Hz`);
console.log(`  far  car gain ${far.g.gain.value.toFixed(4)} (should be ~0)`);
console.log(`  EV voice uses oscillator: ${!!(evV && evV.osc)}`);
if (!(evV && evV.osc)) fail('EV traffic car should whine, not fire');
console.log(`  pass-by whoosh gain ${audio.passby.g.gain.value.toFixed(3)}`);
if (!(near.g.gain.value > 0.01)) fail('nearby traffic car is inaudible');
if (!(far.g.gain.value < 0.001)) fail('far traffic car should be silent beyond range');

// doppler sanity: approaching car should be pitched up
const v0 = near;
v0.prev = { x: 4, y: 0, z: -40 }; v0.vel = { x: 0, y: 0, z: 14 };
ctx.currentTime += dt;
audio.setListener({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, dt);
audio.updateTraffic([{ slug: 'regalia-l08', pos: { x: 4, y: 0, z: -38 }, speed: 14 }], dt);
const approaching = v0.src.playbackRate.value;
v0.prev = { x: 4, y: 0, z: -20 }; v0.vel = { x: 0, y: 0, z: -14 };
ctx.currentTime += dt;
audio.setListener({ x: 0, y: 2, z: 0 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, dt);
audio.updateTraffic([{ slug: 'regalia-l08', pos: { x: 4, y: 0, z: -22 }, speed: 14 }], dt);
const receding = v0.src.playbackRate.value;
console.log(`  doppler: approaching rate ${approaching.toFixed(3)} > receding rate ${receding.toFixed(3)}`);
if (!(approaching > receding)) fail('doppler is inverted');

// muffling + mute
audio.setMuted(true);
if (audio.master.gain.value !== 0) fail('mute did not silence the master bus');
audio.setMuted(false);

console.log(process.exitCode ? '\nFAILURES ABOVE' : '\nALL AUDIO CHECKS PASSED');
