import * as THREE from '../vendor/three.module.min.js';

const gsap = window.gsap;
const PLATE_ASPECT = 16 / 9;
const OVERSCAN = 1.04;

// Hotspots. `at` is the label anchor on the plate, x right, y up, 0..1.
const SPOTS = [
  { id: 'rifle', ch: 0, at: [0.5875, 0.49], focus: [0.5875, 0.417], zoom: 2.3 },
  { id: 'pistol', ch: 1, at: [0.118, 0.235], focus: [0.118, 0.16], zoom: 2.6 },
  { id: 'radio', ch: 2, at: [0.0738, 0.56], focus: [0.0738, 0.5213], zoom: 3.0 },
];
const EMBER = [0.3234, 0.4724];

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const loader = new THREE.TextureLoader();
function tex(url, linear = true) {
  return new Promise((resolve, reject) => loader.load(url, (t) => {
    t.minFilter = t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
    t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    resolve(t);
  }, undefined, reject));
}

const frag = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tOn, tOff, tDepth, tMask, tLut;
uniform vec2 uCover, uMouse, uFocus, uEmber, uRes;
uniform vec3 uHover;
uniform float uTime, uFlick, uZoom, uPulse, uGrade, uReveal;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }

vec3 grade(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  float b = c.b * 31.0, b0 = floor(b), b1 = min(b0 + 1.0, 31.0);
  vec2 rg = vec2((c.r * 31.0 + 0.5) / 32.0, (c.g * 31.0 + 0.5) / 32.0);
  vec3 lo = texture2D(tLut, vec2((b0 + rg.x) / 32.0, rg.y)).rgb;
  vec3 hi = texture2D(tLut, vec2((b1 + rg.x) / 32.0, rg.y)).rgb;
  return mix(lo, hi, b - b0);
}

// Dust: one layer of drifting motes at a given depth, hidden behind nearer geometry.
float motes(vec2 p, float layer, float sceneDepth) {
  float scale = mix(26.0, 9.0, layer);
  vec2 q = p * vec2(PLATE, 1.0) * scale + vec2(uTime * 0.012 * (0.5 + layer), uTime * -0.02 * (0.4 + layer)) + layer * 17.0;
  vec2 cell = floor(q), f = fract(q) - 0.5;
  float r = hash(cell + layer * 3.7);
  vec2 o = vec2(hash(cell + 1.3), hash(cell + 7.1)) - 0.5;
  o += 0.18 * vec2(sin(uTime * 0.3 + r * 40.0), cos(uTime * 0.23 + r * 31.0));
  float d = length(f - o * 0.7);
  float size = mix(0.035, 0.09, layer) * (0.5 + r);
  float m = smoothstep(size, 0.0, d) * step(0.72, r);
  float tw = 0.6 + 0.4 * sin(uTime * (0.7 + r * 2.0) + r * 60.0);
  return m * tw * step(sceneDepth, mix(0.35, 0.95, layer));
}

void main() {
  vec2 p = (vUv - 0.5) * uCover + 0.5;
  p = (p - uFocus) / uZoom + uFocus;
  float d = texture2D(tDepth, p).r;
  vec2 shift = vec2(0.0);
  vec2 q = p + shift * (d - 0.42);
  d = texture2D(tDepth, q).r;
  q = p + shift * (d - 0.42);

  vec3 on = texture2D(tOn, q).rgb, off = texture2D(tOff, q).rgb;
  vec3 col = mix(off, on, uFlick);
  vec3 m = texture2D(tMask, q).rgb;
  float gun = max(m.r, m.g);

  // smoke off the cigarette
  vec2 e = q - uEmber;
  float h = e.y;
  if (h > 0.0 && h < 0.34) {
    float sway = sin(h * 22.0 - uTime * 0.7) * 0.010 + (fbm(vec2(h * 9.0 - uTime * 0.25, 3.0)) - 0.5) * 0.05;
    float cx = sway * smoothstep(0.0, 0.12, h);
    float w = 0.0022 + h * 0.045;
    float dx = (e.x - cx) * PLATE;
    float dens = exp(-dx * dx / (w * w)) * smoothstep(0.0, 0.012, h) * (1.0 - smoothstep(0.10, 0.34, h));
    dens *= 0.35 + 0.65 * fbm(vec2(dx * 60.0, h * 26.0 - uTime * 0.5));
    col += vec3(0.80, 0.74, 0.66) * dens * 0.20 * (0.35 + 0.65 * uFlick);
  }

  // dust in the lamp light (warm) and the window light (cold)
  float lamp = smoothstep(0.42, 0.0, distance(q * vec2(PLATE, 1.0), vec2(0.582 * PLATE, 0.78))) * uFlick;
  float win = smoothstep(0.42, 0.05, q.x) * smoothstep(0.30, 0.55, q.y);
  float dust = motes(q, 0.2, d) + motes(q, 0.55, d) + motes(q, 0.9, d);
  col += dust * (vec3(1.0, 0.72, 0.42) * lamp * 0.55 + vec3(0.55, 0.70, 1.0) * win * 0.30);

  // grade and grain stay off the guns
  vec3 g = mix(col, grade(col), uGrade);
  g += (hash(vUv * uRes + fract(uTime) * 91.7) - 0.5) * 0.038;
  col = mix(g, col, gun);

  // hotspot outline: on hover, and a slow reminder pulse
  vec2 px = 2.0 / vec2(1280.0, 720.0);
  vec3 n = max(max(texture2D(tMask, q + vec2(px.x, 0.0)).rgb, texture2D(tMask, q - vec2(px.x, 0.0)).rgb),
               max(texture2D(tMask, q + vec2(0.0, px.y)).rgb, texture2D(tMask, q - vec2(0.0, px.y)).rgb));
  vec3 edge = clamp(n - m, 0.0, 1.0);
  float lit = dot(edge, uHover) + dot(edge, vec3(1.0)) * uPulse * 0.5;
  col = mix(col, vec3(1.0, 0.302, 0.098), clamp(lit, 0.0, 1.0));
  col += col * dot(m, uHover) * 0.22;

  gl_FragColor = vec4(col * uReveal, 1.0);
}`;

const uniforms = {
  tOn: { value: null }, tOff: { value: null }, tDepth: { value: null }, tMask: { value: null }, tLut: { value: null },
  uCover: { value: new THREE.Vector2(1, 1) }, uMouse: { value: new THREE.Vector2() }, uFocus: { value: new THREE.Vector2(0.5, 0.5) },
  uEmber: { value: new THREE.Vector2(...EMBER) }, uRes: { value: new THREE.Vector2(1, 1) }, uHover: { value: new THREE.Vector3() },
  uTime: { value: 0 }, uFlick: { value: 1 }, uZoom: { value: 1 }, uPulse: { value: 0 }, uGrade: { value: 0.55 }, uReveal: { value: 0 },
};
const material = new THREE.ShaderMaterial({
  uniforms,
  defines: { PLATE: PLATE_ASPECT.toFixed(6) },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: frag,
  depthTest: false,
});
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

// layout
const cover = new THREE.Vector2(1, 1);
function resize() {
  const w = window.innerWidth, h = window.innerHeight, a = w / h;
  renderer.setSize(w, h, false);
  cover.set(Math.min(a / PLATE_ASPECT, 1) / OVERSCAN, Math.min(PLATE_ASPECT / a, 1) / OVERSCAN);
  uniforms.uCover.value.copy(cover);
  uniforms.uRes.value.set(w, h);
}
window.addEventListener('resize', resize);

const toPlate = (sx, sy) => {
  const z = uniforms.uZoom.value, f = uniforms.uFocus.value;
  let x = (sx / window.innerWidth - 0.5) * cover.x + 0.5, y = (0.5 - sy / window.innerHeight) * cover.y + 0.5;
  return [(x - f.x) / z + f.x, (y - f.y) / z + f.y];
};
const toScreen = (px, py) => {
  const z = uniforms.uZoom.value, f = uniforms.uFocus.value;
  const x = (px - f.x) * z + f.x, y = (py - f.y) * z + f.y;
  return [((x - 0.5) / cover.x + 0.5) * window.innerWidth, (0.5 - (y - 0.5) / cover.y) * window.innerHeight];
};

// hit testing against the mask image
let maskPixels = null;
function readMask(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  maskPixels = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
}
function spotAt(sx, sy) {
  if (!maskPixels) return null;
  const [u, v] = toPlate(sx, sy);
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const R = 5;
  const cx = Math.round(u * (maskPixels.w - 1)), cy = Math.round((1 - v) * (maskPixels.h - 1));
  for (let dy = -R; dy <= R; dy += R) for (let dx = -R; dx <= R; dx += R) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= maskPixels.w || y >= maskPixels.h) continue;
    const i = (y * maskPixels.w + x) * 4;
    for (const s of SPOTS) if (maskPixels.data[i + s.ch] > 127) return s;
  }
  return null;
}

// interaction
const ui = {
  label: document.getElementById('label'), hud: document.getElementById('hud'), panel: document.getElementById('panel'),
};
const mouseTarget = new THREE.Vector2();
const hoverTarget = new THREE.Vector3();
let hovered = null, opened = null, lastMove = performance.now();

function setHover(spot) {
  if (spot === hovered) return;
  hovered = spot;
  hoverTarget.set(0, 0, 0);
  if (spot) hoverTarget.setComponent(spot.ch, 1);
  document.body.classList.toggle('is-hot', !!spot);
  ui.label.classList.toggle('is-on', !!spot);
  if (spot) for (const el of ui.label.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== spot.id;
}
window.addEventListener('pointermove', (e) => {
  lastMove = performance.now();
  mouseTarget.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
  if (!opened) setHover(e.target === canvas ? spotAt(e.clientX, e.clientY) : hovered && e.target.closest('#label') ? hovered : null);
});
canvas.addEventListener('click', (e) => { const s = spotAt(e.clientX, e.clientY); if (s) open(s); });
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => open(SPOTS.find((s) => s.id === b.dataset.open)));
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', close);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

function open(spot) {
  if (opened || !spot) return;
  opened = spot;
  setHover(null);
  document.body.classList.add('is-open');
  for (const el of ui.panel.querySelectorAll('[data-panel]')) el.hidden = el.dataset.panel !== spot.id;
  gsap.to(uniforms.uFocus.value, { x: spot.focus[0], y: spot.focus[1], duration: 1.1, ease: 'power3.inOut' });
  gsap.to(uniforms.uZoom, { value: spot.zoom, duration: 1.1, ease: 'power3.inOut' });
  gsap.to(ui.hud, { autoAlpha: 0, duration: 0.3 });
  gsap.fromTo(ui.panel, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, delay: 0.7, ease: 'power2.out' });
  gsap.fromTo(ui.panel.querySelectorAll(`[data-panel="${spot.id}"] [data-in]`), { y: 24, autoAlpha: 0 },
    { y: 0, autoAlpha: 1, duration: 0.7, delay: 0.85, stagger: 0.05, ease: 'power3.out' });
  const v = ui.panel.querySelector(`[data-panel="${spot.id}"] video`);
  if (v) v.play().catch(() => {});
}
function close() {
  if (!opened) return;
  for (const v of ui.panel.querySelectorAll('video')) v.pause();
  opened = null;
  document.body.classList.remove('is-open');
  gsap.to(ui.panel, { autoAlpha: 0, duration: 0.35 });
  gsap.to(uniforms.uZoom, { value: 1, duration: 1.0, ease: 'power3.inOut', delay: 0.1 });
  gsap.to(uniforms.uFocus.value, { x: 0.5, y: 0.5, duration: 1.0, ease: 'power3.inOut', delay: 0.1 });
  gsap.to(ui.hud, { autoAlpha: 1, duration: 0.5, delay: 0.7 });
}

// image switcher inside a project
for (const t of document.querySelectorAll('[data-view]')) t.addEventListener('click', () => {
  const stage = t.closest('[data-panel]').querySelector('.stage img');
  stage.src = t.dataset.view;
  for (const s of t.parentElement.children) s.classList.toggle('is-on', s === t);
});

// bulb: steady with a faint shimmer, and now and then a stutter
let flick = 1, dipUntil = 0, nextDip = 4 + Math.random() * 6;
function bulb(t) {
  if (t > nextDip) { dipUntil = t + 0.05 + Math.random() * 0.16; nextDip = t + 5 + Math.random() * 11; }
  const target = t < dipUntil ? 0.25 + Math.random() * 0.5 : 0.965 + 0.035 * Math.sin(t * 13.0) * Math.sin(t * 7.3);
  flick += (target - flick) * (t < dipUntil ? 0.6 : 0.2);
  return flick;
}

const clock = new THREE.Clock();
function frame() {
  const t = clock.getElapsedTime();
  uniforms.uTime.value = t;
  uniforms.uFlick.value = bulb(t);
  uniforms.uMouse.value.lerp(mouseTarget, 0.045);
  uniforms.uHover.value.lerp(hoverTarget, 0.16);
  const idle = (performance.now() - lastMove) / 1000;
  uniforms.uPulse.value = opened || hovered ? 0 : Math.max(0, Math.sin(t * 1.6)) ** 6 * Math.min(1, Math.max(0, idle - 2.5));
  if (hovered) {
    const [x, y] = toScreen(hovered.at[0], hovered.at[1]);
    ui.label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

async function boot() {
  resize();
  const [on, off, depth, mask, lut] = await Promise.all([
    tex('img/plate.webp'), tex('img/plate-off.webp'), tex('img/depth.png'), tex('img/masks.png'), tex('img/lut.png'),
  ]);
  lut.flipY = false; lut.needsUpdate = true;
  uniforms.tOn.value = on; uniforms.tOff.value = off; uniforms.tDepth.value = depth; uniforms.tMask.value = mask; uniforms.tLut.value = lut;
  readMask(mask.image);
  document.body.classList.add('is-ready');
  gsap.to(uniforms.uReveal, { value: 1, duration: 2.2, ease: 'power2.out' });
  gsap.from('#hud [data-in]', { y: 14, autoAlpha: 0, duration: 0.9, delay: 0.9, stagger: 0.08, ease: 'power3.out' });
  frame();
}
boot();
