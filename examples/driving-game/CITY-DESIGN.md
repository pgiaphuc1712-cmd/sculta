# Sculta City — design notes

Why the first city was boring, what real cities actually do, and where each rule
lives in `src/world.js`. Built for a driving game set in a Mexican city, so the
references lean on CDMX and Santiago de Querétaro alongside the classic grid
cities.

---

## 1. Diagnosis: what was wrong with the first city

The first build was a 10 × 10 km lattice: streets every 160 m, every street the
same width, building heights decaying smoothly from the centre, and a random
13 % of blocks turned into parks everywhere. Three specific faults:

| Fault | Consequence |
|---|---|
| **No street hierarchy** — every road 14 m wide | Nothing tells you where you are; no street reads as more important than any other |
| **Uniform randomness** — heights `f(distance)`, parks sprinkled | The skyline is a smooth dome; real skylines are *clustered* |
| **No landmarks, no water, no monument** | Nothing to navigate by, nothing to drive *to* |

And one outright bug: the road-ribbon winding used a lateral vector with the
wrong handedness, so **every east–west street had downward-facing normals and
was backface-culled — invisible**. Half the street network was missing, which is
a large part of why the city read as empty. Fixed in `_ribbon()` (see the note in
the code); park paths had the same bug and are fixed too.

---

## 2. What real cities do

### Barcelona — Cerdà's Eixample (1859)

- Blocks (*manzanas*) of **113.3 × 113.3 m**, streets **20 m** wide, with **50 m**
  (Gran Via) and **60 m** (Passeig de Gràcia) avenues — width is a hierarchy, not
  a constant.
- **45° chamfered corners** (*chaflanes*) at every crossing, so intersections
  become small plazas.
- Buildings were meant to cover only part of each block, leaving **interior
  gardens**; districts were conceived as self-contained 20-block units.

### Manhattan — Commissioners' Plan of 1811

- **Avenues 30 m (100 ft)** wide, standard cross streets **18 m (60 ft)**, with
  **15 major crosstown streets also 30 m** at irregular intervals — two nested
  hierarchies overlaid on one grid.
- Blocks are deliberately **not square**: ~79 m between cross streets but
  **190–280 m between avenues**, and block width *shrinks toward the waterfront*
  because frontage there was worth more.
- **Broadway** predates the grid and cuts it **diagonally**, producing triangular
  blocks and the city's most famous public spaces (Flatiron, Times Square,
  Herald Square, Union Square) precisely *where the diagonal meets the grid*.
- **Central Park (341 ha, ~6 % of the island)** was cut out of the grid in 1858 —
  a corrective, because once the grid is built every block would otherwise be
  covered. Green space in a real city is *concentrated*, not sprinkled.

### Mexico City — the structure we borrowed most from

- Everything is measured from the **Zócalo**, a paved square of roughly **240 m**
  with the **cathedral on its north side** and the **National Palace on its
  east** — a plaza *framed by monument buildings*, not an empty polygon.
- **Paseo de la Reforma**: a **15 km diagonal, 60 m wide**, 6–8 lanes with a
  **tree-lined central median**, and **glorietas** (monument roundabouts — the
  Ángel de la Independencia sits 36 m above one) at major crossings. It ends in
  **Chapultepec park (686 ha)**, and the avenue is lined with **towers**.
- Two ring roads close the pattern: **Circuito Interior** and **Anillo
  Periférico**, with the Viaducto crossing east–west.
- Density comes in **nodes with character**: the low-rise art-deco of Roma and
  Condesa gathered around Parque México, the towers of the Reforma corridor and
  Santa Fe.
- The city sits in a **basin at 2,240 m ringed by volcanic mountains** (Guadalupe,
  las Cruces, Ajusco).

### Santiago de Querétaro — the counter-example to a perfect grid

UNESCO-listed (1996): the Centro Histórico is only **4 km² / 203 manzanas** but
holds ~1,400 protected buildings, and its plan is a **mixture of two fabrics** —
the Spanish *damero* checkerboard (west) and the **winding callejones of the
Otomi barrios (east)**, with blocks that "seem to have been drawn one at a time".
- Two principal axes organise it: **Calle Real (Madero)** east–west and the
  **Camino Real** north–south.
- The **Acueducto** (1726–1735) runs **1,280 m on 75 stone arches**, up to
  28 m high — streets pass *through* its arches.
- Public space is a **constellation of small plazas** — Plaza de Armas, Jardín
  Zenea, Plaza de la Cruz, Plaza de los Fundadores — each with a fountain or
  monument and its own trees.
- Founded on the **Río Querétaro**, with the Cerro de las Campanas as a landmark.

---

## 3. Rules applied to this city

| # | Real-world rule | Implementation in `src/world.js` |
|---|---|---|
| 1 | **Street hierarchy** (Barcelona 20/50/60 m; Manhattan 18/30 m) | `roadClassHalf(k)`: every 4th street is a 23 m **boulevard**, every 2nd a 17 m **avenue**, the rest 11 m local — different widths in geometry *and* in `surfaceAt()` |
| 2 | **Diagonal avenues cut the grid** (Broadway, Reforma, Diagonal) | `DIAGS`: **Paseo Mayor** (historic centre → across the river → into the park) and **Calzada Sur**; lots within `half + setback` of the line are skipped, so real triangular openings appear |
| 3 | **Monument roundabouts** (glorietas) | `GLORIETAS`: paved disc + planted island + 17 m bronze-capped column, with a collider you drive around |
| 4 | **A plaza framed by monuments** (Zócalo, Plaza de Armas) | `MAIN_PLAZA` with a **cathedral** (twin towers + dome) on its east side, a **palace** arcade on its north side, and a monument column in the centre |
| 5 | **Historic centre = a different fabric** (Querétaro, CDMX Centro) | `HIST` district: cobbled (`cobbleTexture`) narrower streets, **irregular rotated lots**, low-rise 6.5–13 m, warm stucco facades (kind 4) with **pitched terracotta roofs**, paved ground instead of grass |
| 6 | **One big park carved out of the grid** (Central Park, Chapultepec) | `PARK` 1.1 × 0.9 km: the street grid **stops at its edge** (`addGrid` splits runs), with lake, winding paths, lawns, castle on a 17 m hill, and the avenue driving in to a museum |
| 7 | **Water structures the city** (Río Querétaro, Viaducto) | Meandering **Río Sculta** (`riverZ(x)`): carved channel (`heightAt` → −3.4 m), water ribbon, stone **embankment walls**, **bridge piers**; roads act as decks/quays over it, and both banks carry a linear park of trees |
| 8 | **A monumental linear work** (Acueducto de Querétaro) | `AQUEDUCT`: a 1.75 km arcade of stone piers and arches with the water channel on top — **the arches are open where streets cross, so you drive through them** |
| 9 | **Two ring roads** (Circuito Interior, Periférico) | `RING` (560 m, boulevard with planted median) and `OUTER_RING` (2560 m), both square and both lit |
| 10 | **Clustered skyline, avenue frontage premium** (Reforma towers, Santa Fe) | `heightRange()` per district + `fbm` clustering + a height bonus for lots fronting a diagonal or ring — towers appear in *groups* along the avenues, not as a smooth dome |
| 11 | **Districts with their own grain** (Roma/Condesa, Polanco, industry) | `districtOf()`: downtown (GLB + fallback), historic, **industrial** (large low sheds, wide yards), **suburb** (detached houses with pitched roofs), financial subcentre, residential perimeter blocks with **inner courtyards** (Cerdà's gardens) |
| 12 | **A constellation of small plazas** (Jardín Zenea, Plaza de la Cruz) | `PLAZAS`: five neighbourhood plazas with fountain, trees and a paved circle |
| 13 | **Mountains ring the basin** (Valle de México) | `heightAt()` rises into a sierra beyond `CITY_R` — the same silhouette CDMX has, and it hides the world edge together with the fog |

Green space is now **concentrated**: one large park, the river's linear park,
boulevard medians with trees, plaza trees and a forest band on the slopes —
instead of a random 13 % of blocks everywhere.

---

## 4. Surfaces and physics

`surfaceAt()` returns `asphalt`, `sidewalk`, `cobble` (historic setts), `plaza`
(stone paving), `grass` or `water`, and `src/vehicle.js` has grip/drag values for
each — cobbles are slightly looser than asphalt, grass much looser, and the river
bed will bog a car down (`mu 0.3`, `crr 0.35`) so driving in is a decision.

All queries stay **O(1)**: `roadEdgeDist()` does grid snapping plus two diagonal
distance tests and one ring test; colliders live in a 32 m spatial hash.

---

## 5. The map

`tools/render-map.mjs` renders the *actual* generated city — all 14,508 building
footprints, the street hierarchy, the river, the park, the aqueduct and the
landmarks — into a printed-map-style PNG (`assets/map/city-map.png`, 2000 × 2000,
SVG source kept alongside). Press **M** in game (or click the minimap) to open
it; the player arrow and live traffic are drawn over it. If the PNG is missing the
game falls back to a fully vector-drawn map of the same plan.

Regenerate after any change to the city:

```bash
node tools/render-map.mjs            # assets/map/city-map.png
node tools/dump-layout.mjs           # core district layout for city.glb
```

---

## Surfaces and sound

**Road, grass, pavement (`src/textures.js`, `src/world.js`).** The ground and road
were procedural canvas noise. They now use real photo PBR sets from ambientCG
(CC0, `assets/textures/LICENSE.txt`): Asphalt012, Grass001 and Concrete034, each
with colour + OpenGL normal + roughness maps. Nothing is stretched, because the
photos are composited at load time into the UV layout the meshes already use:

* **road** — the asphalt photo is tiled at 4 m across a nominal 14 m carriageway
  (the road ribbons carry `u` across the carriageway, `v` along it at 8 m), then
  macro wear is layered on top (repair patches, wheel-track polish, oil drips,
  cracks, tonal drift) and the lane markings are painted last with chipped
  edges. The normal and roughness maps repeat at the same 4 m scale, so the
  aggregate relief lines up with the colour. Real aged asphalt albedo ≈ 0.13.
* **grass** — a 4×4 macro tile of the photo (16 m per repeat, 4 m of blade detail
  inside it) with soft radial per-tile drift, soil/clover blotches and faint
  mower stripes, so a 10 km ground plane never shows a tiling grid. Ground UVs
  are world/17, so `macroRepeat = 17/16`. Albedo ≈ 0.11, like mown grass.
* **sidewalk / cobble / plaza** — concrete photo PBR, and a richer setts bake for
  the historic centre.

`World.setCityTextures()` takes the loaded sets; call it before `build()` (main.js
does). **If any texture fails to load the game silently falls back to the old
procedural canvas textures**, so it still runs with no assets at all. Verified:
`node tools/smoke-world.mjs` builds the city both ways (631 meshes, 2.75 M tris,
0 downward-facing normals in both).

**Engine and car audio (`src/audio.js`).** The engine used to be three oscillators
buzzing at the firing frequency. It now synthesises *rendered engine cycles*: for
each engine, one 720° four-stroke cycle of exhaust pressure pulses is rendered
additively from that engine's real firing order, per rpm band (1250 / 3500 /
6600), off-load and on-load. A crossplane V8 burbles because its two banks fire
unevenly (intervals 270/180/90/180°); a flat-plane V8 shrieks because each bank
fires evenly; a V12 is smooth because twelve pulses evenly spaced per cycle; a
flat-six howls because each bank fires every 240°. Looping the cycle at
`playbackRate = rpm / bandRpm` gives the right pitch, and crossfading between the
three bands keeps the exhaust formants fixed where the pipework puts them.

Around that: induction roar, valvetrain tick, gear whine, turbo spool with
wastegate flutter, overrun crackle and pops on lift-off, a real rev-limiter
stutter, tonal tyre squeal plus scrub noise, speed-dependent road roar, wind,
surface rumble, and one-shots (shift clunk, backfire with a body thump, impact
with panel rattle). EVs get an inverter/motor/gear whine instead of a firing
order, and switching between EV and combustion silences the previous source.

**AI traffic is now audible.** Each of the nine traffic cars gets a positional
engine voice (`PannerNode` + distance attenuation + air-absorption lowpass) built
from its own car's engine, with doppler computed from the radial velocity of both
the car and the camera listener, a fake auto gearbox so they rise and fall through
the gears, a whine for the EV, and a shared pass-by whoosh.

Engine plane per car is derived in `engineSignature()`: `vane-02` and `lumen-c05`
are crossplane V8s, `vesper-k04`, `forma-p16`, `tidewater-63` and `tamarack-62` are
flat-plane (track/oval/classic high-revving cars), `noctis-g12` and `regalia-l08`
are V12s, `sola-s06` a flat-six, `strata-x03` a turbo four, `aeris-r09` the EV.

Verified headlessly — `node tools/smoke-audio.mjs` renders the buffers for real
and measures them: firing-order strength ranks i4 0.87 > flat-plane V8 0.58 >
crossplane V8 0.26, and the crossplane carries 1.8× more non-firing-order energy
than the flat-plane, which is the burble. It also drives a simulated 10 s pull
(limiter stutter, 17 overrun pops), builds a voice for all 11 cars, and checks
traffic attenuation and doppler.

**Buildings (`facadeTextures()` + `pushBuilding()` in `src/world.js`).** The old
facades were 512px canvases with a window every metre, heights that sliced
windows in half at the pavement, a textured top face showing windows from
above, and a "pitched roof" that was in fact a vertical triangular column.
All fixed:

* Facade tiles are now 1024px representing 12 m x 13.6 m — three 4 m bays by
  four 3.4 m floors. The wall base is a photo (Bricks051 brick tiled at 1.5 m
  so the courses are real size, Plaster003 stucco warmed toward ochre,
  Concrete034 for concrete/industrial/warehouse), drawn windows painted over
  it with per-window states: lit, blinds, curtains, open casements, AC units,
  louvres, exhaust fans, shutters and Juliet-balcony railings in the historic
  centre. Sill drip-streaks and grime runs weather the result.
* A normal canvas (photo relief, bevelled frames, recessed glass) and a
  roughness canvas (smooth glass, rough walls) are baked with every facade;
  the emissive canvas carries only the lit windows, so nights light up
  window-by-window. Glass towers use the Facade006 photo facade whole
  (14 panes x 8 floors per 24 m tile, measured) with metalness/roughness
  maps and a generated emissive grid matched to its panes.
* Building widths/heights snap to whole bays and 3.4 m floors, so windows
  land flush at pavement and cornice. Every building gets a dark stone
  plinth and a concrete cornice/eaves slab (which also covers the top face);
  flat roofs gain a stepped crown on tall slabs plus plant boxes and AC units;
  pitched roofs are now real prisms, ridge along the longer axis, clad in a
  procedural terracotta tile texture. +390k tris (3.14 M total), same lots and
  colliders — the placement RNG sequence is preserved, so the city layout
  itself is unchanged. Without the photo sets everything falls back to
  procedural brick courses / plaster / concrete drawn at the same scale
  (verified in both modes by `node tools/smoke-world.mjs`; facade tiles can
  be eyeballed with `node tools/preview-facades.mjs`).

The downtown core is still the Sculta GLB; these improvements cover the
procedural city around it.
