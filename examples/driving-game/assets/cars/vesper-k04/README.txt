VESPER K–04 II  /  RIFT 04   •   Active aero and twin turbo concept
Original RIFT project preserved separately. Extract before use. Open Vesper-K04-II-Studio.html in a current WebGL 2 browser (offline, no server needed).

B  Rear clamshell, 62 degrees. Engine preset opens the cover.
W  Wing close-up and automatic deployment of Airbrake.
H  Cycle wing modes. Speed 0 mm/0°, Track 82 mm/10°, Airbrake 143 mm/43°. Angles are relative to the starting profile. Steering wheel tool also selects trim and operates the wheel test.
F  Illustrative airflow. Select a legend chip to isolate a system. The deck closes so the dual inlet openings line up with the induction trumpets. Air lines are guides and drawn over the car for visibility, not fluid simulation or sealing verification. The brake duct and wheelhouse outlet are separate paths. Engine, suspension and aero performance are not simulated. The dark glazing and exterior of the original remain; no detailed cockpit is provided.
Layers cycles full body, X-ray and mechanical isolation. Presets 1–9, 0. Model specs exports the original animated GLB, not a recolored copy.

Blender 5.1.2, metric, Z up, -X nose. Frames 1–121 at 24 fps. ClamshellPivot and WingBlade_L / WingBlade_R rotate on Y; WingLift translates on Z. Wheel_FL/FR/RL/RR roll about Y. Calipers separate. RIFT artwork packed. GLB has separate 5-second wing and deck clips. Studio animates lights, overlays and wheel controls separately. Wing LEDs are keyed in Blender and driven by flap state in Studio, not animated materials in GLB.

4,800 × 2,040 × 1,120 mm closed; 2,124 across mirrors. Wheelbase 2,880 mm. 832,440 export triangles. Validator 0 errors and 0 warnings. 32 displayed centerline traces clear in exported rest geometry. Seven sampled cover angles checked against selected fixed geometry with the base wing at rest; intentional bearing contact. Concept visualization, not collision-certified engineering data. Print drawings at A2, 100%.

Rebuild in Vesper/ (Linux Python 3.13, bpy 5.1.2, scipy, numpy<2.4, OpenCV, Pillow, PyMuPDF, DejaVu fonts). Run npm ci in parent. Base Vesper-RIFT.blend included; k04.py and air.py are historic geometry references, not required for rebuild.
python model.py
python export.py
python probes.py
python clear.py
node validate.cjs
node verify.mjs
python sections.py
gcc -fPIC -O3 -shared raster.c -lm -o /tmp/ax.so
python drawings.py
python pack.py
Optional Chromium check: npx playwright install chromium --only-shell; node check.cjs save 9 down low resetH
