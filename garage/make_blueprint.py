#!/usr/bin/env python3
"""Compose blueprint sheets + specs side profile from projected view tiles.

Tiles (side/front/rear/plan, dark + light side) and metrics.json are rendered
from each GLB by .harness/bp.html + .harness/blueprint.mjs into
examples/<car>/viewer/blueprint/. This script composes:
  examples/<car>/viewer/blueprint.svg        dark general-arrangement sheet
  examples/<car>/viewer/side_elevation.svg   light side profile for Model specs
Run from repo root: python3 garage/make_blueprint.py
"""
import base64, json
from pathlib import Path

CARS = [
    dict(dir='tidewater-63-studio', name='TIDEWATER', suffix='63', tag='TW-63 / 01 — 01'),
    dict(dir='tamarack-62-studio', name='TAMARACK', suffix='62', tag='TA-62 / 01 — 01'),
]
BG = '#091c2b'; GRID1 = '#0d2639'; GRID2 = '#123044'; FRAME = '#92b5ca'
INKW = '#e4f0f7'; TEAL = '#40ead6'; ORG = '#ff8e49'; MUT = '#92b5ca'
SANS = "DejaVu Sans, Arial, sans-serif"; MONO = "DejaVu Sans Mono, monospace"

def b64(p):
    return 'data:image/png;base64,' + base64.b64encode(Path(p).read_bytes()).decode()

def dim_h(x1, x2, y, y_ext_top, label, col=ORG, size=24, bg=BG):
    xl, xr = min(x1, x2), max(x1, x2)
    lw = len(label) * size * 0.62 + 20
    mx = (xl + xr) / 2
    return (f'<line x1="{xl:.0f}" y1="{y_ext_top:.0f}" x2="{xl:.0f}" y2="{y + 12:.0f}" stroke="{col}" stroke-width="1.6"/>'
            f'<line x1="{xr:.0f}" y1="{y_ext_top:.0f}" x2="{xr:.0f}" y2="{y + 12:.0f}" stroke="{col}" stroke-width="1.6"/>'
            f'<line x1="{xl:.0f}" y1="{y:.0f}" x2="{xr:.0f}" y2="{y:.0f}" stroke="{col}" stroke-width="2"/>'
            f'<polygon points="{xl:.0f},{y:.0f} {xl + 18:.0f},{y - 5:.0f} {xl + 18:.0f},{y + 5:.0f}" fill="{col}"/>'
            f'<polygon points="{xr:.0f},{y:.0f} {xr - 18:.0f},{y - 5:.0f} {xr - 18:.0f},{y + 5:.0f}" fill="{col}"/>'
            f'<rect x="{mx - lw / 2:.0f}" y="{y - size - 4:.0f}" width="{lw:.0f}" height="{size + 10:.0f}" fill="{bg}"/>'
            f'<text x="{mx:.0f}" y="{y - 8:.0f}" font-size="{size}" fill="{col}" text-anchor="middle" font-family="{MONO}">{label}</text>')

def dim_v(x, y1, y2, x_ext_left, label, col=ORG, size=24, bg=BG):
    yt, yb = min(y1, y2), max(y1, y2)
    lw = len(label) * size * 0.62 + 20
    my = (yt + yb) / 2
    return (f'<line x1="{x_ext_left:.0f}" y1="{yt:.0f}" x2="{x + 12:.0f}" y2="{yt:.0f}" stroke="{col}" stroke-width="1.6"/>'
            f'<line x1="{x_ext_left:.0f}" y1="{yb:.0f}" x2="{x + 12:.0f}" y2="{yb:.0f}" stroke="{col}" stroke-width="1.6"/>'
            f'<line x1="{x:.0f}" y1="{yt:.0f}" x2="{x:.0f}" y2="{yb:.0f}" stroke="{col}" stroke-width="2"/>'
            f'<polygon points="{x:.0f},{yt:.0f} {x - 5:.0f},{yt + 18:.0f} {x + 5:.0f},{yt + 18:.0f}" fill="{col}"/>'
            f'<polygon points="{x:.0f},{yb:.0f} {x - 5:.0f},{yb - 18:.0f} {x + 5:.0f},{yb - 18:.0f}" fill="{col}"/>'
            f'<rect x="{x - (size + 10) / 2:.0f}" y="{my - lw / 2:.0f}" width="{size + 10:.0f}" height="{lw:.0f}" fill="{bg}"/>'
            f'<text x="{x:.0f}" y="{my:.0f}" font-size="{size}" fill="{col}" text-anchor="middle" font-family="{MONO}" transform="rotate(-90 {x:.0f} {my:.0f})">{label}</text>')

def tag(x, y, num, label):
    return (f'<text x="{x}" y="{y}" font-size="24" font-weight="700" fill="{TEAL}" font-family="{SANS}">{num}</text>'
            f'<text x="{x + 54}" y="{y}" font-size="24" font-weight="700" fill="{INKW}" font-family="{SANS}">{label}</text>')

def build(cfg):
    base = Path('examples') / cfg['dir'] / 'viewer'
    bp = base / 'blueprint'
    m = json.loads((bp / 'metrics.json').read_text())
    V = m['views']
    for v in ['side', 'front', 'rear', 'plan']:
        assert (bp / f'{v}_dark.png').exists(), f'missing tile {v}_dark.png - run .harness/blueprint.mjs first'
    assert (bp / 'side_light.png').exists(), 'missing side_light.png'

    # ---------- specs side profile (light) ----------
    sv = V['side']; cw, ch, P = sv['cw'], sv['ch'], sv['pts']
    MW = 1240; mL, mR, mT, mB = 24, 108, 14, 130
    iw = MW - mL - mR; ih = round(iw * ch / cw); HH = mT + ih + mB
    sx = lambda px: mL + px / cw * iw
    sy = lambda py: mT + py / ch * ih
    SL = '#7d95a6'; INK = '#33505f'
    def sdim(x1, x2, y, label):
        xl, xr = min(x1, x2), max(x1, x2)
        yg = sy(P['yGround'])
        return (f'<line x1="{xl:.0f}" y1="{yg:.0f}" x2="{xl:.0f}" y2="{y + 12:.0f}" stroke="{SL}" stroke-width="2"/>'
                f'<line x1="{xr:.0f}" y1="{yg:.0f}" x2="{xr:.0f}" y2="{y + 12:.0f}" stroke="{SL}" stroke-width="2"/>'
                f'<line x1="{xl:.0f}" y1="{y:.0f}" x2="{xr:.0f}" y2="{y:.0f}" stroke="{SL}" stroke-width="2.2"/>'
                f'<polygon points="{xl:.0f},{y:.0f} {xl + 22:.0f},{y - 7:.0f} {xl + 22:.0f},{y + 7:.0f}" fill="{SL}"/>'
                f'<polygon points="{xr:.0f},{y:.0f} {xr - 22:.0f},{y - 7:.0f} {xr - 22:.0f},{y + 7:.0f}" fill="{SL}"/>'
                f'<text x="{(xl + xr) / 2:.0f}" y="{y - 12:.0f}" font-size="28" fill="{INK}" text-anchor="middle">{label}</text>')
    yg, yr = sy(P['yGround']), sy(P['yRoof'])
    hx = mL + iw + 48
    prof = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {MW} {HH}" style="width:100%;height:auto;display:block" role="img" aria-label="Side profile blueprint">']
    prof.append(f'<image href="{b64(bp / "side_light.png")}" x="{mL}" y="{mT}" width="{iw}" height="{ih}" preserveAspectRatio="none"/>')
    prof.append(f'<line x1="{sx(P["xNose"]) - 10:.0f}" y1="{yg:.0f}" x2="{sx(P["xTail"]) + 10:.0f}" y2="{yg:.0f}" stroke="#93a9ba" stroke-width="2"/>')
    prof.append(sdim(sx(P['xAxleF']), sx(P['xAxleR']), mT + ih + 48, f"{m['wheelbase_mm']:,} mm"))
    prof.append(sdim(sx(P['xNose']), sx(P['xTail']), mT + ih + 98, f"{m['length_mm']:,} mm"))
    prof.append(f'<line x1="{mL + iw - 6:.0f}" y1="{yr:.0f}" x2="{hx + 14:.0f}" y2="{yr:.0f}" stroke="{SL}" stroke-width="2"/>'
                f'<line x1="{mL + iw - 6:.0f}" y1="{yg:.0f}" x2="{hx + 14:.0f}" y2="{yg:.0f}" stroke="{SL}" stroke-width="2"/>'
                f'<line x1="{hx:.0f}" y1="{yr:.0f}" x2="{hx:.0f}" y2="{yg:.0f}" stroke="{SL}" stroke-width="2.2"/>'
                f'<polygon points="{hx:.0f},{yr:.0f} {hx - 7:.0f},{yr + 22:.0f} {hx + 7:.0f},{yr + 22:.0f}" fill="{SL}"/>'
                f'<polygon points="{hx:.0f},{yg:.0f} {hx - 7:.0f},{yg - 22:.0f} {hx + 7:.0f},{yg - 22:.0f}" fill="{SL}"/>'
                f'<text x="{hx + 36:.0f}" y="{(yr + yg) / 2:.0f}" font-size="28" fill="{INK}" text-anchor="middle" transform="rotate(-90 {hx + 36:.0f} {(yr + yg) / 2:.0f})">{m["height_mm"]:,} mm</text>')
    prof.append('</svg>')
    (base / 'side_elevation.svg').write_text(''.join(prof))
    print('wrote', base / 'side_elevation.svg')

    # ---------- dark blueprint sheet ----------
    W, H = 1760, 1340
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" style="width:100%;height:auto;display:block" role="img" aria-label="{cfg["name"]} blueprint sheet">']
    out.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="{BG}"/>')
    for x in range(40, 1721, 25):
        c = GRID2 if x % 100 == 40 else GRID1
        out.append(f'<line x1="{x}" y1="40" x2="{x}" y2="1300" stroke="{c}" stroke-width="1"/>')
    for y in range(40, 1301, 25):
        c = GRID2 if y % 100 == 40 else GRID1
        out.append(f'<line x1="40" y1="{y}" x2="1720" y2="{y}" stroke="{c}" stroke-width="1"/>')
    out.append(f'<rect x="40" y="40" width="1680" height="1260" fill="none" stroke="{FRAME}" stroke-width="2"/>')
    out.append(f'<line x1="40" y1="190" x2="1720" y2="190" stroke="{FRAME}" stroke-width="1.5"/>')
    out.append(f'<line x1="40" y1="1218" x2="1720" y2="1218" stroke="{FRAME}" stroke-width="1.5"/>')
    # logo mark + title block
    out.append(f'<polygon points="78,142 124,84 137,84 121,142 109,142 115,112 99,142" fill="{ORG}"/>')
    out.append(f'<polygon points="128,142 145,105 162,142" fill="{INKW}"/>')
    out.append(f'<text x="178" y="142" font-size="72" font-weight="700" fill="{INKW}" font-family="{SANS}">{cfg["name"]}<tspan fill="{ORG}"> {cfg["suffix"]}</tspan></text>')
    out.append(f'<text x="812" y="140" font-size="38" font-weight="700" fill="{INKW}" font-family="{SANS}">GENERAL ARRANGEMENT</text>')
    out.append(f'<text x="1692" y="140" font-size="25" fill="{TEAL}" text-anchor="end" font-family="{MONO}">{cfg["tag"]}</text>')
    # tile placement helpers
    def tile(v, x, y, w):
        vw = V[v]; h = round(w * vw['ch'] / vw['cw'])
        out.append(f'<image href="{b64(bp / (v + "_dark.png"))}" x="{x:.0f}" y="{y:.0f}" width="{w:.0f}" height="{h:.0f}" preserveAspectRatio="none"/>')
        return h
    def mx(v, x, px): return x + px / V[v]['cw'] * {'side': 950, 'plan': 920, 'front': 500, 'rear': 500}[v]
    def my(v, y, h, py): return y + py / V[v]['ch'] * h
    # side profile + dims (left column)
    out.append(tag(70, 246, '01', 'LEFT PROFILE'))
    sh = tile('side', 70, 258, 950); sideB = 258 + sh
    sP = V['side']['pts']
    sgy = my('side', 258, sh, sP['yGround']); sry = my('side', 258, sh, sP['yRoof'])
    out.append(dim_h(mx('side', 70, sP['xAxleF']), mx('side', 70, sP['xAxleR']), sideB + 42, sgy, f"{m['wheelbase_mm']:,}"))
    out.append(dim_h(mx('side', 70, sP['xNose']), mx('side', 70, sP['xTail']), sideB + 92, sgy, f"{m['length_mm']:,}"))
    out.append(dim_v(1058, sry, sgy, 1014, f"{m['height_mm']:,}"))
    # plan (left column, lower)
    planTagY = sideB + 150
    out.append(tag(70, planTagY, '03', 'PLAN'))
    ph = tile('plan', 70, planTagY + 12, 920); planB = planTagY + 12 + ph
    # notes (bottom left)
    ny = min(1218 - 86, planB + 48)
    for i, t in enumerate(['NOTES — PROJECTIONS GENERATED FROM THE SOURCE GLB (CREASE EDGES).',
                           'DIMENSIONS IN MILLIMETRES FROM THE MODEL BOUNDING BOX AND WHEEL CENTRES.',
                           'GLAZING SHOWN TINTED. DESIGN REFERENCE — NOT FOR FABRICATION.']):
        out.append(f'<text x="70" y="{ny + i * 28}" font-size="18" fill="{MUT}" font-family="{SANS}">{t}</text>')
    # spec table (right column top)
    RX, RW = 1150, 500
    out.append(f'<text x="{RX}" y="238" font-size="22" font-weight="700" fill="{TEAL}" font-family="{SANS}">ROLLING PACKAGE</text>')
    ts = m['tyreSize']; tr = m['tracks']
    rows = [('Front tyre envelope', f"Ø{ts['d']} × {ts['w']}"),
            ('Rear tyre envelope', f"Ø{ts['d']} × {ts['w']}"),
            ('Front / rear track', f"{tr['F']:,} / {tr['R']:,}"),
            ('Wheelbase', f"{m['wheelbase_mm']:,}"),
            ('Overall height', f"{m['height_mm']:,}")]
    for i, (k, v) in enumerate(rows):
        y = 274 + i * 32
        out.append(f'<text x="{RX}" y="{y}" font-size="21" fill="{MUT}" font-family="{SANS}">{k}</text>')
        out.append(f'<text x="{RX + RW}" y="{y}" font-size="22" fill="{INKW}" text-anchor="end" font-family="{SANS}">{v}</text>')
    # front + rear (right column) with fit-to-footer shrink
    fw = 500
    while True:
        fhgt = round(fw * V['front']['ch'] / V['front']['cw'])
        y = 452
        tag4 = y + fhgt + 40 + 46
        rearB = tag4 + 12 + fhgt
        if rearB <= 1206 or fw <= 380:
            break
        fw -= 20
    out.append(tag(RX, 440, '02', 'FRONT'))
    fhgt = tile('front', RX, 452, fw); frontB = 452 + fhgt
    fP = V['front']['pts']
    fx1 = RX + min(fP['xL'], fP['xR']) / V['front']['cw'] * fw
    fx2 = RX + max(fP['xL'], fP['xR']) / V['front']['cw'] * fw
    fgy = my('front', 452, fhgt, fP['yGround'])
    out.append(dim_h(fx1, fx2, frontB + 40, fgy, f"{m['width_mm']:,}"))
    out.append(tag(RX, frontB + 92, '04', 'REAR'))
    tile('rear', RX, frontB + 104, fw)
    # meta footer row
    for x, k, v in [(90, 'PROGRAMME', 'OVAL-TRACK GT RACER'), (540, 'ISSUE', 'REV 03 · STUDIO BUILD'),
                    (990, 'OUTPUT', 'DIGITAL SHEET · mm'), (1400, 'SCALE', 'FIT TO SHEET')]:
        out.append(f'<text x="{x}" y="1246" font-size="17" fill="{MUT}" font-family="{SANS}">{k}</text>')
        out.append(f'<text x="{x}" y="1276" font-size="24" fill="{INKW}" font-family="{SANS}">{v}</text>')
    out.append('</svg>')
    (base / 'blueprint.svg').write_text(''.join(out))
    print('wrote', base / 'blueprint.svg', (base / 'blueprint.svg').stat().st_size)

for cfg in CARS:
    build(cfg)
print('blueprints done')
