import { useEffect, useRef } from 'react';
import type { Game } from './game/game';
import { HALF } from './game/layout';

export const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

function tacho(c: CanvasRenderingContext2D, S: number, rpm: number, red: number) {
  c.clearRect(0, 0, S, S); const R = S * 0.42, m = S / 2, a0 = Math.PI * 0.75, a1 = Math.PI * 2.1, at = (r: number) => a0 + (r / red) * (a1 - a0) * 0.96;
  c.lineCap = 'butt'; c.lineWidth = S * 0.028; c.strokeStyle = 'rgba(255,255,255,.2)'; c.beginPath(); c.arc(m, m, R, a0, at(red * 0.9)); c.stroke();
  c.strokeStyle = 'rgba(255,72,28,.75)'; c.beginPath(); c.arc(m, m, R, at(red * 0.9), at(red)); c.stroke();
  c.strokeStyle = rpm > red * 0.9 ? '#ff5a24' : '#fff'; c.beginPath(); c.arc(m, m, R, a0, at(rpm)); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.75)'; c.font = `500 ${S * 0.062}px "Barlow Condensed"`; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let k = 0; k <= red / 1000; k++) { const a = at(k * 1000); c.fillText(String(k), m + Math.cos(a) * R * 0.84, m + Math.sin(a) * R * 0.84); }
}

export default function Hud({ game, hidden }: { game: Game; hidden: boolean }) {
  const map = useRef<HTMLCanvasElement>(null), dial = useRef<HTMLCanvasElement>(null), speed = useRef<HTMLSpanElement>(null), gear = useRef<HTMLSpanElement>(null), race = useRef<HTMLDivElement>(null), time = useRef<HTMLDivElement>(null), sub = useRef<HTMLDivElement>(null), big = useRef<HTMLDivElement>(null), toast = useRef<HTMLDivElement>(null), fps = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id = 0;
    const draw = () => {
      id = requestAnimationFrame(draw); const v = game.veh, dpr = Math.min(devicePixelRatio, 2);
      speed.current!.textContent = String(Math.round(v.speed * 3.6)); gear.current!.textContent = v.reverse ? 'R' : v.speed < 0.4 && v.throttle < 0.05 ? 'N' : String(v.gear);
      const d = dial.current!, S = d.clientWidth * dpr; if (d.width !== S) d.width = d.height = S; tacho(d.getContext('2d')!, S, v.rpm, v.spec.redline);
      const m = map.current!, M = m.clientWidth * dpr; if (m.width !== M) m.width = m.height = M; const c = m.getContext('2d')!, z = 0.62 * dpr * (1 - Math.min(v.speed / 160, 0.4)), yaw = v.yaw(), k = (HALF * 2) / 1024;
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#16303d'; c.fillRect(0, 0, M, M); c.translate(M / 2, M * 0.62); c.rotate(yaw); c.scale(z, z); c.translate(-v.pos.x, -v.pos.z);
      c.drawImage(game.mapCanvas, -HALF, -HALF, 1024 * k, 1024 * k);
      c.fillStyle = '#2b2a28'; for (const t of game.traffic.cars) if (t.y > -50) { c.beginPath(); c.arc(t.x, t.z, 4.5, 0, 7); c.fill(); }
      const g = game.gatePos(); if (g) { c.fillStyle = '#ff5a24'; c.beginPath(); c.arc(g.x, g.z, 12, 0, 7); c.fill(); }
      c.setTransform(1, 0, 0, 1, M / 2, M * 0.62); const s = 6.5 * dpr; c.fillStyle = '#ff5a24'; c.strokeStyle = '#fff'; c.lineWidth = 1.5 * dpr; c.beginPath(); c.moveTo(0, -s * 1.3); c.lineTo(s * 0.85, s); c.lineTo(0, s * 0.55); c.lineTo(-s * 0.85, s); c.closePath(); c.fill(); c.stroke();
      const R = game.race; race.current!.style.opacity = R.on ? '1' : '0';
      if (R.on) { time.current!.textContent = fmt(R.t); sub.current!.textContent = `Checkpoint ${Math.min(R.cp + (R.done ? 0 : 1), R.total)} of ${R.total}${R.best ? `, best ${fmt(R.best)}` : ''}`; }
      big.current!.textContent = R.on && R.count > 0 ? String(Math.min(3, Math.ceil(R.count - 0.99))) : R.on && R.t < 0.9 && !R.done ? 'Go' : '';
      toast.current!.textContent = game.toast.text; toast.current!.style.opacity = game.toast.t > 0 ? '1' : '0'; fps.current!.textContent = `${Math.round(game.fps)} fps`;
    };
    draw(); return () => cancelAnimationFrame(id);
  }, [game]);
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, t = game.touch;
  const hold = (on: () => void, off: () => void) => ({ onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); on(); }, onPointerUp: off, onPointerCancel: off });
  const pad = 'pointer-events-auto touch-none select-none rounded-xl bg-black/45 text-lg font-semibold text-white active:bg-white/30';
  return (
    <div className={`pointer-events-none absolute inset-0 text-white transition-opacity duration-300 ${hidden ? 'opacity-0' : 'opacity-100'}`} style={{ textShadow: '0 1px 6px rgba(0,0,0,.55)' }}>
      <canvas ref={map} className={`absolute left-4 h-36 w-36 rounded-xl ring-1 ring-white/35 sm:left-6 sm:h-48 sm:w-48 ${touch ? 'top-4' : 'bottom-6'}`} />
      <div className={`absolute right-4 h-44 w-44 sm:right-6 sm:h-60 sm:w-60 ${touch ? 'top-4 origin-top-right scale-75' : 'bottom-4'}`}>
        <canvas ref={dial} className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span ref={gear} className="text-2xl font-semibold leading-none text-[#ff8a5c] sm:text-3xl">N</span>
          <span ref={speed} className="text-6xl font-semibold leading-[0.95] tabular-nums sm:text-7xl">0</span>
          <span className="text-base font-medium leading-none text-white/80">km/h</span>
        </div>
      </div>
      <div ref={race} className="absolute left-1/2 top-5 -translate-x-1/2 text-center opacity-0 transition-opacity"><div ref={time} className="text-5xl font-semibold leading-none tabular-nums" /><div ref={sub} className="mt-1 text-lg text-white/85" /></div>
      <div ref={big} className="absolute left-1/2 top-[28%] -translate-x-1/2 text-[9rem] font-bold leading-none" />
      <div ref={toast} className="absolute left-1/2 top-32 -translate-x-1/2 whitespace-nowrap text-3xl font-medium transition-opacity duration-300" />
      <div ref={fps} className={`absolute right-5 text-sm tabular-nums text-white/70 ${touch ? 'bottom-1' : 'top-4'}`} />
      {touch && !hidden && (
        <>
          <div className="absolute bottom-6 left-4 flex gap-3"><button className={`${pad} h-20 w-20`} {...hold(() => (t.steer = -1), () => (t.steer = 0))}>Left</button><button className={`${pad} h-20 w-20`} {...hold(() => (t.steer = 1), () => (t.steer = 0))}>Right</button></div>
          <div className="absolute bottom-6 right-4 flex items-end gap-3"><button className={`${pad} h-14 w-16`} {...hold(() => (t.hand = true), () => (t.hand = false))}>Drift</button><button className={`${pad} h-20 w-20`} {...hold(() => (t.brake = 1), () => (t.brake = 0))}>Brake</button><button className={`${pad} h-28 w-20`} {...hold(() => (t.throttle = 1), () => (t.throttle = 0))}>Gas</button></div>
          <div className="absolute left-1/2 top-4 flex -translate-x-1/2 gap-2"><button className={`${pad} h-11 px-3`} onClick={() => game.setMode('pause')}>Menu</button><button className={`${pad} h-11 px-3`} onClick={() => game.nextCam()}>View</button><button className={`${pad} h-11 px-3`} onClick={() => game.respawn()}>Reset</button></div>
        </>
      )}
    </div>
  );
}
