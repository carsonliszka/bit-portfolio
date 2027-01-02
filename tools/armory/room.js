// The bunker, built in code: every part, where the light comes from, and what it is made of.
// bake.js turns this into the files in site/armory/room. Metres. Back wall at z = -3.2.
import * as THREE from 'three';
const v3 = (...a) => new THREE.Vector3(...a);
export const rnd = ((s) => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; })(7);
export const mats = {}, looks = {};
function mat(name, tex, color, o = {}) {
  looks[name] = { tex, color: color.toArray(), wear: o.wear ?? 1, dust: o.dust ?? .5, env: o.env ?? .12, ro: o.ro ?? .6, me: o.me ?? 0, bare: o.bare || null, fit: o.fit ? 1 : 0, perf: o.perf ? 1 : 0, back: o.p?.side === THREE.BackSide ? 1 : 0 };
  const m = new THREE.MeshBasicMaterial({ ...(o.p || {}) }); m.name = name; return mats[name] = m;
}
mats.decal = new THREE.MeshBasicMaterial({ transparent: true }); mats.decal.name = 'decal';
const lin = (a, b, c) => new THREE.Color().setRGB(a, b, c);
const M = { panel: mat('panel', 'steel', lin(.040, .043, .044), { wear: .5, dust: .3 }), olive: mat('olive', 'steel', lin(.072, .083, .042)), can: mat('can', 'steel', lin(.052, .066, .030)), black: mat('black', 'steel', lin(.026, .026, .027), { dust: .7 }), grey: mat('grey', 'steel', lin(.17, .17, .16)), door: mat('door', 'steel', lin(.10, .115, .105), { wear: 1 }),
  galv: mat('galv', 'galv', lin(.42, .42, .40), { env: .7, wear: .3 }), wood: mat('wood', 'wood', lin(1, 1, 1), { bare: 'vec3(.30,.21,.13)', wear: .8 }), rubber: mat('rubber', null, lin(.012, .012, .012), { wear: 0, ro: .7 }), poly: mat('poly', 'steel', lin(.030, .031, .030), { wear: 0, dust: .55, env: .06 }), brass: mat('brass', null, lin(.62, .40, .16), { wear: 0, dust: 0, me: 1, ro: .3, env: 1 }), foam: mat('foam', null, lin(.018, .018, .019), { wear: 0, dust: .2, ro: .97 }), enamel: mat('enamel', 'steel', lin(.045, .075, .06), { wear: 1 }), shadeIn: mat('shadeIn', null, lin(.75, .73, .66), { wear: 0, dust: 0, ro: .5, p: { side: THREE.BackSide } }) };
const S1 = new THREE.Scene();
function finish(g, scale = true) { // metre-scale mapping so every surface shares one texture density
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), ox = rnd() * 9, oy = rnd() * 9; if (!g.attributes.edge) g.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(p.count), 1));
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let a, b; if (ax >= ay && ax >= az) { a = p.getZ(i); b = p.getY(i); } else if (ay >= az) { a = p.getX(i); b = p.getZ(i); } else { a = p.getX(i); b = p.getY(i); } uv[i * 2] = a + ox; uv[i * 2 + 1] = b + oy; } if (scale) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g; }
function rbox(w, h, d, rad = .004) { let g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3).toNonIndexed(); rad = Math.min(rad, w / 2.01, h / 2.01, d / 2.01); const p = g.attributes.position, n = g.attributes.normal, e = new Float32Array(p.count), half = [w / 2 - rad, h / 2 - rad, d / 2 - rad];
  for (let i = 0; i < p.count; i++) { const c = [p.getX(i), p.getY(i), p.getZ(i)], f = [n.getX(i), n.getY(i), n.getZ(i)], k = v3(), b = []; let out = 0; for (let a = 0; a < 3; a++) { const s = Math.sign(c[a]); b[a] = s * half[a]; const edge = Math.abs(c[a]) > .4; if (Math.abs(f[a]) > .5) k.setComponent(a, s); else if (edge) { k.setComponent(a, s); out = 1; } } k.normalize(); p.setXYZ(i, b[0] + k.x * rad, b[1] + k.y * rad, b[2] + k.z * rad); n.setXYZ(i, k.x, k.y, k.z); e[i] = out; } g.setAttribute('edge', new THREE.BufferAttribute(e, 1)); g.userData.box = [w, h, d]; return finish(g); }
const add = (g, m, x = 0, y = 0, z = 0, par = S1, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; par.add(o); return o; };
const box = (w, h, d, m, x, y, z, par, rad, ry = 0, rx = 0, rz = 0) => add(rbox(w, h, d, rad), m, x, y, z, par, rx, ry, rz);
const cyl = (ra, l, m, x, y, z, ax = 'y', par, seg = 20) => add(finish(new THREE.CylinderGeometry(ra, ra, l, seg)), m, x, y, z, par, ax === 'z' ? Math.PI / 2 : 0, 0, ax === 'x' ? Math.PI / 2 : 0);
const tube = (pts, ra, m, par, seg = 48) => add(finish(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => v3(...p))), seg, ra, 8)), m, 0, 0, 0, par);
const group = (x, y, z, ry = 0, par = S1) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; par.add(g); return g; };
const decals = [];
const decal = (text, w, h, x, y, z, ry = 0, par = S1, color = 'rgba(214,206,180,.72)', font, rx = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats.decal); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.castShadow = false; o.userData.decal = { text, w, h, color }; decals.push(o); par.add(o); return o; };

// modelled props: props/build.py makes them, stock() puts them in place. rnd() is run on so the rest of the room keeps its look.
// fill: a little light from where the visitor stands, or their fronts would be black
const slots = [], LOOK = { bench: { env: .3, dust: .15, fill: 0 }, door: { fill: .10 }, keypad: { fill: .10 } };
const prop = (kind, x, y, z, ry, par, k) => { const A = group(x, y, z, ry, par); slots.push([kind, A]); for (let i = 0; i < k; i++) rnd(); return A; };
const can = (x, y, z, ry, skin = 'a', par = S1) => prop('can-' + skin, x, y, z, ry, par, 8);
const blockers = []; // plain boxes where the bounced light stops at a modelled prop
const blocker = (w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); o.position.set(x, y, z); o.updateMatrixWorld(); blockers.push(o); };
export function stock(models) {
  for (const kind in models) for (const [k, A] of slots) {
    if (k !== kind) continue; const name = 'prop_' + kind;
    if (!mats[name]) { mats[name] = new THREE.MeshBasicMaterial(); mats[name].name = name; looks[name] = { prop: 1, src: kind, env: .45, wear: 0, dust: .3, two: 0, cut: 0, fill: .05, ...LOOK[kind] }; }
    models[kind].traverse((o) => {
      if (!o.isMesh) return; if (!o.name.startsWith('flat')) { add(o.geometry, mats[name], 0, 0, 0, A); return; }
      // a big plain face: laid out facing z, so it gets its own patch in the light sheet
      const g = o.geometry.clone(), up = g.attributes.normal.getY(0) > .9, c = v3(), s = v3(); g.computeBoundingBox(); g.boundingBox.getCenter(c); g.translate(-c.x, -c.y, -c.z); if (up) g.rotateX(Math.PI / 2);
      g.computeBoundingBox(); g.boundingBox.getSize(s); g.userData.plane = [s.x, s.y, 136]; add(g, mats[name], c.x, c.y, c.z, A, up ? -Math.PI / 2 : 0);
    });
  }
}

/* the room: 4.8 wide, 7 deep, 2.8 high */
const X = 2.4, B = -3.2, F = 3.8, C = 2.8;
const shell = (w, h, name, p, rot, alb, px) => { const g = new THREE.PlaneGeometry(w, h); g.userData.plane = [w, h, px]; const o = new THREE.Mesh(g, mats[name] || mat(name, name, lin(1, 1, 1), { wear: 0, dust: 0, env: .1, fit: 1, p: { shadowSide: THREE.DoubleSide } })); o.position.set(...p); o.rotation.set(...rot); o.castShadow = true; o.userData.alb = alb; S1.add(o); return o; };
shell(4.8, C, 'back', [0, C / 2, B], [0, 0, 0], [.16, .17, .13], 160); shell(7, C, 'left', [-X, C / 2, .3], [0, Math.PI / 2, 0], [.16, .17, .13], 90); shell(7, C, 'right', [X, C / 2, .3], [0, -Math.PI / 2, 0], [.16, .17, .13], 120); shell(4.8, C, 'back', [0, C / 2, F], [0, Math.PI, 0], [.16, .17, .13], 30);
shell(4.8, 7, 'floor', [0, 0, .3], [-Math.PI / 2, 0, 0], [.14, .13, .115], 130); shell(4.8, 7, 'ceil', [0, C, .3], [Math.PI / 2, 0, 0], [.17, .16, .14], 60);
const conc = mats.ceil;
for (const z of [-1.75, .55, 2.6]) { const g = rbox(4.8, .26, .3, .012); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4.8, uv.getY(i) / 7); add(g, conc, 0, C - .13, z); }
// duct along the left, banded, clear of the door and resting on hangers
const DUCT = { x: -1.62, y: 2.595, r: .13, hung: [-1.4, .3, 2.0] };
{ const pr = []; for (let i = 0; i <= 140; i++) { const t = i / 140 * 7, b = Math.abs(((t + .3) % .95) - .475) < .022 ? .013 : 0, s = .0025 * Math.sin(t * 60); pr.push(new THREE.Vector2(DUCT.r + b + s, t)); } const g = finish(new THREE.LatheGeometry(pr, 40)); add(g, M.galv, DUCT.x, DUCT.y, F, S1, -Math.PI / 2); for (const z of DUCT.hung) { for (const s of [-1, 1]) cyl(.007, C - DUCT.y + DUCT.r + .06, M.galv, DUCT.x + s * (DUCT.r + .042), (C + DUCT.y - DUCT.r - .06) / 2, z); box(DUCT.r * 2 + .14, .026, .045, M.grey, DUCT.x, DUCT.y - DUCT.r - .029, z); } }
for (const [y, ra] of [[2.52, .018], [2.45, .012], [2.40, .012]]) cyl(ra, 7, M.galv, X - .05, y, .3, 'z'); for (const z of [-2.2, -.7, .8]) box(.05, .2, .03, M.black, X - .03, 2.46, z);
box(.07, .16, .12, M.grey, X - .035, 2.22, -2.92); cyl(.012, .22, M.galv, X - .04, 2.4, -2.92);

/* louvred steel wall: 17.25 in panels, like the real thing */
const slats = [];
const louv = (() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(.0105, -.004); s.lineTo(.0125, -.0075); s.lineTo(.0105, -.0095); s.lineTo(0, -.0145); s.lineTo(0, 0); const g = new THREE.ExtrudeGeometry(s, { depth: .056, bevelEnabled: true, bevelSize: .002, bevelThickness: .004, bevelSegments: 1, steps: 1 }); g.translate(0, 0, -.028); g.rotateY(-Math.PI / 2); return finish(g); })();
function grid(cols, rows, par) { const pw = .438, ph = .914, w = cols * pw, h = rows * ph, list = []; for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { box(pw - .003, ph - .003, .012, M.panel, -w / 2 + pw * (i + .5), ph * (j + .5), .02, par, .003); for (let a = 0; a < 5; a++) for (let b = 0; b < 18; b++) list.push([-w / 2 + pw * i + .049 + a * .085, ph * j + .033 + b * .05]); for (const [sx, sy] of [[.012, .012], [pw - .012, .012], [.012, ph - .012], [pw - .012, ph - .012]]) cyl(.0055, .006, M.galv, -w / 2 + pw * i + sx, ph * j + sy, .028, 'z', par, 6); }
  const im = new THREE.InstancedMesh(louv, M.panel, list.length), m = new THREE.Matrix4(); list.forEach(([x, y], i) => im.setMatrixAt(i, m.makeTranslation(x, y, .026))); im.castShadow = true; im.frustumCulled = false; par.add(im); slats.push(im);
  for (const s of [-1, 1]) box(.05, h + .1, .05, M.black, s * (w / 2 + .027), h / 2, .02, par, .004); for (const y of [-.027, h + .027]) box(w + .1, .05, .05, M.black, 0, y, .02, par, .004); return [w, h]; }
const cradle = (x, y, par, gap = .036) => { box(.05, .07, .006, M.black, x, y, .032, par, .002); for (const s of [-1, 1]) { tube([[x + s * gap / 2, y, .034], [x + s * gap / 2, y, .075], [x + s * gap / 2, y + .006, .092], [x + s * gap / 2, y + .034, .098]], .0042, M.rubber, par, 14); } };
const G = group(.62, .37, B); const [gw, gh] = grid(7, 2, G);
// stencilled bay numbers
[['01', -.66], ['02', .44], ['03', 1.03]].forEach(([t, x]) => decal(t, .15, .085, x, gh + .115, .002, 0, G, 'rgba(226,218,190,.8)'));
// horizontal hooks: one gun hung, the rest waiting
const hooks = [[-.66, 1.40], [-.66, 1.0], [1.03, 1.40], [1.03, 1.0]]; for (const [x, y] of hooks) for (const k of [-.26, .2]) cradle(x + k, y, G);
const pegs = [[.44, 1.45], [.44, 1.17], [.44, .89]]; for (const [x, y] of pegs) { box(.024, .024, .05, M.black, x, y, .05, G, .003); cyl(.0045, .1, M.rubber, x, y, .085, 'z', G, 10); }
// upright rack: notched barrel bar and stock tray, empty
{ const n = 15, w = gw - .1; box(w, .05, .10, M.black, 0, .52, .085, G, .004); for (let i = 0; i < n; i++) { const x = -w / 2 + w / n * (i + .5); for (const s of [-1, 1]) box(.012, .055, .075, M.rubber, x + s * .026, .525, .165, G, .004); box(w / n - .012, .085, .012, M.black, x, -.255, .335, G, .003); box(.01, .12, .27, M.black, x - w / n / 2, -.25, .2, G, .003); } box(w, .03, .32, M.wood, 0, -.32, .19, G, .004); box(w, .05, .30, M.black, 0, -.355, .19, G, .004); }

/* blast door, back left */
prop('door', -1.72, 0, B, 0, S1, 38); prop('keypad', -1.42, 1.20, B + .0925, 0, S1, 0); blocker(1.12, 2.26, .09, -1.72, 1.13, B + .05);

/* arms lockers, left wall */
const perf = (() => { const c = document.createElement('canvas'); c.width = c.height = 512; const k = c.getContext('2d'); k.fillStyle = '#fff'; k.fillRect(0, 0, 512, 512); k.fillStyle = '#000'; const s = 32; for (let i = 0; i <= 16; i++) for (let j = 0; j <= 32; j++) { const x = i * s + (j % 2) * s / 2, y = j * s / 2; k.beginPath(); k.moveTo(x, y - 11); k.lineTo(x + 11, y); k.lineTo(x, y + 11); k.lineTo(x - 11, y); k.fill(); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; })();
const mesh = mat('mesh', 'steel', lin(.072, .083, .042), { wear: 0, perf: 1, p: { alphaMap: perf, alphaTest: .5, side: THREE.DoubleSide } });
function locker(z, a1, a2) { const L = group(-X + .22, 0, z, Math.PI / 2), w = .92, h = 1.96, d = .42; box(w, .06, d, M.olive, 0, .05, 0, L); box(w, .03, d, M.olive, 0, h, 0, L); box(w, h, .012, M.olive, 0, h / 2, -d / 2 + .01, L); for (const s of [-1, 1]) box(.018, h, d, M.olive, s * w / 2, h / 2, 0, L); 
  for (const y of [.82, 1.62]) { box(w - .03, .05, .05, M.black, 0, y, -.08, L); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) box(.009, .045, .06, M.rubber, -.38 + i * .108 + s * .02, y + .005, -.03, L, .003); } box(w - .03, .02, d - .05, M.olive, 0, .92, 0, L); for (const y of [.11, .96]) for (let i = 0; i < 9; i++) box(.006, .06, .26, M.black, -.43 + i * .108, y, -.02, L, .002);
  for (const [s, a] of [[-1, a1], [1, a2]]) { const D = group(s * w / 2, 0, d / 2, 0, L); D.rotation.y = s * a; const dw = w / 2 - .004, cx = -s * dw / 2; for (const y of [.035, .56, 1.02, 1.5, h - .05]) box(dw, .075, .02, M.olive, cx, y + .02, .012, D); for (const e of [.028, dw - .028]) box(.05, h - .03, .02, M.olive, -s * e, h / 2 + .01, .012, D); const g = new THREE.PlaneGeometry(dw - .08, h - .1); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (dw - .08) / .36, uv.getY(i) * (h - .1) / .36); g.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(uv.count), 1)); add(g, mesh, cx, h / 2 + .01, .012, D); if (s > 0) box(.02, .16, .03, M.black, -s * (dw - .03), 1.08, .035, D); } return L; }
locker(-2.3, .03, .5); locker(-1.34, .75, .04); locker(-.38, .04, .03);
['04', '05', '06'].forEach((t, i) => decal(t, .13, .075, -X + .22 + .212, 1.985 - .07, -2.3 + i * .96 - .0, Math.PI / 2));

/* ammo cans, cases, crate */
function hard(x, y, z, ry, w = 1.12, d = .36, h = .14, par = S1) { const A = group(x, y, z, ry, par); box(w, h * .6, d, M.poly, 0, h * .3, 0, A, .016); box(w, h * .4 - .004, d, M.poly, 0, h * .8 + .002, 0, A, .016); for (let i = 0; i < 5; i++) box(.05, .012, d * .8, M.poly, -w * .38 + i * w * .19, h + .003, 0, A, .005); for (const s of [-.36, -.12, .12, .36]) box(.055, .07, .016, M.poly, s * w, h * .58, d / 2 + .005, A, .004); tube([[-.07, h * .5, d / 2], [-.065, h * .5, d / 2 + .04], [.065, h * .5, d / 2 + .04], [.07, h * .5, d / 2]], .009, M.rubber, A, 20); return A; }
function crate(x, y, z, ry, w = .62, h = .26, d = .36) { const A = group(x, y, z, ry); for (const s of [-1, 1]) { for (let i = 0; i < 2; i++) box(w, h / 2 - .006, .018, M.wood, 0, h / 4 + i * h / 2, s * d / 2, A, .003); for (const e of [-1, 1]) box(.05, h, .018, M.wood, e * (w / 2 - .06), h / 2, s * (d / 2 + .018), A, .003); box(.018, h, d, M.wood, s * w / 2, h / 2, 0, A, .003); } for (let i = 0; i < 3; i++) box(w + .02, .016, d / 3 - .004, M.wood, 0, h, -d / 3 + i * d / 3, A, .003); decal('7.62 x 51', .3, .07, 0, h * .55, d / 2 + .0105, 0, A, 'rgba(20,16,10,.8)'); return A; }
can(-1.03, 0, -2.62, .06); can(-1.02, .1925, -2.63, -.22, 'b'); can(-1.235, 0, -2.56, -.12, 'b'); can(-.80, 0, -2.58, -.34);
hard(-2.0, 0, .62, 1.5, 1.1, .4, .15); hard(-1.98, .155, .52, 1.62, 1.0, .36, .13); crate(-1.75, 0, 1.25, .2);

/* ammo crates in the middle with a long case on top */
const TB = group(.95, 0, -1.25, -.10); { const put = (o, x, y, z, ry) => { TB.attach(o); o.position.set(x, y, z); o.rotation.set(0, ry, 0); return o; };
  put(crate(0, 0, 0, 0, .74, .27, .42), -.39, 0, 0, .03); put(crate(0, 0, 0, 0, .74, .27, .42), .40, 0, .02, -.05); put(crate(0, 0, 0, 0, 1.18, .24, .40), .08, .278, .0, .05);
  prop('case', .02, .526, -.04, .05, TB, 24); can(-.635, .278, .02, .10, 'a', TB); can(-.93, 0, -.16, .42, 'b', TB);
  for (let i = 0; i < 3; i++) { const m = group(.43 + i * .07, .526, .152, .95 + .05 * (i - 1), TB); box(.026, .022, .15, M.black, 0, .011, 0, m, .004); cyl(.0048, .026, M.brass, 0, .018, .078, 'z', m, 10); }
  for (let i = 0; i < 26; i++) { const a = rnd() * 6.28, R = .1 + rnd() * .55, c = cyl(.0049, .045, M.brass, -.15 + Math.cos(a) * R, .006, .42 + Math.sin(a) * R * .4, 'x', TB, 10); c.rotation.set(0, rnd() * 6.28, Math.PI / 2, 'YXZ'); } }

/* lights you can see */
let lampNo = 0; const glow = (c, k, group) => { const m = new THREE.MeshBasicMaterial(); m.name = 'glow' + lampNo++; looks[m.name] = { glow: c.map((x) => x * k), group }; return mats[m.name] = m; };
const KEY = [1, .90, .74], keyLen = 2.3; { const L = group(.62, 2.47, B + .72); box(keyLen + .1, .05, .17, M.enamel, 0, .03, 0, L, .008); for (const s of [-1, 1]) box(keyLen + .1, .012, .10, M.enamel, 0, .005, s * .1, L, .003, 0, s * .6); const t = add(new THREE.CylinderGeometry(.013, .013, keyLen, 14), glow(KEY, 15, 0), 0, -.012, 0, L, 0, 0, Math.PI / 2); t.castShadow = false; L.children.forEach((o) => o.castShadow = false); L.rotation.x = .28; for (const s of [-.9, .9]) cyl(.005, .3, M.black, .62 + s, 2.66, B + .72); }
{ const L = group(X - .52, 2.08, -2.12); box(.15, .05, 1.15, M.enamel, 0, .03, 0, L, .008); const t = add(new THREE.CylinderGeometry(.012, .012, 1.05, 14), glow(KEY, 6, 1), 0, -.006, 0, L, Math.PI / 2); L.children.forEach((o) => o.castShadow = false); L.rotation.z = -.35; for (const s of [-.5, .5]) cyl(.005, .7, M.black, X - .52, 2.45, -2.12 + s * .8); }
const PEN = v3(1.36, 1.60, -1.45); { const pr = [[.018, .16], [.03, .15], [.034, .10], [.06, .085], [.13, .05], [.19, 0], [.194, -.006]].map((a) => new THREE.Vector2(...a)); const g = finish(new THREE.LatheGeometry(pr, 48)); add(g, M.enamel, PEN.x, PEN.y, PEN.z); const i = add(g, M.shadeIn, PEN.x, PEN.y - .002, PEN.z); const b = add(new THREE.SphereGeometry(.03, 20, 14), glow([1, .80, .52], 18, 1), PEN.x, PEN.y + .025, PEN.z); b.castShadow = i.castShadow = false; cyl(.004, .7, M.rubber, PEN.x, PEN.y + .5, PEN.z); }
const CAGE = v3(-1.20, 2.42, B + .24); { const L = group(CAGE.x, CAGE.y + .02, B + .20); box(.16, .11, .19, M.black, 0, 0, -.10, L, .01); const b = add(new THREE.SphereGeometry(.036, 18, 12), glow([1, .60, .27], .34, 1), 0, 0, .035, L); b.scale.set(1.5, .8, .8); b.castShadow = false; const hot = add(new THREE.SphereGeometry(.017, 16, 10), glow([1, .82, .56], 2.4, 1), 0, 0, .056, L); hot.scale.set(1.8, .85, .6); hot.castShadow = false; for (const k of [-.06, -.02, .02, .06]) { const c = tube([[k, -.05, 0], [k, -.045, .06], [k, 0, .078], [k, .045, .06], [k, .05, 0]], .0028, M.black, L, 16); c.castShadow = false; } }
tube([[PEN.x, C - .02, PEN.z], [1.6, C - .06, -1.2], [2.0, C - .035, -1.5], [X - .02, C - .08, -1.55]], .005, M.rubber);


// bench dressing, cut out of the stand-in room file
export function dress(src) {
  const bad = /green_house|shotgun|assualt|machine_gun|handgun|cable_work_01|light_01|floor|wall|papers|desk_props|table|locker/, bx = new THREE.Box3(v3(1.9, .88, -3.78), v3(3.3, 1.36, -3.2)), p = v3();
  const h = group(X - .24, .905, -1.55, -Math.PI / 2);
  src.traverse((o) => { if (!o.isMesh || bad.test(o.name)) return; for (let q = o; q; q = q.parent) if (q.name === 'M4A1') return; if (!new THREE.Box3().setFromObject(o).intersectsBox(bx)) return;
    const ix = o.geometry.index, ps = o.geometry.attributes.position, ns = o.geometry.attributes.normal, us = o.geometry.attributes.uv, P = [], N = [], U = [], nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld), q = v3();
    for (let i = 0; i < ix.count; i += 3) { p.set(0, 0, 0); for (let k = 0; k < 3; k++) p.add(v3().fromBufferAttribute(ps, ix.getX(i + k)).applyMatrix4(o.matrixWorld)); if (!bx.containsPoint(p.divideScalar(3))) continue;
      for (let k = 0; k < 3; k++) { const j = ix.getX(i + k); q.fromBufferAttribute(ps, j).applyMatrix4(o.matrixWorld); P.push(q.x - 2.6, q.y - .9, q.z + 3.5); q.fromBufferAttribute(ns, j).applyMatrix3(nm).normalize(); N.push(q.x, q.y, q.z); q.fromBufferAttribute(us, j); U.push(q.x, q.y); } }
    if (!P.length) return; const t = o.material.map; if (t && t.matrixAutoUpdate !== false) t.updateMatrix(); if (t) for (let i = 0; i < U.length; i += 2) { const w = new THREE.Vector2(U[i], U[i + 1]).applyMatrix3(t.matrix); U[i] = w.x; U[i + 1] = w.y; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('edge', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3), 1));
    const name = 'prop_' + o.material.name.replace(/^E_MI_|\W/g, ''); if (!mats[name]) { const m = new THREE.MeshBasicMaterial({ side: o.material.side }); m.name = name; mats[name] = m; looks[name] = { prop: 1, src: o.material.name, env: .15, wear: 0, dust: .3, two: o.material.side === THREE.DoubleSide ? 1 : 0, cut: o.material.alphaTest || 0 }; }
    const m = new THREE.Mesh(g, mats[name]); m.castShadow = true; h.add(m); });
}
export function furnish() {
  const b = group(X - .27, 0, -1.55, -Math.PI / 2); prop('bench', 0, 0, 0, 0, b, 16); blocker(.5, .045, 2.0, X - .27, .88, -1.55); blocker(.42, .02, 1.92, X - .27, .3, -1.55); can(-.71, .31, 0, 1.4, 'a', b); can(-.355, .31, .02, 1.6, 'b', b); can(.45, .31, 0, 1.5, 'a', b); 
  const P = group(X, 1.12, -1.55, -Math.PI / 2); { const [w] = grid(4, 1, P); decal('02', .15, .085, 0, .914 + .115, .002, 0, P, 'rgba(226,218,190,.8)'); for (const [x, y] of [[-.55, .62], [0, .62], [.55, .62], [-.55, .3], [0, .3], [.55, .3]]) { box(.02, .02, .06, M.black, x, y, .05, P, .003); cyl(.0045, .1, M.rubber, x, y, .085, 'z', P, 10); } }
  // collar where the duct goes through the wall, nuts under the hangers, conduit up from the door lamp
  const ring = new THREE.LatheGeometry([[-.002, 0], [.056, 0], [.056, .008], [.050, .012], [.024, .014], [.019, .018], [.019, .062], [.015, .066], [-.002, .066]].map(([a, h]) => new THREE.Vector2(DUCT.r + a, h)), 48); add(finish(ring), M.galv, DUCT.x, DUCT.y, B, S1, Math.PI / 2);
  for (let k = 0; k < 8; k++) { const a = (k + .5) * Math.PI / 4; cyl(.008, .012, M.grey, DUCT.x + Math.cos(a) * (DUCT.r + .038), DUCT.y + Math.sin(a) * (DUCT.r + .038), B + .016, 'z', S1, 6); }
  for (const z of DUCT.hung) for (const s of [-1, 1]) { cyl(.013, .012, M.grey, DUCT.x + s * (DUCT.r + .042), DUCT.y - DUCT.r - .048, z, 'y', S1, 6); cyl(.022, .006, M.grey, DUCT.x + s * (DUCT.r + .042), C - .003, z, 'y', S1, 16); }
  cyl(.010, C - 2.49, M.galv, CAGE.x, (C + 2.49) / 2, B + .05, 'y', S1, 12); cyl(.017, .024, M.grey, CAGE.x, 2.505, B + .05, 'y', S1, 12);
}
export { hooks, pegs, blockers, S1, slats, louv, decals, KEY, keyLen, PEN, CAGE, G, X, B, F, C };
