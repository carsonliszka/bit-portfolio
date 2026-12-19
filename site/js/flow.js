// The plain version: a normal scrolling page with no WebGL.
// Used on phones, touch screens, and when motion is turned off.
import { site, stills, projects, reload, imagePath, variantWidth } from './config.js';

export function startFlow({ viewer, gallery, progress, loaded, reducedMotion }) {
  const content = document.getElementById('content');
  const indexOf = (id) => gallery.findIndex((g) => g.id === id);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function picture(id, extraClass) {
    const img = el('img', extraClass);
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.draggable = false;
    img.srcset = [1280, 1920].map((s) => `${imagePath(id, s)} ${variantWidth(id, s)}w`).join(', ');
    img.sizes = '(max-width: 820px) 100vw, 60vw';
    img.src = imagePath(id, 1280);
    return img;
  }

  function slot(id, options = {}) {
    const [w, h] = stills[id];
    const fig = el('figure', 'slot');
    fig.style.setProperty('--ar', (w / h).toFixed(4));
    if (!options.fill) fig.style.aspectRatio = `${w} / ${h}`;
    const img = picture(id);
    if (options.eager) img.loading = 'eager';
    fig.append(img);
    if (options.zoom !== false) {
      const index = indexOf(id);
      fig.dataset.zoom = index;
      fig.tabIndex = 0;
      fig.setAttribute('role', 'button');
      fig.setAttribute('aria-label', `Open ${gallery[index].label} full screen`);
    }
    return fig;
  }

  function head(index, title) {
    const wrap = el('header', 'head watch');
    wrap.append(el('span', 'head-index mono', index));
    const h = el('h2', 'title');
    h.append(el('span', null, title));
    wrap.append(h);
    return wrap;
  }

  function compareBlock(data, title) {
    const frag = document.createDocumentFragment();
    const label = el('div', 'block-label mono');
    const full = el('button', 'mono', 'Full screen');
    full.type = 'button';
    full.addEventListener('click', () => viewer.open(indexOf(data.a)));
    label.append(el('b', null, title), full);
    const fig = slot(data.a, { zoom: false });
    fig.classList.add('compare');
    fig.textContent = '';
    fig.append(picture(data.b), picture(data.a, 'top'), el('i', 'compare-handle'));
    const sides = el('div', 'compare-sides mono');
    sides.append(el('span', null, data.aName), el('span', null, data.bName));
    frag.append(label, fig, sides);

    let dragging = false;
    const set = (x) => {
      const r = fig.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (x - r.left) / r.width));
      fig.style.setProperty('--split', `${(t * 100).toFixed(2)}%`);
    };
    fig.addEventListener('pointerdown', (e) => {
      dragging = true;
      fig.setPointerCapture(e.pointerId);
      set(e.clientX);
    });
    fig.addEventListener('pointermove', (e) => dragging && set(e.clientX));
    const stop = () => (dragging = false);
    fig.addEventListener('pointerup', stop);
    fig.addEventListener('pointercancel', stop);
    return frag;
  }

  function projectSection(p, n) {
    const sec = el('section', 'project');
    sec.id = p.id;
    sec.dataset.nav = p.title;
    const h = head(String(n).padStart(2, '0'), p.title);
    const specs = el('dl', 'specs');
    for (const [name, value, note] of p.specs) {
      const cell = el('div');
      const dd = el('dd', null, value);
      if (note) dd.append(el('small', null, note));
      cell.append(el('dt', 'mono', name), dd);
      specs.append(cell);
    }
    h.append(specs);
    sec.append(h);

    const lead = el('div', p.lead.length === 1 ? 'row solo' : 'row');
    p.lead.forEach((id) => lead.append(slot(id)));
    sec.append(lead);
    if (p.details.length) {
      const row = el('div', 'row');
      p.details.forEach((id) => row.append(slot(id)));
      sec.append(row);
    }
    if (p.compare) sec.append(compareBlock(p.compare, p.compare.label));
    // Clay and wireframe stay out of the page until their files are set in config.js.
    if (p.clay) {
      sec.append(compareBlock({ a: p.clay.finished, b: p.clay.clay, aName: 'Finished', bName: 'Clay' }, 'Clay to finished'));
    }
    if (p.wireframe) {
      const label = el('div', 'block-label mono');
      label.append(el('b', null, 'Wireframe'));
      const row = el('div', 'row');
      row.append(slot(p.wireframe));
      sec.append(label, row);
    }
    return sec;
  }

  function reloadSection(n) {
    const sec = el('section', 'reload');
    sec.id = reload.id;
    sec.dataset.nav = reload.title;
    sec.append(head(String(n).padStart(2, '0'), reload.title));
    const fig = el('figure', 'slot');
    fig.style.aspectRatio = `${reload.size[0]} / ${reload.size[1]}`;
    const video = el('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'none';
    video.poster = reload.poster;
    video.src = innerWidth * Math.min(devicePixelRatio, 2) > 1300 ? reload.large : reload.small;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-label', reload.note);
    fig.append(video);
    const bar = el('div', 'video-bar mono');
    const toggle = el('button', 'video-toggle mono', 'Play');
    toggle.type = 'button';
    bar.append(el('span', null, reload.note), toggle);
    sec.append(fig, bar);

    let wanted = !reducedMotion;
    const sync = () => (toggle.textContent = video.paused ? 'Play' : 'Pause');
    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    toggle.addEventListener('click', () => {
      wanted = video.paused;
      if (wanted) video.play().catch(() => {});
      else video.pause();
    });
    new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && wanted) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.35 }
    ).observe(fig);
    return sec;
  }

  function contactSection(n) {
    const sec = el('section', 'contact');
    sec.id = 'contact';
    sec.dataset.nav = 'Contact';
    sec.append(head(String(n).padStart(2, '0'), 'Contact'));
    const links = el('div', 'links');
    if (site.contact.discord) {
      const b = el('button', 'link');
      b.type = 'button';
      const kind = el('span', 'link-kind mono', 'Discord. Tap to copy');
      b.append(el('span', 'link-value', site.contact.discord), kind);
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(site.contact.discord);
          kind.textContent = 'Copied';
        } catch (e) {
          kind.textContent = 'Discord';
        }
        setTimeout(() => (kind.textContent = 'Discord. Tap to copy'), 1600);
      });
      links.append(b);
    }
    if (site.contact.artstation) {
      const a = el('a', 'link');
      a.href = site.contact.artstation;
      a.target = '_blank';
      a.rel = 'noopener';
      a.append(el('span', 'link-value', 'ArtStation'), el('span', 'link-kind mono', 'Open'));
      links.append(a);
    }
    const foot = el('div', 'foot mono');
    foot.append(el('span', null, `© ${new Date().getFullYear()} ${site.name}`), el('span', null, site.role));
    sec.append(links, foot);
    return sec;
  }

  // Build the page.
  const hero = el('section', 'hero');
  hero.id = 'top';
  const heroSlot = slot(site.hero, { fill: true, eager: true, zoom: false });
  const meta = el('div', 'hero-meta mono');
  meta.append(el('span', null, site.role), el('span', null, 'Scroll'));
  hero.append(heroSlot, meta);
  content.append(hero);
  let n = 0;
  for (const p of projects) content.append(projectSection(p, ++n));
  content.append(reloadSection(++n));
  content.append(contactSection(++n));

  // Top bar.
  const nav = document.querySelector('.hud-nav');
  const sections = [...content.querySelectorAll('section[data-nav]')];
  const links = sections.map((sec) => {
    const a = el('a', null, sec.dataset.nav);
    a.href = `#${sec.id}`;
    nav.append(a);
    return a;
  });
  let current = -2;
  const onScroll = () => {
    let active = -1;
    sections.forEach((sec, i) => {
      if (sec.offsetTop - innerHeight * 0.5 <= scrollY) active = i;
    });
    if (active === current) return;
    current = active;
    links.forEach((a, i) => a.classList.toggle('on', i === active));
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  content.addEventListener('click', (e) => {
    const fig = e.target.closest('[data-zoom]');
    if (fig) viewer.open(Number(fig.dataset.zoom));
  });
  content.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const fig = e.target.closest('[data-zoom]');
    if (!fig) return;
    e.preventDefault();
    viewer.open(Number(fig.dataset.zoom));
  });

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' }
  );
  content.querySelectorAll('.watch, .slot').forEach((node) => io.observe(node));

  const heroImg = heroSlot.querySelector('img');
  const done = () => {
    heroSlot.classList.add('in');
    loaded();
  };
  progress(0.4);
  if (heroImg.complete) done();
  else {
    heroImg.addEventListener('load', done);
    heroImg.addEventListener('error', done);
  }
}
