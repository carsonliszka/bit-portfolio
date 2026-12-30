// Step 4. node tools/armory/props/pack.mjs <work folder>   after the room bake: writes the prop textures to site/armory/room as prop-<number>-c/-n/-o.webp
import { readFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
const work = process.argv[2], room = join(dirname(fileURLToPath(import.meta.url)), '../../../site/armory/room');
JSON.parse(readFileSync(join(room, 'room.json'))).props.forEach((name, i) => {
  if (!/^(can-a|can-b|case|bench|door)$/.test(name)) return;
  // the page reads pictures from the top down, so the green of the normal map turns over
  for (const [k, q, f] of [['c', 86, 'null'], ['n', 88, 'lutrgb=g=negval'], ['o', 82, 'null']]) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(work, `${name}-${k}.png`), '-vf', name === 'door' && k === 'o' ? 'scale=2048:-1:flags=area' : f, '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', q, join(room, `prop-${i}-${k}.webp`)]);
  console.log(name, 'is prop', i);
});
