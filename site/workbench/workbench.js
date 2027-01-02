import * as THREE from 'three';
import { GLTFLoader } from './js/GLTFLoader.js';
import { MeshoptDecoder } from './js/meshopt_decoder.module.js';

const gsap = window.gsap;
const $ = (s) => document.querySelector(s);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;

// The two guns. Name and specs are the real ones; the 3D models are stand-ins out of room.glb.
// `at` is where the gun hangs, `hold` how it sits in the hand: [pitch, yaw, roll] and how far from the eye.
// `parts`: node name, label, which side of the gun the label goes (-1 above, 1 below).
const GUNS = [
  {
    id: 'ballerina', no: '01', kind: 'Rifle', name: 'Ballerina',
    specs: [['Triangles', '140,770 with scope and bipod'], ['Textures', '4096 x 4096'], ['Made in', 'Blender / Painter / Unreal']],
    at: [2.67, 1.545], scale: 1.12, hold: [0.16, -0.42, 0.12], dist: 1.62,
    parts: [['Suppressor', 'Suppressor', -1], ['Front_end', 'Handguard', -1], ['Holo', 'Optic', -1], ['Receiver', 'Receiver', -1], ['Stock', 'Stock', -1], ['PMAG_30', 'Magazine', 1], ['Grip', 'Grip', 1]],
  },
  {
    id: 'p226', no: '02', kind: 'Pistol', name: 'P226\nX-Five',
    specs: [['Triangles', '174,066 with optic'], ['Textures', '4096 x 4096'], ['Made in', 'Blender / Painter / Unreal']],
    at: null, scale: 1, hold: [0.12, -0.5, 0.36], dist: 0.44, parts: [],
  },
];

// Parts of the stand-in room this view never shows, and the props the two guns replace.
const DROP = /green_house|shotgun|assualt|machine_gun|handgun_01|cable_work|light_01__59cdff|light_01__daf9ff/;
// The corner the camera can see, metres.
const CORNER = new THREE.Box3(new THREE.Vector3(0.8, -0.2, -4.6), new THREE.Vector3(7, 3.6, -1.7));

// renderer and passes
const renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: false, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio || 1, 1.5);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.autoClear = false;
const target = (samples) => new THREE.WebGLRenderTarget(4, 4, { samples, type: THREE.HalfFloatType, depthBuffer: samples > 0 });
const rtRoom = target(4), rtGun = target(4);
const glowA = target(0), glowB = target(0), wideA = target(0), wideB = target(0), softA = target(0), softB = target(0);

const flat = new THREE.Camera();
const VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }';
function pass(frag, uniforms) {
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  return { u: uniforms, to(rt) { renderer.setRenderTarget(rt); renderer.render(scene, flat); } };
}
// `cut` keeps only light above it, for the glow; 0 copies the picture
const shrink = pass(`varying vec2 u; uniform sampler2D t; uniform vec2 px; uniform float cut;
  vec3 g(vec2 o){ return max(min(texture2D(t, u + o * px).rgb, vec3(12.)) - cut, 0.); }
  void main(){ gl_FragColor = vec4((g(vec2(-1.)) + g(vec2(1., -1.)) + g(vec2(-1., 1.)) + g(vec2(1.))) * .25, 1.); }`,
{ t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 } });
const blur = pass(`varying vec2 u; uniform sampler2D t; uniform vec2 d;
  void main(){ vec3 c = texture2D(t, u).rgb * .1964;
    c += (texture2D(t, u + d * 1.41).rgb + texture2D(t, u - d * 1.41).rgb) * .2969;
    c += (texture2D(t, u + d * 3.29).rgb + texture2D(t, u - d * 3.29).rgb) * .0945;
    c += (texture2D(t, u + d * 5.18).rgb + texture2D(t, u - d * 5.18).rgb) * .0104; gl_FragColor = vec4(c, 1.); }`,
{ t: { value: null }, d: { value: new THREE.Vector2() } });
const grade = pass(`varying vec2 u; uniform sampler2D room, gun, glow, wide, soft; uniform vec2 res; uniform float held, time;
  float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
  void main(){
    vec2 d = u - .5;
    vec3 c = vec3(texture2D(room, u + d * .0022).r, texture2D(room, u).g, texture2D(room, u - d * .0022).b);
    c += texture2D(glow, u).rgb * .25 + texture2D(wide, u).rgb * .30;
    c *= mix(.30, 1., smoothstep(.0, .42, u.y + max(0., u.x - .35) * .35));
    c = mix(c, texture2D(soft, u).rgb * .30, held);
    vec4 g = texture2D(gun, u);
    c = c * (1. - clamp(g.a, 0., 1.)) + g.rgb;
    c = pow(aces(c * 1.15), vec3(1. / 2.2));
    c *= 1. - dot(d, d) * .95;
    c += (h(u * res + fract(time) * 91.7) - .5) * .045;
    gl_FragColor = vec4(c, 1.);
  }`,
{ room: { value: rtRoom.texture }, gun: { value: rtGun.texture }, glow: { value: glowA.texture }, wide: { value: wideA.texture }, soft: { value: softA.texture }, res: { value: new THREE.Vector2() }, held: { value: 0 }, time: { value: 0 } });
function smear(a, b, steps) {
  for (const s of steps) {
    blur.u.t.value = a.texture; blur.u.d.value.set(s / a.width, 0); blur.to(b);
    blur.u.t.value = b.texture; blur.u.d.value.set(0, s / a.height); blur.to(a);
  }
}
function reduce(from, to, cut) {
  shrink.u.t.value = from.texture; shrink.u.px.value.set(1 / from.width, 1 / from.height); shrink.u.cut.value = cut; shrink.to(to);
}

// the room and the light in it
const cam = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 30);
const EYE = new THREE.Vector3(2.32, 1.30, -1.62), LOOK = new THREE.Vector3(3.02, 1.17, -3.7);
cam.position.copy(EYE);
cam.lookAt(LOOK);
const REST = cam.quaternion.clone();

const studio = new THREE.Scene();
for (const [c, k, x, y, z, w, h] of [[0xcfe2ff, 5, 0, 5, 1, 7, 1.2], [0x9fc0e6, 2.2, -6, 1.5, 1, 1.2, 5], [0xffa05a, 3.2, 6, 1, 0, 1.4, 4], [0x8fa4b8, 0.8, 0, -4, 3, 6, 2], [0xdfe9f5, 1.1, 0, 1, 7, 6, 1]]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
  m.position.set(x, y, z);
  m.lookAt(0, 0, 0);
  studio.add(m);
}
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = pmrem.fromScene(studio, 0.03).texture;
// the same reflections turned to face the camera, for the gun in the hand
studio.quaternion.copy(REST);
const handEnv = pmrem.fromScene(studio, 0.03).texture;

const room = new THREE.Scene();
room.background = new THREE.Color(0x020303);
room.fog = new THREE.FogExp2(0x05080a, 0.10);
room.environment = roomEnv;
// the gun in the hand is drawn over the room, in a scene of its own
const hand = new THREE.Scene();
hand.environment = handEnv;

// strip light over the board, warm work lamp from the right, cold spill from the left
const roomLights = [], handLights = [];
for (const [c, k, p, t, angle, soft, shadow] of [
  [0xcfe2ff, 7.5, [2.75, 2.30, -3.12], [2.80, 1.0, -3.72], 0.82, 1, true],
  [0xff8a3a, 9, [4.30, 1.50, -2.75], [3.45, 0.95, -3.7], 0.60, 1, true],
  [0x5f92cc, 4, [0.6, 2.7, -1.2], [2.2, 0.7, -3.6], 0.70, 1, false],
]) {
  for (const [scene, list] of [[room, roomLights], [hand, handLights]]) {
    const l = new THREE.SpotLight(c, 0, 12, angle, soft, 1.7);
    l.position.set(...p);
    l.target.position.set(...t);
    if (shadow && scene === room) {
      l.castShadow = true;
      l.shadow.mapSize.set(2048, 2048);
      l.shadow.bias = -0.0005;
      l.shadow.radius = 5;
    }
    scene.add(l, l.target);
    list.push([l, k]);
  }
}
const studioLights = [[0xdcebff, 3.4, -1, 4, 2], [0xcfe0f5, 2.6, -2.2, 0.8, 4], [0xff8a3c, 3.2, 5, 0.6, -2.2], [0x8fb8e8, 2.4, -5, 1, -2]].map(([c, k, x, y, z]) => {
  const l = new THREE.DirectionalLight(c, 0);
  l.position.set(x, y, z).applyQuaternion(REST);
  hand.add(l);
  return [l, k];
});

// loading
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('room.glb', (e) => {
  if (e.total) $('#pct').textContent = Math.round(e.loaded / e.total * 100);
});
const source = gltf.scene;
source.updateMatrixWorld(true);
const rifle = source.getObjectByName('M4A1');
rifle.removeFromParent();

const v = new THREE.Vector3();
const corners = (mesh, i) => v.fromBufferAttribute(mesh.geometry.attributes.position, i).applyMatrix4(mesh.matrixWorld);
// The triangles of a mesh that pass `keep`, by corner index.
function pick(mesh, keep) {
  const index = mesh.geometry.index, out = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (t.some((k) => keep(corners(mesh, k)))) out.push(...t);
  }
  return out;
}

// The stand-in pistol: the right-hand one of the pair on the board, cut out of the merged props.
let pistolMesh = null;
source.traverse((o) => { if (o.isMesh && o.name.includes('handgun_02')) pistolMesh = o; });
const pistol = new THREE.Group();
{
  const onBoard = new THREE.Box3(new THREE.Vector3(3.30, 1.1, -3.95), new THREE.Vector3(3.62, 1.55, -3.5));
  const geometry = new THREE.BufferGeometry(), ids = pick(pistolMesh, (p) => onBoard.containsPoint(p)), src = pistolMesh.geometry.attributes;
  const pos = [], nor = [], uv = [], turn = new THREE.Matrix3().getNormalMatrix(pistolMesh.matrixWorld);
  for (const i of ids) {
    pos.push(...corners(pistolMesh, i));
    nor.push(...v.fromBufferAttribute(src.normal, i).applyMatrix3(turn).normalize());
    uv.push(src.uv.getX(i), src.uv.getY(i));
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  pistol.add(new THREE.Mesh(geometry, pistolMesh.material));
}

const drop = [];
source.traverse((o) => {
  if (!o.isMesh) return;
  const ids = DROP.test(o.name) || o === pistolMesh ? [] : pick(o, (p) => CORNER.containsPoint(p));
  if (!ids.length) { drop.push(o); return; }
  o.geometry.setIndex(ids);
  o.castShadow = o.receiveShadow = true;
  if (o.material.map) o.material.map.anisotropy = 8;
  if (o.material.emissiveMap || o.material.emissiveIntensity > 1) o.material.emissiveIntensity *= /e8fbff/.test(o.name) ? 1.2 : 0.25;
});
drop.forEach((o) => o.removeFromParent());
const roomMaterials = new Set();
source.traverse((o) => { if (o.isMesh) roomMaterials.add(o.material); });
room.add(source);
room.updateMatrixWorld(true);

// the guns
// how strongly a gun picks up reflections on the board; 1 in the hand
const ON_BOARD = 5;
const clay = new THREE.MeshStandardMaterial({ color: 0x5f5c57, roughness: 0.82, metalness: 0 });
const dark = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const wire = new THREE.LineBasicMaterial({ color: 0xe8e6e1, transparent: true, opacity: 0.42 });

function hang(gun, model) {
  const body = new THREE.Group();
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  body.add(model);
  const box = new THREE.Box3().setFromObject(body), centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  model.position.sub(centre);
  body.scale.setScalar(gun.scale);
  if (gun.at) {
    const from = new THREE.Vector3(gun.at[0], gun.at[1], -2.6);
    const wall = new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1)).intersectObject(source, true)[0];
    body.position.set(gun.at[0], gun.at[1], wall.point.z + size.z * gun.scale * 0.5 + 0.02);
    body.rotation.z = 0.02;
  } else body.position.copy(centre);
  gun.body = body;
  gun.home = { p: body.position.clone(), q: body.quaternion.clone() };
  gun.meshes = [];
  body.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; gun.meshes.push({ mesh: o, own: o.material }); } });
  for (const m of gun.meshes) {
    m.lines = new THREE.LineSegments(new THREE.WireframeGeometry(m.mesh.geometry), wire);
    m.lines.visible = false;
    m.mesh.add(m.lines);
  }
  gun.proxy = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z));
  gun.proxy.visible = false;
  body.add(gun.proxy);
  gun.parts = gun.parts.map(([node, label, side]) => {
    const part = model.getObjectByName(node);
    let tris = 0;
    part.traverse((o) => { if (o.isMesh) tris += o.geometry.index.count / 3; });
    body.updateMatrixWorld(true);
    const at = body.worldToLocal(new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3()));
    return { label, side, at, tris };
  });
  room.add(body);
}
hang(GUNS[0], rifle);
hang(GUNS[1], pistol);

// state
let W = 1, H = 1, R = 10;
const S = { power: 0, k: 0, a: 1, b: 1 };
const mouse = new THREE.Vector2(), sway = new THREE.Vector2(), spin = { yaw: 0, pitch: 0, vy: 0, vp: 0 };
let gun = null, hot = null, turning = null, mode = 'finished', roomDirty = true, busy = false;

function resize() {
  W = innerWidth; H = innerHeight;
  R = parseFloat(getComputedStyle(document.documentElement).fontSize);
  renderer.setPixelRatio(DPR);
  renderer.setSize(W, H, false);
  const w = Math.round(W * DPR), h = Math.round(H * DPR);
  rtRoom.setSize(w, h);
  rtGun.setSize(w, h);
  for (const [rt, n] of [[glowA, 4], [glowB, 4], [softA, 4], [softB, 4], [wideA, 12], [wideB, 12]]) rt.setSize(Math.ceil(w / n), Math.ceil(h / n));
  grade.u.res.value.set(w, h);
  // the framing holds its width on windows narrower than 16:9
  cam.aspect = W / H;
  cam.fov = 2 * Math.atan(Math.tan(18 * Math.PI / 180) * Math.max(1, (16 / 9) / cam.aspect)) * 180 / Math.PI;
  cam.updateProjectionMatrix();
  roomDirty = true;
}
addEventListener('resize', resize);
resize();

const toScreen = (p) => { p.project(cam); return [(p.x * 0.5 + 0.5) * W, (0.5 - p.y * 0.5) * H]; };

// hovering a gun on the board
const ray = new THREE.Raycaster();
function setHot(next) {
  if (next === hot) return;
  hot = next;
  document.body.classList.toggle('is-hot', !!hot);
  $('#tag').classList.toggle('is-on', !!hot);
  if (hot) $('#tag b').textContent = hot.name.replace('\n', ' ');
}
function gunAt(x, y) {
  ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam);
  return GUNS.find((g) => ray.intersectObject(g.proxy, false).length) || null;
}
function frameTag() {
  const s = hot.proxy.geometry.parameters;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < 8; i++) {
    v.set((i & 1 ? 0.5 : -0.5) * s.width, (i & 2 ? 0.5 : -0.5) * s.height, (i & 4 ? 0.5 : -0.5) * s.depth);
    const [x, y] = toScreen(hot.body.localToWorld(v));
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const b = 1.6 * R, m = 1.2 * R;
  x0 -= m; y0 -= m; x1 += m; y1 += m;
  $('#tag path').setAttribute('d', [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]].map(([x, y, i, j]) => `M${x + i * b} ${y}H${x}V${y + j * b}`).join(''));
  $('#tag p').style.transform = `translate(${x0}px, ${y1 + 1.4 * R}px)`;
}

// picking up and putting back
function setMode(next, now) {
  mode = next;
  const [a, b] = { finished: [1, 1], clay: [0, 1], wire: [0, 0], compare: [0.4, 0.6] }[mode];
  gsap.to(S, { a, b, duration: now ? 0 : 0.9, ease: 'power3.inOut', overwrite: 'auto' });
  // the bars need the gun side on
  if (mode === 'compare') gsap.to(spin, { yaw: Math.round(spin.yaw / (Math.PI * 2)) * Math.PI * 2, pitch: 0, vy: 0, vp: 0, duration: 0.9, ease: 'power3.inOut' });
  for (const t of document.querySelectorAll('[data-mode]')) t.classList.toggle('is-on', t.dataset.mode === mode);
}
function pickUp(next) {
  if (gun || busy || !next) return;
  gun = next;
  busy = true;
  setHot(null);
  setMode('finished', true);
  Object.assign(spin, { yaw: 0, pitch: 0, vy: 0, vp: 0 });
  $('#kind').innerHTML = `<em>${gun.no}</em> / ${gun.kind}`;
  $('#name').textContent = gun.name;
  $('#specs').innerHTML = gun.specs.map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join('');
  $('#labels').innerHTML = gun.parts.map((p) => `<div>${p.label}<span>${p.tris.toLocaleString('en-US')} tris</span></div>`).join('');
  $('#lines').innerHTML = gun.parts.map(() => '<path opacity=".7"/><rect width="6" height="6" fill="#ff4d19" stroke="none"/>').join('');
  gun.parts.forEach((p) => { p.lx = null; });
  hand.add(gun.body);
  renderer.shadowMap.needsUpdate = true;
  document.body.classList.add('is-held');
  $('#held').classList.add('no-labels');
  gsap.to('#home', { autoAlpha: 0, duration: 0.3 });
  gsap.to(S, { k: 1, duration: 1.2, ease: 'power3.inOut', onComplete() { busy = false; $('#held').classList.remove('no-labels'); } });
  gsap.to('#held', { autoAlpha: 1, duration: 0.5, delay: 0.7 });
}
function putBack() {
  if (!gun || busy) return;
  busy = true;
  setMode('finished');
  $('#held').classList.add('no-labels');
  document.body.classList.remove('is-held');
  gsap.to('#held', { autoAlpha: 0, duration: 0.3 });
  gsap.to('#home', { autoAlpha: 1, duration: 0.5, delay: 0.8 });
  gsap.to(S, { k: 0, duration: 1.1, ease: 'power3.inOut', onComplete() {
    gun.body.position.copy(gun.home.p);
    gun.body.quaternion.copy(gun.home.q);
    room.add(gun.body);
    renderer.shadowMap.needsUpdate = true;
    gun = null;
    busy = false;
  } });
}
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => pickUp(GUNS.find((g) => g.id === b.dataset.open)));
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', putBack);
for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
addEventListener('keydown', (e) => { if (e.key === 'Escape') putBack(); });

const canvas = $('#gl');
addEventListener('pointermove', (e) => {
  mouse.set(e.clientX / W - 0.5, e.clientY / H - 0.5);
  if (turning) {
    spin.vy = (e.clientX - turning.x) * 0.0075;
    spin.vp = (e.clientY - turning.y) * 0.005;
    spin.yaw += spin.vy;
    spin.pitch = clamp(spin.pitch + spin.vp, -1.1, 1.1);
    turning = { x: e.clientX, y: e.clientY };
  } else if (!gun) setHot(e.target === canvas && S.power === 1 ? gunAt(e.clientX, e.clientY) : null);
});
canvas.addEventListener('pointerdown', (e) => {
  if (!gun) { if (S.power === 1) pickUp(gunAt(e.clientX, e.clientY)); return; }
  turning = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  document.body.classList.add('is-turning');
});
const letGo = () => { turning = null; document.body.classList.remove('is-turning'); };
canvas.addEventListener('pointerup', letGo);
canvas.addEventListener('pointercancel', letGo);

// the two bars split the picture into finished, clay and wireframe
const bars = [...document.querySelectorAll('.bar')];
bars.forEach((bar, i) => {
  bar.addEventListener('pointerdown', (e) => { bar.setPointerCapture(e.pointerId); gsap.killTweensOf(S, 'a,b'); });
  bar.addEventListener('pointermove', (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return;
    const x = clamp(e.clientX / W, 0.05, 0.95);
    if (i) { S.b = x; S.a = Math.min(S.a, x); } else { S.a = x; S.b = Math.max(S.b, x); }
  });
});

// part labels: a row above and a row below, spread out so they never overlap, lines following the parts
function placeLabels() {
  const els = $('#labels').children, lines = $('#lines').children;
  if (!els.length) return;
  const [cx, cy] = toScreen(v.copy(gun.body.position));
  gun.parts.forEach((p, i) => { p.i = i; [p.x, p.y] = toScreen(gun.body.localToWorld(v.copy(p.at))); });
  for (const side of [-1, 1]) {
    const row = gun.parts.filter((p) => p.side === side).sort((p, q) => p.x - q.x), gap = 21 * R;
    row.forEach((p) => { p.tx = cx + (p.x - cx) * 1.3; });
    for (let n = 0; n < 8; n++) {
      for (let i = 1; i < row.length; i++) {
        const over = gap - (row[i].tx - row[i - 1].tx);
        if (over > 0) { row[i].tx += over / 2; row[i - 1].tx -= over / 2; }
      }
    }
    row.forEach((p) => { p.ty = side < 0 ? cy - 31 * R + Math.abs(p.tx - cx) * 0.2 : cy + 24 * R; });
  }
  for (const p of gun.parts) {
    if (p.lx === null) { p.lx = p.tx; p.ly = p.ty; }
    p.lx += (p.tx - p.lx) * 0.16;
    p.ly += (p.ty - p.ly) * 0.16;
    const right = p.lx >= p.x, out = right ? 1 : -1, el = els[p.i];
    el.style.transform = `translate(${p.lx + out * 1.4 * R}px, ${p.ly - 1 * R}px)${right ? '' : ' translateX(-100%)'}`;
    el.style.textAlign = right ? 'left' : 'right';
    lines[p.i * 2].setAttribute('d', `M${p.x} ${p.y}L${p.lx - out * 4 * R} ${p.ly}H${p.lx}`);
    lines[p.i * 2 + 1].setAttribute('x', p.x - 3);
    lines[p.i * 2 + 1].setAttribute('y', p.y - 3);
  }
}

// drawing
const heldP = new THREE.Vector3(), heldQ = new THREE.Quaternion(), turnQ = new THREE.Quaternion(), euler = new THREE.Euler();
function poseGun(time) {
  if (!turning) {
    spin.yaw += spin.vy; spin.pitch = clamp(spin.pitch + spin.vp, -1.1, 1.1);
    spin.vy *= 0.93; spin.vp *= 0.9;
  }
  heldP.set(0, gun.dist * 0.035, -gun.dist).applyQuaternion(cam.quaternion).add(cam.position);
  const [x, y, z] = gun.hold;
  heldQ.copy(cam.quaternion)
    .multiply(turnQ.setFromEuler(euler.set(x + spin.pitch, y + spin.yaw + Math.sin(time * 0.5) * 0.03, 0)))
    .multiply(turnQ.setFromEuler(euler.set(0, 0, z)));
  gun.body.position.lerpVectors(gun.home.p, heldP, S.k);
  gun.body.quaternion.slerpQuaternions(gun.home.q, heldQ, S.k);
  gun.body.updateMatrixWorld(true);
}
function drawGun() {
  const w = rtGun.width, h = rtGun.height, cut = [0, Math.round(S.a * w), Math.round(S.b * w), w];
  renderer.setClearColor(0x000000, 0);
  rtGun.scissorTest = false;
  renderer.setRenderTarget(rtGun);
  renderer.clear();
  if (!gun) return;
  for (const [l, p] of handLights) l.intensity = p * S.power * (1 - S.k);
  for (const [l, p] of studioLights) l.intensity = p * S.k;
  rtGun.scissorTest = true;
  for (let i = 0; i < 3; i++) {
    if (cut[i + 1] <= cut[i]) continue;
    for (const m of gun.meshes) { m.mesh.material = i === 0 ? m.own : i === 1 ? clay : dark; m.lines.visible = i === 2; }
    if (i === 0) for (const m of gun.meshes) m.own.envMapIntensity = lerp(ON_BOARD, 1, S.k);
    rtGun.scissor.set(cut[i], 0, cut[i + 1] - cut[i], h);
    renderer.setRenderTarget(rtGun);
    renderer.render(hand, cam);
  }
  for (const m of gun.meshes) { m.mesh.material = m.own; m.lines.visible = false; }
}
function drawRoom() {
  for (const [l, p] of roomLights) l.intensity = p * S.power;
  for (const m of roomMaterials) m.envMapIntensity = S.power;
  for (const g of GUNS) if (g !== gun) for (const m of g.meshes) m.own.envMapIntensity = ON_BOARD * S.power;
  renderer.setClearColor(0x000000, 1);
  renderer.setRenderTarget(rtRoom);
  renderer.clear();
  renderer.render(room, cam);
  reduce(rtRoom, glowA, 0.9);
  smear(glowA, glowB, [1, 1.6]);
  reduce(glowA, wideA, 0);
  smear(wideA, wideB, [1, 2]);
  if (S.k > 0) { reduce(rtRoom, softA, 0); smear(softA, softB, [1, 1.7, 1.2]); }
}

const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const time = clock.getElapsedTime();
  // the cursor leans the camera; with a gun in the hand the room holds still and is not redrawn
  const still = S.k === 1;
  if (!still) {
    sway.x += ((gun ? 0 : mouse.x) - sway.x) * 0.05;
    sway.y += ((gun ? 0 : mouse.y) - sway.y) * 0.05;
    cam.position.set(EYE.x + sway.x * 0.34, EYE.y - sway.y * 0.16, EYE.z);
    cam.lookAt(LOOK);
    cam.updateMatrixWorld();
  }
  if (!still || roomDirty) { drawRoom(); roomDirty = false; }
  if (gun) poseGun(time);
  drawGun();
  grade.u.held.value = S.k;
  grade.u.time.value = time;
  grade.to(null);
  if (hot) frameTag();
  if (gun) {
    placeLabels();
    $('#held').classList.toggle('no-labels', busy || S.a < 0.999);
    bars.forEach((bar, i) => { const x = i ? S.b : S.a; bar.style.transform = `translateX(${x * W}px)`; bar.style.visibility = x > 0.002 && x < 0.998 ? 'inherit' : 'hidden'; });
  }
}

// start: the strip light stutters on, then the type
renderer.shadowMap.needsUpdate = true;
await renderer.compileAsync(room, cam);
document.body.classList.remove('is-loading');
frame();
gsap.timeline({ delay: 0.2 })
  .set(S, { power: 0.5 }).set(S, { power: 0.04 }, '+=0.06').set(S, { power: 0.75 }, '+=0.16').set(S, { power: 0.1 }, '+=0.05')
  .to(S, { power: 1, duration: 0.9, ease: 'power2.out' }, '+=0.12')
  .to('#home', { autoAlpha: 1, duration: 0.6 }, '-=0.5')
  .from('.word', { yPercent: 12, duration: 0.9, ease: 'power3.out' }, '<');
window.ready = true;
