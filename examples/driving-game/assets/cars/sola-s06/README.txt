SOLA S–06 II    /    VERDE MARINA    /    PROJECT RE:ENGINEER

Start with Sola-S06-II-Studio.html. A current WebGL 2 browser is required; no network is needed. Drag to orbit, pinch or scroll to zoom. Keys 1–8 select the main views. D opens the rear deck; 9 selects Flat-six and starts the cooling fan; S toggles the fan. W raises or stows the rear wind deflector. 0 selects the Breeze camera with the glass raised. M isolates the chassis. F shows illustrative airflow with the deck and deflector stowed. R switches between the studio and the fixed Riviera background with warmer lighting. Photo saves the current view as a clean JPEG (1920 pixels on its long side). In a restricted preview, open the downloaded HTML in a browser to save images or the GLB. Model specs offers the original animated Verde Marina GLB. Paint, photo effects, wheel spin and steering are Studio controls.

The two-seat speedster uses a rear flat-six concept with six inlet trumpets, a horizontal fan, exhaust primaries, gearbox and suspension links. The forward grille, bonnet outlets, side inlets and rear louvers use modeled openings. The paths are 48 local clearance samples through and around the exported mesh. They do not represent CFD, measured cabin comfort, air pressure or engine cooling results. The mechanical parts and panel interfaces are for visual inspection, not production CAD. Movement tests sample key components and do not certify all tolerances. The AI-generated coastal plate is a backdrop, not a navigable 3D landscape; the car is rendered from the actual model.

Blender 5.1+, metres, Z up, front −X, packed maps, native subdivision and curve geometry. Wheel_FL / FR / RL / RR rotate around local Y, separate from the calipers. Volante is the steering control. Frames 1–145 at 24 fps show all systems. Cofano: 64° at frame 53. Brezza: 262 mm at frame 41. Turbina: six revolutions. The GLB has three independent animation clips. Some viewers play only the first. The A2 sheets show the car closed at 1:12.5 printed at 100%.

Optional regeneration: extract the source, run npm ci at its root and enter Sola. Linux, Python 3.13, bpy 5.1.2, scipy, numpy, opencv-python-headless, Pillow, PyMuPDF, DejaVu fonts, gcc and Node 20. Run in this order (overwrites outputs):
python sola.py
python export.py
python contact.py
python paths.py
node verify.mjs
node validate.cjs
gcc -fPIC -O3 -shared raster.c -lm -o /tmp/ax.so
node sections.mjs
python drawings.py
python pack.py
Optional Chromium Playwright check: node check.cjs save coast shot1 breeze shot2 engine fan shot3
