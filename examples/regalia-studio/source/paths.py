"""Airflow routes for the Regalia L-08 viewer (illustrative, not CFD).

24 routes: 4 kinds x 2 sides x 3 samples, authored in model coordinates
(x rearward+, y right+, z up+, metres) from the car's own landmarks:
nose intake x~-2.5, radiator x~-2.36, fender vent x~-1.18 / z~0.84,
bonnet cowl exit x~-0.92, wheel arches at x~-1.63 / +1.63, diffuser x~2.35.
Viewer colours: 0 intake, 1 cooler exit, 2 arch extraction, 3 underfloor.
"""
import json

def route(kind, side, dy, dz):
    s = side
    if kind == 0:    # intake -> radiator -> fender vent extraction
        pts = [(-3.7, .16, .42), (-2.55, .18, .40), (-2.38, .20, .48), (-2.12, .42, .62),
               (-1.55, .74, .78), (-1.18, .96, .84), (-0.55, 1.26, .80)]
    elif kind == 1:  # cooler exit over the bonnet cowl
        pts = [(-3.7, .08, .60), (-2.52, .10, .64), (-2.36, .12, .68), (-1.95, .16, .84),
               (-1.30, .18, .97), (-0.92, .16, 1.05), (0.15, .18, 1.36), (1.25, .20, 1.44)]
    elif kind == 2:  # front arch lip -> fender vent -> along the flank
        pts = [(-2.9, .60, .54), (-2.05, .86, .60), (-1.78, .98, .70), (-1.32, .97, .84),
               (-0.40, 1.08, .92), (0.55, 1.16, .94), (1.50, 1.20, .90), (2.60, 1.28, .80)]
    else:            # underfloor -> rear diffuser
        pts = [(-3.5, .24, .10), (-2.55, .27, .11), (-1.60, .29, .13), (0.0, .31, .13),
               (1.60, .29, .15), (2.35, .25, .24), (3.30, .23, .45)]
    return [kind, [[round(x, 3), round((y + dy) * s, 3), round(z + dz, 3)] for x, y, z in pts]]

paths = []
for kind in range(4):
    for side in (1, -1):
        for dy, dz in ((-0.07, -0.03), (0.0, 0.0), (0.09, 0.035)):
            paths.append(route(kind, side, dy, dz))

with open('paths.json', 'w') as f:
    json.dump(paths, f)
print('paths.json:', len(paths), 'routes')
