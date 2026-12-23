"""Small solid-modelling kit: every function returns (vertices, normals, triangles)."""
import numpy as np
from skimage.measure import marching_cubes
unit = lambda a: a/np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
def smax(a, b, k): h = np.maximum(k-np.abs(a-b), 0)/k; return np.maximum(a, b)+h*h*h*k/6
def smin(a, b, k): return -smax(-a, -b, k)
def rbox(p, c, h, r):
    q = np.abs(p-np.asarray(c, float))-(np.asarray(h, float)-r); return np.linalg.norm(np.maximum(q, 0), axis=1)+np.minimum(q.max(1), 0)-r
def capsule(p, a, b, r0, r1=None):
    a, b = np.asarray(a, float), np.asarray(b, float); d = b-a; t = np.clip(((p-a)@d)/(d@d), 0, 1); r1 = r0 if r1 is None else r1
    return np.linalg.norm(p-a-t[:, None]*d, axis=1)-(r0+(r1-r0)*t)
def tilt(p, c, deg):
    """Rotate about the lateral axis through c."""
    a = np.radians(deg); q = p-np.asarray(c, float); return np.stack([q[:, 0]*np.cos(a)+q[:, 2]*np.sin(a), q[:, 1], -q[:, 0]*np.sin(a)+q[:, 2]*np.cos(a)], 1)
def iso(f, lo, hi, h=.012, it=3, keep=1.):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float); ax = [np.arange(lo[i]-h*1.5, hi[i]+h*2.5, h) for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1); d = f(P.reshape(-1, 3)).reshape(P.shape[:3]); v, t, _, _ = marching_cubes(d, 0); v = v*h+[a[0] for a in ax]
    def g(q, e): return np.stack([f(q+e*np.eye(3)[i])-f(q-e*np.eye(3)[i]) for i in range(3)], 1)/(2*e)
    for _ in range(it): G = g(v, 5e-4); s = (f(v)/np.maximum((G*G).sum(1), .2))[:, None]*G; v = v-np.clip(s, -h, h)
    if keep < 1:
        import fast_simplification as fs; v, t = fs.simplify(v.astype('f4'), t.astype('i4'), 1-keep); v = v.astype(float); G = g(v, 5e-4); v = v-np.clip((f(v)/np.maximum((G*G).sum(1), .2))[:, None]*G, -h/3, h/3)
    n = unit(g(v, 1.5e-3)); fn = np.cross(v[t[:, 1]]-v[t[:, 0]], v[t[:, 2]]-v[t[:, 0]]); ar = np.linalg.norm(fn, axis=1); t = t[ar > 1e-10]
    fn = np.cross(v[t[:, 1]]-v[t[:, 0]], v[t[:, 2]]-v[t[:, 0]]); bad = (fn*n[t[:, 0]]).sum(1) < 0; t[bad] = t[bad][:, ::-1]; return v, n, t
def flat(quads):
    """Flat-shaded quads or triangles from an (m, 4, 3) array."""
    q = np.asarray(quads, float); m, k = q.shape[:2]; n = unit(np.cross(q[:, 1]-q[:, 0], q[:, 2]-q[:, 0])); i = np.arange(m)[:, None]*k
    t = [i+np.array([[0, 1, 2]])]+([i+np.array([[0, 2, 3]])] if k == 4 else []); return q.reshape(-1, 3), np.repeat(n, k, 0), np.vstack(t)
def box(c, h):
    c, h = np.asarray(c, float), np.asarray(h, float); s = np.array([[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]])*h+c
    return flat(s[np.array([[3,2,1,0],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[3,0,4,7]])])
def lathe(prof, n=96, smooth_deg=35):
    """Revolve (radius, y) about the y axis; profile corners sharper than smooth_deg stay crisp."""
    p = np.asarray(prof, float); d = unit(np.diff(p, axis=0)); a = np.linspace(0, 2*np.pi, n+1); out = []
    pn = np.stack([d[:, 1], -d[:, 0]], 1)                     # outward for a profile walked from -y to +y
    for i in range(len(p)-1):
        na = pn[i]+pn[i-1] if i and pn[i]@pn[i-1] > np.cos(np.radians(smooth_deg)) else pn[i]; nb = pn[i]+pn[i+1] if i+1 < len(pn) and pn[i]@pn[i+1] > np.cos(np.radians(smooth_deg)) else pn[i]
        V, N = [], []
        for q, m in ((p[i], na), (p[i+1], nb)): V.append(np.stack([q[0]*np.cos(a), np.full(n+1, q[1]), q[0]*np.sin(a)], 1)); N.append(np.stack([m[0]*np.cos(a), np.full(n+1, m[1]), m[0]*np.sin(a)], 1))
        k = np.arange(n); t = np.vstack([np.stack([k, k+n+1, k+n+2], 1), np.stack([k, k+n+2, k+1], 1)]); out.append((np.vstack(V), unit(np.vstack(N)), t))
    return orient(join(*out))
def orient(m):
    v, n, t = m; f = np.cross(v[t[:, 1]]-v[t[:, 0]], v[t[:, 2]]-v[t[:, 0]]); bad = (f*(n[t].sum(1))).sum(1) < 0; t = t.copy(); t[bad] = t[bad][:, ::-1]; return v, n, t
def join(*ms):
    V, N, T, k = [], [], [], 0
    for v, n, t in ms: V.append(v); N.append(n); T.append(np.asarray(t)+k); k += len(v)
    return np.vstack(V), np.vstack(N), np.vstack(T)
def rail(P, N, w, t=.002, off=0., side=None, cap=True, bev=0.):
    """Rectangular strip laid on a surface: half width w (scalar or per point), thickness t above offset off."""
    P, N = np.asarray(P, float), unit(np.asarray(N, float)); T = unit(np.gradient(P, axis=0)); B = unit(np.cross(N, T)) if side is None else unit(np.asarray(side, float)); w = np.broadcast_to(w, len(P))[:, None]
    a = P+N*off-B*w; b = P+N*off+B*w; c = b+N*t-B*np.minimum(bev, w*.8); d = a+N*t+B*np.minimum(bev, w*.8); k = np.arange(len(P)-1); out = []; f = unit(B*t+N*bev); f2 = unit(-B*t+N*bev)
    for u, v, n in ((d, c, N), (c, b, f), (a, d, f2), (b, a, -N)):
        m = len(P); out.append((np.vstack([u, v]), np.vstack([n, n]), np.vstack([np.stack([k, k+m, k+m+1], 1), np.stack([k, k+m+1, k+1], 1)])))
    if cap: out.append(flat([[a[0], b[0], c[0], d[0]], [d[-1], c[-1], b[-1], a[-1]]]))
    return orient(join(*out))
def tube(P, r, n=10):
    P = np.asarray(P, float); T = unit(np.gradient(P, axis=0)); u = unit(np.cross(T, [0, 0, 1.0])+1e-9); w = np.cross(T, u); a = np.linspace(0, 2*np.pi, n+1); r = np.broadcast_to(r, len(P))
    N = np.cos(a)[None, :, None]*u[:, None]+np.sin(a)[None, :, None]*w[:, None]; V = P[:, None]+N*r[:, None, None]; i, j = np.meshgrid(np.arange(len(P)-1), np.arange(n), indexing='ij'); k = (i*(n+1)+j).ravel()
    return orient((V.reshape(-1, 3), N.reshape(-1, 3), np.vstack([np.stack([k, k+1, k+n+2], 1), np.stack([k, k+n+2, k+n+1], 1)])))
def slab(poly, o, u, v, n, h, inset=0.):
    """Star-shaped outline poly (m,2) in frame (u, v) at o, raised h along n with an optional bevel."""
    p = np.asarray(poly, float); c = p.mean(0); f = lambda q, z: o+q[:, :1]*u+q[:, 1:]*v+z*n; a, b = f(p, 0), f(c+(p-c)*(1-inset), h); m = len(p); i = np.arange(m); j = (i+1) % m
    top = (np.vstack([b, f(c[None], h)]), np.repeat(n[None], m+1, 0), np.stack([i, j, np.full(m, m)], 1)); side = flat(np.stack([a[i], a[j], b[j], b[i]], 1))
    s = side[1]; ctr = side[0]-(o+c[0]*u+c[1]*v); 
    if (s*ctr).sum() < 0: side = (side[0], -s, side[2])
    return orient(join(top, side))
def move(m, d=(0, 0, 0), mirror=False):
    v, n, t = m
    if mirror: s = np.array([1, -1, 1]); return v*s+d, n*s, t[:, ::-1]
    return v+np.asarray(d, float), n, t
