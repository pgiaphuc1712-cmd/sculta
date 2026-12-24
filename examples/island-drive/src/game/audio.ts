import type { Vehicle } from './vehicle';
// @ts-ignore — the Sculta engine synth is plain JS (examples/driving-game/src/audio.js)
import { GameAudio as ScultaAudio } from './sculta-audio.js';
// @ts-ignore
import { SPECS } from './sculta-specs.js';
import { CAR_ORDER } from './car-specs';

/** Island Drive GameAudio API, backed by the Sculta firing-order engine synth:
 *  each car keeps its own real engine voice (flat-plane V8 / V12), overrun
 *  crackle, tyre squeal by surface, wind and impact thumps. */
const SURF: Record<number, string> = { 0: 'asphalt', 1: 'sidewalk', 2: 'grass', 3: 'gravel', 4: 'gravel' };
// car ids ARE Sculta slugs now (see car-specs.ts); the synth keys specs by slug
const SLUG: Record<string, string> = Object.fromEntries(CAR_ORDER.map((id) => [id, id]));

export class GameAudio {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private eng: any = null;
  private carId = 'tamarack-62';
  private vol = 0.8;
  private prevGear = 1;
  private rainGain: GainNode | null = null;
  private lastHit = 0;

  start() {
    if (!this.eng) this.eng = new ScultaAudio();
    this.eng.init();
    this.eng.resume();
    this.eng.setSpec(SPECS[SLUG[this.carId]]);
    this.applyVolume();
    // rain layer (the Sculta synth has no rain noise of its own)
    if (!this.rainGain && this.eng.ctx && this.eng.master) {
      const c = this.eng.ctx;
      const src = c.createBufferSource();
      const eng = this.eng as { makeNoise?: (s: number) => AudioBuffer | null } | null;
      const buf: AudioBuffer | null = eng?.makeNoise ? eng.makeNoise(3) : null;
      if (buf) { src.buffer = buf;
        src.loop = true;
        const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2600;
        const rg = c.createGain(); rg.gain.value = 0; this.rainGain = rg;
        src.connect(f).connect(rg).connect(this.eng.master);
        src.start();
      }
    }
  }

  setCar(id: string) {
    this.carId = id;
    this.eng?.setSpec?.(SPECS[SLUG[id]]);
  }

  volume(v: number) { this.vol = v; this.applyVolume(); }

  private applyVolume() {
    const e = this.eng;
    if (e?.master && e?.ctx) e.master.gain.setTargetAtTime(0.85 * this.vol, e.ctx.currentTime, 0.05);
  }

  chime(f: number) {
    const e = this.eng;
    if (!e?.ctx || !e?.master) return;
    const c = e.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(e.master);
    o.start(t); o.stop(t + 0.4);
  }

  update(veh: Vehicle, inside: boolean, rain: number, active: boolean) {
    const e = this.eng;
    if (!e?.ready) return;
    e.setMuted(!active);
    const spec = SPECS[SLUG[this.carId]];
    const w = veh.wheels;
    let slip = 0;
    for (const x of w) if (x.grounded) slip = Math.max(slip, Math.abs(x.slip));
    const gear = Math.max(1, veh.gear);
    if (gear !== this.prevGear) { e.shift?.(); this.prevGear = gear; }
    let impact = 0;
    const t = e.ctx.currentTime;
    for (const h of veh.hits) {
      if (h.impulse > 1500 && t - this.lastHit > 0.09) { this.lastHit = t; impact = Math.min(1, h.impulse / 16000); }
    }
    e.update({
      rpm: veh.rpm, redline: spec.redline, throttle: veh.throttle,
      load: veh.throttle, speed: Math.abs(veh.speed), slip,
      surface: SURF[w[0]?.surf ?? 0] ?? 'asphalt',
      ev: !!spec.ev, cylinders: spec.engine?.cylinders || 8, turbo: !!spec.engine?.turbo,
      engineType: spec.engine?.type, idle: spec.idle, klass: spec.klass,
      gear: veh.reverse ? 0 : gear - 1, limiter: veh.rpm >= spec.redline - 60,
      exteriorFactor: inside ? 0 : 1, impact, dt: 0.016,
    });
    if (this.rainGain) this.rainGain.gain.setTargetAtTime(active ? rain * (inside ? 0.05 : 0.035) : 0, t, 0.1);
  }
}
