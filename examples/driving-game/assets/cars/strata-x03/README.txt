STRATA X–03 II   /   07   •   Dune Series
Original two-seat rally-raid concept. Dimensions in mm at Stage: 4668 long, 2333 wide (2336 with mirrors), 2106 high including aerial. 2920 wheelbase, 1894 track, nominal 900 × 334 tires.

Open Strata-X03-II-Studio.html offline in a current WebGL2 browser. Drag to orbit, scroll/pinch for distance. Select Side, press H (or use lift icon) to cycle Stage → Dune +90 → Transit −70 → Stage. Steering wheel panel selects height directly, steers and spins the four wheels. Layers isolates the links; Cabin hides upper trim. Download the original animated GLB from Model specs; Studio paint changes are local previews.

Blender 5.1.2 • meters • Z up • nose toward −X. Use Material Preview for packed livery. Play frames 1–97. SprungBody carries shell, runners, spare and cockpit. Upper_*, Lower_* and Coil_* move at each corner. Wheel_FL/FR/RL/RR rotate about Y; keep calipers separate. GLB is Y up with local Z wheel roll. Four-second ride clip has 49 samples and 37 channels. The rig varies effective link length for visualization; it does not solve rigid-body dynamics, tire clearance or load. Not fabrication data. Blueprint scale applies at A2 100%.

Source rebuild (Linux, Python 3.13, Node): npm ci in parent directory. Python dependencies bpy==5.1.2, numpy<2.4, scipy, pillow, fonttools, cairosvg, opencv-python-headless, pymupdf. DejaVu Sans Bold installed under /usr/share/fonts/truetype/dejavu. From Strata:
python paint.py
python strata.py
python export.py
node validate.cjs
python sections.py
gcc -fPIC -O3 -shared raster.c -lm -o /tmp/ax.so
python drawings.py
python pack.py
Optional: npx playwright install chromium --only-shell; node check.cjs main 1 down low resetH
Draft silhouette: PASS=draft python strata.py. Temporary probe and render files use /tmp. Grille rays are visibility tests only, not CFD. GLB validation: 1,018,524 triangles, 0 errors, 0 warnings. Studio GLB download checked byte-for-byte.

REVISION II | DESERT SPECIFICATION
B: toggle 68° hood. H: adjust height independently. 9: Engine close-up; 0: isolate roof ventilation and adjust paired outlets. F: toggle airflow. Select a legend chip to isolate or restore routes, pause with II. Side view with the hood closed shows the design routes. X-ray and rig isolation change to air-system layers when airflow is active.
Blender: HoodPivot moves about Y and rides on SprungBody. Vent_L and Vent_R pivot about X. GLB: play Engine access independently of Ride height, or play both together. Vent adjustment and moving path overlays are interactive Studio features, not baked particles in the mesh.
Blue: grit tray, filter insert, roof opening and twin outlets. Green: cyclone-style inlet, cowl riser, filter and V6 intake. Orange: grille to core. Red: core to extractor slots and cabin to rear relief windows. The guide curves represent nominal paths, not predicted flow. Filters, V6 and linkages are visual models, not working hardware. Particle sizes exaggerated for visibility.
Checks: python test.py and node verify.mjs cast 17 piecewise-linear centerlines in the closed default pose (reduced Blender evaluation and exported GLB). python clear.py checks sampled hood positions against selected fixed meshes. Not CFD, sealing, full interference or structural analysis. GLB validated without errors or warnings.
