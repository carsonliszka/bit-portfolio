# Step 1. blender --background --factory-startup <copy of the gun>.blend -P bake.py -- <ballerina|p226> <work folder> [size]
# For guns that are already game size: keeps the mesh, lays every piece out in one square and bakes the gun's own finishes into it.
# First, in as many processes as you like at once: the same line with 'seen <i> <n>' in place of the size. That finds the hidden faces, share i of n.
# Writes the passes as float .npy files and stage.blend to the work folder. The source file is never saved.
import bpy, sys, glob, math, time, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
argv = sys.argv[sys.argv.index('--') + 1:]; which, work = argv[:2]; share = tuple(map(int, argv[3:5])) if argv[2:3] == ['seen'] else None; size = int(argv[2]) if len(argv) > 2 and not share else 4096
t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
scene = bpy.context.scene

def ballerina(o):
    return o.name.split(' | ')[0]
def p226(o):
    n = o.name
    if n.startswith('Light_'): return 'Light'
    k, i = n[5], int(n[6:9])
    if k == 'c': return 'Compensator'
    if i in (61, 66) or 62 <= i <= 70: return 'Grip'
    if i in (35, 71, 72, 73): return 'Magazine'
    if 77 <= i <= 173: return 'Optic'
    if 20 <= i <= 28: return 'Hammer'
    if i in (36, 37, 38): return 'Trigger'
    if i <= 19: return 'Slide'
    return 'Frame'
# part: which part a piece belongs to, glass: materials that stay out of the bake, cull: drop faces nobody can see, reach: how far the contact shade looks
# apart: bake the relief with the pieces pulled apart, for finishes that round off edges and would melt touching pieces together
GUN = {
    'ballerina': dict(part=ballerina, glass=('Dichroic lens', 'Smoked lens'), cull=False, apart=False, reach=0.035 / 0.000394),
    'p226': dict(part=p226, glass=('Coated glass', 'Light_Lens'), cull=True, apart=True, reach=0.02),
}[which]

obs = [o for o in scene.objects if o.type == 'MESH' and not o.hide_render]
for o in list(scene.objects):
    if o not in obs: bpy.data.objects.remove(o)
for o in obs:
    if o.data.users > 1: o.data = o.data.copy()
    m = o.matrix_world.copy(); o.parent = None; o.matrix_world = m; o['part'] = GUN['part'](o)
bpy.ops.object.select_all(action='SELECT'); bpy.context.view_layer.objects.active = obs[0]
def is_glass(o): return any(m and m.name.startswith(GUN['glass']) for m in o.data.materials)
glass = [o for o in obs if is_glass(o)]; solid = [o for o in obs if o not in glass]; say(len(solid), 'solid', [o.name for o in glass])

# which faces can be seen: a ray from the face gets away from the gun
V, F, at, faces = [], [], 0, sum(len(o.data.polygons) for o in solid)
span = float(np.ptp([(o.matrix_world @ Vector(c)).x for o in solid for c in o.bound_box]))
if share:
    for o in solid:
        me = o.data; me.calc_loop_triangles(); v = np.array([(o.matrix_world @ x.co)[:] for x in me.vertices]); t = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('vertices', t); V.append(v); F.append(t.reshape(-1, 3) + at); at += len(v)
    bvh = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(F).tolist(), all_triangles=True)
    N = 96; g = math.pi * (3 - math.sqrt(5)); dirs = [Vector((math.cos(g * i) * math.sqrt(1 - z * z), math.sin(g * i) * math.sqrt(1 - z * z), z)) for i in range(N) for z in [1 - 2 * (i + .5) / N]]; dirs = [dirs[i] for i in np.random.default_rng(1).permutation(N)]
    def seen(p, n):
        s = p + n * span * 5e-6
        return any(d.dot(n) > .05 and bvh.ray_cast(s, d, span * 2)[0] is None for d in dirs)
    vis = np.zeros(faces, 'f'); i = -1
    for o in solid:
        me = o.data; mw = o.matrix_world; r = mw.to_3x3()
        for f in me.polygons:
            i += 1
            if i % share[1] != share[0]: continue
            n = (r @ f.normal).normalized(); c = mw @ f.center; vis[i] = any(seen(p, n) for p in [c] + [c.lerp(mw @ me.vertices[k].co, .85) for k in f.vertices])
    np.save(f'{work}/seen-{share[0]}-{share[1]}.npy', vis); say('share', share, 'seen', int(vis.sum())); sys.stdout.flush(); sys.exit(0)
found = sorted(glob.glob(work + '/seen-*.npy')); n = {int(f.rsplit('-', 1)[1][:-4]) for f in found}; assert len(n) == 1 and len(found) == n.pop(), 'find the hidden faces first'
vis = sum(np.load(f) for f in found); assert len(vis) == faces; i = 0
for o in solid: k = len(o.data.polygons); o.data.attributes.new('seen', 'FLOAT', 'FACE').data.foreach_set('value', vis[i:i + k]); i += k
say('faces', faces, 'hidden', int((vis == 0).sum()))

# one more set of coordinates, 'Web', beside the ones the finishes use
for o in solid:
    me = o.data; uv = me.uv_layers; had = len(uv) > 0
    if had and uv[0].name != 'UVMap':
        for m in me.materials:
            for n in m.node_tree.nodes:
                if getattr(n, 'uv_map', '') == uv[0].name: n.uv_map = 'UVMap'
        uv[0].name = 'UVMap'
    if not had: uv.new(name='UVMap')
    uv.new(name='Web', do_init=True); o['bare'] = not had; uv['UVMap'].active_render = True; uv.active = uv['Web']
    a = me.attributes.new('nrm', 'FLOAT_VECTOR', 'CORNER'); b = np.empty(len(me.loops) * 3, 'f'); me.corner_normals.foreach_get('vector', b); a.data.foreach_set('vector', b)
if GUN['cull']:
    import bmesh
    for o in solid:
        bm = bmesh.new(); bm.from_mesh(o.data); k = bm.faces.layers.float['seen']; bmesh.ops.delete(bm, geom=[f for f in bm.faces if not f[k]], context='FACES')
        bm.to_mesh(o.data); bm.free()
    for o in [o for o in solid if not len(o.data.polygons)]: solid.remove(o); bpy.data.objects.remove(o)
def edit(sel):
    bpy.ops.object.select_all(action='DESELECT')
    for o in sel: o.select_set(True)
    bpy.context.view_layer.objects.active = sel[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bare = [o for o in solid if o['bare']]
if bare: edit(bare); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0); bpy.ops.object.mode_set(mode='OBJECT'); say('laid out', [o.name for o in bare])
edit(solid); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
if not GUN['cull']:  # pieces of the layout nobody can see give their room away
    import bmesh
    from bpy_extras import bmesh_utils
    small = 0
    for o in solid:
        bm = bmesh.new(); bm.from_mesh(o.data); k = bm.faces.layers.float['seen']; u = bm.loops.layers.uv['Web']
        for isl in bmesh_utils.bmesh_linked_uv_islands(bm, u):
            if any(f[k] for f in isl): continue
            small += len(isl)
            for f in isl:
                for l in f.loops: l[u].uv *= .12
        bm.to_mesh(o.data); bm.free()
    say('faces shrunk in the layout', small)
PARTS = sorted({o['part'] for o in solid + glass}); scene['parts'] = PARTS
for i, o in enumerate(solid):
    me = o.data; a = me.attributes['nrm']; b = np.empty(len(me.loops) * 3, 'f'); a.data.foreach_get('vector', b); me.normals_split_custom_set(b.reshape(-1, 3).tolist()); me.attributes.remove(me.attributes['nrm'])
    for name, k in (('part', PARTS.index(o['part'])), ('piece', i)): me.attributes.new(name, 'INT', 'FACE').data.foreach_set('value', np.full(len(me.polygons), k, 'i'))
moved = [o.name for o in solid if max(abs(o.matrix_world[r][c] - (r == c)) for r in range(4) for c in range(4)) > 1e-6]; say('pieces with a transform of their own', len(moved), moved[:5])
bpy.ops.object.select_all(action='DESELECT')
for o in solid: o.select_set(True)
bpy.context.view_layer.objects.active = solid[0]; bpy.ops.object.join(); gun = solid[0]; gun.name = 'gun'; solid = [gun]; gun.data.uv_layers['UVMap'].active_render = True; gun.data.uv_layers.active = gun.data.uv_layers['Web']; say('joined', len(gun.data.polygons), 'faces')
edit(solid); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0006, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
area = 0
for o in solid:
    me = o.data; me.calc_loop_triangles(); t = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('loops', t); uv = np.empty(len(me.loops) * 2, 'f'); me.uv_layers['Web'].data.foreach_get('uv', uv); q = uv.reshape(-1, 2)[t].reshape(-1, 3, 2); a, b = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]; area += np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2
say('packed, square filled', round(float(area), 3))

# bake
scene.render.engine = 'CYCLES'; cy = scene.cycles; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
cy.device = 'GPU'; cy.use_denoising = False; cy.use_adaptive_sampling = False; scene.render.use_compositing = False
for o in glass: o.hide_render = True
mats = {m for o in solid for m in o.data.materials if m}; heads = []
for m in mats:
    nt = m.node_tree; new = nt.nodes.new; out = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output][0]
    for p in [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED']:
        # a coat that mixes in by viewing angle has no place in a texture: go straight to the finish under it
        for l in list(p.outputs[0].links):
            other = [s for s in l.to_node.inputs if s.is_linked and s.links[0].from_node.type == 'BSDF_DIFFUSE'] if l.to_node.type == 'MIX_SHADER' else []
            if other: nt.links.new(p.outputs[0], out.inputs['Surface'])
    for p in [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED']:
        e, c = new('ShaderNodeEmission'), new('ShaderNodeCombineColor'); heads.append((nt, p, e, c, [l.to_socket for l in p.outputs[0].links]))
    a = new('ShaderNodeAmbientOcclusion'); a.samples = 1; a.inputs['Distance'].default_value = GUN['reach']; ae = new('ShaderNodeEmission'); nt.links.new(a.outputs['Color'], ae.inputs['Color']); m['ao'] = ae.name
def feed(nt, src, dst):
    for l in list(dst.links): nt.links.remove(l)
    if src.is_linked: nt.links.new(src.links[0].from_socket, dst); return
    v = src.default_value; many = hasattr(dst.default_value, '__len__'); dst.default_value = tuple(v) if many and hasattr(v, '__len__') else (v, v, v, 1) if many else v
def wire(kind):
    for nt, p, e, c, to in heads:
        if kind == 'color': feed(nt, p.inputs['Base Color'], e.inputs['Color'])
        if kind == 'mr':
            for i, k in enumerate(('Specular IOR Level', 'Roughness', 'Metallic')): feed(nt, p.inputs[k], c.inputs[i])
            nt.links.new(c.outputs[0], e.inputs['Color'])
        for s in to: nt.links.new((p if kind == 'normal' else e).outputs[0], s)
    if kind == 'ao':
        for m in mats: out = [n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output][0]; m.node_tree.links.new(m.node_tree.nodes[m['ao']].outputs[0], out.inputs['Surface'])
def bake(kind, samples, fill):
    wire(kind); im = bpy.data.images.new('web ' + kind, size, size, alpha=True, float_buffer=True, is_data=True); im.generated_color = fill
    for m in mats:
        t = m.node_tree.nodes.get('web target') or m.node_tree.nodes.new('ShaderNodeTexImage'); t.name = 'web target'; t.image = im; m.node_tree.nodes.active = t
        for x in m.node_tree.nodes: x.select = x == t
    bpy.ops.object.select_all(action='DESELECT')
    for o in solid: o.select_set(True); o.data.uv_layers.active = o.data.uv_layers['Web']
    bpy.context.view_layer.objects.active = solid[0]; cy.samples = samples; b = scene.render.bake; b.use_selected_to_active = False; b.use_clear = False; b.margin = 0; b.normal_space = 'TANGENT'
    bpy.ops.object.bake(type='NORMAL' if kind == 'normal' else 'EMIT')
    a = np.empty(size * size * 4, 'f'); im.pixels.foreach_get(a); a = a.reshape(size, size, 4); np.save(f'{work}/{kind}.npy', a.astype('f2')); say('baked', kind, a.reshape(-1, 4).mean(0).round(4)); bpy.data.images.remove(im)
bake('color', 24, (0, 0, 0, 0)); bake('mr', 24, (0, 0, 0, 0)); bake('ao', 128, (1, 1, 1, 0))
bpy.ops.wm.save_as_mainfile(filepath=work + '/stage.blend', copy=True, compress=False); say('saved')
if GUN['apart']:
    me = gun.data; ids = np.empty(len(me.polygons), 'i'); me.attributes['piece'].data.foreach_get('value', ids); lt = np.empty(len(me.polygons), 'i'); me.polygons.foreach_get('loop_total', lt); vi = np.empty(len(me.loops), 'i'); me.loops.foreach_get('vertex_index', vi)
    own = np.zeros(len(me.vertices), 'i'); own[vi] = np.repeat(ids, lt); co = np.empty(len(own) * 3, 'f'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co[:, 0] += (own % 20) * span * 1.2; co[:, 2] += (own // 20) * span * 1.2; me.vertices.foreach_set('co', co.ravel()); me.update()
bake('normal', 32, (.5, .5, 1, 0)); say('done')
