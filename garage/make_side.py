#!/usr/bin/env python3
"""Generate a drawn side-elevation SVG (line profile + dimensions) from a GLB.

Body shell hull is traced from the model's vertices (robust percentile hull,
wheels excluded and drawn as circles with carved arch openings; glazing
traced as its own line). Front of car at left.
Writes examples/<car>/viewer/side_elevation.svg
"""
import json, struct, math
from pathlib import Path

def load(f):
    d = Path(f).read_bytes()
    ln = struct.unpack('<I', d[12:16])[0]
    g = json.loads(d[20:20+ln])
    off = 20+ln
    bln = struct.unpack('<I', d[off:off+4])[0]
    return g, d[off+8:off+8+bln]

def acc(g, buf, i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0); n = a['count']
    ct = {5126: 'f', 5123: 'H', 5125: 'I'}[a['componentType']]
    comp = {'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[a['type']]
    sz = struct.calcsize(ct)*comp
    stride = bv.get('byteStride', sz)
    fmt = '<' + ct*comp
    return [struct.unpack(fmt, buf[o+k*stride:o+k*stride+sz]) for k in range(n)]

WHEEL_TOKENS = ('Tyre_', 'Tire_', 'Rim_', 'RimB', 'Disc_', 'Hub_', 'Wheel', 'Bell_',
                'Caliper', 'Piston', 'Brake', 'Centre_Nut', 'Drive_Pins', 'Upright')
GLASS_TOKENS = ('Glass', 'Windshield', 'Windscreen')

def collect(g, buf, lon_axis, want_glass):
    pts = []
    for node in g['nodes']:
        if 'mesh' not in node:
            continue
        nm = node.get('name', '')
        if any(t in nm for t in WHEEL_TOKENS):
            continue
        mats = []
        for pr in g['meshes'][node['mesh']]['primitives']:
            mn = g['materials'][pr['material']].get('name', '') if 'material' in pr else ''
            mats.append(mn)
        is_glass = any(any(t in m for t in GLASS_TOKENS) for m in mats) or any(t in nm for t in GLASS_TOKENS)
        if is_glass != want_glass:
            continue
        for pr in g['meshes'][node['mesh']]['primitives']:
            for p in acc(g, buf, pr['attributes']['POSITION']):
                pts.append((p[lon_axis], p[1]))
    return pts

def pct(vals, q):
    vals = sorted(vals)
    return vals[min(len(vals)-1, max(0, int(q*len(vals))))]

def hull(pts, lo, hi, step=0.02):
    bins = {}
    for lon, y in pts:
        if lon < lo or lon > hi:
            continue
        bins.setdefault(int((lon-lo)/step), []).append(y)
    up, dn = [], []
    for k in sorted(bins):
        x = lo + (k+0.5)*step
        up.append((x, pct(bins[k], 0.92)))
        dn.append((x, pct(bins[k], 0.15)))
    def smooth(seq, w=6):
        return [(seq[i][0], sum(seq[j][1] for j in range(max(0, i-w), min(len(seq), i+w+1)))/(min(len(seq), i+w+1)-max(0, i-w))) for i in range(len(seq))]
    def median(seq, w=4):
        out = []
        for i in range(len(seq)):
            vals = sorted(seq[j][1] for j in range(max(0, i-w), min(len(seq), i+w+1)))
            out.append((seq[i][0], vals[len(vals)//2]))
        return out
    return smooth(median(up)), smooth(median(median(dn)))

def chaikin(seq, iters=3):
    for _ in range(iters):
        if len(seq) < 3:
            break
        out = [seq[0]]
        for i in range(len(seq)-1):
            a, b = seq[i], seq[i+1]
            out.append((a[0]*0.75+b[0]*0.25, a[1]*0.75+b[1]*0.25))
            out.append((a[0]*0.25+b[0]*0.75, a[1]*0.25+b[1]*0.75))
        out.append(seq[-1])
        seq = out
    return seq

def build(glb, out, lon_axis, front_sign, wheelbase_mm, length_mm, height_mm, axle_lon, tyre_r, wheel_y, base='#15404b', band='#ece5d3', accent='#b87333', glass_c='#9fb9c9'):
    g, buf = load(glb)
    body = collect(g, buf, lon_axis, False)
    glass = collect(g, buf, lon_axis, True)
    lons = [p[0] for p in body]
    lo, hi = min(lons), max(lons)
    H = max(p[1] for p in body)
    up, dn = hull(body, lo, hi)
    gup, gdn = hull(glass, lo, hi) if glass else ([], [])
    # carve wheel-arch openings into the lower hull
    arch_r = tyre_r*1.07
    dn2 = []
    for lon, y in dn:
        yy = y
        for c in axle_lon:
            d = abs(lon-c)
            if d < arch_r:
                import math
                yy = max(yy, wheel_y + math.sqrt(max(0.0, arch_r*arch_r-d*d))*0.97)
        dn2.append((lon, yy))
    dn = dn2
    # flat rocker between the axles: replace the wavy floor-pan trace with a
    # constant sill height (median of the span, clamped), floor elsewhere
    import statistics
    lo_ax, hi_ax = min(axle_lon), max(axle_lon)
    span = [y for lon, y in dn if lo_ax+arch_r < lon < hi_ax-arch_r]
    sill = min(0.22, max(0.15, statistics.median(span))) if span else 0.17
    def outside(lon):
        return all(abs(lon-c) > arch_r*1.12 for c in axle_lon)
    dn = [(lon, sill if (lo_ax < lon < hi_ax and outside(lon)) else (max(y, 0.145) if outside(lon) else y)) for lon, y in dn]
    # canvas geometry (true proportions, front at left)
    W, Hh = 1240, 480
    mL, mR, mT, mB = 36, 118, 34, 150
    scale = min((W-mL-mR)/(hi-lo), (Hh-mT-mB)/H)
    def X(lon): return mL + (hi-lon)*scale if front_sign > 0 else mL + (lon-lo)*scale
    def Y(y): return mT + (H-y)*scale
    ground_y = Y(0)
    def T(seq): return [(X(a), Y(b)) for a, b in seq]
    body_pts = chaikin(T(up)) + chaikin(T(list(reversed(dn))))
    body_d = 'M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in body_pts) + 'Z'
    up_c = chaikin(T(up)); dn_c = chaikin(T(dn))
    INK = '#11253a'
    parts = []
    parts.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {Hh}" style="width:100%;height:auto;display:block" role="img" aria-label="Side profile drawing">')
    parts.append(f'<defs><clipPath id="bod"><path d="{body_d}"/></clipPath></defs>')
    parts.append('<g stroke-linecap="round" stroke-linejoin="round">')
    midx = (X(lo)+X(hi))/2
    parts.append(f'<ellipse cx="{midx:.0f}" cy="{ground_y+7:.0f}" rx="{(hi-lo)*scale*0.47:.0f}" ry="9" fill="#11253a" opacity="0.12" stroke="none"/>')
    parts.append(f'<path d="{body_d}" fill="{base}" stroke="{INK}" stroke-width="2.6"/>')
    parts.append('<g clip-path="url(#bod)">')
    skirt = [(x, y) for x, y in dn_c] + [(x, y-0.17*scale) for x, y in reversed(dn_c)]
    parts.append('<path d="M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in skirt) + f'Z" fill="{band}"/>')
    n = min(len(up_c), len(dn_c))
    def frac(f): return [(up_c[i][0], up_c[i][1]-f*(up_c[i][1]-dn_c[i][1])) for i in range(n)]
    stripe = frac(0.30) + list(reversed(frac(0.20)))
    parts.append('<path d="M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in stripe) + f'Z" fill="{band}" opacity="0.85"/>')
    parts.append('</g>')
    if gup:
        gd_pts = chaikin(T(gup)) + chaikin(T(list(reversed(gdn))))
        gd = 'M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in gd_pts) + 'Z'
        parts.append(f'<path d="{gd}" fill="{glass_c}" stroke="{INK}" stroke-width="1.8"/>')
    for lon in axle_lon:
        cx, cy, r = X(lon), Y(wheel_y), tyre_r*scale
        parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.1f}" fill="#14161a" stroke="{INK}" stroke-width="2.2"/>')
        parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r*0.60:.1f}" fill="#33383f" stroke="#0d0f12" stroke-width="1.4"/>')
        for k in range(5):
            a = math.radians(90+k*72)
            x2 = cx+r*0.56*math.cos(a); y2 = cy-r*0.56*math.sin(a)
            parts.append(f'<line x1="{cx:.1f}" y1="{cy:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#d7dde3" stroke-width="3.4"/>')
        parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r*0.17:.1f}" fill="#20242a" stroke="#d7dde3" stroke-width="1.3"/>')
        ca = math.radians(35)
        parts.append(f'<circle cx="{cx+r*0.44*math.cos(ca):.1f}" cy="{cy-r*0.44*math.sin(ca):.1f}" r="{r*0.13:.1f}" fill="{accent}"/>')
    parts.append(f'<line x1="{mL-14}" y1="{ground_y+2:.1f}" x2="{W-mR+14}" y2="{ground_y+2:.1f}" stroke="#9db2c2" stroke-width="1.6"/>')
    parts.append('</g><g font-family="inherit" fill="#3d4e5e">')
    def dim_arrow(x1, x2, y, label):
        xl, xr = min(x1, x2), max(x1, x2)
        return (f'<line x1="{xl:.1f}" y1="{y-26}" x2="{xl:.1f}" y2="{y+10}" stroke="#8fa1b1" stroke-width="1.3"/>'
                f'<line x1="{xr:.1f}" y1="{y-26}" x2="{xr:.1f}" y2="{y+10}" stroke="#8fa1b1" stroke-width="1.3"/>'
                f'<line x1="{xl:.1f}" y1="{y}" x2="{xr:.1f}" y2="{y}" stroke="#8fa1b1" stroke-width="1.5"/>'
                f'<polygon points="{xl:.1f},{y} {xl+24:.1f},{y-6} {xl+24:.1f},{y+6}" fill="#8fa1b1"/>'
                f'<polygon points="{xr:.1f},{y} {xr-24:.1f},{y-6} {xr-24:.1f},{y+6}" fill="#8fa1b1"/>'
                f'<text x="{(xl+xr)/2:.1f}" y="{y-10}" font-size="27" text-anchor="middle">{label}</text>')
    parts.append(dim_arrow(X(axle_lon[0]), X(axle_lon[1]), ground_y+42, f'{wheelbase_mm:,} mm'))
    parts.append(dim_arrow(X(lo), X(hi), ground_y+96, f'{length_mm:,} mm'))
    parts.append('</g></svg>')
    Path(out).write_text(''.join(parts))
    print('wrote', out, Path(out).stat().st_size, 'bytes; H=%.3f scale=%.1f' % (H, scale))

build('examples/tidewater-63-studio/source/Tidewater-63.glb',
      'examples/tidewater-63-studio/viewer/side_elevation.svg',
      lon_axis=2, front_sign=1, wheelbase_mm=2790, length_mm=4639, height_mm=1302,
      axle_lon=[1.395, -1.395], tyre_r=.325, wheel_y=.325, base='#15404b', band='#ece5d3', accent='#b87333')
build('examples/tamarack-62-studio/source/Tamarack-62.glb',
      'examples/tamarack-62-studio/viewer/side_elevation.svg',
      lon_axis=0, front_sign=1, wheelbase_mm=2794, length_mm=4897, height_mm=1283,
      axle_lon=[1.397, -1.397], tyre_r=.353, wheel_y=.353, base='#1d3728', band='#ece5d3', accent='#a87b3f')
