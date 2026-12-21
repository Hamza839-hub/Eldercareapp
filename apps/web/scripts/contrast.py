"""Checks every text/background pair the console uses, for all six looks, straight from src/designs.css.
Run: python apps/web/scripts/contrast.py"""
import re, sys, pathlib
css = pathlib.Path(__file__).resolve().parent.parent.joinpath('src', 'designs.css').read_text(encoding='utf-8')
def lum(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
def ratio(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
PAIRS = [  # (text, background, minimum)
 ('text','surface',4.5),('text2','surface',4.5),('muted','surface',4.5),('muted','bg',4.5),('muted','sunken',4.5),('text','bg',4.5),
 ('aink','surface',4.5),('aink','asoft',4.5),('okink','oksoft',4.5),('warnink','warnsoft',4.5),('badink','badsoft',4.5),('purpleink','purplesoft',4.5),
 ('text2','neutral',4.5),('onaccent','accent',4.5),('onok','okfill',4.5),
 ('sbtext','sbbg',4.5),('sbmuted','sbbg',4.5),('sbactivetext','sbactivebg',4.5),('arttext','artbg',4.5),('artmuted','artbg',4.5),
 ('line2','surface',3.0),('line2','sunken',3.0),('line2','bg',3.0),  # the edge of a form field must be visible (WCAG 1.4.11)
]
bad = 0
for design in ('premium', 'playful', 'editorial'):
    for mode in ('light', 'dark'):
        m = re.search(r"html\[data-design='%s'\]\[data-theme='%s'\],\s*html\[data-theme='%s'\] \[data-preview='%s'\] \{(.*?)\n\}" % (design, mode, mode, design), css, re.S)
        tok = dict(re.findall(r'--d-([a-z0-9]+): (#[0-9A-Fa-f]{6});', m.group(1)))
        # translucent tokens: composite over the sidebar colour, as the browser paints them
        for k, r, g, bl, al in re.findall(r'--d-([a-z0-9]+): rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\);', m.group(1)):
            if k in ('sbactivebg', 'sbhover'):
                base = tok['sbbg'].lstrip('#'); al = float(al)
                mix = [round(int(c) * al + int(base[i:i+2], 16) * (1 - al)) for c, i in zip((r, g, bl), (0, 2, 4))]
                tok[k] = '#%02X%02X%02X' % tuple(mix)
        fails = [(a, b, round(ratio(tok[a], tok[b]), 2), need) for a, b, need in PAIRS if ratio(tok[a], tok[b]) < need]
        # white on the solid emergency fill
        w = ratio('#FFFFFF', tok['sos'])
        if w < 4.5: fails.append(('white', 'sos', round(w, 2), 4.5))
        print(f"{design}/{mode}: {'ok' if not fails else fails}")
        bad += len(fails)
print('all pairs pass' if not bad else f'{bad} FAILING')
sys.exit(1 if bad else 0)
