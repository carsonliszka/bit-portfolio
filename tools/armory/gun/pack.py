# Step 2. blender --background --factory-startup <work folder>/stage.blend -P pack.py -- <ballerina|p226> <work folder> <out.glb>
# Combines the passes into three textures and writes the model in metres: muzzle to +x, up +y, right side to +z, one named object per part.
import bpy, sys, json, struct, subprocess, time, numpy as np
which, work, out = sys.argv[sys.argv.index('--') + 1:][:3]; t0 = time.time(); say = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
flat = lambda c, m, r, a=1: dict(pbrMetallicRoughness=dict(baseColorFactor=[*c, a], metallicFactor=m, roughnessFactor=r), **(dict(alphaMode='BLEND', doubleSided=True) if a < 1 else {}))
# turn: rows are the new x, y and z; unit: metres per unit, from the 10.0076 mm rail pitch on the Ballerina; plain: finishes without a texture
turn, unit, plain = {
    'ballerina': ([[1, 0, 0], [0, 0, 1], [0, -1, 0]], 10.0076e-3 / 25.405, {'Smoked lens': flat((.004, .007, .013), .99, .092), 'Dichroic lens': flat((.16, .002, .46), .86, .129)}),
    'p226': ([[-1, 0, 0], [0, 0, 1], [0, 1, 0]], 1, {'Coated glass': flat((.55, .42, .01), .6, .05, .3), 'Light_Lens': flat((.66, .65, .87), 0, .057, .14)}),
}[which]
turn = np.array(turn, 'f') * unit
load = lambda n: np.load(f'{work}/{n}.npy').astype('f')
color = load('color'); size = color.shape[0]; used = color[..., 3] > .5; color = color[..., :3]; mr, ao, normal = load('mr')[..., :3], load('ao')[..., :1], load('normal')[..., :3] * 2 - 1
back = normal[..., 2] < 0; say('texels used', round(float(used.mean()), 3), 'normals facing away', float(back[used].mean())); normal[back] *= -1; normal[..., 2] = np.maximum(normal[..., 2], .15); normal /= np.linalg.norm(normal, axis=2, keepdims=True); normal[~used] = (0, 0, 1)
orm = np.concatenate([ao, mr[..., 1:2], mr[..., 2:3]], 2); half = lambda a: (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
def spread(a):
    """fill the space between islands from their edges, so the smaller mip levels stay clean"""
    w = used.astype('f')[..., None]; levels = [(a * w, w)]
    while levels[-1][0].shape[0] > 1: c, k = levels[-1]; levels.append((half(c), half(k)))
    fill = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)
    for c, k in reversed(levels[:-1]): fill = np.repeat(np.repeat(fill, 2, 0), 2, 1); fill = np.where(k > 1e-6, c / np.maximum(k, 1e-6), fill)
    return fill
color, orm = spread(color), spread(orm); srgb = np.where(color <= .0031308, color * 12.92, 1.055 * np.maximum(color, 1e-8) ** (1 / 2.4) - .055)
def webp(a, name, q):
    raw = (np.clip(a[::-1], 0, 1) * 255 + .5).astype('u1').tobytes(); p = f'{work}/{name}.webp'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{size}x{size}', '-i', '-', '-c:v', 'libwebp', '-quality', str(q), '-compression_level', '4', p], input=raw, check=True)
    b = open(p, 'rb').read(); say(name, len(b) // 1024, 'KB'); return b
images = [webp(srgb, 'color', 95), webp(orm, 'orm', 95), webp(normal * .5 + .5, 'normal', 95)]

PARTS = list(bpy.context.scene['parts']); kinds = list(plain); tris = {p: [] for p in PARTS}
for o in bpy.context.scene.objects:
    if o.type != 'MESH': continue
    me = o.data; me.calc_loop_triangles(); m = np.array(o.matrix_world); n = len(me.loops); k = len(me.loop_triangles)
    L = np.empty(k * 3, 'i'); me.loop_triangles.foreach_get('loops', L); face = np.empty(k, 'i'); me.loop_triangles.foreach_get('polygon_index', face)
    vi = np.empty(n, 'i'); me.loops.foreach_get('vertex_index', vi); co = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', co); no = np.empty(n * 3, 'f'); me.corner_normals.foreach_get('vector', no); uv = np.zeros(n * 2, 'f')
    P = (co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])[vi] @ turn.T; N = no.reshape(-1, 3) @ np.linalg.inv(m[:3, :3]) @ turn.T; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    if o.name == 'gun': me.uv_layers['Web'].data.foreach_get('uv', uv); part = np.empty(len(me.polygons), 'i'); me.attributes['part'].data.foreach_get('value', part); part = part[face]; mat = 0
    else: part = np.full(k, PARTS.index(o['part'])); mat = 1 + next(i for i, s in enumerate(kinds) if me.materials[0].name.startswith(s))
    uv = uv.reshape(-1, 2); uv[:, 1] = 1 - uv[:, 1]; L = L.reshape(-1, 3)
    for i, p in enumerate(PARTS):
        l = L[part == i].ravel()
        if len(l): tris[p].append((mat, P[l], N[l], uv[l]))
every = np.concatenate([t[1] for v in tris.values() for t in v]); lo, hi = every.min(0), every.max(0); mid = np.array([(lo[0] + hi[0]) / 2, 0, 0], 'f'); say('box', (lo - mid).round(4), (hi - mid).round(4))

blob, views, access, nodes, meshes, at, total = [], [], [], [], [], 0, 0
def view(b, stride=None, target=None):
    global at; b = bytes(b); b += b'\0' * (-len(b) % 4); views.append({k: v for k, v in dict(buffer=0, byteOffset=at, byteLength=len(b), byteStride=stride, target=target).items() if v is not None}); blob.append(b); at += len(b); return len(views) - 1
def acc(**k): access.append(k); return len(access) - 1
for p in PARTS:
    if not tris[p]: continue
    P = np.concatenate([t[1] for t in tris[p]]) - mid; N = np.concatenate([t[2] for t in tris[p]]); U = np.concatenate([t[3] for t in tris[p]]); M = np.concatenate([np.full(len(t[1]) // 3, t[0]) for t in tris[p]])
    a, b = P.min(0), P.max(0); c, s = (a + b) / 2, float((b - a).max() / 2)
    rec = np.zeros(len(P), dtype=[('p', 'i2', 3), ('pad', 'i2'), ('n', 'i1', 3), ('pad2', 'i1'), ('u', 'u2', 2)]); rec['p'], rec['n'], rec['u'] = np.round((P - c) / s * 32767), np.round(N * 127), np.round(np.clip(U, 0, 1) * 65535)
    raw = rec.view(np.dtype((np.void, rec.dtype.itemsize))).ravel(); _, first, inv = np.unique(raw, return_index=True, return_inverse=True); inv = inv.ravel(); _, f1 = np.unique(inv, return_index=True); run = inv[np.sort(f1)]; order = np.empty(len(first), 'i'); order[run] = np.arange(len(run)); I = order[inv].reshape(-1, 3); rec = rec[first][run]
    v = view(rec.tobytes(), 16, 34962); cnt = len(rec); at3 = dict(POSITION=acc(bufferView=v, byteOffset=0, componentType=5122, normalized=True, count=cnt, type='VEC3', min=rec['p'].min(0).tolist(), max=rec['p'].max(0).tolist()), NORMAL=acc(bufferView=v, byteOffset=8, componentType=5120, normalized=True, count=cnt, type='VEC3'), TEXCOORD_0=acc(bufferView=v, byteOffset=12, componentType=5123, normalized=True, count=cnt, type='VEC2'))
    prims = []
    for k in np.unique(M): ix = I[M == k].ravel().astype('u2' if cnt < 65536 else 'u4'); prims.append(dict(attributes=at3, indices=acc(bufferView=view(ix.tobytes(), None, 34963), componentType=5123 if cnt < 65536 else 5125, count=len(ix), type='SCALAR'), material=int(k)))
    meshes.append(dict(primitives=prims)); nodes.append(dict(name=p, mesh=len(meshes) - 1, translation=c.tolist(), scale=[s] * 3)); total += len(I); say(p, len(I), 'triangles', cnt, 'points', 'from', a.round(3), 'to', b.round(3))
iv = [view(b) for b in images]; tex = lambda i: {'index': i}
J = dict(asset=dict(version='2.0'), extensionsUsed=['EXT_texture_webp', 'KHR_mesh_quantization'], extensionsRequired=['EXT_texture_webp', 'KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=[len(nodes)])], nodes=nodes + [dict(name='gun', children=list(range(len(nodes))))], meshes=meshes,
    materials=[dict(doubleSided=True, pbrMetallicRoughness=dict(baseColorTexture=tex(0), metallicRoughnessTexture=tex(1)), occlusionTexture=tex(1), normalTexture=tex(2)), *plain.values()],
    textures=[dict(sampler=0, extensions=dict(EXT_texture_webp=dict(source=i))) for i in range(3)], images=[dict(mimeType='image/webp', bufferView=i) for i in iv], samplers=[{}], accessors=access, bufferViews=views, buffers=[dict(byteLength=at)])
j = json.dumps(J, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); b = b''.join(blob)
open(out, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(b)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(b), b'BIN\0') + b); say('wrote', out, (28 + len(j) + len(b)) // 1024, 'KB', total, 'triangles')
