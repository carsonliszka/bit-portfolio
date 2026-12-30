# Step 4. blender --background --factory-startup work/stage3.blend -P pack.py -- <work folder> <bake folder> <out.glb>
# Combines the passes into three textures and writes the model: muzzle to +x, up +y, right side to +z.
import bpy, sys, json, struct, subprocess, time, numpy as np
work, bake, out = sys.argv[sys.argv.index('--') + 1:][:3]; t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
DENSE = [444, 450, 456, 498, 854]
load = lambda n: np.load(f'{bake}/{n}.npy').astype('f')
piece = load('id')[..., 0]; size = piece.shape[0]; own = np.isin(np.round(piece), DENSE)[..., None]
pick = lambda k: np.where(own, load(k + '-full'), load(k + '-own'))
color, mr = pick('color'), pick('mr'); used = mr.sum(2) > 0
# the orange mark on the magazine gets a plain material of its own; left in the texture it bleeds into its neighbours at a distance
orange = (color[..., 0] > .08) & (color[..., 0] > color[..., 2] * 3) & own[..., 0]; grow = orange.copy()
for _ in range(6): grow[1:] |= grow[:-1]; grow[:-1] |= grow[1:]; grow[:, 1:] |= grow[:, :-1]; grow[:, :-1] |= grow[:, 1:]
used &= ~(grow & own[..., 0]); say('orange texels', int(orange.sum()))
half = lambda a: (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
ink = half(load('print-one'))[..., :1]; safe = np.maximum(ink, 1e-4)
color = color * (1 - ink) + np.where(ink > 0, half(load('print-color')) / safe, 0) * ink; mr = mr * (1 - ink) + np.where(ink > 0, half(load('print-mr')) / safe, 0) * ink
normal = load('normal') * 2 - 1; back = normal[..., 2] < 0; say('normals facing away', float(back[used].mean())); normal[back] *= -1; normal[..., 2] = np.maximum(normal[..., 2], .15); normal /= np.linalg.norm(normal, axis=2, keepdims=True); normal[~used] = (0, 0, 1)
ao = load('ao')[..., :1]; orm = np.concatenate([ao, mr[..., 1:2], mr[..., 2:3]], 2)
def spread(a):
    """fill the space between islands from their edges, so the smaller mip levels stay clean"""
    a = a.copy(); w = used.astype('f')[..., None]; levels = [(a * w, w)]
    while levels[-1][0].shape[0] > 1: c, k = levels[-1]; levels.append((half(c), half(k)))
    fillc = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)
    for c, k in reversed(levels[:-1]): fillc = np.repeat(np.repeat(fillc, 2, 0), 2, 1); m = k > 1e-6; fillc = np.where(m, c / np.maximum(k, 1e-6), fillc)
    return fillc
color, orm = spread(color), spread(orm); srgb = np.where(color <= .0031308, color * 12.92, 1.055 * np.maximum(color, 1e-8) ** (1 / 2.4) - .055)
def webp(a, name, q):
    raw = (np.clip(a[::-1], 0, 1) * 255 + .5).astype('u1').tobytes(); p = f'{bake}/{name}.webp'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{size}x{size}', '-i', '-', '-c:v', 'libwebp', '-quality', str(q), '-compression_level', '4', p], input=raw, check=True)
    b = open(p, 'rb').read(); say(name, len(b) // 1024, 'KB'); return b
images = [webp(srgb, 'color', 88), webp(orm, 'orm', 88), webp(normal * .5 + .5, 'normal', 92)]

blob, views, access, nodes, meshes = [], [], [], [], []; at = 0
def view(b, stride=None, target=None):
    global at; b = bytes(b); b += b'\0' * (-len(b) % 4); views.append({k: v for k, v in dict(buffer=0, byteOffset=at, byteLength=len(b), byteStride=stride, target=target).items() if v is not None}); blob.append(b); at += len(b); return len(views) - 1
def acc(**k): access.append(k); return len(access) - 1
turn = np.array([[0, -1, 0], [0, 0, 1], [-1, 0, 0]], 'f'); parts = [o for o in bpy.data.objects if o.name.startswith('P ')]; total = 0
every = np.concatenate([np.array([v.co[:] for v in o.data.vertices]) for o in parts]) @ turn.T; mid = np.array([(every[:, 0].min() + every[:, 0].max()) / 2, 0, 0]); say('box', every.min(0).round(3), every.max(0).round(3))
PLAIN = {'UH   Ruby interference': 1, 'UH   Rear coating': 2, 'P2 | Optical cover': 3, '06   /   Base detail': 4}
for o in sorted(parts, key=lambda o: o.name):
    me = o.data; me.calc_loop_triangles(); n = len(me.loops); L = np.empty(len(me.loop_triangles) * 3, 'i'); me.loop_triangles.foreach_get('loops', L); mi = np.empty(len(me.loop_triangles), 'i'); me.loop_triangles.foreach_get('material_index', mi)
    vi = np.empty(n, 'i'); me.loops.foreach_get('vertex_index', vi); co = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', co); no = np.empty(n * 3, 'f'); me.corner_normals.foreach_get('vector', no); uv = np.empty(n * 2, 'f'); me.uv_layers['Web'].data.foreach_get('uv', uv)
    P = (co.reshape(-1, 3)[vi] @ turn.T - mid); lo, hi = P.min(0), P.max(0); c, s = (lo + hi) / 2, float((hi - lo).max() / 2)
    p = np.round((P - c) / s * 32767).astype('i2'); q = np.round(no.reshape(-1, 3) @ turn.T * 127).astype('i1'); u = uv.reshape(-1, 2).copy(); u[:, 1] = 1 - u[:, 1]; u = np.round(np.clip(u, 0, 1) * 65535).astype('u2')
    rec = np.zeros(n, dtype=[('p', 'i2', 3), ('pad', 'i2'), ('n', 'i1', 3), ('pad2', 'i1'), ('u', 'u2', 2)]); rec['p'], rec['n'], rec['u'] = p, q, u
    flat = rec.view(np.dtype((np.void, rec.dtype.itemsize))).ravel(); _, first, inv = np.unique(flat, return_index=True, return_inverse=True)
    I = inv.ravel()[L].reshape(-1, 3); order = np.full(len(first), -1, 'i'); seq = I.ravel(); _, f1 = np.unique(seq, return_index=True); run = seq[np.sort(f1)]; order[run] = np.arange(len(run)); I = order[I]; rec = rec[first][run]
    v = view(rec.tobytes(), 16, 34962); cnt = len(rec); a = dict(POSITION=acc(bufferView=v, byteOffset=0, componentType=5122, normalized=True, count=cnt, type='VEC3', min=(rec['p'].min(0) ).tolist(), max=(rec['p'].max(0)).tolist()), NORMAL=acc(bufferView=v, byteOffset=8, componentType=5120, normalized=True, count=cnt, type='VEC3'), TEXCOORD_0=acc(bufferView=v, byteOffset=12, componentType=5123, normalized=True, count=cnt, type='VEC2'))
    names = [m.name if m else '' for m in me.materials]; mat = np.array([PLAIN.get(names[i], 0) for i in mi]); prims = []
    for k in np.unique(mat):
        ix = I[mat == k].ravel().astype('u2' if cnt < 65536 else 'u4'); prims.append(dict(attributes=a, indices=acc(bufferView=view(ix.tobytes(), None, 34963), componentType=5123 if cnt < 65536 else 5125, count=len(ix), type='SCALAR'), material=int(k)))
    meshes.append(dict(primitives=prims)); nodes.append(dict(name=o.name[2:], mesh=len(meshes) - 1, translation=c.tolist(), scale=[s] * 3)); total += len(I); say(o.name, len(I), 'triangles', cnt, 'points')
iv = [view(b) for b in images]; tex = lambda i: {'index': i}
glass = lambda c, a, m, r: dict(pbrMetallicRoughness=dict(baseColorFactor=[*c, a], metallicFactor=m, roughnessFactor=r), alphaMode='BLEND', doubleSided=True)
J = dict(asset=dict(version='2.0'), extensionsUsed=['EXT_texture_webp', 'KHR_mesh_quantization'], extensionsRequired=['EXT_texture_webp', 'KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=[len(nodes)])], nodes=nodes + [dict(name='gun', children=list(range(len(nodes))))], meshes=meshes,
    materials=[dict(doubleSided=True, pbrMetallicRoughness=dict(baseColorTexture=tex(0), metallicRoughnessTexture=tex(1)), occlusionTexture=tex(1), normalTexture=tex(2)), glass((.62, .07, .02), .55, .9, .06), glass((.10, .12, .16), .45, .6, .06), glass((.05, .06, .07), .35, .3, .05), dict(pbrMetallicRoughness=dict(baseColorFactor=[.518, .149, .018, 1], metallicFactor=0, roughnessFactor=.56))],
    textures=[dict(sampler=0, extensions=dict(EXT_texture_webp=dict(source=i))) for i in range(3)], images=[dict(mimeType='image/webp', bufferView=i) for i in iv], samplers=[{}], accessors=access, bufferViews=views, buffers=[dict(byteLength=at)])
j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); b = b''.join(blob)
open(out, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(b)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(b), b'BIN\0') + b); say('wrote', out, (28 + len(j) + len(b)) // 1024, 'KB', total, 'triangles, geometry', sum(v['byteLength'] for v in views[:-3]) // 1024, 'KB')
