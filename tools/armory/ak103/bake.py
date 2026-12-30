# Step 3. blender --background --factory-startup work/stage2.blend -P bake.py -- <work folder> [size] [only,passes]
# Bakes the rifle's own finishes onto the light mesh. Each pass is saved as a float .npy in work/.
import bpy, sys, math, time, numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]; work = argv[0]; size = int(argv[1]) if len(argv) > 1 else 4096; only = argv[2].split(',') if len(argv) > 2 else None
t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
scene = bpy.context.scene; cy = scene.cycles; scene.render.engine = 'CYCLES'
pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
cy.device = 'GPU'; cy.use_denoising = False; cy.use_adaptive_sampling = False; scene.render.use_compositing = False
for o in scene.objects:
    if o.type in ('LIGHT', 'CAMERA'): o.hide_render = True
parts = [o for o in bpy.data.objects if o.name.startswith('P ') and not o.name.endswith('glass')]; highs = list(bpy.data.collections['High'].objects)
for o in bpy.data.objects:
    if o.name.startswith('P ') and o.name.endswith('glass'): o.hide_render = True
DENSE = [o for o in highs if o['kind'] == 'solid' and len(o.data.polygons) > 70000]; dense = {int(o.name[1:5]) for o in DENSE}
say('dense', [(o['name'], len(o.data.polygons)) for o in DENSE])
mats = {m for o in parts + highs for m in o.data.materials if m}
head = {}
for m in mats:
    out = [n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output][0]; s = out.inputs['Surface'].links[0]; p = s.from_node
    if p.type != 'BSDF_PRINCIPLED': continue
    e = m.node_tree.nodes.new('ShaderNodeEmission'); c = m.node_tree.nodes.new('ShaderNodeCombineColor'); a = m.node_tree.nodes.new('ShaderNodeAmbientOcclusion'); a.samples = 1; a.inputs['Distance'].default_value = 0.035
    head[m] = (out, p, e, c, a)
def feed(nt, src, dst):
    for l in list(dst.links): nt.links.remove(l)
    if src.is_linked: nt.links.new(src.links[0].from_socket, dst)
    else:
        v = src.default_value; dst.default_value = v if hasattr(dst.default_value, '__float__') or not hasattr(dst.default_value, '__len__') else (tuple(v) if hasattr(v, '__len__') else (v, v, v, 1))
def wire(kind):
    for m, (out, p, e, c, a) in head.items():
        nt = m.node_tree
        if kind == 'normal': nt.links.new(p.outputs[0], out.inputs['Surface']); continue
        if kind == 'color': feed(nt, p.inputs['Base Color'], e.inputs['Color'])
        elif kind == 'mr':
            for i, k in enumerate(('Specular IOR Level', 'Roughness', 'Metallic')): feed(nt, p.inputs[k], c.inputs[i])
            nt.links.new(c.outputs[0], e.inputs['Color'])
        elif kind == 'ao': nt.links.new(a.outputs['Color'], e.inputs['Color'])
        elif kind == 'one':
            for l in list(e.inputs['Color'].links): nt.links.remove(l)
            e.inputs['Color'].default_value = (1, 1, 1, 1)
        nt.links.new(e.outputs[0], out.inputs['Surface'])
def image(name, n, fill):
    im = bpy.data.images.new(name, n, n, alpha=True, float_buffer=True, is_data=True); im.generated_color = fill
    for m in mats:
        t = m.node_tree.nodes.get('web target') or m.node_tree.nodes.new('ShaderNodeTexImage'); t.name = 'web target'; t.image = im; m.node_tree.nodes.active = t
        for x in m.node_tree.nodes: x.select = x == t
    return im
def bake(objs, active, kind, samples, margin, s2a=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active; cy.samples = samples; b = scene.render.bake; b.use_selected_to_active = bool(s2a); b.use_clear = False; b.margin = margin; b.margin_type = 'EXTEND'; b.normal_space = 'TANGENT'
    if s2a: b.cage_extrusion, b.max_ray_distance = s2a
    for o in objs: o.data.uv_layers.active = o.data.uv_layers.get('Web') or o.data.uv_layers.active
    bpy.ops.object.bake(type='NORMAL' if kind == 'normal' else 'EMIT')
def save(im, name):
    n = im.size[0]; a = np.empty(n * n * 4, 'f'); im.pixels.foreach_get(a); a = a.reshape(n, n, 4); np.save(f'{work}/{name}.npy', a[..., :3].astype('f2')); say('saved', name, a.reshape(-1, 4).mean(0).round(4)); return a
def show(*groups):
    vis = {o for g in groups for o in g}
    for o in parts + highs + extra: o.hide_render = o not in vis
extra = []
def merged(obs, name, spread=True):
    """copy, join and set each piece on its own spot in a grid, so rays can only meet the piece they belong to"""
    c = []
    for o in obs: d = o.copy(); d.data = o.data.copy(); scene.collection.objects.link(d); c.append(d)
    bpy.ops.object.select_all(action='DESELECT')
    for d in c: d.select_set(True)
    bpy.context.view_layer.objects.active = c[0]
    if len(c) > 1: bpy.ops.object.join()
    o = c[0]; o.name = name; me = o.data; ids = np.empty(len(me.vertices), 'i'); me.attributes['web id'].data.foreach_get('value', ids)
    if spread:
        co = np.empty(len(ids) * 3, 'f'); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3); co[:, 0] += (ids % 34 - 17) * .3; co[:, 2] += (ids // 34 - 17) * .3; me.vertices.foreach_set('co', co.ravel()); me.update()
    extra.append(o); return o
def want(k): return not only or k in only
# the few very dense pieces are baked from their own full mesh, so their light copies are cut out of a joined twin
if want('color') or want('mr') or want('normal'):
    lowx = merged(parts, 'low spread'); solidx = merged([o for o in highs if o['kind'] == 'solid'], 'high spread'); say('spread', len(lowx.data.polygons), len(solidx.data.polygons))
one = merged(parts, 'low one', spread=False)
for kind in ('color', 'mr'):
    if not want(kind): continue
    wire(kind); im = image('web ' + kind, size, (0, 0, 0, 0)); show([one]); bake([one], one, kind, 16, 4); a = save(im, kind + '-own')
    im2 = image('web2 ' + kind, size, (0, 0, 0, 0)); show([lowx, solidx]); bake([lowx, solidx], lowx, kind, 16, 4, (.0002, .0006)); save(im2, kind + '-full')
if want('normal'):
    wire('normal'); im = image('web normal', size, (.5, .5, 1, 1)); show([lowx, solidx]); bake([lowx, solidx], lowx, 'normal', 24, 4, (.0002, .0006)); save(im, 'normal')
if want('ao'):
    wire('ao'); im = image('web ao', size, (1, 1, 1, 1)); show([one]); bake([one], one, 'ao', 96, 4); save(im, 'ao')
prints = [o for o in highs if o['kind'] == 'print']
if want('print'):
    P = merged(prints, 'prints', spread=False); L = one; n = size * 2 if size <= 4096 else size
    for kind in ('one', 'color', 'mr'):
        wire(kind); im = image('web print ' + kind, n, (0, 0, 0, 0)); show([L, P]); bake([L, P], L, kind, 4, 0, (.0004, .0006)); a = save(im, 'print-' + kind); bpy.data.images.remove(im)
if want('id'):  # which piece each texel belongs to
    for m, (out, p, e, c, a) in head.items():
        at = m.node_tree.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'web id'
        for l in list(e.inputs['Color'].links): m.node_tree.links.remove(l)
        m.node_tree.links.new(at.outputs['Factor'], e.inputs['Color']); m.node_tree.links.new(e.outputs[0], out.inputs['Surface'])
    im = image('web id', size, (-1, -1, -1, 1)); show([one]); bake([one], one, 'id', 1, 4); save(im, 'id'); print('DENSE', sorted(dense))
say('done')
