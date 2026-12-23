"""The Regalia body as one implicit surface built from the traced curves."""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, spline_filter
from scipy.interpolate import PchipInterpolator as Pchip
from curves import *

H = .005                                   # field sampling
X0, X1, Y1, Z0, Z1 = -2.76, 2.90, 1.16, .04, 1.66
gx = np.arange(X0, X1, H); gy = np.arange(-.30, Y1, H); gz = np.arange(Z0, Z1, H)

def smooth(f, sig): return gaussian_filter(f, [s/H for s in sig], mode='nearest')
def ss(a, b, x): t = np.clip((x-a)/(b-a), 0, 1); return t*t*t*(t*(t*6-15)+10)

class Field:
    """Bicubic lookup on a regular 2-D grid."""
    def __init__(s, a, u, v): s.c = spline_filter(a, 3); s.u0, s.v0 = u[0], v[0]
    def __call__(s, u, v):
        return map_coordinates(s.c, [(np.ravel(u)-s.u0)/H, (np.ravel(v)-s.v0)/H], order=3, prefilter=False, mode='nearest').reshape(np.shape(u))

hood_crease = interp(tx([200,300,400,483,520]), ty([306.5,270,238.5,215.5,203]))
door_line = interp(sx([400,430,452,480,600,850,900,940,960,985]), sz([431,412,400,395.5,390,388.5,391.5,403,415,424]))
blade_line = interp(sx([436,500,700,948]), sz([491.5,490,486.5,478]))
def side_field():
    """Half width W(x, z): a loft through characteristic lines, station by station."""
    st = np.array([-2.7,-2.15,WHEEL_X[0],-1.1,-.75,0,.8,1.25,WHEEL_X[1],2.05,2.4,2.8])
    rows = [  # z , half-width at each station
     (.10, [.86,.88,.90,.880,.870,.870,.870,.885,.90,.89,.87,.86]),
     (.17, [.90,.92,.945,.915,.905,.905,.905,.925,.945,.925,.90,.89]),
     (.25, [.94,.955,.975,.945,.938,.938,.938,.955,.975,.950,.925,.91]),
     (.32, [.965,.980,.993,.968,.965,.965,.965,.975,.993,.970,.945,.93]),
     (.42, [.99,1.000,1.006,.975,.965,.963,.965,.985,1.006,.988,.965,.95]),
     (.58, [1.01,1.012,1.015,.990,.977,.975,.978,1.000,1.015,1.004,.985,.97]),
     (.72, [1.013,1.015,1.018,1.001,.990,.988,.991,1.008,1.018,1.009,.99,.975]),
     (.82, [1.005,1.008,1.014,1.001,.991,.989,.991,1.003,1.012,1.000,.975,.96]),
    ]
    yy = np.array([interp(st, r[1])(gx) for r in rows]); zz = np.repeat(np.array([[r[0]] for r in rows]), len(gx), 1)
    shz = np.clip(shoulder_z(gx), .925, 1.1); shy = white_y(gx)
    mid_z = .5*(.82+shz) ; mid_y = .5*(yy[-1]+shy)+.018
    belt = interp([-3,.55,1.0,1.4,1.8,2.2,2.7], [.848,.848,.842,.822,.775,.725,.68])(gx)
    top = interp([-3,.55,1.0,1.4,1.8,2.2,2.7], [.652,.652,.648,.632,.590,.54,.50])(gx)
    Z = np.vstack([zz, mid_z, shz, np.full_like(gx, 1.045)+(shz-.97)*.55, np.full_like(gx, 1.24), np.full_like(gx, 1.423), np.full_like(gx, 1.50), np.full_like(gx, 1.60), np.full_like(gx, 1.70)])
    Y = np.vstack([yy, mid_y, shy, belt, belt*.5+top*.5+.006, top, top-.062, top-.185, top-.36])
    W = np.empty((len(gx), len(gz)))
    for i in range(len(gx)): W[i] = Pchip(Z[:, i], Y[:, i], extrapolate=True)(gz)
    W = smooth(W, (.045, .014))
    X, Zg = np.meshgrid(gx, gz, indexing='ij')
    # wheel-arch lips stand 7 mm proud, with a crease on their outer edge
    for cx in WHEEL_X:
        r = np.hypot(X-cx, Zg-WHEEL_Z); W += .008*(1-ss(ARCH_R+.02, ARCH_R+.050, r))*(ss(.15,.30,Zg))
    # long soft body line (side sheet 405,425 -> 978,421): surface folds in slightly beneath it
    lz = door_line(gx)[:, None]
    fade = (ss(sx(395),sx(470),X)*(1-ss(sx(900),sx(985),X)))
    d = Zg-lz; W += fade*.0060*(ss(-.020,.008,d)*(1-ss(.0,.17,d)))
    # sculpted blade low on the doors (440,490 -> 948,478)
    bz = blade_line(gx)[:, None]
    f2 = ss(sx(438),sx(540),X)*(1-ss(sx(860),sx(950),X)); d = Zg-bz
    W += f2*(-.011*ss(-.011,.009,d)*(1-ss(.016,.16,d)))
    return W

def low_field():
    """Bonnet and deck: height over plan."""
    X, Y = np.meshgrid(gx, gy, indexing='ij'); a = np.abs(Y)
    t = 1-ss(-2.05, -1.15, X); sweep = nose_plan(np.minimum(a, 1.05))*1.03
    zh = hood_z(X-sweep*t); ysh = white_y(gx)[:, None]
    zsh = shoulder_z(gx)[:, None]; base = hood_z(gx[:, None]-nose_plan(ysh)*1.03*(1-ss(-2.05,-1.15,gx[:, None])))
    p = interp([-2.6,-2.0,-1.4,-1.0],[2.2,2.4,3.4,4.4])(gx)[:, None]
    kf = np.clip(base-zsh, .010, .2); kf = gaussian_filter(kf, [.07/H, 0])
    zh = zh-kf*(a/ysh)**p
    tr = ss(1.6, 2.3, X); sw = tail_plan(np.minimum(a, 1.05))
    zd = deck_z(X+sw*.55*tr); based = deck_z(gx[:, None]+tail_plan(ysh)*.55*tr)
    kd = gaussian_filter(np.clip(based-zsh, .06, .2), [.06/H, 0])
    zd = zd-kd*(a/ysh)**3.3
    m = ss(-.6, .9, X); Z = zh*(1-m)+zd*m
    Z = smooth(Z, (.018, .018))
    # bonnet creases: plan (205,305) -> (483,215); the centre section sits 9 mm proud of the wings
    ly = hood_crease(gx)[:, None]
    f = ss(-2.42,-1.9,X)*(1-ss(-1.02,-.85,X)); Z += f*.010*(1-ss(-.034,.024,a-ly))*ss(-.50,-.02,a-ly)
    # deck ducktail
    return Z

def canopy_field():
    X, Y = np.meshgrid(gx, gy, indexing='ij'); a = np.abs(Y)
    sig = interp([-1.3,-1.05,-.35,.1,.9,1.40,2.0,2.4], [.17,.165,.095,.03,0,-.07,-.165,-.19])(gx)[:, None]
    q = np.minimum(a, 1.0)/.7; q = q*q
    Z = canopy_z(X-sig*q); yi = roof_in_y(gx)[:, None]
    zi = canopy_in_z(gx)[:, None]; base = canopy_z(gx[:, None]-sig*(yi/.7)**2)
    k = np.clip(base-zi, .0, .2); k = gaussian_filter(k, [.06/H, 0])
    Z = Z-k*(a/yi)**2.6
    return smooth(Z, (.016, .016))

def end_fields():
    Y, Z = np.meshgrid(gy, gz, indexing='ij'); a = np.minimum(np.abs(Y), 1.05)
    o = interp([.10,.25,.35,.45,.607,.78,.95,1.1], [-.012,-.012,.015,.036,.068,.108,.165,.22])(Z)
    q = np.minimum(a/.88, 1.12)**2
    N = nose_plan(a)+nose_x(Z)*(1-.0*q)+o*q
    pr = (1-ss(.33,.40,a+.35*np.maximum(.80-Z,0)))*ss(.715,.745,Z)*(1-ss(.875,.900,Z))
    o2 = interp([.1,.45,.66,.80,.95,1.1], [0,.0,.012,.035,.06,.09])(Z)
    R = -tail_plan(a)+tail_x(Z)-o2*q-.020*pr
    return smooth(N, (.018, .016)), smooth(R, (.010, .009))

def crease_tail(z): return z

W_ = side_field(); L_ = low_field(); C_ = canopy_field(); N_, R_ = end_fields()
B_ = smooth(np.repeat(belly_z(gx)[:, None], 4, 1), (.02, 0))[:, 0]
W, L, C, N, R = Field(W_, gx, gz), Field(L_, gx, gy), Field(C_, gx, gy), Field(N_, gy, gz), Field(R_, gy, gz)
def scale(a, u, v): g = np.gradient(a, H); return Field(1/np.sqrt(1+g[0]**2+g[1]**2), u, v)
Ws, Ls, Cs, Ns, Rs = scale(W_, gx, gz), scale(L_, gx, gy), scale(C_, gx, gy), scale(N_, gy, gz), scale(R_, gy, gz)

def smax(a, b, k):
    h = np.maximum(k-np.abs(a-b), 0)/k; return np.maximum(a, b)+h*h*h*k/6
def smin(a, b, k): return -smax(-a, -b, k)

def parts(x, y, z):
    a = np.abs(y)
    top = smin((z-L(x, a))*Ls(x, a), (z-C(x, a))*Cs(x, a), .02+.20*ss(.40, .72, a)*ss(1.1, 1.8, x))
    side = (a-W(x, z))*Ws(x, z)
    nose = (N(a, z)-x)*Ns(a, z); tail = (x-R(a, z))*Rs(a, z)
    bot = np.interp(x, gx, B_)-z
    return top, side, nose, tail, bot

def F(x, y, z):
    top, side, nose, tail, bot = parts(x, y, z)
    cab = ss(1.05, 1.15, z)
    f = smax(top, side, .050+.022*cab+.05*ss(1.7,2.3,x)*(1-cab))
    f = smax(f, nose, .060); f = smax(f, tail, .036+.03*ss(.80,.60,z))
    return smax(f, bot, .05)

def grad(p, e=.0012):
    x, y, z = p.T
    g = np.stack([F(x+e, y, z)-F(x-e, y, z), F(x, y+e, z)-F(x, y-e, z), F(x, y, z+e)-F(x, y, z-e)], 1)/(2*e)
    return g
def normal(p):
    # blended over ~5 mm so highlights stay clean
    g = grad(p, .003); return g/np.linalg.norm(g, axis=1, keepdims=True)
def project(p, it=4, lim=.03, keep_y0=True):
    p = p.copy(); z0 = p[:, 1] < 1e-7
    for _ in range(it):
        g = grad(p); 
        if keep_y0: g[z0, 1] = 0
        f = F(*p.T); step = (f/np.maximum((g*g).sum(1), .05))[:, None]*g
        l = np.linalg.norm(step, axis=1, keepdims=True); p -= step*np.minimum(1, lim/np.maximum(l, 1e-12))
    return p

def cast(o, d, t0, t1, n=240):
    """First crossing F=0 from outside along rays o + t d, vectorised."""
    o = np.atleast_2d(o); d = np.asarray(d, float); ts = np.linspace(t0, t1, n)
    f = np.stack([F(*(o+t*d).T) for t in ts], 1); neg = f < 0; hit = neg.any(1); i = np.maximum(neg.argmax(1), 1)
    a, b = ts[i-1].copy(), ts[i].copy()
    for _ in range(26):
        m = .5*(a+b); fm = F(*(o+m[:, None]*d).T); b = np.where(fm < 0, m, b); a = np.where(fm < 0, a, m)
    p = o+(.5*(a+b))[:, None]*d; p[~hit] = np.nan
    return p

def base_mesh(h=.018):
    from skimage.measure import marching_cubes
    x = np.arange(-2.72, 2.86, h); y = np.arange(0, 1.13, h); z = np.arange(.08, 1.62, h)
    P = np.stack(np.meshgrid(x, y, z, indexing='ij'), -1).reshape(-1, 3)
    f = np.concatenate([F(*P[i:i+2_000_000].T) for i in range(0, len(P), 2_000_000)]).reshape(len(x), len(y), len(z))
    v, t, _, _ = marching_cubes(f, 0, method='lewiner'); v = v*h+[x[0], 0, z[0]]
    v[v[:, 1] < 1e-6, 1] = 0
    return v, t
