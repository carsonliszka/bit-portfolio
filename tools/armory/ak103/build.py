# Step 1. blender --background --factory-startup --disable-autoexec AK-103.blend -P build.py -- <work folder> [tolerance mm]
# Reads the finished rifle and writes work/web.blend: a light mesh per part, unwrapped, beside the full meshes it is baked from. The source file is never saved.
import bpy, sys, math, time, numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
work = sys.argv[sys.argv.index('--') + 1]; tol = float(sys.argv[sys.argv.index('--') + 2]) / 1000 if len(sys.argv) > sys.argv.index('--') + 2 else 6e-5
t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
scene = bpy.context.scene; root = bpy.data.collections['AK-103   /   Exterior']
GLASS = {'UH   Ruby interference', 'UH   Rear coating', 'P2 | Optical cover'}
PRINT = {'08    /    Laser marking', 'Cap pad print   /   pearl', 'P2 | Pad print', 'PT   Silver print', 'Exterior   /   Struck lettering', 'Exterior   /   Stamp shoulder', '06   /   Low contrast resin marks'}

def part(top, name):
    n = top[:2]
    if n in ('01', '02'): return 'Receiver'
    if n in ('03', '04'): return 'Handguard'
    if n == '05': return 'Muzzle' if name.startswith('Drakon') else 'Barrel'
    if n == '06': return 'Magazine'
    if n == '07': return 'Grip' if name.startswith('RK-3') else 'Receiver'
    return {'08': 'Foregrip', '09': 'Stock', '10': 'Optic', '11': 'Laser'}[n]

def walk(c, top):
    for o in c.objects: yield top, o
    for k in c.children: yield from walk(k, top)
items = [(part(c.name, o.name), o) for c in root.children for _, o in walk(c, c.name) if o.type in ('MESH', 'CURVE', 'FONT')]

# shaders that read an object's own space would change once parts are joined, so that space is stored on the mesh instead
spaces = {}
def rewire(nt):
    for n in list(nt.nodes):
        if n.type == 'GROUP' and n.node_tree and n.node_tree.name not in done: done.add(n.node_tree.name); rewire(n.node_tree)
        if n.type != 'TEX_COORD': continue
        for out, kind in ((n.outputs['Object'], 'co'), (n.outputs['Normal'], 'no')):
            if not out.is_linked: continue
            key = f'web {kind} ' + (n.object.name[:30] if n.object and kind == 'co' else 'self'); spaces[key] = n.object if kind == 'co' else None
            a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = key
            for l in list(out.links): nt.links.new(a.outputs['Vector'], l.to_socket)
done = set()
for m in {s.material for _, o in items for s in o.material_slots if s.material}: rewire(m.node_tree)
say('stored spaces', list(spaces))

def store(me, world):
    me.calc_loop_triangles(); n = len(me.vertices); co = np.empty(n * 3, 'f'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    for key, ob in spaces.items():
        if ' no ' in key:
            v = np.empty(len(me.loops) * 3, 'f'); me.corner_normals.foreach_get('vector', v); me.attributes.new(key, 'FLOAT_VECTOR', 'CORNER').data.foreach_set('vector', v)
        else:
            m = np.array(ob.matrix_world.inverted() @ world if ob else Matrix()); me.attributes.new(key, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', (co @ m[:3, :3].T + m[:3, 3]).astype('f').ravel())

def solid(o):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    return me
def place(me, world, name, coll):
    store(me, world); me.transform(world)
    if world.determinant() < 0: me.flip_normals()
    o = bpy.data.objects.new(name, me); coll.objects.link(o); return o
def tree(me):
    me.calc_loop_triangles(); v = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', v); t = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('vertices', t)
    return BVHTree.FromPolygons(v.reshape(-1, 3).tolist(), t.reshape(-1, 3).tolist(), all_triangles=True), v.reshape(-1, 3), t.reshape(-1, 3)
def tris(me): me.calc_loop_triangles(); return len(me.loop_triangles)

high, low = (bpy.data.collections.new(n) for n in ('High', 'Low')); scene.collection.children.link(high); scene.collection.children.link(low)
def reduce(o, me, world):
    """collapse until the surface would move more than the tolerance"""
    full = tris(me)
    if full < 40: return me
    s = world.median_scale if hasattr(world, 'median_scale') else abs(world.determinant()) ** (1 / 3); lim = tol / s
    bv, v, _ = tree(me); pick = v[:: max(1, len(v) // 2500)]
    tmp = bpy.data.objects.new('tmp', me); scene.collection.objects.link(tmp); mod = tmp.modifiers.new('d', 'DECIMATE'); mod.use_collapse_triangulate = True
    best, lo, hi = me, 0.004 if full > 1e5 else 0.03, 1.0
    for _ in range(8 if full > 2000 else 6):
        mid = math.sqrt(lo * hi); mod.ratio = mid; bpy.context.view_layer.update(); r = solid(tmp)
        if len(r.loop_triangles) == 0 and tris(r) == 0: lo = mid; continue
        b2, v2, _ = tree(r); far = 0
        for p in pick:
            h = b2.find_nearest(p)
            if h[3] is None or h[3] > lim: far = 1; break
        if not far:
            for p in v2[:: max(1, len(v2) // 1500)]:
                if bv.find_nearest(p)[3] > lim: far = 1; break
        if far: lo = mid
        else: hi = mid; best = r
    bpy.data.objects.remove(tmp); return best

def carry(src, dst):
    """copy the stored coordinates from the full mesh by nearest point: collapsing only approximates them"""
    bv, v, t = tree(src); q = np.empty(len(dst.vertices) * 3, 'f'); dst.vertices.foreach_get('co', q); q = q.reshape(-1, 3)
    hit = [bv.find_nearest(p) for p in q]; f = np.array([h[2] for h in hit]); p = np.array([h[0][:] for h in hit]); a, b, c = (v[t[f, i]] for i in range(3))
    n = np.cross(b - a, c - a); d = np.maximum((n * n).sum(1), 1e-30); w0 = (np.cross(c - b, p - b) * n).sum(1) / d; w1 = (np.cross(a - c, p - c) * n).sum(1) / d; w = np.clip(np.stack([w0, w1, 1 - w0 - w1], 1), 0, 1); w /= w.sum(1, keepdims=True)
    for at in src.attributes:
        if at.domain != 'POINT' or at.name.startswith('.') or at.name == 'position' or at.data_type not in ('FLOAT_VECTOR', 'FLOAT'): continue
        k, key = (3, 'vector') if at.data_type == 'FLOAT_VECTOR' else (1, 'value'); x = np.empty(len(src.vertices) * k, 'f'); at.data.foreach_get(key, x); x = x.reshape(-1, k)
        y = sum(x[t[f, i]] * w[:, i:i + 1] for i in range(3)); old = dst.attributes.get(at.name)
        if old: dst.attributes.remove(old)
        dst.attributes.new(at.name, at.data_type, 'POINT').data.foreach_set(key, y.astype('f').ravel())

count = {}
for i, (p, o) in enumerate(items):
    mats = {s.material.name for s in o.material_slots if s.material}; world = o.matrix_world.copy()
    flat = o.type == 'FONT' or o.name.startswith('Mark') or (mats and mats <= PRINT)
    h = place(solid(o), world, f'H{i:04d}', high); h['part'] = p; h['kind'] = 'print' if flat else 'glass' if mats & GLASS else 'solid'; h['name'] = o.name
    if flat: continue
    kept = [(m, m.segments) for m in o.modifiers if m.type == 'BEVEL']
    for m, _ in kept: m.segments = 1
    if kept: bpy.context.view_layer.update()
    me = reduce(o, solid(o), world)
    for m, n in kept: m.segments = n
    l = place(me, world, f'L{i:04d}', low); carry(h.data, l.data); l['part'] = p; l['kind'] = h['kind']; l['name'] = o.name; l['full'] = tris(h.data)
    c = count.setdefault(p, [0, 0]); c[0] += tris(h.data); c[1] += tris(l.data)
    if i % 150 == 0: say(i, 'of', len(items))
say('light meshes', {k: tuple(v) for k, v in count.items()}, 'total', sum(v[1] for v in count.values()))
root.hide_render = True; bpy.context.view_layer.layer_collection.children[root.name].exclude = True
bpy.ops.wm.save_as_mainfile(filepath=work + '/stage1.blend', copy=True, compress=False); say('saved')
for l in sorted(low.objects, key=lambda o: -tris(o.data))[:25]: print(tris(l.data), l['full'], l['part'], l['name'])
