// All site content lives here. A field set to null keeps its section hidden.

export const site = {
  name: 'bit',
  role: '3D weapon art',
  hero: 'ballerina-portrait',
  contact: {
    discord: 'bitrac_',
    artstation: null,
  },
};

// Largest web copy of each still: [width, height].
export const stills = {
  'ballerina-portrait': [1707, 2560],
  'ballerina-detail-1': [1320, 1320],
  'ballerina-detail-2': [1100, 1100],
  'ballerina-detail-3': [1200, 1200],
  'p226-wide': [2560, 1440],
  'p226-plate': [2560, 1440],
  'p226-portrait': [1707, 2560],
  'p226-engraving': [2560, 2560],
  'ak103-front': [2560, 1440],
  'ak103-rear': [2560, 1440],
  'ak103-profile': [2560, 1440],
  'ak103-optic': [2560, 1440],
  'ak103-handguard': [2560, 1440],
  'ak103-muzzle': [2560, 1440],
  'ak103-plate': [2560, 1440],
  'ak103-buttons': [2560, 1440],
  'ak103-laser': [2560, 1440],
};

// Close-ups cut from a larger still: where they sit in it, as [left, top, right, bottom] from 0 to 1.
export const crops = {
  'ballerina-detail-1': { of: 'ballerina-portrait', box: [90 / 2560, 520 / 3840, 1410 / 2560, 1840 / 3840] },
  'ballerina-detail-2': { of: 'ballerina-portrait', box: [760 / 2560, 1640 / 3840, 1860 / 2560, 2740 / 3840] },
  'ballerina-detail-3': { of: 'ballerina-portrait', box: [1160 / 2560, 120 / 3840, 2360 / 2560, 1320 / 3840] },
};

// Stills that reuse another still's depth map.
export const depthOf = { 'p226-plate': 'p226-wide' };

export const projects = [
  {
    id: 'ballerina',
    title: 'Ballerina',
    specs: [
      ['Triangles', '140,770', 'with scope and bipod'],
      ['Textures', '4096 × 4096', null],
      ['Software', 'Blender, Substance 3D Painter, Unreal Engine', null],
    ],
    lead: ['ballerina-portrait', 'ballerina-detail-1'],
    details: ['ballerina-detail-2', 'ballerina-detail-3'],
    compare: null,
    clay: null, // { finished: 'ballerina-portrait', clay: 'ballerina-clay' }
    wireframe: null, // 'ballerina-wire'
  },
  {
    id: 'p226',
    title: 'P226 X-Five',
    specs: [
      ['Triangles', '174,066', 'with optic'],
      ['Textures', '4096 × 4096', null],
      ['Software', 'Blender, Substance 3D Painter, Unreal Engine', null],
    ],
    lead: ['p226-portrait', 'p226-engraving'],
    details: [],
    compare: { label: 'Optic', a: 'p226-wide', b: 'p226-plate', aName: 'On', bName: 'Off' },
    clay: null, // { finished: 'p226-wide', clay: 'p226-clay' }
    wireframe: null, // 'p226-wire'
  },
];

// On the armory wall only; the main page lists the projects above.
export const armory = [
  {
    ...projects.find((p) => p.id === 'p226'),
    specs: [
      ['Triangles', '195,249', 'with optic, light and compensator'],
      ['Textures', '4096 × 4096', null],
      ['Software', 'Blender, Substance 3D Painter, Unreal Engine', null],
    ],
  },
  {
    id: 'ak103',
    title: 'AK-103',
    specs: [
      ['Triangles', '140,612', 'with optic and laser'],
      ['Textures', '4096 × 4096', null],
      ['Software', 'Blender', null],
    ],
    lead: ['ak103-front', 'ak103-rear', 'ak103-profile'],
    details: ['ak103-optic', 'ak103-handguard', 'ak103-muzzle', 'ak103-plate', 'ak103-buttons', 'ak103-laser'],
    compare: null,
  },
];

export const reload = {
  id: 'reload',
  title: 'Reload',
  note: 'P226 X-Five. Empty reload and mag check.',
  size: [1920, 888],
  poster: 'assets/video/p226-reload-poster.webp',
  large: 'assets/video/p226-reload-888.mp4',
  small: 'assets/video/p226-reload-592.mp4',
};

export function imagePath(id, size) {
  return `assets/img/${id}-${size}.webp`;
}

export function depthPath(id) {
  return `assets/img/${depthOf[id] || id}-depth.webp`;
}

// Pixel width of a given size variant (sizes are measured on the long side).
export function variantWidth(id, size) {
  const [w, h] = stills[id];
  const long = Math.max(w, h);
  const target = size === 1280 ? Math.min(1280, long) : Math.min(size, long);
  return Math.round((w * target) / long);
}

// Every image the full-screen viewer can show, in page order.
export function galleryItems() {
  const items = [];
  for (const p of projects) {
    let n = 0;
    const name = () => `${p.title} ${String(++n).padStart(2, '0')}`;
    [...p.lead, ...p.details].forEach((id) => items.push({ id, label: name() }));
    if (p.compare) {
      items.push({ id: p.compare.a, label: `${p.title} ${p.compare.label} ${p.compare.aName}` });
      items.push({ id: p.compare.b, label: `${p.title} ${p.compare.label} ${p.compare.bName}` });
    }
    if (p.clay) {
      items.push({ id: p.clay.finished, label: `${p.title} finished` });
      items.push({ id: p.clay.clay, label: `${p.title} clay` });
    }
    if (p.wireframe) items.push({ id: p.wireframe, label: `${p.title} wireframe` });
  }
  return items;
}
