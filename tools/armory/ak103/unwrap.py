# Step 2. blender --background --factory-startup work/stage1.blend -P unwrap.py -- <work folder>
# Drops faces nobody can see, sets the shading, unwraps everything into one square and writes work/stage2.blend.
import bpy, bmesh, sys, math, time, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
work = sys.argv[sys.argv.index('--') + 1]; t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
scene = bpy.context.scene; low = bpy.data.collections['Low']; high = bpy.data.collections['High']
lows = [o for o in low.objects]

# the few pieces built from hundreds of thousands of triangles keep their shape in the normal map, so they can go further
def tree(me):
    me.calc_loop_triangles(); v = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', v); t = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('vertices', t); v = v.reshape(-1, 3); return BVHTree.FromPolygons(v.tolist(), t.reshape(-1, 3).tolist(), all_triangles=True), v
THIN = {'M3   /   Wrapped molded panels': 9000, 'RK-3   /   Molded shell': 8000, 'PT   Rubber shell': 3500}
for o in lows:
    if o['name'] not in THIN: continue
    full, v = tree(high.objects['H' + o.name[1:5]].data); n = len(o.data.polygons); m = o.modifiers.new('d', 'DECIMATE'); m.use_collapse_triangulate = True; m.ratio = THIN[o['name']] / n
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); o.modifiers.clear(); o.data = me
    light, _ = tree(me); d = np.array([light.find_nearest(p)[3] for p in v[:: max(1, len(v) // 20000)]]) * 1000; say(o['name'], n, '->', len(me.polygons), 'off by mm: p50 %.3f p99 %.3f max %.3f' % (np.percentile(d, 50), np.percentile(d, 99), d.max()))

# visibility: a face stays if any of a spread of rays from it leaves the rifle
V, F, at, owner = [], [], 0, []
for o in lows:
    if o['kind'] != 'solid': continue
    n = len(o.data.vertices); v = np.empty(n * 3, 'f'); o.data.vertices.foreach_get('co', v); o.data.calc_loop_triangles()
    t = np.empty(len(o.data.loop_triangles) * 3, 'i'); o.data.loop_triangles.foreach_get('vertices', t); V.append(v.reshape(-1, 3)); F.append(t.reshape(-1, 3) + at); at += n
bvh = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(F).tolist(), all_triangles=True)
N = 160; g = math.pi * (3 - math.sqrt(5)); dirs = [Vector((math.cos(g * i) * math.sqrt(1 - z * z), math.sin(g * i) * math.sqrt(1 - z * z), z)) for i in range(N) for z in [1 - 2 * (i + .5) / N]]
rng = np.random.default_rng(1); order = rng.permutation(N); dirs = [dirs[i] for i in order]
def seen(p, n):
    s = p + n * 4e-6
    for d in dirs:
        if d.dot(n) > 0.05 and bvh.ray_cast(s, d, 2.0)[0] is None: return True
    return False
total = kept = turned = 0
for o in lows:
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update(); gone = []; flip = []
    for f in bm.faces:
        total += 1; c = f.calc_center_median(); pts = [c] + [c.lerp(v.co, .85) for v in f.verts] + ([(a.co + b.co) / 2 * .9 + c * .1 for a, b in ((f.verts[0], f.verts[1]), (f.verts[1], f.verts[2]), (f.verts[2], f.verts[0]))] if f.calc_area() > 2e-6 else [])
        if any(seen(p, f.normal) for p in pts): continue
        gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context='FACES'); kept += len(bm.faces)
    for e in bm.edges: e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(52))
    for f in bm.faces: f.smooth = True
    bm.to_mesh(o.data); bm.free()
    if o.data.attributes.get('custom_normal'): o.data.attributes.remove(o.data.attributes['custom_normal'])
say('faces', total, 'visible', kept)
for o in list(lows):
    if not len(o.data.polygons): lows.remove(o); bpy.data.objects.remove(o)

# one mesh per part; every vertex remembers which piece it came from
for o in lows + list(high.objects):
    a = o.data.attributes.new('web id', 'INT', 'POINT'); a.data.foreach_set('value', np.full(len(o.data.vertices), int(o.name[1:5]), 'i'))
for o in lows:
    for u in [u.name for u in o.data.uv_layers if u.name != 'Stamp face']: o.data.uv_layers.remove(o.data.uv_layers[u])
    m = o.modifiers.new('w', 'WEIGHTED_NORMAL'); m.keep_sharp = True; m.weight = 60
def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    obs[0].name = name; return obs[0]
bpy.ops.object.select_all(action='DESELECT')
for o in lows: o.select_set(True)
bpy.context.view_layer.objects.active = lows[0]; bpy.ops.object.convert(target='MESH')
groups = {}
for o in lows: groups.setdefault(o['part'] if o['kind'] == 'solid' else o['part'] + ' glass', []).append(o)
parts = [join(v, 'P ' + k) for k, v in groups.items()]
for p in parts: p.data.uv_layers.new(name='Web').active = True; p.data.uv_layers['Web'].active_render = True
solid = [p for p in parts if not p.name.endswith('glass')]
bpy.ops.object.select_all(action='DESELECT')
for p in solid: p.select_set(True)
bpy.context.view_layer.objects.active = solid[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=0.2, correct_aspect=False, scale_to_bounds=False); say('unwrapped')
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0005, shape_method='CONCAVE'); say('packed')
bpy.ops.object.mode_set(mode='OBJECT')
area = uvarea = 0
for p in solid:
    me = p.data; me.calc_loop_triangles(); t = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('loops', t); uv = np.empty(len(me.loops) * 2, 'f'); me.uv_layers['Web'].data.foreach_get('uv', uv); q = uv.reshape(-1, 2)[t].reshape(-1, 3, 2)
    a, b = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; s = np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2; uvarea += s; w = sum(x.area for x in me.polygons); area += w; print(p.name, len(me.loop_triangles), 'tris', round(w * 1e6), 'mm2', 'uv', round(float(s), 4))
say('fill', round(uvarea, 3), 'texels per mm at 4096', round(math.sqrt(uvarea * 4096 ** 2 / (area * 1e6)), 2))
bpy.ops.wm.save_as_mainfile(filepath=work + '/stage2.blend', copy=True, compress=False); say('saved')
