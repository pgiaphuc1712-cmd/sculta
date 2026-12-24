import { useEffect, useRef, useState, type ReactNode } from 'react';
import { COLORS, Game, type Conditions, type Mode, type Quality } from './game/game';
import { CAR_ORDER, CAR_SPECS, DEFAULT_CAR, type CarId } from './game/car-specs';
import { HALF } from './game/layout';
import Hud, { fmt } from './Hud';

const DRIVE_NAME: Record<string, string> = { rwd: 'rear-wheel drive', fwd: 'front-wheel drive', awd: 'all-wheel drive' };
const CARS: { id: CarId; name: string; spec: string }[] = CAR_ORDER.map((id) => {
  const c = CAR_SPECS[id];
  return { id, name: c.name, spec: `${c.eng} · ${DRIVE_NAME[c.drive]} · ${c.redline.toLocaleString()} rpm` };
});
const SKIES: [Conditions, string][] = [['day', 'Midday'], ['sunset', 'Sunset'], ['rain', 'Rain'], ['night', 'Night'], ['nightrain', 'Night rain']];
const QUALS: [Quality, string][] = [['low', 'Low'], ['balanced', 'Balanced'], ['high', 'High'], ['ultra', 'Ultra'], ['max', 'Max']];
const KEYS: [string, string][] = [['W A S D or arrows', 'Drive'], ['Space', 'Handbrake'], ['C', 'Change camera'], ['B', 'Look back'], ['R', 'Back to the road'], ['M', 'Map and fast travel'], ['T', 'Island time trial'], ['N', 'Change weather'], ['G', 'Traction control'], ['Esc', 'Pause']];

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-base text-white/75">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([id, name]) => (
          <button key={id} aria-pressed={id === value} onClick={() => onChange(id)} className={`h-10 rounded-lg px-3.5 text-lg font-medium transition-colors ${id === value ? 'bg-white text-neutral-950' : 'bg-white/10 text-white hover:bg-white/20'}`}>{name}</button>
        ))}
      </div>
    </fieldset>
  );
}
const Primary = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <button onClick={onClick} className="h-14 rounded-xl bg-[#ff5a24] px-9 text-2xl font-semibold text-neutral-950 transition-colors hover:bg-[#ff7a4d]">{children}</button>;
const Plain = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <button onClick={onClick} className="h-14 rounded-xl bg-white/12 px-6 text-xl font-medium text-white transition-colors hover:bg-white/22">{children}</button>;

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null), mapRef = useRef<HTMLCanvasElement>(null), started = useRef(false);
  const [game, setGame] = useState<Game | null>(null), [load, setLoad] = useState({ f: 0, label: 'Starting' }), [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('menu'), [car, setCar] = useState<CarId>(DEFAULT_CAR), [color, setColor] = useState<number | null>(null), [sky, setSky] = useState<Conditions>('day'), [quality, setQuality] = useState<Quality>('high'), [vol, setVol] = useState(0.8);

  useEffect(() => {
    if (started.current) return; started.current = true;
    (async () => {
      try {
        await document.fonts.load('600 20px "Barlow Condensed"');
        const g = new Game(canvas.current!); g.onMode = (m) => { setSky(g.conditions); setMode(m); }; g.onQuality = setQuality;
        if (matchMedia('(pointer: coarse)').matches) { g.quality = 'low'; setQuality('low'); }
        (window as unknown as { __game: Game }).__game = g; await g.init((f, label) => setLoad({ f, label })); setGame(g);
      } catch (e) { console.error(e); setError(e instanceof Error ? e.message : String(e)); }
    })();
  }, []);

  useEffect(() => { // full map
    if (mode !== 'map' || !game) return; const c = mapRef.current!, x = c.getContext('2d')!; c.width = c.height = 1024; x.drawImage(game.mapCanvas, 0, 0);
    const P = (v: number) => ((v + HALF) / (HALF * 2)) * 1024, p = game.veh.pos; x.font = '600 26px "Barlow Condensed"'; x.textAlign = 'center';
    game.world.roads.forEach((r) => { const i = Math.floor(r.n * (r.closed ? 0.13 : 0.55)); x.lineWidth = 5; x.strokeStyle = 'rgba(20,24,20,.85)'; x.fillStyle = '#fff'; x.strokeText(r.name, P(r.x[i]), P(r.z[i]) - 14); x.fillText(r.name, P(r.x[i]), P(r.z[i]) - 14); });
    x.translate(P(p.x), P(p.z)); x.rotate(-game.veh.yaw()); x.fillStyle = '#ff5a24'; x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, -17); x.lineTo(11, 13); x.lineTo(0, 7); x.lineTo(-11, 13); x.closePath(); x.fill(); x.stroke();
  }, [mode, game]);

  const go = (race: boolean) => { game!.audio.start(); game!.audio.volume(vol); if (race) game!.startRace(); else game!.setMode('drive'); };
  const settings = game && (
    <>
      <Choice label="Conditions" options={SKIES} value={sky} onChange={(v) => { setSky(v); game.setConditions(v); }} />
      <Choice label="Graphics" options={QUALS} value={quality} onChange={(v) => { setQuality(v); game.setQuality(v); }} />
    </>
  );
  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-neutral-950 text-white">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" />
      {game && <Hud game={game} hidden={mode !== 'drive'} />}

      {!game && (
        <div className="absolute inset-0 flex flex-col justify-end bg-neutral-950 p-8 sm:p-14">
          {error ? (
            <div className="max-w-xl"><h1 className="text-4xl font-semibold">The game could not start</h1><p className="mt-3 text-xl text-white/75">It needs WebGL 2 with hardware acceleration switched on in your browser. Details: {error}</p></div>
          ) : (
            <><h1 className="text-6xl font-semibold leading-none sm:text-8xl">Island Drive</h1><p className="mt-5 text-xl text-white/75">{load.label}</p><div className="mt-3 h-1 w-full max-w-md bg-white/15"><div className="h-full bg-[#ff5a24] transition-[width] duration-300" style={{ width: `${load.f * 100}%` }} /></div></>
          )}
        </div>
      )}

      {game && mode === 'menu' && (
        <div className="pointer-events-none absolute inset-0 flex items-end bg-gradient-to-r from-black/75 via-black/30 to-transparent sm:items-center">
          <div className="pointer-events-auto max-h-full w-full max-w-lg space-y-5 overflow-y-auto p-6 max-sm:bg-black/45 sm:p-12">
            <h1 className="text-6xl font-semibold leading-none sm:text-7xl">Island Drive</h1>
            <div className="grid grid-cols-2 gap-2">
              {CARS.map((c) => (
                <button key={c.id} aria-pressed={car === c.id} onClick={() => { setCar(c.id); setColor(null); game.setCar(c.id); }} className={`rounded-xl p-3.5 text-left transition-colors ${car === c.id ? 'bg-white text-neutral-950' : 'bg-white/10 hover:bg-white/20'}`}>
                  <span className="block text-2xl font-semibold leading-tight">{c.name}</span><span className={`mt-0.5 block text-base leading-snug ${car === c.id ? 'text-neutral-600' : 'text-white/75'}`}>{c.spec}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2.5" role="group" aria-label="Paint colour">
              <button aria-label="Factory livery" aria-pressed={color === null} title="Factory livery" onClick={() => { setColor(null); game.setColor(null); }} className={`h-9 w-9 rounded-full border-2 transition-transform hover:scale-110 ${color === null ? 'border-white ring-2 ring-white ring-offset-2 ring-offset-black' : 'border-white/35'}`} style={{ background: `#${CAR_SPECS[car].colour.toString(16).padStart(6, '0')}` }} />
              {COLORS.map((c, i) => <button key={c} aria-label={`Paint ${i + 1}`} aria-pressed={c === color} onClick={() => { setColor(c); game.setColor(c); }} className={`h-9 w-9 rounded-full border-2 transition-transform hover:scale-110 ${c === color ? 'border-white ring-2 ring-white ring-offset-2 ring-offset-black' : 'border-white/35'}`} style={{ background: `#${c.toString(16).padStart(6, '0')}` }} />)}
            </div>
            {settings}
            <div className="flex flex-wrap items-center gap-3 pt-1"><Primary onClick={() => go(false)}>Drive</Primary><Plain onClick={() => go(true)}>Time trial{game.race.best ? `, best ${fmt(game.race.best)}` : ''}</Plain></div>
          </div>
        </div>
      )}

      {game && mode === 'pause' && (
        <div className="absolute inset-0 overflow-y-auto bg-black/70 p-6 backdrop-blur-md sm:p-14">
          <div className="mx-auto grid max-w-5xl gap-10 md:grid-cols-2">
            <div className="space-y-6">
              <h2 className="text-6xl font-semibold leading-none">Paused</h2>
              <div className="flex flex-wrap gap-3"><Primary onClick={() => { game.audio.start(); game.setMode('drive'); }}>Resume</Primary><Plain onClick={() => game.startRace()}>Time trial</Plain><Plain onClick={() => game.setMode('map')}>Map</Plain><Plain onClick={() => game.setMode('menu')}>Change car</Plain></div>
              {settings}
              <label className="block text-base text-white/75">Volume<input type="range" min={0} max={1} step={0.05} value={vol} onChange={(e) => { const v = Number(e.target.value); setVol(v); game.audio.volume(v); }} className="mt-2 block w-full max-w-xs accent-[#ff5a24]" /></label>
              <p className="text-lg text-white/75">{(game.odo / 1000).toFixed(1)} km driven, top speed {Math.round(game.top * 3.6)} km/h</p>
            </div>
            <div>
              <h3 className="text-2xl font-semibold">Controls</h3>
              <dl className="mt-3 divide-y divide-white/15 text-xl">{KEYS.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-1.5"><dt className="font-medium">{k}</dt><dd className="text-white/75">{v}</dd></div>)}</dl>
              <p className="mt-4 text-base text-white/65">A gamepad works too: triggers, left stick, A for handbrake, Y for camera.</p>
              <p className="mt-6 text-sm leading-relaxed text-white/60">Cars are lightweight editions of the Car Design Studio Tamarack 62 and Regalia L-08, with their real engine audio. Island Drive sample from the author\u2019s Drive archive; skies and surfaces from Poly Haven, facades from ambientCG (CC0). Trees by EZ-Tree. The sample\u2019s original placeholder car models were removed.</p>
            </div>
          </div>
        </div>
      )}

      {game && mode === 'map' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/75 p-4 backdrop-blur-sm">
          <canvas ref={mapRef} className="aspect-square max-h-[80dvh] max-w-full cursor-crosshair rounded-xl" style={{ width: 'min(80dvh, 100%)' }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); game.teleport(((e.clientX - r.left) / r.width) * HALF * 2 - HALF, ((e.clientY - r.top) / r.height) * HALF * 2 - HALF); game.setMode('drive'); }} />
          <p className="text-xl">Click anywhere to travel to the nearest road <button className="ml-3 rounded-lg bg-white/15 px-3 py-1 hover:bg-white/25" onClick={() => game.setMode('drive')}>Close</button></p>
        </div>
      )}
    </main>
  );
}
