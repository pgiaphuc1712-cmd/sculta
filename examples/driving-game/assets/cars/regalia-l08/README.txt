REGALIA L-08 FLAGSHIP SALOON
===========================

One self-contained studio page plus the full source to rebuild everything.

FILES
  Regalia-Studio.html   The studio. Open it in any modern browser - the car,
                        studio lighting and all artwork are embedded in this
                        single file. No internet or server needed.
  Regalia.glb           The car model (glTF 2.0 binary), 5.295 m long,
                        2.044 m wide, 1.531 m high, 3.267 m wheelbase.
  Regalia-Blueprints.pdf  The source blueprint sheets this car was traced from.
  Regalia-Source.zip    Model + viewer source (same files, loose, alongside).
  Beauty.jpg / Elevation.png   Studio poster and side elevation renders.
  Engine-Bay.jpg / Engine-Bay-Studio.jpg / V12.jpg   Engine bay renders.
  01.png / 02.png       Blueprint sheets embedded in the studio's Blueprint view.
  viewer.js / layout.html / pack.py / make_assets.py   Studio viewer + packer.
  build.py / panels.py / shapes.py / curves.py / surface.py / gltf.py
                        Procedural car builder (Python + NumPy).
  paths.py / paths.json Illustrated airflow routes used by the viewer.
  validate.mjs          glTF validation helper (node validate.mjs Regalia.glb).
  licenses.txt          Third-party notices for the packed page and renders.

THE L-08 FLAGSHIP
  Coach rear doors hinged at the C-pillar; opening bonnet revealing a detailed
  6.5-litre V12 engine bay; four-seat interior with reclining rear executive
  seats, extending footrests, retractable picnic tables and displays;
  configurable ambient lighting; three-position air suspension; passenger
  cameras for all four seats; X-ray / Mechanical inspection; airflow routes.

CONTROLS
  Drag to orbit, scroll to zoom, arrow keys orbit.
  Bonnet (H), Boot (B), Doors (D) - or click any door in the 3D view.
  Airflow (F) shows intake / cooler-exit / fender-extraction / underfloor routes.
  Executive suite button: individual door chips, deploy the rear suite (E),
  ambient lighting slider, air suspension heights, passenger cameras.
  Cameras 1-9 and 0: Front 3/4, Side, Rear 3/4, Top, Wheel, Floor, Nose,
  Cabin, Bay, Engine. Finish swatches recolour the two-tone paint.

REBUILD
  python3 build.py            (writes Regalia.glb next to the sources)
  python3 paths.py            (writes paths.json)
  python3 make_assets.py      (optional ART images: Beauty/Elevation/01/02)
  python3 pack.py             (writes Regalia-Studio.html; needs paths.json,
                               Regalia.glb and the four ART images alongside,
                               plus esbuild on PATH via ../node_modules/.bin)
