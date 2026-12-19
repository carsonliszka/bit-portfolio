// The rich version. One WebGL scene that never reloads: every still is a flat
// plate in a dark 3D space, and one timeline, driven by scroll, moves them.
// Only flat images and the video are drawn. No model geometry is ever loaded.
import * as THREE from '../vendor/three.module.min.js';
import { site, stills, projects, reload, crops, imagePath, depthPath } from './config.js';
import { plateVert, plateFrag, dustVert, dustFrag, glowVert, glowFrag } from './shaders.js';
import { Scramble, splitLetters } from './text.js';

const gsap = window.gsap;
const BG = new THREE.Color('#0B0C0D');
const BG2 = new THREE.Color('#17191B');
const INK = new THREE.Color('#E5E4DF');
const ACCENT = new THREE.Color('#FF4D19');
const FOV = 32;
const BORDER = 1.5;
const CHAMFER = 26;
const FRAME = 20;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
const pad2 = (n) => String(n).padStart(2, '0');
const pad3 = (n) => String(n).padStart(3, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const freshProps = () => ({ x: 0, y: 0, w: 100, h: 100, z: 0, rx: 0, ry: 0, rz: 0, op: 0, ch: 0, mark: 0, handle: 0, motion: 1, pv: 0, cap: 0 });

// A caption: small square, then mono text.
function caption(text, className) {
  const node = el('div', `cap ${className || ''}`);
  const span = el('span', null, text);
  node.append(el('i', 'cap-dot'), span);
  node.scramble = new Scramble(span, text);
  return node;
}

// Splits a heading into words that rise out of a clipped line.
function splitWords(node, text) {
  node.setAttribute('aria-label', text);
  return text.split(' ').map((word) => {
    const outer = el('span', 'w');
    const inner = el('span', null, word);
    outer.setAttribute('aria-hidden', 'true');
    outer.append(inner);
    node.append(outer, ' ');
    return inner;
  });
}

export function startStage({ viewer, gallery, progress, loaded }) {
  const back = document.getElementById('back');
  const front = document.getElementById('front');
  const holder = document.getElementById('gl');

  // WebGL
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  holder.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 10, 20000);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const textureLoader = new THREE.TextureLoader();
  const blank = new THREE.DataTexture(new Uint8Array([23, 25, 27, 255]), 1, 1);
  blank.needsUpdate = true;
  let W = innerWidth;
  let H = innerHeight;
  let rem = 10;

  const textureCache = new Map();
  function loadTexture(url, mip) {
    if (textureCache.has(url)) return textureCache.get(url);
    const job = new Promise((resolve) => {
      textureLoader.load(
        url,
        (tex) => {
          tex.generateMipmaps = mip;
          tex.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = mip ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
    textureCache.set(url, job);
    return job;
  }

  // Plates
  const plates = [];
  class Plate {
    constructor(key, { still = null, stillB = null, video = false, size, zoom = -1, label = '' }) {
      this.key = key;
      this.still = still;
      this.stillB = stillB;
      this.isVideo = video;
      this.zoom = zoom;
      this.size = size || stills[still];
      this.ar = this.size[0] / this.size[1];
      this.tp = freshProps();
      this.split = 0.5;
      this.parent = null;
      this.crop = null;
      this.slot = null;
      this.spot = null;
      this.material = new THREE.ShaderMaterial({
        vertexShader: plateVert,
        fragmentShader: plateFrag,
        uniforms: {
          uTex: { value: blank },
          uTexB: { value: blank },
          uDepth: { value: blank },
          uLoaded: { value: 0 },
          uHasB: { value: 0 },
          uHasDepth: { value: 0 },
          uSplit: { value: 0.5 },
          uHandle: { value: 0 },
          uOpacity: { value: 0 },
          uCh: { value: 0 },
          uMark: { value: 0 },
          uFog: { value: 0 },
          uSheen: { value: 0 },
          uLight: { value: 0 },
          uSize: { value: new THREE.Vector2(1, 1) },
          uOuter: { value: new THREE.Vector2(1, 1) },
          uImg: { value: new THREE.Vector2(this.size[0], this.size[1]) },
          uPar: { value: new THREE.Vector2() },
          uLightPos: { value: new THREE.Vector2(0.5, 0.5) },
          uBg: { value: BG },
          uBg2: { value: BG2 },
          uInk: { value: INK },
          uAccent: { value: ACCENT },
        },
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      this.u = this.material.uniforms;
      this.mesh = new THREE.Mesh(geometry, this.material);
      this.mesh.frustumCulled = false;
      this.mesh.userData.plate = this;
      this.pivot = new THREE.Group();
      this.pivot.add(this.mesh);
      this.pivot.visible = false;
      scene.add(this.pivot);
      this.index = plates.length;
      this.labelEl = null;
      if (label) {
        this.labelEl = caption(label, 'plabel');
        front.append(this.labelEl);
      }
      plates.push(this);
    }
    async load() {
      if (this.isVideo) {
        const poster = await loadTexture(reload.poster, true);
        if (poster) this.u.uTex.value = poster;
        this.u.uLoaded.value = 1;
        return;
      }
      const jobs = [loadTexture(imagePath(this.still, 1920), true), loadTexture(depthPath(this.still), false)];
      if (this.stillB) jobs.push(loadTexture(imagePath(this.stillB, 1920), true));
      const [tex, depth, texB] = await Promise.all(jobs);
      if (tex) this.u.uTex.value = tex;
      if (depth) {
        this.u.uDepth.value = depth;
        this.u.uHasDepth.value = 1;
      }
      if (texB) {
        this.u.uTexB.value = texB;
        this.u.uHasB.value = 1;
      }
      this.u.uLoaded.value = 1;
    }
    rect() {
      const t = this.tp;
      return { left: W / 2 + t.x - t.w / 2, top: H / 2 - t.y - t.h / 2, width: t.w, height: t.h };
    }
  }

  // What is on stage, in order, read from config
  const zoomIndex = (id) => gallery.findIndex((g) => g.id === id);
  const scenes = [];
  projects.forEach((p, pi) => {
    const number = pi + 1;
    const all = [...p.lead, ...p.details];
    const mains = all.filter((id) => !crops[id]).map((id) => new Plate(`${p.id}/${id}`, { still: id, zoom: zoomIndex(id) }));
    let n = 0;
    const details = all
      .filter((id) => crops[id])
      .map((id) => {
        const plate = new Plate(`${p.id}/${id}`, { still: id, zoom: zoomIndex(id), label: `Detail ${pad2(++n)}` });
        plate.crop = crops[id].box;
        plate.parent = mains.find((m) => m.still === crops[id].of) || mains[0];
        return plate;
      });
    const lead = { type: 'lead', project: p, number, plates: mains, details, layout: details.length ? 'column' : 'rotated' };
    scenes.push(lead);
    if (details.length) {
      details.forEach((plate, k) => scenes.push({ type: 'focus', project: p, number, plate, k, count: details.length, lead }));
    } else {
      mains.slice(1).forEach((plate, k) => scenes.push({ type: 'swap', project: p, number, plate, k, lead }));
    }
    if (p.compare) {
      scenes.push({
        type: 'compare', project: p, number, label: p.compare.label, aName: p.compare.aName, bName: p.compare.bName,
        plate: new Plate(`${p.id}/compare`, { still: p.compare.a, stillB: p.compare.b, zoom: zoomIndex(p.compare.a) }),
      });
    }
    // Clay and wireframe stay off the stage until their files are set in config.js.
    if (p.clay) {
      scenes.push({
        type: 'compare', project: p, number, label: 'Clay to finished', aName: 'Finished', bName: 'Clay',
        plate: new Plate(`${p.id}/clay`, { still: p.clay.finished, stillB: p.clay.clay, zoom: zoomIndex(p.clay.finished) }),
      });
    }
    if (p.wireframe) {
      scenes.push({
        type: 'single', project: p, number, label: 'Wireframe',
        plate: new Plate(`${p.id}/wire`, { still: p.wireframe, zoom: zoomIndex(p.wireframe) }),
      });
    }
  });
  const videoPlate = new Plate('reload', { video: true, size: reload.size });
  scenes.push({ type: 'video', number: projects.length + 1, plate: videoPlate });
  // Three plates come back for the last screen.
  const lastProject = projects[projects.length - 1];
  const picks = [
    projects[0].lead.find((id) => !crops[id]),
    lastProject.lead.filter((id) => !crops[id])[1] || lastProject.lead[0],
    lastProject.compare ? lastProject.compare.a : projects[0].lead[0],
  ];
  const endPlates = picks.map((id, k) => new Plate(`end/${k}`, { still: id, zoom: zoomIndex(id) }));
  scenes.push({ type: 'contact', number: projects.length + 2, plates: endPlates });
  const heroPlate = plates.find((p) => p.still === site.hero) || plates[0];
  const sectionCount = projects.length + 2;

  // Video
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'none';
  video.src = innerWidth * Math.min(devicePixelRatio, 2) > 1300 ? reload.large : reload.small;
  let videoWanted = true;
  video.addEventListener('playing', () => {
    if (videoPlate.videoTex) return;
    const tex = new THREE.VideoTexture(video);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    videoPlate.videoTex = tex;
    videoPlate.u.uTex.value = tex;
  });

  // Atmosphere: pointer glow and dust, drawn before the plates so they never cross the work
  const additive = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
  const glow = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: glowVert,
      fragmentShader: glowFrag,
      uniforms: { uPointer: { value: new THREE.Vector2(0.5, 0.5) }, uAspect: { value: 1 }, uTime: { value: 0 }, uAmount: { value: 0 } },
      ...additive,
    })
  );
  glow.frustumCulled = false;
  glow.renderOrder = 0;
  scene.add(glow);

  const DUST = 420;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST * 3);
  const dustSeed = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST * 3; i++) {
    dustPos[i] = Math.random() - 0.5;
    dustSeed[i] = Math.random();
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('seed', new THREE.BufferAttribute(dustSeed, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.ShaderMaterial({
      vertexShader: dustVert,
      fragmentShader: dustFrag,
      uniforms: { uTime: { value: 0 }, uScroll: { value: 0 }, uBox: { value: new THREE.Vector3(1, 1, 0.5) }, uPx: { value: 1 } },
      ...additive,
    })
  );
  dust.frustumCulled = false;
  dust.renderOrder = 1;
  scene.add(dust);

  // Type behind the plates
  const wordmark = el('canvas', 'wordmark');
  const heroWords = el('div', 'hw-block');
  const words = site.role.split(' ').map((word, i) => {
    const node = el('div', 'hw');
    node.append(el('span', 'hw-sub', `${pad2(i + 1)}${(word.match(/[a-z]/i) || [''])[0].toUpperCase()}`), document.createTextNode(word), el('span', 'hw-dot', '.'));
    heroWords.append(node);
    return node;
  });
  heroWords.setAttribute('aria-label', site.role);
  const giant = el('div', 'giant');
  const giantIn = el('span', null, 'Contact');
  giant.append(giantIn);
  const giantLetters = splitLetters(giantIn);
  back.append(wordmark, heroWords, giant);

  // Interface in front
  const frameEl = el('div', 'f-frame');
  const bar = el('div', 'f-bar');
  const logo = el('a', 'f-logo', site.name);
  logo.href = '#top';
  const prog = el('i', 'f-prog');
  const nav = el('nav', 'f-nav');
  nav.setAttribute('aria-label', 'Sections');
  const tab = el('a', 'f-tab');
  tab.href = '#contact';
  const tabText = el('span', null, 'Contact');
  tab.append(tabText);
  bar.append(prog, logo, nav, tab);
  const barLine = el('i', 'ln f-barline');
  const railLine = el('i', 'ln f-railline');
  const symbol = el('div', 'f-symbol');
  symbol.append(el('i'), el('i'), el('i'));
  const count = caption('00', 'f-count');
  const hint = el('div', 'f-hint');
  const hintCap = caption('', '');
  const videoBtn = el('button', 'f-video', 'Pause');
  videoBtn.type = 'button';
  hint.append(hintCap, videoBtn);
  const heroIndex = el('div', 'f-index');
  const scrollCue = el('div', 'f-scroll');
  const scrollText = el('span', null, 'Scroll');
  scrollCue.append(scrollText, el('i', 'f-arrow'));
  const boot = el('div', 'f-boot');
  const bootPct = el('span', null, 'Loading - 000%');
  const bootFile = el('span');
  boot.append(bootPct, el('i'), bootFile);
  const contact = el('div', 'f-contact');
  const footer = el('footer', 'footer');
  const cursor = el('div', 'cursor');
  const cursorLabel = el('span', 'cursor-label');
  cursor.append(el('i', 'cursor-ring'), el('i', 'cursor-dot'), cursorLabel);
  front.append(frameEl, bar, barLine, railLine, symbol, count, hint, heroIndex, scrollCue, boot, contact, footer, cursor);

  const scr = {
    tab: new Scramble(tabText, 'Contact'),
    scroll: new Scramble(scrollText, 'Scroll'),
  };
  scr.tab.out.textContent = 'Contact';
  tab.addEventListener('pointerenter', () => scr.tab.flick());

  // Nav in the bar, the same list as an index on the opening screen.
  const navLinks = [];
  const indexRows = [];
  const entries = [...projects.map((p) => [p.id, p.title]), ['reload', reload.title]];
  entries.forEach(([id, title], i) => {
    const a = el('a');
    a.href = `#${id}`;
    const span = el('span', null, title);
    a.append(span);
    const s = new Scramble(span, title);
    a.addEventListener('pointerenter', () => s.flick());
    nav.append(a);
    navLinks.push({ id, a, scramble: s });

    const row = el('a', 'f-index-row');
    row.href = `#${id}`;
    const num = el('span', 'cap-num', pad2(i + 1));
    const name = el('span', null, title);
    row.append(num, name);
    const rs = new Scramble(name, title);
    row.addEventListener('pointerenter', () => rs.flick());
    heroIndex.append(row);
    indexRows.push(rs);
  });

  // One text panel per project.
  const panels = {};
  for (const [pi, p] of projects.entries()) {
    const sc = scenes.find((s) => s.type === 'lead' && s.project === p);
    const node = el('section', `panel panel-${sc.layout}`);
    node.setAttribute('aria-label', p.title);
    const lineV = el('i', 'ln ln-v');
    const lineH = el('i', 'ln ln-h');
    const [triName, triValue, triNote] = p.specs[0];
    const data = { node, lineV, lineH, shown: false, focus: false, layout: sc.layout, words: [], fades: [], caps: [] };
    if (sc.layout === 'column') {
      const head = el('div', 'hl');
      const cap = caption(pad3(pi + 1), 'hl-cap');
      const h = el('h2', 'h1');
      h.append(el('span', 'spacer'));
      data.words = splitWords(h, `${p.title}. ${triValue} ${triName.toLowerCase()} ${triNote || ''}`.trim() + '.');
      head.append(cap, h);
      const body = el('div', 'bd');
      for (const [name, value] of p.specs.slice(1)) {
        const item = el('div', 'bd-item');
        const c = caption(name, '');
        item.append(c, el('p', 'body1', value));
        body.append(item);
        data.caps.push(c);
        data.fades.push(item);
      }
      data.caps.push(cap);
      data.textBits = [head, body];
      node.append(lineV, lineH, head, body);
    } else {
      // Giant rotated title, with the rest of the name and the numbers in a side panel.
      const [first, ...rest] = p.title.split(' ');
      const rot = el('div', 'rot');
      const rotIn = el('span', null, first);
      rot.append(rotIn);
      back.append(rot);
      data.rot = rot;
      data.rotLetters = splitLetters(rotIn);
      const spec = el('div', 'spec');
      const cap = caption(rest.join(' ') || p.title, 'spec-cap');
      const rows = el('dl', 'spec-rows');
      for (const [name, value, note] of p.specs) {
        const row = el('div', 'spec-row');
        const dd = el('dd', null, value);
        if (note) dd.append(el('small', null, note));
        row.append(el('dt', null, name), dd);
        rows.append(row);
        data.fades.push(row);
      }
      spec.append(cap, rows, el('i', 'spec-ruler'));
      data.caps.push(cap);
      data.spec = spec;
      data.textBits = [spec];
      node.append(lineV, lineH, spec);
    }
    front.insertBefore(node, cursor);
    panels[p.id] = data;
  }

  // Contact block.
  const contactCap = caption('Discord', 'contact-cap');
  const contactRow = el('div', 'contact-row');
  const handle = el('div', 'h1 contact-handle', site.contact.discord || '');
  const copyBtn = el('button', 'btn');
  copyBtn.type = 'button';
  const copyText = el('span', null, 'Copy handle');
  copyBtn.append(el('i', 'btn-dot'), copyText);
  const copyScr = new Scramble(copyText, 'Copy handle');
  copyScr.out.textContent = 'Copy handle';
  copyBtn.addEventListener('pointerenter', () => copyScr.flick());
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(site.contact.discord);
      copyScr.show({ text: 'Copied' });
    } catch (e) {
      copyScr.show({ text: 'Copy failed' });
    }
    setTimeout(() => copyScr.show({ text: 'Copy handle' }), 1800);
  });
  contactRow.append(handle, copyBtn);
  contact.append(el('i', 'ln contact-line'), contactCap, contactRow);
  if (site.contact.artstation) {
    const link = el('a', 'btn');
    link.href = site.contact.artstation;
    link.target = '_blank';
    link.rel = 'noopener';
    link.append(el('i', 'btn-dot'), el('span', null, 'ArtStation'));
    contactRow.append(link);
  }

  // Footer: columns, then the wordmark as large as the screen allows.
  const footCols = el('div', 'footer-cols');
  const colA = el('div', 'footer-col');
  colA.append(el('p', 'footer-note', `// ${site.role}`), el('p', 'footer-note', `${projects.length} pieces, 1 reload`));
  const colB = el('div', 'footer-col');
  [['top', 'Top'], ...entries].forEach(([id, title]) => {
    const a = el('a', 'footer-link');
    a.href = `#${id}`;
    a.append(el('span', null, title));
    colB.append(a);
  });
  const colC = el('div', 'footer-col');
  colC.append(el('p', 'footer-dim', 'Discord'), el('p', null, site.contact.discord || ''));
  const colD = el('div', 'footer-col');
  const topBtn = el('a', 'btn');
  topBtn.href = '#top';
  topBtn.append(el('i', 'btn-dot'), el('span', null, 'Back to top'));
  colD.append(topBtn);
  footCols.append(colA, colB, colC, colD);
  const footWord = el('div', 'footer-word', site.name);
  const footRow = el('div', 'footer-row');
  footRow.append(el('span', null, site.role), el('span', null, `© ${new Date().getFullYear()} ${site.name}`));
  footer.append(footCols, footWord, footRow);

  // Layout and the scroll timeline
  let tl = null;
  let total = 0;
  let sections = [];
  let anchors = {};
  let videoWindow = [Infinity, Infinity];
  let heroEnd = 1;
  let footerFrom = Infinity;
  let wordBox = {};
  const intro = { pattern: 0, turn: 0, grow: 0, place: 0, done: false, started: false };

  function layoutWordmark() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const family = getComputedStyle(document.documentElement).getPropertyValue('--sans');
    const measure = document.createElement('canvas').getContext('2d');
    let size = H * 0.62;
    measure.font = `700 ${size}px ${family}`;
    let m = measure.measureText(site.name);
    const maxW = W * 0.6;
    if (m.actualBoundingBoxLeft + m.actualBoundingBoxRight > maxW) {
      size *= maxW / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
      measure.font = `700 ${size}px ${family}`;
      m = measure.measureText(site.name);
    }
    const width = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
    const height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    wordBox = { width, height, size, family, ascent: m.actualBoundingBoxAscent, bearing: m.actualBoundingBoxLeft, dpr };
    wordmark.width = Math.ceil(width * dpr);
    wordmark.height = Math.ceil(height * dpr);
    wordmark.style.cssText = `left:${Math.round((W - width) / 2)}px;top:${Math.round((H - height) / 2)}px;width:${width}px;height:${height}px`;
    const mask = document.createElement('canvas');
    mask.width = width;
    mask.height = height;
    const mc = mask.getContext('2d', { willReadFrequently: true });
    mc.font = `700 ${size}px ${family}`;
    mc.fillStyle = '#fff';
    mc.fillText(site.name, wordBox.bearing, wordBox.ascent);
    wordBox.mask = mc.getImageData(0, 0, width, height).data;
    drawWordmark(intro.pattern);
  }

  const cellHash = (i, j, k) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  // The wordmark resolves out of a grid of pills, the way a display boots.
  function drawWordmark(k) {
    const { width, height, size, family, ascent, bearing, dpr, mask } = wordBox;
    if (!mask) return;
    const ctx = wordmark.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#E5E4DF';
    if (k >= 1) {
      ctx.font = `700 ${size}px ${family}`;
      ctx.fillText(site.name, bearing, ascent);
      return;
    }
    if (k <= 0) return;
    const cell = Math.max(6, size / 30);
    const frame = Math.floor(performance.now() / 55);
    const cols = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    const q = clamp((k - 0.45) / 0.55, 0, 1);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const cx = Math.min(width - 1, Math.floor((i + 0.5) * cell));
        const cy = Math.min(height - 1, Math.floor((j + 0.5) * cell));
        const inside = mask[(cy * width + cx) * 4 + 3] > 110;
        const fixed = cellHash(i, j, 1);
        const flick = cellHash(i, j, frame);
        let on;
        if (k < 0.45) on = flick < 0.06 + 0.5 * (k / 0.45) * (inside ? 1 : 0.35);
        else on = inside ? fixed < q * 1.25 || flick < 0.55 : flick < 0.25 * (1 - q) * (1 - q);
        if (!on) continue;
        const grow = inside ? q : 0;
        const w = cell * lerp(0.42, 1.04, grow);
        const h = cell * lerp(fixed > 0.5 ? 1.7 : 0.42, 1.04, grow);
        const r = Math.min(w, h) * 0.5 * (1 - grow);
        ctx.beginPath();
        ctx.roundRect((i + 0.5) * cell - w / 2, (j + 0.5) * cell - h / 2, w, h, r);
        ctx.fill();
      }
    }
  }

  function build() {
    W = innerWidth;
    H = innerHeight;
    rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    const dist = H / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    camera.aspect = W / H;
    camera.position.set(0, 0, dist);
    camera.near = dist * 0.05;
    camera.far = dist * 8;
    camera.updateProjectionMatrix();
    glow.material.uniforms.uAspect.value = W / H;
    dust.scale.set(W * 2.4, H * 2.2, H * 1.6);
    dust.material.uniforms.uPx.value = dpr;

    if (tl) tl.kill();
    tl = gsap.timeline({ paused: true });
    for (const p of plates) {
      Object.assign(p.tp, freshProps());
      p.slot = null;
    }
    sections = [];
    anchors = { top: 0 };

    const U = H;
    const BAR = 5.5 * rem;
    const RAIL = 7.3 * rem;
    const x0 = FRAME + RAIL;
    const x1 = W - FRAME;
    const y0 = FRAME + BAR;
    const y1 = H - FRAME;
    const boxW = x1 - x0;
    const boxH = y1 - y0;
    const offY = (s) => (H * 0.5 + s.h * 0.75) * 1.2;
    const farZ = -0.57 * H;

    // Slots are given from the top left of the screen, like CSS.
    const S = (left, top, w, h, rz = 0) => ({ x: left + w / 2 - W / 2, y: H / 2 - top - h / 2, w, h, rz });
    const fitIn = (ar, maxW, maxH) => {
      let h = maxH;
      let w = h * ar;
      if (w > maxW) {
        w = maxW;
        h = w / ar;
      }
      return [w, h];
    };
    const centered = (ar, left, top, w, h, rz = 0) => {
      const [pw, ph] = fitIn(ar, w, h);
      return S(left + (w - pw) / 2, top + (h - ph) / 2, pw, ph, rz);
    };
    const rectOf = (s) => ({ x: s.x, y: s.y, w: s.w, h: s.h, rz: s.rz || 0 });

    const moveTo = (p, s, t, d, ease = 'power3.inOut') => {
      tl.to(p.tp, { ...rectOf(s), duration: d, ease }, t);
      p.slot = s;
    };
    const bump = (p, t, d, dz, ry) => {
      tl.to(p.tp, { z: dz, ry, ch: 1, duration: d / 2, ease: 'sine.inOut' }, t);
      tl.to(p.tp, { z: 0, ry: 0, ch: 0, duration: d / 2, ease: 'sine.inOut' }, t + d / 2);
    };
    const settle = (p, t, d) => tl.to(p.tp, { motion: 1, cap: 1, duration: d, ease: 'none' }, t);
    const enterUp = (p, s, t, d) => {
      Object.assign(p.tp, rectOf(s), { y: -offY(s), z: farZ, rx: 0.314, rz: (s.rz || 0) + 0.126, motion: 0 });
      tl.set(p.tp, { op: 1 }, t);
      tl.to(p.tp, { y: s.y, z: 0, rx: 0, rz: s.rz || 0, duration: d, ease: 'power2.out' }, t);
      settle(p, t + d * 0.7, d * 0.3);
      p.slot = s;
    };
    const exitUp = (p, t, d) => {
      tl.to(p.tp, { motion: 0, cap: 0, handle: 0, duration: d * 0.2, ease: 'none' }, t);
      tl.to(p.tp, { y: offY(p.slot), z: farZ, rx: -0.314, rz: (p.slot.rz || 0) - 0.126, duration: d, ease: 'power2.in' }, t);
      tl.set(p.tp, { op: 0 }, t + d);
    };
    const partOut = (p, dir, t, d) => {
      tl.to(p.tp, { motion: 0, cap: 0, handle: 0, duration: d * 0.2, ease: 'none' }, t);
      tl.to(p.tp, { x: p.slot.x + dir * (W * 0.5 + p.slot.w * 0.9), ry: -dir * 0.75, z: -0.2 * H, duration: d, ease: 'power2.in' }, t);
      tl.set(p.tp, { op: 0 }, t + d);
    };
    const arrive = (p, s, t, d) => {
      Object.assign(p.tp, rectOf(s), { y: s.y - H * 0.22, z: -1.25 * H, ry: 1.25, motion: 0 });
      tl.set(p.tp, { op: 1 }, t);
      tl.to(p.tp, { y: s.y, z: 0, ry: 0, duration: d, ease: 'power2.out' }, t);
      settle(p, t + d * 0.7, d * 0.3);
      p.slot = s;
    };
    const slideIn = (p, s, t, d) => {
      Object.assign(p.tp, rectOf(s), { x: s.x + W * 0.5 + s.w * 0.9, ry: -0.75, z: -0.2 * H, motion: 0 });
      tl.set(p.tp, { op: 1 }, t);
      tl.to(p.tp, { x: s.x, ry: 0, z: 0, duration: d, ease: 'power2.out' }, t);
      settle(p, t + d * 0.7, d * 0.3);
      p.slot = s;
    };
    const section = (from, data) => sections.push({ from, ...data });

    // Opening: the hero plate whole, at the right, with the words behind it.
    layoutWordmark();
    const heroH = boxH - 7 * rem;
    const heroW = heroH * heroPlate.ar;
    const heroSlot = S(x1 - 5.4 * rem - heroW, y0 + 3.5 * rem, heroW, heroH);
    Object.assign(heroPlate.tp, rectOf(heroSlot), { op: 1 });
    heroPlate.slot = heroSlot;
    heroWords.style.left = `${x0 + 6 * rem}px`;
    heroWords.style.bottom = `${FRAME + 3.5 * rem}px`;
    scrollCue.style.left = `${Math.max(x0 + 6 * rem, W / 2 + heroSlot.x - heroSlot.w / 2 - 14 * rem)}px`;
    section(0, { id: 'top', number: 0, hero: true, hint: '' });
    heroEnd = U * 0.3;

    let T = 0;
    let live = [heroPlate];

    scenes.forEach((sc, i) => {
      const prev = scenes[i - 1];
      const pid = sc.project ? sc.project.id : null;

      if (sc.type === 'lead') {
        const panel = panels[pid];
        const mains = sc.plates;
        let slots;
        if (sc.layout === 'column') {
          // Text and cards on the left, the main plate standing in a column on the right.
          const vline = x0 + boxW * 0.635;
          const hline = y0 + boxH * 0.193;
          const colW = x1 - vline;
          slots = mains.map((p) => centered(p.ar, vline + 3 * rem, y0 + 4 * rem, colW - 6 * rem, boxH - 8 * rem));
          const a = H * 0.21;
          const b = Math.min(H * 0.34, (vline - x0) * 0.4);
          const c = H * 0.25;
          const spots = [
            S(vline - 4.5 * rem - b, y1 - 6 * rem - b, b, b, -0.09),
            S(x0 + (vline - x0) * 0.33, hline + (y1 - hline) * 0.21 - c / 2, c, c, 0.05),
            S(x0 + 4 * rem, hline + 6 * rem, a, a, 0.03),
          ];
          sc.details.forEach((p, k) => (p.spot = spots[k % spots.length]));
          const side = vline - x0;
          const f = Math.min(boxH - 8 * rem, side - 10 * rem);
          sc.focusSlot = S(x0 + (side - f) / 2, y0 + (boxH - f) / 2, f, f);
          panel.node.style.setProperty('--vline', `${vline}px`);
          panel.node.style.setProperty('--hline', `${hline}px`);
        } else {
          // A giant rotated title on the left, one plate large in the middle, the rest in a side column.
          const vline = x0 + boxW * 0.723;
          const hsplit = y0 + boxH * 0.567;
          panel.rot.style.fontSize = '100px';
          const len = panel.rot.firstChild.getBoundingClientRect().height || 1;
          const size = ((boxH * 0.72) / len) * 100;
          panel.rot.style.fontSize = `${size}px`;
          panel.rot.style.left = `${x0 + 4 * rem}px`;
          panel.rot.style.top = `${y0 + boxH * 0.14}px`;
          const thick = size * 0.78;
          const left = x0 + 4 * rem + thick + 3 * rem;
          sc.centerBox = [left, y0 + 4 * rem, vline - left - 4 * rem, boxH - 8 * rem];
          sc.sideBox = [vline + 2.5 * rem, hsplit + 2.5 * rem, x1 - vline - 5 * rem, y1 - hsplit - 8.5 * rem];
          slots = mains.map((p, k) => (k === 0 ? centered(p.ar, ...sc.centerBox) : centered(p.ar, ...sc.sideBox)));
          panel.node.style.setProperty('--vline', `${vline}px`);
          panel.node.style.setProperty('--hline', `${hsplit}px`);
        }
        const staying = mains.filter((p) => live.includes(p));
        const incoming = mains.filter((p) => !live.includes(p));
        const leaving = live.filter((p) => !mains.includes(p));
        const d = U;
        staying.forEach((p) => {
          moveTo(p, slots[mains.indexOf(p)], T, d, 'sine.inOut');
          tl.to(p.tp, { ry: -0.52, ch: 1, duration: d / 2, ease: 'sine.inOut' }, T);
          tl.to(p.tp, { ry: 0, ch: 0, duration: d / 2, ease: 'sine.inOut' }, T + d / 2);
        });
        leaving.forEach((p, k) => exitUp(p, T + k * 0.07 * U, d * 0.85));
        const wait = leaving.length ? 0.3 * U : 0;
        incoming.forEach((p, k) => enterUp(p, slots[mains.indexOf(p)], T + wait + k * 0.14 * U, d * 0.85));
        let end = T + (incoming.length ? wait + (incoming.length - 1) * 0.14 * U + d * 0.85 : d);
        section(T + 0.5 * U, { id: pid, number: sc.number, panel: pid, hint: 'Click a plate to zoom' });
        // Close-ups peel out of the main plate, from the exact place they were cut.
        sc.details.forEach((p, k) => {
          const P = p.parent.slot;
          const [l, t, r, b] = p.crop;
          p.source = { x: P.x + ((l + r) / 2 - 0.5) * P.w, y: P.y - ((t + b) / 2 - 0.5) * P.h, w: (r - l) * P.w, h: (b - t) * P.h, rz: 0 };
          const t0 = end + k * 0.14 * U;
          const dd = 0.6 * U;
          Object.assign(p.tp, rectOf(p.source), { pv: 1, mark: 1 });
          tl.set(p.tp, { op: 1 }, t0);
          tl.to(p.tp, { ...rectOf(p.spot), pv: 0, duration: dd, ease: 'power3.inOut' }, t0);
          tl.to(p.tp, { z: 0.14 * H, ry: 0.4, duration: dd / 2, ease: 'sine.inOut' }, t0);
          tl.to(p.tp, { z: 0, ry: 0, mark: 0, duration: dd / 2, ease: 'sine.inOut' }, t0 + dd / 2);
          tl.to(p.tp, { cap: 1, duration: 0.1 * U, ease: 'none' }, t0 + dd);
          p.slot = p.spot;
        });
        if (sc.details.length) end += (sc.details.length - 1) * 0.14 * U + 0.6 * U;
        anchors[pid] = end;
        live = [...mains, ...sc.details];
        T = end + 0.35 * U;
      }

      if (sc.type === 'focus') {
        // One close-up at a time takes the big spot. The others sit back inside the main plate.
        const p = sc.plate;
        const d = 0.6 * U;
        const goHome = (q, t0) => {
          tl.to(q.tp, { cap: 0, duration: 0.05 * U, ease: 'none' }, t0);
          tl.to(q.tp, { ...rectOf(q.source), pv: 1, duration: d, ease: 'power3.inOut' }, t0);
          tl.to(q.tp, { z: -0.08 * H, ry: 0.35, mark: 1, duration: d / 2, ease: 'sine.inOut' }, t0);
          tl.to(q.tp, { z: 0, ry: 0, duration: d / 2, ease: 'sine.inOut' }, t0 + d / 2);
          tl.set(q.tp, { op: 0 }, t0 + d);
          q.slot = q.source;
        };
        if (sc.k === 0) {
          sc.lead.details.filter((q) => q !== p).forEach((q, j) => goHome(q, T + j * 0.06 * U));
          tl.to(p.tp, { cap: 0, duration: 0.05 * U, ease: 'none' }, T);
        } else {
          tl.set(p.tp, { op: 1 }, T);
        }
        tl.to(p.tp, { ...rectOf(sc.lead.focusSlot), pv: 0, duration: d, ease: 'power3.inOut' }, T);
        tl.to(p.tp, { z: 0.16 * H, ry: -0.35, duration: d / 2, ease: 'sine.inOut' }, T);
        tl.to(p.tp, { z: 0, ry: 0, mark: 0, duration: d / 2, ease: 'sine.inOut' }, T + d / 2);
        p.slot = sc.lead.focusSlot;
        section(T + 0.15 * U, { id: pid, number: sc.number, panel: pid, focus: true, hint: `Detail ${pad2(sc.k + 1)} / ${pad2(sc.count)}` });
        const holdEnd = T + d + 0.3 * U;
        if (sc.k < sc.count - 1) {
          goHome(p, holdEnd);
          T = holdEnd;
        } else {
          live = [...sc.lead.plates, p];
          T = holdEnd + 0.1 * U;
        }
      }

      if (sc.type === 'swap') {
        // The side plate and the centre plate trade places.
        const p = sc.plate;
        const center = sc.lead.plates.find((m) => m.slot && m !== p && m.inCenter !== false) || sc.lead.plates[0];
        const d = 0.75 * U;
        moveTo(p, centered(p.ar, ...sc.lead.centerBox), T, d);
        bump(p, T, d, 0.18 * H, -0.35);
        moveTo(center, centered(center.ar, ...sc.lead.sideBox), T, d);
        bump(center, T, d, -0.12 * H, 0.35);
        center.inCenter = false;
        section(T + 0.3 * U, { id: pid, number: sc.number, panel: pid, hint: 'Click a plate to zoom' });
        T += d + 0.4 * U;
      }

      if (sc.type === 'compare' || sc.type === 'single') {
        const s = centered(sc.plate.ar, x0 + 4 * rem, y0 + 3.5 * rem, boxW - 8 * rem, boxH - 9 * rem);
        const d = 0.85 * U;
        if (prev.type === 'compare' || prev.type === 'single') {
          live.forEach((p) => partOut(p, -1, T, d * 0.8));
          slideIn(sc.plate, s, T + 0.15 * U, d);
        } else {
          const mid = live.reduce((a, p) => a + p.slot.x, 0) / live.length;
          live.forEach((p) => partOut(p, p.slot.x <= mid && live.length > 1 ? -1 : 1, T, d * 0.8));
          arrive(sc.plate, s, T + 0.25 * U, d);
        }
        const end = T + 0.25 * U + d;
        if (sc.type === 'compare') tl.to(sc.plate.tp, { handle: 1, duration: 0.15 * U, ease: 'none' }, end - 0.1 * U);
        section(T + 0.45 * U, {
          id: pid, number: sc.number,
          hint: sc.type === 'compare' ? `${sc.label} ${sc.aName} / ${sc.bName}. Drag` : sc.label,
        });
        live = [sc.plate];
        T = end + 0.55 * U;
      }

      if (sc.type === 'video') {
        const p = sc.plate;
        const s = centered(p.ar, x0 + 4 * rem, y0 + 3.5 * rem, boxW - 8 * rem, boxH - 9 * rem);
        const d = U;
        let mid;
        if (live.length === 1) {
          // The plate turns over. Its other side is the video.
          const a = live[0];
          Object.assign(p.tp, rectOf(a.slot), { ry: Math.PI, motion: 0 });
          tl.set(p.tp, { op: 1 }, T);
          tl.to(a.tp, { handle: 0, motion: 0, cap: 0, duration: 0.1 * U, ease: 'none' }, T);
          for (const q of [a, p]) {
            tl.to(q.tp, { ...rectOf(s), duration: d, ease: 'power3.inOut' }, T);
            tl.to(q.tp, { rx: -0.3, rz: -0.05, duration: d / 2, ease: 'power3.inOut' }, T);
            tl.to(q.tp, { rx: 0, rz: 0, duration: d / 2, ease: 'power3.inOut' }, T + d / 2);
          }
          tl.to(a.tp, { ry: -Math.PI, duration: d, ease: 'power3.inOut' }, T);
          tl.to(p.tp, { ry: 0, duration: d, ease: 'power3.inOut' }, T);
          tl.set(a.tp, { op: 0 }, T + d);
          settle(p, T + d, 0.2 * U);
          p.slot = s;
          mid = T + d / 2;
        } else {
          live.forEach((q, k) => exitUp(q, T + k * 0.07 * U, d * 0.85));
          enterUp(p, s, T + 0.3 * U, d * 0.85);
          mid = T + 0.6 * U;
        }
        section(mid, { id: 'reload', number: sc.number, hint: reload.note, video: true });
        const end = T + d + (live.length === 1 ? 0 : 0.15 * U);
        anchors.reload = end;
        live = [p];
        T = end + 0.7 * U;
        videoWindow = [mid, T + 0.5 * U];
      }

      if (sc.type === 'contact') {
        const d = U;
        live.forEach((q, k) => exitUp(q, T + k * 0.07 * U, d * 0.85));
        // Three plates float in front of the giant word.
        const wordBottom = y0 + boxH * 0.4;
        const boxes = sc.plates.map((p) => {
          if (p.ar > 1.2) return centered(p.ar, x0 + boxW * 0.47, y0 + boxH * 0.66, boxW * 0.27, boxH * 0.27, -0.1);
          if (p.ar < 0.85) return centered(p.ar, x0 + boxW * 0.66, y0 + boxH * 0.24, boxW * 0.17, boxH * 0.5, 0.04);
          return centered(p.ar, x0 + boxW * 0.31, y0 + boxH * 0.19, boxW * 0.3, boxH * 0.5, -0.07);
        });
        sc.plates.forEach((p, k) => arrive(p, boxes[k], T + (0.35 + k * 0.12) * U, 0.8 * U));
        contact.style.setProperty('--line', `${wordBottom}px`);
        section(T + 0.5 * U, { id: 'contact', number: sc.number, contact: true, hint: 'Click a plate to zoom' });
        anchors.contact = T + 1.3 * U;
        T += 1.6 * U;
        // The footer rises over everything at the very end.
        sc.plates.forEach((p, k) => exitUp(p, T + k * 0.05 * U, 0.8 * U));
        footerFrom = T;
        T += U;
        live = [];
      }
    });

    total = T;
    document.body.style.height = `${total + H}px`;
    activeSection = null;
    tl.time(current, false);
  }

  // Scroll, pointer, state
  let current = scrollY;
  let activeSection = null;
  const pointer = { x: innerWidth / 2, y: innerHeight / 2, active: 0, moved: false };
  const tilt = { x: 0, y: 0 };
  const cur = { x: innerWidth / 2, y: innerHeight / 2 };
  let light = 0;
  let hovered = null;
  let dragging = null;
  let downAt = null;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function pick() {
    if (!pointer.moved) return null;
    ndc.set((pointer.x / W) * 2 - 1, 1 - (pointer.y / H) * 2);
    raycaster.setFromCamera(ndc, camera);
    const meshes = plates.filter((p) => p.pivot.visible && p.tp.op > 0.9).map((p) => p.mesh);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    hits.sort((a, b) => b.object.renderOrder - a.object.renderOrder);
    const p = hits[0].object.userData.plate;
    const t = p.tp;
    const settled = Math.abs(t.ry) < 0.06 && Math.abs(t.rx) < 0.06 && Math.abs(t.z) < 4 && t.pv < 0.02;
    return settled ? p : null;
  }

  function setCursor(mode, label) {
    if (cursor.dataset.mode !== (mode || '')) cursor.dataset.mode = mode || '';
    if (cursorLabel.textContent !== (label || '')) cursorLabel.textContent = label || '';
  }

  addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = 1;
    pointer.moved = true;
    if (dragging) {
      const r = dragging.rect();
      dragging.split = clamp((e.clientX - r.left) / r.width, 0, 1);
    }
  });
  document.documentElement.addEventListener('pointerleave', () => (pointer.active = 0));

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const p = pick();
    if (!p) return;
    downAt = { x: e.clientX, y: e.clientY, plate: p };
    if (p.stillB && p.tp.handle > 0.5) {
      dragging = p;
      renderer.domElement.setPointerCapture(e.pointerId);
      const r = p.rect();
      p.split = clamp((e.clientX - r.left) / r.width, 0, 1);
    }
  });
  const release = (e) => {
    const wasDrag = dragging;
    dragging = null;
    if (!downAt || e.type === 'pointercancel') {
      downAt = null;
      return;
    }
    const still = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5;
    const p = downAt.plate;
    downAt = null;
    if (still && !wasDrag && p.zoom >= 0) viewer.open(p.zoom, p.rect());
  };
  renderer.domElement.addEventListener('pointerup', release);
  renderer.domElement.addEventListener('pointercancel', release);

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href').slice(1);
    if (!(id in anchors)) return;
    e.preventDefault();
    scrollTo({ top: anchors[id], behavior: 'auto' });
  });

  videoBtn.addEventListener('click', () => {
    videoWanted = video.paused;
    if (videoWanted) video.play().catch(() => {});
    else video.pause();
  });
  const syncVideoBtn = () => (videoBtn.textContent = video.paused ? 'Play' : 'Pause');
  video.addEventListener('play', syncVideoBtn);
  video.addEventListener('pause', syncVideoBtn);

  function showPanel(data, on, focus) {
    if (data.shown !== on) {
      data.shown = on;
      data.node.classList.toggle('on', on);
      gsap.killTweensOf([data.lineV, data.lineH, ...data.words, ...data.fades]);
      if (on) {
        gsap.fromTo(data.lineV, { scaleY: 0 }, { scaleY: 1, duration: 1.3, ease: 'expo.inOut' });
        gsap.fromTo(data.lineH, { scaleX: 0 }, { scaleX: 1, duration: 1.3, ease: 'expo.inOut', delay: 0.1 });
        if (data.words.length) gsap.fromTo(data.words, { yPercent: 112 }, { yPercent: 0, duration: 1.3, ease: 'expo.out', stagger: 0.045, delay: 0.15 });
        gsap.fromTo(data.fades, { opacity: 0, y: 2.4 * rem }, { opacity: 1, y: 0, duration: 1, ease: 'expo.out', stagger: 0.08, delay: 0.35 });
        data.caps.forEach((c, i) => c.scramble.show({ delay: 0.3 + i * 0.08 }));
        if (data.rotLetters) gsap.fromTo(data.rotLetters, { xPercent: -110 }, { xPercent: 0, duration: 1.5, ease: 'expo.out', stagger: 0.07, delay: 0.1 });
      } else if (data.rotLetters) {
        gsap.to(data.rotLetters, { xPercent: -110, duration: 0.5, ease: 'power2.in', stagger: 0.02 });
      }
    }
    if (data.focus !== focus) {
      data.focus = focus;
      gsap.to(data.textBits, { opacity: focus ? 0 : 1, duration: 0.25, ease: 'steps(3)' });
    }
  }

  function showSection(s) {
    const prev = activeSection;
    activeSection = s;
    count.scramble.show({ text: `${pad2(s.number)} / ${pad2(sectionCount)}` });
    hintCap.scramble.show({ text: s.hint || '', delay: 0.1 });
    hintCap.style.visibility = s.hint ? 'visible' : 'hidden';
    front.classList.toggle('is-video', !!s.video);
    front.classList.toggle('is-contact', !!s.contact);
    navLinks.forEach((n) => n.a.classList.toggle('on', n.id === s.id));
    tab.classList.toggle('on', !!s.contact);
    for (const id in panels) showPanel(panels[id], s.panel === id, s.panel === id && !!s.focus);

    const hero = !!s.hero;
    if (hero !== !!(prev && prev.hero) || !prev) {
      front.classList.toggle('is-hero', hero);
      if (hero) {
        gsap.fromTo(words, { opacity: 0 }, { opacity: 1, duration: 0.1, stagger: 0.1 });
        gsap.fromTo(words, { x: -20 * rem }, { x: 0, duration: 2, ease: 'expo.out', stagger: 0.1 });
        indexRows.forEach((r, i) => r.show({ delay: 0.3 + i * 0.12, speed: 0.6 }));
        scr.scroll.show({ delay: 0.8, speed: 1.5 });
      }
    }
    const isContact = !!s.contact;
    if (isContact !== !!(prev && prev.contact)) {
      gsap.killTweensOf(giantLetters);
      if (isContact) {
        gsap.fromTo(giantLetters, { yPercent: 112 }, { yPercent: 0, duration: 1.5, ease: 'expo.out', stagger: 0.05 });
        gsap.fromTo(contact.querySelector('.contact-line'), { scaleX: 0 }, { scaleX: 1, duration: 1.3, ease: 'expo.inOut' });
        contactCap.scramble.show({ delay: 0.4 });
        gsap.fromTo(contactRow.children, { opacity: 0, y: 3 * rem }, { opacity: 1, y: 0, duration: 1.1, ease: 'expo.out', stagger: 0.1, delay: 0.45 });
      } else {
        gsap.to(giantLetters, { yPercent: 112, duration: 0.5, ease: 'power2.in', stagger: 0.02 });
      }
    }
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    const target = clamp(scrollY, 0, total);
    current += (target - current) * (1 - Math.exp(-dt * 7));
    if (Math.abs(target - current) < 0.05) current = target;
    tl.time(current, false);

    let s = sections[0];
    for (const cand of sections) if (cand.from <= current) s = cand;
    if (s !== activeSection && intro.done) showSection(s);

    prog.style.transform = `scaleX(${total ? current / total : 0})`;
    symbol.style.transform = `rotate(${(current / H) * 90}deg)`;
    const heroOut = clamp((current - heroEnd * 0.5) / (heroEnd * 0.5), 0, 1);
    heroWords.style.opacity = 1 - heroOut;
    heroIndex.style.opacity = scrollCue.style.opacity = intro.done ? 1 - clamp(current / (heroEnd * 0.6), 0, 1) : 0;
    const foot = clamp((current - footerFrom) / H, 0, 1);
    footer.style.transform = `translate3d(0, ${(1 - foot) * 100}%, 0)`;
    footer.style.visibility = foot > 0 ? 'visible' : 'hidden';

    // Video only plays while its plate is facing us.
    const inVideo = current >= videoWindow[0] && current < videoWindow[1];
    if (inVideo && videoWanted && video.paused) video.play().catch(() => {});
    if (!inVideo && !video.paused) video.pause();

    if (document.hidden || viewer.isOpen()) return;

    // Pointer: the plates lean toward it, the light and the reticle follow it.
    const k = 1 - Math.exp(-dt * 3);
    tilt.x += ((pointer.active ? lerp(-0.2, 0.2, pointer.y / H) : 0) - tilt.x) * k;
    tilt.y += ((pointer.active ? lerp(-0.2, 0.2, pointer.x / W) : 0) - tilt.y) * k;
    light += (pointer.active - light) * k;
    const ck = 1 - Math.exp(-dt * 22);
    cur.x += (pointer.x - cur.x) * ck;
    cur.y += (pointer.y - cur.y) * ck;
    cursor.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
    cursor.style.opacity = pointer.active && pointer.moved ? 1 : 0;

    hovered = dragging || pick();
    const under = document.elementFromPoint(pointer.x, pointer.y);
    if (under && under.closest('a, button')) setCursor('link', '');
    else if (hovered && hovered.stillB && hovered.tp.handle > 0.5) setCursor('drag', 'Drag');
    else if (hovered && hovered.zoom >= 0) setCursor('view', 'View');
    else setCursor('', '');

    const time = now / 1000;
    glow.material.uniforms.uTime.value = time;
    glow.material.uniforms.uPointer.value.set(pointer.x / W, 1 - pointer.y / H);
    glow.material.uniforms.uAmount.value = light * intro.grow;
    dust.material.uniforms.uTime.value = time;
    dust.material.uniforms.uScroll.value = current / (H * 2.2);

    for (const p of plates) {
      const t = p.tp;
      const visible = t.op > 0.001;
      p.pivot.visible = visible;
      if (p.labelEl) {
        const show = visible && t.cap > 0.5;
        if (show) p.labelEl.style.transform = `translate3d(${W / 2 + t.x - t.w / 2}px, ${H / 2 - t.y - t.h / 2 - 2.2 * rem}px, 0)`;
        if (p.labelShown !== show) {
          p.labelShown = show;
          p.labelEl.style.opacity = show ? 1 : 0;
          if (show) p.labelEl.scramble.show({ speed: 0.7 });
        }
      }
      if (!visible) continue;
      let { x, y, z, w, h, rx, ry, rz } = t;
      let motion = t.motion;
      if (p === heroPlate && !intro.done) {
        const sc = lerp(0.3, 1, intro.grow);
        w *= sc;
        h *= sc;
        x = lerp(0, x, intro.place);
        ry += (1 - intro.turn) * Math.PI * 0.5;
        motion *= intro.place;
      }
      const px = p.parent ? lerp(x, p.parent.tp.x, t.pv) : x;
      const py = p.parent ? lerp(y, p.parent.tp.y, t.pv) : y;
      p.pivot.position.set(px, py, 0);
      p.pivot.rotation.set(tilt.x * motion, tilt.y * motion, 0);
      p.mesh.position.set(x - px, y - py, z);
      p.mesh.rotation.set(rx, ry, rz);
      p.mesh.scale.set(w + BORDER * 2, h + BORDER * 2, 1);
      p.mesh.renderOrder = 10 + p.index * 0.01 + z * 0.002 + (t.mark > 0 || t.pv > 0 ? 2 : 0);

      const u = p.u;
      u.uSize.value.set(w, h);
      u.uOuter.value.set(w + BORDER * 2, h + BORDER * 2);
      u.uOpacity.value = t.op;
      u.uCh.value = t.ch * CHAMFER;
      u.uMark.value = t.mark;
      u.uHandle.value = t.handle;
      u.uSplit.value = p.split;
      u.uFog.value = clamp((-z - 0.2 * H) / (1.1 * H), 0, 1) * 0.9;
      u.uSheen.value = Math.sin(ry) + rx;
      u.uPar.value.set(-tilt.y * motion * 0.06, tilt.x * motion * 0.06);
      u.uLight.value = light * 0.26;
      u.uLightPos.value.set((pointer.x - (W / 2 + x - w / 2)) / w, 1 - (pointer.y - (H / 2 - y - h / 2)) / h);
    }

    renderer.render(scene, camera);
  }

  // Start: boot readout, then the intro, then the rest of the files
  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(build, 120);
  });

  const chrome = [frameEl, bar, barLine, railLine, symbol, count, hint];
  gsap.set(chrome, { opacity: 0 });
  gsap.set(words, { opacity: 0 });
  gsap.set(giantLetters, { yPercent: 112 });
  for (const id in panels) {
    if (panels[id].words.length) gsap.set(panels[id].words, { yPercent: 112 });
    if (panels[id].rotLetters) gsap.set(panels[id].rotLetters, { xPercent: -110 });
  }

  function runIntro() {
    loaded();
    intro.started = true;
    const t = gsap.timeline({ onComplete: () => (intro.done = true) });
    t.to(intro, { pattern: 1, duration: 1.1, ease: 'power1.inOut', onUpdate: () => drawWordmark(intro.pattern) }, 0);
    t.to(boot, { opacity: 0, duration: 0.3, ease: 'steps(3)' }, 0.5);
    t.to(intro, { turn: 1, grow: 1, duration: 2.2, ease: 'power3.inOut' }, 0.7);
    t.to(wordmark, { opacity: 0, duration: 0.5, ease: 'steps(4)' }, 2.5);
    t.to(intro, { place: 1, duration: 1.5, ease: 'expo.inOut' }, 2.3);
    t.fromTo([frameEl, bar], { opacity: 0 }, { opacity: 1, duration: 0.4, ease: 'steps(3)' }, 2.6);
    t.fromTo([barLine, railLine], { opacity: 0 }, { opacity: 1, duration: 0.01 }, 2.6);
    t.fromTo(barLine, { scaleX: 0 }, { scaleX: 1, duration: 1.3, ease: 'expo.inOut' }, 2.6);
    t.fromTo(railLine, { scaleY: 0 }, { scaleY: 1, duration: 1.3, ease: 'expo.inOut' }, 2.7);
    t.fromTo([symbol, count, hint], { opacity: 0 }, { opacity: 1, duration: 0.4, ease: 'steps(3)', stagger: 0.1 }, 3.0);
    t.add(() => navLinks.forEach((n, i) => n.scramble.show({ delay: i * 0.08 })), 2.8);
    t.add(() => {
      intro.done = true;
    }, 3.1);
    t.add(() => {}, 3.9);
  }

  build();
  requestAnimationFrame(frame);

  (async () => {
    const names = plates.map((p) => (p.isVideo ? 'Reload / poster' : gallery[p.zoom] ? gallery[p.zoom].label : p.key));
    let n = 0;
    let shown = 0;
    const want = 4;
    const tick = (p) => {
      n++;
      bootFile.textContent = `Plate ${pad2(p.index + 1)} / ${names[p.index]}`;
      gsap.to({ v: shown }, {
        v: n / want,
        duration: 0.4,
        onUpdate() {
          shown = this.targets()[0].v;
          bootPct.textContent = `Loading - ${pad3(Math.round(shown * 100))}%`;
          boot.style.setProperty('--p', shown);
          if (!intro.started) drawWordmark(shown * 0.4);
        },
      });
      progress(n / want);
    };
    // The wordmark flickers while the first files arrive.
    const idle = setInterval(() => {
      if (intro.started) clearInterval(idle);
      else drawWordmark(Math.max(0.12, shown * 0.4));
    }, 55);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    build();
    const started = performance.now();
    await heroPlate.load();
    tick(heroPlate);
    const rest = plates.filter((p) => p !== heroPlate);
    await Promise.all(rest.slice(0, want - 1).map((p) => p.load().then(() => tick(p))));
    // Long enough to read.
    await new Promise((r) => setTimeout(r, Math.max(0, 900 - (performance.now() - started))));
    runIntro();
    for (const p of rest.slice(want - 1)) await p.load();
  })();
}
