"""Cut the body surface along the traced outlines. Works on the right-hand half (y >= 0)."""
import numpy as np, shapely
from shapely.geometry import Polygon, LineString
import surface as S3
from curves import *

# ------------------------------------------------------------------ distance functions
class Region:
    """Signed distance to a closed outline in one projection. Negative inside."""
    def __init__(s, poly, ax, dom, h=.007, off=(0,)):
        s.p = Polygon(poly).buffer(0); s.ax, s.dom, s.h, s.off = ax, dom, h, off; s.b = s.p.bounds; s.e = s.p.exterior; shapely.prepare(s.p); shapely.prepare(s.e)
    def __call__(s, p):
        u, v = p[:, s.ax[0]], p[:, s.ax[1]]; b, m = s.b, .06; out = np.full(len(p), np.nan)
        k = np.flatnonzero((u > b[0]-m) & (u < b[2]+m) & (v > b[1]-m) & (v < b[3]+m) & s.dom(p))
        q = shapely.points(u[k], v[k]); d = shapely.distance(q, s.e); out[k] = np.where(shapely.contains(s.p, q), -d, d); return out
    def inside(s, p, off=0): return np.nan_to_num(s(p), nan=9.) < off
class Line:
    """Signed distance to an open curve; positive on its left."""
    def __init__(s, pts, ax, dom, h=.007, off=(0,), margin=.06):
        s.l = LineString(pts); s.pts = np.asarray(pts); s.ax, s.dom, s.h, s.off, s.m = ax, dom, h, off, margin; s.b = s.l.bounds; shapely.prepare(s.l)
        s.s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(s.pts, axis=0), axis=1))]
    def __call__(s, p):
        u, v = p[:, s.ax[0]], p[:, s.ax[1]]; b, m = s.b, s.m; out = np.full(len(p), np.nan)
        k = np.flatnonzero((u > b[0]-m) & (u < b[2]+m) & (v > b[1]-m) & (v < b[3]+m) & s.dom(p))
        q = shapely.points(u[k], v[k]); d = shapely.distance(q, s.l); t = shapely.line_locate_point(s.l, q)
        i = np.clip(np.searchsorted(s.s, t, side='right')-1, 0, len(s.pts)-2); a = s.pts[i]; e = s.pts[i+1]-a
        out[k] = np.sign(e[:, 0]*(v[k]-a[:, 1])-e[:, 1]*(u[k]-a[:, 0]))*d; return out
    def band(s, p, w): return np.abs(np.nan_to_num(s(p), nan=9.)) < w
class Func:
    def __init__(s, f, dom, h=.008, off=(0,)): s.f, s.dom, s.h, s.off = f, dom, h, off
    def __call__(s, p):
        o = np.full(len(p), np.nan); k = np.flatnonzero(s.dom(p)); o[k] = s.f(p[k]); return o
    def inside(s, p, off=0): return np.nan_to_num(s(p), nan=9.) < off

side = lambda pts: np.stack([sx(np.asarray(pts, float)[:, 0]), sz(np.asarray(pts, float)[:, 1])], 1)
plan = lambda pts: np.stack([tx(np.asarray(pts, float)[:, 0]), ty(np.asarray(pts, float)[:, 1])], 1)
front = lambda pts: np.stack([fy(np.asarray(pts, float)[:, 0]), fz(np.asarray(pts, float)[:, 1])], 1)
rlamp = lambda pts: np.stack([.725+(408-np.asarray(pts, float)[:, 0])*(.115/63), rz(np.asarray(pts, float)[:, 1])], 1)
rear = lambda pts: np.stack([ry(np.asarray(pts, float)[:, 0]), rz(np.asarray(pts, float)[:, 1])], 1)
SIDE, PLAN, END = (0, 2), (0, 1), (1, 2)
dside = lambda p: p[:, 1] > .42
dcab = lambda p: (p[:, 2] > .70)
dfront = lambda p: p[:, 0] < -1.95
drear = lambda p: p[:, 0] > 2.12

# ------------------------------------------------------------------ traced outlines (sheet pixels)
DLO_TOP = [(518,323),(560,292),(600,268),(640,248.5),(680,237),(720,230.5),(760,227),(800,226.3),(850,227.8),(900,232.3),(950,240.5),(975,249),(1000,264),(1025,283.5),(1045,300.5)]
DLO_TIP = [(1045,300.5),(1051.5,308),(1050.5,314),(1040,318.6)]
DLO_BOT = [(1040,318.6),(900,320.5),(700,323),(560,325.3),(518,323)]
GL_TOP = [(545,313.5),(560,302.5),(600,277.5),(640,257.3),(680,244),(720,236),(760,231.6),(800,230.6),(850,231.8),(900,236.2),(945,243.8),(968,250.8),(1000,272),(1020,290)]
GL_TIP = [(1020,290),(1032,302),(1034.5,308),(1030,313)]
GL_BOT = [(1030,313),(900,315.6),(700,318.4),(536,320.6)]
SHUT_F = [(518,323),(506,333),(497.5,350),(493,370),(491,395),(491.7,430),(494,460),(496,490),(497.5,504)]
SHUT_B = [(793,226.4),(787,262),(777,318),(770,331.5),(763,355),(760,380),(759,410),(760,450),(761.3,480),(763,499.4)]
SHUT_R = [(1040,318.6),(1038.5,326),(1030.5,343),(1010,376),(990,414),(970,454),(956,480),(948,489.5),(935,495),(900,497.4),(763,499.4)]
FRAME_A = [(60,489),(110,488),(146,486.5),(156,482.5),(163,473),(168.5,457),(176,427),(183.5,405),(192,388),(202,376),(216,366),(240,357),(270,350),(300,345.4),(360,341),(420,339),(505,336.4),(700,333.8),(880,332.3),(941,331.6)]
FRAME_B = [(906,346.4),(930,343.4),(960,337.6),(1000,331.4),(1038,327),(1082,325.2),(1130,326.8),(1200,333.2),(1236,338.3),(1252,341.4)]
FRAME_C = [(.836,.955),(.8455,.922),(.8515,.88),(.8515,.82),(.8435,.765),(.822,.722),(.787,.697),(.72,.681),(.62,.6735),(.45,.668),(.25,.663),(0,.661),(-.2,.661)]
WS_BASE = [(453,430),(453,384),(455,340),(462,300),(470,266),(480,243),(494,226)]
RG_BASE = [(1096,253.6),(1105,259.5),(1113,273),(1122,299),(1130,337),(1133,384),(1133,430)]

def clean(q):
    q = np.asarray(q); return q[np.r_[True, np.linalg.norm(np.diff(q, axis=0), axis=1) > 1e-6]]
_top = spline(DLO_TOP); _i = np.argmin(abs(_top[:, 0]-793))
_bl = spline(SHUT_B); _bl[0] = _top[_i]
DLO = path(DLO_TOP, DLO_TIP, DLO_BOT); GLASS = path(GL_TOP, GL_TIP, GL_BOT)
_low = np.array([(497.5,504),(763,499.4)], float)
DOOR_F = clean(np.vstack([_top[:_i+1], _bl, _low[::-1], spline(SHUT_F)[::-1]]))[:-1]
DOOR_R = clean(np.vstack([_top[_i:], spline(DLO_TIP), spline(SHUT_R), _bl[::-1]]))[:-1]
_a, _b = spline(FRAME_A), spline(FRAME_B)
CREAM = np.vstack([_a[_a[:, 0] > 505], [(941,332.4),(908,345.2)], _b, [(1262,344.5),(1290,349.5),(1380,349.5),(1380,60),(478,60),(489,321),(520,321.5),(508,331)]])
_xs = np.linspace(-1.16, 2.0, 120)
ROOF = np.vstack([plan(spline(WS_BASE)), np.stack([_xs, roof_in_y(_xs)], 1)[(_xs > tx(496)) & (_xs < tx(1090))], plan(spline(RG_BASE))])
HOODP = np.vstack([plan(spline([(190.5,430),(190.5,384),(192,345),(197.5,315),(207,290)])), plan(spline([(207,290),(240,277),(300,255.5),(400,225),(440,213.6),(460,210.2),(474,212),(484,218.5),(489.5,227)])),
                   plan(spline([(489.5,227),(475.5,243.5),(465.5,266.5),(457.5,300.5),(450.5,340),(448.5,384),(448.5,430)]))])
lid_x = interp(tx([1096,1103,1110,1120,1132,1150,1200]), [.60,.645,.69,.722,.742,.748,.750])
lid_z = interp([.69,.70,.74,.82,.921,1.02], [.66,.684,.696,.710,.728,.752])
def f_lid(p):
    x, y, z = p.T; yb = np.minimum(lid_x(x), lid_z(np.maximum(z, .69)))
    zb = np.interp(y, [0,.25,.5,.62,.70], [.690,.693,.703,.712,.722])
    return S3.smax(y-yb, zb-z, .02)
R_ROOF = Region(ROOF, PLAN, lambda p: p[:, 2] > .92, off=(0, .0035), h=.006)
def f_boot(p):
    d = np.nan_to_num(R_ROOF(p), nan=9.); return S3.smax(f_lid(p), .0065-d, .012)
def f_well(p):
    x, y, z = p.T; d = np.full(len(p), 9.)
    for c in WHEEL_X: d = np.minimum(d, np.hypot(x-c, np.maximum(z-WHEEL_Z, 0))-ARCH_R)
    return np.maximum(d, .60-y)
belly = lambda p: p[:, 2]-np.interp(p[:, 0], S3.gx, S3.B_)-.030

def stadium(x0, x1, y0, y1): return rounded([(x0,y0),(x1,y0),(x1,y1),(x0,y1)], (y1-y0)/2-.01)
_x = np.linspace(-2.35, -1.02, 60); _x2 = np.linspace(sx(404), sx(984), 80); _x3 = np.linspace(sx(440), sx(948), 80)
C = dict(
 crease=Line(np.stack([_x, S3.hood_crease(_x)], 1), PLAN, lambda p: (p[:, 2] > .7) & (p[:, 0] < -1.0), off=(-.030, -.004, .020), h=.007),
 dline=Line(np.stack([_x2, S3.door_line(_x2)], 1), SIDE, dside, off=(-.018, -.004, .008), h=.007),
 bline=Line(np.stack([_x3, S3.blade_line(_x3)], 1), SIDE, dside, off=(-.010, 0, .010), h=.007),
 lip=Func(lambda p: np.minimum.reduce([np.hypot(p[:, 0]-c, p[:, 2]-WHEEL_Z)-ARCH_R-.035 for c in WHEEL_X]), lambda p: (p[:, 1] > .5) & (p[:, 2] < .95) & (p[:, 2] > .15), off=(-.014, .0, .013), h=.008),
 well=Func(f_well, lambda p: (p[:, 1] > .5) & (p[:, 2] < .85), h=.010),
 belly=Func(belly, lambda p: p[:, 2] < .30, h=.012),
 frameA=Line(side(_a), SIDE, lambda p: (p[:, 0] < sx(941)) & (p[:, 2] < 1.06), off=(-.0042, .0042), h=.006),
 frameB=Line(side(_b), SIDE, lambda p: (p[:, 0] > sx(906)) & (p[:, 0] < sx(1251.5)) & (p[:, 2] < 1.06), off=(-.0040, .0040), h=.006),
 frameC=Line(spline(FRAME_C, n=8), END, lambda p: (p[:, 0] > 2.2) & (p[:, 2] < .944), off=(-.0036, .0036), h=.005),
 cream=Region(side(CREAM), SIDE, lambda p: (p[:, 1] > .40) | (p[:, 0] > 2.0)),
 roof=R_ROOF,
 railtrim=Region(ROOF, PLAN, lambda p: (p[:, 2] > 1.0) & (p[:, 0] > tx(520)) & (p[:, 0] < tx(1092)) & (p[:, 1] > .5), off=(.017,)),
 dlo=Region(side(DLO), SIDE, dside, off=(0, .003), h=.006), glass=Region(side(GLASS), SIDE, dside, off=(0,), h=.006),
 doorF=Region(side(DOOR_F), SIDE, dside, off=(0, -.0032), h=.006), doorR=Region(side(DOOR_R), SIDE, dside, off=(0, -.0032), h=.006),
 header=Line(plan(spline([(625,430),(625,384),(626.5,335),(631,295),(637,268),(642,250),(650,225)])), PLAN, lambda p: p[:, 2] > 1.2, off=(-.002, .002)),
 tailhead=Line(plan(spline([(987,430),(987,384),(985,335),(981,295),(976,266),(972,240)])), PLAN, lambda p: p[:, 2] > 1.2, off=(-.002, .002)),
 sunroof=Region(plan(rounded([(668.5,470),(671.5,330),(676,284.5),(818,288.5),(823,340),(823.5,470)], 14)), PLAN, lambda p: p[:, 2] > 1.2, off=(0, .003)),
 hood=Region(HOODP, PLAN, lambda p: (p[:, 2] > .68) & (p[:, 0] < -.95), off=(0, .0035), h=.006),
 boot=Func(f_boot, lambda p: (p[:, 0] > 1.90) & (p[:, 2] > .60), off=(0, .0035), h=.006),
 pillB1=Line(side([(782,220),(752,322)]), SIDE, dside), pillB2=Line(side([(805,220),(796.4,322)]), SIDE, dside),
 pillC1=Line(side([(967,240),(960,322)]), SIDE, dside), pillC2=Line(side([(972.5,240),(966.5,322)]), SIDE, dside),
 handF=Region(side(stadium(697.5,747,360.6,369.2)), SIDE, dside, off=(0, -.0045), h=.004), handR=Region(side(stadium(806,856,357.4,366)), SIDE, dside, off=(0, -.0045), h=.004),
 vent=Region(side(path([(391.5,374.8),(440,373.8),(500,372.4),(561,370.6)],[(561,370.6),(561,372.4)],[(561,372.4),(520,374.6),(474,377.6)],[(474,377.6),(447,391),(428,402),(420,405),(413,402.5),(402,391),(391.5,378)],[(391.5,378),(391.5,374.8)])), SIDE, dside, h=.003),
 ventin=Region(side(rounded([(399,378.6),(462,377.6),(424.5,398.5),(418.5,400.8),(413,397.5)], 1.2)), SIDE, dside, h=.004),
 sill=Line(side([(400,509),(500,507.8),(763,503),(900,500.6),(930,499),(948,493.4),(960,490.6),(1000,489.8)]), SIDE, lambda p: (p[:, 1] > .6) & (p[:, 0] > sx(413)-.01) & (p[:, 0] < sx(983)+.01), off=(-.0036, .0036), h=.006),
 lampF=Region(front(path([(419.5,365.5),(480,377),(540,388)],[(540,388),(556,392.5),(567,405),(575,421)],[(575,421),(575.5,424.5),(571,425)],[(571,425),(500,416.3),(426,405.5)],[(426,405.5),(419.5,365.5)])), END, dfront, h=.004),
 lensF=Region(front(path([(423.5,370.5),(480,381),(540,392)],[(540,392),(551,396),(559,405.5),(566,418)],[(566,418),(500,408.7),(428,398.4)],[(428,398.4),(423.5,370.5)])), END, dfront, off=(0, -.0065), h=.004),
 intake=Region(front(path([(438,443),(447,449),(470,453.5),(540,468),(556,475.5),(569,488),(584,504)],[(584,504),(583,508.5),(577,511)],[(577,511),(500,506.5),(458,503.4),(447,497),(441,482),(438,460),(438,443)])), END, dfront, off=(0, -.008), h=.005),
 slot=Region(front(path([(704,523.4),(600,521.7),(500,518.2),(440,516.3)],[(440,516.3),(432.5,518.5),(432,524),(437,531.5),(445,537)],[(445,537),(520,540),(620,541.8),(704,542.3)],[(704,542.3),(740,542.3),(740,523.4),(704,523.4)])), END, dfront, off=(0,), h=.006),
 tow=Region(front(rounded([(565+11.2*np.cos(t),458.5+11.2*np.sin(t)) for t in np.linspace(0,2*np.pi,48,endpoint=False)], 0)), END, dfront, off=(0, -.0025), h=.004),
 lampR=Region(rlamp(path([(380,302.5),(390,318),(399,345),(405,375),(408.5,398)],[(408.5,398),(408,404.5),(402,407.3)],[(402,407.3),(385,403.5),(371,396),(360,379),(352,352),(345.5,333)],[(345.5,333),(350,321),(362,310),(380,302.5)])), END, drear, off=(0, -.008), h=.004),
 barR=Region(rear(path([(411,338.6),(549,338.6)],[(549,338.6),(538,354),(524,365.5)],[(524,365.5),(480,368.5),(419,370.6)],[(419,370.6),(415,352),(411,338.6)])), END, drear, off=(0, -.004), h=.004),
 plate=Region(rear(rounded([(603.5,368.5),(603.5,417.5),(800,417.5),(800,368.5)], 2.5)), END, drear, off=(0, .003), h=.006),
 strip=Region(rear(path([(352,535.5),(362,530.5),(376,528)],[(376,528),(702,529)],[(702,529),(760,529)],[(760,529),(760,539)],[(760,539),(702,539)],[(702,539),(376,536.5)],[(376,536.5),(352,535.5)])), END, drear, off=(0,), h=.004),
 waist=Line(side(spline([(1170,470.3),(1192,467.6),(1208,463.5),(1221,454.5),(1232,447.5),(1244,444.6),(1262,444)])), SIDE, lambda p: (p[:, 0] > 2.0) & (p[:, 0] < sx(1240)) & (p[:, 1] > .84), off=(-.003, .003), h=.005),
 fins=Region(rear(path([(511,567.6),(520,565.5),(702,566)],[(702,566),(760,566),(760,583.5),(702,583.5)],[(702,583.5),(560,583.2),(532,581)],[(532,581),(518,574),(511,567.6)])), END, drear, off=(0,), h=.005),
 skirt=Line(rear(spline([(320,612),(337,600.5),(352,584.5),(366,572),(385,567.6),(420,567),(480,567.2),(497,571),(513,581),(528,587.3),(545,588.6),(702,589),(760,589)])), END, drear, off=(-.0034, .0034), h=.005),
 outlet=Region(rear(path([(364.5,598.5),(372,586),(386,580)],[(386,580),(470,579.3),(482,580.5),(487.5,585)],[(487.5,585),(477,593),(455,597.4)],[(455,597.4),(410,598.8),(364.5,598.5)])), END, drear, off=(0, -.007), h=.004),
)

# ------------------------------------------------------------------ mesh operations
def edges_of(t):
    e = np.sort(np.stack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]], 1).reshape(-1, 2), 1)
    k = e[:, 0].astype(np.int64)*(1 << 32)+e[:, 1]; u, inv = np.unique(k, return_inverse=True)
    return np.stack([u >> 32, u & 0xffffffff], 1).astype(np.int64), inv.reshape(-1, 3)
def split(v, t, mark, pos):
    """Split marked edges at pos, conformally."""
    e, te = edges_of(t); idx = np.full(len(e), -1, np.int64); m = np.flatnonzero(mark); idx[m] = len(v)+np.arange(len(m)); v = np.vstack([v, pos[m]])
    a = idx[te]; c = (a >= 0); n = c.sum(1); out = [t[n == 0]]
    def roll(sel, k): r = (np.arange(3)[None]+k[:, None]) % 3; return np.take_along_axis(t[sel], r, 1), np.take_along_axis(a[sel], r, 1)
    s = n == 1; T, A = roll(s, c[s].argmax(1)); out += [np.stack([T[:, 0], A[:, 0], T[:, 2]], 1), np.stack([A[:, 0], T[:, 1], T[:, 2]], 1)]
    s = n == 2; T, A = roll(s, (~c[s]).argmax(1)+1)       # edges 0 and 1 split, 2 whole
    out += [np.stack([A[:, 0], T[:, 1], A[:, 1]], 1)]
    d1 = np.linalg.norm(v[T[:, 0]]-v[A[:, 1]], axis=1) < np.linalg.norm(v[T[:, 2]]-v[A[:, 0]], axis=1)
    q = np.where(d1[:, None], np.stack([T[:, 0], A[:, 0], A[:, 1]], 1), np.stack([T[:, 0], A[:, 0], T[:, 2]], 1)); r = np.where(d1[:, None], np.stack([T[:, 0], A[:, 1], T[:, 2]], 1), np.stack([A[:, 0], A[:, 1], T[:, 2]], 1)); out += [q, r]
    s = n == 3; T, A = t[s], a[s]; out += [np.stack([T[:, 0], A[:, 0], A[:, 2]], 1), np.stack([A[:, 0], T[:, 1], A[:, 1]], 1), np.stack([A[:, 2], A[:, 1], T[:, 2]], 1), A]
    return v, np.vstack(out)
def flip(v, t, passes=2):
    """Delaunay-style edge flips to clear slivers left by refinement."""
    for _ in range(passes):
        e, te = edges_of(t); own = np.full((len(e), 2), -1); order = np.argsort(te.ravel(), kind='stable'); f = te.ravel()[order]; first = np.r_[True, f[1:] != f[:-1]]
        pos = np.flatnonzero(first); own[f[pos], 0] = order[pos]; two = pos[(np.r_[pos[1:], len(f)]-pos) == 2]; own[f[two], 1] = order[two+1]
        k = np.flatnonzero(own[:, 1] >= 0); h0, h1 = own[k].T; f0, f1 = h0//3, h1//3
        a, b = t[f0, h0 % 3], t[f0, (h0+1) % 3]; c, d = t[f0, (h0+2) % 3], t[f1, (h1+2) % 3]
        def ang(p, q, r): x, y = v[q]-v[p], v[r]-v[p]; return np.arccos(np.clip((x*y).sum(1)/np.maximum(np.linalg.norm(x, axis=1)*np.linalg.norm(y, axis=1), 1e-15), -1, 1))
        gain = ang(c, a, b)+ang(d, a, b)-np.pi; n0 = np.cross(v[b]-v[a], v[c]-v[a]); n1 = np.cross(v[a]-v[b], v[d]-v[b])
        m0 = np.cross(v[d]-v[c], v[b]-v[c]); m1 = np.cross(v[c]-v[d], v[a]-v[d]); u = lambda x: x/np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-18)
        ok = (gain > .02) & ((u(n0)*u(n1)).sum(1) > .97) & ((u(m0)*u(n0)).sum(1) > .9) & ((u(m1)*u(n0)).sum(1) > .9)
        used = np.zeros(len(t), bool); cand = np.flatnonzero(ok); cand = cand[np.argsort(-gain[cand])]; t = t.copy(); done = 0
        for i in cand:
            if used[f0[i]] or used[f1[i]]: continue
            used[f0[i]] = used[f1[i]] = True; t[f0[i]] = (c[i], a[i], d[i]); t[f1[i]] = (d[i], b[i], c[i]); done += 1
        if not done: break
    return t

def refine(v, t, curves, hmin=.0045, angle=9.5):
    for _ in range(4):
        e, _i = edges_of(t); L = np.linalg.norm(v[e[:, 0]]-v[e[:, 1]], axis=1); mark = np.zeros(len(e), bool)
        n = S3.normal(v); ca = (n[e[:, 0]]*n[e[:, 1]]).sum(1); mark |= (ca < np.cos(np.radians(angle))) & (L > .015) & (v[e[:, 0], 2] > .21)
        for c in curves:
            d = c(v)
            for o in c.off:
                q = np.abs(d-o); near = np.fmin(q[e[:, 0]], q[e[:, 1]]); mark |= (near < np.maximum(.003, .45*L)) & (L > max(1.5*c.h, hmin))
        if not mark.any(): break
        n0 = len(v); v, t = split(v, t, mark, .5*(v[e[:, 0]]+v[e[:, 1]])); v[n0:] = S3.project(v[n0:], 3); t = flip(v, t)
    return v, t

def cut(v, t, c, off, frozen):
    d = c(v)-off; e, _ = edges_of(t); a, b = d[e[:, 0]], d[e[:, 1]]; L = np.linalg.norm(v[e[:, 0]]-v[e[:, 1]], axis=1)
    x = (a*b < 0); near = np.zeros(len(v)); fr = np.zeros(len(v), bool)
    # snap vertices that already lie almost on the curve
    for i, j in ((0, 1), (1, 0)):
        k = x & (np.abs(d[e[:, i]]) < .16*L); fr[e[k, i]] = True
    s = np.flatnonzero(fr & ~frozen)
    if len(s):
        q = v[s]; h = 2e-4; g = np.stack([(c(q+h*np.eye(3)[i])-c(q-h*np.eye(3)[i]))/(2*h) for i in range(3)], 1); n = S3.normal(q); g = np.nan_to_num(g); g -= (g*n).sum(1, keepdims=True)*n
        g[q[:, 1] < 1e-7, 1] = 0; gg = np.maximum((g*g).sum(1), .02); v = v.copy(); v[s] = q-(d[s]/gg)[:, None]*g; d[s] = 0; frozen[s] = True
    a, b = d[e[:, 0]], d[e[:, 1]]; x = a*b < 0; tt = np.where(x, a/np.where(x, a-b, 1), .5)[:, None]; pos = v[e[:, 0]]*(1-tt)+v[e[:, 1]]*tt
    n0 = len(v); v, t = split(v, t, x, pos); v[n0:] = S3.project(v[n0:], 2); return v, t, np.r_[frozen, np.ones(len(v)-n0, bool)]

def body(h=.022, names=None):
    v, t = S3.base_mesh(h); v = S3.project(v); t = flip(v, t, 3); cs = [C[k] if isinstance(k, str) else k for k in (names or C)]
    v, t = refine(v, t, cs); fr = np.zeros(len(v), bool)
    for c in cs:
        for o in c.off: v, t, fr = cut(v, t, c, o, fr)
    ar = np.linalg.norm(np.cross(v[t[:, 1]]-v[t[:, 0]], v[t[:, 2]]-v[t[:, 0]]), axis=1); t = t[ar > 1e-11]
    return v, t

def classify(p):
    """Group and surface for every triangle centroid."""
    g = np.full(len(p), 'body', dtype='<U10'); r = np.full(len(p), 'teal', dtype='<U10'); I = lambda k, o=0: C[k].inside(p, o)
    r[I('cream')] = 'cream'
    r[C['frameA'].band(p, .0042) & (p[:, 0] < sx(941))] = 'bright'; r[C['frameB'].band(p, .0040) & (p[:, 0] > sx(907))] = 'bright'; r[C['frameC'].band(p, .0036)] = 'bright'
    rt = I('railtrim', .017) & (p[:, 0] > tx(525)) & (p[:, 0] < tx(1088)); r[rt] = 'copper'
    r[I('dlo', .003)] = 'gap'; r[I('dlo')] = 'copper'; gl = I('glass'); r[gl] = 'sideglass'
    b1, b2, c1, c2 = (np.nan_to_num(C[k](p), nan=0) for k in ('pillB1', 'pillB2', 'pillC1', 'pillC2'))
    r[gl & (b1 > 0) & (b2 < 0)] = 'pillar'; r[gl & (c1 > 0) & (c2 < 0)] = 'pillar'
    for k in ('F', 'R'):
        q = I('door'+k); r[q & ~I('door'+k, -.0032)] = 'gap'; g[q] = 'door'+k
        q = I('hand'+k); r[q] = 'hgap'; r[I('hand'+k, -.0045)] = 'handle'
    r[I('vent')] = 'bright'; r[I('ventin')] = 'ventin'
    s = C['sill'].band(p, .0036) & (p[:, 0] > sx(424)) & (g == 'body'); r[s] = 'bright'
    rf = I('roof', .0035) & (p[:, 2] > .93); r[rf] = 'gap'; q = I('roof'); r[q] = 'roofglass'; h1, h2 = (np.nan_to_num(C[k](p), nan=9.) for k in ('header', 'tailhead'))
    fwd = q & (p[:, 0] < sx(700)) & (np.nan_to_num(C['header'](p), nan=9.*np.sign(1)) > 0); 
    xh = np.interp(p[:, 1], *np.array(C['header'].pts)[::-1][:, ::-1].T[[0, 1]]) if False else None
    r[q & side_of(C['header'], p, -1)] = 'windshield'; r[q & side_of(C['tailhead'], p, 1)] = 'backlight'
    for k in ('header', 'tailhead'): r[q & C[k].band(p, .002)] = 'gap'
    r[I('sunroof', .003)] = 'gap'; r[I('sunroof')] = 'sunroof'
    hd = I('hood', .0035) & ~rf; r[hd] = 'gap'; q = I('hood'); r[q] = 'teal'; g[q] = 'hood'
    bt = C['boot'].inside(p, .0035) & ~rf; keep = r.copy(); r[bt] = 'gap'; q = C['boot'].inside(p); r[q] = keep[q]; g[q] = 'boot'
    r[I('lampF')] = 'black'; r[I('lensF')] = 'drl'; r[I('lensF', -.0065)] = 'lensF'
    r[I('intake')] = 'black'; r[I('intake', -.008)] = 'intake'; r[I('slot')] = 'slot'; r[I('tow')] = 'gap'; r[I('tow', -.0025)] = 'teal'
    lp = I('lampR'); r[lp] = 'black'; r[I('lampR', -.008)] = 'lensR'
    gp = r == 'gap'; q = I('barR') & ~lp; r[q & ~gp] = 'black'; q = I('barR', -.004) & ~lp; r[q & ~gp] = 'bar'
    r[I('plate', .003)] = 'bright'; r[I('plate')] = 'plate'; r[C['waist'].band(p, .003) & (p[:, 1] > .84) & (p[:, 0] > 2.05) & (p[:, 0] < sx(1240))] = 'bright'
    r[I('strip')] = 'copper'; r[I('fins')] = 'fins'; q = C['skirt'].band(p, .0034) & (p[:, 0] > 2.15) & (p[:, 2] > .335); r[q] = 'copper'
    r[I('outlet')] = 'bright'; r[I('outlet', -.007)] = 'outlet'
    r[C['belly'].inside(p)] = 'under'; r[C['well'].inside(p)] = 'drop'
    return g, r
def side_of(line, p, sgn):
    """Which side of a plan curve x = f(y)."""
    q = line.pts[np.argsort(line.pts[:, 1])]; x = np.interp(p[:, 1], q[:, 1], q[:, 0]); return (p[:, 0]-x)*sgn > 0

def sub(v, t, n=None):
    u, i = np.unique(t, return_inverse=True); return (v[u], i.reshape(-1, 3)) if n is None else (v[u], n[u], i.reshape(-1, 3))
def boundary(t):
    d = t[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2); k = np.sort(d, 1); kk = k[:, 0].astype(np.int64)*(1 << 32)+k[:, 1]; _, i, c = np.unique(kk, return_index=True, return_counts=True); return d[i[c == 1]]
def skirt(v, n, t, depth, skip_sym=True, within=None):
    """Returned edge: boundary extruded inwards along the normal. `within` limits it to the rim of a larger panel."""
    e = boundary(t)
    if within is not None:
        key = lambda q: np.sort(q, 1)[:, 0].astype(np.int64)*(1 << 32)+np.sort(q, 1)[:, 1]; e = e[np.isin(key(e), key(boundary(within)))]
    if len(e) == 0: return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3), int)
    if skip_sym: e = e[~((v[e[:, 0], 1] < 1e-6) & (v[e[:, 1], 1] < 1e-6))]
    a, b = e.T; m = len(e); d = v[b]-v[a]; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-12); o = np.cross(d, .5*(n[a]+n[b])); o /= np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-12)
    acc = np.zeros_like(v); np.add.at(acc, a, o); np.add.at(acc, b, o); acc /= np.maximum(np.linalg.norm(acc, axis=1, keepdims=True), 1e-12)
    so = np.where(((acc[a]*o).sum(1) > .75)[:, None], acc[a], o), np.where(((acc[b]*o).sum(1) > .75)[:, None], acc[b], o)
    V = np.vstack([v[a], v[b], v[b]-n[b]*depth, v[a]-n[a]*depth]); N = np.vstack([so[0], so[1], so[1], so[0]]); i = np.arange(m)
    return V, N, np.vstack([np.stack([i, i+3*m, i+2*m], 1), np.stack([i, i+2*m, i+m], 1)])
def merge(*ms):
    V, N, T, k = [], [], [], 0
    for v, n, t in ms: V.append(v); N.append(n); T.append(np.asarray(t)+k); k += len(v)
    return np.vstack(V), np.vstack(N), np.vstack(T)
