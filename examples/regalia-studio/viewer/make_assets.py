"""Generate the four images pack.py embeds into the studio page.

Usage: python3 make_assets.py [renders_dir] [blueprints_dir] [out_dir]
Defaults assume the folders used while building the Regalia archive.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

renders = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/home/user/work/package/renders')
blue = Path(sys.argv[2]) if len(sys.argv) > 2 else Path('/home/user/work/regalia')
out = Path(sys.argv[3]) if len(sys.argv) > 3 else Path(__file__).resolve().parent
out.mkdir(parents=True, exist_ok=True)

# Beauty.jpg — studio poster (front three-quarter render)
im = Image.open(renders / 'p_f34.png').convert('RGB')
im.save(out / 'Beauty.jpg', quality=88, subsampling=1)
print('Beauty.jpg', (out / 'Beauty.jpg').stat().st_size)

# Elevation.png — orthographic side render for the Model specs sheet
im = Image.open(renders / 'p_side.png').convert('RGB')
im.save(out / 'Elevation.png', optimize=True)
print('Elevation.png', (out / 'Elevation.png').stat().st_size)

# 02.png — source side-elevation blueprint
im = Image.open(blue / 'regalia_blueprint_side.png').convert('RGB')
im.thumbnail((1600, 1600))
im.save(out / '02.png', optimize=True)
print('02.png', (out / '02.png').stat().st_size)

# 01.png — composite blueprint sheet (side / front / rear / plan)
F = '/home/user/work/venv/lib/python3.11/site-packages/matplotlib/mpl-data/fonts/ttf/DejaVuSans-Bold.ttf'
try:
    font = ImageFont.truetype(F, 54)
    font_t = ImageFont.truetype(F, 84)
    font_s = ImageFont.truetype(F, 44)
except Exception:
    font = font_t = font_s = ImageFont.load_default()
def thumb(name, w):
    s = Image.open(blue / name).convert('RGB')
    return s.resize((w, round(w * s.height / s.width)), Image.LANCZOS)
W, M, LH, GAP = 2400, 70, 76, 44
full_w = W - 2 * M
half_w = (W - 3 * M) // 2
side, front, rear, plan = (thumb('regalia_blueprint_side.png', full_w), thumb('regalia_blueprint_front.png', half_w),
                           thumb('regalia_blueprint_rear_v4.png', half_w), thumb('regalia_blueprint_top_v3.png', full_w))
H = 210 + (LH + side.height) + GAP + (LH + front.height) + GAP + (LH + plan.height) + 110
sheet = Image.new('RGB', (W, H), (8, 22, 40))
d = ImageDraw.Draw(sheet)
d.rectangle([18, 18, W - 19, H - 19], outline=(90, 170, 220), width=3)
d.text((M, 40), 'REGALIA — FOUR-DOOR GRAN TURISMO', fill=(150, 210, 245), font=font_t)
d.text((M, 142), 'Source blueprint sheets · Side · Front · Rear · Plan', fill=(110, 160, 200), font=font)
def row(label, img, x, y):
    d.text((x, y), label, fill=(150, 210, 245), font=font)
    sheet.paste(img, (x, y + LH))
    return y + LH + img.height
y = row('SIDE ELEVATION', side, M, 210) + GAP
y2 = row('FRONT ELEVATION', front, M, y)
row('REAR ELEVATION', rear, M + half_w + M, y)
y = y2 + GAP
y = row('PLAN VIEW', plan, M, y)
d.text((M, y + 26), 'Scale: overall length set to 5,300 mm (sheets carry no dimension values)', fill=(110, 160, 200), font=font_s)
sheet.save(out / '01.png', optimize=True)
print('01.png', (out / '01.png').stat().st_size, sheet.size)
