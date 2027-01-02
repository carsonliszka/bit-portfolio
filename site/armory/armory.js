import * as THREE from 'three';
import { GLTFLoader } from './js/GLTFLoader.js';
import { MeshoptDecoder } from './js/meshopt_decoder.module.js';
import { armory, projects, reload, site, imagePath, variantWidth } from '../js/config.js';

const gsap = window.gsap;
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const vec = (...a) => new THREE.Vector3(...a);

// The guns on the wall. To add one: put its model in guns/, its name, specs and renders in js/config.js, and a line here.
// on      which holder it hangs from: ['hooks' or 'pegs', number], then metres above it, to the right of it and out from the wall
// tilt    how it hangs, size: scale on the wall
// stand   where the camera goes when it is picked up, hold: how it sits in the hand [pitch, yaw, roll], fill: share of the picture it takes up
// lit     how strong the light on it is in the hand, for a paler finish; low: how far under the middle its lower labels go, for a tall gun
// parts   node name, label, side of the gun the label goes (-1 above, 1 below)
const GUNS = [
  {
    id: 'ak103', kind: 'Rifle', file: 'guns/ak103.glb', on: ['hooks', 0, 0.041, 0.081, 0.067], tilt: -0.0217, size: 1.16,
    stand: [0.40, 1.50, 0.18], hold: [0.14, -0.34, 0.12], fill: 0.64,
    parts: [['Muzzle', 'Muzzle', -1], ['Laser', 'Laser', -1], ['Handguard', 'Handguard', -1], ['Optic', 'Optic', -1], ['Receiver', 'Receiver', -1], ['Stock', 'Stock', -1], ['Foregrip', 'Foregrip', 1], ['Magazine', 'Magazine', 1], ['Grip', 'Grip', 1]],
  },
  {
    id: 'p226', kind: 'Pistol', file: 'guns/p226.glb', on: ['pegs', 1, -0.0184, 0.0125, 0.106], tilt: 0, size: 1.25,
    stand: [0.94, 1.52, -1.02], hold: [0.10, -0.46, 0.04], fill: 0.40, lit: 0.5, low: 27,
    parts: [['Hammer', 'Hammer', -1], ['Optic', 'Optic', -1], ['Slide', 'Slide', -1], ['Compensator', 'Compensator', -1], ['Magazine', 'Magazine', 1], ['Grip', 'Grip', 1], ['Frame', 'Frame', 1], ['Light', 'Light', 1]],
  },
  {
    id: 'ballerina', kind: 'Rifle', file: 'guns/ballerina.glb', on: ['hooks', 2, 0.0241, 0.004, 0.088], tilt: 0.0158, size: 1.1,
    stand: [0.98, 1.50, -1.22], hold: [0.14, -0.46, 0.10], fill: 0.64, lit: 0.5,
    parts: [['Stock', 'Stock', -1], ['Sight', 'Sight', -1], ['Scope', 'Scope', -1], ['Receiver', 'Receiver', -1], ['Forend', 'Handguard', -1], ['Tip', 'Muzzle', -1], ['Grip', 'Grip', 1], ['Magazine', 'Magazine', 1], ['Bipod', 'Bipod', 1]],
  },
];
GUNS.forEach((g, i) => { g.no = String(i + 1).padStart(2, '0'); g.info = [...armory, ...projects].find((p) => p.id === g.id); });

const OPEN = { p: vec(-0.42, 1.50, 0.92), t: vec(0.20, 1.17, -3.2), wide: 0.70, tall: [0, 0.62], slim: 0.51 }; // tall: sideways shift of eye and target on a phone, slim: share of the width that stays in view there
const DOOR = { p: vec(-1.05, 1.46, -0.55), t: vec(-1.36, 1.34, -3.2), wide: 0.46, tall: [-0.14, -0.40], lamp: -0.30 }; // lamp: where the flashlight rests, from the middle of the picture

// renderer and passes
const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.autoClear = false;
// everything but the gun layer has no see-through part, so it uses a colour format half the size
const slim = { format: 'RGB', internalFormat: 'R11F_G11F_B10F' };
const target = (samples, depth, clear) => new THREE.WebGLRenderTarget(4, 4, { samples, type: THREE.HalfFloatType, ...(clear ? {} : slim), depthBuffer: samples > 0, ...(depth ? { depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) } : {}) });
const rtRoom = target(4, true), rtGun = target(4, false, true), haze = target(0), soft = target(0);
const glow = [target(0), target(0)], wide = [target(0), target(0)], huge = [target(0), target(0)];

const NOISE = `float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., k = .5; for (int i = 0; i < 6; i++) { s += k * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; k *= .5; } return s; }`;
const flat = new THREE.Camera(), VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const sheet = new THREE.PlaneGeometry(2, 2);
function pass(frag, uniforms, extra) {
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(sheet, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { u: uniforms, to(rt) { renderer.setRenderTarget(rt); renderer.render(scene, flat); } };
}

// the room: geometry with its light baked in (tools/armory makes the files)
let got = 0, sum = 0;
function track(kb, promise) { sum += kb; return promise.then((x) => { got += kb; const p = Math.round(got / sum * 100); $('#word').style.setProperty('--fill', p + '%'); $('#pct').textContent = p; return x; }); }
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url); return r; };
async function image(url, { flip = true, color = false, wrap, repeat, sharp = 8, mips = true } = {}) {
  const t = new THREE.Texture(await createImageBitmap(await (await get(url)).blob(), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  t.flipY = false;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = wrap;
  if (repeat) t.repeat.set(...repeat);
  t.anisotropy = sharp;
  if (!mips) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  t.needsUpdate = true;
  return t;
}
const FIT = ['back', 'left', 'right', 'ceil', 'floor'], TILE = { steel: [0.5, 0.5], galv: [0.5, 0.5], wood: [0.5, 1] };
const surface = async (name, opt) => { const [map, normalMap, orm] = await Promise.all(['c', 'n', 'o'].map((k) => image(`room/${name}-${k}.webp`, { ...opt, color: k === 'c' }))); return { map, normalMap, roughnessMap: orm, metalnessMap: orm }; };

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), surfaces = {};
const R0 = await (await get('room/room.json')).json();
const [bin, lightA, lightB, decalMap, litKeys] = await Promise.all([
  track(3950, get('room/room.bin').then((r) => r.arrayBuffer())),
  track(133, image('room/light-a.webp', { mips: false, sharp: 1 })), track(119, image('room/light-b.webp', { mips: false, sharp: 1 })),
  track(75, image('room/decals.webp', { color: true })), track(10, image('room/keypad-lit.webp', { color: true })),
  ...FIT.map((n) => track(1500, surface(n, {}).then((s) => { surfaces[n] = s; }))),
  ...Object.entries(TILE).map(([n, repeat]) => track(350, surface(n, { repeat, wrap: THREE.MirroredRepeatWrapping }).then((s) => { surfaces[n] = s; }))),
  ...R0.props.map((n, i) => track(100, surface('prop-' + i, { flip: false, wrap: THREE.RepeatWrapping }).then((s) => { surfaces[n] = s; }))),
  ...GUNS.map((g) => track(1000, loader.loadAsync(g.file).then((f) => { g.model = f.scene; }))),
]);
const block = (k) => { const [type, at, n] = R0.table[k]; return new globalThis[type](bin, at, n); };

// the lamps again, for highlights and for light that follows the surface detail; a to b is the tube, d where it points
const aim = (from, to) => vec(...to).sub(vec(...from)).normalize();
const LAMPS = [
  { a: [-0.53, 2.43, -2.48], b: [1.77, 2.43, -2.48], d: aim([0, 2.43, -2.48], [0, 1.15, -3.18]), c: [1, 0.90, 0.74], k: 8.5, w: 1.12, soft: 1 },
  { a: [-0.17, 2.42, -2.00], b: [-0.17, 2.42, -2.00], d: aim([-0.17, 2.42, -2], [-0.02, 1.80, -3.14]), c: [1, 0.95, 0.86], k: 4.6, w: 0.46, soft: 1 },
  { a: [1.25, 2.42, -1.95], b: [1.25, 2.42, -1.95], d: aim([1.25, 2.42, -1.95], [1.07, 1.82, -3.14]), c: [1, 0.95, 0.86], k: 2.4, w: 0.22, soft: 1 },
  { a: [1.86, 2.04, -2.645], b: [1.86, 2.04, -1.595], d: aim([1.86, 2.04, -2.12], [2.30, 0.70, -1.95]), c: [1, 0.90, 0.74], k: 2.4, w: 1.05, soft: 1 },
  { a: [1.36, 1.588, -1.45], b: [1.36, 1.588, -1.45], d: vec(0, -1, 0), c: [1, 0.80, 0.54], k: 5.2, w: 0.98, soft: 0.55 },
  { a: [-1.20, 2.40, -2.935], b: [-1.20, 2.40, -2.935], d: aim([-1.20, 2.40, -2.935], [-1.62, 0, -2.50]), c: [1, 0.82, 0.60], k: 2.3, w: 1.3, soft: 1 },
];
const SHADE = { x: -0.93, y: 0.37, w: 3.1, h: 1.9, z: R0.wall + 0.034 };
const U = {
  lightA: { value: lightA }, lightB: { value: lightB }, power: { value: new THREE.Vector2(0, 0) }, amb: { value: 0 },
  shadeA: { value: null }, shadeB: { value: null }, lift: { value: 0 }, beam: { value: 0 }, torch: { value: { a: vec(), b: vec(), d: vec(0, 0, -1), c: vec(1, 0.93, 0.80).multiplyScalar(11), ca: Math.cos(0.36), pa: Math.cos(0.17) } }, shadeBox: { value: new THREE.Vector4(SHADE.x, SHADE.y, SHADE.w, SHADE.h) },
  sign: { value: vec(-1.42, 1.392, R0.wall + 0.200) }, alarm: { value: 0 },
  L: { value: LAMPS.map((l) => ({ a: vec(...l.a), b: vec(...l.b), d: l.d, c: vec(...l.c).multiplyScalar(l.k), ca: Math.cos(l.w), pa: Math.cos(l.w * (1 - l.soft)) })) },
};
// highlights roll off before edges are smoothed, so thin bright edges do not break into dots
const CALM = `#include <opaque_fragment>
{ float m = max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b), over = max(m - .7, 0.); if (over > 0.) gl_FragColor.rgb *= (.7 + over / (1. + over * 1.4)) / m; }`;
const LIT = `
uniform sampler2D lightA, lightB, shadeA, shadeB; uniform vec2 power; uniform float amb, lift; uniform vec4 shadeBox;
struct Lamp { vec3 a, b, d, c; float ca, pa; }; uniform Lamp L[6]; uniform Lamp torch; uniform float beam, alarm; uniform vec3 sign;
varying vec3 vP, vNw; centroid varying vec4 vLa, vLb; centroid varying vec2 vLit; centroid varying float vE; float wr_, du_;
const float LUM = .36;
void shine(Lamp l, int n, vec3 g, vec3 s, inout float flatLight, inout float bumpLight) {
  for (int i = 0; i < 4; i++) { if (i >= n) break; vec3 v = mix(l.a, l.b, (float(i) + .5) / float(n)) - vP; float d2 = dot(v, v); v /= sqrt(d2);
    float e = dot(l.c, vec3(LUM)) * smoothstep(l.ca, l.pa, dot(-v, l.d)) / max(d2, .12) / float(n); flatLight += e * max(dot(g, v), 0.); bumpLight += e * max(dot(s, v), 0.); }
}
vec3 gleam(Lamp l, vec3 s, vec3 eye, PhysicalMaterial m) {
  vec3 v = l.a - vP, t = l.b - l.a; vec3 r = reflect(-eye, s); float tt = dot(t, t), rt = dot(r, t), spread = 1.;
  if (tt > 1e-6) { v += t * clamp((dot(r, v) * rt - dot(v, t)) / max(tt - rt * rt, 1e-4), 0., 1.); float a = m.roughness * m.roughness; spread = a / min(a + sqrt(tt) * .25 / length(v), 1.); }
  float d2 = dot(v, v); v /= sqrt(d2); float nl = max(dot(s, v), 0.), cone = smoothstep(l.ca, l.pa, dot(-v, l.d)); if (nl * cone <= 0.) return vec3(0.);
  return l.c * nl * cone * spread / max(d2, .12) * BRDF_GGX(v, eye, s, m);
}`;
const LIGHT_IT = `#include <lights_fragment_maps>
{ vec3 ea, eb; if (vLb.a > .5) { ea = vLa.rgb; eb = vLb.rgb; } else { ea = texture2D(lightA, vLit).rgb; eb = texture2D(lightB, vLit).rgb; }
  ea = ea * ea * ea * ${R0.top.toFixed(1)}; eb = eb * eb * eb * ${R0.top.toFixed(1)};
  #ifdef WALL
  if (vP.z < ${(SHADE.z + 0.06).toFixed(3)}) { vec2 q = (vP.xy - shadeBox.xy) / shadeBox.zw; ea *= 1. - .93 * mix(texture2D(shadeA, q).r, texture2D(shadeB, q).r, lift); }
  #endif
  vec3 g = normalize(vNw) * (gl_FrontFacing ? 1. : -1.), s = inverseTransformDirection(normal, viewMatrix), eye = normalize(cameraPosition - vP);
  float fa = 0., ba = 0., fb = 0., bb = 0.;
  shine(L[0], 4, g, s, fa, ba); shine(L[1], 1, g, s, fa, ba); shine(L[2], 1, g, s, fa, ba);
  shine(L[3], 2, g, s, fb, bb); shine(L[4], 1, g, s, fb, bb); shine(L[5], 1, g, s, fb, bb);
  float seeA = clamp(dot(ea, vec3(LUM)) / (fa + .02), 0., 1.), seeB = clamp(dot(eb, vec3(LUM)) / (fb + .02), 0., 1.);
  irradiance += ea * power.x * clamp((ba + .15) / (fa + .15), 0., 2.) + eb * power.y * clamp((bb + .15) / (fb + .15), 0., 2.) + amb;
  if (seeA > 0.) reflectedLight.directSpecular += (gleam(L[0], s, eye, material) + gleam(L[1], s, eye, material) + gleam(L[2], s, eye, material)) * seeA * power.x;
  if (seeB > 0.) reflectedLight.directSpecular += (gleam(L[3], s, eye, material) + gleam(L[4], s, eye, material) + gleam(L[5], s, eye, material)) * seeB * power.y;
  // carried at the eye, so it needs no shadows of its own: what it cannot reach you cannot see
  if (beam > 0.) { vec3 v = torch.a - vP; float d2 = dot(v, v); v /= sqrt(d2); float q = dot(-v, torch.d), ring = smoothstep(torch.ca, torch.pa, q) * (.42 + .58 * smoothstep(.985, .9985, q)) * beam;
    irradiance += torch.c * ring * max(dot(s, v), 0.) / max(d2, .3); reflectedLight.directSpecular += gleam(torch, s, eye, material) * beam * .5; }
  // red off the sign on the door lock
  if (alarm > 0.) { vec3 v = sign - vP; float d2 = dot(v, v); irradiance += vec3(1., .035, .015) * alarm * max(dot(s, v / sqrt(d2)), 0.) / (d2 + .006); }
  // bare metal has no diffuse side, so hand it the light that came off the walls
  float ra = dot(ea, vec3(LUM)) / (fa + 1e-3), rb = dot(eb, vec3(LUM)) / (fb + 1e-3);
  reflectedLight.indirectSpecular += (ea * power.x * (ra > 1. ? 1. - 1. / ra : 1. - smoothstep(.1, .8, ra)) + eb * power.y * (rb > 1. ? 1. - 1. / rb : 1. - smoothstep(.1, .8, rb))) * .318 * material.specularColor;
  float up = power.x * .6 + power.y * .4; radiance *= up; iblIrradiance *= up;
}`;
const bulbs = [];
function material(name, look, slat) {
  if (look?.glow) { const m = new THREE.MeshBasicMaterial(); bulbs.push([m, look]); return m; }
  const decal = name === 'decal', tex = decal ? { map: decalMap } : surfaces[look.prop ? look.src : look.tex] || {}, fit = !!look?.fit;
  const m = new THREE.MeshStandardMaterial({ ...tex, roughness: tex.map ? 1 : look.ro, metalness: tex.map ? 1 : look.me, envMapIntensity: decal ? 0.1 : look.env });
  if (decal) Object.assign(m, { roughness: 0.85, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  else if (!look.prop) m.color.setRGB(...look.color);
  if (fit) { m.metalness = 0; m.metalnessMap = null; }
  if (look?.perf) Object.assign(m, { alphaMap: holes(), alphaTest: 0.5, alphaToCoverage: true });
  if (look?.perf || look?.two) m.side = THREE.DoubleSide;
  if (look?.back) m.side = THREE.BackSide;
  const wear = look?.wear || 0, dust = look?.dust || 0;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vP, vNw; centroid varying vec4 vLa, vLb; centroid varying vec2 vLit; centroid varying float vE;
      ${slat ? 'attribute vec4 s0, s1, s2, s3, s4, s5;' : 'attribute vec4 la, lb; attribute vec2 lit;'}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wp_ = vec4(transformed, 1.); vec3 nn_ = objectNormal;
      ${slat ? `wp_ = instanceMatrix * wp_; vec3 k_ = vec3(max(nn_.y, 0.), abs(nn_.z) + abs(nn_.x) + .001, max(-nn_.y, 0.)); k_ /= k_.x + k_.y + k_.z; nn_ = mat3(instanceMatrix) * nn_;
      vE = 0.; vLit = vec2(0.); vLa = vec4(s0.rgb * k_.x + s1.rgb * k_.y + s2.rgb * k_.z, 1.); vLb = vec4(s3.rgb * k_.x + s4.rgb * k_.y + s5.rgb * k_.z, 1.);` : 'vE = la.a; vLa = la; vLb = lb; vLit = lit;'}
      vP = (modelMatrix * wp_).xyz; vNw = normalize(mat3(modelMatrix) * nn_);`);
    s.fragmentShader = `${name === 'panel' ? '#define WALL\n' : ''}` + s.fragmentShader.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${NOISE}\n${LIT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      wr_ = 0.; du_ = 0.;
      ${wear ? `if (vE > .1) { wr_ = clamp(${wear.toFixed(2)} * smoothstep(.50, .78, vE * .75 + .55 * (fbm((vP.xy + vP.zx * 1.31) * 26.) - .28)), 0., 1.); diffuseColor.rgb = mix(diffuseColor.rgb, ${look.bare || 'vec3(.33,.32,.30)'}, wr_); }` : ''}
      ${dust ? `if (vNw.y > .75) { du_ = ${dust.toFixed(2)} * smoothstep(.75, .98, vNw.y) * smoothstep(.25, .6, fbm(vP.xz * 9.)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.23, .215, .185), du_ * .55); }` : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, .38, wr_), .95, du_);')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, ${look?.bare ? '0.' : '.9'}, wr_) * (1. - du_);`)
      .replace('#include <lights_fragment_maps>', LIGHT_IT).replace('#include <opaque_fragment>', CALM);
  };
  m.customProgramCacheKey = () => [name === 'panel', slat, wear, dust, look?.bare, look?.back].join();
  return m;
}
function holes() {
  const c = document.createElement('canvas'), k = c.getContext('2d'), s = 32; c.width = c.height = 512;
  k.fillStyle = '#fff'; k.fillRect(0, 0, 512, 512); k.fillStyle = '#000';
  for (let i = 0; i <= 16; i++) for (let j = 0; j <= 32; j++) { const x = i * s + (j % 2) * s / 2, y = j * s / 2; k.beginPath(); k.moveTo(x, y - 11); k.lineTo(x + 11, y); k.lineTo(x, y + 11); k.lineTo(x - 11, y); k.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const room = new THREE.Scene(), index = new THREE.BufferAttribute(block('index'), 1);
const shared = { position: new THREE.BufferAttribute(block('pos'), 3), normal: new THREE.BufferAttribute(block('nor'), 4, true), uv: new THREE.BufferAttribute(block('uv'), 2), lit: new THREE.BufferAttribute(block('lit'), 2, true), la: new THREE.BufferAttribute(block('la'), 4, true), lb: new THREE.BufferAttribute(block('lb'), 4, true) };
for (const [name, start, count] of R0.groups) {
  const g = new THREE.BufferGeometry(); g.setIndex(index); g.setDrawRange(start, count);
  for (const k in shared) g.setAttribute(k, shared[k]);
  const mesh = new THREE.Mesh(g, material(name, R0.looks[name]));
  mesh.frustumCulled = false; mesh.renderOrder = FIT.includes(name) ? 1 : 0;
  room.add(mesh);
}
{ // the slots pressed into the steel wall: one shape, placed many times
  const g = new THREE.BufferGeometry(); for (const [k, from, n] of [['position', 'spos', 3], ['normal', 'snor', 3], ['uv', 'suv', 2]]) g.setAttribute(k, new THREE.BufferAttribute(block(from), n));
  const light = new THREE.InstancedInterleavedBuffer(block('sl'), 24); for (let i = 0; i < 6; i++) g.setAttribute('s' + i, new THREE.InterleavedBufferAttribute(light, 4, i * 4, true));
  const mesh = new THREE.InstancedMesh(g, material('panel', R0.looks.panel, true), R0.slats); mesh.instanceMatrix = new THREE.InstancedBufferAttribute(block('smat'), 16); mesh.frustumCulled = false; room.add(mesh);
}
// the lock on the door: a sign of round lamps, seven high, that keeps running, and numbers lit from inside
const sign = (() => {
  const E = [31, 16, 16, 30, 16, 16, 31], R = [30, 17, 17, 30, 20, 18, 17], O = [14, 17, 17, 17, 17, 17, 14], n = 48, seen = 32, px = 16, on = [], c = document.createElement('canvas'), k = c.getContext('2d'); c.width = n * px; c.height = 7 * px;
  [E, R, R, O, R].forEach((g, i) => g.forEach((row, y) => { for (let x = 0; x < 5; x++) if (row >> (4 - x) & 1) on.push([i * 6 + x, y]); }));
  const dot = (x, y, r, fill) => { k.fillStyle = fill; k.beginPath(); k.arc((x + 0.5) * px, (y + 0.5) * px, r, 0, 7); k.fill(); };
  k.fillStyle = '#050101'; k.fillRect(0, 0, c.width, c.height);
  for (let x = 0; x < n; x++) for (let y = 0; y < 7; y++) dot(x, y, 5.6, '#2a0806');
  for (const [x, y] of on) { dot(x, y, 7.6, '#7a0f08'); dot(x, y, 6.4, '#ff2a14'); dot(x, y, 3, '#ff6a48'); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.repeat.x = seen / n; map.anisotropy = 8;
  const put = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(-1.42 + x, 1.2 + y, R0.wall + 0.0925 + z); o.frustumCulled = false; room.add(o); return m; };
  const text = put(new THREE.PlaneGeometry(0.1229, 0.0269), new THREE.MeshBasicMaterial({ map }), 0, 0.192, 0.0536), lamp = put(new THREE.CircleGeometry(0.0024, 16), new THREE.MeshBasicMaterial(), -0.0564, 0.156, 0.0552);
  const keys = put(new THREE.PlaneGeometry(0.126, 0.155), new THREE.MeshBasicMaterial({ map: litKeys, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.0735, 0.0654);
  const lit = Array.from({ length: n }, (_, a) => on.filter(([x]) => (x - a + n) % n < seen).length / on.length);
  return (time, power) => {
    const a = Math.floor(time * 13) % n; map.offset.x = a / n;
    text.color.setScalar(3.2 * power); lamp.color.setRGB(3.4, 0.12, 0.06).multiplyScalar(power * (time % 1 < 0.5 ? 1 : 0.06)); keys.color.setRGB(1.5, 0.07, 0.03).multiplyScalar(power);
    U.alarm.value = 0.017 * power * (0.25 + 0.75 * lit[a]);
  };
})();
const volume = (() => { const a = block('vol'), n = a.length / 2; return [0, 1].map((i) => { const t = new THREE.Data3DTexture(a.subarray(i * n, i * n + n), ...R0.vol.dim); t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; }); })();

// passes: haze in the lamp light, focus, glow, film
const air = pass(`precision highp sampler3D; varying vec2 u; uniform sampler2D z; uniform sampler3D va, vb; uniform mat4 inv; uniform vec3 cp, lo, size; uniform vec2 power; ${NOISE}
  void main(){ vec4 w = inv * vec4(u * 2. - 1., texture2D(z, u).r * 2. - 1., 1.); vec3 v = w.xyz / w.w - cp; float len = length(v), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); vec3 fog = vec3(0.);
    for (int i = 0; i < 12; i++) { vec3 p = cp + v * (float(i) + j) / 12., q = (p - lo) / size; vec3 a = texture(va, q).rgb, b = texture(vb, q).rgb; fog += (a * a * a * power.x + b * b * b * power.y) * (.55 + .9 * vn(p.xz * 2.3 + p.y * 1.7)); }
    gl_FragColor = vec4(fog * ${R0.top.toFixed(1)} * .006 * .5 * len / 12., 1.); }`,
{ z: { value: rtRoom.depthTexture }, va: { value: volume[0] }, vb: { value: volume[1] }, inv: { value: new THREE.Matrix4() }, cp: { value: vec() }, lo: { value: vec(...R0.vol.min) }, size: { value: vec(...R0.vol.size) }, power: U.power });
const HAZY = `uniform sampler2D t, haze; uniform vec2 hp; vec3 seen(vec2 p){ return min(texture2D(t, p).rgb, vec3(16.)) + (texture2D(haze, p + hp).rgb + texture2D(haze, p - hp).rgb + texture2D(haze, p + vec2(hp.x, -hp.y)).rgb + texture2D(haze, p - vec2(hp.x, -hp.y)).rgb) * .25; }`;
const roomU = () => ({ t: { value: rtRoom.texture }, haze: { value: haze.texture }, hp: { value: new THREE.Vector2() } });
const first = pass(`varying vec2 u; ${HAZY} uniform vec2 px; void main(){ gl_FragColor = vec4((seen(u - px) + seen(u + px) + seen(u + vec2(px.x, -px.y)) + seen(u - vec2(px.x, -px.y))) * .25, 1.); }`, { ...roomU(), px: { value: new THREE.Vector2() } });
const focus = pass(`varying vec2 u; ${HAZY} uniform vec2 rad; void main(){ vec3 s = vec3(0.); for (int i = 0; i < 28; i++) { float f = float(i), q = sqrt((f + .5) / 28.), g = f * 2.39996; vec2 p = u + vec2(cos(g), sin(g)) * q * rad; s += min(texture2D(t, p).rgb, vec3(9.)) + texture2D(haze, p).rgb; } gl_FragColor = vec4(s / 28., 1.); }`, { ...roomU(), rad: { value: new THREE.Vector2() } });
const shrink = pass(`varying vec2 u; uniform sampler2D t; uniform vec2 px; void main(){ gl_FragColor = vec4((texture2D(t, u - px).rgb + texture2D(t, u + px).rgb + texture2D(t, u + vec2(px.x, -px.y)).rgb + texture2D(t, u - vec2(px.x, -px.y)).rgb) * .25, 1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
const blur = pass(`varying vec2 u; uniform sampler2D t; uniform vec2 d;
  void main(){ vec3 c = texture2D(t, u).rgb * .1964;
    c += (texture2D(t, u + d * 1.41).rgb + texture2D(t, u - d * 1.41).rgb) * .2969;
    c += (texture2D(t, u + d * 3.29).rgb + texture2D(t, u - d * 3.29).rgb) * .0945;
    c += (texture2D(t, u + d * 5.18).rgb + texture2D(t, u - d * 5.18).rgb) * .0104; gl_FragColor = vec4(c, 1.); }`, { t: { value: null }, d: { value: new THREE.Vector2() } });
function smear([a, b], steps) { for (const s of steps) { blur.u.t.value = a.texture; blur.u.d.value.set(s / a.width, 0); blur.to(b); blur.u.t.value = b.texture; blur.u.d.value.set(0, s / a.height); blur.to(a); } }
function reduce(from, to) { shrink.u.t.value = from.texture; shrink.u.px.value.set(1 / to.width / 4, 1 / to.height / 4); shrink.to(to); }
const film = pass(`varying vec2 u; ${HAZY} uniform sampler2D gun, soft, glow, wide, huge; uniform vec2 res, px; uniform float held, ex, time, crisp; ${NOISE}
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
  void main(){ vec2 d = u - .5, ca = d * dot(d, d) * .0035;
    vec3 c = vec3(0.), air = vec3(0.);
    if (held < 1.) { vec3 m = texture2D(t, u).rgb; c = min(vec3(texture2D(t, u + ca).r, m.g, texture2D(t, u - ca).b), vec3(16.));
      if (crisp > 0.) { vec3 n = min((texture2D(t, u + vec2(px.x, 0.)).rgb + texture2D(t, u - vec2(px.x, 0.)).rgb + texture2D(t, u + vec2(0., px.y)).rgb + texture2D(t, u - vec2(0., px.y)).rgb) * .25, vec3(16.)); c += clamp(min(m, vec3(16.)) - n, -.25, .25) * crisp; c = max(c, vec3(0.)); }
      air = (texture2D(haze, u + hp).rgb + texture2D(haze, u - hp).rgb + texture2D(haze, u + vec2(hp.x, -hp.y)).rgb + texture2D(haze, u - vec2(hp.x, -hp.y)).rgb) * .25; c += air; }
    if (held > 0.) c = mix(c, texture2D(soft, u).rgb, smoothstep(0., .12, held));
    c = c * .90 + texture2D(glow, u).rgb * .06 + texture2D(wide, u).rgb * .045 + texture2D(huge, u).rgb * .03;
    vec4 g = texture2D(gun, u) * step(1e-5, held); c = c * (1. - clamp(g.a, 0., 1.)) + g.rgb + air * clamp(g.a, 0., 1.) * (1. - held);
    c *= ex; c *= 1. - smoothstep(.25, 1.05, length(d * vec2(1.15, 1.))) * .62; float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, .90); c = mix(c, c * vec3(.93, 1., .93), smoothstep(.12, 0., l));
    c = pow(aces(c), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .22); c += (h1(u * res + fract(time) * 91.7) - .5) * .028; gl_FragColor = vec4(c, 1.); }`,
{ ...roomU(), gun: { value: rtGun.texture }, soft: { value: soft.texture }, glow: { value: glow[0].texture }, wide: { value: wide[0].texture }, huge: { value: huge[0].texture }, res: { value: new THREE.Vector2() }, px: { value: new THREE.Vector2() }, crisp: { value: 0 }, held: { value: 0 }, ex: { value: 2.5 }, time: { value: 0 } });

// the guns, in a scene of their own with real lights
const rack = new THREE.Scene(), wallLights = [], handLights = [];
function lamp(list, c, k, p, t, w, pen, shadow) {
  const l = new THREE.SpotLight(new THREE.Color(...c), 0, 0, w, pen, 2);
  l.position.set(...p); l.target.position.set(...t);
  if (shadow) { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.004; l.shadow.radius = 4; l.shadow.camera.near = 0.1; l.shadow.camera.far = 6; l.shadow.autoUpdate = false; }
  rack.add(l, l.target); list.push([l, k]); return l;
}
lamp(wallLights, [1, 0.90, 0.74], 4.25, [0.05, 2.43, -2.48], [0.05, 1.15, -3.18], 1.12, 1, true);
lamp(wallLights, [1, 0.90, 0.74], 4.25, [1.20, 2.43, -2.48], [1.20, 1.15, -3.18], 1.12, 1, true);
lamp(wallLights, [1, 0.95, 0.86], 4.6, [-0.17, 2.42, -2.0], [-0.02, 1.80, -3.14], 0.46, 1, true);
lamp(wallLights, [1, 0.95, 0.86], 2.4, [1.25, 2.42, -1.95], [1.07, 1.82, -3.14], 0.22, 1);
// round the gun in the hand: offsets from it, for one about 0.93 m long
const RIMS = [[[1, 0.93, 0.80], 9, [-0.86, 1.0, 0.82]], [[1, 0.96, 0.88], 5.5, [-1.46, 0.2, 1.82]], [[1, 0.82, 0.58], 9, [1.54, 0.3, -0.98]], [[0.86, 0.95, 0.88], 5, [-1.76, -0.1, -1.08]], [[1, 0.90, 0.74], 2.0, [0.05, 0.94, -1.06]]];
RIMS.forEach(([c, k], i) => lamp(handLights, c, k, [0, 0, 0], [0, 0, 0], 0.5, 1, i === 0));

const calm = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', CALM); };
const clay = new THREE.MeshStandardMaterial({ color: 0x5f5c57, roughness: 0.82, metalness: 0 });
for (const g of GUNS) {
  const body = new THREE.Group(), size = vec(), centre = vec(); body.add(g.model); body.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body); box.getSize(size); box.getCenter(centre); g.model.position.sub(centre); g.length = size.x;
  const [kind, n, up, along = 0, out = 0.09] = g.on, [x, y] = R0[kind][n], tilted = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, g.tilt));
  g.home = { p: vec(x + along, y + up, R0.wall + out).add(centre.clone().multiplyScalar(g.size).applyQuaternion(tilted)), q: tilted };
  body.position.copy(g.home.p); body.quaternion.copy(g.home.q); body.scale.setScalar(g.size);
  g.body = body; g.meshes = [];
  body.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.material = o.material.clone(); for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (o.material[k]) o.material[k].anisotropy = 8; o.material.onBeforeCompile = calm; g.meshes.push({ mesh: o, own: o.material }); } });
  g.proxy = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z)); g.proxy.visible = false; body.add(g.proxy);
  body.updateMatrixWorld(true);
  g.labels = g.parts.map(([node, label, side]) => { const part = g.model.getObjectByName(node); let tris = 0; part.traverse((o) => { if (o.isMesh) tris += o.geometry.index.count / 3; }); return { label, side, tris, at: body.worldToLocal(new THREE.Box3().setFromObject(part).getCenter(vec())) }; });
  g.near = 0;
  rack.add(body);
}

// the shadow the guns throw on the wall, summed from many points along the lamps. A: every gun, B: all but the one in the hand
const shade = [0, 1].map(() => new THREE.WebGLRenderTarget(1024, 628, { type: THREE.HalfFloatType, depthBuffer: false }));
const pile = new THREE.WebGLRenderTarget(1024, 628, { type: THREE.HalfFloatType, depthBuffer: false }), mask = new THREE.WebGLRenderTarget(1024, 628, { depthBuffer: false });
const cast = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, uniforms: { from: { value: vec() }, box: U.shadeBox, z: { value: SHADE.z } },
  vertexShader: 'uniform vec3 from; uniform vec4 box; uniform float z; void main(){ vec3 w = (modelMatrix * vec4(position, 1.)).xyz, h = from + (w - from) * (z - from.z) / (w.z - from.z); gl_Position = vec4((h.xy - box.xy) / box.zw * 2. - 1., 0., 1.); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.); }' });
const heap = pass('varying vec2 u; uniform sampler2D t; uniform vec3 from, d, c; uniform float ca, pa, z; uniform vec4 box; void main(){ vec3 v = from - vec3(box.xy + u * box.zw, z); float d2 = dot(v, v); v /= sqrt(d2); float e = c.x * smoothstep(ca, pa, dot(-v, d)) * v.z / d2; gl_FragColor = vec4(e * texture2D(t, u).r, e, 0., 1.); }',
  { t: { value: mask.texture }, from: cast.uniforms.from, d: { value: vec() }, c: { value: vec() }, ca: { value: 0 }, pa: { value: 0 }, z: { value: SHADE.z }, box: U.shadeBox }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
const settle = pass('varying vec2 u; uniform sampler2D t; void main(){ vec4 a = texture2D(t, u); gl_FragColor = vec4(a.r / max(a.g + .06, 1e-3), 0., 0., 1.); }', { t: { value: pile.texture } });
const STEPS = [...Array(30).keys()].map((i) => [0, (i + 0.5) / 30, 1 / 30]).concat(...[1, 2].map((l) => [...Array(8).keys()].map((i) => [l, i / 8, 1 / 8]))).sort((a, b) => (a[1] * 7.3 % 1) - (b[1] * 7.3 % 1));
let shading = null;
function startShade(to, without) { shading = { to, without, i: 0 }; renderer.setRenderTarget(pile); renderer.setClearColor(0, 0); renderer.clear(); }
function stepShade(n) {
  if (!shading) return;
  const { to, without } = shading, spot = cast.uniforms.from.value;
  for (const g of GUNS) { g.body.visible = g !== without; }
  for (const g of GUNS) if (g !== without) { g.body.position.copy(g.home.p); g.body.updateMatrixWorld(true); }
  rack.overrideMaterial = cast; renderer.setClearColor(0, 0);
  for (; n-- && shading.i < STEPS.length; shading.i++) {
    const [l, t, w] = STEPS[shading.i], L = U.L.value[l]; spot.lerpVectors(L.a, L.b, t); if (l) spot.x += (t - 0.44) * 0.16;
    renderer.setRenderTarget(mask); renderer.clear(); renderer.render(rack, cam);
    heap.u.d.value.copy(L.d); heap.u.c.value.set(LAMPS[l].k * w, 0, 0); heap.u.ca.value = L.ca; heap.u.pa.value = L.pa; heap.to(pile);
  }
  rack.overrideMaterial = null;
  for (const g of GUNS) g.body.visible = true;
  if (shading.i >= STEPS.length) shading = null;
  settle.to(shade[to]);
}
U.shadeA.value = shade[0].texture; U.shadeB.value = shade[1].texture;

// state
const cam = new THREE.PerspectiveCamera(43, 16 / 9, 0.05, 30);
let W = 1, H = 1, R = 10, sharp = Math.min(devicePixelRatio || 1, 1.5), fine = sharp, tall = 0; // sharp: size the room is drawn at, fine: the gun and the page
const S = { a: 0, b: 0, beam: 0, ex: 2.5, cam: 0, k: 0, x: 1 }; // lamp power, exposure, camera travel, gun travel, the wipe to clay
const mouse = new THREE.Vector2(), sway = new THREE.Vector2(), spin = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
let gun = null, view = null, hot = null, turning = null, mode = 'finished', roomDirty = true, busy = false, ready = false;
const held = { p: vec(), q: new THREE.Quaternion(), dist: 1 };

function resize() {
  W = innerWidth; H = innerHeight; R = parseFloat(getComputedStyle(document.documentElement).fontSize);
  renderer.setPixelRatio(fine); renderer.setSize(W, H, false);
  const w = Math.round(W * sharp), h = Math.round(H * sharp);
  rtRoom.setSize(w, h); rtGun.setSize(Math.round(W * fine), Math.round(H * fine));
  for (const [rt, n] of [[haze, 2], [soft, 2], [glow[0], 4], [glow[1], 4], [wide[0], 12], [wide[1], 12], [huge[0], 36], [huge[1], 36]]) rt.setSize(Math.ceil(w / n), Math.ceil(h / n));
  for (const p of [first, focus, film]) p.u.hp.value.set(0.5 / haze.width, 0.5 / haze.height);
  first.u.px.value.set(1 / w, 1 / h); film.u.px.value.set(1 / w, 1 / h); film.u.res.value.set(rtGun.width, rtGun.height); film.u.crisp.value = clamp((fine - sharp) * 1.6, 0, 0.6);
  cam.aspect = W / H; tall = 1 - clamp((cam.aspect - 0.5) / 1.28, 0, 1);
  if (gun) aimHand();
  roomDirty = true;
}
// half the picture's width at one metre: full on wide screens, only the guns on a phone
const spread = (v) => { const s = lerp(v.wide, v.wide * (v.slim || 0.36), tall); return Math.min(s, v.wide) / Math.min(cam.aspect, 16 / 9); };
function shot(v, out) { out.p.copy(v.p); out.t.copy(v.t); if (v.tall) { out.p.x += v.tall[0] * tall; out.t.x += v.tall[1] * tall; } out.up = spread(v); return out; }
const A = { p: vec(), t: vec() }, Z = { p: vec(), t: vec() }, now = { p: vec(), t: vec() };
function moveCamera(time) {
  shot(OPEN, A);
  const free = 1 - S.cam;
  if (view) shot(view, Z);
  now.p.copy(A.p); now.t.copy(A.t); let up = A.up;
  if (view) { now.p.lerp(Z.p, S.cam); now.p.y += Math.sin(S.cam * Math.PI) * 0.05; now.t.lerp(Z.t, S.cam); up = lerp(A.up, Z.up, S.cam); }
  const loose = view && gun ? free : 1 - S.cam * 0.6;
  now.p.x += (sway.x * 0.42 + Math.sin(time * 0.31) * 0.012) * loose; now.p.y += (-sway.y * 0.18 + Math.sin(time * 0.43 + 1) * 0.008) * loose;
  cam.position.copy(now.p); cam.lookAt(now.t); cam.fov = 2 * Math.atan(up) * 180 / Math.PI; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
const far = new THREE.PerspectiveCamera();
function aimHand() { // where the gun ends up, worked out from the camera's last position
  shot(view, Z); far.position.copy(Z.p); far.lookAt(Z.t); const half = Z.up * cam.aspect;
  held.dist = gun.length / (2 * half * lerp(gun.fill, Math.min(gun.fill * 1.45, 0.9), tall));
  held.p.set(lerp(0.05, 0, tall) * held.dist, lerp(0.004, 0.10, tall) * held.dist, -held.dist).applyQuaternion(far.quaternion).add(far.position); held.q.copy(far.quaternion);
  const s = gun.length / 0.93; RIMS.forEach(([, k, o], i) => { const l = handLights[i]; l[0].position.set(...o).multiplyScalar(s).add(held.p); l[0].target.position.copy(held.p); l[1] = k * s * s; });
}
addEventListener('resize', () => { resize(); });

// hovering a gun
const ray = new THREE.Raycaster(), v = vec();
const toScreen = (p) => { p.project(cam); return [(p.x * 0.5 + 0.5) * W, (0.5 - p.y * 0.5) * H]; };
function setHot(next) { if (next === hot) return; hot = next; document.body.classList.toggle('is-hot', !!hot); $('#tag').classList.toggle('is-on', !!hot); if (hot) $('#tag b').textContent = hot.info.title; }
function gunAt(x, y) { ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam); return GUNS.find((g) => ray.intersectObject(g.proxy, false).length) || null; }
function frameTag() {
  const s = hot.proxy.geometry.parameters; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < 8; i++) { v.set((i & 1 ? 0.5 : -0.5) * s.width, (i & 2 ? 0.5 : -0.5) * s.height, (i & 4 ? 0.5 : -0.5) * s.depth); const [x, y] = toScreen(hot.body.localToWorld(v)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const b = 1.6 * R, m = 1.2 * R; x0 -= m; y0 -= m; x1 += m; y1 += m;
  $('#tag path').setAttribute('d', [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]].map(([x, y, i, j]) => `M${x + i * b} ${y}H${x}V${y + j * b}`).join(''));
  $('#tag p').style.transform = `translate(${x0}px, ${y1 + 1.4 * R}px)`;
}

// picking up, putting back, and the door
function setMode(next, quick) {
  mode = next;
  gsap.to(S, { x: mode === 'clay' ? 0 : 1, duration: quick ? 0 : 0.9, ease: 'power3.inOut', overwrite: 'auto' });
  for (const t of $$('[data-mode]')) t.classList.toggle('is-on', t.dataset.mode === mode);
}
const dim = (a, b, ex, duration) => gsap.to(S, { a, b, ex, duration, ease: 'power2.inOut' });
function pickUp(next) {
  if (view || busy || !next || !ready) return;
  gun = next; busy = true; setHot(null); setMode('finished', true); Object.assign(spin, { yaw: 0, pitch: 0, vy: 0, vp: 0 });
  view = { p: vec(...gun.stand), t: vec(gun.stand[0] + 0.2, gun.stand[1] - 0.06, R0.wall), wide: 0.476 };
  aimHand(); startShade(1, gun); fill(gun);
  document.body.classList.add('is-held'); $('#held').classList.add('no-labels');
  gsap.to('#home', { autoAlpha: 0, duration: 0.35 });
  gsap.to(S, { cam: 1, duration: 1.9, ease: 'power3.inOut' }); dim(0.31, 0.62, 1.9, 1.6);
  gsap.to(S, { k: 1, duration: 1.65, delay: 0.25, ease: 'power3.inOut', onComplete() { busy = false; $('#held').classList.remove('no-labels'); } });
  gsap.to('#held', { autoAlpha: 1, duration: 0.6, delay: 1.25 });
  gsap.fromTo('#held .in', { y: '2.4rem' }, { y: 0, duration: 0.9, delay: 1.2, stagger: 0.06, ease: 'power3.out' });
}
function putBack() {
  if (!view || busy) return;
  busy = true; const g = gun; document.body.classList.remove('is-held', 'is-door'); $('#held').classList.add('no-labels');
  gsap.to(['#held', '#door'], { autoAlpha: 0, duration: 0.3 }); dim(1, 1, 2.5, 1.5); gsap.to(S, { beam: 0, duration: 0.25 });
  gsap.to('#home', { autoAlpha: 1, duration: 0.5, delay: 1.1 });
  if (g) { setMode('finished'); gsap.to(S, { k: 0, duration: 1.35, ease: 'power3.inOut' }); }
  gsap.to(S, { cam: 0, duration: 1.75, ease: 'power3.inOut', onComplete() { gun = null; view = null; busy = false; } });
}
function toDoor() {
  if (view || busy || !ready) return;
  view = DOOR; busy = true; setHot(null); document.body.classList.add('is-door');
  gsap.to('#home', { autoAlpha: 0, duration: 0.35 }); dim(0.16, 0.7, 2.7, 1.5);
  gsap.timeline({ delay: 0.75 }).set(S, { beam: 0.7 }).set(S, { beam: 0.05 }, '+=0.05').to(S, { beam: 1, duration: 0.25, ease: 'power2.out' }, '+=0.09');
  gsap.to(S, { cam: 1, duration: 1.8, ease: 'power3.inOut', onComplete() { busy = false; } });
  gsap.to('#door', { autoAlpha: 1, duration: 0.6, delay: 1.2 });
  gsap.fromTo('#door .in', { y: '2.4rem' }, { y: 0, duration: 0.9, delay: 1.15, stagger: 0.06, ease: 'power3.out' });
}

// words and pictures for a gun
let reel = [], showing = 0;
function fill(g) {
  $('#kind').innerHTML = `<em>${g.no}</em> / ${g.kind}`; $('#name').textContent = g.info.title;
  $('#specs').innerHTML = g.info.specs.map(([k, t, note]) => `<div><dt>${k}</dt><dd>${t}${note ? `<i>${note}</i>` : ''}</dd></div>`).join('');
  $('#labels').innerHTML = g.labels.map((p) => `<div>${p.label}<span>${p.tris.toLocaleString('en-US')} tris</span></div>`).join('');
  $('#lines').innerHTML = g.labels.map(() => '<path opacity=".7"/><rect width="6" height="6" fill="#ff4d19" stroke="none"/>').join('');
  g.labels.forEach((p) => { p.lx = null; });
  const c = g.info.compare;
  reel = [...g.info.lead, ...g.info.details].map((id) => ({ id })).concat(c ? [{ id: c.a, note: `${c.label} ${c.aName}` }, { id: c.b, note: `${c.label} ${c.bName}` }] : []);
  if (reload.id === 'reload' && g.id === 'p226') reel.push({ film: reload });
  $('#count').textContent = `Renders / ${reel.filter((r) => r.id).length}`;
  $('#thumbs').innerHTML = reel.map((r, i) => `<button data-show="${i}" aria-label="${r.film ? 'Play the reload' : `Open render ${i + 1}`}"><img decoding="async" src="../${r.film ? r.film.poster : imagePath(r.id, 1280)}" alt="">${r.film ? '<svg viewBox="0 0 10 12"><path d="M0 0L10 6L0 12Z"/></svg>' : ''}</button>`).join('');
}
function show(i) {
  showing = (i + reel.length) % reel.length; const r = reel[showing], stage = $('#stage'), big = innerWidth * devicePixelRatio > 1300;
  stage.replaceChildren(); let el;
  if (r.film) { el = document.createElement('video'); Object.assign(el, { src: '../' + (big ? r.film.large : r.film.small), poster: '../' + r.film.poster, controls: true, autoplay: true, loop: true, muted: true, playsInline: true }); }
  else { el = new Image(); el.sizes = '100vw'; el.srcset = [1280, 1920, 2560].map((n) => `../${imagePath(r.id, n)} ${variantWidth(r.id, n)}w`).join(', '); el.alt = `${gun.info.title}, render ${showing + 1}`; }
  stage.append(el); gsap.fromTo(el, { autoAlpha: 0, scale: 0.985 }, { autoAlpha: 1, scale: 1, duration: 0.45, ease: 'power2.out' });
  $('#caption').innerHTML = `<b>${gun.info.title}</b>${r.film ? r.film.note.replace(/^[^.]*\. /, '') : r.note || ''}`; $('#at').textContent = `${showing + 1} / ${reel.length}`;
}
const viewing = () => document.body.classList.contains('is-viewing');
let cameFrom = null;
function openView(i) { cameFrom = document.activeElement; document.body.classList.add('is-viewing'); show(i); gsap.to('#view', { autoAlpha: 1, duration: 0.3 }); $('#view .esc').focus({ preventScroll: true }); }
function closeView() { document.body.classList.remove('is-viewing'); gsap.to('#view', { autoAlpha: 0, duration: 0.25, onComplete() { $('#stage').replaceChildren(); } }); cameFrom?.focus?.({ preventScroll: true }); }

$('#nav').innerHTML = GUNS.map((g) => `<button data-open="${g.id}"><em>${g.no}</em>${g.info.title}</button>`).join('') + '<button data-door>Contact</button>';
$('#links').innerHTML = `<button class="link" data-copy="${site.contact.discord}"><span>Discord</span><b>${site.contact.discord}</b><i>Copy</i></button>` + (site.contact.artstation ? `<a class="link" href="${site.contact.artstation}"><span>ArtStation</span><b>${site.contact.artstation.replace(/^https?:\/\/(www\.)?/, '')}</b><i>Open</i></a>` : '');
addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.open) pickUp(GUNS.find((g) => g.id === d.open)); else if ('door' in d) toDoor(); else if ('back' in d) putBack(); else if (d.mode) setMode(d.mode);
  else if (d.show) openView(+d.show); else if ('shut' in d) closeView(); else if (d.step) show(showing + +d.step);
  else if (d.copy) { await navigator.clipboard.writeText(d.copy); b.querySelector('i').textContent = 'Copied'; setTimeout(() => { b.querySelector('i').textContent = 'Copy'; }, 1600); }
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (viewing()) closeView(); else putBack(); }
  else if (viewing() && e.key === 'ArrowRight') show(showing + 1); else if (viewing() && e.key === 'ArrowLeft') show(showing - 1);
});
const canvas = $('#gl');
addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') mouse.set(e.clientX / W - 0.5, e.clientY / H - 0.5);
  if (turning) { spin.vy = (e.clientX - turning.x) * 0.0075; spin.vp = (e.clientY - turning.y) * 0.005; spin.yaw += spin.vy; spin.pitch = clamp(spin.pitch + spin.vp, -1.1, 1.1); turning = { x: e.clientX, y: e.clientY }; }
  else if (!view) setHot(e.target === canvas && ready && e.pointerType === 'mouse' ? gunAt(e.clientX, e.clientY) : null);
});
canvas.addEventListener('pointerdown', (e) => {
  if (!view) { if (ready) pickUp(gunAt(e.clientX, e.clientY)); return; }
  if (!gun) return;
  turning = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); document.body.classList.add('is-turning');
});
const letGo = () => { turning = null; document.body.classList.remove('is-turning'); };
canvas.addEventListener('pointerup', letGo); canvas.addEventListener('pointercancel', letGo);

// part labels: a row above and a row below, spread out so they never overlap, lines following the parts
function placeLabels() {
  const els = $('#labels').children, paths = $('#lines').children; if (!els.length || tall > 0.6) return;
  const [cx, cy] = toScreen(v.copy(gun.body.position));
  gun.labels.forEach((p, i) => { p.i = i; [p.x, p.y] = toScreen(gun.body.localToWorld(v.copy(p.at))); });
  for (const side of [-1, 1]) {
    const row = gun.labels.filter((p) => p.side === side).sort((p, q) => p.x - q.x), gap = 20 * R;
    row.forEach((p) => { p.tx = Math.min(cx + (p.x - cx) * (side < 0 ? 1.22 : 0.9), W - (side < 0 ? 18 : 49) * R); });
    for (let n = 0; n < 8; n++) for (let i = 1; i < row.length; i++) { const over = gap - (row[i].tx - row[i - 1].tx); if (over > 0) { row[i].tx += over / 2; row[i - 1].tx -= over / 2; } }
    row.forEach((p) => { p.ty = side < 0 ? cy - 36 * R + Math.abs(p.tx - cx) * 0.26 : cy + (gun.low || 22) * R; });
  }
  for (const p of gun.labels) {
    if (p.lx === null) { p.lx = p.tx; p.ly = p.ty; }
    p.lx += (p.tx - p.lx) * 0.16; p.ly += (p.ty - p.ly) * 0.16;
    const right = p.lx >= p.x, out = right ? 1 : -1, el = els[p.i];
    el.style.transform = `translate(${p.lx + out * 1.4 * R}px, ${p.ly - 1 * R}px)${right ? '' : ' translateX(-100%)'}`; el.style.textAlign = right ? 'left' : 'right';
    paths[p.i * 2].setAttribute('d', `M${p.x} ${p.y}L${p.lx - out * 4 * R} ${p.ly}H${p.lx}`); paths[p.i * 2 + 1].setAttribute('x', p.x - 3); paths[p.i * 2 + 1].setAttribute('y', p.y - 3);
  }
}

// drawing
const turnQ = new THREE.Quaternion(), endQ = new THREE.Quaternion(), euler = new THREE.Euler(), off = vec(), end = vec();
function poseGuns(time, dt) {
  for (const g of GUNS) if (g !== gun) {
    g.near += ((g === hot ? 1 : 0) - g.near) * Math.min(1, dt * 9); g.body.position.copy(g.home.p); g.body.position.z += g.near * 0.03; g.body.scale.setScalar(g.size); g.body.quaternion.copy(g.home.q);
  }
  if (gun) {
    if (!turning) { spin.yaw += spin.vy; spin.pitch = clamp(spin.pitch + spin.vp, -1.1, 1.1); spin.vy *= 0.93; spin.vp *= 0.9; }
    const [x, y, z] = gun.hold, k = S.k;
    endQ.copy(held.q).multiply(turnQ.setFromEuler(euler.set(x + spin.pitch, y + spin.yaw + Math.sin(time * 0.5) * 0.03, 0))).multiply(turnQ.setFromEuler(euler.set(0, 0, z)));
    // straight off the wall first, then into the hand
    end.copy(held.p).lerp(off.copy(gun.home.p), (1 - k) * (1 - k)); end.z += 2 * k * (1 - k) * 0.22;
    gun.body.position.copy(end); gun.body.quaternion.slerpQuaternions(gun.home.q, endQ, k * k * (3 - 2 * k)); gun.body.scale.setScalar(lerp(gun.size, 1, k));
  }
  for (const g of GUNS) g.body.updateMatrixWorld(true);
}
let wallStale = true;
function drawGuns(rt, which) {
  const hand = which === 'hand'; // the shadows of guns on the wall never change, so they are drawn once
  for (const g of GUNS) g.body.visible = hand === (g === gun);
  for (const [l, p] of wallLights) l.intensity = p * S.a * (hand ? 1 - S.k : 1);
  const lit = hand && gun.lit || 1;
  for (const [l, p] of handLights) l.intensity = hand ? p * S.k * lit : 0;
  if (hand || wallStale) { renderer.shadowMap.needsUpdate = true; for (const [l] of hand ? handLights : wallLights) l.shadow.needsUpdate = true; if (!hand) wallStale = false; }
  const w = rt.width, h = rt.height, cut = hand ? [0, Math.round(S.x * w), w] : [0, w];
  if (hand) rt.scissorTest = true;
  for (let i = 0; i < cut.length - 1; i++) {
    if (cut[i + 1] <= cut[i]) continue;
    for (const g of GUNS) if (g.body.visible) for (const m of g.meshes) { m.own.envMapIntensity = hand ? lerp(0.95, 3.2 * lit, S.k) : 0.95 * S.a; m.mesh.material = i === 0 ? m.own : clay; }
    if (hand) rt.scissor.set(cut[i], 0, cut[i + 1] - cut[i], h);
    renderer.setRenderTarget(rt); renderer.render(rack, cam);
  }
  rt.scissorTest = false;
  for (const g of GUNS) { g.body.visible = true; for (const m of g.meshes) m.mesh.material = m.own; }
}
function drawRoom() {
  U.beam.value = S.beam;
  if (S.beam) { const t = U.torch.value; t.a.set(0.16, -0.12, 0).applyQuaternion(cam.quaternion).add(cam.position); t.b.copy(t.a); t.d.set((sway.x * 1.2 + DOOR.lamp * (1 - tall)) * cam.aspect * Z.up, (0.14 - sway.y * 1.2) * Z.up, -1).applyQuaternion(cam.quaternion).normalize(); }
  U.power.value.set(S.a, S.b); U.lift.value = gun ? S.k : 0;
  for (const [m, look] of bulbs) m.color.setRGB(...look.glow).multiplyScalar(look.group ? Math.min(S.b, 1.2) : lerp(0.0, 1, Math.min(1, S.a * 1.6)));
  sign(clock.elapsedTime, S.b);
  renderer.setRenderTarget(rtRoom); renderer.setClearColor(0, 1); renderer.clear();
  rtRoom.samples = 0; renderer.render(room, cam); rtRoom.samples = 4; drawGuns(rtRoom, 'wall');
  air.u.inv.value.copy(cam.matrixWorld).multiply(cam.projectionMatrixInverse); air.u.cp.value.copy(cam.position); air.to(haze);
  if (S.k > 0) { const r = 0.0105 * S.k; focus.u.rad.value.set(r / cam.aspect, r); focus.to(soft); }
  first.to(glow[0]); smear(glow, [1, 1.4]); reduce(glow[0], wide[0]); smear(wide, [1.2, 1.9]); reduce(wide[0], huge[0]); smear(huge, [1.3, 2]);
}
// how sharp to draw: time the card on the first full frames, then aim for 12 ms. Browsers without the timer start at 1 and step down if slow
const gl = renderer.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'), clocked = []; let query = null, tuned = !timer;
function readTimer() {
  if (query && !query.open && gl.getQueryParameter(query.q, gl.QUERY_RESULT_AVAILABLE)) { if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) clocked.push(gl.getQueryParameter(query.q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(query.q); query = null; }
  if (clocked.length < 9) return;
  const ms = clocked.sort((a, b) => a - b)[4], most = Math.max(1.5, Math.min(devicePixelRatio || 1, 2)), next = clamp(sharp * Math.sqrt(12 / Math.max(ms, 0.5)), 0.6, most);
  tuned = true; if (Math.abs(next - sharp) > 0.08) { sharp = next; if (next === most) fine = most; resize(); }
}
const clock = new THREE.Clock(); let last = 0, slow = 0, counted = 0;
function frame() {
  requestAnimationFrame(frame);
  const time = clock.getElapsedTime(), dt = Math.min(time - last, 0.1); last = time;
  sway.x += ((gun ? 0 : mouse.x) - sway.x) * Math.min(1, dt * 3); sway.y += ((gun ? 0 : mouse.y) - sway.y) * Math.min(1, dt * 3);
  // with a gun in the hand the room holds still and is not drawn again
  const still = gun && S.k === 1 && S.cam === 1 && !shading;
  if (!still || roomDirty) moveCamera(time);
  poseGuns(time, dt);
  if (shading) { stepShade(2); poseGuns(time, 0); }
  if (!tuned) { readTimer(); if (!tuned && !query && !view) { query = { q: gl.createQuery(), open: true }; gl.beginQuery(timer.TIME_ELAPSED_EXT, query.q); } }
  if (!still || roomDirty) { drawRoom(); roomDirty = false; }
  renderer.setClearColor(0, 0); renderer.setRenderTarget(rtGun); renderer.clear(); if (gun) drawGuns(rtGun, 'hand');
  film.u.held.value = gun ? Math.max(S.k, 1e-4) : 0; film.u.ex.value = S.ex; film.u.time.value = time; film.to(null);
  if (query?.open) { gl.endQuery(timer.TIME_ELAPSED_EXT); query.open = false; }
  if (hot) frameTag();
  if (gun) { placeLabels(); $('#held').classList.toggle('no-labels', busy || S.x < 0.999); }
  if (ready && !view) { counted++; slow += dt; if (counted === 45) { if (slow / 45 > 0.024 && sharp > 0.62) { sharp *= 0.82; resize(); } counted = 0; slow = 0; } }
}

// draw the held view once in the dark, so the first pick-up does not wait for the graphics card
function warm() {
  gun = GUNS[0]; view = OPEN; S.k = 0.5; S.x = 0.3; moveCamera(0); aimHand(); poseGuns(0, 0); drawRoom(); drawGuns(rtGun, 'hand');
  gun = view = null; S.k = 0; S.x = 1; wallStale = true; roomDirty = true;
}

// start: reflections from the room itself, then the lamps stutter on
resize();
const pmrem = new THREE.PMREMGenerator(renderer);
{ const blank = pmrem.fromScene(new THREE.Scene()).texture; room.environment = blank; startShade(0, null); stepShade(99); startShade(1, null); stepShade(99);
  await renderer.compileAsync(room, cam);
  const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.05, 20, cube); eye.position.set(0.5, 1.45, -1.5); eye.updateMatrixWorld(true);
  U.power.value.set(1, 1); U.amb.value = 0.5; for (const [m, look] of bulbs) m.color.setRGB(...look.glow); renderer.autoClear = true; eye.update(renderer, room); renderer.autoClear = false; U.amb.value = 0;
  room.environment = rack.environment = pmrem.fromCubemap(cube.texture).texture; cube.dispose(); }
warm();
{ const spare = new THREE.Mesh(sheet, clay); spare.castShadow = spare.receiveShadow = true; rack.add(spare); await renderer.compileAsync(rack, cam); rack.remove(spare); }
document.body.classList.remove('is-loading');
frame();
gsap.timeline({ delay: 0.25, onComplete() { ready = true; window.ready = true; } })
  .set(S, { b: 0.35 }).set(S, { b: 0.05 }, '+=0.07').set(S, { a: 0.45, b: 0.6 }, '+=0.18').set(S, { a: 0.03 }, '+=0.05').set(S, { a: 0.7 }, '+=0.22').set(S, { a: 0.1 }, '+=0.06')
  .to(S, { a: 1, b: 1, duration: 0.9, ease: 'power2.out' }, '+=0.12')
  .to('#home', { autoAlpha: 1, duration: 0.7 }, '-=0.6');
