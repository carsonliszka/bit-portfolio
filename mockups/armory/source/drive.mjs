// drive.mjs <scratch> <url> <port> <w> <h> <json steps: [name, js, waitMs]>
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
const [,, S, url, port, w, h, stepsFile] = process.argv; const steps = JSON.parse(readFileSync(stepsFile, 'utf8'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new','--disable-gpu-watchdog',...(process.env.EDGE_FLAGS||'--force_high_performance_gpu').split(' ').filter(Boolean),`--remote-debugging-port=${port}`,`--user-data-dir=${S}/prof${port}`,'--hide-scrollbars','--no-first-run','about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms)); let t;
for (let i = 0; i < 40; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (t.some(x=>x.type==='page')) break; } catch {} await sleep(250); }
const ws = new WebSocket(t.find(x => x.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const wait = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) return wait.get(d.id)?.(d.result ?? d.error);
  if (d.method === 'Runtime.exceptionThrown') { console.log('EXC', d.params.exceptionDetails.exception?.description?.slice(0, 500)); setTimeout(() => { edge.kill(); process.exit(2); }, 300); }
  if (d.method === 'Runtime.consoleAPICalled') { const t = d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 600); console.log('LOG', t); if (/Context Lost/.test(t)) { console.log('stopping'); edge.kill(); process.exit(1); } } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log('ERR', r.exceptionDetails.exception?.description?.slice(0, 300)); return r.result?.value; };
for (const d of ['Page','Runtime']) await send(d + '.enable');
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url }); const t0 = Date.now();
while (Date.now() - t0 < 95000 && !(await ev('window.ready===true'))) await sleep(200);
console.log('ready after', Date.now() - t0);
for (const [name, js, ms] of steps) { const v = js ? await ev(js) : null; if (v && v !== true) console.log(name, v); await sleep(ms || 60); const s = await send('Page.captureScreenshot', { format: name.endsWith('.png') ? 'png' : 'jpeg', ...(name.endsWith('.png') ? {} : { quality: 92 }) }); writeFileSync(`${S}/mock/out/${name}`, Buffer.from(s.data, 'base64')); }
await send('Browser.close'); await sleep(200); edge.kill(); process.exit(0);
