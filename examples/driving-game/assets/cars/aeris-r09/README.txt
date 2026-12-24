AERIS R–09 II   /   SOLAR 09   /   SINGLE-SEAT ELECTRIC TRACK STUDY

Open Aeris-R09-II-Studio.html offline in a WebGL 2 browser. All assets are embedded. Drag to orbit, pinch or scroll to zoom, Reset to return home. Try C for canopy, 7 for Seat, 8 for Pilot, 9 for Wing, H to cycle wing settings and F to trace the airflow paths. The wheel test steers the yoke as well as the front wheels. The dashboard is static artwork. The GLB download always gives the original Solar 09 model. Chassis isolates the twin rear motors, suspension, steering and actuator assemblies. Layers cycles Body, X-ray and Aero. Airflow restores Speed trim: the 32 ray-tested centerlines are illustrative geometry checks, not simulated air speeds, cooling or downforce.

Blender 5.1+, metres, Z up, −X forward. Packed textures. Four Wheel_FL, FR, RL, RR roots rotate about local Y. Calipers are separate. SteeringRoot is the yoke pivot. Two independent animation clips are included in GLB; some viewers play only the first by default. Blender timeline 1–145 at 24 fps plays both together. Canopy opens to 57 degrees at frame 49. Rear wing lift / pitch relative to Speed: Track 105 mm / 12° at frame 37, Airbrake 208 mm / 47° at frame 79. Steering and wheel spin are Studio controls. This is a visual design study, not production CAD. Sampled panel checks do not certify clearances; joint and seal contact is expected. Dimensions on the two A2 sheets refer to closed Speed trim, printed at 100% scale.

Optional regeneration from source: in the extracted root run npm ci, then enter Aeris. Linux, Python 3.13, bpy 5.1.2, scipy, numpy, Pillow, OpenCV, PyMuPDF, DejaVu fonts, gcc and Node 20. Solar.svg is the editable team artwork. Solar.png is included. graphic.py is optional (fontTools and CairoSVG). Build replaces outputs:
python aeris.py
python export.py
python contact.py
python paths.py
node verify.mjs
node validate.cjs
gcc -O3 -shared -fPIC raster.c -lm -o /tmp/ax.so
node sections.mjs
python drawings.py
python pack.py
Optional with Playwright Chromium: node check.cjs main entry 6 pilot turn 8 track brake save
