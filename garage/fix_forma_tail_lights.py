#!/usr/bin/env python3
"""Redesign Forma P-16 II rear lights directly in the GLB (Issue 06 fix).

The original tail (tail.py) had two thin 'Photon' light pipes per side, 36
small 'Prism vane' emitter fins and a 5x4 dotted 'Rain diode' grid between
the exhausts - a fussy dotted strip that reads ugly in rear views.

New design (same ruby-light-guide material, same nodes/animation):
  * one smooth continuous light blade per side behind the smoked Tail window
    lens, following the lens front-surface profile measured from the mesh,
    tapered at both ends;
  * the rain grid replaced by a slim 3-segment centre beacon;
  * all other emitter meshes collapsed to a point inside the impact box
    (invisible, nodes/animation untouched).

Also patches the same design into tail.py terms are handled separately in
the Source.zip refresh. Pure stdlib.
Run: python3 garage/fix_forma_tail_lights.py <in.glb> <out.glb>
"""
import json, struct, sys
from pathlib import Path

def parse_glb(data):
    assert data[:4] == b'glTF'
    ln, typ = struct.unpack('<I4s', data[12:20])
    assert typ == b'JSON'
    js = json.loads(data[20:20 + ln])
    off = 20 + ln
    ln2, typ2 = struct.unpack('<I4s', data[off:off + 8])
    assert typ2 == b'BIN\x00'
    return js, bytearray(data[off + 8:off + 8 + ln2])

def write_glb(js, binbuf, path):
    blob = json.dumps(js, separators=(',', ':')).encode()
    blob += b' ' * ((4 - len(blob) % 4) % 4)
    binbuf += b'\x00' * ((4 - len(binbuf) % 4) % 4)
    total = 12 + 8 + len(blob) + 8 + len(binbuf)
    out = struct.pack('<4sII', b'glTF', 2, total)
    out += struct.pack('<I4s', len(blob), b'JSON') + blob
    out += struct.pack('<I4s', len(binbuf), b'BIN\x00') + bytes(binbuf)
    Path(path).write_bytes(out)
    print('wrote', path, len(out))

def acc_data(js, binbuf, ai):
    a = js['accessors'][ai]
    bv = js['bufferViews'][a['bufferView']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    n = a['count']
    comps = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    fmt = {5126: 'f', 5123: 'H', 5125: 'I', 5121: 'B', 5122: 'h'}[a['componentType']]
    size = struct.calcsize(fmt)
    stride = bv.get('byteStride', comps * size)
    vals = []
    for i in range(n):
        vals.append(struct.unpack('<' + fmt * comps, binbuf[off + i * stride:off + i * stride + comps * size]))
    return vals

def mesh_of_node(js, name):
    for n in js['nodes']:
        if n.get('name') == name:
            return n['mesh']
    raise KeyError(name)

def add_accessor(js, binbuf, data_bytes, comp_type, atype, count, mn=None, mx=None):
    while len(binbuf) % 4:
        binbuf.append(0)
    bv_idx = len(js['bufferViews'])
    js['bufferViews'].append({'buffer': 0, 'byteOffset': len(binbuf), 'byteLength': len(data_bytes)})
    binbuf += data_bytes
    acc = {'bufferView': bv_idx, 'byteOffset': 0, 'componentType': comp_type, 'count': count, 'type': atype}
    if mn is not None:
        acc['min'] = mn; acc['max'] = mx
    js['accessors'].append(acc)
    return len(js['accessors']) - 1

def set_primitive_geometry(js, binbuf, mesh_idx, verts, tris):
    """verts: list[(x,y,z)] normals computed flat; tris: list[(a,b,c)] non-indexed soup expected."""
    flat_pos = []
    flat_nor = []
    idx = []
    import math
    for t in tris:
        p = [verts[i] for i in t]
        u = [p[1][k] - p[0][k] for k in range(3)]
        v = [p[2][k] - p[0][k] for k in range(3)]
        nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        L = math.sqrt(sum(c * c for c in nrm)) or 1.0
        nrm = [c / L for c in nrm]
        base = len(flat_pos)
        for q in p:
            flat_pos.append(q); flat_nor.append(tuple(nrm))
        idx += [base, base + 1, base + 2]
    pos_b = b''.join(struct.pack('<3f', *p) for p in flat_pos)
    nor_b = b''.join(struct.pack('<3f', *p) for p in flat_nor)
    idx_b = b''.join(struct.pack('<I', i) for i in idx)
    mn = [min(p[k] for p in flat_pos) for k in range(3)]
    mx = [max(p[k] for p in flat_pos) for k in range(3)]
    pa = add_accessor(js, binbuf, pos_b, 5126, 'VEC3', len(flat_pos), mn, mx)
    na = add_accessor(js, binbuf, nor_b, 5126, 'VEC3', len(flat_nor))
    ia = add_accessor(js, binbuf, idx_b, 5125, 'SCALAR', len(idx))
    for pr in js['meshes'][mesh_idx]['primitives']:
        pr['attributes']['POSITION'] = pa
        pr['attributes']['NORMAL'] = na
        pr['indices'] = ia

def collapse_mesh(js, binbuf, mesh_idx, point=(2.30, 0.30, 0.0)):
    for pr in js['meshes'][mesh_idx]['primitives']:
        ai = pr['attributes']['POSITION']
        a = js['accessors'][ai]
        bv = js['bufferViews'][a['bufferView']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        raw = struct.pack('<3f', *point)
        for i in range(a['count']):
            binbuf[off + i * 12:off + i * 12 + 12] = raw
        a['min'] = list(point); a['max'] = list(point)

def box_verts_tris(cx, cy, cz, sx, sy, sz):
    x0, x1 = cx - sx / 2, cx + sx / 2
    y0, y1 = cy - sy / 2, cy + sy / 2
    z0, z1 = cz - sz / 2, cz + sz / 2
    v = [(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
    f = [(0,1,2),(0,2,3),(5,4,7),(5,7,6),(4,0,3),(4,3,7),(1,5,6),(1,6,2),(3,2,6),(3,6,7),(4,5,1),(4,1,0)]
    return v, f

def main():
    inp, outp = sys.argv[1], sys.argv[2]
    js, binbuf = parse_glb(Path(inp).read_bytes())
    js['buffers'][0]['byteLength'] = len(binbuf)

    # --- measure Tail window lens front profile per side ---
    profiles = {}
    for side, node_name in [(1, 'Tail window'), (-1, 'Tail window.001')]:
        mi = mesh_of_node(js, node_name)
        pr = js['meshes'][mi]['primitives'][0]
        pts = acc_data(js, binbuf, pr['attributes']['POSITION'])
        bins = {}
        for (x, y, z) in pts:
            if side * z < 0.30:
                continue
            k = round(abs(z) / 0.02)
            b = bins.setdefault(k, {'xmax': -9, 'ymin': 9, 'ymax': -9})
            b['xmax'] = max(b['xmax'], x); b['ymin'] = min(b['ymin'], y); b['ymax'] = max(b['ymax'], y)
        prof = sorted((k * 0.02, v['xmax'], (v['ymin'] + v['ymax']) / 2) for k, v in bins.items())
        profiles[side] = prof
        print(node_name, 'profile samples:', [(round(z,2), round(x,3), round(y,3)) for z, x, y in prof[::6]])

    def prof_at(side, az):
        prof = profiles[side]
        if az <= prof[0][0]:
            return prof[0][1], prof[0][2]
        if az >= prof[-1][0]:
            return prof[-1][1], prof[-1][2]
        for i in range(len(prof) - 1):
            z0, x0, y0 = prof[i]; z1, x1, y1 = prof[i + 1]
            if z0 <= az <= z1:
                t = (az - z0) / max(z1 - z0, 1e-6)
                return x0 + t * (x1 - x0), y0 + t * (y1 - y0)
        return prof[-1][1], prof[-1][2]

    # --- build blade per side ---
    def blade(side):
        zs = [0.34 + 0.025 * i for i in range(26)]  # 0.34 .. 0.965
        ring = []
        for az in zs:
            xf, ym = prof_at(side, az)
            xf -= 0.004                      # sit just behind lens front surface
            # taper height at both ends
            taper = min(1.0, min(az - 0.34, 0.965 - az) / 0.07)
            hh = 0.006 + 0.015 * max(taper, 0.0)   # half-height 6..21 mm
            xb = xf - 0.020
            ring.append((xf, ym, hh, xb))
        verts, tris = [], []
        for i, az in enumerate(zs):
            xf, ym, hh, xb = ring[i]
            z = side * az
            verts += [(xf, ym + hh, z), (xf, ym - hh, z), (xb, ym - hh, z), (xb, ym + hh, z)]
        for i in range(len(zs) - 1):
            a, b = i * 4, (i + 1) * 4
            # front (+x), bottom, back, top quads (winding fixed by flat normals; DoubleSide in studio)
            tris += [(a, a + 1, b + 1), (a, b + 1, b)]
            tris += [(a + 1, a + 2, b + 3), (a + 1, b + 3, b + 2)]
            tris += [(a + 2, a + 3, b + 3), (a + 2, b + 3, b + 2)]
            tris += [(a + 3, a, b), (a + 3, b, b + 3)]
        # end caps
        tris += [(0, 3, 2), (0, 2, 1)]
        e = (len(zs) - 1) * 4
        tris += [(e, e + 1, e + 2), (e, e + 2, e + 3)]
        return verts, tris

    photon_names = {1: 'Photon', -1: 'Photon.002'}
    for side in (1, -1):
        verts, tris = blade(side)
        set_primitive_geometry(js, binbuf, mesh_of_node(js, photon_names[side]), verts, tris)
        print('blade set on', photon_names[side], 'verts', len(verts))

    # --- collapse old emitters ---
    collapsed = 0
    for n in js['nodes']:
        nm = n.get('name', '')
        if nm.startswith('Prism vane') or nm in ('Photon.001', 'Photon.003'):
            collapse_mesh(js, binbuf, n['mesh']); collapsed += 1
    print('collapsed prism/second-pipe meshes:', collapsed)

    # --- centre rain beacon: 3 stacked segments on centre-column diode meshes ---
    beacon_nodes = ['Rain diode.002', 'Rain diode.007', 'Rain diode.012']
    seg_y = [0.278, 0.306, 0.334]
    for nm, cy in zip(beacon_nodes, seg_y):
        v, f = box_verts_tris(2.425, cy, 0.0, 0.012, 0.022, 0.034)
        set_primitive_geometry(js, binbuf, mesh_of_node(js, nm), v, f)
    keep = set(beacon_nodes)
    collapsed2 = 0
    for n in js['nodes']:
        nm = n.get('name', '')
        if nm.startswith('Rain diode') and nm not in keep:
            collapse_mesh(js, binbuf, n['mesh']); collapsed2 += 1
    print('beacon meshes set:', len(beacon_nodes), 'other rain diodes collapsed:', collapsed2)

    js['buffers'][0]['byteLength'] = len(binbuf)
    write_glb(js, binbuf, outp)

if __name__ == '__main__':
    main()
