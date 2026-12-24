TAMARACK 62 GT RACER
====================

One self-contained studio page plus the source used to build it.

FILES
  Tamarack-62-Studio.html   The studio. Open it in any modern browser - the car,
                        studio lighting and all artwork are embedded in this
                        single file. No internet or server needed.
  Tamarack-62.glb           The car model (glTF 2.0 binary, unmodified original),
                        4.897 m long, 2.102 m wide, 1.283 m high, 2.794 m wheelbase.
  poster.png / side.png / top.png   Poster render and side/top elevations.
  blueprint.svg / blueprint/*.png   General-arrangement blueprint sheet and the projected
                              view tiles it is composed from.
  blueprint2.svg            Second sheet (Systems and channels): ghosted views with
                              airflow passage guides and passage-study notes.
  01.png / 02.png                 The two blueprint sheets as A2 images (2970x2100).
  Tamarack-62-Blueprints.pdf   Both sheets as a two-page A2 PDF.
  side_elevation.svg          Drawn side profile used in the Model specs tab
                              (blueprint side projection; see make_blueprint.py).
  viewer.js / layout.html / pack.py   Studio viewer + packer (config-driven;
                        per-car rig data lives in window.CAR_CFG in layout.html).
  paths.json            Illustrated airflow routes used by the viewer.
  make_blueprint.py / make_blueprint_pdfs.py / make_layout.py / make_paths.py
                              Generators for blueprint.svg + side_elevation.svg (from blueprint/
                              tiles), layout.html and paths.json
                        (run from the sculta repo root; make_layout.py uses
                        the Regalia studio layout as its template).
  licenses.txt          Third-party notices for the packed page and renders.

THE CAR
  Fendered oval-track GT racer in racing green and ivory: louvered hood over a front radiator, full cage, splitter, ducktail spoiler and quad exhausts.
  Fixed bodywork throughout - this is an oval-track racer, so there are no
  opening doors, hood or decklid and no air suspension. What the viewer adds
  at runtime (the GLB itself is untouched): a detailed modelled V8 engine (ribbed
  block and sump, alloy heads with red rocker covers, intake runners,
  carburettor with oval airbox and velocity stack, distributor with plug
  wires, tubular headers, collectors and side pipes, front drive with
  belt and alternator) and a modelled radiator ahead of it (finned core,
  end tanks, filler cap, spinning fan in its shroud ring, rubber hoses) (the model's own front radiator ghosts with the shell in Mechanical view) revealed by the Bay camera view or the Mechanical inspection
  mode; steering and spinning wheels with fixed calipers; modelled coilover
  suspension (arms, dampers with chrome rods, coil springs) on every corner;
  X-ray and Mechanical inspection modes; working lamps; six paint finishes;
  and 17 illustrated airflow routes (Grille / Extractors / Brakes / Sides /
  Floor) aimed at the model's grilles, hood outlets, brake ducts, sills and
  undertray. The blue Grille routes pass through the radiator core. Louvred rear-quarter extractor vents were modelled to match
  each car's bodywork and are part of the extractor airflow path.

  The Model specs tab also carries a drawn side profile of the car (front
  to the left) projected from the model geometry (blueprint tiles composed by
  make_blueprint.py; full sheet in blueprint.svg), with wheelbase
  and overall length dimensioned -
  the same treatment as the Aeris and Vesper studios.

CONTROLS
  Drag to orbit, scroll to zoom, arrow keys orbit.
  Airflow (F) shows the illustrated routes; click a family chip to isolate it.
  Wheels button: steering slider and wheel spin.
  Cameras 1-9: Front 3/4, Side, Rear 3/4, Top, Wheel, Floor, Nose, Cabin, Bay.
  The Bay view (9) and Mechanical inspection ghost the bodywork to reveal
  the engine and suspension. Finish swatches recolour the paint (the
  textured works livery is tinted).

REBUILD
  python3 make_blueprint.py (regenerates blueprint.svg + side_elevation.svg
                               from the blueprint/ tiles; tiles are rendered from the GLB
                               by the harness blueprint renderer;
                               python3 make_blueprint_pdfs.py (assembles the Blueprints.pdf
                               from 01.png/02.png)
  python3 make_paths.py     (regenerates paths.json; run from repo root)
  python3 make_layout.py    (regenerates layout.html from the Regalia template)
  cd viewer && python3 pack.py   (writes Tamarack-62-Studio.html; needs esbuild,
                               three, Tamarack-62.glb, paths.json and the three
                               ART renders alongside)
