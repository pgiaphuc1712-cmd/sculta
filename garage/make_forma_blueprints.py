#!/usr/bin/env python3
"""Compose Forma P-16 II blueprint sheets (Issue 06) from harness tiles.

Replaces the REV 04 sheets (drawings.py projected an older mesh revision):
tiles are orthographic projections of the shipped Forma-P16-II GLB rendered
by .harness/bp_forma_fixed.html (dark views + ghost/running-gear composites
in examples/forma-p16-ii-studio/viewer/blueprint/), and every dimension is
measured from that mesh (bounding box, axle centres, tyre centrelines).

Writes blueprint.svg (01 General arrangement), blueprint2.svg
(02 Service sequence), Elevation.png (specs-tab profile) and, when
01.png/02.png have been rendered by .harness/forma_sheets.mjs,
Forma-P16-II-Blueprints.pdf. Pure stdlib (+Pillow for Elevation).
Run from repo root: python3 garage/make_forma_blueprints.py
"""
import base64, json, struct, zlib
from pathlib import Path

ROOT = Path('examples/forma-p16-ii-studio/viewer')
BP = ROOT / 'blueprint'
SW, SH = 1760, 1245
BG, GRID1, GRID2, FRAME = '#091927', '#0d2639', '#123044', '#92b5ca'
INK, TEAL, ORNG, DIM = '#e4f0f7', '#68dfbd', '#ff795e', '#7d95a6'
SS = 'font-family="Arial,Helvetica,sans-serif"'
SM = 'font-family="Courier New,monospace"'

M = json.loads((BP / 'metrics.json').read_text())
# Measured from the GLB (tyre centrelines, not wheel-group centres):
TRACK_F = TRACK_R = 1638
TYRE_F, TYRE_R = 'Ø700 × 304', 'Ø700 × 314'


def img(path):
    return 'data:image/png;base64,' + base64.b64encode(Path(path).read_bytes()).decode()


def text(x, y, s, size, fill=INK, bold=False, mono=False, anchor='start', rotate=None):
    fam = SM if mono else SS
    w = ' font-weight="700"' if bold else ''
    tr = f' transform="rotate({rotate} {x} {y})"' if rotate else ''
    return (f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" '
            f'{fam}{w}{tr}>{s}</text>')


def chrome(sheet_no, title):
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SW} {SH}" '
         f'style="width:100%;height:auto;display:block" role="img" aria-label="FORMA P-16 II blueprint sheet {sheet_no}">']
    o.append(f'<rect x="0" y="0" width="{SW}" height="{SH}" fill="{BG}"/>')
    for x in range(24, SW - 24, 15):
        o.append(f'<line x1="{x}" y1="24" x2="{x}" y2="{SH - 24}" stroke="{GRID2 if x % 60 == 24 else GRID1}" stroke-width="0.6"/>')
    for y in range(24, SH - 24, 15):
        o.append(f'<line x1="24" y1="{y}" x2="{SW - 24}" y2="{y}" stroke="{GRID2 if y % 60 == 24 else GRID1}" stroke-width="0.6"/>')
    o.append(f'<rect x="24" y="24" width="{SW - 48}" height="{SH - 48}" fill="none" stroke="{FRAME}" stroke-width="1.5"/>')
    o.append(f'<line x1="24" y1="126" x2="{SW - 24}" y2="126" stroke="{FRAME}" stroke-width="1.2"/>')
    o.append(f'<line x1="24" y1="1127" x2="{SW - 24}" y2="1127" stroke="{FRAME}" stroke-width="1.2"/>')
    o.append(f'<polygon points="49,97 69,50 131,50 124,65 87,65 74,97" fill="{INK}"/>')
    o.append(f'<polygon points="88,84 94,70 122,70 116,84" fill="{ORNG}"/>')
    o.append(text(150, 94, 'FORMA', 44, INK, True))
    o.append(text(372, 94, 'P–16 II', 36, ORNG, False, True))
    o.append(text(620, 92, title, 25, INK, True))
    o.append(text(SW - 56, 92, f'FP16 II / 0{sheet_no} — 02', 17, TEAL, False, True, 'end'))
    for x, k, v in [(56, 'PROGRAMME', 'FORMA  /  ENDURANCE'), (470, 'ISSUE', 'CONCEPT  /  NOT FOR FABRICATION'),
                    (1010, 'OUTPUT', 'A2  ·  mm  ·  REV 06'), (1350, 'SCALE', 'FIT TO SHEET')]:
        o.append(text(x, 1152, k, 10, DIM))
        o.append(text(x, 1182, v, 15, INK))
    return o


def tag(x, y, n, t):
    return text(x, y, n, 15, TEAL, True) + text(x + 44, y, t, 15, INK, True)


def dim_h(x0, x1, y, label):
    return (f'<line x1="{x0}" y1="{y - 8}" x2="{x0}" y2="{y + 8}" stroke="{ORNG}" stroke-width="1.1"/>'
            f'<line x1="{x1}" y1="{y - 8}" x2="{x1}" y2="{y + 8}" stroke="{ORNG}" stroke-width="1.1"/>'
            f'<line x1="{x0}" y1="{y}" x2="{x1}" y2="{y}" stroke="{ORNG}" stroke-width="1.1"/>'
            f'<polygon points="{x0},{y} {x0 + 10},{y - 4} {x0 + 10},{y + 4}" fill="{ORNG}"/>'
            f'<polygon points="{x1},{y} {x1 - 10},{y - 4} {x1 - 10},{y + 4}" fill="{ORNG}"/>'
            + text((x0 + x1) // 2, y + 5, label, 16, ORNG, False, True, 'middle')
            .replace('>', ' style="paint-order:stroke" stroke="#091927" stroke-width="5">', 1))


def dim_v(x, y0, y1, label):
    return (f'<line x1="{x - 8}" y1="{y0}" x2="{x + 8}" y2="{y0}" stroke="{ORNG}" stroke-width="1.1"/>'
            f'<line x1="{x - 8}" y1="{y1}" x2="{x + 8}" y2="{y1}" stroke="{ORNG}" stroke-width="1.1"/>'
            f'<line x1="{x}" y1="{y0}" x2="{x}" y2="{y1}" stroke="{ORNG}" stroke-width="1.1"/>'
            f'<polygon points="{x},{y0} {x - 4},{y0 + 10} {x + 4},{y0 + 10}" fill="{ORNG}"/>'
            f'<polygon points="{x},{y1} {x - 4},{y1 - 10} {x + 4},{y1 - 10}" fill="{ORNG}"/>'
            + text(x, (y0 + y1) // 2, label, 16, ORNG, False, True, 'middle', rotate=-90)
            .replace('>', ' style="paint-order:stroke" stroke="#091927" stroke-width="5">', 1))


def place(o, tile, x, y, w):
    from PIL import Image
    tw, th = Image.open(tile).size
    h = round(w * th / tw)
    o.append(f'<image href="{img(tile)}" x="{x}" y="{y}" width="{w}" height="{h}"/>')
    return h


def sheet1():
    o = chrome(1, 'General arrangement')
    sp = M['views']['side']['pts']
    x0, tw = 56, 1080
    sx = tw / M['views']['side']['cw']
    o.append(tag(x0, 168, '01', 'Left profile'))
    ty = 182
    place(o, BP / 'side_dark.png', x0, ty, tw)
    X = lambda px: round(x0 + px * sx)
    o.append(dim_h(X(sp['xAxleF']), X(sp['xAxleR']), ty + 285, f"{M['wheelbase_mm']:,}"))
    o.append(dim_h(X(sp['xNose']), X(sp['xTail']), ty + 318, f"{M['length_mm']:,}"))
    o.append(dim_v(x0 + tw + 34, ty + sp['yRoof'] * sx, ty + sp['yGround'] * sx, f"{M['height_mm']:,}"))
    # plan
    o.append(tag(x0, 566, '03', 'Plan'))
    place(o, BP / 'plan_dark.png', x0, 578, tw)
    o.append(text(x0, 1048, 'PROJECTIONS GENERATED FROM THE SHIPPED GLB MESH (CREASE EDGES).', 11, DIM))
    o.append(text(x0, 1068, 'DIMENSIONS MEASURED FROM MESH BOUNDING BOX, AXLE CENTRES AND TYRE CENTRELINES.', 11, DIM))
    o.append(text(x0, 1088, 'REAR LIGHTS REVISED ISSUE 06. DESIGN REFERENCE — NOT FOR FABRICATION.', 11, DIM))
    # right column: hard points
    rx = 1206
    o.append(text(rx, 168, 'HARD POINTS', 16, TEAL, True))
    o.append(text(rx + 150, 168, '/ mm', 12, DIM))
    rows = [('Front tyre envelope', TYRE_F), ('Rear tyre envelope', TYRE_R),
            ('Front / rear track', f"{TRACK_F:,} / {TRACK_R:,}"), ('Wheelbase', f"{M['wheelbase_mm']:,}"),
            ('Overall height', f"{M['height_mm']:,}"), ('Overall length', f"{M['length_mm']:,}"),
            ('Overall width', f"{M['width_mm']:,}")]
    for i, (k, v) in enumerate(rows):
        y = 200 + i * 27
        o.append(text(rx, y, k, 14, DIM))
        o.append(text(rx + 500, y, v, 14, INK, False, True, 'end'))
    # front
    fv = M['views']['front']
    fx = rx - 40
    o.append(tag(fx, 438, '02', 'Front'))
    fh = place(o, BP / 'front_dark.png', fx, 450, 520)
    fsx = 520 / fv['cw']
    o.append(dim_h(round(fx + min(fv['pts']['xL'], fv['pts']['xR']) * fsx),
                   round(fx + max(fv['pts']['xL'], fv['pts']['xR']) * fsx), 450 + fh + 26, f"{M['width_mm']:,}"))
    # rear
    o.append(tag(fx, 800, '04', 'Rear'))
    place(o, BP / 'rear_dark.png', fx, 812, 520)
    o.append('</svg>')
    return '\n'.join(o)


SERVICE = [
    ('01', 'Pneumatic lift', ['Four jack pads extend 60 mm.', 'The chassis rises 174 mm while', 'the pads stay on the ground.'], TEAL),
    ('02', 'Wheel release', ['Centre locks rotate twice.', 'Each wheel slides out 692 mm.', 'Brake discs stay on the hubs.'], TEAL),
    ('03', 'Access', ['Both doors pivot 75.6 degrees', 'about longitudinal axes along', 'the central roof strip.'], TEAL),
    ('04', 'Split clamshells', ['Covers rise 1,013 mm and move', '482 mm apart per end. The wing', 'and fin lift with the rear.'], TEAL),
    ('05', 'Powertrain', ['Front electric drive unit,', 'side battery packs and a V6', 'with twin rear exhausts.'], ORNG),
]


def sheet2():
    o = chrome(2, 'Service sequence')
    o.append(f'<line x1="1215" y1="150" x2="1215" y2="1104" stroke="{FRAME}" stroke-width="1"/>')
    o.append(tag(56, 168, '05', 'Plan  /  Hybrid powertrain'))
    place(o, BP / 'plan_service.png', 56, 180, 1140)
    o.append(tag(56, 692, '06', 'Left profile  /  Running gear'))
    place(o, BP / 'side_service.png', 56, 704, 1140)
    o.append(text(56, 1006, 'Running gear (wheels, brakes, suspension, e-axle, battery, floor)', 12, TEAL))
    o.append(text(56, 1026, 'highlighted over the ghosted body. Service positions from the 20 s animation.', 12, TEAL))
    o.append(text(1246, 190, 'P–16 II  /  SERVICE', 20, INK, True))
    for i, (n, t, rows, col) in enumerate(SERVICE):
        y = 252 + i * 172
        o.append(text(1246, y, n, 16, col, True))
        o.append(text(1294, y, t, 16, col, True))
        for j, r in enumerate(rows):
            o.append(text(1246, y + 28 + j * 22, r, 14, INK))
    o.append('</svg>')
    return '\n'.join(o)


def elevation():
    from PIL import Image
    import numpy as np
    im = Image.open(BP / 'side_dark.png').convert('RGB')
    a = np.asarray(im).astype(np.int16)
    mask = np.max(np.abs(a - np.array([9, 25, 39])), axis=2) > 12
    ys, xs = np.where(mask)
    crop = im.crop((max(xs.min() - 8, 0), max(ys.min() - 8, 0), min(xs.max() + 8, im.width), min(ys.max() + 8, im.height)))
    arr = np.asarray(crop.convert('RGB')).astype(np.float32)
    alpha = np.clip((arr.max(axis=2) - 22) * 1.48, 0, 255).astype(np.uint8)
    out = Image.new('RGBA', crop.size, (23, 37, 54, 255))
    out.putalpha(Image.fromarray(alpha))
    out = out.resize((966, round(966 * out.height / out.width)), Image.Resampling.LANCZOS)
    out.save(ROOT / 'Elevation.png')
    print('wrote Elevation.png', out.size)


def png_rgb(path):
    d = Path(path).read_bytes()
    idat = b''; i = 8; w = h = bd = ct = None
    while i < len(d):
        ln = struct.unpack('>I', d[i:i + 4])[0]; typ = d[i + 4:i + 8]; data = d[i + 8:i + 8 + ln]
        if typ == b'IHDR':
            w, h, bd, ct = struct.unpack('>IIBB', data[:10])
        elif typ == b'IDAT':
            idat += data
        elif typ == b'IEND':
            break
        i += 12 + ln
    bpp = 3 if ct == 2 else 4
    raw = zlib.decompress(idat); stride = w * bpp
    out = bytearray(); prev = bytearray(stride); pos = 0
    for _ in range(h):
        f = raw[pos]; pos += 1
        line = bytearray(raw[pos:pos + stride]); pos += stride
        if f == 1:
            for x in range(bpp, stride): line[x] = (line[x] + line[x - bpp]) & 0xff
        elif f == 2:
            for x in range(stride): line[x] = (line[x] + prev[x]) & 0xff
        elif f == 3:
            for x in range(stride):
                line[x] = (line[x] + (((line[x - bpp] if x >= bpp else 0) + prev[x]) >> 1)) & 0xff
        elif f == 4:
            for x in range(stride):
                a_ = line[x - bpp] if x >= bpp else 0; b_ = prev[x]; c_ = prev[x - bpp] if x >= bpp else 0
                p = a_ + b_ - c_; pa, pb, pc = abs(p - a_), abs(p - b_), abs(p - c_)
                line[x] = (line[x] + (a_ if (pa <= pb and pa <= pc) else (b_ if pb <= pc else c_))) & 0xff
        if bpp == 4:
            row = bytearray(w * 3); row[0::3] = line[0::4]; row[1::3] = line[1::4]; row[2::3] = line[2::4]
            out += row
        else:
            out += line
        prev = line
    return w, h, bytes(out)


def pdf(pngs, out_path):
    objs = []
    def add(body):
        objs.append(body if isinstance(body, bytes) else body.encode()); return len(objs)
    add('<< /Type /Catalog /Pages 2 0 R >>')
    add('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>')
    imgs = [(lambda t: (t[0], t[1], zlib.compress(t[2], 6)))(png_rgb(p)) for p in pngs]
    for i in (0, 1):
        add(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1683.78 1190.55] /Resources << /XObject << /Im{i} {7 + i} 0 R >> >> /Contents {5 + i} 0 R >>')
    for i in (0, 1):
        c = f'q 1683.78 0 0 1190.55 0 0 cm /Im{i} Do Q'.encode()
        add(b'<< /Length ' + str(len(c)).encode() + b' >>\nstream\n' + c + b'\nendstream')
    for (w, h, comp) in imgs:
        add((f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB '
             f'/BitsPerComponent 8 /Filter /FlateDecode /Length {len(comp)} >>\nstream\n').encode() + comp + b'\nendstream')
    pdfb = bytearray(b'%PDF-1.4\n'); offs = []
    for i, body in enumerate(objs, 1):
        offs.append(len(pdfb)); pdfb += f'{i} 0 obj\n'.encode() + body + b'\nendobj\n'
    xr = len(pdfb)
    pdfb += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode()
    for off in offs:
        pdfb += f'{off:010d} 00000 n \n'.encode()
    pdfb += f'trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xr}\n%%EOF\n'.encode()
    Path(out_path).write_bytes(bytes(pdfb)); print('wrote', out_path, len(pdfb))


if __name__ == '__main__':
    (ROOT / 'blueprint.svg').write_text(sheet1())
    print('wrote blueprint.svg')
    (ROOT / 'blueprint2.svg').write_text(sheet2())
    print('wrote blueprint2.svg')
    elevation()
    p1, p2 = BP / '01.png', BP / '02.png'
    if p1.exists() and p2.exists():
        pdf([p1, p2], ROOT / 'Forma-P16-II-Blueprints.pdf')
    else:
        print('PNGs not rendered yet - skipping PDF (run .harness/forma_sheets.mjs, then rerun)')
