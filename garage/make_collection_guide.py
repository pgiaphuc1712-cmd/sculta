#!/usr/bin/env python3
"""Regenerate '00 - Collection Guide.pdf' (Car Design Studio — Project Archives).

Replicates the original one-page A4 guide layout/fonts/colours, extended from
COLLECTION 01-08 to 01-11: entries 01-08 keep their ORIGINAL/UPDATED Drive
links, 09 Regalia / 10 Tidewater-63 / 11 Tamarack-62 get a single ARCHIVE
button linking to their archive ZIPs in the Project Archives folder.
Pure stdlib. Run from repo root: python3 garage/make_collection_guide.py
Writes deliverables/00 - Collection Guide.pdf
"""
import zlib
from pathlib import Path

W, H = 595, 842  # A4 portrait, points
BLUE = '0 .22 .68'
DARK = '.04 .09 .16'
GREY = '.42 .5 .57'
RULE = '.8 .85 .88'

def drive(fid):
    return f'https://drive.google.com/file/d/{fid}/view'

# (number name, descriptor, [(label, file_id), ...])
ENTRIES = [
    ('VESPER K-04', 'RIFT livery',
     [('ORIGINAL', '1fg3o-tkHHPprj3bBFKMHolrFOxdfwFLL'), ('UPDATED', '1Zi7SMg2EUDWyNLO6oaotf5kk6_Ho0hZj')]),
    ('VANE 02', 'KAIRO livery',
     [('ORIGINAL', '1fg3o-tkHHPprj3bBFKMHolrFOxdfwFLL'), ('UPDATED', '1xl84jUGYja9RSEfFaa-3hRHtXNXuD32N')]),
    ('AERIS R-09', 'Track hypercar',
     [('ORIGINAL', '1IBAqtCBjldTfQIcDVk5FH3jFJOvwQQGr'), ('UPDATED', '1fKdR7FSb099WuQxkGxIkJt3Gxx1uMtWx')]),
    ('NOCTIS G-12', 'Front-engine GT',
     [('ORIGINAL', '1Fyf2l31TmS8XOyklmnzIJLuVabnnUsD7'), ('UPDATED', '12tNU3VdJV1vyYHFrNqMHtroHtdlvKPEf')]),
    ('SOLA S-06', 'Open speedster',
     [('ORIGINAL', '1Ex-av6roJQNehB8UkvyITLXjv4xUoHH9'), ('UPDATED', '1kWj0hneh15L-GpG-JC-6GmvUE8Jwb32a')]),
    ('LUMEN C-05', 'Pop-up headlights',
     [('ORIGINAL', '1DFEsz1Nj7q6w0iiN-9mllsTRr5n-_bA0'), ('UPDATED', '1AbUs3-QcdjPusxyog3Ss1E-M8ASe-xdC')]),
    ('STRATA X-03', 'Rally raid',
     [('ORIGINAL', '1ROCuXS7yC6cHyX5s4As0FaQsjsimdst9'), ('UPDATED', '1p3fFzvyHKrBxlwsWSUTDdBl-2a1w_8JW')]),
    ('FORMA P-16', 'Serviceable track car',
     [('ORIGINAL', '1pU_EIa_VX4JkNXWVoCpZ9T85QtiLGVKt'), ('UPDATED', '18r_Gny8uRLvn2okBiyPISQ1CPrW1k4mr')]),
    ('REGALIA L-08', 'Four-door Gran Turismo',
     [('ARCHIVE', '1JHQv1mKXc-jtJwgH01tJF9ltXygZG2k4')]),
    ('TIDEWATER 63', 'Oval-track GT racer',
     [('ARCHIVE', '1OVn-kVnN-pEzwHC_lH_UQvdR3e2t7bMy')]),
    ('TAMARACK 62', 'Fendered oval racer',
     [('ARCHIVE', '1K6zCypfMrty_jOPEtaUAO5nhImBZBqwO')]),
]

def esc(s):
    return s.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')

def text(x, y, font, size, color, s):
    return f'q BT 1 0 0 1 {x} {y} Tm /{font} {size} Tf {color} RG {color} rg [({esc(s)})] TJ ET Q\n'

def rule(y):
    return f'q 40 {y} m 555 {y} l .7 w {RULE} RG S Q\n'

def button(x, y, w, h, fill, label, label_x):
    return (f'q {x} {y} {w} {h} re h {fill} RG {fill} rg B Q\n'
            + text(label_x, y + 9, 'F1', 9, '1 1 1', label))

def main():
    out = []
    out.append(text(40, 797, 'F1', 10, BLUE, 'CAR DESIGN STUDIO    /    COLLECTION 01 - 11'))
    out.append(text(40, 751, 'F1', 26, DARK, 'Project archives'))
    out.append(text(40, 727, 'F2', 10, DARK, 'Eleven cars  /  select an archive to open it in Google Drive'))
    out.append(rule(702))
    annots = []  # (rect, uri)
    pitch = 50
    for i, (name, desc, links) in enumerate(ENTRIES):
        y = 680 - pitch * i
        out.append(text(40, y, 'F1', 11, BLUE, f'{i + 1:02d}'))
        out.append(text(83, y + 2, 'F1', 14, DARK, name))
        out.append(text(83, y - 15, 'F2', 9, GREY, desc))
        by = y - 17
        if len(links) == 2:
            (l1, f1), (l2, f2) = links
            out.append(button(347, by, 93, 26, DARK, l1, 359))
            out.append(button(448, by, 93, 26, BLUE, l2, 460))
            annots.append(([347, by, 440, by + 26], drive(f1)))
            annots.append(([448, by, 541, by + 26], drive(f2)))
        else:
            label, fid = links[0]
            out.append(button(347, by, 194, 26, BLUE, label, 425))
            annots.append(([347, by, 541, by + 26], drive(fid)))
        out.append(rule(y - 28))
    out.append(text(40, 108, 'F1', 10, BLUE, 'OFFLINE VIEWING'))
    out.append(text(40, 88, 'F2', 10, DARK, 'Download and extract a ZIP, then open its Studio HTML in a WebGL browser.'))
    out.append(text(40, 71, 'F2', 9, GREY, 'Vesper and Vane share an original archive. Noctis original is Series II.'))
    out.append(text(40, 56, 'F2', 9, GREY, 'FORMA II includes Scarlatto, Polaris and Kintsugi in Studio.'))
    content = ''.join(out).encode()

    objs = []
    def add(body):
        objs.append(body if isinstance(body, bytes) else body.encode())
        return len(objs)
    add('<< /Type /Catalog /Pages 2 0 R >>')                                  # 1
    add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')                          # 2
    annot_refs = ' '.join(f'{7 + i} 0 R' for i in range(len(annots)))
    add(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] '
        f'/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> '
        f'/Contents 6 0 R /Annots [{annot_refs}] >>')                         # 3
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')  # 4
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')       # 5
    comp = zlib.compress(content, 9)
    add(b'<< /Length ' + str(len(comp)).encode() + b' /Filter /FlateDecode >>\nstream\n' + comp + b'\nendstream')  # 6
    for rect, uri in annots:
        r = ' '.join(str(v) for v in rect)
        add(f'<< /Type /Annot /Subtype /Link /Rect [{r}] /Border [0 0 0] '
            f'/A << /S /URI /URI ({esc(uri)}) >> >>')
    pdf = bytearray(b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(pdf))
        pdf += f'{i} 0 obj\n'.encode() + body + b'\nendobj\n'
    xref = len(pdf)
    pdf += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode()
    for off in offsets:
        pdf += f'{off:010d} 00000 n \n'.encode()
    pdf += f'trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()
    out_path = Path('deliverables') / '00 - Collection Guide.pdf'
    out_path.parent.mkdir(exist_ok=True)
    out_path.write_bytes(bytes(pdf))
    print('wrote', out_path, len(pdf), 'links:', len(annots))

if __name__ == '__main__':
    main()
