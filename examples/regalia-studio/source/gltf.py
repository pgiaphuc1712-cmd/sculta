"""Small dependency-free GLB writer (Z-up model space -> glTF Y-up)."""
import json, struct
import numpy as np
def yup(a): a = np.asarray(a, np.float64); return np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1)
class GLB:
    def __init__(s): s.tex = []; s.img = []; s.uvmap = {}; s.b = bytearray(); s.views = []; s.acc = []; s.meshes = []; s.nodes = []; s.mats = []; s.anims = []; s.mi = {}
    def _view(s, d, target=None):
        while len(s.b) % 4: s.b.append(0)
        v = dict(buffer=0, byteOffset=len(s.b), byteLength=len(d)); s.b += d
        if target: v['target'] = target
        s.views.append(v); return len(s.views)-1
    def _acc(s, a, ct, ty, target=None, mm=False):
        d = dict(bufferView=s._view(a.tobytes(), target), componentType=ct, count=len(a), type=ty)
        if mm: d['min'] = np.atleast_1d(a.min(0)).tolist(); d['max'] = np.atleast_1d(a.max(0)).tolist()
        s.acc.append(d); return len(s.acc)-1
    def material(s, name, **k): s.mi[name] = len(s.mats); s.mats.append(dict(name=name, **k)); return s.mi[name]
    def texture(s, data, mime):
        s.img.append(dict(bufferView=s._view(data), mimeType=mime)); s.tex.append(dict(source=len(s.img)-1, sampler=0)); return len(s.tex)-1
    def mesh(s, name, v, n, t, mat, uv=None):
        if uv is None and mat in s.uvmap: uv = s.uvmap[mat](v)
        v32 = yup(v).astype('<f4'); n = yup(n); ln = np.linalg.norm(n, axis=1); n[ln < 1e-6] = (0., 1., 0.); n = (n/np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)).astype('<f4')
        t = np.asarray(t); it = ('<u2', 5123) if len(v32) < 65535 else ('<u4', 5125)
        p = dict(attributes=dict(POSITION=s._acc(v32, 5126, 'VEC3', 34962, True), NORMAL=s._acc(n, 5126, 'VEC3', 34962)),
                 indices=s._acc(t.reshape(-1).astype(it[0]), it[1], 'SCALAR', 34963), material=s.mi[mat])
        if uv is not None: p['attributes']['TEXCOORD_0'] = s._acc(np.asarray(uv, '<f4'), 5126, 'VEC2', 34962)
        s.meshes.append(dict(name=name, primitives=[p])); return len(s.meshes)-1
    def node(s, name, mesh=None, t=None, parent=None, scale=None, rot=None):
        d = dict(name=name)
        if mesh is not None: d['mesh'] = mesh
        if t is not None: d['translation'] = [float(c) for c in yup(np.array(t))]
        if scale is not None: d['scale'] = scale
        if rot is not None: d['rotation'] = [float(c) for c in rot]
        s.nodes.append(d); i = len(s.nodes)-1
        if parent is not None: s.nodes[parent].setdefault('children', []).append(i)
        return i
    def animate(s, name, tracks, times):
        ti = s._acc(np.asarray(times, '<f4'), 5126, 'SCALAR', None, True); ch, sm = [], []
        for node, pth, vals in tracks:
            vals = np.asarray(vals, '<f4'); ch.append(dict(sampler=len(sm), target=dict(node=node, path=pth)))
            sm.append(dict(input=ti, output=s._acc(vals, 5126, 'VEC4' if pth == 'rotation' else 'VEC3'), interpolation='LINEAR'))
        s.anims.append(dict(name=name, channels=ch, samplers=sm))
    def save(s, path, extras=None):
        kids = {c for n in s.nodes for c in n.get('children', [])}
        used = sorted({e for m in s.mats for e in m.get('extensions', {})})
        j = dict(asset=dict(version='2.0', generator='regalia-studio build.py', **({'extras': extras} if extras else {})), scene=0,
                 scenes=[dict(name='Regalia', nodes=[i for i in range(len(s.nodes)) if i not in kids])], nodes=s.nodes, meshes=s.meshes,
                 materials=s.mats, accessors=s.acc, bufferViews=s.views, buffers=[dict(byteLength=len(s.b))])
        if used: j['extensionsUsed'] = used
        if s.tex: j.update(textures=s.tex, images=s.img, samplers=[dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)])
        if s.anims: j['animations'] = s.anims
        while len(s.b) % 4: s.b.append(0)
        j['buffers'][0]['byteLength'] = len(s.b)
        m = json.dumps(j, separators=(',', ':')).encode(); m += b' '*(-len(m) % 4)
        open(path, 'wb').write(struct.pack('<4sIII4s', b'glTF', 2, 28+len(m)+len(s.b), len(m), b'JSON')+m+struct.pack('<I4s', len(s.b), b'BIN\0')+s.b)
