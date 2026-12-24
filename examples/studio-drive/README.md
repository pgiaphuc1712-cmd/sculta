# STUDIO DRIVE — Open World

A free-roam driving game built on the Car Design Studio cars. Pick a car in
the garage, then explore a ~3 × 3 km world: a downtown grid, a ring highway,
radial connectors, a southern coast road, a west valley road and a
switchback mountain pass to a 120 m summit.

## Run it

Serve the repository root with any static file server, e.g.:

```
python3 -m http.server 8000 --bind 0.0.0.0
# then open http://localhost:8000/examples/studio-drive/
```

Everything (Three.js, car GLBs) is vendored inside this folder — no build
step, no network.

## Controls

| Key | Action |
|---|---|
| W A S D / arrows | Throttle · steer · brake/reverse |
| SPACE | Handbrake (hold through a corner to drift) |
| C | Camera: Chase · Near · Hood · Cockpit |
| L | Headlights |
| T | Time of day: Day · Golden · Dusk · Night |
| V | Weather: Clear · Light rain · Heavy rain (wet roads reflect light, grip drops, drifting gets easier) |
| X | Movie tour: slow cinematic auto-drive around the ring highway (any drive key takes over) |
| SHIFT | Nitro boost (hold; meter refills while drifting) |
| CLICK | Click a road to place the car there for corner practice |
| R / SHIFT+R | Recover to nearest road / retry from start |
| R | Recover to nearest road |
| G / TAB | Garage (swap car) |
| 1–0 / ◀ ▶ | Select car in garage |
| ENTER | Drive (from garage) |
| M | Engine sound on/off |
| H | Help |

Touch controls (steer / gas / brake / handbrake) appear on touch devices.

## Cars included

| Car | Power | 0–100 km/h | Top speed | Character |
|---|---|---|---|---|
| FORMA P-16 II | 1,020 hp hybrid V6 | 2.6 s | 340 km/h | Sharpest chassis, huge pace |
| TAMARACK 62 | 880 hp V8 | 3.0 s | 330 km/h | Long-legged oval racer |
| TIDEWATER 63 | 820 hp V8 | 3.3 s | 315 km/h | Loose and lively tail |
| REGALIA L-08 | 650 hp V12 | 3.9 s | 300 km/h | Heavy, planted grand tourer |
| FORMA P16 | 900 hp hybrid V6 | 2.9 s | 325 km/h | The original works racer |
| VANE 02 II | 720 hp V10 | 3.1 s | 322 km/h | Screaming NA supercar |
| NOCTIS G12 III | 780 hp V12 | 3.4 s | 328 km/h | Night-road missile |
| NOCTIS G12 II | 700 hp V12 | 3.7 s | 315 km/h | Refined G12 |
| AERIS R09 II | 640 hp V8 | 3.6 s | 305 km/h | Club-racer coupé |
| AERIS R09 | 560 hp V8 | 4.2 s | 290 km/h | Balanced sports coupé |
| VESPER K04 II | 610 hp V8 | 3.9 s | 300 km/h | Evening grand tourer |
| SOLA S06 II | 600 hp V6 | 3.8 s | 305 km/h | Sharper road GT |
| SOLA S06 | 520 hp V6 | 4.4 s | 292 km/h | Golden-hour GT |
| LUMEN C05 II | 540 hp I6 | 4.3 s | 288 km/h | Silky six GT |
| LUMEN C05 | 480 hp I6 | 4.8 s | 275 km/h | Calm, precise GT |
| STRATA X03 II | 630 hp V8 TT | 4.1 s | 272 km/h | Tall, boxy, quick |
| STRATA X03 | 560 hp V8 TT | 4.6 s | 260 km/h | High-riding original |

Traffic (Tidewaters, Tamaracks, Regalias) laps the ring highway in both
directions. The Forma is player-only — it's the 1,300-mesh hero car.

## The world

- **Downtown** — 12 × 12 blocks of textured towers with colliders on a
  street-grid ground plane. Streets are paved (no off-road drag downtown).
- **Ring highway** — rounded-rectangle loop, 13 m wide, lamp-lit, with
  two-way traffic.
- **Coast road** — along the southern shoreline shelf.
- **Mountain pass** — hairpins climbing the north-east summit; grades are
  clamped when the road is carved into the terrain.
- **West valley road** — winding singletrack through the hills.
- Terrain is a 256² heightfield (grass/rock/beach vertex colours), sea to
  the south, ~2,100 instanced trees and 240 rocks, drifting clouds, and a
  following shadow camera.

## Tech notes

- `world.js` — value-noise fbm terrain, road network with elevation
  smoothing + grade clamping, terrain carving by distance-to-road
  (spatial hash), city generation, instanced nature, sky shader.
- `cars.js` — GLB loading, yaw normalisation (every car faces −Z), ground
  centring, and the wheel rig: corner groups (`Wheel_FL`, `Tyre_FR`, …) are
  reparented into steer pivots + spin groups.
- `game.js` — fixed-step (60 Hz) arcade vehicle model: world-space velocity
  decomposed into forward/lateral each step, speed-sensitive steering,
  lateral grip kill (drift when handbraking), slope gravity, off-road drag,
  building/traffic collision, chase/near/hood cameras, minimap, garage,
  synthesized engine audio (WebAudio oscillators, no samples).

## Adding more Studio cars

1. Drop the car's `.glb` into `cars/`.
2. Add an entry to `CARS` in `cars.js` with the file name, specs, and
   `yawFix` — the Y rotation that turns the GLB's forward axis to −Z
   (e.g. forward −X → `-Math.PI/2`, +X → `Math.PI/2`, +Z → `Math.PI`).
3. Wheel groups must be named `Wheel_FL` / `Tyre_RR` / `Tire_FL` style
   (all current Studio cars are). It just works.

The other Studio archives (Aeris, Vesper, Noctis, Sola, Lumen, Strata…)
live as zips in Google Drive; unzip one, take its GLB, register it here.
