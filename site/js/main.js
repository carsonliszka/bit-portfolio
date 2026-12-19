import { galleryItems } from './config.js';
import { createViewer } from './viewer.js';

const query = new URLSearchParams(location.search);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch (e) {
    return false;
  }
}

// Phones, touch screens and reduced motion get the plain version.
const simple =
  query.has('simple') ||
  reducedMotion ||
  matchMedia('(pointer: coarse), (max-width: 820px)').matches ||
  !hasWebGL2();

document.documentElement.classList.add(simple ? 'simple' : 'rich');

function grain() {
  const size = 192;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const data = ctx.createImageData(size, size);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = (Math.random() * 255) | 0;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  document.getElementById('grain').style.backgroundImage = `url(${c.toDataURL()})`;
}

const loader = document.getElementById('loader');
const loaderBar = loader.querySelector('.loader-bar i');
const loaderPct = loader.querySelector('.loader-pct');
function progress(t) {
  loaderBar.style.transform = `scaleX(${t})`;
  loaderPct.textContent = `Loading ${String(Math.round(t * 100)).padStart(3, '0')}%`;
}
function loaded() {
  progress(1);
  loader.classList.add('done');
}

grain();
const gallery = galleryItems();
const viewer = createViewer(gallery);

if (simple) {
  const { startFlow } = await import('./flow.js');
  startFlow({ viewer, gallery, progress, loaded, reducedMotion });
} else {
  const { startStage } = await import('./stage.js');
  startStage({ viewer, gallery, progress, loaded });
}
