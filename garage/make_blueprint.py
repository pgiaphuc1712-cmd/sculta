#!/usr/bin/env python3
"""Compose blueprint sheets + specs side profile from projected view tiles.

Tiles (side/front/rear/plan dark, side light, plan+side ghost) and metrics.json
are rendered from each GLB by .harness/bp.html + .harness/blueprint.mjs into
examples/<car>/viewer/blueprint/. This script composes:
  examples/<car>/viewer/blueprint.svg        sheet 01 - General arrangement
  examples/<car>/viewer/blueprint2.svg       sheet 02 - Systems and channels
  examples/<car>/viewer/side_elevation.svg   light side profile for Model specs
Sheet PNGs (01.png/02.png) + <Car>-Blueprints.pdf are rendered from the sheet
SVGs by .harness/sheets.mjs. Run from repo root: python3 garage/make_blueprint.py
"""
import base64, json, math
from pathlib import Path

CARS = [
    dict(dir='tidewater-63-studio', name='TIDEWATER', suffix='63', code='TW-63',
         lon=2, lat=0, frontSign=1, planUpLat=-1, wrapY=-math.pi/2),
    dict(dir='tamarack-62-studio', name='TAMARACK', suffix='62', code='TA-62',
         lon=0, lat=2, frontSign=1, planUpLat=1, wrapY=math.pi),
]
FAM = [(0, 'Grille', '#0474ff'), (1, 'Extractors', '#00ac62'), (2, 'Brakes', '#ff9600'),
       (3, 'Sides', '#e62e41'), (4, 'Floor', '#8a5cf6')]
BG = '#091c2b'; GRID1 = '#0d2639'; GRID2 = '#123044'; FRAME = '#92b5ca'
INKW = '#e4f0f7'; TEAL = '#40ead6'; ORG = '#ff8e49'; MUT = '#92b5ca'
SANS = "DejaVu Sans, Arial, sans-serif"; MONO = "DejaVu Sans Mono, monospace"
SW, SH = 1760, 1245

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

def chrome(cfg, sheet_title, sheet_no):
    out = []
    out.append(f'<rect x="0" y="0" width="{SW}" height="{SH}" fill="{BG}"/>')
    for x in range(40, 1721, 25):
        c = GRID2 if x % 100 == 40 else GRID1
        out.append(f'<line x1="{x}" y1="40" x2="{x}" y2="1205" stroke="{c}" stroke-width="1"/>')
    for y in range(40, 1206, 25):
        c = GRID2 if y % 100 == 40 else GRID1
        out.append(f'<line x1="40" y1="{y}" x2="1720" y2="{y}" stroke="{c}" stroke-width="1"/>')
    out.append(f'<rect x="40" y="40" width="1680" height="1165" fill="none" stroke="{FRAME}" stroke-width="2"/>')
    out.append(f'<line x1="40" y1="190" x2="1720" y2="190" stroke="{FRAME}" stroke-width="1.5"/>')
    out.append(f'<line x1="40" y1="1130" x2="1720" y2="1130" stroke="{FRAME}" stroke-width="1.5"/>')
    out.append(f'<polygon points="78,142 124,84 137,84 121,142 109,142 115,112 99,142" fill="{ORG}"/>')
    out.append(f'<polygon points="128,142 145,105 162,142" fill="{INKW}"/>')
    out.append(f'<text x="178" y="142" font-size="72" font-weight="700" fill="{INKW}" font-family="{SANS}">{cfg["name"]}<tspan fill="{ORG}"> {cfg["suffix"]}</tspan></text>')
    out.append(f'<text x="812" y="140" font-size="38" font-weight="700" fill="{INKW}" font-family="{SANS}">{sheet_title}</text>')
    out.append(f'<text x="1692" y="140" font-size="25" fill="{TEAL}" text-anchor="end" font-family="{MONO}">{cfg["code"]} / {sheet_no} — 02</text>')
    for x, k, v in [(90, 'PROGRAMME', 'OVAL-TRACK GT RACER'), (540, 'ISSUE', 'CONCEPT / NOT FOR FABRICATION'),
                    (1010, 'OUTPUT', 'A2 · mm · REV 03'), (1420, 'SCALE', 'FIT TO SHEET')]:
        out.append(f'<text x="{x}" y="1158" font-size="17" fill="{MUT}" font-family="{SANS}">{k}</text>')
        out.append(f'<text x="{x}" y="1186" font-size="24" fill="{INKW}" font-family="{SANS}">{v}</text>')
    return out

def build(cfg):
    base = Path('examples') / cfg['dir'] / 'viewer'
    bp = base / 'blueprint'
    m = json.loads((bp / 'metrics.json').read_text())
    V = m['views']
    for f in ['side_dark.png', 'front_dark.png', 'rear_dark.png', 'plan_dark.png', 'side_light.png', 'plan_ghost.png', 'side_ghost.png']:
        assert (bp / f).exists(), f'missing tile {f} - run .harness/blueprint.mjs first'
    LON, LAT, FS = cfg['lon'], cfg['lat'], cfg['frontSign']
    bbox = m['bbox']
    frontLon = bbox['max'][LON] if FS > 0 else bbox['min'][LON]
    rearLon = bbox['min'][LON] if FS > 0 else bbox['max'][LON]
    latC = (bbox['min'][LAT] + bbox['max'][LAT]) / 2
    maxY = bbox['max'][1]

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

    def tile(out, fname, x, y, w):
        vw = V[fname.split('_')[0]]
        h = round(w * vw['ch'] / vw['cw'])
        out.append(f'<image href="{b64(bp / fname)}" x="{x:.0f}" y="{y:.0f}" width="{w:.0f}" height="{h:.0f}" preserveAspectRatio="none"/>')
        return h

    # ---------- sheet 01: General arrangement ----------
    out = chrome(cfg, 'General arrangement', '01')
    # right column fit (front/rear tile width so rear bottom <= 1120)
    RX = 1150
    fw = 500
    while True:
        fhgt = round(fw * V['front']['ch'] / V['front']['cw'])
        if 444 + fhgt + 104 + fhgt <= 1120 or fw <= 360:
            break
        fw -= 20
    # spec table (right top)
    out.append(f'<text x="{RX}" y="232" font-size="22" font-weight="700" fill="{TEAL}" font-family="{SANS}">ROLLING PACKAGE</text>')
    ts = m['tyreSize']; tr = m['tracks']
    rows = [('Front tyre envelope', f"Ø{ts['d']} × {ts['w']}"),
            ('Rear tyre envelope', f"Ø{ts['d']} × {ts['w']}"),
            ('Front / rear track', f"{tr['F']:,} / {tr['R']:,}"),
            ('Wheelbase', f"{m['wheelbase_mm']:,}"),
            ('Overall height', f"{m['height_mm']:,}")]
    for i, (k, v) in enumerate(rows):
        y = 266 + i * 32
        out.append(f'<text x="{RX}" y="{y}" font-size="21" fill="{MUT}" font-family="{SANS}">{k}</text>')
        out.append(f'<text x="{RX + fw}" y="{y}" font-size="22" fill="{INKW}" text-anchor="end" font-family="{SANS}">{v}</text>')
    # side profile + dims (left)
    out.append(tag(70, 238, '01', 'LEFT PROFILE'))
    sh = tile(out, 'side_dark.png', 70, 250, 950); sideB = 250 + sh
    sP = V['side']['pts']
    sX = lambda px: 70 + px / V['side']['cw'] * 950
    sY = lambda py: 250 + py / V['side']['ch'] * sh
    out.append(dim_h(sX(sP['xAxleF']), sX(sP['xAxleR']), sideB + 40, sY(sP['yGround']), f"{m['wheelbase_mm']:,}"))
    out.append(dim_h(sX(sP['xNose']), sX(sP['xTail']), sideB + 88, sY(sP['yGround']), f"{m['length_mm']:,}"))
    out.append(dim_v(1058, sY(sP['yRoof']), sY(sP['yGround']), 1014, f"{m['height_mm']:,}"))
    # plan (left lower) + notes
    planTagY = sideB + 138
    out.append(tag(70, planTagY, '03', 'PLAN'))
    ph = tile(out, 'plan_dark.png', 70, planTagY + 12, 860); planB = planTagY + 12 + ph
    ny = min(planB + 34, 1068)
    for i, t in enumerate(['NOTES — PROJECTIONS GENERATED FROM THE SOURCE GLB (CREASE EDGES).',
                           'DIMENSIONS IN MILLIMETRES FROM THE MODEL BOUNDING BOX AND WHEEL CENTRES.',
                           'GLAZING SHOWN TINTED. DESIGN REFERENCE — NOT FOR FABRICATION.']):
        out.append(f'<text x="70" y="{ny + i * 26}" font-size="18" fill="{MUT}" font-family="{SANS}">{t}</text>')
    # front + rear (right)
    out.append(tag(RX, 432, '02', 'FRONT'))
    fhgt = tile(out, 'front_dark.png', RX, 444, fw); frontB = 444 + fhgt
    fP = V['front']['pts']
    fx1 = RX + min(fP['xL'], fP['xR']) / V['front']['cw'] * fw
    fx2 = RX + max(fP['xL'], fP['xR']) / V['front']['cw'] * fw
    out.append(dim_h(fx1, fx2, frontB + 40, 444 + fP['yGround'] / V['front']['ch'] * fhgt, f"{m['width_mm']:,}"))
    out.append(tag(RX, frontB + 92, '04', 'REAR'))
    tile(out, 'rear_dark.png', RX, frontB + 104, fw)
    sheet1 = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SW} {SH}" style="width:100%;height:auto;display:block" role="img" aria-label="{cfg["name"]} blueprint sheet 1">' + ''.join(out) + '</svg>'
    (base / 'blueprint.svg').write_text(sheet1)
    print('wrote', base / 'blueprint.svg', (base / 'blueprint.svg').stat().st_size)

    # ---------- sheet 02: Systems and channels ----------
    routes_raw = json.loads((base / 'paths.json').read_text())
    th = -cfg['wrapY']; cth, sth = math.cos(th), math.sin(th)
    def unwrap(p):
        x, y, z = p
        return [x * cth + z * sth, y, -x * sth + z * cth]
    routes = [(fam, [unwrap(p) for p in pts]) for fam, pts in routes_raw]
    def proj_side(p):
        P2 = V['side']['pts']
        u = P2['xNose'] + (p[LON] - frontLon) * (P2['xTail'] - P2['xNose']) / (rearLon - frontLon)
        v = P2['yGround'] - p[1] * (P2['yGround'] - P2['yRoof']) / maxY
        return u, v
    def proj_plan(p):
        P2 = V['plan']['pts']
        u = P2['xNose'] + (p[LON] - frontLon) * (P2['xTail'] - P2['xNose']) / (rearLon - frontLon)
        ppm = V['plan']['cw'] / V['plan']['fw']
        v = V['plan']['ch'] / 2 - cfg['planUpLat'] * (p[LAT] - latC) * ppm
        return u, v
    def draw_routes(out, tx, ty, tw, thgt, view):
        vw = V[view]
        proj = proj_plan if view == 'plan' else proj_side
        for fam, pts in routes:
            col = dict((i, c) for i, _, c in FAM)[fam]
            sp = []
            for p in pts:
                u, v = proj(p)
                sp.append((tx + u / vw['cw'] * tw, ty + v / vw['ch'] * thgt))
            out.append(f'<polyline points="' + ' '.join(f'{a:.0f},{b:.0f}' for a, b in sp) +
                       f'" fill="none" stroke="{col}" stroke-width="3" opacity="0.92" stroke-linejoin="round"/>')
            idxs = sorted(set([len(sp) - 1, len(sp) // 2]))
            for i in idxs:
                if i == 0:
                    continue
                (x0, y0), (x1, y1) = sp[i - 1], sp[i]
                dx, dy = x1 - x0, y1 - y0
                ln = math.hypot(dx, dy) or 1
                dx, dy = dx / ln, dy / ln
                tip = (x1 + dx * 13, y1 + dy * 13)
                b1 = (x1 - dy * 6 - dx * 3, y1 + dx * 6 - dy * 3)
                b2 = (x1 + dy * 6 - dx * 3, y1 - dx * 6 - dy * 3)
                out.append(f'<polygon points="{tip[0]:.0f},{tip[1]:.0f} {b1[0]:.0f},{b1[1]:.0f} {b2[0]:.0f},{b2[1]:.0f}" fill="{col}"/>')

    out = chrome(cfg, 'Systems and channels', '02')
    out.append(f'<line x1="1100" y1="210" x2="1100" y2="1130" stroke="{FRAME}" stroke-width="1.5"/>')
    # plan ghost (top-left) + routes + legend
    out.append(tag(70, 238, '05', 'Top view / Cooling and extraction paths'))
    ph2 = tile(out, 'plan_ghost.png', 70, 250, 990)
    draw_routes(out, 70, 250, 990, ph2, 'plan')
    legY = 250 + ph2 + 34
    lx = 70
    for _, nm, col in FAM:
        out.append(f'<circle cx="{lx + 7}" cy="{legY - 7}" r="7" fill="{col}"/>')
        out.append(f'<text x="{lx + 24}" y="{legY}" font-size="20" fill="{INKW}" font-family="{SANS}">{nm}</text>')
        lx += 44 + len(nm) * 12.5
    # side ghost (bottom-left) + routes
    tag6Y = legY + 48
    out.append(tag(70, tag6Y, '06', 'Left profile / Passage guides'))
    sh2 = tile(out, 'side_ghost.png', 70, tag6Y + 12, 990)
    draw_routes(out, 70, tag6Y + 12, 990, sh2, 'side')
    # passage study (right column)
    RX2 = 1140
    out.append(f'<text x="{RX2}" y="238" font-size="28" font-weight="700" fill="{INKW}" font-family="{SANS}">PASSAGE STUDY</text>')
    blocks = [
        ('01', 'Cooling circuit', TEAL, ['Grille air is ducted through the', 'radiator core; heated air exits', 'over the hood extractors.']),
        ('02', 'Brake cooling', TEAL, ['Front ducts feed the brake discs;', 'rear pickups sit behind the sills.']),
        ('03', 'Floor and diffuser', TEAL, ['Undertray air runs flat under the', 'floor and expands at the rear.']),
        ('04', 'Sides', TEAL, ['Side air spills from the wheel', 'houses along the sills.']),
        ('05', 'Clearance only', ORG, ['Coloured lines indicate sample', 'paths checked in the model.', 'They are not CFD results.']),
    ]
    for i, (num, head, hc, lines) in enumerate(blocks):
        y = 306 + i * 168
        out.append(f'<text x="{RX2}" y="{y}" font-size="26" font-weight="700" fill="{hc}" font-family="{SANS}">{num}</text>')
        out.append(f'<text x="{RX2 + 58}" y="{y}" font-size="26" font-weight="700" fill="{hc}" font-family="{SANS}">{head}</text>')
        for j, ln in enumerate(lines):
            out.append(f'<text x="{RX2}" y="{y + 36 + j * 28}" font-size="21" fill="#cfe0ea" font-family="{SANS}">{ln}</text>')
    sheet2 = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SW} {SH}" style="width:100%;height:auto;display:block" role="img" aria-label="{cfg["name"]} blueprint sheet 2">' + ''.join(out) + '</svg>'
    (base / 'blueprint2.svg').write_text(sheet2)
    print('wrote', base / 'blueprint2.svg', (base / 'blueprint2.svg').stat().st_size)

for cfg in CARS:
    build(cfg)
print('blueprints done')
