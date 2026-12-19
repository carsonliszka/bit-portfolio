import { stills, imagePath } from './config.js';

// Full-screen viewer. The 2560 px copy is requested only when an image is opened.
export function createViewer(gallery) {
  const root = document.getElementById('viewer');
  const stage = root.querySelector('.viewer-stage');
  const img = root.querySelector('.viewer-img');
  const label = root.querySelector('.viewer-label');
  const zoomText = root.querySelector('.viewer-zoom');

  let index = 0;
  let natural = [1, 1];
  let fit = 1;
  let scale = 1;
  let x = 0;
  let y = 0;
  let token = 0;
  const pointers = new Map();
  let pinch = null;
  let moved = false;
  let lastTap = 0;

  const maxScale = () => Math.max(fit, 1) * 1.5;

  function apply() {
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const w = natural[0] * scale;
    const h = natural[1] * scale;
    x = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, x));
    y = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, y));
    img.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
    zoomText.textContent = `${Math.round(scale * 100)}%`;
  }

  function reset() {
    fit = Math.min(stage.clientWidth / natural[0], stage.clientHeight / natural[1]);
    scale = fit;
    x = y = 0;
    apply();
  }

  function zoomAt(next, cx, cy) {
    next = Math.min(maxScale(), Math.max(fit, next));
    const k = next / scale;
    x = cx - (cx - x) * k;
    y = cy - (cy - y) * k;
    scale = next;
    apply();
  }

  function show(i) {
    index = (i + gallery.length) % gallery.length;
    const item = gallery[index];
    natural = stills[item.id];
    img.width = natural[0];
    img.height = natural[1];
    label.textContent = `${item.label}  ${index + 1} / ${gallery.length}`;
    const mine = ++token;
    img.src = imagePath(item.id, 1280);
    reset();
    const big = new Image();
    big.onload = () => {
      if (mine === token) img.src = big.src;
    };
    big.src = imagePath(item.id, 2560);
  }

  // `from` is the on-screen box the image grows out of, when there is one.
  function open(i, from) {
    root.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    show(i);
    requestAnimationFrame(() => root.classList.add('open'));
    if (!from || !window.gsap) return;
    const s = { x: from.left, y: from.top, scale: from.width / natural[0] };
    const draw = () => (img.style.transform = `translate3d(${s.x}px, ${s.y}px, 0) scale(${s.scale})`);
    draw();
    window.gsap.to(s, { x, y, scale, duration: 0.75, ease: 'expo.out', onUpdate: draw, onComplete: apply });
  }

  function close() {
    root.classList.remove('open');
    document.documentElement.style.overflow = '';
    token++;
    setTimeout(() => {
      if (!root.classList.contains('open')) {
        root.hidden = true;
        img.removeAttribute('src');
      }
    }, 360);
  }

  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomAt(scale * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    },
    { passive: false }
  );

  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    moved = false;
    stage.classList.add('drag');
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), scale };
    }
  });

  stage.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt((pinch.scale * dist) / pinch.dist, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      moved = true;
      return;
    }
    const dx = e.clientX - prev[0];
    const dy = e.clientY - prev[1];
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    x += dx;
    y += dy;
    apply();
  });

  function release(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) stage.classList.remove('drag');
    if (moved || e.type === 'pointercancel') return;
    const now = performance.now();
    if (now - lastTap < 320) {
      // Double click or double tap: jump between fit and full pixel size.
      zoomAt(scale > fit * 1.05 ? fit : Math.max(1, fit * 2), e.clientX, e.clientY);
      lastTap = 0;
    } else {
      lastTap = now;
    }
  }
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  root.querySelector('.viewer-close').addEventListener('click', close);
  root.querySelector('.viewer-prev').addEventListener('click', () => show(index - 1));
  root.querySelector('.viewer-next').addEventListener('click', () => show(index + 1));

  addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });
  addEventListener('resize', () => {
    if (!root.hidden) reset();
  });

  return { open, close, isOpen: () => !root.hidden };
}
