import json
from pathlib import Path

def T_tw(p):  # wrapY=-90deg: (x,y,z)->(-z,y,x)
    return [round(-p[2], 4), round(p[1], 4), round(p[0], 4)]
def T_ta(p):  # wrapY=180deg: (x,y,z)->(-x,y,-z)
    return [round(-p[0], 4), round(p[1], 4), round(-p[2], 4)]

def tw_routes():
    R = []
    for s in (1, -1):
        # 0 Grille: lower intake + upper mesh -> bay -> hood outlets
        R.append((0, [[s*.20,.24,2.52],[s*.20,.24,2.17],[s*.28,.30,1.95],[s*.36,.48,1.55],[s*.41,.72,1.30],[s*.41,.86,1.22]]))
        R.append((0, [[s*.12,.43,2.52],[s*.12,.43,2.26],[s*.24,.46,1.95],[s*.34,.62,1.55],[s*.41,.80,1.38],[s*.41,.86,1.30]]))
        # also centre lower
        # 1 Extractors: bay -> fender louvres; bay -> new quarter vents
        R.append((1, [[s*.30,.45,1.75],[s*.55,.48,1.35],[s*.78,.50,1.02],[s*.88,.54,.84],[s*.95,.54,.77]]))
        R.append((1, [[s*.25,.55,1.10],[s*.45,.60,.55],[s*.70,.62,-.35],[s*.90,.64,-1.45],[s*.95,.66,-1.62],[s*.99,.66,-1.72]]))
        # 2 Brakes: front duct -> front wheel
        R.append((2, [[s*.72,.26,2.48],[s*.71,.26,2.10],[s*.76,.29,1.80],[s*.81,.32,1.55]]))
        R.append((2, [[s*.66,.30,2.48],[s*.68,.29,2.14],[s*.74,.31,1.85],[s*.80,.33,1.62]]))
        # 3 Sides: along sill
        R.append((3, [[s*1.02,.17,2.32],[s*1.03,.14,1.20],[s*1.03,.14,-.20],[s*1.02,.17,-1.90],[s*1.0,.24,-2.44]]))
    # 4 Floor: splitter -> undertray -> diffuser
    for xo in (0, .45, -.45):
        R.append((4, [[xo,.035,2.58],[xo,.05,1.80],[xo,.06,.60],[xo,.07,-.80],[xo*.8,.14,-1.75],[xo*.7,.30,-2.20],[xo*.7,.42,-2.54]]))
    return R

def ta_routes():
    R = []
    for s in (1, -1):
        # 0 Grille: lower+upper -> radiator -> bay -> hood louvres
        R.append((0, [[2.62,.30,s*.25],[2.32,.30,s*.25],[2.18,.32,s*.25],[2.02,.42,s*.32],[1.80,.62,s*.36],[1.58,.85,s*.38]]))
        R.append((0, [[2.62,.55,s*.12],[2.32,.55,s*.12],[2.16,.52,s*.20],[1.98,.60,s*.30],[1.70,.80,s*.36],[1.50,.86,s*.38]]))
        # 1 Extractors: bay -> new quarter vents
        R.append((1, [[1.60,.55,s*.45],[1.00,.60,s*.62],[0.20,.66,s*.80],[-0.80,.68,s*.95],[-1.60,.70,s*.99],[-1.94,.70,s*1.0]]))
        R.append((1, [[1.30,.62,s*.50],[0.60,.66,s*.72],[-0.40,.69,s*.90],[-1.30,.70,s*.99],[-1.88,.70,s*1.0]]))
        # 2 Brakes
        R.append((2, [[2.62,.27,s*.77],[2.26,.27,s*.77],[1.90,.30,s*.77],[1.52,.34,s*.78]]))
        R.append((2, [[2.62,.24,s*.70],[2.28,.25,s*.70],[1.95,.28,s*.72],[1.58,.33,s*.76]]))
        # 3 Sides
        R.append((3, [[2.44,.16,s*1.04],[1.40,.13,s*1.06],[0,.13,s*1.07],[-1.40,.16,s*1.05],[-2.44,.24,s*1.01]]))
    # 4 Floor
    for zo in (0, .4, -.4):
        R.append((4, [[2.62,.04,zo],[2.10,.05,zo],[1.20,.06,zo*.9],[0,.06,zo*.8],[-1.20,.08,zo*.6],[-1.85,.16,zo*.4],[-2.30,.27,zo*.3],[-2.62,.36,zo*.3]]))
    return R

def emit(routes, tf, out):
    data = [[i, [tf(p) for p in pts]] for i, pts in routes]
    Path(out).write_text(json.dumps(data))
    print(out, len(data), 'routes')

emit(tw_routes(), T_tw, 'examples/tidewater-63-studio/viewer/paths.json')
emit(ta_routes(), T_ta, 'examples/tamarack-62-studio/viewer/paths.json')
