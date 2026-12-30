# Step 2. blender --background --factory-startup -P build.py -- <can-a|can-b|case|bench|door> <work folder> [view]
# Models an army .50 cal ammo can, a moulded rifle case, the workbench or the armory door and bakes its paint, wear and surface detail into three textures.
# Writes can.glb, case.glb, bench.glb or door.glb (shape only) and <name>-c/-n/-o.png to the work folder, with view also two preview renders. can-a: yellow stencil, can-b: paper label.
# Big plain faces of the bench and door are saved as parts called flat, so the room bake can give them sharp shadows.
# Copy the .glb files next to this file; step 3 is the room bake (../run.mjs), which places them.
import bpy, bmesh, math, sys, time
from mathutils import Vector, Matrix
which, work, *more = sys.argv[sys.argv.index('--') + 1:]; is_can = which.startswith('can'); t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:5.1f}s] {which}', *a, flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
bm = bmesh.new(); KIND = bm.faces.layers.float.new('kind'); pi = math.pi; big = which in ('bench', 'door')
SHELL, STEEL, LATCH, PLATE, SHEET, CAST, WOOD, SHELF, WELD = range(9)  # what a face is made of
FLAT = bm.faces.layers.int.new('flat')

# shapes. Metres, z up, front towards -y
def ring(hw, hl, r, z, n=4, kx=1, ky=1):
    """rounded rectangle with its straight sides split up, so the baked light has points to land on"""
    r = max(min(r, hw - 1e-4, hl - 1e-4), 1e-4); c = [(hw - r, hl - r), (r - hw, hl - r), (r - hw, r - hl), (hw - r, r - hl)]; pts = []
    for i in range(4):
        arc = [(c[i][0] + r * math.cos(pi / 2 * (i + k / n)), c[i][1] + r * math.sin(pi / 2 * (i + k / n))) for k in range(n + 1)]
        a = pi / 2 * (i + 1); nx = (c[(i + 1) % 4][0] + r * math.cos(a), c[(i + 1) % 4][1] + r * math.sin(a)); m = (kx, ky)[i % 2]; pts += arc + [tuple(arc[-1][q] + (nx[q] - arc[-1][q]) * k / m for q in (0, 1)) for k in range(1, m)]
    return [Vector((x, y, z)) for x, y in pts]
def loft(rings, kind=SHELL, at=Matrix()):
    vs = [[bm.verts.new(at @ p) for p in r] for r in rings]; n = len(vs[0]); fs = [bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for a, b in zip(vs, vs[1:]) for i in range(n)]
    fs += [bm.faces.new(vs[0][::-1]), bm.faces.new(vs[-1])]
    for f in fs: f[KIND] = kind
def solid(make, kind, at=Matrix(), bevel=0, seg=2, sharp=.6):
    t = bmesh.new(); make(t); bmesh.ops.recalc_face_normals(t, faces=t.faces)
    if bevel: bmesh.ops.bevel(t, geom=[e for e in t.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > sharp], offset=bevel, segments=seg, affect='EDGES', profile=.5, clamp_overlap=True)
    m = {v: bm.verts.new(at @ v.co) for v in t.verts}
    for f in t.faces: bm.faces.new([m[v] for v in f.verts])[KIND] = kind
    t.free()
move = lambda x, y, z: Matrix.Translation((x, y, z)); turn = lambda a, ax: Matrix.Rotation(a, 4, ax)
def block(x, y, z, sx, sy, sz, kind=SHELL, bevel=.0012, rot=Matrix(), seg=None): solid(lambda t: bmesh.ops.create_cube(t, size=1, matrix=Matrix.Diagonal((sx, sy, sz, 1))), kind, move(x, y, z) @ rot, bevel, seg or (1 if max(sx, sy, sz) < .034 else 2))
def rod(x, y, z, r, l, axis='X', kind=STEEL, n=12, bevel=.0008): solid(lambda t: bmesh.ops.create_cone(t, cap_ends=True, segments=n, radius1=r, radius2=r, depth=l), kind, move(x, y, z) @ {'X': turn(pi / 2, 'Y'), 'Y': turn(pi / 2, 'X'), 'Z': Matrix()}[axis], bevel, 1)
def plate(outline, thick, at, kind=SHEET, bevel=.0005):
    def make(t): lo = [t.verts.new((x, y, 0)) for x, y in outline]; hi = [t.verts.new((x, y, thick)) for x, y in outline]; n = len(lo); t.faces.new(lo[::-1]); t.faces.new(hi); [t.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])) for i in range(n)]
    solid(make, kind, at, bevel, 1)
def rounded(path, r, n=4, closed=False):
    """cut the corners of a bent wire"""
    out = []; m = len(path); path = [Vector(p) for p in path]
    for i, p in enumerate(path):
        if not closed and i in (0, m - 1): out.append(p); continue
        a, b = path[i - 1] - p, path[(i + 1) % m] - p; k = min(r, a.length * .49, b.length * .49); a, b = p + a.normalized() * k, p + b.normalized() * k
        out += [a.lerp(p, s).lerp(p.lerp(b, s), s) for s in (j / n for j in range(n + 1))]
    return out
def wire(path, r, kind=STEEL, n=8, bend=.006, closed=False, flat=1):
    p = rounded(path, bend, closed=closed); m = len(p); rows = []; side = None
    for i in range(m):
        d = ((p[(i + 1) % m] if closed or i < m - 1 else p[i]) - (p[i - 1] if closed or i else p[i])).normalized(); side = (side - d * side.dot(d)).normalized() if side else d.orthogonal().normalized(); up = d.cross(side)
        rows.append([bm.verts.new(p[i] + side * math.cos(a) * r + up * math.sin(a) * r * flat) for a in (2 * pi * k / n for k in range(n))])
    fs = [bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k])) for a, b in zip(rows, rows[1:] + rows[:1] if closed else rows[1:]) for k in range(n)]
    if not closed: fs += [bm.faces.new(rows[0][::-1]), bm.faces.new(rows[-1])]
    for f in fs: f[KIND] = kind
def strap(path, x, w, h, kind=SHELL, sink=.004, chamfer=.0022):
    """a moulded rib that follows a path in the y-z plane"""
    p = [Vector((0, *q)) for q in path]; rows = []
    for i in range(len(p)):
        d = (p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]).normalized(); n = Vector((0, -d.z, d.y)); k = 1 / max((p[min(i + 1, len(p) - 1)] - p[i]).normalized().dot(d), .7) if i < len(p) - 1 else 1
        rows.append([bm.verts.new(p[i] + n * b * k + Vector((x + a, 0, 0))) for a, b in ((-w / 2, -sink), (-w / 2, h - chamfer), (chamfer - w / 2, h), (w / 2 - chamfer, h), (w / 2, h - chamfer), (w / 2, -sink))])
    fs = [bm.faces.new((a[k], b[k], b[(k + 1) % 6], a[(k + 1) % 6])) for a, b in zip(rows, rows[1:]) for k in range(6)] + [bm.faces.new(rows[0]), bm.faces.new(rows[-1][::-1])]
    for f in fs: f[KIND] = kind

def can():
    W, L = .0755, .1450; g = dict(n=4, kx=5, ky=9)
    body = [(.010, .0), (.0028, .0), (.0008, .0012), (0, .004), (0, .045), (0, .090), (0, .1370), (-.0020, .1392), (-.0020, .1660)]
    loft([ring(W - i, L - i, .011 - i, z, **g) for i, z in body])
    lid = [(.004, .1655), (-.0040, .1655), (-.0052, .1668), (-.0052, .1822), (-.0044, .1838), (-.0026, .1846), (.0070, .1846), (.0088, .1862), (.0200, .1864), (.0420, .1866), (.0600, .1866), (.0735, .1866)]
    loft([ring(W - i, L - i, max(.012 - i, .002), z, **g) for i, z in lid])
    for s in (-1, 1):  # side skirts with their round ends
        q = [(-.128, 0), (.128, 0), (.128, -.012), (.1255, -.0175), (.120, -.0200), (-.120, -.0200), (-.1255, -.0175), (-.128, -.012)]
        plate(q if s > 0 else q, .0016, Matrix(((0, 0, s, s * (W + .0036)), (1, 0, 0, 0), (0, 1, 0, .1672), (0, 0, 0, 1))))
        wire([(-W * .86, s * .1180, .1866), (W * .86, s * .1180, .1866)], .0030, SHELL, 8, flat=.62)  # pressed beads across the lid
    # flat strap handle, folded down, on two welded brackets
    top = .1866; hs = [(-.0112, .0008), (-.0112, .0040), (-.0090, .0056), (.0090, .0056), (.0112, .0040), (.0112, .0008), (.0098, .0008), (.0094, .0036), (-.0094, .0036), (-.0098, .0008)]
    def handle(t):
        ys = [-.056, -.050, -.030, 0, .030, .050, .056]; up = [.0030, .0044, .0056, .0060, .0056, .0044, .0030]; rows = [[t.verts.new((x, y, top + z + u)) for x, z in hs] for y, u in zip(ys, up)]; n = len(hs); [t.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k])) for a, b in zip(rows, rows[1:]) for k in range(n)]; t.faces.new(rows[0][::-1]); t.faces.new(rows[-1])
    solid(handle, SHEET)
    for s in (-1, 1):
        plate([(-.014, -.018), (.014, -.018), (.014, .012), (.010, .017), (-.010, .017), (-.014, .012)], .0016, move(0, s * .077, top - .0002) @ turn(0 if s > 0 else pi, 'Z')); rod(0, s * .0635, top + .0030, .0032, .024, 'X', SHELL, 10)
        wire([(-.0145, s * .0635, top + .0030), (-.0145, s * .0500, top + .0062), (.0145, s * .0500, top + .0062), (.0145, s * .0635, top + .0030)], .0017, STEEL, 6, .003, True)
    # latch: backing plate, bail wire up to the lid, pressed lever with its tab, then the carry loop below
    f = -L; block(0, f - .0008, .098, .100, .0022, .066, SHELL, .0006); block(0, f - .0030, .1335, .104, .0060, .0070, SHELL, .0022)
    lever = [(-.045, .036), (.045, .036), (.045, -.030), (.041, -.034), (.026, -.034), (.024, -.046), (.020, -.050), (-.020, -.050), (-.024, -.046), (-.026, -.034), (-.041, -.034), (-.045, -.030)]
    plate(lever[::-1], .0018, move(0, f - .0082, .1060) @ turn(pi / 2 - .075, 'X') @ Matrix.Diagonal((1, 1, -1, 1)), SHEET, .0007)
    for s in (-1, 1): block(s * .0455, f - .0066, .108, .0020, .0085, .056, SHELL, .0007, turn(-.075, 'X')); block(s * .0500, f - .0052, .1752, .0085, .0060, .0100, SHELL, .0016)
    rod(0, f - .0060, .1425, .0042, .088, 'X', SHELL, 12); wire([(-.0500, f - .0066, .1300), (-.0500, f - .0082, .1766), (-.0440, f - .0060, .1806), (.0440, f - .0060, .1806), (.0500, f - .0082, .1766), (.0500, f - .0066, .1300)], .0021, STEEL, 8, .004)
    for s in (-1, 1): rod(s * .0305, f - .0022, .0600, .0034, .016, 'X', SHELL, 8)
    wire([(-.0325, f - .0026, .0600), (-.0285, f - .0040, .0225), (.0285, f - .0040, .0225), (.0325, f - .0026, .0600)], .0021, STEEL, 8, .008)
    block(0, L + .0006, .1520, .146, .0024, .030, SHELL, .0006)  # hinge strip and knuckles
    for x in (-.046, 0, .046): rod(x, L + .0052, .1655, .0036, .030, 'X', SHELL, 10)

def case():
    HW, HD = .5530, .1730; g = dict(n=5, kx=40, ky=9); wall = lambda z: .012 * (1 - z / .072) if z < .0885 else .008 * (z - .102) / .032
    prof = [(.0300, 0), (.0230, .0006), (.0170, .0036), (.0135, .0088), (.0115, .0150), (.0060, .0420), (.0010, .0700), (.0000, .0730), (-.0095, .0742), (-.0108, .0756), (-.0108, .0828), (-.0095, .0842), (.0030, .0848), (.0030, .0888), (-.0095, .0894), (-.0108, .0908), (-.0108, .0996), (-.0095, .1010), (.0000, .1022), (.0030, .1160), (.0060, .1320), (.0078, .1392), (.0116, .1444), (.0172, .1482), (.0240, .1496)]
    prof += [(.0240 + (HD - .0245) * k / 7, .1500) for k in range(1, 8)]; loft([ring(HW - i, HD - i, max(.040 - i, .003), z, **g) for i, z in prof])
    half = [(-(HD - i), z) for i, z in prof[18:25]]; lid = half + [(-(HD - .024) * (1 - k / 5), .1500) for k in range(1, 10)] + [(-y, z) for y, z in half[::-1]]; low = [(-(HD - i), z) for i, z in prof[2:8]]
    LX = (-.400, -.135, .135, .400)
    for x in LX:
        for s in (-1, 1):
            strap(lid[::-1], x + s * .0265, .0105, .0068); strap(low[::-1], x + s * .0265, .0105, .0085); strap([(-y, z) for y, z in low], x + s * .0265, .0105, .0085)
        # latch: hook on the lid, stepped lever on the base, steel pin between the ribs
        y = -(HD + .0125); block(x, y - .0010, .1010, .0370, .0150, .0230, LATCH, .0022); block(x, y - .0035, .0760, .0390, .0130, .0400, LATCH, .0026, turn(.05, 'X')); block(x, y - .0065, .0520, .0350, .0110, .0110, LATCH, .0028, turn(-.55, 'X'))
        for k in (0, 1, 2): block(x, y - .0098, .0660 + k * .0062, .0270, .0022, .0026, LATCH, .0008)
        rod(x, y - .0015, .0925, .0030, .0500); block(x, HD + .0100, .0870, .0400, .0120, .0300, LATCH, .0022); rod(x, HD + .0165, .0868, .0042, .0420)  # and the hinge behind it
        for s in (-1, 1): block(x + s * .0265, -(HD + .0085), .0870, .0100, .0190, .0420, SHELL, .0024)
    for a, b in ((-.352, -.183), (-.087, .087), (.183, .352), (-.512, -.447), (.447, .512)):  # raised pads between the ribs
        c, h = (a + b) / 2, (b - a) / 2; n = max(1, round(h / .015)); loft([ring(h - i, .118 - i, max(.010 - i, .002), z, 3, n, 8) for i, z in ((0, .1490), (0, .1520), (.0012, .1532), (.0030, .1536), (min(h - .002, .018), .1536), (min(h - .001, .040), .1536))], SHELL, move(c, 0, 0))
        if h > .05:
            for s in (-1, 1): block(c, s * .1335, .1508, h * 1.7, .0060, .0050, SHELL, .0016)
    fin = lambda x, y, z, k, a, w=.0042: plate([(-.0100, 0), (.0110, 0), (.0110, -.0040 * k), (-.0050, -.0400 * k), (-.0100, -.0400 * k)], w, move(x, y, z) @ turn(a, 'Z') @ Matrix(((0, 0, 1, -w / 2), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), SHELL, .0006)  # gussets under and over the seam
    for x in (-.500, -.462, -.338, -.290, -.242, -.194, .194, .290, .338, .462, .500):
        for s, a in ((-1, 0), (1, pi)): fin(x, s * (HD - .0015), .0745, 1, a); fin(x, s * (HD - .0015), .1010, -.55, a)
    for y in (-.120, -.088, .088, .120):
        for s, a in ((-1, -pi / 2), (1, pi / 2)): fin(s * (HW - .0015), y, .0745, 1, a); fin(s * (HW - .0015), y, .1010, -.55, a)
    def grip(at, half):  # folded handle on finned lugs
        t = bm; before = set(t.verts)
        for s in (-1, 1):
            for k in range(3): block(s * (half + .004 + k * .0095), -.0090, .0590, .0048, .0240, .0300, SHELL, .0016)
            rod(s * (half + .0135), -.0135, .0590, .0036, .0300); block(s * (half + .0085), -.0150, .0430, .0170, .0120, .0300, LATCH, .0040)
        wire([(-half - .010, -.0165, .0330), (half + .010, -.0165, .0330)], .0108, LATCH, 14, flat=.78)
        n = int(half / .0085)
        for k in range(-n, n + 1): wire([(k * .0078 - .0016, -.0165, .0330), (k * .0078 + .0016, -.0165, .0330)], .0118, LATCH, 14, flat=.80)
        for v in set(t.verts) - before: v.co = at @ v.co
    grip(move(0, -HD + .004, 0), .062)
    for s in (-1, 1): grip(move(s * (HW - .004), 0, 0) @ turn(s * pi / 2, 'Z'), .040); wire([(s * .5180 + .0085 * math.cos(a), -(HD + .0175), .0870 + .0105 * math.sin(a)) for a in (2 * pi * k / 12 for k in range(12))], .0034, SHELL, 8, .001, True); block(s * .5180, -(HD + .0085), .0870, .0200, .0120, .0240, SHELL, .0020)
    rod(.2420, -(HD - .001), .0480, .0125, .0140, 'Y', LATCH, 20, .0014); rod(.2420, -(HD + .006), .0480, .0080, .0040, 'Y', LATCH, 16, .0010)
    block(0, -(HD - .0020), .0665, .0900, .0030, .0170, PLATE, .0006)

def cut(cell):
    """split long faces, so the baked light has points to land on"""
    for axis in range(3):
        n = Vector([float(i == axis) for i in range(3)]); lo, hi = (f(v.co[axis] for v in bm.verts) for f in (min, max))
        for k in range(1, int((hi - lo) / cell)):
            at = lo + (hi - lo) * k / int((hi - lo) / cell); hit = []
            for f in bm.faces:
                if f[FLAT]: continue
                c = [v.co[axis] for v in f.verts]
                if min(c) < at - 1e-4 and max(c) > at + 1e-4 and max(c) - min(c) > cell * 1.2: hit.append(f)
            if hit: bmesh.ops.bisect_plane(bm, geom=list({x for f in hit for x in (f, *f.edges, *f.verts)}), dist=1e-5, plane_co=n * at, plane_no=n)
def flat(n, size, at):
    """mark the big plain face that looks along n at this height"""
    bm.normal_update(); f = max((f for f in bm.faces if f.normal.dot(Vector(n)) > .99 and abs(f.calc_center_median().dot(Vector(n)) - at) < .002), key=lambda f: f.calc_area()); assert f.calc_area() > size, f.calc_area(); f[FLAT] = 1
def hexbolt(x, y, z, axis, r=.009, h=.007, washer=True):  # axis: which way the head looks
    s = -1 if axis[0] == '-' else 1; d = {'X': (s, 0, 0), 'Y': (0, s, 0), 'Z': (0, 0, s)}[axis[-1]]; o = lambda k: (x + d[0] * k, y + d[1] * k, z + d[2] * k)
    if washer: rod(*o(.0010), r * 1.45, .0020, axis[-1], STEEL, 14, .0004)
    rod(*o(.0020 + h / 2), r, h, axis[-1], STEEL, 6, .0011)

def bench():
    L, D, TOP = 2.0, .5, .904; block(0, 0, TOP - .0225, L, D, .045, WOOD, .0032); block(0, 0, .3010, 1.92, .42, .018, SHELF, .0015)
    ell = lambda w, t, a, b: [(a * x, b * y) for x, y in ((0, 0), (w, 0), (w, t), (t, t), (t, w), (0, w))][::a * b]
    for x, a in ((-.970, 1), (-.030, 1), (.970, -1)):
        for y, b in ((-.230, 1), (.230, -1)):  # angle iron legs on bolted feet
            plate(ell(.060, .006, a, b), .849, move(x, y, .008), SHELL, .0009); block(x + a * .030, y + b * .026, .004, .100, .092, .008, SHELL, .0012); hexbolt(x + a * .062, y + b * .052, .008, 'Z', .0085)
            for z in (.822, .270): hexbolt(x + a * .022, y - b * .0005, z, '-Y' if b > 0 else 'Y', .0085); hexbolt(x + a * .044, y - b * .0005, z, '-Y' if b > 0 else 'Y', .0085)
    for y, b in ((-.2235, 1), (.2235, -1)):  # rails under the top and under the shelf, with a lip turned in
        for z in (.8290, .2620): block(0, y + b * .0025, z, 1.926, .005, .056, SHELL, .0009); block(0, y + b * .022, z + (.0255 if z > .5 else .0275), 1.926, .038, .005, SHELL, .0009)
    for x, a in ((-.9635, 1), (.9635, -1)):
        for z in (.8290, .2620): block(x + a * .0025, 0, z, .005, .440, .056, SHELL, .0009)
    for x, a in ((-.910, 1), (-.0300, -1), (.0300, 1), (.910, -1)):  # gussets
        plate([(0, 0), (a * .105, 0), (a * .105, -.012), (a * .012, -.105), (0, -.105)][::a], .005, Matrix(((1, 0, 0, x), (0, 0, 1, -.2220), (0, 1, 0, .8010), (0, 0, 0, 1))), SHELL, .0008); hexbolt(x + a * .076, -.2222, .7880, '-Y', .0070, .005); hexbolt(x + a * .013, -.2222, .7230, '-Y', .0070, .005)
    for x0, x1 in ((-.92, -.02), (.02, .92)):  # flat bar braces across the back
        for s in (-1, 1): h, w = .430, x1 - x0; block((x0 + x1) / 2, .2130 + s * .003, .545, math.hypot(h, w), .005, .032, SHELL, .0008, turn(s * math.atan2(h, w), 'Y'))
    flat((0, 0, 1), .9, TOP); flat((0, 0, 1), .7, .310); cut(.05)

def door():
    at = lambda x, z, a, b, sx, sz, kind=SHELL, bevel=.0015, rot=Matrix(): block(x, -(a + b) / 2, z, sx, b - a, sz, kind, bevel, rot)  # a to b: how far it stands off the wall
    bolt = lambda x, z, d, r=.0095, h=.007: hexbolt(x, -d, z, '-Y', r, h)
    bead = lambda a, b, d, r=.0040: wire([(a[0], -d, a[1]), (b[0], -d, b[1])], r, WELD, 6)
    # frame: jambs, head and sill, bolted to the concrete, rubber seal in the gap
    for s in (-1, 1): at(s * .510, 1.060, 0, .100, .100, 2.120, SHELL, .005); at(s * .4555, 1.080, .020, .086, .009, 2.050, LATCH, .002); bead((s * .462, 2.115), (s * .558, 2.115), .1000)
    at(0, 2.165, 0, .1000, 1.120, .100, SHELL, .005); at(0, .022, 0, .1120, .920, .044, SHELL, .005); at(0, 2.1105, .020, .086, .900, .009, LATCH, .002)
    for s in (-1, 1): [bolt(s * .520, z, .100, .012, .009) for z in (.180, .900, 1.420, 1.980)]
    for x in (-.360, 0, .360): bolt(x, 2.165, .100, .012, .009)
    # leaf: plate, rim of flat bar welded round it, four pressed stiffeners
    at(0, 1.075, .020, .0925, .900, 2.050, SHELL, .006)
    for s in (-1, 1): at(s * .4220, 1.075, .0915, .1005, .052, 2.038, SHELL, .0018); bead((s * .3955, .108), (s * .3955, 2.042), .0930, .0036)
    for z in (.076, 2.074): at(0, z, .0915, .1005, .792, .052, SHELL, .0018); bead((-.394, z + (.0265 if z < 1 else -.0265)), (.394, z + (.0265 if z < 1 else -.0265)), .0930, .0036)
    for z in (.320, .860, 1.500, 1.860):
        at(0, z, .0915, .0985, .788, .064, SHELL, .0016); at(0, z, .0975, .1225, .780, .040, SHELL, .0055)
        for s in (-1, 1): bead((-.392, z + s * .0325), (.392, z + s * .0325), .0930)
    # hinges: strap bolted to the leaf, knuckles round a pin, leaf on the frame
    for z in (.560, 1.680):
        at(-.3650, z, .0995, .1125, .190, .088, SHELL, .0030); at(-.5200, z, .0990, .1120, .070, .200, SHELL, .0030); [bolt(x, z + s * .024, .1125, .0085) for x in (-.390, -.300) for s in (-1, 1)]; [bolt(-.532, z + s * .074, .1120, .0085) for s in (-1, 1)]
        for k in (-1, 0, 1): rod(-.4740, -.1280, z + k * .0660, .0270, .0635, 'Z', SHELL, 20, .0025)
        rod(-.4740, -.1280, z, .0125, .2300, 'Z', STEEL, 14, .0020); rod(-.4740, -.1280, z + .1080, .0190, .0140, 'Z', STEEL, 16, .0030)
    # locking gear: the wheel turns a gearbox, a link moves the drive bar, the bar throws three pins into the frame
    at(.3000, 1.135, .1245, .1345, .034, 1.230, STEEL, .0020)
    for z in (.860, 1.500):
        at(.3000, z, .1345, .1405, .088, .032, SHELL, .0014)
        for s in (-1, 1): at(.3000 + s * .0310, z, .1215, .1350, .022, .032, SHELL, .0010); bolt(.3000 + s * .0310, z, .1405, .0065, .005)
    for z in (.590, 1.180, 1.680):
        at(.3720, z, .0915, .0985, .104, .126, SHELL, .0016); at(.3720, z, .0980, .1580, .074, .086, SHELL, .0050); [bolt(.3720 + a * .0430, z + b * .0530, .0985, .0055, .004) for a in (-1, 1) for b in (-1, 1)]
        rod(.4180, -.1280, z, .0170, .180, 'X', STEEL, 22, .0040); at(.5050, z, .0990, .1580, .074, .092, SHELL, .0050); at(.5050, z, .0985, .1060, .086, .150, SHELL, .0016); [bolt(.5050, z + s * .0610, .1060, .0085) for s in (-1, 1)]
        at(.3150, z + .0330, .1345, .1405, .0200, .0900, STEEL, .0016, turn(-.42, 'Y')); bolt(.2985, z + .0690, .1405, .0065, .005); bolt(.3310, z - .0030, .1405, .0065, .005)
    rod(.1800, -.1290, 1.180, .0085, .240, 'X', STEEL, 14); at(.2860, 1.180, .1200, .1430, .030, .036, STEEL, .0024)
    Y0 = lambda a, b, r, kind, n=36, bevel=.0020: rod(0, -(a + b) / 2, 1.180, r, b - a, 'Y', kind, n, bevel)
    Y0(.0915, .1040, .0900, SHELL); Y0(.1035, .1340, .0600, SHELL, 32, .0050); Y0(.1335, .1520, .0370, SHELL, 28, .0040); Y0(.1500, .2140, .0150, STEEL, 18); [bolt(.0745 * math.cos(a), 1.180 + .0745 * math.sin(a), .1040, .0070, .006) for a in (pi / 4 * k + pi / 8 for k in range(8))]
    Y0(.1640, .1960, .0330, CAST, 28, .0050); hexbolt(0, -.1960, 1.180, '-Y', .0160, .013)
    P2 = lambda r, a, d: (r * math.cos(a), -d, 1.180 + r * math.sin(a)); wire([P2(.1660, 2 * pi * k / 56, .2060) for k in range(56)], .0135, CAST, 12, .0005, True)
    for k in range(5): a = 2 * pi * k / 5 + .32; wire([P2(.026, a, .1800), P2(.070, a, .1840), P2(.125, a, .1990), P2(.160, a, .2050)], .0092, CAST, 10, .02, flat=.72)
    for z in (1.050, 1.310): at(.2330, z, .0915, .0985, .044, .052, SHELL, .0014)
    wire([(.2330, -.0960, 1.050), (.2330, -.1720, 1.050), (.2330, -.1720, 1.310), (.2330, -.0960, 1.310)], .0095, CAST, 12, .030)
    at(0, .946, .0915, .0945, .1120, .0720, PLATE, .0006)
    flat((0, -1, 0), 1.6, .0925); cut(.07)
def cull():
    """drop what the room can never see: the back against the wall and everything buried in other parts"""
    from mathutils.bvhtree import BVHTree
    bm.normal_update(); tree = BVHTree.FromBMesh(bm); rays = [Vector((math.sin(a) * math.cos(b), -math.cos(a), math.sin(a) * math.sin(b))) for a in (.15, .75, 1.2, 1.45) for b in (k * pi / 4 + a for k in range(8))]; gone = []
    for f in bm.faces:
        if f[FLAT]: continue
        c = f.calc_center_median(); spots = [c, *(c.lerp(v.co, .85) for v in f.verts)]
        if not any(r.dot(f.normal) > .02 and tree.ray_cast(q + f.normal * 2e-4, r)[0] is None for q in spots for r in rays): gone.append(f)
    say('hidden faces dropped', len(gone), 'of', len(bm.faces)); bmesh.ops.delete(bm, geom=gone, context='FACES')
{'case': case, 'bench': bench, 'door': door}.get(which, can)()
if which == 'door': cull()

bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new(which); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(which, me); sc.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
for p in me.polygons: p.use_smooth = True
me.set_sharp_from_angle(angle=math.radians(38)); w = ob.modifiers.new('w', 'WEIGHTED_NORMAL'); w.keep_sharp = True; bpy.ops.object.modifier_apply(modifier='w')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0010 if which == 'door' else .003, area_weight=.2); bpy.ops.object.mode_set(mode='OBJECT')
me.calc_loop_triangles(); say('triangles', len(me.loop_triangles), 'size', [round(x, 3) for x in ob.dimensions])

# paint: one node setup, baked
SIZE = 1024 if is_can else 4096 if which == 'door' else 2048; m = bpy.data.materials.new('paint'); me.materials.append(m); m.use_nodes = True; N, K = m.node_tree.nodes, m.node_tree.links; N.clear()
def node(kind, **k):
    n = N.new('ShaderNode' + kind); ins = k.pop('ins', {})
    for a, b in k.items(): setattr(n, a, b)
    for a, b in ins.items(): put(n.inputs[a], b)
    return n
def put(sock, v): K.new(v, sock) if isinstance(v, bpy.types.NodeSocket) else setattr(sock, 'default_value', v)
def op(o, *a, clamp=False):
    n = node('Math', operation=o, use_clamp=clamp)
    for i, v in enumerate(a): put(n.inputs[i], v)
    return n.outputs[0]
mul, add, sub, most = (lambda *a: op('MULTIPLY', *a)), (lambda *a: op('ADD', *a)), (lambda *a: op('SUBTRACT', *a)), (lambda *a: op('MAXIMUM', *a))
def step(v, a, b): n = node('MapRange', interpolation_type='SMOOTHSTEP', ins={0: v, 1: a, 2: b}); return n.outputs[0]
def mix(f, a, b):
    n = node('Mix', data_type='RGBA'); c = lambda v: (*v, 1) if isinstance(v, tuple) else v; put(n.inputs[0], f); put(n.inputs[6], c(a)); put(n.inputs[7], c(b)); return n.outputs[2]
def lerp(f, a, b): return add(mul(b, f), mul(a, sub(1, f)))
seed = {'can-a': 0, 'can-b': 7.3, 'case': 3.1, 'bench': 5.2, 'door': 9.4}[which]; P = node('NewGeometry').outputs['Position']; PN = node('NewGeometry').outputs['Normal']
def dot(v, d): return node('VectorMath', operation='DOT_PRODUCT', ins={0: v, 1: d}).outputs['Value']
def noise(scale, detail=4, stretch=(1, 1, 1), off=0, rough=.55, spin=0): return node('TexNoise', ins={'Vector': node('Mapping', ins={'Vector': P if not spin else node('VectorRotate', rotation_type='Z_AXIS', ins={'Vector': P, 'Angle': spin}).outputs[0], 'Location': (seed + off, seed * .7, off), 'Scale': stretch}).outputs[0], 'Scale': scale, 'Detail': detail, 'Roughness': rough}).outputs[0]
def scan(name, tile, off=(0, 0, 0), color=False, at=None):
    """a photo from <work>/scans laid on from all sides, one repeat every tile metres: colour and the fourth channel, or the first three apart"""
    img = bpy.data.images.load(f'{work}/scans/{name}.png', check_existing=True); img.alpha_mode = 'CHANNEL_PACKED'; img.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    t = node('TexImage', image=img, projection='BOX', projection_blend=.15, ins={0: node('Mapping', ins={'Vector': at or P, 'Location': off, 'Scale': (1 / tile,) * 3}).outputs[0]}); return (t.outputs[0], t.outputs[1]) if color else tuple(node('SeparateColor', ins={0: t.outputs[0]}).outputs)
kind = node('Attribute', attribute_name='kind').outputs['Fac']; isa = lambda k: op('COMPARE', kind, float(k), .1)
ao = lambda d, inside=False: node('AmbientOcclusion', samples=16, inside=inside, ins={'Distance': d}).outputs['AO']
near, wide = (ao(.012), ao(.090)) if big else (ao(.007), ao(.045)); sheet = step(isa(SHEET), .4, .6); edge = mul(sub(1, step(lerp(sheet, ao(.0036, True), ao(.0013, True)), .58, .95)), step(near, .55, .9))  # thin stuff under the surface means an outer edge
up = dot(PN, (0, 0, 1)); f1, f2, f3 = noise(38, *((9, ) if big else ()), **({'rough': .68} if big else {})), noise(150, 5), noise(9, 8 if big else 3, off=4)
def mark(name, at, u, v, size, n, alpha=1.0):
    """lay a picture flat on the faces that look along n: colour and mask"""
    img = bpy.data.images.load(f'{work}/{name}.png'); at, u, v, n = map(Vector, (at, u, v, n)); h = size * img.size[1] / img.size[0]; q = node('VectorMath', operation='SUBTRACT', ins={0: P, 1: at}).outputs[0]
    xy = node('CombineXYZ', ins={0: add(op('DIVIDE', dot(q, u), size), .5), 1: add(op('DIVIDE', dot(q, v), h), .5)}).outputs[0]; t = node('TexImage', image=img, extension='CLIP', ins={0: xy}); return t.outputs[0], mul(mul(t.outputs[1], alpha), mul(step(dot(PN, n), .8, .95), op('LESS_THAN', op('ABSOLUTE', dot(q, n)), .012)))
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1); neg = lambda v: tuple(-x for x in v)
if is_can:
    paint = mix(step(f1, .35, .7), (.050, .064, .030), (.068, .082, .040)) if which == 'can-a' else mix(step(add(f3, mul(up, .22)), .50, .66), (.058, .068, .038), (.215, .165, .098))  # can-b was oversprayed tan
    height = add(mul(f3, .0016), mul(f2, .00006)); flake = mul(step(noise(70, 8, off=6, rough=.72), .635, .655), step(f1, .47, .56)); drag = mul(most(step(noise(75, 2, (1, .05, 1), 2), .665, .69), step(noise(80, 2, (.05, 1, 1), 8), .68, .70)), step(f1, .46, .58)); chips = mul(most(step(add(mul(edge, .80), mul(sub(f2, .5), 1.5)), .50, .58), most(flake, mul(drag, .7))), most(sheet, step(isa(SHELL), .4, .6))); halo = step(add(mul(edge, .55), add(mul(sub(f2, .5), 1.2), mul(step(noise(70, 8, off=6, rough=.72), .57, .65), .35))), .36, .62)
    steel = mix(step(f2, .45, .70), (.34, .33, .305), (.15, .085, .045)); rust = most(mul(step(add(sub(1, near), mul(sub(f1, .5), 1.4)), .50, .85), .8), mul(mul(halo, step(f1, .40, .62)), .85))
    # welds and pressings: dots on the hinge strip and backing plate, the ring behind the lever, the hole through it
    def dots(points, n, r=.0024, h=.0007):
        s = None
        for p in points: d = node('VectorMath', operation='DISTANCE', ins={0: P, 1: p}).outputs['Value']; b = sub(1, step(d, r * .4, r)); s = b if s is None else most(s, b)
        return mul(mul(s, step(dot(PN, n), .7, .9)), h)
    welds = [dots([(x, .1468, z) for x in (-.064, -.040, -.013, .013, .040, .064) for z in (.142, .160)], Y), dots([(x, -.1469, z) for x in (-.044, -.022, 0, .022, .044) for z in (.0705,)] + [(s * .046, -.1469, z) for s in (-1, 1) for z in (.082, .098, .114)], neg(Y)), dots([(x, s * y, .1880) for x in (-.009, .009) for s in (-1, 1) for y in (.074, .087)], Z)]
    height = add(height, add(welds[0], add(welds[1], welds[2]))); hole = mul(sub(1, step(node('VectorMath', operation='DISTANCE', ins={0: node('VectorMath', operation='MULTIPLY', ins={0: P, 1: (1, 0, 1)}).outputs[0], 1: (0, 0, .1090)}).outputs['Value'], .0050, .0056)), op('LESS_THAN', dot(P, Y), -.150)); height = sub(height, mul(hole, .004))
    color = mix(rust, paint, (.105, .046, .018)); rough = lerp(rust, lerp(step(f1, .3, .7), .52, .66), .88); marks = [('can-side', (s * .0755, 0, .078), (0, s, 0), Z, .200, (s, 0, 0)) for s in (-1, 1)] + [('can-end', (0, -.145, .0400), X, Z, .048, neg(Y))] if which == 'can-a' else [('can-label', (s * .0755, 0, .076), (0, s, 0), Z, .196, (s, 0, 0)) for s in (-1, 1)] + [('can-hazard', (0, .1450, .0700), neg(X), Z, .100, Y)]
    metal = 0.0
elif which == 'bench':
    x, y, z = (dot(P, a) for a in (X, Y, Z)); both = lambda a, b: node('CombineXYZ', ins={0: a, 1: b}).outputs[0]; shift = lambda v, k: node('VectorMath', operation='SCALE', ins={0: v, 'Scale': k}).outputs[0]; plus = lambda a, b: node('VectorMath', operation='ADD', ins={0: a, 1: b}).outputs[0]
    def dice(v, k): t = node('TexWhiteNoise', noise_dimensions='2D', ins={'Vector': plus(v, (k, k * 1.7, 0))}); q = node('SeparateColor', ins={0: t.outputs['Color']}); return q.outputs[0], q.outputs[1], q.outputs[2], t.outputs['Color']
    def lumber(width, length, light, dark, k, off=0):
        """strips glued side by side, each cut from its own tree: growth rings run through the solid, so ends show end grain"""
        across = op('DIVIDE', add(y, off), width); i = op('FLOOR', across); r0, r1, _, _ = dice(both(i, 0.0), k); long = mul(length, add(.65, mul(r0, .7))); along = add(op('DIVIDE', add(x, 9.0), long), mul(r1, 5.0)); a, b, c, dye = dice(both(i, op('FLOOR', along)), k + 3.1)
        own = plus(P, shift(dye, 7.0)); wave = node('TexNoise', ins={'Vector': node('Mapping', ins={'Vector': own, 'Scale': (1.6, 9, 9)}).outputs[0], 'Scale': 1.0, 'Detail': 2}).outputs[0]
        dy = sub(sub(y, mul(add(i, .5), width)), mul(sub(a, .5), .16)); dz = add(sub(z, .88), add(.012, mul(b, .11))); ring = op('DIVIDE', add(op('SQRT', add(mul(dy, dy), mul(dz, dz))), mul(sub(wave, .5), .030)), .0042); f = op('FRACT', ring); late = mul(step(f, .30, .92), sub(1, step(f, .94, 1.0)))
        fiber = node('TexNoise', ins={'Vector': node('Mapping', ins={'Vector': own, 'Scale': (5, 330, 330)}).outputs[0], 'Scale': 1.0, 'Detail': 3}).outputs[0]; pore = step(node('TexNoise', ins={'Vector': node('Mapping', ins={'Vector': own, 'Scale': (60, 900, 900)}).outputs[0], 'Scale': 1.0, 'Detail': 1}).outputs[0], .64, .72)
        tone = add(mul(late, .34), add(mul(sub(fiber, .5), .75), mul(c, .52))); col = mix(op('MINIMUM', most(tone, 0.0), 1.0), light, dark); col = mix(mul(pore, .35), col, tuple(v * .45 for v in dark))
        fa, fl = op('FRACT', across), op('FRACT', along); gap = most(sub(1, step(mul(op('MINIMUM', fa, sub(1, fa)), width), .0002, .0009)), sub(1, step(mul(op('MINIMUM', fl, sub(1, fl)), long), .0002, .0009))); return col, mul(gap, step(f1, .25, .5)), add(mul(late, -.00010), mul(pore, -.00012)), c
    bleed = add(mul(sub(noise(17, 9, (.45, 1, 1), 14, .66), .5), 1.5), mul(sub(noise(190, 3, (.03, 1, 1), 15), .5), .35)); spot = lambda cx, cy, r, soft=.3, rag=.05: sub(1, step(add(node('VectorMath', operation='DISTANCE', ins={0: node('VectorMath', operation='MULTIPLY', ins={0: P, 1: (1, 1, 0)}).outputs[0], 1: (cx, cy, 0)}).outputs['Value'], mul(bleed, rag)), r * (1 - soft), r))
    top = mul(step(isa(WOOD), .4, .6), step(up, .7, .9)); wood = step(add(isa(WOOD), isa(SHELF)), .4, .6)
    oak, gap, relief, _ = lumber(.0385, .62, (.205, .128, .068), (.082, .046, .023), 1.0); deck, gap2, relief2, _ = lumber(.1400, 9.0, (.130, .098, .066), (.060, .043, .028), 6.0)
    # what years of gun work left: oil soaked in where the work gets done, rings under cans, cuts, a front edge rubbed bare
    oil = most(most(spot(-.330, -.030, .150, .22, .16), mul(spot(.360, -.040, .190, .22, .20), .8)), most(mul(spot(-.700, .040, .062, .20, .07), .7), mul(spot(-.080, -.150, .034, .16, .03), .9))); oil = mul(oil, lerp(step(f1, .3, .6), .55, 1.0))
    def ringmark(cx, cy, r, w=.0024): return mul(mul(spot(cx, cy, r + w, .05, .003), sub(1, spot(cx, cy, r - w, .05, .003))), step(noise(30, 2, off=cx * 9), .42, .56))
    rings = most(most(ringmark(-.585, -.105, .036), ringmark(-.640, -.070, .036)), most(ringmark(.130, .060, .046), ringmark(-.170, .100, .036)))
    line = lambda spin, off, lo=.700, fine=210: step(noise(fine, 1, (2.6 / fine, 1, .02), off, .5, spin), lo, lo + .025)
    cuts = mul(most(most(line(.42, 1, .715), line(-.66, 4, .72)), most(line(1.25, 7, .725), line(.08, 13, .700))), step(noise(5, 2, off=21), .47, .60)); old = mul(most(line(.95, 31, .715, 150), line(-.22, 37, .710, 150)), step(noise(4, 2, off=27), .45, .60))
    front = step(mul(y, -1), .205, .247); back = step(add(y, mul(sub(f1, .5), .10)), .120, .240); bare = mul(top, most(mul(step(add(front, mul(sub(f1, .5), 1.1)), .50, .85), .65), mul(step(add(mul(edge, .8), mul(sub(f2, .5), 1.2)), .5, .7), .8)))
    dent = mul(step(node('TexVoronoi', ins={'Vector': P, 'Scale': 26.0}).outputs['Distance'], .0, .17), 1.0); dent = mul(sub(1, dent), step(noise(7, 2, off=17), .50, .62)); tan = mix(gap, oak, (.030, .018, .010)); tan = mix(mul(bare, .50), tan, (.270, .190, .115)); tan = mix(mul(mul(most(oil, mul(old, .8)), top), .90), tan, (.022, .014, .009)); tan = mix(mul(mul(rings, top), .85), tan, (.020, .013, .009)); tan = mix(mul(mul(cuts, top), .55), tan, (.300, .225, .145)); tan = mix(mul(mul(dent, top), .30), tan, (.060, .036, .020))
    filth = mul(top, most(mul(back, .62), mul(step(f3, .56, .74), .30))); tan = mix(filth, tan, (.044, .035, .026)); deck = mix(gap2, deck, (.012, .009, .007)); deck = mix(mul(most(step(noise(10, 9, (.5, 1, 1), 33, .68), .545, .575), oil), .42), deck, (.060, .046, .034))
    timber = mix(step(isa(SHELF), .4, .6), tan, deck); woodrough = lerp(step(isa(SHELF), .4, .6), lerp(oil, lerp(bare, add(.40, mul(sub(f1, .4), .35)), .74), .27), .84)
    chips = mul(sub(1, wood), step(add(mul(edge, .82), mul(sub(f2, .5), 1.4)), .46, .56)); flakes = add(noise(30, 9, off=6, rough=.72), add(mul(sub(1, step(wide, .60, .95)), .035), mul(sub(noise(5, 2, off=19), .5), .22))); flake = step(flakes, .626, .638); chips = mul(most(chips, flake), step(isa(SHELL), .4, .6)); primer = mul(sub(1, wood), mul(most(step(add(mul(edge, .82), mul(sub(f2, .5), 1.4)), .36, .44), step(flakes, .598, .610)), step(isa(SHELL), .4, .6))); foot = sub(1, step(add(z, mul(sub(f1, .5), .16)), .02, .17)); rust = most(mul(step(add(sub(1, near), mul(sub(f1, .5), 1.3)), .52, .88), .7), mul(mul(foot, step(f2, .42, .60)), .8))
    enamel = mix(step(f1, .35, .7), (.034, .044, .038), (.042, .053, .045)); enamel = mix(primer, enamel, (.110, .042, .026)); color = mix(rust, enamel, (.125, .052, .019)); color = mix(wood, color, timber); rough = lerp(wood, lerp(rust, lerp(step(f1, .3, .7), .50, .60), .88), woodrough); metal = 0.0; steel = mix(step(f2, .40, .62), (.205, .195, .178), (.105, .054, .028)); marks = []
    height = lerp(wood, add(mul(f3, .0012), mul(f2, .00005)), lerp(step(isa(SHELF), .4, .6), add(relief, mul(most(mul(gap, .7), mul(top, most(cuts, most(mul(old, .8), mul(dent, 1.4))))), -.00045)), add(relief2, mul(gap2, -.0012)))); rust = 0.0
elif which == 'door':
    x, z, front = dot(P, X), dot(P, Z), step(dot(PN, (0, -1, 0)), .6, .85); weld = step(isa(WELD), .4, .6); shell = step(add(isa(SHELL), isa(WELD)), .4, .6); cast = step(isa(CAST), .4, .6); seal = step(isa(LATCH), .4, .6)
    tone, sheen, wash = scan('paint', 1.30, (.31, .2, .12)); old, scratch, fine = scan('coat', .95, (.1, .4, .27)); smear = scan('patches-grey', 1.05, (.42, .1, .36))[0]; iron, ironrough, dark = scan('steel', .55); over = lambda h: op('GREATER_THAN', z, h); shift = add(add(mul(over(.310), .23), mul(over(.850), .29)), add(mul(over(1.490), .17), mul(over(1.850), .31))); (rust1, patch), (rust2, streak) = scan('patches', 1.05, (.42, .1, .36), True), scan('streaks', .80, (.13, .3, .05), True, node('VectorMath', operation='ADD', ins={0: P, 1: node('CombineXYZ', ins={0: shift, 1: mul(shift, .7), 2: mul(shift, 1.9)}).outputs[0]}).outputs[0])
    # one coat of green, gone uneven with age, an older paler coat where it has worn thin
    paint = mix(lerp(.45, tone, smear), (.050, .070, .056), (.112, .138, .114)); paint = mix(mul(old, .13), paint, (.150, .165, .132)); paint = mix(mul(scratch, .55), paint, (.185, .190, .160))
    # water sits on every ledge and runs down from it: long under some spots, short under others
    reach = add(.16, mul(step(noise(8.5, 3, (1, 0, .35), 3), .42, .72), 1.25))
    def runs(z0, length, x0=-.388, x1=.388): t = op('DIVIDE', sub(z0, z), mul(reach, length)); return mul(mul(step(t, 0.0, .01), sub(1, step(t, .0, 1.0))), mul(step(x, x0 - .012, x0 + .030), sub(1, step(x, x1 - .030, x1 + .012))))
    calm = lambda x0, x1, z0, z1: mul(mul(step(x, x0 - .05, x0), sub(1, step(x, x1, x1 + .05))), mul(step(z, z0 - .04, z0), sub(1, step(z, z1, z1 + .06))))  # the lettering stays readable
    wet = [runs(1.842, .34), runs(1.482, .40), runs(.842, .46), runs(.302, .24), runs(1.636, .34, .325, .425), runs(1.136, .40, .325, .425), runs(.546, .30, .325, .425), runs(1.094, .34, -.030, .042), runs(1.630, .30, -.460, -.270), runs(.510, .30, -.460, -.270), *(runs(h, .26, a, b) for h in (1.975, 1.415, .895, .175) for a, b in ((-.540, -.500), (.500, .540))), *(runs(h, .30, .465, .550) for h in (1.605, 1.105, .515))]; under = wet[0]
    for w in wet[1:]: under = most(under, w)
    under = mul(mul(under, front), sub(1, mul(most(calm(-.310, .290, 1.600, 1.765), calm(-.205, .205, 1.385, 1.470)), .82))); kick = mul(sub(1, step(add(z, mul(sub(smear, .5), .22)), .06, .34)), front); tight = sub(1, wide)
    bleed = mul(step(add(streak, mul(under, .86)), 1.20, 1.34), step(under, .02, .12))
    # paint lets go at edges, in corners, along the bottom, and in a few places in between
    edge = mul(sub(1, step(ao(.0060, True), .66, .97)), step(near, .50, .85)); spots = step(noise(3.2, 2, off=21), .60, .70); worn = add(add(mul(edge, .62), mul(kick, .50)), add(mul(tight, .34), add(mul(spots, .34), mul(under, .18)))); coated = mul(shell, sub(1, weld))
    loss = mul(step(add(patch, worn), 1.06, 1.14), shell); rim = mul(step(add(patch, worn), .98, 1.04), coated); chips = mul(step(add(mul(edge, .95), add(mul(sub(fine, .5), .55), mul(sub(iron, .5), .75))), .50, .58), coated); seep = mul(weld, step(add(dark, mul(sub(f1, .5), .6)), .52, .74))
    brown = mix(dark, (.030, .017, .011), (.120, .052, .024)); tame = lambda c, k: node('HueSaturation', ins={'Saturation': .78, 'Value': k, 'Color': c}).outputs[0]
    color = mix(rim, paint, (.175, .168, .130)); color = mix(loss, color, mix(.35, tame(rust1, .62), brown)); color = mix(mul(bleed, .90), color, tame(rust2, .50)); color = mix(mul(seep, .8), color, brown); stain = mul(most(step(under, .05, .9), mul(step(tight, .25, .8), .8)), lerp(wash, .25, 1.0)); color = mix(mul(stain, .42), color, (.070, .036, .018))
    gone = most(most(chips, loss), most(mul(bleed, .85), mul(old, .55))); rust = most(most(loss, bleed), seep); rough = lerp(rust, lerp(sheen, .40, .66), .90); metal = 0.0; steel = mix(step(iron, .30, .62), (.085, .038, .019), (.330, .315, .285))
    # hands keep the wheel and the grab handle bright and leave the paint behind them greasy
    rub = lerp(step(noise(26, 4, off=12), .34, .60), .35, 1.0); rub = mul(rub, lerp(iron, .72, 1.0)); color = mix(cast, color, mix(rub, (.052, .048, .042), (.200, .190, .172))); rough = lerp(cast, rough, lerp(rub, .66, lerp(ironrough, .28, .44))); metal = mul(mul(cast, rub), .80); color = mix(seal, color, (.014, .014, .014)); rough = lerp(seal, rough, .80)
    near_wheel = node('VectorMath', operation='DISTANCE', ins={0: node('VectorMath', operation='MULTIPLY', ins={0: P, 1: (1, 0, 1)}).outputs[0], 1: (.06, 0, 1.180)}).outputs['Value']; touch = mul(mul(sub(1, step(add(near_wheel, mul(sub(smear, .5), .20)), .14, .32)), shell), lerp(wash, .22, .50)); color = mix(touch, color, (.034, .030, .024)); rough = lerp(touch, rough, .38)
    ripple = mul(mul(op('SINE', mul(add(x, z), 1050.0)), .00045), weld); height = add(add(mul(f3, .0030), mul(fine, .00016)), add(mul(rim, -.00012), add(mul(loss, -.00022), mul(chips, -.00014)))); height = add(add(height, ripple), add(mul(mul(rust, dark), .00034), mul(scratch, -.00010))); grain = add(.18, mul(wash, .64))
    marks = [('door-name', (-.010, -.0925, 1.680), X, Z, .600, neg(Y)), ('door-turn', (0, -.0925, 1.424), X, Z, .400, neg(Y)), ('door-plate', (0, -.0945, .946), X, Z, .110, neg(Y))]
else:
    pebble = node('TexVoronoi', feature='SMOOTH_F1', ins={'Vector': P, 'Scale': 620.0, 'Smoothness': .6}).outputs['Distance']; height = add(mul(mul(pebble, .00022), step(isa(LATCH), .6, .4)), mul(f3, .0008))
    paint = mix(step(f1, .35, .7), (.026, .027, .026), (.036, .037, .035)); paint = mix(step(isa(LATCH), .4, .6), paint, (.019, .019, .020)); chips = mul(step(add(mul(edge, .8), mul(sub(f2, .5), 1.4)), .50, .75), .75); a = step(noise(60, 2, (.04, 1, 1), 2), .65, .68); b = step(noise(70, 2, (1, .05, 1), 5), .66, .69); scratch = mul(most(a, b), step(f1, .42, .58)); scuff = mul(step(noise(120, 8, (1, .35, 1), 6, .75), .56, .72), step(noise(14, 3, off=11), .52, .66)); chips = most(chips, most(mul(scratch, .65), mul(scuff, .5))); steel = (.125, .125, .120); rust = 0.0
    color = paint; rough = lerp(step(isa(LATCH), .4, .6), lerp(step(f1, .3, .7), .56, .72), .42); metal = 0.0; marks = [('case-top', (0, 0, .1536), X, Y, .150, Z), ('case-no', (.2675, .062, .1536), X, Y, .060, Z), ('case-sticker', (-.2675, -.030, .1536), X, Y, .110, Z), ('case-plate', (0, -.1735, .0665), X, Z, .086, neg(Y))]
if which != 'door': gone, grain = chips, f1
for k in marks: c, a = mark(*k); a = mul(a, step(sub(1, gone), .3, .6)) if not k[0].endswith('plate') else a; c = node('VectorMath', operation='SCALE', ins={0: c, 'Scale': lerp(tone, .72, 1.12)}).outputs[0] if which == 'door' else c; color = mix(a, color, c); rough = lerp(a, rough, .80); rust = mul(rust, sub(1, a)) if is_can else rust
color = mix(chips, color, steel); rough = lerp(chips, rough, .50 if which == 'case' else .38); metal = most(metal, mul(chips, .35 * (which != 'case')))
bare = step(isa(STEEL), .4, .6); color = mix(bare, color, mix(mul(step(dark, .45, .75), .55), mix(iron, (.070, .066, .060), (.215, .206, .190)), (.090, .046, .025)) if which == 'door' else mix(step(f2, .50, .74), (.165, .160, .150), (.092, .066, .046)) if big else mix(step(f2, .42, .66), (.150, .148, .140), (.075, .042, .022)) if which != 'case' else (.20, .20, .19)); rough = lerp(bare, rough, .42); metal = most(metal, mul(bare, .85))
grime = mul(step(add(sub(1, wide), mul(sub(grain, .5), .7)), .35, .80), .6); dust = mul(step(add(mul(up, .55), mul(sub(noise(16 if is_can else 45, 8, off=9, rough=.68), .5), 1.5)), .50, .95), .30 if is_can else .22); grime, dust = (mul(v, k) for v, k in zip((grime, dust), {'bench': (.6, .55), 'door': (1.0, .8)}.get(which, (1.0, 1.0)))) if big else (grime, dust); color = mix(grime, color, (.045, .038, .028) if which != 'case' else (.055, .049, .039)); color = mix(dust, color, (.20, .182, .145)); rough = lerp(most(grime, dust), rough, .90); metal = mul(metal, sub(1, most(grime, dust)))
if is_can: color = mix(hole, color, (.004, .004, .004))
shade = lerp(.75, 1.0, mul(op('SQRT', near), op('SQRT', wide))); color = node('VectorMath', operation='SCALE', ins={0: color, 'Scale': shade}).outputs[0]
bump = node('Bump', ins={'Height': height, 'Distance': 1.0, 'Strength': 1.0, 'Normal': node('Bevel', samples=8, ins={'Radius': .0016 if big else .0010}).outputs[0]}).outputs[0]
out, emit, bsdf = node('OutputMaterial'), node('Emission'), node('BsdfDiffuse', ins={'Normal': bump}); orm = node('CombineColor', ins={0: mul(near, wide), 1: rough, 2: metal}).outputs[0]

sc.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.view_settings.view_transform = 'Standard'; img = {}
for name, surf, how in (('c', color, 'EMIT'), ('o', orm, 'EMIT'), ('n', None, 'NORMAL')):
    im = img[name] = bpy.data.images.new(f'{which}-{name}', SIZE, SIZE, float_buffer=False); im.colorspace_settings.name = 'sRGB' if name == 'c' else 'Non-Color'; t = node('TexImage', image=im); N.active = t
    if surf: K.new(surf, emit.inputs[0]); K.new(emit.outputs[0], out.inputs[0])
    else: K.new(bsdf.outputs[0], out.inputs[0])
    bpy.ops.object.bake(type=how, margin=12, margin_type='EXTEND', use_clear=True); im.filepath_raw = f'{work}/{which}-{name}.png'; im.file_format = 'PNG'; im.save(); say('baked', name)
if big:  # the plain faces become parts of their own
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT'); me.polygons.foreach_set('select', [bool(a.value) for a in me.attributes['flat'].data]); me.update(); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE', action='ENABLE'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    part = next(o for o in sc.objects if o != ob); bpy.ops.object.select_all(action='DESELECT'); part.name = 'flat'; part.select_set(True); bpy.context.view_layer.objects.active = part; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.select_all(action='SELECT'); say('parts', [(o.name, len(o.data.polygons)) for o in sc.objects])
if which != 'can-b': bpy.ops.export_scene.gltf(filepath=f'{work}/{which.split("-")[0]}.glb', use_selection=True, export_materials='NONE', export_normals=True, export_texcoords=True, export_attributes=False, export_yup=True); say('saved')

if not more: sys.exit()
# a look at it with only what the page will get: the shape and three textures
v = bpy.data.materials.new('view'); v.use_nodes = True; N, K = v.node_tree.nodes, v.node_tree.links; b = N['Principled BSDF']; tex = {k: node('TexImage', image=i).outputs[0] for k, i in img.items()}; s = node('SeparateColor', ins={0: tex['o']}); put(b.inputs['Base Color'], tex['c']); put(b.inputs['Roughness'], s.outputs[1]); put(b.inputs['Metallic'], s.outputs[2]); put(b.inputs['Normal'], node('NormalMap', ins={'Color': tex['n']}).outputs[0]); 
for o in sc.objects: o.data.materials[0] = v
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 70; w = sc.world = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .6, .7, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
for at, e, s in (((.7, -1, 1.2), 26, .5), ((-1.1, .5, .8), 12, .4)): l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); l.data.energy = e; l.data.size = s; l.location = at; l.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(l)
r = ob.dimensions.length; mid = Vector((0, 0, ob.dimensions.z * (.62 if which == 'bench' else .5 if big else .48))); sc.render.resolution_x, sc.render.resolution_y = 1400, 900; sc.cycles.samples = 40; sc.cycles.use_denoising = True
for i, d in enumerate({'bench': ((-.75, -1, .62), (.1, -.7, 1)), 'door': ((.35, -1, .12), (-.5, -1, .1))}.get(which, ((-.75, -1, .72), (.9, .8, .6)) if is_can else ((-.45, -1, .62), (.02, -.55, 1)))): d = Vector(d).normalized(); cam.location = mid + d * r * (2.35 if is_can else 1.9); cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{work}/{which}-view{i}.png'; bpy.ops.render.render(write_still=True)
say('done')
