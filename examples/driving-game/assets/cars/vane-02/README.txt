VANE 02 II    /    KAIRO #02    /    PIT SERVICE

Open Vane-02-II-Studio.html offline in a WebGL 2 browser. For the introduction, select Garage, then Pit stop. The animation plays a 14-second disassembly and rebuild. Pause to inspect; drag the timeline in either direction. At 7 seconds the shell is fully separated. Jacks, Wheels off and Body off command individual stages. FL, FR, RL, RR remove or refit each wheel in manual mode. Rebuild returns the assembly to the ground. Pit stop uses a synchronized timeline; resuming after a custom arrangement returns to the corresponding time on the full sequence.

Drag to orbit, scroll or pinch to zoom. Keys 1–9: cameras, including Hub, Driver (racing cell) and Engine. P play/pause, J jacks, W wheels, B body, M chassis, R rebuild, F airflow, G garage. Chassis hides the shell rather than translating it. Layers cycles body, X-ray and isolated ducts. Photo saves a JPEG without controls, 1920 pixels on the long edge. The garage is a fixed AI-generated background plate. Steering, rolling, alternate finishes and photography are Studio features; the GLB button exports the original KAIRO race finish. If downloads are restricted in preview, open the HTML locally.

Native Blender scene: Z up, nose −X, metres, frames 1–337 at 24 fps. The GLB contains a single 15-track service clip. PitLift travels 184 mm. Shell travels a further 1295 mm. Wheel_FL, FR, RL, RR roots travel 712 mm laterally; in manual editing use local Y for spin. Disc and caliper assemblies remain with each corner. Lock roots rotate separately. The racing shell is lifted as one piece, not separate doors or hood. The chassis and service motion are visual concepts, not a certified fabrication or maintenance procedure. Dark glazing is retained. Contact checks sample shell and front-left wheel travel, including intentional lip and hub contacts. The 28 paths are local clearance samples through seven open passages in the assembled model, not CFD or a prediction of cooling.

Source regeneration: extract the source ZIP, run npm ci at its root, then enter Vane. Uses the packed original Vane-02-KAIRO.blend as input (included). KAIRO.svg and KAIRO.png are the original wrap assets. Linux, Python 3.13, bpy 5.1.2, scipy, numpy, Pillow, PyMuPDF, OpenCV, DejaVu fonts, gcc, Node 20. Run in order:
python pit.py
python contact.py
python paths.py
python export.py
node validate.cjs
node verify.mjs
gcc -fPIC -O3 -shared raster.c -lm -o /tmp/ax.so
node sections.mjs
python drawings.py
python pack.py
Optional with Playwright Chromium: node check.cjs save garage lift pull shell mech 7 8
