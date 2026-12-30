// live.mjs <scratch> <port> <w> <h> <steps.json>; step: {js, move:[x,y], down, up, key, wait, shot}
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
const [,, S, port, w, h, f] = process.argv; const steps = JSON.parse(readFileSync(f, 'utf8'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new','--disable-gpu-watchdog',...(process.env.EDGE_FLAGS ?? '--force_high_performance_gpu').split(' ').filter(Boolean),`--remote-debugging-port=${port}`,`--user-data-dir=${S}/prof${port}`,'--hide-scrollbars','--no-first-run','about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms)); let t;
for (let i = 0; i < 40; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some(x=>x.type==='page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(t.find(x => x.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let bad = false, id = 0; const wait = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) wait.get(d.id)?.(d.result ?? d.error); else if (d.method === 'Runtime.exceptionThrown') bad = true, console.log('EXC', d.params.exceptionDetails.exception?.description?.slice(0, 600)); else if (d.method === 'Runtime.consoleAPICalled') console.log('LOG', d.params.type, d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 700)); else if (d.method === 'Log.entryAdded') (/ERR_/.test(d.params.entry.text) && (bad = true)), console.log('ENTRY', d.params.entry.text.slice(0, 300), d.params.entry.url || ''); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('ERR', r.exceptionDetails.exception?.description?.slice(0, 300)); return r.result?.value; };
for (const d of ['Page','Runtime','Log']) await send(d + '.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: process.env.PAGE || 'http://localhost:3000/armory/next.html' }); const t0 = Date.now();
while (Date.now() - t0 < 40000 && !bad && !(await ev('window.ready===true'))) await sleep(150);
console.log(w + 'x' + h, 'ready after', Date.now() - t0, 'ms');
if (bad) { await send('Browser.close'); process.exit(1); }
let at = [0, 0], held = false; const mouse = (type, extra = {}) => send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: 1, ...extra });
for (const s of steps) {
  if (s.move) { const from = at, n = s.n || 6; for (let i = 1; i <= n; i++) { at = [from[0] + (s.move[0] - from[0]) * i / n, from[1] + (s.move[1] - from[1]) * i / n]; await mouse('mouseMoved'); await sleep(16); } }
  if (s.down) { held = true; await mouse('mousePressed'); } if (s.up) { held = false; await mouse('mouseReleased'); }
  if (s.key) for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: s.key, code: s.key });
  if (s.js) { const v = await ev(s.js); if (v !== undefined && v !== null) console.log(s.js.slice(0, 40), '->', v); }
  if (s.at) { const p = await ev('window.' + s.at); at = p; await mouse('mouseMoved'); held = true; await mouse('mousePressed'); held = false; await mouse('mouseReleased'); }
  if (s.wait) await sleep(s.wait);
  if (s.shot) { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 }); writeFileSync(`${S}/live/${s.shot}.jpg`, Buffer.from(r.data, 'base64')); }
}
await send('Browser.close'); await sleep(200); edge.kill(); process.exit(0);
