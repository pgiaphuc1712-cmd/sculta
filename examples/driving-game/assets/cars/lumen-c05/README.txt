LUMEN C–05 II   /   IGNITION    •    Ice Silver / Bordeaux

Open Lumen-C05-II-Studio.html offline in a current WebGL2 browser. Start with N, then S. Start/Stop animates dashboard illumination, six needle sweeps, pop-up lamps, crank pulley and fan. H independently toggles the lights. In reduced motion mode transitions are instant and continuous engine redraw is suppressed. The sequence is visual only.

P: Panels menu. D: both doors. B: hood. T: hatch. Panels can operate together; Close all returns them. 1–8: camera presets, including Cabin roof cutaway. 9: Engine. 0: Boot. F: airflow overlay; choose a color to isolate its paths, tap again to restore. Layers switches between Body, X-ray and Mechanical. Wheel test controls steering and wheel rotation. Model specs downloads the original animated GLB. Paint and lighting controls affect Studio only.

4445 x 1972 x 1183 mm closed; 2210 mm across mirrors. Wheelbase 2604 mm. Blender 5.1.2 in metres, -X front, +Z up. Frames 1–192 at 24 fps. Popup_L/R 32 degrees around Y. Door_L/R 55 degrees around Z. HoodPivot +65 degrees on Y; HatchPivot -57 degrees on Y. Roll each Wheel_* on Y. The GLB has two separate clips, Ignition (10 rotation tracks) and Coachwork (4 tracks). Play both together for a synchronized inspection. Emission keyframes in Blender, night lighting and controls in Studio; standard GLB clips animate geometry, not light intensity. Luggage: case, tool roll and carpeted tray beneath the opening rear glass.

Checks: GLB 990,556 triangles, 0 errors and 0 warnings. 24 displayed centerlines cleared against the exported mesh. Geometry and paths are for visualization only, not CFD or certified engineering. Hatch, door and hood sample checks are not exhaustive, and trim contacts at seals and pins are intentional.

Rebuild on Linux in Lumen/ with Python 3.13, bpy 5.1.2, scipy, numpy<2.4, opencv-python-headless, Pillow, PyMuPDF and DejaVu fonts. Run npm ci in the parent directory.
python lumen.py
python export.py
python paths.py
python contact.py
node verify.mjs
node validate.cjs
python sections.py
gcc -fPIC -O3 -shared raster.c -lm -o /tmp/ax.so
python drawings.py
python pack.py
Optional Chromium (Playwright): node check.cjs save phone p
