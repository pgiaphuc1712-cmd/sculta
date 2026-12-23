"""Build Regalia.glb from the traced blueprint curves.  python3 build.py [output.glb]"""
import io, sys, time
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from curves import *
from shapes import *
from gltf import GLB
import surface as S, panels as P
from shapely.geometry import LineString

OUT = sys.argv[1] if len(sys.argv) > 1 else 'Regalia.glb'; T0 = time.time(); log = lambda *a: print(f'{time.time()-T0:6.1f}s', *a, flush=True)
G = GLB(); X, Y, Z = np.eye(3)

# ================================================================= materials
def mat(name, c, metal=0., rough=.5, coat=None, emit=None, power=1., alpha=None, two=False, tex=None, etex=None, coatr=.04):
    p = dict(baseColorFactor=[*c, 1 if alpha is None else alpha], metallicFactor=metal, roughnessFactor=rough); k = dict(pbrMetallicRoughness=p); e = {}
    if tex is not None: p['baseColorTexture'] = dict(index=tex)
    if coat: e['KHR_materials_clearcoat'] = dict(clearcoatFactor=coat, clearcoatRoughnessFactor=coatr)
    if emit: k['emissiveFactor'] = list(emit)
    if etex is not None: k['emissiveTexture'] = dict(index=etex)
    if emit and power != 1: e['KHR_materials_emissive_strength'] = dict(emissiveStrength=power)
    if alpha is not None: k['alphaMode'] = 'BLEND'
    if two: k['doubleSided'] = True
    if e: k['extensions'] = e
    G.material(name, **k)

U0, U1, V0, V1 = -2.76, 2.86, .60, 1.40
def contour_maps(w=4096, h=584):
    """The flowing contour lines drawn on the shoulders and rear pillars of the sheets."""
    x, z = np.meshgrid(np.linspace(U0, U1, w), np.linspace(V1, V0, h)); px = (U1-U0)/w
    def lines(phi, width):
        gx, gz = np.gradient(phi, px, axis=1), np.gradient(phi, (V1-V0)/h, axis=0); g = np.sqrt(gx**2+gz**2)+1e-6; d = np.abs((phi+.5) % 1-.5)/g; return np.clip((width-d)/px+.5, 0, 1)*np.clip((.42/g-width)/.004, 0, 1)
    k = lambda x0, z0, a, sx_, sz_: a*np.exp(-((x-x0)/sx_)**2-((z-z0)/sz_)**2)
    st = lambda a, b, v: np.clip((v-a)/(b-a), 0, 1)**2*(3-2*np.clip((v-a)/(b-a), 0, 1))
    top = interp(P._a[:, 0]*S_+X_, sz(P._a[:, 1]))(x[0]); top = np.where(x[0] > sx(925), interp(sx(P._b[:, 0]), sz(P._b[:, 1]))(x[0]), top)
    low = interp(sx([188,196,240,300,370,400,560,740,900,1000,1040,1100,1160,1176,1186,1240,1262]), sz([386,397,397,381,381,376,371,365,362,365,373,386,390,389,362,359,346]))(x[0])
    phi = (z-top[None])*96+k(sx(330), .905, 1.9, .20, .042)+k(sx(1080), .905, 3.6, .24, .060)+k(sx(1160), .80, 2.8, .10, .07)+.35*np.sin(x*3.1)+k(sx(215), .80, -3.2, .10, .09)
    m = st(0, .010, top[None]-z)*st(0, .016, z-low[None])*st(sx(192), sx(206), x)*(1-st(sx(1225), sx(1262), x)); a = m*(.17+.83*lines(phi, .0015))
    teal = .56+.44*a
    ph2 = (z-1.0)*52-(x-1.45)*16+k(1.60, 1.085, 5.6, .26, .055)+k(1.36, 1.17, 2.0, .2, .08)
    m2 = st(sx(1052), sx(1075), x)*(1-st(sx(1150), sx(1195), x))*st(1.005, 1.03, z)*(1-st(1.22, 1.33, z)); ivory = 1-.30*m2*lines(ph2, .0012)
    out = []
    for a_ in (teal, ivory):
        c = np.where(a_ <= .0031308, a_*12.92, 1.055*a_**(1/2.4)-.055); b = io.BytesIO(); Image.fromarray((c*255+.5).astype('uint8')).convert('RGB').save(b, 'JPEG', quality=90, subsampling=0); out.append(G.texture(b.getvalue(), 'image/jpeg'))
    return out
S_ = LENGTH/1246.; X_ = -698*S_
def screen_map():
    im = Image.new('RGB', (1536, 208), (3, 7, 10)); d = ImageDraw.Draw(im); c, w, o = (120, 205, 205), (235, 238, 232), (214, 140, 98)
    for cx, a in ((150, 210), (520, 120)):
        d.arc((cx-82, 22, cx+82, 186), 150, 390, fill=(40, 70, 74), width=7); d.arc((cx-82, 22, cx+82, 186), 150, a+110, fill=o, width=7)
        for t in np.radians(np.arange(150, 391, 20)): d.line((cx+68*np.cos(t), 104+68*np.sin(t), cx+60*np.cos(t), 104+60*np.sin(t)), fill=w, width=2)
        d.rectangle((cx-24, 92, cx+24, 100), fill=w); d.rectangle((cx-14, 112, cx+14, 116), fill=c)
    d.rounded_rectangle((250, 26, 420, 182), 12, outline=(40, 72, 76), width=2)
    for i, y in enumerate((60, 84, 108, 132)): d.line((268, y, 400-i*22, y), fill=c if i else w, width=5)
    d.rounded_rectangle((690, 20, 1110, 188), 14, fill=(9, 20, 24))
    for k in range(9): d.line([(690+j, 40+k*17+14*np.sin(j/60+k*.7)) for j in range(2, 418, 6)], fill=(26, 62, 66), width=2)
    d.line([(720, 170), (790, 128), (870, 134), (950, 82), (1080, 48)], fill=o, width=6, joint='curve'); d.ellipse((940, 72, 960, 92), fill=w)
    for i in range(3):
        d.rounded_rectangle((1140+i*126, 24, 1252+i*126, 108), 12, fill=(12, 27, 31)); d.ellipse((1180+i*126, 44, 1212+i*126, 76), outline=c, width=4)
    d.rounded_rectangle((1140, 122, 1504, 184), 12, fill=(12, 27, 31)); d.line((1164, 153, 1400, 153), fill=(50, 90, 94), width=6); d.line((1164, 153, 1300, 153), fill=o, width=6)
    b = io.BytesIO(); im.save(b, 'PNG', optimize=True); return G.texture(b.getvalue(), 'image/png')
t_teal, t_ivory = contour_maps(); t_scr = screen_map()
TEAL, IVORY = '01 | Regalia teal', '02 | ivory two-tone'
mat(TEAL, np.array([.0062, .0500, .0560])/.56, .42, .30, 1., tex=t_teal, two=True); mat(IVORY, (.80, .715, .56), .06, .32, 1., tex=t_ivory, two=True)
def side_uv(v): return np.stack([(v[:, 0]-U0)/(U1-U0), 1-(v[:, 2]-V0)/(V1-V0)], 1)
G.uvmap[TEAL] = side_uv; G.uvmap[IVORY] = side_uv
COPPER, BRIGHT, GLOSS, SATIN = '03 | satin copper', '04 | bright metal', '05 | gloss black', '06 | satin black'
mat(COPPER, (.66, .300, .165), 1., .24, two=True); mat(BRIGHT, (.86, .87, .88), 1., .15, two=True); mat(GLOSS, (.006, .008, .010), .2, .16, 1., two=True); mat(SATIN, (.013, .015, .017), .1, .62, two=True)
MESH = '07 | dark mesh'; mat(MESH, (.10, .115, .125), .85, .34, two=True)
LED, DRL, TAIL, AMBER = '08 | headlight LED', '08 | daytime light', '09 | tail light', '10 | indicator amber'
mat(LED, (.82, .95, 1.), 0, .3, emit=(.82, .95, 1.), power=2.3); mat(DRL, (.82, .95, 1.), 0, .3, emit=(.82, .95, 1.), power=1.7); mat(TAIL, (.85, .012, .010), 0, .25, emit=(1., .012, .010), power=2.2); mat(AMBER, (.75, .16, .02), 0, .2, 1., emit=(.9, .22, .02), power=.25)
CRYSTAL = '11 | crystal'; mat(CRYSTAL, (.90, .93, .96), .55, .05, 1.)
RUBBER, BRONZE, DARKW, DISC = '12 | tyre', '13 | bronze blade', '14 | dark wheel', '14 | brake disc'
mat(RUBBER, (.012, .012, .013), 0, .83, two=True); mat(BRONZE, (.66, .330, .200), 1., .22, two=True); BLADE = '13 | dark bronze'; mat(BLADE, (.150, .085, .060), 1., .30, two=True); mat(DARKW, (.030, .029, .030), .8, .36, two=True); mat(DISC, (.33, .34, .36), 1., .34)
GLASS, DARKGLASS, LENS, SMOKE = '15 | cabin glass', '15 | panoramic glass', '16 | clear lens', '16 | smoked lens'
mat(GLASS, (.010, .022, .026), .1, .05, 1., alpha=.44, two=True); mat(DARKGLASS, (.004, .008, .011), .2, .05, 1., alpha=.86, two=True); mat(LENS, (.55, .66, .74), 0, .03, 1., alpha=.13, two=True); mat(SMOKE, (.10, .06, .06), 0, .04, 1., alpha=.24, two=True)
HIDE, DARKHIDE, CARPET, SCREEN, MIRROR = '17 | ivory leather', '18 | dark teal leather', '19 | carpet', '20 | display', '21 | mirror glass'
mat(HIDE, (.43, .345, .245), 0, .56, two=True); mat(DARKHIDE, (.014, .034, .038), 0, .58, two=True); mat(CARPET, (.016, .022, .024), 0, .95, two=True); mat(SCREEN, (.004, .006, .008), .1, .10, 1., emit=(1, 1, 1), power=1.1, etex=t_scr); mat(MIRROR, (.80, .84, .87), 1., .025)
ENGINE, ENGCOV, AMBIENT = '25 | engine alloy', '26 | engine cover', '24 | ambient light'
mat(ENGINE, (.40, .41, .43), 1., .38, two=True); mat(ENGCOV, (.045, .050, .055), .55, .42, two=True); mat(AMBIENT, (.02, .02, .02), 0., .4, emit=(1., .72, .38), power=0.)
DISPLAY = '27 | rear display'; mat(DISPLAY, (.010, .020, .030), .1, .25, 1., emit=(.55, .75, .80), power=.7)
STEEL = '28 | suspension steel'; mat(STEEL, (.30, .31, .33), .9, .42, two=True)

# ================================================================= scene graph
root = G.node('Regalia'); sprung = G.node('SprungBody', parent=root); side_n = {'R': G.node('Side_Right', parent=sprung), 'L': G.node('Side_Left', parent=sprung, scale=[1, 1, -1])}; centre = G.node('Centreline', parent=sprung); cabin = G.node('Cabin', parent=sprung)
HOODX = float(tx(488)); _hp = S.cast(np.array([[HOODX, 0., 1.75]]), -Z, 0, 1.2)[0]; HOOD = np.array([HOODX, 0., float(_hp[2])-.015])
HINGE = dict(doorF=np.array([float(sx(499)), .945, .55]), doorR=np.array([float(sx(1040)), .950, .55]), hood=HOOD); BOOT = np.array([1.985, 0, 1.020]); nodes = {}
for s_ in 'RL':
    for d, k in (('doorF', 'F'), ('doorR', 'R')): nodes[d, s_] = G.node(f'Door_{k}{s_}', t=HINGE[d], parent=side_n[s_])
nodes['boot'] = G.node('Boot', t=BOOT, parent=sprung); bl = {'R': nodes['boot'], 'L': G.node('Boot_Left', parent=nodes['boot'], scale=[1, 1, -1])}
nodes['hood'] = G.node('Hood', t=HOOD, parent=sprung); nodes['hoodL'] = G.node('Hood_Left', parent=nodes['hood'], scale=[1, 1, -1]); count = [0, 0]; EXEC = {}
def add(name, material, m, group='body', both=True):
    """Place a part. both=True mirrors it to the left-hand side as well."""
    v, n, t = m
    if len(t) == 0: return
    o = HINGE.get(group, BOOT if group == 'boot' else np.zeros(3))
    if material in G.uvmap: uv = G.uvmap[material](v)
    else: uv = None
    i = G.mesh(name, v-o, n, t, material, uv); count[0] += 1; count[1] += len(t)*(2 if both else 1)
    for s_ in ('RL' if both else 'R'):
        par = (nodes['hood'] if s_ == 'R' else nodes['hoodL']) if group == 'hood' else nodes[group, s_] if group in HINGE else bl[s_] if group == 'boot' else (side_n[s_] if both else (cabin if group == 'cabin' else centre)); G.node(f'{name}_{s_}' if both else name, i, parent=par)

# ================================================================= body panels
V, T = P.body(.022); N = S.normal(V); g, r = P.classify(V[T].mean(1)); log('body cut', len(V), 'vertices', len(T), 'triangles'); V[V[:, 1] < 1e-7, 1] = 0
def patch(sel, off=0., depth=0., within=None):
    v, n, t = V, N, T[sel]; out = [P.sub(v+n*off, t, n)]
    if depth: out.append(P.skirt(v+n*off, n, t, depth, within=None if within is None else T[within]))
    return join(*out)
flush = np.isin(r, ['teal', 'cream', 'handle'])
for q in ('body', 'hood', 'doorF', 'doorR', 'boot'):
    whole = flush & (g == q)
    for k, m_ in (('teal', TEAL), ('cream', IVORY), ('handle', TEAL)):
        s_ = whole & (r == k)
        if s_.any(): add(f'Skin_{q}_{k}', m_, patch(s_, 0, .013, whole), q)
    b = g == q
    for k, m_, o, d, nm in (('bright', BRIGHT, .0014, .010, 'Trim'), ('copper', COPPER, .0012, .012, 'Trim'), ('hgap', BRIGHT, -.0010, .004, 'Trim'), ('sideglass', GLASS, -.0025, 0, 'Glass'), ('pillar', GLOSS, -.0015, .004, 'Trim'), ('black', GLOSS, -.0005, .012, 'Trim'),
        ('gap', SATIN, -.0125, 0, 'Seal'), ('plate', GLOSS, .001, .006, 'Trim'), ('roofglass', DARKGLASS, -.0015, 0, 'Glass'), ('sunroof', DARKGLASS, -.0015, 0, 'Glass'), ('windshield', GLASS, -.0015, 0, 'Glass'), ('backlight', GLASS, -.0015, 0, 'Glass'),
        ('drl', DRL, -.0030, .004, 'Lamp'), ('lensF', LENS, -.0012, 0, 'Lamp'), ('lensR', SMOKE, -.0012, 0, 'Lamp'), ('under', SATIN, 0, 0, 'Chassis')):
        s_ = b & (r == k)
        if s_.any(): add(f'{nm}_{q}_{k}', m_, patch(s_, o, d), q)
    if q.startswith('door'):  # inner side of the window frame
        s_ = b & np.isin(r, ['copper', 'pillar']); add(f'Skin_{q}_frame', SATIN, patch(s_, -.016, .010), q)
# recesses: dark pocket behind every opening
HOUSE = '14 | lamp housing'; mat(HOUSE, (.20, .21, .22), .9, .30, two=True); LIP = dict(lensF=.0071, ventin=.0087, outlet=.0087, slot=.0131, fins=.0131)
for k, o, m_ in (('lensF', .052, GLOSS), ('intake', .036, SATIN), ('slot', .034, SATIN), ('ventin', .026, SATIN), ('lensR', .044, HOUSE), ('bar', .020, GLOSS), ('fins', .034, SATIN), ('outlet', .055, SATIN)):
    for q in ('body', 'doorF', 'boot'):
        s_ = (r == k) & (g == q)
        if s_.any(): add(f'Pocket_{k}_{q}', m_, join(P.sub(V-N*o, T[s_], N), P.skirt(V-N*LIP.get(k, .0126), N, T[s_], o-LIP.get(k, .0126))), q)
s_ = (r == 'gap') & (g == 'boot'); s2 = P.C['boot'].inside(V[T].mean(1), .0035) & (r == 'gap'); add('Seal_boot_channel', SATIN, P.skirt(V, N, T[s2 | (g == 'boot')], .085))
log('panels')

# ================================================================= placement helpers
nose = lambda y, z: S.cast(np.stack([np.full(len(y), -3.0), y, z], 1), X, 0, 1.45)
tail = lambda y, z: S.cast(np.stack([np.full(len(y), 3.0), y, z], 1), -X, 0, 1.2)
flank = lambda x, z: S.cast(np.stack([x, np.full(len(x), 1.25), z], 1), -Y, 0, .9)
lid = lambda x, y: S.cast(np.stack([x, y, np.full(len(x), 1.75)], 1), -Z, 0, 1.2)
def on(fn, uv, step=.012):
    """Sample a polyline in a drawing view and drop it on the body."""
    l = LineString(uv); m = max(3, int(l.length/step)+1); q = np.array([l.interpolate(t).coords[0] for t in np.linspace(0, l.length, m)]); p = fn(q[:, 0], q[:, 1]); k = ~np.isnan(p[:, 0]); return p[k], S.normal(p[k])
frame = lambda n, up=Z: (unit(np.cross(up, n)), unit(np.cross(n, np.cross(up, n))), n)

# ---- headlights: four LED blocks each side, 2 x 3 cells per block
for i, (a, b) in enumerate([(450.7, 389), (478, 393.8), (505.6, 398.4), (533.2, 402.8)]):
    p, n = on(nose, P.front([(a, b), (a+.5, b)])); p, n = p[0], unit(n[0]*.62-X*.38); u, w, n = frame(n); u = unit(u-.16*np.sign(u[1])*-w*-1); o = p-n*.019+w*.003; sh = .22
    q = lambda hw, hh, cu=0, cv=0: rounded([(cu-hw+sh*(cv-hh)*-1, cv-hh), (cu+hw+sh*(cv-hh)*-1, cv-hh), (cu+hw-sh*(cv+hh), cv+hh), (cu-hw-sh*(cv+hh), cv+hh)], min(hw, hh)*.42)
    f = 1 if u[1] < 0 else -1; fl = lambda s: s*[f, 1]
    add(f'Lamp_block_{i}', DARKW, slab(fl(q(.0335, .0285)), o-n*.012, u, w, n, .012, .05)); add(f'Lamp_bezel_{i}', BRIGHT, slab(fl(q(.0355, .0305)), o-n*.018, u, w, n, .0165, .02))
    add(f'Lamp_led_{i}', LED, join(*[slab(fl(q(.0125, .0066, (c-.5)*.0305-sh*(d-1)*.0178, (d-1)*.0178)), o, u, w, n, .0035, .15) for c in (0, 1) for d in (0, 1, 2)]))
# ---- grilles
def hatch(poly, pitch, ang, fn, off, w, t, clip=.004, step=.02):
    from shapely.geometry import Polygon; from shapely import affinity
    g_ = Polygon(poly).buffer(-clip); c = g_.centroid; L = 1.6; out = []
    for d in np.arange(-L/2, L/2, pitch):
        l = affinity.rotate(LineString([(c.x-L, c.y+d), (c.x+L, c.y+d)]), ang, origin=c).intersection(g_)
        for s in getattr(l, 'geoms', [l]):
            if s.is_empty or s.length < .006: continue
            p, n = on(fn, np.array(s.coords), step)
            if len(p) > 2: out.append(rail(p, n, w, t, off, cap=False))
    return join(*out)
half = lambda poly: np.asarray(P.Polygon(poly).buffer(0).intersection(P.shapely.box(0, 0, 2, 2)).exterior.coords)
inner = lambda k, d: np.asarray(P.C[k].p.buffer(-d).exterior.coords)
IN, SL = inner('intake', .008), half(inner('slot', 0))
for k, poly, p_ in (('intake', IN, .0125), ('slot', SL, .0105)):
    for a in (28, -28): add(f'Trim_{k}_mesh{a}', MESH, hatch(poly, p_, a, nose, -.020-(a > 0)*.001, .0011, .0022))
def between(a, b, f): a, b = spline(a, n=6), spline(b, n=6); return a*(1-f)+b*f
for f in (.27, .52, .77): p, n = on(nose, P.front(between([(441,449),(480,456),(540,469),(560,479),(577,503)], [(446,499),(480,504),(520,507),(550,509),(577,510)], f))); add(f'Trim_intake_vane{int(f*100)}', BRIGHT, rail(p, n, .0019, .008, -.016))
p, n = on(nose, P.front([(436,527),(520,529.6),(620,532.3),(704,533)])); add('Trim_slot_vane', MESH, rail(p, n, .0018, .008, -.015))
q = np.array([(403,539.6),(415,540.2),(440,541),(500,542.4),(600,544.6),(704,545.6)]); p, n = on(nose, P.front(q)); w = np.interp(p[:, 1][::1], fy(q[:, 0])[::-1], np.array([.0012,.004,.006,.0075,.009,.0095])[::-1]); n = unit(n*[1, 1, .1])
add('Trim_front_blade', BRIGHT, rail(p, n, w, .019, -.004, bev=.0025))
# ---- nose badge and bonnet spine
p, n = on(nose, [(0, .552), (0, .622)], .006); s = np.linspace(-1, 1, len(p)); add('Trim_nose_badge', BRIGHT, rail(p, n, .0052*np.sqrt(np.maximum(1-s**4, .02)), .006, -.001), both=False)
x = np.linspace(tx(203), tx(431), 60); p = lid(x, np.zeros(60)); n = S.normal(p); u = np.linspace(0, 1, 60); w = (.0035+.0165*u)*np.sqrt(np.clip((1-u)/.05, 0, 1))+.0004; add('Skin_bonnet_spine', TEAL, rail(p, n, w+.002, .0050, -.001, bev=.0042), 'hood', False)
# ---- fender vent slats
for a, b in (((408.5, 379), (420.5, 398)), ((421.5, 379), (431.5, 394.5)), ((434.5, 379), (443, 389))):
    p, n = on(flank, P.side([a, b])); t = unit(np.gradient(p, axis=0)); add(f'Trim_vent_slat{int(a[0])}', BRIGHT, rail(p, n, .0052, .013, -.017))
# ---- rear lamps
for i, (a, b, s) in enumerate([(379, 345, 1.30), (388, 381, 1.18)]):
    p, n = on(tail, P.rlamp([(a, b), (a+.4, b)])); p, n = p[0], unit(n[0]*.72+X*.28); u, w, n = frame(n); o = p-n*.034
    ring = np.array([(np.cos(t)*.0250*s*(1+.12*np.cos(2*t)), np.sin(t)*.0265*s) for t in np.radians([0, 52, 100, 180, 232, 280])]); ap = o+n*.026+u*.004+w*.003
    fl = lambda q, z: o+q[:, :1]*u+q[:, 1:]*w+z*n; a_, b_ = fl(ring, .004), fl(ring*.52+[.002, .001], .021); j = np.roll(np.arange(6), -1)
    add(f'Lamp_crystal_{i}', CRYSTAL, orient(join(flat(np.stack([a_, a_[j], b_[j], b_], 1)), flat(np.stack([b_, b_[j], np.repeat(ap[None], 6, 0)], 1)))))
    add(f'Lamp_tail_core_{i}', TAIL, slab(ring*1.16, o-n*.004, u, w, n, .006, .10))
LR = spline([(377,309.5),(364,315.5),(355,324),(351.5,334),(357,353),(364,375),(374,391),(386,398.5),(401,402.5)])
p, n = on(tail, P.rlamp(LR), .008); add('Lamp_tail_guide', TAIL, rail(p, n, .0026, .007, -.013)); add('Trim_lamp_rail', COPPER, rail(p-n*.022, n, .0100, .004, 0))
p, n = on(tail, P.rlamp(spline([(366,322),(362,334),(366,352),(372,370)])), .008); add('Lamp_indicator', AMBER, rail(p, n, .0045, .010, -.026))
BAR = P.C['barR'].p.buffer(-.0045)
def inbar(z_, x0, x1): return P.rear([(x0, z_), (x1, z_)])
def split_bar(name, m_, z_, x0, x1, w, t, off):
    p, n = on(tail, inbar(z_, x0, x1), .010); lidside = P.f_boot(p) < -.004; bod = P.f_boot(p) > .006
    for k, sel in (('boot', lidside), ('body', bod)):
        if sel.sum() > 2: add(f'{name}_{k}', m_, rail(p[sel], n[sel], w, t, off), k)
split_bar('Trim_bar_upper', BRIGHT, 344.2, 417, 536, .0028, .009, -.014); split_bar('Lamp_tail_bar', TAIL, 349.6, 419, 531, .0024, .008, -.013); split_bar('Trim_bar_copper', COPPER, 355.8, 421, 524, .0078, .010, -.014); split_bar('Trim_bar_lower', BRIGHT, 363, 423, 517, .0020, .008, -.014)
# ---- lower rear: fins, outlets, lid badge
FI = half(inner('fins', 0)); xs = np.linspace(.004, .485, 34); fan = []
for y0 in xs:
    top, bot = rz(567.5), rz(581.8); y1 = y0*.86; l = LineString([(y0, top), (y1, bot)]).intersection(P.Polygon(FI))
    if l.is_empty or l.length < .012: continue
    p, n = on(tail, np.array(l.coords), .010); fan.append(rail(p, unit(n*[1, .3, .3]), .0011, .022, -.026))
add('Trim_diffuser_fins', MESH, join(*fan))
for f in (.33, .66): p, n = on(tail, P.rear(between([(376,583),(400,581.5),(470,581),(483,584)], [(370,596),(410,596.5),(452,595.5),(478,590)], f))); add(f'Trim_outlet_vane{int(f*100)}', MESH, rail(p, n, .0016, .020, -.040))
p, n = on(tail, [(0, .952), (0, .986)], .006); add('Trim_lid_badge_v', BRIGHT, rail(p, n, .0017, .003, 0), 'boot', False)
for z_ in (.965, .973):
    for s_ in (1, -1): p, n = on(tail, [(s_*.006, z_), (s_*.026, z_)], .006); add(f'Trim_lid_badge_{int(z_*1000)}{s_}', BRIGHT, rail(p, n, .0013, .003, 0), 'boot', False)
log('lamps and trim')

# ================================================================= mirrors
def mshell(p):
    q = (p-np.array([-.512, .985, 1.080]))/np.array([.108, .112, .072]); e = (np.abs(q[:, 0])**2.3+np.abs(q[:, 1])**2.6+np.abs(q[:, 2]*(1+.18*q[:, 1]))**2.5)**(1/2.45)-1; return smax(e*.075, p[:, 0]+.446+(p[:, 1]-.985)*.10, .014)
lo, hi = (-.64, .855, .99), (-.42, 1.115, 1.17); zc = lambda p: 1.068+(p[:, 1]-.985)*.03
add('Skin_mirror_cap', TEAL, iso(lambda p: smax(mshell(p), zc(p)+.0022-p[:, 2], .003), lo, hi, .008), 'doorF'); add('Trim_mirror_line', BRIGHT, iso(lambda p: smax(mshell(p)+.0012, np.abs(p[:, 2]-zc(p))-.0019, .0015), lo, hi, .0050, keep=.5), 'doorF')
add('Trim_mirror_base', GLOSS, iso(lambda p: smin(smax(mshell(p), p[:, 2]-zc(p)+.0022, .003), smin(capsule(p*[1, 1, 1.5], (-.545, .935, 1.022*1.5), (-.575, .885, .998*1.5), .024, .026), rbox(p, (-.565, .880, .992), (.052, .020, .011), .009), .02), .014), (-.66, .83, .955), (-.42, 1.115, 1.09), .008), 'doorF')
mc = np.array([-.4455, .985, 1.079]); mn = unit(np.array([1., .10, 0])); mu, mw, mn = frame(mn); add('Mirror_glass', MIRROR, slab(rounded([(-.082, -.046), (.082, -.050), (.086, .042), (-.074, .050)], .03), mc-mn*.002, mu, mw, mn, .0032, .02), 'doorF')

# ================================================================= wheels
def tyre():
    nt, ys = 300, np.r_[np.linspace(-.1185, .1185, 41)]; a = np.arange(nt+1)*2*np.pi/nt; A, Yy = np.meshgrid(a, ys, indexing='ij'); gr = np.zeros_like(A)
    for y0, w in ((-.078, .0045), (-.027, .0050), (.027, .0050), (.078, .0045)): gr = np.maximum(gr, .0065*np.clip((w-np.abs(Yy-y0))/.0018, 0, 1))
    ph = (A*60/(2*np.pi)+np.abs(Yy)*9+(Yy > 0)*.5) % 1; gr = np.maximum(gr, .0042*np.clip((.13-np.abs(ph-.5))/.05, 0, 1)*(np.abs(Yy) > .033)*(np.abs(np.abs(Yy)-.078) > 0))
    ph2 = (A*60/(2*np.pi)-Yy*7) % 1; gr = np.maximum(gr, .003*np.clip((.10-np.abs(ph2-.5))/.05, 0, 1)*(np.abs(Yy) < .020)); R = TIRE_R-.0065*np.abs(Yy/.1185)**3.2-gr
    v = np.stack([R*np.cos(A), Yy, R*np.sin(A)], -1); k = len(ys); i, j = np.meshgrid(np.arange(nt), np.arange(k-1), indexing='ij'); q = (i*k+j).ravel(); t = np.vstack([np.stack([q, q+1, q+k+1], 1), np.stack([q, q+k+1, q+k], 1)])
    dA = np.gradient(v, axis=0); dA[0] = dA[-1] = .5*(v[1]-v[-2]); n = unit(np.cross(dA, np.gradient(v, axis=1))); n *= np.sign((n*v*[1, 0, 1]).sum(-1, keepdims=True)); tread = orient((v.reshape(-1, 3), n.reshape(-1, 3), t))
    r0 = TIRE_R-.0065; wall = [(.300,.112),(.3035,.121),(.309,.1265),(.313,.1262),(.3145,.1295),(.330,.1385),(.3415,.1405),(.3425,.1395),(.344,.1405),(.3535,.1360),(.3605,.1290),(r0,.1185)]
    return join(tread, lathe([(a_, -b_) for a_, b_ in wall][::1], 120, 40), lathe(wall[::-1], 120, 40))
def loft(sec):
    """Skin of a swept closed section; smooth along the sweep, crisp across it."""
    sec = np.asarray(sec); m, k = sec.shape[:2]; out = []
    for j in range(k):
        a, b = sec[:, j], sec[:, (j+1) % k]; n = unit(np.cross(np.gradient(a, axis=0), b-a)); c = sec.mean(1); n *= np.sign(((.5*(a+b)-c)*n).sum(1).mean()); q = np.arange(m-1); out.append((np.vstack([a, b]), np.vstack([n, n]), np.vstack([np.stack([q, q+1, q+1+m], 1), np.stack([q, q+1+m, q+m], 1)])))
    return orient(join(*out))
def blades(count=20):
    face, body = [], []; r_ = np.linspace(.0800, .2885, 18); u = (r_-r_[0])/(r_[-1]-r_[0]); th = .06*u+.36*u**2.2; y = .102+.020*u**1.5-.012*np.sin(np.pi*u)
    w = .0085+.0125*u**.9+.004*np.exp(-(u/.1)**2); lead = .30
    for i in range(count):
        a = th+2*np.pi*i/count; er = np.stack([np.cos(a), 0*a, np.sin(a)], 1); et = np.stack([-np.sin(a), 0*a, np.cos(a)], 1); q = lambda s, d: er*r_[:, None]+et*(s*w)[:, None]+Y*(y+d)[:, None]
        z0 = 0*w; face.append(loft(np.stack([q(-1.0, z0-.0022), q(-.86, z0+.0004), q(-lead, z0+.0004), q(-.12, z0-.0030)], 1))); body.append(loft(np.stack([q(-1.0, z0-.0024), q(-.12, z0-.0028), q(1.05, z0-.0150-.006*u), q(1.05, z0-.036), q(-1.0, z0-.036)], 1)))
    return join(*face), join(*body)
bf, bb = blades()
WH = [('Tyre', RUBBER, tyre()), ('Wheel_blade_edge', BRONZE, bf), ('Wheel_blade', BLADE, bb),
 ('Wheel_lip', BRONZE, lathe([(.2860,.112),(.2885,.1205),(.2935,.1240),(.2985,.1240),(.3015,.1215),(.3020,.112)][::-1], 144)), ('Wheel_barrel', DARKW, join(lathe([(.300,-.118),(.3015,-.112),(.286,-.098),(.278,-.05),(.284,.06),(.287,.113)], 120), lathe([(.2865,.113),(.2995,.113),(.3015,-.112)][::-1], 72))),
 ('Wheel_hub', BRONZE, lathe([(.0815,.060),(.0820,.0985),(.0790,.1050),(.0665,.1065),(.0650,.1035),(.0560,.1035)][::-1], 96)), ('Wheel_hub_ring', DARKW, lathe([(.0562,.1040),(.0530,.1070),(.0495,.1040)][::-1], 96)), ('Wheel_cap', GLOSS, lathe([(.0500,.1020),(.0480,.1100),(.0440,.1120),(.0002,.1135)][::-1], 96)),
 ('Wheel_cap_ring', BRONZE, lathe([(.0450,.1118),(.0438,.1136),(.0412,.1138),(.0400,.1126)][::-1], 96)), ('Wheel_disc', DISC, join(lathe([(.120,.010),(.196,.010),(.198,.012),(.198,.036),(.196,.038),(.120,.038)][::-1], 120), lathe([(.045,.050),(.112,.046),(.121,.030)][::-1], 72))), ('Wheel_shield', SATIN, lathe([(.190,-.010),(.284,-.030)][::-1], 72))]
WM = [(nm, G.mesh(nm, *m[:2], m[2], mt), len(m[2])) for nm, mt, m in WH]
def caliper(p):
    rr, a = np.hypot(p[:, 0], p[:, 2]), np.arctan2(p[:, 2], p[:, 0]); d = smax(np.abs(rr-.176)-.037, np.abs(p[:, 1]-.024)-.050, .02); return smax(smax(d, (np.abs(a-.35)-.42)*rr, .02), -(smax(np.abs(p[:, 1]-.024)-.018, rr-.203, .004)), .004)
CM = G.mesh('Caliper', *caliper_m[:2], caliper_m[2], COPPER) if (caliper_m := iso(caliper, (.05, -.04, -.06), (.23, .09, .19), .007)) else None
for tag, xi in (('F', 0), ('R', 1)):
    for s_, sg in (('R', 1), ('L', -1)):
        c = (WHEEL_X[xi], sg*TRACK_Y, WHEEL_Z); w_ = G.node(f'Wheel_{tag}{s_}', t=c, parent=root); f_ = G.node(f'WheelSide_{tag}{s_}', parent=w_, scale=None if sg > 0 else [1, 1, -1])
        for nm, i, k in WM: G.node(f'{nm}_{tag}{s_}', i, parent=f_); count[1] += k
        k_ = G.node(f'Caliper_{tag}{s_}', t=c, parent=root); G.node(f'Brake_caliper_{tag}{s_}', CM, parent=k_, scale=[1 if xi == 0 else -1, 1, sg]); count[1] += len(caliper_m[2])
def wellliner(cx):
    a = np.linspace(0, np.pi, 41); R = ARCH_R+.010; zb = lambda x_: float(belly_z(x_))+.006; q = np.vstack([[(cx+R, zb(cx+R))], np.stack([cx+R*np.cos(a), WHEEL_Z+R*np.sin(a)], 1), [(cx-R, zb(cx-R))]]); m = len(q); o = np.array([cx, WHEEL_Z]); nn = unit(o-q); nn[0] = (-1, 0); nn[-1] = (1, 0)
    e = lambda y: np.stack([q[:, 0], np.full(m, y), q[:, 1]], 1); n3 = np.stack([nn[:, 0], 0*nn[:, 0], nn[:, 1]], 1); k = np.arange(m-1); tube_ = orient((np.vstack([e(.600), e(.984)]), np.vstack([n3, n3]), np.vstack([np.stack([k, k+1, k+1+m], 1), np.stack([k, k+1+m, k+m], 1)])))
    back = orient((np.vstack([e(.600), [[cx, .600, WHEEL_Z]]]), np.repeat(Y[None], m+1, 0), np.stack([k, k+1, np.full(m-1, m)], 1))); return join(tube_, back)
for c, k in zip(WHEEL_X, 'FR'): add(f'Chassis_well_{k}', SATIN, wellliner(c))
log('wheels')

# ================================================================= engine bay (V12)
def xform(m, R, t):
    v, n, tr = m; R = np.asarray(R, float); return (v@R.T+np.asarray(t, float), n@R.T, tr)
def rotX(a):
    a = np.radians(a); return np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]])
def rotZ(a):
    a = np.radians(a); return np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
add('Bay_floor', SATIN, box((-1.78, 0, .235), (.66, .46, .025)), 'body', False)
add('Bay_wing', DARKW, box((-1.85, .50, .48), (.55, .030, .27)), 'body')
add('Bay_wing_top', SATIN, box((-1.88, .50, .765), (.48, .045, .016)), 'body')
add('Bay_side_front', DARKW, box((-2.25, .48, .50), (.14, .030, .24)), 'body')
add('Engine_block', ENGINE, iso(lambda p: rbox(p, (-1.78, 0, .56), (.335, .195, .165), .045), (-2.16, -.24, .36), (-1.40, .24, .76), .013, keep=.5), 'body', False)
add('Engine_sump', SATIN, box((-1.78, 0, .385), (.26, .13, .055)), 'body', False)
def bank(p, top=False):
    q = p-np.array([-1.78, .115, .68]); a = np.radians(32); y = q[:, 1]*np.cos(a)-q[:, 2]*np.sin(a); z = q[:, 1]*np.sin(a)+q[:, 2]*np.cos(a); r = np.stack([q[:, 0], y, z], 1)
    return rbox(r, (0, 0, .072 if top else 0), (.292, .048, .013) if top else (.315, .105, .070), .012 if top else .030)
add('Engine_bank', ENGCOV, iso(bank, (-2.14, .02, .50), (-1.42, .36, .94), .012, keep=.5), 'body')
add('Engine_bank_top', COPPER, iso(lambda p: bank(p, True), (-2.10, .06, .58), (-1.46, .34, .96), .011, keep=.5), 'body')
add('Engine_plenum', ENGINE, iso(lambda p: rbox(p, (-1.78, 0, .715), (.30, .085, .045), .030), (-2.12, -.11, .65), (-1.44, .11, .79), .012, keep=.5), 'body', False)
_tr = lathe([(.013, 0), (.016, .020), (.020, .042), (.027, .058), (.031, .066)], 40)
add('Engine_trumpets', BRIGHT, join(*[xform(_tr, rotX(68), (-1.78+dx, .105, .715)) for dx in np.linspace(-.25, .25, 6)]), 'body')
add('Engine_exhaust', ENGINE, tube(np.array([(-2.06, .24, .52), (-1.95, .265, .47), (-1.78, .27, .45), (-1.60, .265, .47), (-1.47, .24, .52)]), .026, 10), 'body')
add('Engine_hose', SATIN, tube(np.array([(-2.05, .07, .68), (-2.20, .11, .61), (-2.32, .13, .56)]), .024, 10), 'body')
add('Bay_radiator', DARKW, box((-2.36, 0, .56), (.035, .40, .20)), 'body', False)
add('Bay_radiator_mesh', MESH, box((-2.401, 0, .56), (.004, .38, .18)), 'body', False)
_fan = lathe([(.002, -.014), (.105, -.014), (.118, -.004), (.118, .004), (.105, .014), (.002, .014)], 48)
add('Bay_fan', SATIN, xform(_fan, rotZ(-90), (-2.30, .19, .56)), 'body')
add('Engine_pulley', ENGCOV, xform(lathe([(.002, -.030), (.070, -.030), (.075, 0), (.070, .030), (.002, .030)], 48), rotZ(-90), (-2.13, 0, .56)), 'body', False)
add('Engine_airbox', SATIN, box((-2.02, .40, .62), (.16, .09, .10)), 'body')
add('Engine_tank', ENGINE, xform(lathe([(.001, 0), (.045, 0), (.050, .05), (.045, .11), (.020, .13), (.001, .135)], 36), rotX(90), (-1.55, .42, .45)), 'body')
add('Bay_brace', DARKW, tube(np.array([(-1.46, -.50, .74), (-1.46, 0, .79), (-1.46, .50, .74)]), .021, 10), 'body', False)
add('Engine_badge', COPPER, box((-1.78, 0, .763), (.05, .028, .004)), 'body', False)
log('engine')

# ================================================================= door cards, jambs and cabin
side_p = lambda poly, d: np.asarray(P.Polygon(P.side(poly)).buffer(-d).exterior.coords)
far = lambda p: (p[:, 1] > .42) & (p[:, 0] > -1.4) & (p[:, 0] < 1.9)
cF, cR = P.Region(side_p(P.DOOR_F, .026), P.SIDE, far, h=.02), P.Region(side_p(P.DOOR_R, .026), P.SIDE, far, h=.02); aF, aR = P.Region(side_p(P.DOOR_F, .050), P.SIDE, far, h=.02), P.Region(side_p(P.DOOR_R, .050), P.SIDE, far, h=.02)
belt = P.Func(lambda p: p[:, 2]-.985, far, h=.02); mid = P.Func(lambda p: p[:, 2]-(.735+.03*(p[:, 0])), far, h=.02); rin = P.Region(np.asarray(P.Polygon(P.ROOF).buffer(-.045).exterior.coords), P.PLAN, lambda p: p[:, 2] > .92, h=.02); wl = P.Func(lambda p: P.f_well(p)-.02, lambda p: (p[:, 1] > .5) & (p[:, 2] < .9), h=.02)
v2, t2 = P.body(.040, [cF, cR, aF, aR, belt, mid, rin, wl]); n2 = S.normal(v2); c2 = v2[t2].mean(1); ins = lambda q: q.inside(c2)
sh2 = lambda sel, off, d=0.: join(P.sub(v2-n2*off, t2[sel], n2), *([P.skirt(v2-n2*off, n2, t2[sel], d)] if d else []))
jamb = (c2[:, 0] > -1.24) & (c2[:, 0] < 1.95) & (c2[:, 2] > .22) & (c2[:, 1] > .45) & ~ins(aF) & ~ins(aR) & ~(np.nan_to_num(rin(c2), nan=9.) < 0) & ~ins(wl) & ~((c2[:, 0] < -.95) & (c2[:, 2] > .98)) & ~((c2[:, 0] > 1.75) & (c2[:, 2] < 1.1))
add('Cabin_jamb', SATIN, sh2(jamb, .030, .03))
bel = c2[:, 2] < .985
for q, c_, xh, xa in (('doorF', cF, (-.80, .08), (-.50, .02)), ('doorR', cR, (.32, 1.05), (.50, .98))):
    s_ = ins(c_) & bel; up = c2[:, 2] > .735+.03*c2[:, 0]; add(f'Cabin_{q}_upper', DARKHIDE, sh2(s_ & up, .052, -.040), q); add(f'Cabin_{q}_lower', HIDE, sh2(s_ & ~up, .056, -.044), q)
    x = np.linspace(*xh, 24); p = flank(x, .800+.02*x); n = S.normal(p); add(f'Cabin_{q}_inlay', COPPER, rail(p-n*.0535, -n, .006, .003), q)
    pa = flank(x, .862+.02*x); na = S.normal(pa); add(f'Cabin_{q}_ambient', AMBIENT, rail(pa-na*.0545, -na, .0042, .0022), q)
    pa = flank(np.array(xa), np.array([.70, .72])); ya = float(pa[:, 1].min())-.088; add(f'Cabin_{q}_armrest', HIDE, iso(lambda p: rbox(p, (np.mean(xa), ya, .665), (abs(xa[1]-xa[0])/2, .040, .030), .026), (xa[0]-.05, ya-.06, .61), (xa[1]+.05, ya+.06, .72), .012), q)
    p = flank(x[14:21], .855+.02*x[14:21]); n = S.normal(p); add(f'Cabin_{q}_pull', BRIGHT, rail(p-n*.054, -n, .008, .012), q)
C_ = lambda nm, m_, m, both=False: add(f'Cabin_{nm}', m_, m, 'cabin' if not both else 'body', both)
C_('floor', CARPET, box((0, 0, .222), (1.205, .845, .026))); C_('sill', SATIN, box((0, .875, .275), (1.19, .045, .070)), True); C_('sill_plate', BRIGHT, box((-.36, .893, .3462), (.42, .016, .0012)), True); C_('sill_plate_rear', BRIGHT, box((.55, .893, .3462), (.30, .016, .0012)), True)
C_('firewall', SATIN, box((-1.205, 0, .58), (.02, .80, .34))); C_('bulkhead', DARKHIDE, box((1.47, 0, .66), (.03, .66, .40))); C_('shelf', DARKHIDE, box((1.755, 0, 1.050), (.31, .70, .012)))
def seat(p, wide=0., part='all'):
    q = np.abs(p[:, 1:2]); s = np.hstack([p[:, :1], q, p[:, 2:]]); b = 2*np.pi/.062; W = .25+wide
    c = tilt(s, (0, 0, 0), 5); base = rbox(c, (0, 0, -.02), (.27, W, .082), .055); ins_ = np.clip((W-.095-c[:, 1])/.02, 0, 1)
    base += .0035*ins_*(1+np.cos(b*c[:, 0]))*(c[:, 2] > .02); base = smin(base, capsule(c, (-.215, W-.028, .045), (.20, W-.028, .055), .046), .035)
    k = tilt(s, (.235, 0, .02), -23); ins2 = np.clip((W-.095-k[:, 1])/.02, 0, 1); back = rbox(k, (.035, 0, .300), (.062, W-.008, .335), .055)+.0035*ins2*(1+np.cos(b*k[:, 2]))*(k[:, 0] < .0)*(k[:, 2] < .60)
    back = smin(back, capsule(k, (-.030, W-.040, .10), (-.012, W-.045, .52), .044), .04); hd = rbox(k, (.018, 0, .745), (.046, .128, .083), .042); post = capsule(k, (.03, .055, .60), (.03, .055, .70), .008)
    if part == 'cushion': return base
    if part == 'back': return np.minimum(np.minimum(back, hd), post)
    return np.minimum(np.minimum(smin(base, back, .035), hd), post)
def shell_(p): k = tilt(p, (.235, 0, .02), -23); return smax(rbox(k, (.085, 0, .30), (.028, .235, .31), .026), -.0, .001)
fs = iso(seat, (-.31, -.31, -.13), (.64, .31, .86), .0125, keep=.42); fb = iso(shell_, (.10, -.27, -.05), (.60, .27, .70), .014, keep=.35)
sm, bm = G.mesh('Seat', *fs[:2], fs[2], HIDE), G.mesh('Seat_back', *fb[:2], fb[2], DARKHIDE)
fc = iso(lambda p: seat(p, 0., 'cushion'), (-.31, -.31, -.13), (.34, .31, .30), .0125, keep=.42); bk = iso(lambda p: seat(p, 0., 'back'), (.02, -.27, -.08), (.60, .27, .88), .0125, keep=.42)
PIV = np.array([.235, 0., .020]); cm = G.mesh('Seat_cushion', *fc[:2], fc[2], HIDE); bkm = G.mesh('Seat_backrest', bk[0]-PIV, bk[1], bk[2], HIDE)
fr = iso(lambda p: smin(rbox(p, (0, 0, -.085), (.030, .19, .085), .026), rbox(p, (.012, 0, -.055), (.016, .14, .030), .012), .010), (-.06, -.22, -.20), (.06, .22, .02), .011, keep=.5)
frm = G.mesh('Footrest', *fr[:2], fr[2], HIDE)
tb = iso(lambda p: smin(smin(rbox(p, (0, 0, .100), (.011, .175, .100), .010), capsule(p, (0, -.16, -.004), (0, .16, -.004), .015), .006), rbox(p, (.010, 0, .196), (.014, .175, .010), .006), .006), (-.05, -.20, -.03), (.05, .20, .23), .010, keep=.45)
tbm = G.mesh('Table', *tb[:2], tb[2], DARKHIDE); _tbi = box((.0135, 0, .100), (.0012, .11, .07)); tbi = G.mesh('Table_inlay', *_tbi[:2], _tbi[2], COPPER)
du, dw, dn = frame(np.array([1., 0., 0.])); dp = rounded([(-.185, -.12), (.185, -.12), (.185, .12), (-.185, .12)], .018); dc = np.array([.018, 0., .130])
dscr = slab(dp, dc+dn*.001, du, dw, dn, .0012, .002); dbod = join(slab(dp, dc-dn*.010, du, dw, dn, .010, .004), tube(np.array([[0., 0., 0.], dc-dn*.014]), .011, 8))
dm = G.mesh('Display', *dbod[:2], dbod[2], GLOSS); dsm = G.mesh('Display_screen', *dscr[:2], dscr[2], DISPLAY)
for nm, x_, y_ in (('FL', -.06, -.395), ('FR', -.06, .395), ('RL', .80, -.375), ('RR', .80, .375)):
    k = G.node(f'Seat_{nm}', t=(x_, y_, .475), parent=cabin)
    if nm[0] == 'F':
        G.node(f'Cabin_seat_{nm}', sm, parent=k); count[1] += len(fs[2]); G.node(f'Cabin_seatback_{nm}', bm, parent=k); count[1] += len(fb[2])
        tp = G.node(f'Table_{nm}', t=(.375, 0., .10), parent=k); G.node(f'Cabin_table_{nm}', tbm, parent=tp); G.node(f'Cabin_table_inlay_{nm}', tbi, parent=tp); EXEC[f'table_{nm}'] = tp; count[1] += len(tb[2])
        dpiv = G.node(f'Display_{nm}', t=(.375, 0., .34), parent=k); G.node(f'Display_body_{nm}', dm, parent=dpiv); G.node(f'Display_screen_{nm}', dsm, parent=dpiv); EXEC[f'display_{nm}'] = dpiv; count[1] += len(dbod[2])
    else:
        G.node(f'Cabin_seat_{nm}', cm, parent=k); count[1] += len(fc[2])
        bp = G.node(f'Seatback_{nm}', t=PIV, parent=k); G.node(f'Cabin_seatback_{nm}', bkm, parent=bp); count[1] += len(bk[2]); EXEC[f'recline_{nm}'] = bp
        fp = G.node(f'Footrest_{nm}', t=(-.235, 0., -.020), parent=k); G.node(f'Cabin_footrest_{nm}', frm, parent=fp); count[1] += len(fr[2]); EXEC[f'footrest_{nm}'] = fp
    C_(f'seatbase_{nm}', SATIN, box((x_, y_, .315), (.21, .19, .075)))
C_('dash', DARKHIDE, iso(lambda p: smin(rbox(tilt(p, (-.84, 0, .90), 6), (0, 0, 0), (.235, .805, .058), .05), rbox(p, (-.86, 0, .70), (.17, .80, .17), .06), .05), (-1.12, -.83, .50), (-.56, .83, 1.0), .018, keep=.35)); C_('dash_pad', HIDE, iso(lambda p: rbox(p, (-.690, 0, .765), (.022, .79, .046), .020), (-.73, -.83, .70), (-.65, .83, .83), .010))
C_('dash_inlay', COPPER, box((-.6655, 0, .8215), (.004, .785, .0035))); C_('dash_ambient', AMBIENT, box((-.661, 0, .792), (.003, .72, .005)))
sn = unit(np.array([1., 0, .28])); su, sw, sn = frame(sn); so = np.array([-.598, -.115, .930]); hw, hh = .50, .066
C_('screen_body', GLOSS, slab(rounded([(-hw-.008, -hh-.008), (hw+.008, -hh-.008), (hw+.008, hh+.008), (-hw-.008, hh+.008)], .016), so-sn*.016, su, sw, sn, .015, .01))
q = np.array([(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]); v = so+q[:, :1]*su+q[:, 1:]*sw+sn*.0006; lr = 1 if su[1] > 0 else -1; uv = np.array([(.5+lr*a/hw/2, .5-b/hh/2) for a, b in q]); m = orient((v, np.repeat(sn[None], 4, 0), np.array([[0, 1, 2], [0, 2, 3]])))
i = G.mesh('Cabin_display', *m[:2], m[2], SCREEN, uv); G.node('Cabin_display', i, parent=cabin)
C_('console', DARKHIDE, iso(lambda p: smin(rbox(p, (-.15, 0, .43), (.50, .125, .165), .045), rbox(tilt(p, (-.60, 0, .66), 38), (0, 0, -.02), (.13, .12, .07), .04), .06), (-.82, -.16, .22), (.40, .16, .84), .015, keep=.4)); C_('console_inlay', COPPER, box((-.30, 0, .5965), (.17, .072, .0022))); C_('console_top', GLOSS, box((-.30, 0, .5985), (.160, .062, .0022))); C_('console_ambient', AMBIENT, box((-.28, .126, .572), (.20, .003, .004)), True)
C_('armrest', HIDE, iso(lambda p: rbox(p, (.13, 0, .615), (.20, .108, .034), .030), (-.10, -.14, .56), (.36, .14, .67), .012)); C_('rear_console', DARKHIDE, iso(lambda p: rbox(p, (.90, 0, .43), (.42, .108, .165), .04), (.45, -.14, .24), (1.35, .14, .62), .015, keep=.4)); C_('rear_inlay', COPPER, box((.72, 0, .5965), (.14, .066, .0022))); C_('rear_armrest', HIDE, iso(lambda p: rbox(p, (1.06, 0, .610), (.18, .098, .030), .026), (.85, -.13, .56), (1.27, .13, .66), .012))
wc, wn = np.array([-.440, -.390, .905]), unit(np.array([.90, 0, .43])); wu, ww, wn = frame(wn); L_ = lambda p: np.stack([(p-wc)@wu, (p-wc)@ww, (p-wc)@wn], 1)
C_('steering_rim', DARKHIDE, iso(lambda p: np.hypot(np.hypot(L_(p)[:, 0], L_(p)[:, 1])-.180, L_(p)[:, 2])-.0155, wc-.23, wc+.23, .0095)); C_('steering_hub', DARKHIDE, iso(lambda p: smin(rbox(L_(p), (0, -.004, -.014), (.066, .050, .022), .02), rbox(L_(p), (0, 0, -.012), (.176, .013, .007), .006), .02), wc-.21, wc+.21, .0095))
for s_ in (1, -1): C_(f'steering_trim{s_}', COPPER, slab(rounded([(-.046, -.004), (.046, -.004), (.046, .004), (-.046, .004)], .003), wc+wu*s_*.112+wn*-.0052, wu, ww, wn, .0022, .02))
C_('column', SATIN, tube(np.linspace(wc-wn*.03, wc-wn*.24, 5), .034, 20)); rm = np.array([-.395, 0, 1.300]); C_('mirror', GLOSS, iso(lambda p: np.minimum(rbox(p, rm, (.013, .128, .033), .012), capsule(p, rm+[-.01, 0, .02], (-.44, 0, 1.352), .009)), rm-[.08, .15, .05], rm+[.04, .15, .08], .008)); C_('mirror_face', MIRROR, slab(rounded([(-.118, -.026), (.118, -.026), (.118, .026), (-.118, .026)], .012), rm+[.0128, 0, 0], *frame(X), .0012, .01))
BP = np.array([(1.73,-.725),(2.10,-.725),(2.30,-.665),(2.42,-.590),(2.485,-.42),(2.505,0),(2.485,.42),(2.42,.590),(2.30,.665),(2.10,.725),(1.73,.725)])
C_('boot_floor', CARPET, slab(BP, np.array([0, 0, .445]), X, Y, Z, .012)); a_ = np.c_[BP, np.full(len(BP), .45)]; hz = np.interp(BP[:, 0], [1.73, 2.10, 2.30, 2.42, 2.505], [1.02, 1.00, .92, .74, .655]); b_ = np.c_[BP, hz]; j = np.roll(np.arange(len(BP)), -1); C_('boot_walls', CARPET, flat(np.stack([a_, a_[j], b_[j], b_], 1)))
s_ = (g == 'boot') & flush; v, n, t = P.sub(V-N*.022, T[s_], N); add('Skin_boot_liner', SATIN, (v, n, t), 'boot')
s_ = (g == 'hood') & flush; v, n, t = P.sub(V-N*.022, T[s_], N); add('Skin_hood_liner', SATIN, (v, n, t), 'hood')
log('cabin')


# ================================================================= air suspension (Strata-style linkage)
def _tube(a, b, r, n=10): return tube([np.asarray(a, float), np.asarray(b, float)], r, n)
_BEL = [(.030, 0.), (.046, .012), (.052, .026), (.040, .040), (.052, .054), (.040, .068), (.052, .082), (.040, .096), (.052, .110), (.040, .124), (.052, .138), (.046, .152), (.030, .164)]
def _link_parts(kind, L):
    """Pivot-local geometry: mount at origin, ball joint at (0, L, 0), +Y along the arm."""
    if kind == 'arm':
        return [('Wishbone', STEEL, join(_tube((-.17, 0, 0), (0, L, 0), .0155, 8), _tube((.17, 0, 0), (0, L, 0), .0155, 8))),
                ('Brace', STEEL, _tube((-.075, L*.56, 0), (.075, L*.56, 0), .009, 8))]
    Lb = L*.46; bel = move(lathe([(r, y*Lb/.164) for r, y in _BEL], 28), (0, L*.32, 0))
    return [('Damper_body', GLOSS, _tube((0, 0, 0), (0, L*.36, 0), .027, 14)),
            ('Piston_rod', BRIGHT, _tube((0, L*.30, 0), (0, L, 0), .011, 10)),
            ('AIR_bellows', RUBBER, bel),
            ('Collar_low', STEEL, move(lathe([(.049, 0.), (.049, .018)], 20), (0, L*.32-.009, 0))),
            ('Collar_top', STEEL, move(lathe([(.049, 0.), (.049, .018)], 20), (0, L*.32+Lb-.009, 0))),
            ('Yoke_arm', STEEL, _tube((-.055, L, 0), (.055, L, 0), .013, 8)),
            ('Yoke_base', STEEL, _tube((-.05, 0, 0), (.05, 0, 0), .013, 8))]
RIDE_LINKS = []
for xi, axle in enumerate(WHEEL_X):
    for s_, sg in (('R', 1), ('L', -1)):
        tag = f"{'F' if xi == 0 else 'R'}{s_}"
        i_ = G.mesh(f'Spindle_{tag}', *_tube((axle, sg*.70, WHEEL_Z), (axle, sg*.855, WHEEL_Z), .027, 12), STEEL); G.node(f'Spindle_{tag}', i_, parent=root); count[0] += 1
        i_ = G.mesh(f'Upright_{tag}', *box((axle, sg*.712, .465), (.034, .017, .145)), STEEL); G.node(f'Upright_{tag}', i_, parent=root); count[0] += 1
        for kind, lname, M, B in [('arm', 'Lower', (axle, sg*.44, .44), (axle, sg*.70, .35)),
                                  ('arm', 'Upper', (axle, sg*.46, .68), (axle, sg*.70, .60)),
                                  ('damper', 'Damper', (axle, sg*.56, .84 if xi == 0 else .88), (axle, sg*.64, .371))]:
            M, B = np.array(M, float), np.array(B, float); L0 = float(np.linalg.norm(B-M)); A0 = B-M
            th0 = float(np.degrees(np.arctan2(A0[2], A0[1])))
            piv = G.node(f'{lname}_{tag}', t=M, parent=root, rot=[0., 0., 0., 1.])  # rotation set below via _q (defined in clips section? no - placeholder replaced)
            RIDE_LINKS.append((piv, M, B, L0, th0))
            for nm, mt, geo in _link_parts(kind, L0):
                gi = G.mesh(f'{nm}_{tag}', *geo, mt); G.node(f'{nm}_{tag}', gi, parent=piv); count[0] += 1; count[1] += len(geo[2])
log('air suspension')

# ================================================================= clips and output
q = lambda ax, deg: [*(np.sin(np.radians(deg)/2)*np.array(ax)), float(np.cos(np.radians(deg)/2))]; tt = np.linspace(0, 1.6, 25); e = tt/1.6; e = e*e*(3-2*e)
for piv, M, B, L0, th0 in RIDE_LINKS: G.nodes[piv]['rotation'] = q((1, 0, 0), th0)
G.animate('Doors', [(nodes[d, s_], 'rotation', [q((0, 1, 0), -a*k) for k in e]) for d, a in (('doorF', -60), ('doorR', 62)) for s_ in 'RL'], tt); G.animate('Boot', [(nodes['boot'], 'rotation', [q((0, 0, 1), 58*k) for k in e])], tt)
G.animate('Hood', [(nodes['hood'], 'rotation', [q((0, 0, 1), -42*k) for k in e])], tt)
EX = [(EXEC[f'recline_{nm}'], 'rotation', [q((0, 0, 1), -14*k) for k in e]) for nm in ('RL', 'RR')]
EX += [(EXEC[f'footrest_{nm}'], 'rotation', [q((0, 0, 1), -65*k) for k in e]) for nm in ('RL', 'RR')]
EX += [(EXEC[f'table_{nm}'], 'rotation', [q((0, 0, 1), -85*k) for k in e]) for nm in ('FL', 'FR')]
EX += [(EXEC[f'display_{nm}'], 'rotation', [q((0, 0, 1), -18*k) for k in e]) for nm in ('FL', 'FR')]
G.animate('Executive', EX, tt)
RIDE_H = [0., .045, 0., -.035, 0.]; RK = [(sprung, 'translation', [[0., h, 0.] for h in RIDE_H])]
for piv, M, B, L0, th0 in RIDE_LINKS:
    T_, R_, S_ = [], [], []
    for h in RIDE_H:
        Mh = M+np.array([0., 0., h]); A = B-Mh; T_.append([float(Mh[0]), float(Mh[2]), float(-Mh[1])]); R_.append(q((1, 0, 0), float(np.degrees(np.arctan2(A[2], A[1]))))); S_.append([1., 1., float(np.linalg.norm(A))/L0])
    RK += [(piv, 'translation', T_), (piv, 'rotation', R_), (piv, 'scale', S_)]
G.animate('Ride', RK, [0., 1., 2., 3., 4.])
bb = [V.min(0), V.max(0)]; G.save(OUT, dict(source='Regalia Blueprints: side, front, plan, rear and two perspective sheets', scale='overall length set to 5.300 m; sheets carry no dimension values', length_m=round(float(bb[1][0]-bb[0][0]), 3), width_m=round(2*float(bb[1][1]), 3), height_m=round(float(bb[1][2]), 3)))
import os; log('saved', OUT, f'{os.path.getsize(OUT)/1e6:.1f} MB', count[0], 'unique parts', count[1], 'triangles drawn'); print('L', bb[1][0]-bb[0][0], 'W', 2*bb[1][1], 'H', bb[1][2], 'WB', WHEEL_X[1]-WHEEL_X[0])
