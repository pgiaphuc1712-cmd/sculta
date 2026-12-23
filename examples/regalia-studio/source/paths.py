"""Airflow routes for the Regalia L-08 viewer (illustrative, not CFD).

Method mirrors Lumen-C05-II: for each family and side, 51 candidate routes are
authored from the car's own landmarks, every segment is ray-cast against the
body shell of Regalia.glb, blocked candidates are discarded, and three spread
survivors (.12 / .55 / .94) are kept. The grille face and the fender vents are
real apertures in the design, so shell triangles inside those openings are
excluded from the blocker set.

Families (viewer colours): 0 Grille, 1 Extractors, 2 Sides, 3 Floor.
Coordinates are model space (x rearward+, y right+, z up+, metres).
Usage: python3 paths.py [Regalia.glb]   (default: ./Regalia.glb, then ../source)
"""
import json, struct, sys
import numpy as np
from pathlib import Path

src = sys.argv[1] if len(sys.argv) > 1 else next((p for p in (Path('Regalia.glb'), Path(__file__).parent / 'Regalia.glb') if p.exists()), 'Regalia.glb')
d = Path(src).read_bytes()
ln = struct.unpack('<I', d[12:16])[0]; J = json.loads(d[20:20 + ln])
off = 20 + ln; blen = struct.unpack('<I', d[off:off + 4])[0]; buf = d[off + 8:off + 8 + blen]

def acc(i):
    a = J['accessors'][i]; v = J['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    return np.frombuffer(buf, dt, count=a['count'] * n, offset=v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n)

def quat_m(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])

nodes = J['nodes']; parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []): parent[c] = i

def local(i):
    n = nodes[i]; M = np.eye(4)
    M[:3, :3] = quat_m(n.get('rotation', [0, 0, 0, 1])) @ np.diag(n.get('scale', [1, 1, 1]))
    M[:3, 3] = n.get('translation', [0, 0, 0]); return M

def world(i):
    M = local(i)
    while i in parent: i = parent[i]; M = local(i) @ M
    return M

# ---- collect body-shell triangles in model coords (x, -z_gltf, y_gltf)
TRIS = []
for i, n in enumerate(nodes):
    if 'mesh' not in n: continue
    nm = n.get('name', '')
    mn = J['meshes'][n['mesh']].get('name', nm)
    if not mn.startswith(('Skin_', 'Trim_', 'Glass_', 'Lamp_')): continue
    M = world(i)
    for prim in J['meshes'][n['mesh']]['primitives']:
        P = acc(prim['attributes']['POSITION']).astype(float)
        Pw = (M[:3, :3] @ P.T).T + M[:3, 3]
        Pm = np.stack([Pw[:, 0], -Pw[:, 2], Pw[:, 1]], 1)
        T = acc(prim['indices']).ravel().reshape(-1, 3)
        TRIS.append(Pm[T])
TRI = np.vstack(TRIS) if TRIS else np.zeros((0, 3, 3))
cen = TRI.mean(1)
grille = (cen[:, 0] < -2.40) & (cen[:, 2] > .22) & (cen[:, 2] < .68) & (np.abs(cen[:, 1]) < .60)
vent = (cen[:, 0] > -1.50) & (cen[:, 0] < -0.90) & (cen[:, 2] > .68) & (cen[:, 2] < 1.00) & (np.abs(cen[:, 1]) > .50)
TRI = TRI[~(grille | vent)]
print(f'{src}: {len(TRI)} blocker triangles')

def mt_hit(a, b, T):
    """True if segment a->b crosses any triangle in T (both sides)."""
    if len(T) == 0: return False
    d = b - a; e1 = T[:, 1] - T[:, 0]; e2 = T[:, 2] - T[:, 0]
    p = np.cross(np.broadcast_to(d, e1.shape), e2); det = np.einsum('ij,ij->i', e1, p)
    ok = np.abs(det) > 1e-12
    if not ok.any(): return False
    inv = np.where(ok, 1.0 / np.where(ok, det, 1.0), 0.0); s = a - T[:, 0]
    u = np.einsum('ij,ij->i', s, p) * inv
    q = np.cross(s, e1); v = np.einsum('j,ij->i', d, q) * inv
    t = np.einsum('ij,ij->i', e2, q) * inv
    return bool((ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9) & (t > .015) & (t < .985)).any())

tmin, tmax = TRI.min(0), TRI.max(0)
def blocked(pts):
    for a, b in zip(pts, pts[1:]):
        a, b = np.array(a, float), np.array(b, float)
        lo, hi = np.minimum(a, b) - .02, np.maximum(a, b) + .02
        m = np.all(tmin <= hi, 1) & np.all(tmax >= lo, 1) if False else None
        cand = TRI[np.all(TRI.min(1) <= hi, 1) & np.all(TRI.max(1) >= lo, 1)]
        if mt_hit(a, b, cand): return True
    return False

import os
KINDS = [int(c) for c in os.environ.get('KINDS', '0123')]
paths = []
for s in (1, -1):
    for k in KINDS:
        ok = []
        for i in range(51):
            u = i / 50
            if k == 0:   # Grille: nose intake into the radiator face
                y = .14 + .34 * u; z = .34 + .20 * ((i % 9) / 8)
                pts = [(-3.4, s * y, z), (-2.62, s * y, z), (-2.52, s * y, z + .01), (-2.43, s * y * .92, z + .03)]
            elif k == 1:  # Extractors: radiator up and out over the bonnet / fender vent
                y = .30 + .30 * u
                pts = [(-2.36, s * .26, .46), (-2.30, s * .30, .60), (-2.14, s * .40, .73), (-1.88, s * .56, .84),
                       (-1.50, s * y, .92), (-1.16, s * y, .97), (-0.85, s * (y + .05), 1.01), (-0.30, s * (y + .08), 1.18)]
            elif k == 2:  # Sides: front arch lip along the flank to the diffuser
                z = .32 + .42 * u; y = 1.055 + .035 * ((i % 3) / 2)
                pts = [(-3.3, s * (y + .05), z), (-2.3, s * y, z * .9 + .06), (-1.9, s * (y - .01), .80),
                       (-1.35, s * y, .90), (0.0, s * (y + .02), .92), (1.3, s * (y + .03), .90), (2.1, s * y, .72), (2.62, s * (y - .03), .46)]
            else:         # Floor: underfloor straight to the diffuser exit
                y = .10 + .38 * u; dz = .030 * ((i % 5) / 4)
                pts = [(-3.4, s * y, .055 + dz), (-2.4, s * y, .065 + dz), (-1.2, s * y, .075 + dz),
                       (0.4, s * y, .085 + dz), (1.7, s * y, .105 + dz), (2.35, s * y, .16 + dz), (3.0, s * y, .32 + dz)]
            if not blocked(pts): ok.append(pts)
        print(f'side {s:+d} kind {k}: {len(ok)}/51 clear')
        paths.extend([[k, [[round(c, 3) for c in p] for p in ok[int((len(ok) - 1) * t)]]] for t in (.12, .55, .94)] if ok else [])

if KINDS == [0, 1, 2, 3]:
    Path('paths.json').write_text(json.dumps(paths))
else:
    old = [r for r in json.loads(Path('paths.json').read_text()) if r[0] not in KINDS]
    Path('paths.json').write_text(json.dumps(old + paths))
print('paths.json:', len(paths), 'new routes')
