NOCTIS G–12 III    /    OXBLOOD    /    PROJECT RE:ENGINEER

Open Noctis-G12-III-Studio.html in a browser with WebGL 2. No network needed. Drag to orbit, scroll or pinch to zoom. Use 1–8 for the standard cameras, 9 for Bay and 0 for the V12. B opens the hood, D toggles both doors, F shows airflow. Use the separate buttons for left and right. Select Body in Model specs or use Reset to return. The GLB button saves the original oxblood model, independent of paint and camera choices.

V12: Pause or drag through 360 degrees. Liners overlays the bores. At 330 degrees, L1 and L6 are at top dead center, R3 and R4 are at bottom dead center. The desktop telemetry shows travel down from TDC in millimetres. The 60-degree V12 uses two offset banks, a 40 mm crank radius, six shared throws, 156 mm rods and a nominal 89 mm bore. Motion is slowed for inspection. The GLB contains separate V12 and Coachwork clips; some viewers play only one. Both are keyed on frames 1–193 in Blender at 24 fps. For a Blender cutaway, isolate collections 31–33 and hide Bore objects as desired.

The Blender file is standalone: metres, nose −X, Z up, native subdivision surfaces, packed maps and studio lighting. Rotate Wheel_FL / FR / RL / RR on local Y. Calipers are separate. Studio wheel spin and steering are viewer controls, not linked to the engine. Chassis shows the conceptual engine, suspension, gearbox, driveshaft, exhaust and rear drive. The model is for design inspection, not manufacturing, combustion, cooling or suspension analysis. Internal casings and linkages are illustrative. Contact checks sample the moving panels; they do not certify assembly tolerances. The 24 ray-tested paths illustrate local intake, cooler exit, arch extraction and underfloor routes, not CFD or a single continuous stream. Drawings are A2 at 1:12.5 when printed at 100%.

Optional regeneration from source in a separate working folder: use Linux, Python 3.13, bpy 5.1.2, scipy, numpy, opencv-python-headless, Pillow, PyMuPDF, DejaVu fonts, gcc and Node 20. Install dependencies from the supplied package.json one directory ABOVE the scripts. From the script directory:
python gt.py
python export.py
python contact.py
python paths.py
node verify.mjs
node validate.cjs
gcc -fPIC -O3 -shared raster.c -lm -o /tmp/ax.so
node sections.mjs
python drawings.py
python pack.py
Optional Playwright Chromium check: node check.cjs main 9 seek save
