#!/usr/bin/env python3
"""Assemble <Car>-Blueprints.pdf (2 pages, A2 landscape) from blueprint PNGs.

Reads examples/<car>/viewer/blueprint/01.png + 02.png (rendered by
.harness/sheets.mjs from blueprint.svg / blueprint2.svg) and writes
examples/<car>/viewer/<Car>-Blueprints.pdf. Pure stdlib.
Run from repo root: python3 garage/make_blueprint_pdfs.py
"""
import struct, zlib
from pathlib import Path

CARS = [('tidewater-63-studio', 'Tidewater-63'), ('tamarack-62-studio', 'Tamarack-62')]
PAGE_W, PAGE_H = 1683.78, 1190.55  # A2 landscape in points (594 x 420 mm)

def png_rgb(path):
    d = Path(path).read_bytes()
    assert d[:8] == b'\x89PNG\r\n\x1a\n', path
    idat = b''
    w = h = bitdepth = ctype = None
    i = 8
    while i < len(d):
        ln = struct.unpack('>I', d[i:i+4])[0]
        typ = d[i+4:i+8]
        data = d[i+8:i+8+ln]
        if typ == b'IHDR':
            w, h, bitdepth, ctype = struct.unpack('>IIBB', data[:10])
        elif typ == b'IDAT':
            idat += data
        elif typ == b'IEND':
            break
        i += 12 + ln
    assert bitdepth == 8 and ctype in (2, 6), (path, bitdepth, ctype)
    bpp = 3 if ctype == 2 else 4
    raw = zlib.decompress(idat)
    stride = w * bpp
    out = bytearray()
    prev = bytearray(stride)
    pos = 0
    for y in range(h):
        f = raw[pos]; pos += 1
        line = bytearray(raw[pos:pos+stride]); pos += stride
        if f == 1:
            for x in range(bpp, stride):
                line[x] = (line[x] + line[x-bpp]) & 0xff
        elif f == 2:
            for x in range(stride):
                line[x] = (line[x] + prev[x]) & 0xff
        elif f == 3:
            for x in range(stride):
                a = line[x-bpp] if x >= bpp else 0
                line[x] = (line[x] + ((a + prev[x]) >> 1)) & 0xff
        elif f == 4:
            for x in range(stride):
                a = line[x-bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x-bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p-a), abs(p-b), abs(p-c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 0xff
        if bpp == 4:
            row = bytearray(w * 3)
            row[0::3] = line[0::4]; row[1::3] = line[1::4]; row[2::3] = line[2::4]
            out += row
        else:
            out += line
        prev = line
    return w, h, bytes(out)

def build_pdf(png_paths, out_path):
    objs = []
    def add(body):
        objs.append(body if isinstance(body, bytes) else body.encode())
        return len(objs)
    add('<< /Type /Catalog /Pages 2 0 R >>')                       # 1
    add('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>')         # 2
    img_ids = []
    for png in png_paths:
        w, h, rgb = png_rgb(png)
        comp = zlib.compress(rgb, 6)
        img_ids.append((w, h, comp))
    # pages 3,4 ; contents 5,6 ; images 7,8
    for i in (0, 1):
        add(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] '
            f'/Resources << /XObject << /Im{i} {7 + i} 0 R >> >> /Contents {5 + i} 0 R >>')
    for i in (0, 1):
        content = f'q {PAGE_W} 0 0 {PAGE_H} 0 0 cm /Im{i} Do Q'.encode()
        add(b'<< /Length ' + str(len(content)).encode() + b' >>\nstream\n' + content + b'\nendstream')
    for (w, h, comp) in img_ids:
        head = (f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} '
                f'/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode '
                f'/Length {len(comp)} >>\nstream\n').encode()
        add(head + comp + b'\nendstream')
    pdf = bytearray(b'%PDF-1.4\n')
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(pdf))
        pdf += f'{i} 0 obj\n'.encode() + body + b'\nendobj\n'
    xref = len(pdf)
    pdf += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode()
    for off in offsets:
        pdf += f'{off:010d} 00000 n \n'.encode()
    pdf += f'trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()
    Path(out_path).write_bytes(bytes(pdf))
    print('wrote', out_path, len(pdf))

for d, car in CARS:
    bp = Path('examples') / d / 'viewer' / 'blueprint'
    build_pdf([bp / '01.png', bp / '02.png'], Path('examples') / d / 'viewer' / f'{car}-Blueprints.pdf')
print('pdfs done')
