"""Curves digitised from the six Regalia blueprint sheets.

Sheets are 1405x768 px and carry no dimension values, so one number sets the scale:
overall length = 5.300 m. Everything else is measured from the drawings.
Model space: X rearwards (nose = -X), Y to the car's right, Z up, metres.
"""
import numpy as np
from scipy.interpolate import PchipInterpolator as Pchip, CubicSpline
from shapely.geometry import Polygon

LENGTH = 5.300
S = LENGTH / 1246.0            # side sheet, m / px  (nose 91 px, tail 1337 px)
FY = 1.531 / 487.0             # front sheet, m / px (roof 126 px, ground 613 px)
sx = lambda p: (np.asarray(p, float) - 698.0) * S
sz = lambda p: (563.5 - np.asarray(p, float)) * S
fy = lambda p: (704.0 - np.asarray(p, float)) * FY
fz = lambda p: (613.0 - np.asarray(p, float)) * FY
# plan sheet: lateral scale from body width, longitudinal through features shared with the side sheet
_tx = Pchip([150, 165, 452, 625, 823, 987, 1132, 1244, 1263, 1280],
            [-2.655, -2.582, -1.095, -.302, .638, 1.463, 2.114, 2.620, 2.718, 2.80])
tx = lambda p: _tx(np.asarray(p, float))
ty = lambda p: (384.0 - np.asarray(p, float)) * .004825
# rear sheet is drawn with some perspective: lateral linear, vertical through shared features
ry = lambda p: (702.0 - np.asarray(p, float)) * .002551
_rz = Pchip([122, 253, 292, 336, 459, 533, 580, 597, 610, 622, 683],
            [1.531, 1.127, 1.03, .921, .661, .50, .41, .345, .31, .26, 0])
rz = lambda p: _rz(np.asarray(p, float))

WHEEL_X = (float(sx(314)), float(sx(1082)))
WHEEL_Z = float(sz(476)); TIRE_R = WHEEL_Z
ARCH_R = 99.3 * S
TRACK_Y = 274 * FY             # half track
TIRE_W = .285

def interp(xs, ys):
    f = Pchip(xs, ys, extrapolate=False); a, b, ya, yb = xs[0], xs[-1], ys[0], ys[-1]
    def g(x):
        x = np.asarray(x, float); return np.where(x <= a, ya, np.where(x >= b, yb, f(np.clip(x, a, b))))
    return g

# ---- side sheet silhouettes ---------------------------------------------------------------
HOOD = np.array([(85,412),(91,399),(97,391),(103,386),(110,381.5),(125,372),(140,365),(160,357),(180,350),(200,345),
 (220,340.5),(240,336.5),(260,333.3),(280,330.4),(300,328),(340,324),(380,321),(420,318.6),(450,319.5),(480,321),(560,326),(700,330)], float)
CANOPY = np.array([(85,620),(300,420),(380,358),(420,336.5),(450,320),(480,303.3),(500,291.6),(540,270.2),(570,254.5),(600,239),(627,226.6),(645,220.6),(678,212.8),(700,209.6),
 (740,205.7),(800,203.6),(847,203.7),(900,205.6),(940,209),(980,214.2),(1000,218),(1042,229.6),(1080,245),(1120,262.6),
 (1160,281.2),(1195,298.4),(1240,322),(1300,356)], float)
CANOPY_IN = np.array([(85,625),(300,430),(420,360),(460,337),(500,314),(560,281),(600,257),(640,235),(680,221.5),(720,215.5),(760,212.8),(800,211.8),(850,213),
 (900,216.5),(960,222.5),(1000,229.5),(1040,240.5),(1080,256.5),(1120,274.5),(1160,293),(1200,314)], float)
DECK = np.array([(1000,296),(1080,296),(1140,296.5),(1175,297.2),(1200,299.2),(1240,307.8),(1280,316.6),(1300,321),(1312,323.5),(1330,329)], float)
SHOULDER = np.array([(180,392),(200,372),(220,362),(240,356.5),(260,351.5),(300,344),(360,340.2),(420,338.2),(500,336),(700,332.5),(900,331),
 (1000,328),(1040,325),(1080,324),(1120,325),(1160,328),(1200,332),(1240,338),(1262,342.5),(1290,352)], float)
BELLY = np.array([(91,512),(100,515),(160,520.5),(215,525),(420,525),(700,523.6),(980,521.5),(1183,515),(1240,505),(1280,497),(1300,493),(1322,488),(1340,480)], float)
NOSE = np.array([(130,.10),(97,.21),(95.5,.30),(97.3,.364),(94.5,.45),(92.6,.52),(91.3,.60),(91.7,.655),(96,.73),(103,.79),(116,.85),(140,.92),(190,1.05)], float)
TAIL = np.array([(1200,.20),(1285,.27),(1318,.325),(1329,.376),(1335.5,.425),(1334.5,.48),(1334.5,.54),(1336.2,.61),(1334.5,.666),(1326.5,.725),
 (1321,.80),(1317.5,.87),(1318.5,.925),(1313,.98),(1309.5,1.03),(1298,1.10),(1260,1.25)], float)

hood_z = interp(sx(HOOD[:,0]), sz(HOOD[:,1]))
canopy_z = interp(sx(CANOPY[:,0]), sz(CANOPY[:,1]))
canopy_in_z = interp(sx(CANOPY_IN[:,0]), sz(CANOPY_IN[:,1]))
deck_z = interp(sx(DECK[:,0]), sz(DECK[:,1]))
shoulder_z = interp(sx(SHOULDER[:,0]), sz(SHOULDER[:,1]))
belly_z = interp(sx(BELLY[:,0]), sz(BELLY[:,1]))
nose_x = interp(NOSE[:,1], sx(NOSE[:,0]))
tail_x = interp(TAIL[:,1], sx(TAIL[:,0]))

# ---- plan sheet ---------------------------------------------------------------------------
nose_plan = interp([0,.2,.309,.405,.5,.6,.695,.79,.85,.888,.927,.985,1.014,1.05],
                   [0,.006,.024,.048,.077,.115,.168,.236,.290,.350,.440,.600,.740,1.05])
tail_plan = interp([0,.21,.309,.405,.5,.6,.695,.767,.816,.85,.888,.936,.985,1.012,1.05],
                   [0,.007,.017,.031,.050,.078,.118,.165,.215,.275,.375,.540,.730,.900,1.25])
roof_in_y = interp(tx([470,505,540,600,640,700,760,850,930,1000,1060,1090,1110,1140]),
                   ty([205,221,229,247.5,257,266,270.5,271,268.5,261,255.5,253.5,253,253]))
white_y = interp(tx([262,300,360,450,550,700,890,980,1060,1110,1165,1215]), [.872,.885,.892,.902,.908,.908,.902,.890,.866,.843,.815,.79])

def spline(pts, closed=False, n=12):
    """Catmull-style smooth curve through pixel points (chord-length cubic)."""
    p = np.asarray(pts, float)
    if closed: p = np.vstack([p, p[:1]])
    t = np.r_[0, np.cumsum(np.sqrt(np.linalg.norm(np.diff(p, axis=0), axis=1)))]
    c = CubicSpline(t, p, bc_type='periodic' if closed else 'natural')
    q = c(np.linspace(0, t[-1], n*(len(p)-1)+1))
    return q[:-1] if closed else q

def path(*segs):
    """Closed outline from smooth segments joined at corners; a segment is a list of points."""
    out = []
    for s in segs:
        q = spline(s) if len(s) > 2 else np.asarray(s, float)
        if out and np.allclose(out[-1][-1], q[0]): q = q[1:]
        out.append(q)
    q = np.vstack(out)
    return q[:-1] if np.allclose(q[0], q[-1]) else q

def rounded(poly, r, grow=0.):
    """Offset by grow and round every corner to about radius r (same units as poly)."""
    g = Polygon(poly).buffer(0)
    if grow: g = g.buffer(grow, quad_segs=24)
    if r: g = g.buffer(-r, quad_segs=24).buffer(2*r, quad_segs=24).buffer(-r, quad_segs=24)
    if g.geom_type != 'Polygon': g = max(g.geoms, key=lambda a: a.area)
    return np.asarray(g.exterior.coords)[:-1]
