REGALIA — FOUR-DOOR GRAN TURISMO
Car Design Studio archive
================================

Open Regalia-Studio.html in any modern browser with WebGL 2 — no server or
internet connection needed. The complete 3D model is embedded in the page.

CONTENTS
  Regalia-Studio.html    Interactive studio viewer (offline, self-contained)
  Regalia.glb            The model on its own (glTF binary, Y-up, metres)
  Renders/               Beauty renders and doors/boot-open studies
  Blueprints/            Source drawing sheets, assembled sheet and PDF
  Regalia-Source.zip     Procedural modelling and viewer source code
  SHA256SUMS.txt         File checksums

THE CAR
A four-door luxury fastback saloon modelled from the Regalia blueprint
sheets (side, front, plan, rear and two perspective views): dark teal with
an ivory two-tone sweep over the pillars and boot lid, copper window trim,
panoramic glass roof, contour-line texture on the shoulders, four-block LED
headlights, copper rear light bars, finned diffuser, turbine-spoke copper
wheels and a full interior. All four doors and the boot lid open.

CONTROLS
Drag to orbit, scroll or pinch to zoom. Arrow keys orbit too.
  B  Boot lid        D  Doors (all four)      1-9, 0  Camera presets
  Esc  Close panels
Tool column (right): auto-rotate, lamps on/off, chassis test (steering
angle and wheel spin), inspection mode (Body / X-ray / Mechanical),
wireframe, reset. Finish swatches (bottom left) repaint the two-tone
scheme; the last swatch restores the signature teal/ivory. The Model specs
panel shows dimensions and an elevation, and can download the GLB.

DIMENSIONS
Length 5,295 mm · Width 2,044 mm (2,194 mm incl. mirrors) · Height 1,531 mm
Wheelbase 3,267 mm. The blueprint sheets carry no dimension values, so the
overall length was set to 5,300 mm nominal and all other dimensions were
scaled from the drawings.

BUILD NOTES
Procedural Python modelling (implicit body surface fitted to curves traced
from the sheets, panels cut along traced outlines, GLB written directly).
glTF-Validator: 0 errors, 0 warnings. Viewer adapted from the Car Design
Studio format used for the Vesper K-04 II archive; three.js (MIT) and the
embedded fonts are credited in licenses.txt inside the source zip.
