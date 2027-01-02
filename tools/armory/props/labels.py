# Step 1. python labels.py <work folder>
# Paints the markings that go on the ammo cans and the rifle case: stencils, paper label, hazard diamond, stickers.
import sys, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
out = sys.argv[1]; random.seed(4)
def font(px, name='bahnschrift.ttf', bold=True):
    f = ImageFont.truetype(name, px)
    if bold and name.startswith('bahn'): f.set_variation_by_name('Bold Condensed')
    return f
def fit(d, box, text, name='bahnschrift.ttf', bold=True, fill=(0, 0, 0, 255), left=False):
    x0, y0, x1, y1 = box; px = int((y1 - y0) * 1.1)
    while px > 6:
        f = font(px, name, bold); b = d.textbbox((0, 0), text, font=f)
        if b[2] - b[0] <= x1 - x0 and b[3] - b[1] <= y1 - y0: break
        px -= 1
    x = x0 if left else (x0 + x1 - (b[2] - b[0])) / 2
    d.text((x - b[0], (y0 + y1 - (b[3] - b[1])) / 2 - b[1]), text, font=f, fill=fill)
def worn(im, n, k):  # flakes missing from the paint or paper
    a = im.getchannel('A'); d = ImageDraw.Draw(a); w, h = im.size
    for _ in range(n):
        x, y, r = random.random() * w, random.random() * h, random.random() ** 3 * k; d.polygon([(x + r * random.uniform(.3, 1.2) * c, y + r * random.uniform(.3, 1.2) * s) for c, s in ((1, 0), (.6, .7), (-.3, 1), (-1, .2), (-.5, -.8), (.4, -.9))], fill=0)
    im.putalpha(a.filter(ImageFilter.GaussianBlur(.6))); return im
def stencil(name, w, h, rows, color, n=500, k=9):
    im = Image.new('RGBA', (w, h), color + (0,)); d = ImageDraw.Draw(im)
    for box, text in rows: fit(d, box, text, fill=color + (235,))
    worn(im, n, k).save(f'{out}/{name}.png')
def bars(d, x, y, w, h):
    while w > 0: b = random.choice((2, 2, 3, 5)); d.rectangle((x, y, x + min(b, w) - 1, y + h), fill=(18, 18, 18, 255)); s = b + random.choice((2, 3, 4)); x += s; w -= s
YELLOW, WHITE = (214, 178, 62), (206, 202, 188)
stencil('can-side', 900, 420, [((20, 12, 880, 120), '420 CARTRIDGES'), ((20, 140, 880, 268), '5.56MM BALL'), ((20, 290, 520, 392), 'M855'), ((560, 300, 880, 385), 'LOT 12-04')], YELLOW)
stencil('can-end', 400, 130, [((10, 8, 390, 122), '5.56MM')], YELLOW, 160, 7)
stencil('case-top', 1000, 420, [((10, 10, 990, 270), 'ARMORY'), ((10, 300, 990, 405), 'RIFLE  5.56MM  1 EA')], WHITE, 900, 10)
stencil('case-no', 300, 260, [((10, 10, 290, 250), '03')], WHITE, 200, 9)
im = Image.new('RGBA', (1000, 560), (196, 190, 172, 255)); d = ImageDraw.Draw(im)
for i, t in enumerate(('1305-01-155-5459', 'CTG, 7.62MM BALL', 'M80  LINKED M13', 'QTY: 200', 'LOT: 09K-118')): fit(d, (40, 26 + i * 92, 800, 98 + i * 92), t, 'cour.ttf' if i in (0, 4) else 'courbd.ttf', False, (32, 30, 28, 255), True)
bars(d, 620, 400, 330, 90); fit(d, (620, 500, 950, 535), '22 LBS  CU 1', 'consola.ttf', False, (32, 30, 28, 255))
for _ in range(16): x = random.random() * 1000; d.line((x, 0, x + random.uniform(-90, 90), 560), fill=(172, 164, 144, 255), width=random.choice((1, 2)))
a = im.getchannel('A'); e = ImageDraw.Draw(a)  # torn edge
for side in range(4):
    t = 0
    while t < 1000:
        r = random.random() ** 2 * 26; p = {0: (t, 0), 1: (t, 560), 2: (0, t * .56), 3: (1000, t * .56)}[side]; e.ellipse((p[0] - r, p[1] - r * .8, p[0] + r, p[1] + r * .8), fill=0); t += random.uniform(8, 60)
e.polygon([(700, 0), (742, 60), (720, 110), (775, 170), (812, 150), (838, 70), (880, 0)], fill=0); im.putalpha(a); worn(im, 40, 26).save(f'{out}/can-label.png')
im = Image.new('RGBA', (400, 400), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.polygon([(200, 4), (396, 200), (200, 396), (4, 200)], fill=(206, 92, 18, 255)); d.line([(200, 20), (380, 200), (200, 380), (20, 200), (200, 20)], fill=(20, 18, 16, 255), width=5)
fit(d, (110, 92, 290, 178), '1.4', fill=(20, 18, 16, 255)); fit(d, (76, 190, 324, 222), 'EXPLOSIVE', fill=(20, 18, 16, 255)); fit(d, (150, 236, 250, 300), 'S', fill=(20, 18, 16, 255)); worn(im, 90, 9).save(f'{out}/can-hazard.png')
im = Image.new('RGBA', (560, 110), (188, 186, 176, 255)); d = ImageDraw.Draw(im); bars(d, 24, 18, 230, 50); fit(d, (24, 74, 254, 100), '1005 0417 03', 'consola.ttf', False, (24, 24, 24, 255)); fit(d, (286, 16, 540, 58), 'RACK 03', fill=(24, 24, 24, 255), left=True); fit(d, (286, 66, 540, 98), 'KEEP SEALED', fill=(24, 24, 24, 255), left=True); worn(im, 60, 8).save(f'{out}/case-plate.png')
im = Image.new('RGBA', (520, 340), (190, 184, 166, 255)); d = ImageDraw.Draw(im); d.rectangle((0, 0, 520, 74), fill=(150, 40, 26, 255)); fit(d, (20, 12, 500, 64), 'HANDLE WITH CARE', fill=(224, 218, 200, 255)); bars(d, 30, 100, 300, 110); fit(d, (30, 222, 330, 256), '5855-01-432-0524', 'consola.ttf', False, (24, 24, 24, 255)); fit(d, (30, 272, 490, 320), 'OPTICS INSIDE', fill=(24, 24, 24, 255), left=True); d.rectangle((370, 100, 490, 210), outline=(24, 24, 24, 255), width=5); fit(d, (380, 110, 480, 200), 'UP', fill=(24, 24, 24, 255)); worn(im, 120, 16).save(f'{out}/case-sticker.png')
# the armory door: card in its holder, riveted data plate
im = Image.new('RGBA', (690, 350), (206, 194, 160, 255)); d = ImageDraw.Draw(im); INK = (34, 30, 26, 255); d.rectangle((0, 0, 690, 74), fill=(150, 40, 26, 255)); fit(d, (24, 12, 666, 62), 'KEEP LOCKED', fill=(226, 218, 196, 255))
for i, t in enumerate(('WEAPONS  3', 'KEYS  1', 'LAST CHECK')): y = 100 + i * 82; fit(d, (30, y, 330, y + 46), t, 'courbd.ttf', False, INK, True); d.line((30, y + 62, 660, y + 62), fill=(120, 108, 84, 255), width=2)
worn(im, 70, 12).save(f'{out}/door-card.png')
im = Image.new('RGBA', (560, 360), (122, 118, 106, 255)); d = ImageDraw.Draw(im); INK = (26, 26, 24, 255); d.rectangle((14, 14, 545, 345), outline=INK, width=4); fit(d, (40, 30, 520, 92), 'DOOR, BLAST, SINGLE LEAF', fill=INK)
for i, (a, b) in enumerate((('SERIAL', '0417'), ('WEIGHT', '1,150 LB'), ('RATED', '50 PSI'), ('INSPECT', 'YEARLY'))): y = 112 + i * 54; d.line((30, y - 6, 530, y - 6), fill=INK, width=2); fit(d, (44, y + 4, 200, y + 38), a, fill=INK, left=True); fit(d, (240, y + 2, 520, y + 40), b, 'consolab.ttf', False, INK, True)
for x in (30, 530):
    for y in (30, 330): d.ellipse((x - 11, y - 11, x + 11, y + 11), fill=(150, 146, 134, 255), outline=INK, width=2)
worn(im, 60, 7).save(f'{out}/door-plate.png')
# its lock: numbers on the keys, words on the panel and the body. keypad-lit is what glows, laid over the keys by the page
KEYS = '123456789*0#'
def keys(fill, name):
    im = Image.new('RGBA', (1008, 1240), fill[:3] + (0,)); d = ImageDraw.Draw(im)
    for i, t in enumerate(KEYS):
        x, y = 168 + i % 3 * 336, 167 + i // 3 * 302.4
        if t != '*': fit(d, (x - 95, y - 80, x + 95, y + 80), t, fill=fill)
        else: [d.line((x - c * 58, y - s * 58, x + c * 58, y + s * 58), fill=fill, width=24) for c, s in ((0, 1), (.866, .5), (.866, -.5))]
    im.save(f'{out}/{name}.png')
keys((26, 10, 8, 255), 'keypad-keys'); keys((255, 255, 255, 255), 'keypad-lit')
im = Image.new('RGBA', (1180, 2060), (150, 146, 134, 0)); d = ImageDraw.Draw(im); GREY = (150, 146, 134, 230)
fit(d, (480, 540, 1080, 612), 'ENTER CODE', fill=GREY); worn(im, 60, 5).save(f'{out}/keypad-text.png')
im = Image.new('RGBA', (900, 2700), (176, 170, 154, 0)); d = ImageDraw.Draw(im); PALE = (176, 170, 154, 235)
fit(d, (110, 1712, 440, 1764), 'LOCK UNIT 03', fill=PALE, left=True); fit(d, (560, 1712, 790, 1764), '24 V DC', fill=PALE, left=True); d.arc((640, 1790, 790, 1940), 200, 340, fill=PALE, width=9); fit(d, (650, 1850, 780, 1886), 'OPEN', fill=PALE); worn(im, 120, 6).save(f'{out}/keypad-body.png')
