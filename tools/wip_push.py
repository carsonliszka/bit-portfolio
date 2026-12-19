"""Copy a room frame to the progress page: wip_push.py <png> <step> <note>

Re-encodes to JPEG (no metadata) and bumps status.json so the open page swaps to it.
"""
import json, os, sys, time
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
wip = os.path.join(here, '..', 'site', 'hideout', 'wip')
os.makedirs(wip, exist_ok=True)
src, step, note = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert('RGB')
if im.width > 2560:
    im = im.resize((2560, round(im.height * 2560 / im.width)), Image.LANCZOS)
im.save(os.path.join(wip, 'latest.jpg'), quality=90)
v = int(time.time())
with open(os.path.join(wip, 'status.json'), 'w', encoding='utf-8') as f:
    json.dump({'v': v, 'image': 'latest.jpg', 'step': step, 'note': note, 'time': time.strftime('%H:%M:%S')}, f)
print('pushed', v, im.size)
