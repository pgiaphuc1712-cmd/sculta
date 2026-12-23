import json, re, sys
from pathlib import Path

_tmpl = Path('/tmp/regalia_layout.html')
BASE = _tmpl.read_text() if _tmpl.exists() else (Path(__file__).resolve().parent.parent / 'examples/regalia-studio/viewer/layout.html').read_text()

def corners_tw():
    out = []
    centres = {'FL': [.812, .325, 1.395], 'FR': [-.812, .325, 1.395],
               'RL': [.818, .325, -1.395], 'RR': [-.818, .325, -1.395]}
    for k, c in centres.items():
        out.append({'key': k, 'centre': c, 'axle': 'x', 'spinSign': 1,
                    'spin': [f'Tyre_{k}', f'Rim_{k}', f'Disc_{k}', f'Hub_{k}', f'Wheel_{k}', f'WheelNuts_{k}'],
                    'fixed': [f'Caliper_{k}', f'Pistons_{k}']})
    return out

def corners_ta():
    out = []
    centres = {'FL': [1.397, .353, -.779], 'FR': [1.397, .353, .779],
               'RL': [-1.397, .353, -.7915], 'RR': [-1.397, .353, .7915]}
    pre = ['Tire_', 'Rim_Barrel_', 'Rim_Centre_', 'Rim_Bolts_', 'Brake_Disc_', 'Disc_Hat_', 'Disc_Vanes_', 'Centre_Nut_', 'Drive_Pins_']
    for k, c in centres.items():
        out.append({'key': k, 'centre': c, 'axle': 'z', 'spinSign': -1,
                    'spin': [p + k for p in pre],
                    'fixed': [f'Caliper_{k}', f'Caliper_Bolts_{k}', f'Upright_{k}', f'Brake_Hose_{k}']})
    return out

CARS = {
 'tw': dict(
   title='Tidewater 63 — Car Design Studio',
   word='TIDEWATER', span='63', accent='#b87333', accentDark='#8a5420',
   sub='Tidewater racing motorcars • 63',
   logo='<path d="M2 28C12 14 22 34 32 22C42 12 52 28 61 18L61 26C52 36 42 20 32 30C22 40 12 22 2 34Z" fill="#121d2d"/><path d="M31 3L36 8.5L31 14L26 8.5Z" fill="#b87333"/><circle cx="8" cy="9" r="2.2" fill="#b87333"/><circle cx="55" cy="9" r="2.2" fill="#b87333"/>',
   stage='Tidewater 63 GT racer studio',
   canvas='Interactive 3D Tidewater 63 race car. Drag to rotate, scroll or pinch to zoom. Arrow keys orbit. Press 1 to 9 to change camera.',
   wb='2,790 mm wheelbase', L='4,639', W='2,009', H='1,302',
   systems='Tidewater · Systems',
   desc='<strong>Tidewater 63</strong> — works GT racer in teal and ivory with copper road wheels: full roll cage, front splitter, rear wing, twin hood extractors, fender louvres and brake ducts. Fixed bodywork throughout — oval-track racer with no opening panels. Modelled V8 engine revealed by the Bay view or Mechanical inspection; coilover suspension with modelled arms and dampers on every corner.',
   keys='F shows airflow · Key 9 (Bay) or the Mechanical inspection mode reveals the V8 engine · Arrow keys orbit · Keys 1–9 jump between cameras.',
   dl='Download Tidewater-63 · GLB ↓',
   swatches=[
     ('Silver Mist', '0xe9edf2', '#eef1f4', '#c3ccd4', '#7d8894'),
     ('British Green', '0x9db98a', '#7fae7a', '#2e5d3a', '#12291b'),
     ('Copper Rose', '0xe0a37e', '#e8b08a', '#a85f38', '#4d2410'),
     ('Midnight Blue', '0xa9bde0', '#7d9cc4', '#2b4470', '#101d38'),
     ('Graphite', '0x9aa0a8', '#9aa0a8', '#4a5058', '#1c1f24'),
     ('Tidewater Teal · Works livery', None, '#2e7f78', '#0d4f4a', '#062b29'),
   ],
   cfg=dict(glbName='Tidewater-63.glb', wrapY=-1.5707963267948966, deckLabel='Deck',
     corners=corners_tw(), doorKeys=[],
     panels=[], engine=dict(c=[0, .42, 1.38], ry=-1.5707963267948966, s=.85, hoseEnd=.72),
     radiator=dict(c=[0, .33, 2.02], ry=0, rx=-.15, w=1.06, h=.34),     vents=[dict(c=[.982, .66, -1.72], ry=1.8707963267948966, w=.30, h=.15),
            dict(c=[-.982, .66, -1.72], ry=-1.8707963267948966, w=.30, h=.15)],
     paintMats=['Paint_Tidewater_Clearcoat'], lamps=['Light_White', 'Light_Red'],
     shellRe='^(InnerStructure|FrontBumper|RearBumper|Fender_|Door_|DoorGlass|QuarterGlass|Hood|DeckLid|Roof|Windshield|RearWindow|CowlPanel|QuarterPanel|SideSill|SideSkirt|FrontSplitter|Spoiler|MirrorSail|Mirror_Housing|Grille_|LowerIntake|NoseBand|TailBand|Taillight_|Headlight_|RainLight|BPillarTrim|Diffuser_|Undertray|SplitterRiser|SplitterRod)',
     glassRe='Glass|Windshield|RearWindow',
     flowNames=['Grille', 'Extractors', 'Brakes', 'Sides', 'Floor'],
     flowCols=['#0474ff', '#00ac62', '#ff9600', '#e62e41', '#8a5cf6']),
 ),
 'ta': dict(
   title='Tamarack 62 — Car Design Studio',
   word='TAMARACK', span='62', accent='#a87b3f', accentDark='#7d5a26',
   sub='Tamarack motorworks • 62',
   logo='<path d="M8 35L16 14L24 35Z" fill="#121d2d"/><path d="M23 35L31.5 5L40 35Z" fill="#121d2d"/><path d="M39 35L47 14L55 35Z" fill="#121d2d"/><path d="M3 36.4h57V39H3Z" fill="#a87b3f"/><path d="M31.5 1.5L34.5 5L31.5 8.5L28.5 5Z" fill="#a87b3f"/>',
   stage='Tamarack 62 GT racer studio',
   canvas='Interactive 3D Tamarack 62 race car. Drag to rotate, scroll or pinch to zoom. Arrow keys orbit. Press 1 to 9 to change camera.',
   wb='2,794 mm wheelbase', L='4,897', W='2,102', H='1,283',
   systems='Tamarack · Systems',
   desc='<strong>Tamarack 62</strong> — fendered GT racer in racing green and ivory: louvered hood over a front radiator, full cage, splitter, ducktail spoiler and quad exhausts. Fixed bodywork throughout — oval-track racer with no opening panels. Modelled V8 engine revealed by the Bay view or Mechanical inspection; coilover suspension with modelled arms and dampers on every corner.',
   keys='F shows airflow · Key 9 (Bay) or the Mechanical inspection mode reveals the V8 engine · Arrow keys orbit · Keys 1–9 jump between cameras.',
   dl='Download Tamarack-62 · GLB ↓',
   swatches=[
     ('Graphite', '0x3a4149', '#565e68', '#2b2f36', '#101318'),
     ('Midnight Blue', '0x2f4568', '#4a6a9a', '#1d2f52', '#0a1428'),
     ('Oxblood', '0x65232c', '#8a3049', '#571222', '#26060e'),
     ('Stone', '0x8d8474', '#b5ab98', '#6e6656', '#2e2a22'),
     ('Bronze', '0x9a7038', '#c49a58', '#7d5a26', '#33230c'),
     ('Tamarack Green · Works livery', None, '#2e6b4f', '#123c28', '#081f13'),
   ],
   cfg=dict(glbName='Tamarack-62.glb', wrapY=3.141592653589793, deckLabel='Deck',
     corners=corners_ta(), doorKeys=[],
     panels=[], engine=dict(c=[1.62, .40, 0], ry=0, s=.82, hoseEnd=.58),
     radiator=dict(c=[2.08, .31, 0], ry=1.5707963267948966, w=1.20, h=.32),     vents=[dict(c=[-1.90, .70, -.978], ry=3.221592653589793, w=.32, h=.17),
            dict(c=[-1.90, .70, .978], ry=-0.08, w=.32, h=.17)],
     paintMats=['Paint_Livery', 'Paint_Black_Satin'], lamps=['LED_White', 'LED_Red'],
     shellRe='^(Body_Side|Radiator|Arch_Liner|Gap_Seals|Front_Bulkhead|Rear_Bulkhead|Front_Bumper|Rear_Bumper|Front_Fender|Door_L|Door_R|Door_Glass|Door_Cards|Quarter_Glass|Hood|Deck_Lid|Roof|Windshield|Rear_Window|Cowl|Splitter|Spoiler|Grille_|Brake_Duct|Mirror_|Window_Channel|Windshield_Banner|Side_Skirt|Diffuser|Headlight_|Taillight_|Tail_Plate|Rain_Light|Antenna|Fuel_Flap|Rear_Valance)',
     glassRe='Glass|Windshield|Rear_Window',
     flowNames=['Grille', 'Extractors', 'Brakes', 'Sides', 'Floor'],
     flowCols=['#0474ff', '#00ac62', '#ff9600', '#e62e41', '#8a5cf6']),
 ),
}

def rep(s, a, b, n=1, must=True):
    c = s.count(a)
    if must and c < n: raise SystemExit(f'MISSING ({c}<{n}): {a[:90]!r}')
    return s.replace(a, b, n) if n else s.replace(a, b)

def build(key, out):
    C = CARS[key]; s = BASE
    s = rep(s, '<title>Regalia L–08 — Car Design Studio</title>', f'<title>{C["title"]}</title>')
    s = rep(s, '#6339ec', C['accentDark'], 0); s = rep(s, '#5426da', C['accentDark'], 0)
    s = rep(s, '#5026da', C['accentDark'], 0); s = rep(s, '#552adb', C['accent'], 0)
    s = rep(s, 'aria-label="Regalia L–08 flagship saloon studio"', f'aria-label="{C["stage"]}"')
    s = rep(s, 'aria-label="Interactive 3D luxury four-door saloon. Drag to rotate, scroll or pinch to zoom. Arrow keys orbit. Press 1 to 9 or 0 to change camera."', f'aria-label="{C["canvas"]}"')
    s = rep(s, 'alt="Studio view of the Regalia model"', 'alt="Studio view of the model"')
    # logo
    s = re.sub(r'<svg class="mark" viewBox="0 0 63 40".*?</svg>',
               f'<svg class="mark" viewBox="0 0 63 40" aria-hidden="true">{C["logo"]}</svg>', s, count=1)
    s = rep(s, '<h1 class="word">REGALIA<span style="color:#b0703f">L–08</span></h1>',
            f'<h1 class="word">{C["word"]}<span style="color:{C["accent"]}">{C["span"]}</span></h1>')
    s = rep(s, '<span class="sub caps">FLAGSHIP SALOON • L–08</span>', f'<span class="sub caps">{C["sub"]}</span>')
    # topnav wording
    s = rep(s, 'title="Open bonnet · H"', 'title="Open hood · H"')
    s = rep(s, '<span>Bonnet</span>', '<span>Hood</span>')
    s = rep(s, 'title="Open boot lid · B"', 'title="Open decklid · B"')
    s = rep(s, 'aria-label="Toggle boot lid"', 'aria-label="Toggle decklid"')
    s = rep(s, '<span>Boot</span>', '<span>Deck</span>')
    # panels bar: 2 doors
    s = rep(s, '<button data-p="0">Front R</button><button data-p="1">Front L</button><button data-p="2">Rear R · coach</button><button data-p="3">Rear L · coach</button>',
            '<button data-p="0">Front R</button><button data-p="1">Front L</button>')
    # remove suite tool button
    s = re.sub(r'<button id="suite" class="tool".*?</button>', '', s, count=1)
    # remove suite panel section
    s = re.sub(r'<section id="suitePanel".*?</section>', '', s, count=1)
    # oval racer: fixed bodywork — no panel buttons, no ride-height controls
    for bid in ('hood', 'boot', 'access', 'lift'):
        s2 = re.sub(r'<button[^>]*id="%s"[^>]*>.*?</button>' % bid, '', s, count=1, flags=re.S)
        assert s2 != s, 'button not removed: ' + bid
        s = s2
    s2 = re.sub(r'<div id="panels"[^>]*>.*?</div>', '', s, count=1, flags=re.S)
    assert s2 != s, 'panels bar not removed'
    s = s2
    s2 = re.sub(r'<div class="rigLine">Ride height.*?</div><div class="smalltools" id="heights">.*?</div>', '', s, count=1, flags=re.S)
    assert s2 != s, 'heights block not removed'
    s = s2
    # remove 10th preset (Engine)
    s = rep(s, '<button class="preset" aria-pressed="false">Engine</button>', '')
    # swatches
    sw = ''.join(
        f'<button class="swatch" aria-label="{t}" title="{t}" aria-pressed="{"true" if c is None else "false"}"'
        f'{" data-color="+c if c else ""} style="--a:{a};--b:{b};--c:{cc}"></button>'
        for (t, c, a, b, cc) in C['swatches'])
    s = re.sub(r'<div class="finishes".*?</button></div>', f'<div class="finishes" role="group" aria-label="Paint color">{sw}</div></section>', s, count=1, flags=re.S)
    assert 'Regalia Teal' not in s, 'regalia swatches remained'
    assert s.count('class="swatch"') == len(C['swatches']), ('swatch count', s.count('class="swatch"'), len(C['swatches']))
    assert s.count('data-color') == len(C['swatches']) - 1, 'swatch data-color missing'
    # specs figure: drawn side elevation (inline SVG traced from geometry)
    _svgf = Path(f"examples/{'tidewater-63-studio' if key == 'tw' else 'tamarack-62-studio'}/viewer/side_elevation.svg")
    if _svgf.exists():
        s2 = re.sub(r'<div class="fig"><img alt="(?:Regalia )?orthographic elevation" src="ART"><div class="base">[^<]*</div></div>', '<div class="fig">' + _svgf.read_text() + '</div>', s, count=1)
        assert s2 != s, 'fig elevation not replaced'
        s = s2
    # paint label default
    s = rep(s, '<span id="paintlabel" class="value" aria-live="polite">Signature two-tone</span>',
            f'<span id="paintlabel" class="value" aria-live="polite">{C["swatches"][-1][0].split(" ·")[0]}</span>')
    # specs modal
    s = rep(s, 'alt="Regalia orthographic elevation"', 'alt="Orthographic elevation"', 1, False)  # fig may already be SVG
    s = rep(s, '<div class="base">3,267 mm wheelbase</div>', f'<div class="base">{C["wb"]}</div>', 1, False)
    s = rep(s, '<dt class="caps">Length</dt><dd>5,295 <small>mm</small></dd>', f'<dt class="caps">Length</dt><dd>{C["L"]} <small>mm</small></dd>')
    s = rep(s, '<dt class="caps">Width¹</dt><dd>2,044 <small>mm</small></dd>', f'<dt class="caps">Width</dt><dd>{C["W"]} <small>mm</small></dd>')
    s = rep(s, '<dt class="caps">Height</dt><dd>1,531 <small>mm</small></dd>', f'<dt class="caps">Height</dt><dd>{C["H"]} <small>mm</small></dd>')
    s = rep(s, '<span class="caps">Regalia · Systems</span>', f'<span class="caps">{C["systems"]}</span>')
    s = re.sub(r'<p><strong>Regalia L–08 flagship</strong>.*?</p>', f'<p>{C["desc"]}</p>', s, count=1, flags=re.S)
    s = rep(s, '<p>¹ Body width excluding mirrors. Overall width incl. mirrors: 2,194 mm.</p>', '')
    s = re.sub(r'<p>H opens the bonnet.*?</p>', f'<p>{C["keys"]}</p>', s, count=1, flags=re.S)
    s = rep(s, '<button class="primary" id="exportRace">Download Regalia · GLB ↓</button>', f'<button class="primary" id="exportRace">{C["dl"]}</button>')
    s = rep(s, 'alt="Regalia blueprint sheet"', 'alt="Blueprint sheet"')
    s = rep(s, 'alt="Regalia side elevation blueprint"', 'alt="Top blueprint"')
    # inject config
    cfg_js = json.dumps(C['cfg'], separators=(',', ':'))
    s = rep(s, '</head>', f'<script>window.CAR_CFG={cfg_js}</script></head>')
    assert 'Regalia' not in s, 'residual Regalia branding in layout'
    for gone in ('id="hood"', 'id="boot"', 'id="access"', 'id="lift"', 'id="heights"', 'id="panels"', 'air suspension', 'Air suspension'):
        assert gone not in s, 'residual fixed-body violation: ' + gone
    Path(out).write_text(s)
    print('built', out, len(s))

build('tw', 'examples/tidewater-63-studio/viewer/layout.html')
build('ta', 'examples/tamarack-62-studio/viewer/layout.html')
