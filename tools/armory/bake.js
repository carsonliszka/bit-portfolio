// Bakes the bunker: gathers the light at every point of the room over many passes, then writes
// site/armory/room (geometry, light sheets, haze volume, decals). Run with run.mjs.
import * as THREE from 'three';
import { GLTFLoader } from '../../site/workbench/js/GLTFLoader.js';
import { MeshoptDecoder } from '../../site/workbench/js/meshopt_decoder.module.js';
import { hooks, pegs, G, S1, slats, louv, decals, KEY, keyLen, PEN, CAGE, X, B, looks, blockers, dress, furnish, stock, rnd } from './room.js';

const N = +(new URLSearchParams(location.search).get('n') || 1400);
const v3 = (...a) => new THREE.Vector3(...a);
const save = (name, body) => fetch('/save?name=' + name, { method: 'POST', body }).then((r) => { if (!r.ok) throw new Error('save ' + name); });
const r = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.autoClear = false;

const src = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('../../site/workbench/room.glb')).scene;
src.updateMatrixWorld(true);
dress(src);
furnish();
{ const [can, rifleCase, bench, door, keypad] = await Promise.all(['can', 'case', 'bench', 'door', 'keypad'].map(async (k) => (await new GLTFLoader().loadAsync(`props/${k}.glb`)).scene)); stock({ 'can-a': can, 'can-b': can, case: rifleCase, bench, door, keypad }); }
S1.updateMatrixWorld(true);

/* where light is gathered: faces get a patch in the sheet, small parts one point per corner */
const SHEET = 2048, charts = [], verts = [], parts = {}, seen = new Map();
const meshes = []; S1.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) meshes.push(o); });
const chart = (o, c, du, dv, n, w, h, px) => { const k = { p: c.applyMatrix4(o.matrixWorld), du: du.transformDirection(o.matrixWorld).multiplyScalar(w), dv: dv.transformDirection(o.matrixWorld).multiplyScalar(h), n: n.transformDirection(o.matrixWorld), w: Math.max(2, Math.round(w * px)), h: Math.max(2, Math.round(h * px)), sw: w, sh: h, fill: looks[o.material.name]?.fill || 0 }; charts.push(k); return k; };
for (const o of meshes) {
  const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, Nn = g.attributes.normal, U = g.attributes.uv, E = g.attributes.edge, nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
  const box = o.geometry.userData.box, plane = o.geometry.userData.plane || (o.userData.decal && [o.userData.decal.w, o.userData.decal.h, 90]), name = o.material.name, list = (parts[name] ||= []), axis = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)];
  let face = null;
  if (box && Math.max(...box) >= 0.12) face = [0, 1, 2, 3, 4, 5].map((f) => { const a = [0, 0, 1, 1, 2, 2][f], s = f % 2 ? -1 : 1, u = (a + 1) % 3, w = (a + 2) % 3; const big = box[u] > 0.4 && box[w] > 0.8; return { a, u, w, k: chart(o, axis[a].clone().multiplyScalar(s * box[a] / 2), axis[u].clone(), axis[w].clone(), axis[a].clone().multiplyScalar(s), box[u], box[w], big ? 136 : 84) }; });
  if (plane) face = [{ u: 0, w: 1, k: chart(o, v3(), v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1), plane[0], plane[1], plane[2]) }];
  const size = box || plane, q = v3(), d = o.userData.decal;
  for (let i = 0; i < P.count; i++) {
    let c = null, s = 0, t = 0;
    if (face) { const f = face[plane ? 0 : Math.floor(i / 54)]; c = f.k; s = P.getComponent(i, f.u) / size[plane ? 0 : f.u] + 0.5; t = P.getComponent(i, f.w) / size[plane ? 1 : f.w] + 0.5; }
    q.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); const p = q.toArray(); q.fromBufferAttribute(Nn, i).applyMatrix3(nm).normalize(); const n = q.toArray();
    const key = [name, ...p.map((x) => Math.round(x * 2e4)), ...n.map((x) => Math.round(x * 120)), Math.round(U.getX(i) * 8e3), Math.round(U.getY(i) * 8e3), c ? charts.indexOf(c) : -1, E && E.getX(i) > 0.5 ? 1 : 0].join();
    let at = seen.get(key);
    if (at === undefined) { at = verts.length; seen.set(key, at); verts.push({ back: looks[name]?.back, fill: looks[name]?.fill || 0, p, n, u: U.getX(i), v: U.getY(i), e: E && E.getX(i) > 0.5 ? 1 : 0, c, s, t, d }); }
    list.push(at);
  }
}
console.log('corners', verts.length, 'faces', charts.length);
{ // pack the patches, tallest first
  let x = 0, y = 0, row = 0; for (const c of [...charts].sort((a, b) => b.h - a.h)) { const w = c.w + 2, h = c.h + 2; if (x + w > SHEET) { x = 0; y += row; row = 0; } c.x = x + 1; c.y = y + 1; x += w; row = Math.max(row, h); } if (y + row > SHEET) throw new Error('light sheet is full: ' + (y + row)); console.log('sheet used', y + row, 'of', SHEET); }
const loose = verts.filter((v) => !v.c); loose.forEach((v, i) => { v.g = i; });
const slatM = [], m4 = new THREE.Matrix4(); for (const im of slats) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m4); slatM.push(new THREE.Matrix4().multiplyMatrices(im.matrixWorld, m4)); }
const VOL = { min: [-2.4, 0, -3.2], size: [4.8, 2.8, 7], dim: [48, 28, 70] }, volN = VOL.dim[0] * VOL.dim[1] * VOL.dim[2];
const slatAt = loose.length, volAt = slatAt + slatM.length * 3, extra = volAt + volN, H = SHEET + Math.ceil(extra / SHEET);
const posA = new Float32Array(SHEET * H * 4), norA = new Float32Array(SHEET * H * 4);
const put = (i, p, n, k) => { posA.set([p.x, p.y, p.z, 1], i * 4); norA.set([n.x, n.y, n.z, k], i * 4); };
for (const c of charts) for (let j = -1; j <= c.h; j++) for (let i = -1; i <= c.w; i++) { const inU = Math.min(0.004 / c.sw, 0.2), inV = Math.min(0.004 / c.sh, 0.2), s = THREE.MathUtils.clamp(i / (c.w - 1), inU, 1 - inU) - 0.5, t = THREE.MathUtils.clamp(j / (c.h - 1), inV, 1 - inV) - 0.5; put((c.y + j) * SHEET + c.x + i, c.p.clone().addScaledVector(c.du, s).addScaledVector(c.dv, t), c.n, 1); }
const at = (i) => SHEET * SHEET + i;
loose.forEach((v) => put(at(v.g), v3(...v.p), v3(...v.n).multiplyScalar(v.back ? -1 : 1), 1)); // inside-out parts are lit from the side you see
slatM.forEach((m, i) => { [[[0, 0.004, 0.010], [0, 1, 0]], [[0, -0.007, 0.016], [0, 0, 1]], [[0, -0.018, 0.010], [0, -1, 0]]].forEach(([p, n], k) => put(at(slatAt + i * 3 + k), v3(...p).applyMatrix4(m), v3(...n).transformDirection(m), 1)); });
for (let i = 0; i < volN; i++) { const [a, b] = VOL.dim, x = i % a, y = Math.floor(i / a) % b, z = Math.floor(i / a / b); put(at(volAt + i), v3(...[x, y, z].map((c, k) => VOL.min[k] + (c + 0.5) / VOL.dim[k] * VOL.size[k])), v3(), 2); }
const data = (a) => { const t = new THREE.DataTexture(a, SHEET, H, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };

/* lamps */
const spot = (c, k, ang, pen, size) => { const l = new THREE.SpotLight(new THREE.Color(...c), k, 0, ang, pen, 2); l.castShadow = true; l.shadow.mapSize.set(size, size); l.shadow.camera.near = 0.04; l.shadow.camera.far = 9; S1.add(l, l.target); return l; };
const K1 = spot(KEY, 8.5, 1.12, 1, 2048), K2 = spot(KEY, 2.4, 1.05, 1, 1024), K3 = spot([1, 0.80, 0.54], 5.2, 0.98, 0.55, 1024), K4 = spot([1, 0.82, 0.60], 2.3, 1.3, 1, 1024), K5 = spot([1, 0.95, 0.86], 4.6, 0.46, 1, 1024), K6 = spot([1, 0.95, 0.86], 2.4, 0.22, 1, 512), VP = spot([1, 1, 1], 1, 1.3, 1, 512);
const j = (k) => (rnd() - 0.5) * k;
const lamps = [
  { l: K1, g: 0, set() { const x = j(keyLen); K1.position.set(0.62 + x, 2.43, B + 0.72 + j(0.05)); K1.target.position.set(0.62 + x, 1.15, B + 0.02); } },
  { l: K2, g: 1, set() { const z = j(1.05); K2.position.set(X - 0.54, 2.04, -2.12 + z); K2.target.position.set(X - 0.1, 0.7, -1.95 + z); } },
  { l: K3, g: 1, set() { const a = rnd() * 6.283, R = Math.sqrt(rnd()) * 0.05; K3.position.set(PEN.x + Math.cos(a) * R, PEN.y - 0.012, PEN.z + Math.sin(a) * R); K3.target.position.set(PEN.x, 0, PEN.z); } },
  { l: K4, g: 1, set() { K4.position.set(CAGE.x + j(0.08), CAGE.y - 0.02, B + 0.25 + rnd() * 0.03); K4.target.position.set(CAGE.x - 0.42, 0, B + 0.7); } },
  { l: K5, g: 0, set() { K5.position.set(-0.25 + rnd() * 0.16, 2.42, B + 1.15 + rnd() * 0.1); K5.target.position.set(-0.02, 1.80, B + 0.06); } },
  { l: K6, g: 0, set() { K6.position.set(1.20 + rnd() * 0.1, 2.42, B + 1.2 + rnd() * 0.1); K6.target.position.set(1.07, 1.82, B + 0.06); } },
];
const flux = lamps.slice(0, 4).map(({ l }) => l.intensity * Math.PI * (1 - Math.cos(l.angle))), FT = flux.reduce((a, b) => a + b), GI = 1.5;
const rc = new THREE.Raycaster(), occl = meshes.filter((o) => o.geometry.attributes.position.count < 3000 && !/decal|glow|mesh|prop/.test(o.material.name)).concat(blockers);
const cosDir = (n) => { const a = rnd() * 6.283, z = Math.sqrt(1 - rnd()), s = Math.sqrt(1 - z * z), t = Math.abs(n.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0), b = t.cross(n).normalize(), c = n.clone().cross(b); return n.clone().multiplyScalar(z).addScaledVector(b, Math.cos(a) * s).addScaledVector(c, Math.sin(a) * s).normalize(); };
function bounce() {
  let u = rnd() * FT, k = 0; while (u > flux[k]) u -= flux[k++];
  const l = lamps[k].l; let d = l.target.position.clone().sub(l.position).normalize(), o = l.position.clone(), n;
  for (let t = 0; t < 20; t++) { const e = cosDir(d); if (e.dot(d) > Math.cos(l.angle)) { d = e; break; } }
  const col = l.color.clone(), depth = rnd() < 0.5 ? 1 : 2;
  for (let i = 0; i < depth; i++) { rc.set(o, d); rc.near = 0.03; const hit = rc.intersectObjects(occl, false)[0]; if (!hit) { VP.intensity = 0; return 0; } n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); if (n.dot(d) > 0) n.negate(); const a = hit.object.userData.alb || [0.07, 0.07, 0.06]; col.r *= a[0] * 1.5; col.g *= a[1] * 1.5; col.b *= a[2] * 1.5; o = hit.point.clone().addScaledVector(n, 0.03); d = cosDir(n); }
  o.addScaledVector(n, 0.14); VP.position.copy(o); VP.target.position.copy(o).add(n); const m = Math.max(col.r, col.g, col.b); VP.color.copy(col).multiplyScalar(1 / m); VP.intensity = FT / Math.PI * 2 * GI * m; return lamps[k].g;
}

/* gathering */
const all = [...lamps.map((x) => x.l), VP], sum = [0, 1].map(() => new THREE.WebGLRenderTarget(SHEET, H, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
const gather = new THREE.ShaderMaterial({ depthTest: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  uniforms: { P: { value: data(posA) }, N: { value: data(norA) }, L: { value: all.map((l) => ({ p: v3(), d: v3(), c: v3(), m: l.shadow.matrix, ca: Math.cos(l.angle), pa: Math.cos(l.angle * (1 - l.penumbra)) })) }, ...Object.fromEntries(all.map((l, i) => ['s' + i, { value: null }])) },
  vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `#include <packing>
  uniform sampler2D P, N, s0, s1, s2, s3, s4, s5, s6; struct Li { vec3 p, d, c; mat4 m; float ca, pa; }; uniform Li L[7];
  float far(float z){ return .36 / (9. - z * 8.96); }
  vec3 one(Li l, sampler2D s, vec3 p, vec3 n, float k, float lift){ if (l.c.r + l.c.g + l.c.b <= 0.) return vec3(0.); vec3 q = p + n * lift, v = l.p - q; float d2 = dot(v, v); v /= sqrt(d2); float nl = k > 1.5 ? 1. : max(dot(n, v), 0.), cs = smoothstep(l.ca, l.pa, dot(-v, l.d)); if (nl * cs <= 0.) return vec3(0.);
    vec4 h = l.m * vec4(q, 1.); h.xyz /= h.w; float vis = far(h.z) <= far(unpackRGBAToDepth(texture2D(s, h.xy))) + .006 ? 1. : 0.; return l.c * nl * cs * vis / max(d2, .12); }
  void main(){ ivec2 t = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(P, t, 0), b = texelFetch(N, t, 0); if (b.w < .5) discard; vec3 p = a.xyz, n = b.xyz; float k = b.w;
    vec3 e = one(L[0], s0, p, n, k, .008) + one(L[1], s1, p, n, k, .008) + one(L[2], s2, p, n, k, .008) + one(L[3], s3, p, n, k, .008) + one(L[4], s4, p, n, k, .008) + one(L[5], s5, p, n, k, .008);
    if (k < 1.5) e += one(L[6], s6, p, n, k, .03);
    gl_FragColor = vec4(min(e, vec3(60.)), 1.); }` });
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), gather), qs = new THREE.Scene(), qc = new THREE.Camera(); quad.frustumCulled = false; qs.add(quad);
const away = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02), tiny = new THREE.WebGLRenderTarget(1, 1); away.position.set(0, 50, 0); away.lookAt(0, 90, 0);
for (const t of sum) { r.setRenderTarget(t); r.setClearColor(0, 0); r.clear(); }
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  lamps.forEach((l) => l.set()); const vg = bounce();
  r.setRenderTarget(tiny); r.render(S1, away);
  for (const g of [0, 1]) { all.forEach((l, k) => { const u = gather.uniforms.L.value[k], on = (k < 6 ? lamps[k].g : vg) === g; u.p.copy(l.position); u.d.copy(l.target.position).sub(l.position).normalize(); u.c.set(l.color.r, l.color.g, l.color.b).multiplyScalar(on ? l.intensity : 0); gather.uniforms['s' + k].value = l.shadow.map.texture; }); r.setRenderTarget(sum[g]); r.render(qs, qc); }
  if (i % 25 === 24) { const one = new Float32Array(4); r.readRenderTargetPixels(sum[0], 0, 0, 1, 1, one); await new Promise((f) => setTimeout(f)); }
}
console.log('passes', N, 'in', Math.round(performance.now() - t0), 'ms');

/* write it out; light is stored as its cube root over a ceiling of 24 */
const TOP = 24, enc = (x) => Math.min(255, Math.max(0, Math.round(Math.cbrt(x / N / TOP) * 255 + Math.random() - 0.5)));
const light = sum.map((t) => { const a = new Float32Array(SHEET * H * 4); r.readRenderTargetPixels(t, 0, 0, SHEET, H, a); return a; });
const fillOf = (k, n) => N * k * Math.max(0, n.y * 0.4 + n.z * 0.92);
for (const c of charts) if (c.fill) for (let y = c.y - 1; y <= c.y + c.h; y++) for (let x = c.x - 1; x <= c.x + c.w; x++) for (let q = 0; q < 3; q++) light[0][(y * SHEET + x) * 4 + q] += fillOf(c.fill, c.n) * KEY[q];
let peak = 0; for (const a of light) for (let i = 0; i < SHEET * SHEET * 4; i++) if (i % 4 < 3) peak = Math.max(peak, a[i] / N); console.log('brightest', peak.toFixed(1));
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, webp = (c, q) => new Promise((f) => c.toBlob(f, 'image/webp', q));
for (const g of [0, 1]) { const c = canvas(SHEET, SHEET), k = c.getContext('2d'), im = k.createImageData(SHEET, SHEET); for (let y = 0; y < SHEET; y++) for (let x = 0; x < SHEET; x++) { const i = (y * SHEET + x) * 4, o = ((SHEET - 1 - y) * SHEET + x) * 4; for (let q = 0; q < 3; q++) im.data[o + q] = enc(light[g][i + q]); im.data[o + 3] = 255; } k.putImageData(im, 0, 0); await save(`light-${'ab'[g]}.webp`, await webp(c, 0.96)); }
{ // stencils on one sheet
  const c = canvas(1024, 512), k = c.getContext('2d'); let x = 2, y = 2, row = 0; for (const o of decals) { const d = o.userData.decal, w = Math.round(d.w * 900), h = Math.round(d.h * 900); if (x + w + 2 > 1024) { x = 2; y += row + 4; row = 0; } const t = canvas(w, h), q = t.getContext('2d'); q.fillStyle = d.color; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = `700 ${h * 0.86}px Bahnschrift`; q.fillText(d.text, w / 2, h * 0.54); q.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { q.globalAlpha = rnd() * 0.8; const s = rnd() * rnd() * h * 0.06; q.fillRect(rnd() * w, rnd() * h, s * (1 + rnd() * 3), s); } k.drawImage(t, x, y); d.r = [x / 1024, 1 - (y + h) / 512, w / 1024, h / 512]; x += w + 4; row = Math.max(row, h); } if (y + row > 512) throw new Error('decal sheet is full'); await save('decals.webp', await webp(c, 0.95)); }
for (const v of verts) if (v.d) { v.u = v.d.r[0] + v.u * v.d.r[2]; v.v = v.d.r[1] + v.v * v.d.r[3]; }
const names = Object.keys(parts), index = new Uint32Array(names.reduce((a, n) => a + parts[n].length, 0)), groups = []; let o = 0; for (const n of names) { index.set(parts[n], o); groups.push([n, o, parts[n].length]); o += parts[n].length; }
const V = verts.length, F32 = (n) => new Float32Array(n), out = { pos: F32(V * 3), uv: F32(V * 2), nor: new Int8Array(V * 4), lit: new Uint16Array(V * 2), la: new Uint8Array(V * 4), lb: new Uint8Array(V * 4) };
verts.forEach((v, i) => { out.pos.set(v.p, i * 3); out.uv.set([v.u, v.v], i * 2); out.nor.set(v.n.map((x) => Math.round(x * 127)), i * 4); if (v.c) out.lit.set([(v.c.x + 0.5 + v.s * (v.c.w - 1)) / SHEET * 65535, (v.c.y + 0.5 + v.t * (v.c.h - 1)) / SHEET * 65535], i * 2); else { const k = at(v.g) * 4, soft = fillOf(v.fill, v3(...v.n)); for (let q = 0; q < 3; q++) { out.la[i * 4 + q] = enc(light[0][k + q] + soft * KEY[q]); out.lb[i * 4 + q] = enc(light[1][k + q]); } } out.la[i * 4 + 3] = v.e * 255; out.lb[i * 4 + 3] = v.c ? 0 : 255; });
const sg = louv.index ? louv.toNonIndexed() : louv, S = slatM.length, slat = { spos: new Float32Array(sg.attributes.position.array), snor: new Float32Array(sg.attributes.normal.array), suv: new Float32Array(sg.attributes.uv.array), smat: F32(S * 16), sl: new Uint8Array(S * 24) };
slatM.forEach((m, i) => { m.toArray(slat.smat, i * 16); for (let k = 0; k < 3; k++) for (const g of [0, 1]) { const a = at(slatAt + i * 3 + k) * 4; for (let q = 0; q < 3; q++) slat.sl[i * 24 + g * 12 + k * 4 + q] = enc(light[g][a + q]); } });
const vol = new Uint8Array(volN * 8); for (let i = 0; i < volN; i++) for (const g of [0, 1]) for (let q = 0; q < 3; q++) vol[g * volN * 4 + i * 4 + q] = enc(light[g][at(volAt + i) * 4 + q]);
const blocks = { index, ...out, ...slat, vol }, table = {}; let off = 0; const bits = []; for (const [k, a] of Object.entries(blocks)) { table[k] = [a.constructor.name, off, a.length]; const pad = (4 - a.byteLength % 4) % 4; bits.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(pad)); off += a.byteLength + pad; }
await save('room.bin', new Blob(bits));
await save('room.json', JSON.stringify({ top: TOP, table, groups, looks, slats: S, vol: VOL, hooks: hooks.map(([x, y]) => [x + G.position.x, y + G.position.y]), pegs: pegs.map(([x, y]) => [x + G.position.x, y + G.position.y]), wall: B, props: Object.values(looks).filter((l) => l.prop).map((l) => l.src) }));
console.log('triangles', index.length / 3 + S * slat.spos.length / 9, 'bytes', off, 'props', Object.values(looks).filter((l) => l.prop).map((l) => l.src).join());

/* the stand-in pistol as a model file of its own */
{ const h2 = src.getObjectByName('E_MI_handgun_02'), ix = h2.geometry.index, a = h2.geometry.attributes, bx = new THREE.Box3(v3(3.30, 1.1, -3.95), v3(3.62, 1.55, -3.5)), P = [], Nn = [], U = [], q = v3(), nm = new THREE.Matrix3().getNormalMatrix(h2.matrixWorld), pt = (i) => v3().fromBufferAttribute(a.position, i).applyMatrix4(h2.matrixWorld);
  for (let i = 0; i < ix.count; i += 3) { const t = [0, 1, 2].map((k) => ix.getX(i + k)); if (t.some((k) => bx.containsPoint(pt(k)))) for (const k of t) { P.push(...pt(k).toArray()); Nn.push(...q.fromBufferAttribute(a.normal, k).applyMatrix3(nm).normalize().toArray()); U.push(a.uv.getX(k), a.uv.getY(k)); } }
  const c = new THREE.Box3().setFromArray(P).getCenter(v3()), turn = new THREE.Matrix4().makeRotationZ(0.44); for (let i = 0; i < P.length; i += 3) { q.set(P[i], P[i + 1], P[i + 2]).sub(c).applyMatrix4(turn).toArray(P, i); q.set(Nn[i], Nn[i + 1], Nn[i + 2]).applyMatrix4(turn).toArray(Nn, i); }
  await save('pistol.json', JSON.stringify({ P, N: Nn, U })); }
window.ready = true; console.log('done');
