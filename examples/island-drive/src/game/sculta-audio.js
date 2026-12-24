// Procedural car audio, v2.
//
// What changed: the engine is no longer three oscillators buzzing at the firing
// frequency. Each engine gets a set of *rendered engine-cycle loops* — one 720°
// four-stroke cycle of exhaust pressure pulses per rpm band, off-load and
// on-load — built additively from the real firing order of that engine. A
// crossplane V8 therefore burbles because its two banks fire unevenly, a
// flat-plane V8 shrieks because they fire evenly, a V12 is smooth because it has
// twelve evenly spaced pulses, and a flat-six howls because each bank fires
// evenly at 240°. Looping the cycle with playbackRate = rpm / bandRpm gives the
// right pitch, while crossfading between three rpm bands keeps the exhaust
// resonances (which do *not* scale with rpm) in the right place.
//
// Around that: intake roar, valvetrain noise, gear whine, turbo spool + wastegate
// flutter, overrun crackle, a proper rev-limiter stutter, tonal tyre squeal,
// speed-dependent road roar, and positional AI traffic with doppler.
//
// Still no audio files — everything is synthesised at runtime.
import { SPECS } from './sculta-specs.js';

const TAU = Math.PI * 2;
const SOUND_SPEED = 343;

// ------------------------------------------------------------------ firing orders
// Angles are degrees of the 720° four-stroke cycle. `bank` maps a cylinder to
// an exhaust bank: uneven per-bank intervals are exactly what makes a crossplane
// V8 burble, and even ones are what make a flat-plane V8 scream.
const FIRING = {
  i4: { n: 4, order: [1, 3, 4, 2], bank: { 1: 0, 2: 0, 3: 0, 4: 0 } },
  i6: { n: 6, order: [1, 5, 3, 6, 2, 4], bank: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 } },
  f6: { n: 6, order: [1, 6, 2, 4, 3, 5], bank: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1, 6: 1 } },
  v8cross: { n: 8, order: [1, 8, 4, 3, 6, 5, 7, 2], bank: { 1: 0, 3: 0, 5: 0, 7: 0, 2: 1, 4: 1, 6: 1, 8: 1 } },
  v8flat: { n: 8, order: [1, 8, 3, 6, 4, 5, 2, 7], bank: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1, 6: 1, 7: 1, 8: 1 } },
  v10: {
    n: 10, order: [1, 6, 5, 10, 2, 7, 3, 8, 4, 9],
    bank: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 },
  },
  v12: {
    n: 12, order: [1, 7, 5, 11, 3, 9, 6, 12, 2, 8, 4, 10],
    bank: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1 },
  },
};

// Per-type character: exhaust resonances (Hz), rasp, burble, brightness, howl.
const CHARACTER = {
  i4: { fLow: 72, fMid: 205, fTop: 620, rasp: 0.55, burble: 0.10, bright: 0.55, pulses: 'even', whine: 0.25 },
  i6: { fLow: 84, fMid: 240, fTop: 700, rasp: 0.45, burble: 0.06, bright: 0.70, pulses: 'even', whine: 0.35 },
  f6: { fLow: 96, fMid: 285, fTop: 880, rasp: 0.52, burble: 0.08, bright: 0.92, pulses: 'even', whine: 0.5 },
  v8cross: { fLow: 66, fMid: 190, fTop: 560, rasp: 0.62, burble: 1.00, bright: 0.60, pulses: 'uneven', whine: 0.2 },
  v8flat: { fLow: 88, fMid: 262, fTop: 820, rasp: 0.78, burble: 0.10, bright: 0.95, pulses: 'even', whine: 0.45 },
  v10: { fLow: 104, fMid: 310, fTop: 950, rasp: 0.74, burble: 0.16, bright: 0.98, pulses: 'even', whine: 0.5 },
  v12: { fLow: 112, fMid: 330, fTop: 1020, rasp: 0.58, burble: 0.12, bright: 1.00, pulses: 'even', whine: 0.55 },
};

const RPM_BANDS = [1250, 3500, 6600];   // reference rpm each loop is rendered at

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Firing angles (deg of 720°) per exhaust bank for an engine key. */
function bankAngles(key) {
  const f = FIRING[key] || FIRING.i4;
  const step = 720 / f.n;
  const banks = [];
  f.order.forEach((cyl, i) => {
    const b = f.bank[cyl] ?? 0;
    (banks[b] || (banks[b] = [])).push({ angle: i * step, cyl });
  });
  return banks;
}

/** Classify a spec into one of the FIRING/CHARACTER keys. */
export function engineSignature(spec = {}) {
  const e = spec.engine || {};
  const cyl = e.cylinders || 4;
  const type = e.type || 'i4';
  const klass = spec.klass || '';
  const redline = spec.redline || 7000;
  let key;
  if (type === 'v8') {
    // flat-plane V8s live in the high-revving oval/classic racers
    const flat = /Oval|Classic|Track/i.test(klass) || redline >= 8000;
    key = flat ? 'v8flat' : 'v8cross';
  } else if (type === 'v12') key = 'v12';
  else if (type === 'v10') key = 'v10';
  else if (type === 'f6') key = 'f6';
  else if (type === 'i6') key = 'i6';
  else key = 'i4';
  return {
    key, type, cylinders: cyl, turbo: !!e.turbo,
    // the EV flag is declared on the spec root *and* (sometimes) in engine.type
    ev: !!(e.ev || e.type === 'ev' || spec.ev),
    redline, idle: spec.idle || 850, klass,
    whine: /Racer|Track/i.test(klass) ? 1 : /Sports|Speedster/i.test(klass) ? 0.55 : 0.3,
    crackle: /Racer|Track|Rally/i.test(klass) ? 1 : /Sports|Speedster/i.test(klass) ? 0.7 : 0.35,
    power: spec.powerKW || 300,
  };
}

// ------------------------------------------------------------------ cycle renderer
/**
 * Render one looping engine-cycle buffer.
 * @param ctx   AudioContext
 * @param sig   engineSignature()
 * @param refRpm rpm the loop represents
 * @param load  0 = closed throttle / engine braking, 1 = wide open
 */
export function renderEngineCycle(ctx, sig, refRpm, load) {
  const sr = ctx.sampleRate;
  const ch = CHARACTER[sig.key] || CHARACTER.i4;
  const banks = bankAngles(sig.key);
  const rnd = mulberry((refRpm * 7919 + sig.key.length * 104729 + Math.round(load * 1000)) >>> 0);

  const cycleSec = 120 / refRpm;             // 720° = 2 revolutions
  const nCycles = Math.max(4, Math.min(24, Math.round(0.34 / cycleSec)));
  const total = Math.max(64, Math.round(nCycles * cycleSec * sr));
  const sp = total / nCycles;                // samples per cycle (fractional)

  const buf = ctx.createBuffer(1, total, sr);
  const out = buf.getChannelData(0);

  // per-cylinder personality: no two cylinders make identical pressure
  // Real cylinders are nearly identical: peak-pressure spread is a few percent
  // and firing timing scatter is ~1° of crank. Keep it small — scatter that is
  // too large smears every engine into the same generic roughness and hides the
  // firing order, which is the whole point of this synthesis.
  const cylVar = [];
  const nCyl = (FIRING[sig.key] || FIRING.i4).n;
  for (let i = 1; i <= nCyl; i++) {
    cylVar[i] = {
      amp: 0.955 + rnd() * 0.09,           // ±4.5 % pressure
      timing: (rnd() - 0.5) * 0.004,       // ±0.2 % of 720° ≈ ±1.4° crank
      tune: 0.982 + rnd() * 0.036,
    };
  }
  // Per-bank exhaust path. Real banks differ a little (routing, length) but not
  // much — if they differ a lot the sum beats at the bank firing frequency and
  // every engine sounds rough, which is exactly how you lose the distinction
  // between a crossplane V8 (uneven firing -> burble) and a flat-plane one
  // (even firing -> clean shriek).
  const bankVar = banks.map((_, b) => ({
    delay: (b === 0 ? 0 : 0.00012 + rnd() * 0.00016),
    gain: b === 0 ? 1 : 0.975 + rnd() * 0.04,
    tune: b === 0 ? 1 : 1.004 + rnd() * 0.012,
  }));

  const onLoad = load;
  // A firing event is a sharp pressure spike; the pipes then ring briefly. Keep
  // the spike dominant (it carries the firing order) and the ring as colour —
  // ring too long and you hear the resonance instead of the engine.
  // Under power the spikes get sharper, louder and raspier; on the overrun they
  // go soft and chuffy.
  const p = {
    attack: 0.0005 + (1 - onLoad) * 0.0025,
    tauSharp: 0.0016 + (1 - onLoad) * 0.0013,   // the firing transient itself
    tauLow: 0.0048 + (1 - onLoad) * 0.0032,     // exhaust boom
    tauMid: 0.0030 + (1 - onLoad) * 0.0020,     // pipe resonance
    tauN: 0.0016 + (1 - onLoad) * 0.0009,       // gas turbulence
    amp: 0.55 + onLoad * 0.45,
    rasp: ch.rasp * (0.35 + onLoad * 0.85),
    fLow: ch.fLow * (0.95 + onLoad * 0.12),
    fMid: ch.fMid * (0.9 + onLoad * 0.22),
    fTop: ch.fTop * (0.85 + onLoad * 0.3),
  };

  const writePulse = (startSample, amp, tuneF, raspAmt) => {
    const len = Math.min(total, Math.round(sr * (p.tauLow * 6)));
    const phase = rnd() * TAU;
    let nz = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const atk = 1 - Math.exp(-t / p.attack);
      // the spike: this is the firing event, and it is what encodes the order
      const sharp = Math.exp(-t / p.tauSharp) * (1 + 0.45 * ch.bright);
      // the exhaust answering it
      const body = Math.exp(-t / p.tauLow) * Math.sin(TAU * p.fLow * tuneF * t);
      const mid = Math.exp(-t / p.tauMid) * Math.sin(TAU * p.fMid * tuneF * t + phase);
      const top = Math.exp(-t / (p.tauMid * 0.5)) * Math.sin(TAU * p.fTop * tuneF * t + phase * 1.7);
      // one-pole lowpassed noise = turbulent gas, not white hiss
      nz += ((rnd() * 2 - 1) - nz) * (0.35 + 0.4 * onLoad);
      const noise = nz * Math.exp(-t / p.tauN) * raspAmt;
      const v = amp * atk * (sharp + 0.52 * body + 0.30 * mid + 0.16 * top + noise);
      out[(startSample + i) % total] += v;
    }
  };

  for (let c = 0; c < nCycles; c++) {
    const cycleJitter = 1 + (rnd() - 0.5) * (0.006 + ch.burble * 0.02);
    for (let b = 0; b < banks.length; b++) {
      const bv = bankVar[b];
      for (const ev of banks[b]) {
        const cv = cylVar[ev.cyl] || { amp: 1, timing: 0, tune: 1 };
        const angle = ev.angle / 720 + cv.timing;
        const s = (c + angle) * sp * cycleJitter + bv.delay * sr;
        writePulse(
          ((Math.round(s) % total) + total) % total,
          p.amp * cv.amp * bv.gain,
          cv.tune * bv.tune,
          p.rasp,
        );
      }
    }
  }

  // half-order burble: crossplane V8s only really wobble at low rpm
  if (ch.burble > 0.5) {
    const burbleDepth = ch.burble * (0.25 + 0.5 * (1 - Math.min(1, refRpm / 4200)));
    for (let i = 0; i < total; i++) {
      const ph = (i / sp) * 0.5;                        // half the firing order
      out[i] *= 1 - burbleDepth * 0.5 * (1 + Math.sin(TAU * ph));
    }
  }

  // soft clip under power: the grit that only appears on throttle
  const drive = 1 + onLoad * (1.6 + ch.bright);
  let dc = 0;
  for (let i = 0; i < total; i++) {
    let x = out[i] * drive;
    x = x / (1 + Math.abs(x) * 0.55);                   // soft saturation
    out[i] = x;
    dc += x;
  }
  dc /= total;
  let peak = 0.0001;
  for (let i = 0; i < total; i++) { out[i] -= dc; const a = Math.abs(out[i]); if (a > peak) peak = a; }
  for (let i = 0; i < total; i++) out[i] /= peak;
  // Limit, then normalise. A V12's pulses overlap so heavily that normalising
  // to the peak alone leaves it quiet and thin next to an i4; a limiter gives
  // every engine the same perceived density.
  const density = 1.5 + ch.bright * 0.9;
  const kd = Math.tanh(density);
  peak = 0.0001;
  for (let i = 0; i < total; i++) {
    const x = Math.tanh(out[i] * density) / kd;
    out[i] = x;
    const a = Math.abs(x);
    if (a > peak) peak = a;
  }
  const norm = 0.92 / peak;
  for (let i = 0; i < total; i++) out[i] *= norm;

  return buf;
}

// ------------------------------------------------------------------ the engine
export class GameAudio {
  constructor() {
    this.ready = false;
    this.muted = false;
    this.ctx = null;
    this.sig = null;
    this.voice = null;
    this._cycleCache = new Map();
    this._traffic = new Map();
    this._listenerPrev = null;
    this._prevThrottle = 0;
    this._prevRpm = 0;
    this._boost = 0;
    this._limiterPhase = 0;
    this._crackleCooldown = 0;
    this._time = 0;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -12;
    this.comp.knee.value = 22;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.2;
    this.master.connect(this.comp).connect(ctx.destination);

    // camera-dependent damping (cockpit vs outside)
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 16000;
    this.muffle.connect(this.master);

    // ---- player engine bus ----
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineLP = ctx.createBiquadFilter();
    this.engineLP.type = 'lowpass';
    this.engineLP.frequency.value = 2200;
    this.engineLP.Q.value = 0.7;
    this.engineHP = ctx.createBiquadFilter();
    this.engineHP.type = 'highpass';
    this.engineHP.frequency.value = 28;
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = this.makeDistortion(0.35);
    this.shaper.oversample = '2x';
    this.engineGain.connect(this.engineLP).connect(this.engineHP).connect(this.shaper).connect(this.muffle);

    // exhaust formants (fixed by pipe geometry, NOT by rpm)
    this.bodyEQ = ctx.createGain();
    this.bodyEQ.gain.value = 1;
    this.formants = [70, 190, 560].map((f) => {
      const b = ctx.createBiquadFilter();
      b.type = 'peaking';
      b.frequency.value = f;
      b.Q.value = 2.2;
      b.gain.value = 0;
      this.bodyEQ.connect(b).connect(this.engineGain);
      return b;
    });
    this.bodyEQ.connect(this.engineGain);          // dry path

    this.engineSum = ctx.createGain();
    this.engineSum.gain.value = 1;
    this.engineSum.connect(this.bodyEQ);

    // ---- noise beds ----
    this.noiseBuf = this.makeNoise(2);
    const noiseLoop = () => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf; s.loop = true; s.start();
      return s;
    };
    const bed = (type, freq, Q) => {
      const src = noiseLoop();
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = Q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.muffle);
      return { src, f, g };
    };
    this.intake = bed('bandpass', 700, 1.3);        // induction roar
    this.mech = bed('bandpass', 2600, 3.5);         // valvetrain / injector tick
    this.skid = bed('bandpass', 1450, 0.9);         // tyre scrub
    this.wind = bed('lowpass', 500, 0.5);           // air
    this.road = bed('bandpass', 620, 0.55);         // tyre roar on tarmac
    this.rumble = bed('lowpass', 220, 0.6);         // rough surfaces
    this.passby = bed('bandpass', 900, 0.4);        // AI cars slicing past

    // tonal tyre squeal (real squeal is a resonant tone, not just noise)
    this.squeal = [0, 1].map((i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 760 + i * 180;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 900 + i * 200; bp.Q.value = 6;
      const g = ctx.createGain(); g.gain.value = 0;
      o.connect(bp).connect(g).connect(this.muffle);
      o.start();
      return { o, bp, g };
    });

    // ---- transmission / turbo ----
    this.whine = ctx.createOscillator();            // gear whine
    this.whine.type = 'triangle';
    this.whineBP = ctx.createBiquadFilter();
    this.whineBP.type = 'bandpass'; this.whineBP.frequency.value = 1400; this.whineBP.Q.value = 1.1;
    this.whineGain = ctx.createGain(); this.whineGain.gain.value = 0;
    this.whine.connect(this.whineBP).connect(this.whineGain).connect(this.muffle);
    this.whine.start();

    this.turboOsc = ctx.createOscillator();        // turbo spool
    this.turboOsc.type = 'sine';
    this.turboGain = ctx.createGain(); this.turboGain.gain.value = 0;
    this.turboBP = ctx.createBiquadFilter();
    this.turboBP.type = 'bandpass'; this.turboBP.frequency.value = 5200; this.turboBP.Q.value = 1.6;
    this.turboOsc.connect(this.turboGain).connect(this.turboBP).connect(this.muffle);
    this.turboOsc.start();

    // EV drive unit: inverter whine + motor whine (no firing order)
    this.ev = [0, 1, 2].map((i) => {
      const o = ctx.createOscillator();
      o.type = i === 1 ? 'triangle' : 'sine';
      const g = ctx.createGain(); g.gain.value = 0;
      o.connect(g).connect(this.muffle);
      o.start();
      return { o, g };
    });

    // ---- AI traffic bus ----
    this.trafficGain = ctx.createGain();
    this.trafficGain.gain.value = 0.9;
    this.trafficGain.connect(this.muffle);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 1;
    this.sfxGain.connect(this.muffle);

    this.ready = true;
    if (this._pendingSpec) { const sp = this._pendingSpec; this._pendingSpec = null; this.setSpec(sp); }
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }

  makeDistortion(amount) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / n) * 2 - 1;
      // asymmetric soft clip: even + odd harmonics, like a real exhaust
      curve[i] = Math.tanh(x * (1 + amount * 2.2)) * 0.92 + amount * 0.12 * x * x;
    }
    return curve;
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.04 * w) / 1.04;              // brownish
      d[i] = w * 0.6 + last * 2.2;
    }
    return buf;
  }

  // ---------------------------------------------------------------- engine voice
  /** (Re)build the player's engine from its spec. Safe to call on every car change. */
  setSpec(spec) {
    if (!this.ready) { this._pendingSpec = spec; return; }
    const sig = engineSignature(spec);
    const same = this.sig && this.sig.key === sig.key && this.sig.ev === sig.ev &&
      this.sig.turbo === sig.turbo && this.sig.redline === sig.redline;
    this.spec = spec;
    if (same) return;
    this._stopVoice();
    this.sig = sig;
    this.spec = spec;

    // silence whichever source the previous car used — otherwise switching from
    // the EV leaves its inverter whine droning over the new engine forever
    const now = this.ctx.currentTime;
    for (const q of this.ev) q.g.gain.setTargetAtTime(0, now, 0.05);
    this.turboGain.gain.setTargetAtTime(0, now, 0.05);
    this._boost = 0;
    this.engineGain.gain.setTargetAtTime(0, now, 0.05);
    for (const f of this.formants) f.gain.setTargetAtTime(0, now, 0.05);

    if (sig.ev) { this.voice = { ev: true }; this._startWhine(); return; }

    const ctx = this.ctx;
    const ch = CHARACTER[sig.key] || CHARACTER.i4;
    // three rpm bands x (off-load, on-load) loops
    const bands = RPM_BANDS.map((refRpm) => {
      const mk = (load) => {
        const src = ctx.createBufferSource();
        src.buffer = this._cycle(sig, refRpm, load);
        src.loop = true;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(g).connect(this.engineSum);
        src.start(ctx.currentTime, Math.random() * 0.2);
        return { src, g };
      };
      return { refRpm, off: mk(0.12), on: mk(1) };
    });

    // exhaust formants for this engine
    this.formants[0].frequency.value = ch.fLow;
    this.formants[1].frequency.value = ch.fMid;
    this.formants[2].frequency.value = ch.fTop;
    this.formants[0].gain.value = 7;               // the boom
    this.formants[1].gain.value = 4;
    this.formants[2].gain.value = 2.5 * ch.bright;
    this.engineHP.frequency.value = Math.max(22, ch.fLow * 0.42);

    this.voice = { ev: false, bands, ch };
    this._startEngineSound(sig);
  }

  _cycle(sig, refRpm, load) {
    const key = `${sig.key}|${refRpm}|${Math.round(load * 10)}`;
    let b = this._cycleCache.get(key);
    if (!b) { b = renderEngineCycle(this.ctx, sig, refRpm, load); this._cycleCache.set(key, b); }
    return b;
  }

  _stopVoice() {
    if (!this.voice || this.voice.ev || !this.voice.bands) return;
    const t = this.ctx.currentTime;
    for (const b of this.voice.bands) {
      for (const l of [b.off, b.on]) {
        try { l.g.gain.setTargetAtTime(0, t, 0.05); l.src.stop(t + 0.3); } catch (e) { /* already stopped */ }
      }
    }
  }

  /** starter motor + flare when a combustion engine is (re)selected */
  _startEngineSound(sig) {
    const ctx = this.ctx, t = ctx.currentTime;
    // starter: pulsed noise + whine for ~0.45 s
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.05);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 11;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.1;
    lfo.connect(lfoG).connect(g.gain);
    src.connect(bp).connect(g).connect(this.muffle);
    lfo.start(t); src.start(t);
    g.gain.setTargetAtTime(0.0001, t + 0.42, 0.06);
    src.stop(t + 0.7); lfo.stop(t + 0.7);
    // the engine catches: brief flare of the real thing
    this._flare = 0.55;
  }

  _startWhine() { this._flare = 0.25; }

  // ---------------------------------------------------------------- per-frame
  /**
   * s: { rpm, redline, throttle, load, speed, slip, surface, ev, cylinders, turbo,
   *      gear, limiter, exteriorFactor, impact, dt, engineType, idle, klass }
   */
  update(s) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dt = Math.min(0.05, s.dt || 0.016);
    this._time += dt;
    const ext = s.exteriorFactor ?? 1;
    const speed = Math.abs(s.speed || 0);
    const throttle = Math.max(0, Math.min(1, s.throttle || 0));
    const redline = Math.max(2000, s.redline || 7000);
    const rpm = Math.max(0, s.rpm || 0);
    const rpmN = Math.min(1.15, rpm / redline);

    if (s.ev || (this.voice && this.voice.ev)) this._updateEV(s, t, rpmN, speed, throttle);
    else if (this.voice) this._updateCombustion(s, t, dt, rpm, rpmN, throttle, ext, speed);

    this._updateRoad(s, t, speed, ext);

    // camera muffle: outside = open, cockpit = muffled and boomy
    this.muffle.frequency.setTargetAtTime(ext > 0.5 ? 16000 : 1100, t, 0.2);
    if (s.impact > 0.05) this.impact(s.impact);
    this._prevThrottle = throttle;
    this._prevRpm = rpm;
  }

  _updateCombustion(s, t, dt, rpm, rpmN, throttle, ext, speed) {
    const v = this.voice, sig = this.sig, ch = v.ch;
    const load = Math.max(0, Math.min(1, s.load ?? throttle));
    const redline = Math.max(2000, s.redline || sig.redline || 7000);

    // --- rpm band selection + crossfade (keeps formants where they belong)
    const bands = v.bands;
    let b0 = 0, b1 = 0, mix = 0;
    if (rpm <= bands[0].refRpm) { b0 = b1 = 0; mix = 0; }
    else if (rpm >= bands[2].refRpm) { b0 = b1 = 2; mix = 0; }
    else if (rpm < bands[1].refRpm) { b0 = 0; b1 = 1; mix = (rpm - bands[0].refRpm) / (bands[1].refRpm - bands[0].refRpm); }
    else { b0 = 1; b1 = 2; mix = (rpm - bands[1].refRpm) / (bands[2].refRpm - bands[1].refRpm); }

    // load blend: on-power vs overrun
    const onLoad = Math.max(throttle, load * 0.85);
    const onMix = Math.pow(onLoad, 0.7);
    for (let i = 0; i < 3; i++) {
      const w = i === b0 ? 1 - mix : i === b1 ? mix : 0;
      const b = bands[i];
      const rate = Math.max(0.28, Math.min(3.4, rpm / b.refRpm));
      b.off.src.playbackRate.setTargetAtTime(rate, t, 0.035);
      b.on.src.playbackRate.setTargetAtTime(rate, t, 0.035);
      b.off.g.gain.setTargetAtTime(w * (1 - onMix) * 0.85, t, 0.05);
      b.on.g.gain.setTargetAtTime(w * onMix, t, 0.05);
    }

    // --- rev limiter stutter: ignition cut bounces the engine off the limiter
    let gate = 1;
    if (s.limiter) {
      this._limiterPhase += dt * (11 + rpmN * 6);
      const f = this._limiterPhase % 1;
      gate = f < 0.42 ? 1 : 0.12;
      if (f < 0.06 && Math.random() < 0.5) this._pop(0.5 + Math.random() * 0.4);
    } else this._limiterPhase = 0;

    // --- level: engines are loud under power, quiet at idle
    const idleN = Math.min(1, rpm / Math.max(400, sig.idle * 1.6));
    const flare = this._flare > 0 ? (this._flare = Math.max(0, this._flare - dt * 1.1)) * 0.5 : 0;
    const level = (0.30 + onLoad * 0.62) * (0.45 + 0.55 * Math.min(1, rpmN * 1.3)) * (0.55 + 0.45 * idleN);
    this.engineGain.gain.setTargetAtTime(Math.min(1.25, (level + flare) * gate), t, 0.045);

    // brightness and drive follow load and revs
    this.engineLP.frequency.setTargetAtTime(600 + rpmN * 3600 + onLoad * 5200 * ch.bright, t, 0.06);
    this.shaper.curve = this.makeDistortion(0.12 + onLoad * (0.3 + 0.55 * rpmN));

    // formant emphasis grows with throttle (the pipes "open up")
    this.formants[0].gain.setTargetAtTime(5 + onLoad * 5 + ch.burble * 3, t, 0.1);
    this.formants[1].gain.setTargetAtTime(3 + onLoad * 4, t, 0.1);
    this.formants[2].gain.setTargetAtTime((1.5 + onLoad * 4) * ch.bright, t, 0.1);

    // --- induction roar + valvetrain
    this.intake.f.frequency.setTargetAtTime(360 + rpmN * 1500 + throttle * 900, t, 0.08);
    this.intake.g.gain.setTargetAtTime(throttle * (0.05 + rpmN * 0.16) * (1.25 - ext * 0.35), t, 0.07);
    this.mech.f.frequency.setTargetAtTime(1800 + rpmN * 2600, t, 0.08);
    this.mech.g.gain.setTargetAtTime((0.012 + rpmN * 0.03) * (1 - throttle * 0.4), t, 0.1);

    // --- gear whine (straight-cut boxes scream; road cars barely do)
    const gear = Math.max(1, s.gear || 1);
    const whineF = 180 + speed * (34 + 46 / gear);
    this.whine.frequency.setTargetAtTime(whineF, t, 0.08);
    this.whineBP.frequency.setTargetAtTime(whineF * 2, t, 0.1);
    this.whineGain.gain.setTargetAtTime(
      Math.min(0.06, sig.whine * 0.05 * Math.min(1, speed / 22) * (0.4 + throttle * 0.6)), t, 0.1);

    // --- turbo: spool, whistle and wastegate flutter on lift
    if (s.turbo || sig.turbo) {
      const target = throttle * Math.min(1, rpmN * 1.15);
      this._boost += (target - this._boost) * Math.min(1, dt * (target > this._boost ? 2.2 : 5.5));
      this.turboOsc.frequency.setTargetAtTime(2200 + this._boost * 7800, t, 0.08);
      const flutter = (throttle < 0.15 && this._boost > 0.25)
        ? 0.55 + 0.45 * Math.sin(this._time * 90) : 1;
      this.turboGain.gain.setTargetAtTime(this._boost * 0.05 * (0.3 + rpmN * 0.7) * flutter, t, 0.06);
      if (this._prevThrottle > 0.6 && throttle < 0.12 && this._boost > 0.3) { this.blowoff(); this._boost *= 0.35; }
    } else {
      this.turboGain.gain.setTargetAtTime(0, t, 0.1);
    }

    // --- overrun crackle: unburnt fuel popping in a hot exhaust
    this._crackleCooldown -= dt;
    const lifting = throttle < 0.06 && this._prevThrottle > 0.25 && rpm > redline * 0.35;
    const onOverrun = throttle < 0.06 && rpm > redline * 0.3 && rpm < this._prevRpm - 5;
    if ((lifting || onOverrun) && this._crackleCooldown <= 0) {
      const chance = (lifting ? 0.9 : 0.28) * sig.crackle * (0.4 + rpmN);
      if (Math.random() < chance) {
        const n = 1 + (Math.random() < sig.crackle * 0.5 ? 1 : 0);
        for (let i = 0; i < n; i++) setTimeout(() => this._pop(0.35 + Math.random() * 0.5), i * (40 + Math.random() * 70));
        this._crackleCooldown = 0.06 + Math.random() * 0.22;
      }
    }
  }

  _updateEV(s, t, rpmN, speed, throttle) {
    const f = 90 + speed * 42 + rpmN * 900;
    // inverter switching whine, motor tone, gear-reduction whine
    this.ev[0].o.frequency.setTargetAtTime(f * 2.02, t, 0.05);
    this.ev[1].o.frequency.setTargetAtTime(f, t, 0.05);
    this.ev[2].o.frequency.setTargetAtTime(f * 6.05, t, 0.05);
    this.ev[0].g.gain.setTargetAtTime(0.02 + throttle * 0.035 + rpmN * 0.02, t, 0.08);
    this.ev[1].g.gain.setTargetAtTime(0.03 + throttle * 0.06, t, 0.08);
    this.ev[2].g.gain.setTargetAtTime(0.006 + rpmN * 0.014, t, 0.08);
    this.engineGain.gain.setTargetAtTime(0.0001, t, 0.1);
    this.intake.g.gain.setTargetAtTime(0, t, 0.1);
    this.mech.g.gain.setTargetAtTime(0, t, 0.1);
    this.whineGain.gain.setTargetAtTime(Math.min(0.05, speed * 0.0016), t, 0.1);
    this._boost = 0;
    this.turboGain.gain.setTargetAtTime(0, t, 0.1);
  }

  _updateRoad(s, t, speed, ext) {
    const slip = s.slip || 0;
    const surface = s.surface || 'asphalt';
    // tyre squeal: tonal screech + scrub noise, only when actually sliding
    const squeal = Math.min(1, Math.max(0, (slip - 0.12) * 1.6)) * Math.min(1, speed / 6);
    this.squeal.forEach((q, i) => {
      const base = 720 + i * 190 + Math.min(400, speed * 12) + slip * 260;
      q.o.frequency.setTargetAtTime(base, t, 0.05);
      q.bp.frequency.setTargetAtTime(base * 1.15, t, 0.05);
      q.g.gain.setTargetAtTime(squeal * 0.055, t, 0.04);
    });
    this.skid.g.gain.setTargetAtTime(Math.min(0.35, slip * 0.4) * Math.min(1, speed / 3), t, 0.05);
    this.skid.f.frequency.setTargetAtTime(900 + slip * 1400 + speed * 12, t, 0.08);

    // tyre roar rises with speed on every surface
    const roar = Math.min(0.3, Math.pow(speed / 45, 1.7) * 0.32) * (ext > 0.5 ? 1 : 0.6);
    this.road.g.gain.setTargetAtTime(roar, t, 0.12);
    this.road.f.frequency.setTargetAtTime(420 + speed * 26, t, 0.12);

    // wind
    const wind = Math.min(0.3, Math.pow(speed / 46, 2.1) * 0.42);
    this.wind.g.gain.setTargetAtTime(wind * (ext * 0.85 + 0.15), t, 0.15);
    this.wind.f.frequency.setTargetAtTime(360 + speed * 42, t, 0.15);

    // rough surfaces thump and rumble
    const rough = surface === 'grass' ? 1 : surface === 'dirt' || surface === 'gravel' ? 0.9
      : surface === 'cobble' ? 0.75 : surface === 'sidewalk' ? 0.5 : surface === 'plaza' ? 0.3 : 0.1;
    this.rumble.g.gain.setTargetAtTime(Math.min(0.35, rough * speed * 0.014), t, 0.1);
    this.rumble.f.frequency.setTargetAtTime(140 + speed * 6 + rough * 150, t, 0.1);
  }

  // ---------------------------------------------------------------- AI traffic
  /** camera position/orientation — also used for doppler on traffic */
  setListener(pos, forward, up, dt) {
    if (!this.ready) return;
    const l = this.ctx.listener;
    let vx = 0, vy = 0, vz = 0;
    if (this._listenerPrev && dt > 0) {
      vx = (pos.x - this._listenerPrev.x) / dt;
      vy = (pos.y - this._listenerPrev.y) / dt;
      vz = (pos.z - this._listenerPrev.z) / dt;
      // smooth: camera snaps on respawn must not produce a sonic boom
      if (!this._listenerVel) this._listenerVel = { x: 0, y: 0, z: 0 };
      const k = 0.25;
      this._listenerVel.x += (vx - this._listenerVel.x) * k;
      this._listenerVel.y += (vy - this._listenerVel.y) * k;
      this._listenerVel.z += (vz - this._listenerVel.z) * k;
    } else if (!this._listenerVel) this._listenerVel = { x: 0, y: 0, z: 0 };
    this._listenerPrev = { x: pos.x, y: pos.y, z: pos.z };
    this._listenerPos = this._listenerPrev;

    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
      l.upX.value = up ? up.x : 0; l.upY.value = up ? up.y : 1; l.upZ.value = up ? up.z : 0;
    } else if (l.setPosition) {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  _trafficVoice(id, slug) {
    const ctx = this.ctx;
    const spec = SPECS[slug] || SPECS['lumen-c05'];
    const sig = engineSignature(spec);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1200; lp.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0;
    const pan = ctx.createPanner ? ctx.createPanner() : null;
    if (pan) {
      pan.panningModel = 'equalpower';
      pan.distanceModel = 'inverse';
      pan.refDistance = 4;
      pan.rolloffFactor = 0;
      pan.connect(this.trafficGain);
      lp.connect(g).connect(pan);
    } else lp.connect(g).connect(this.trafficGain);

    let src = null, osc = null, oscG = null;
    if (sig.ev) {
      osc = ctx.createOscillator(); osc.type = 'triangle';
      oscG = ctx.createGain(); oscG.gain.value = 0.5;
      osc.connect(oscG).connect(lp); osc.start();
    } else {
      src = ctx.createBufferSource();
      src.buffer = this._cycle(sig, 2600, 0.85);
      src.loop = true;
      src.connect(lp);
      src.start(ctx.currentTime, Math.random() * 0.3);
    }
    return { id, sig, spec, src, osc, oscG, lp, g, pan, prev: null, vel: { x: 0, y: 0, z: 0 }, level: 0 };
  }

  /** positional engine voices for the AI cars, with distance + doppler */
  updateTraffic(cars, dt) {
    if (!this.ready || this.muted || !cars) return;
    const t = this.ctx.currentTime;
    const lp = this._listenerPos;
    const lv = this._listenerVel || { x: 0, y: 0, z: 0 };
    const seen = new Set();
    let passbyLevel = 0, passbyF = 900;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (!car || !car.pos) continue;
      const id = car.slug + ':' + i;
      seen.add(id);
      let v = this._traffic.get(id);
      if (!v) { v = this._trafficVoice(id, car.slug); this._traffic.set(id, v); }

      // velocity by finite difference of position
      if (v.prev && dt > 0) {
        const k = 0.35;
        v.vel.x += ((car.pos.x - v.prev.x) / dt - v.vel.x) * k;
        v.vel.y += ((car.pos.y - v.prev.y) / dt - v.vel.y) * k;
        v.vel.z += ((car.pos.z - v.prev.z) / dt - v.vel.z) * k;
      }
      v.prev = { x: car.pos.x, y: car.pos.y, z: car.pos.z };

      let dx = 0, dy = 0, dz = 0, d = 1000;
      if (lp) {
        dx = car.pos.x - lp.x; dy = car.pos.y - lp.y; dz = car.pos.z - lp.z;
        d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.001;
      }

      // distance attenuation + air absorption
      const MAXD = 150;
      const att = d > MAXD ? 0 : 1 / (1 + Math.pow(d / 11, 1.55));
      const speed = Math.abs(car.speed || 0);
      const moving = Math.min(1, speed / 4);

      // doppler: radial speed of source and listener along the line of sight
      let doppler = 1;
      if (lp) {
        const ux = dx / d, uy = dy / d, uz = dz / d;
        const vSrc = v.vel.x * ux + v.vel.y * uy + v.vel.z * uz;   // + = receding
        const vLis = lv.x * ux + lv.y * uy + lv.z * uz;            // + = approaching
        doppler = (SOUND_SPEED + vLis) / Math.max(1, SOUND_SPEED + vSrc);
        doppler = Math.max(0.6, Math.min(1.7, doppler));
      }

      // fake auto gearbox so AI engines rise and fall through the gears
      const g = Math.floor(speed / 6.5);
      const inBand = (speed - g * 6.5) / 6.5;
      const rpm = 1250 + inBand * 1750 + g * 260;

      if (v.osc) {
        const f = (150 + speed * 46) * doppler;
        v.osc.frequency.setTargetAtTime(f, t, 0.08);
      } else if (v.src) {
        const rate = Math.max(0.3, Math.min(3.2, (rpm / 2600) * doppler));
        v.src.playbackRate.setTargetAtTime(rate, t, 0.06);
      }
      v.lp.frequency.setTargetAtTime(Math.max(320, Math.min(9000, 9000 * Math.exp(-d / 55))), t, 0.1);
      v.g.gain.setTargetAtTime(Math.min(0.5, att * (0.35 + moving * 0.5)), t, 0.12);
      if (v.pan && v.pan.positionX) {
        v.pan.positionX.value = car.pos.x;
        v.pan.positionY.value = car.pos.y;
        v.pan.positionZ.value = car.pos.z;
      } else if (v.pan && v.pan.setPosition) v.pan.setPosition(car.pos.x, car.pos.y, car.pos.z);

      // pass-by whoosh: loudest for the closest fast mover
      const prox = d < 26 ? (1 - d / 26) * Math.min(1, speed / 14) : 0;
      if (prox > passbyLevel) { passbyLevel = prox; passbyF = 500 + speed * 60; }
    }
    for (const [id, v] of this._traffic) {
      if (!seen.has(id)) {
        try { v.src && v.src.stop(); v.osc && v.osc.stop(); } catch (e) { /* gone */ }
        this._traffic.delete(id);
      }
    }
    this.passby.g.gain.setTargetAtTime(passbyLevel * 0.22, t, 0.1);
    this.passby.f.frequency.setTargetAtTime(passbyF, t, 0.1);
  }

  // ---------------------------------------------------------------- one-shots
  /** small exhaust pop (overrun crackle, limiter, shifts) */
  _pop(size = 0.5) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 1.2 + Math.random() * 0.8;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600 + Math.random() * 1800, t);
    bp.frequency.exponentialRampToValueAtTime(400, t + 0.09);
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32 * size, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.1 + size * 0.09);
    src.connect(bp).connect(g).connect(this.muffle);
    src.start(t, Math.random());
    src.stop(t + 0.22);
    // and the body thump under it
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150 + Math.random() * 60, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.11);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.24 * size, t);
    og.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
    o.connect(og).connect(this.muffle);
    o.start(t); o.stop(t + 0.16);
  }

  blowoff() {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 1.5;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(5200, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.3);
    bp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.34);
    src.connect(bp).connect(g).connect(this.muffle);
    src.start(t, Math.random());
    src.stop(t + 0.36);
  }

  shift() {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const race = this.sig ? this.sig.whine > 0.5 : false;
    // mechanical clunk from the 'box
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340; bp.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.12);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t, Math.random());
    src.stop(t + 0.14);
    // exhaust thump, and on race cars an ignition-cut bang
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.11);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.2, t);
    og.gain.exponentialRampToValueAtTime(0.0008, t + 0.15);
    o.connect(og).connect(this.sfxGain);
    o.start(t); o.stop(t + 0.16);
    if (race && Math.random() < 0.6) setTimeout(() => this._pop(0.6), 30);
  }

  backfire() {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 1.9;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, t);
    lp.frequency.exponentialRampToValueAtTime(420, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.26);
    src.connect(lp).connect(g).connect(this.muffle);
    src.start(t, Math.random());
    src.stop(t + 0.28);
    this._pop(0.9);
  }

  thump(strength) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = Math.min(1, strength);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(36, t + 0.14);
    const g = ctx.createGain();
    const amp = Math.min(0.6, 0.18 + s * 0.5);
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.2);
    o.connect(g).connect(this.sfxGain);
    o.start(t); o.stop(t + 0.22);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 700;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(amp * 0.5, t);
    ng.gain.exponentialRampToValueAtTime(0.0008, t + 0.12);
    src.connect(lp).connect(ng).connect(this.sfxGain);
    src.start(t, Math.random());
    src.stop(t + 0.14);
  }

  impact(strength) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = Math.min(1, strength);
    // body crunch
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 1.1;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, t);
    bp.frequency.exponentialRampToValueAtTime(300, t + 0.3);
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.75 * s, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.38);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.4);
    // structural thud
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.25);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.7 * s, t);
    og.gain.exponentialRampToValueAtTime(0.0008, t + 0.3);
    o.connect(og).connect(this.master);
    o.start(t); o.stop(t + 0.32);
    // panel rattle / debris, proportional to how hard it was
    if (s > 0.35) {
      for (let i = 0; i < 3; i++) {
        setTimeout(() => {
          const st = ctx.currentTime;
          const r = ctx.createBufferSource();
          r.buffer = this.noiseBuf;
          r.playbackRate.value = 2.2 + Math.random() * 1.5;
          const rbp = ctx.createBiquadFilter();
          rbp.type = 'bandpass'; rbp.frequency.value = 2600 + Math.random() * 2600; rbp.Q.value = 3;
          const rg = ctx.createGain();
          rg.gain.setValueAtTime(0.12 * s, st);
          rg.gain.exponentialRampToValueAtTime(0.0008, st + 0.1);
          r.connect(rbp).connect(rg).connect(this.master);
          r.start(st, Math.random());
          r.stop(st + 0.12);
        }, 40 + Math.random() * 160);
      }
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ready) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.1);
  }
}
