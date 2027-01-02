// Step 4. node tools/armory/props/pack.mjs <work folder>   after the room bake: writes the prop textures to site/armory/room as prop-<number>-c/-n/-o.webp, and the glowing numbers of the lock
import { readFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const work = process.argv[2], room = join(dirname(fileURLToPath(import.meta.url)), '../../../site/armory/room');
JSON.parse(readFileSync(join(room, 'room.json'))).props.forEach((name, i) => {
  if (!/^(can-a|can-b|case|bench|door|keypad)$/.test(name)) return;
  const fine = name === 'door' || name === 'keypad' ? 8 : 0; // glossy paint shows the blocks of a harder squeeze
  // the page reads pictures from the top down, so the green of the normal map turns over
  for (const [k, q, f] of [['c', 86, 'null'], ['n', 88, 'lutrgb=g=negval'], ['o', 82, 'null']]) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(work, `${name}-${k}.png`), '-vf', name === 'door' && k === 'o' ? 'scale=2048:-1:flags=area' : f, '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', q + (k === 'c' ? 0 : fine), join(room, `prop-${i}-${k}.webp`)]);
  console.log(name, 'is prop', i);
});
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(work, 'keypad-lit.png'), '-vf', 'format=rgba,premultiply=inplace=1,format=rgb24,scale=504:-1:flags=area', '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', '80', join(room, 'keypad-lit.webp')]);
