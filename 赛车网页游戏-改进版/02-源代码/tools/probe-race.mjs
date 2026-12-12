#!/usr/bin/env node
/** 临时探测：进比赛后收集 console 错误与未捕获异常，读渲染状态。用完即删。 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/赛车-单机版.html';
const CARID = process.argv[3] || 'laferrari';
const TARGET = 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9800 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-probe-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1200,760', TARGET], { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
const logs = [];
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); rej(new Error('CDP 超时: ' + m)); }, 120000);
  pending.set(id, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
  ws.send(JSON.stringify({ id, method: m, params: p }));
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};

try {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(300);
    try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const { res: r, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : r(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('[异常] ' + (d.exception?.description || d.text));
    }
    if (m.method === 'Runtime.consoleAPICalled' && /error|warning/.test(m.params.type)) {
      logs.push('[' + m.params.type + '] ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      logs.push('[日志] ' + m.params.entry.text.slice(0, 300));
    }
  });
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await sleep(3500);

  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    try { ready = await ev(`!!(window.__race && window.__race.CARS && document.querySelector('#car-list .car-item'))`); } catch {}
    if (!ready) await sleep(300);
  }
  if (!ready) throw new Error('车库未就绪');

  await ev(`(() => {
    const i = window.__race.CARS.findIndex((c) => c.id === ${JSON.stringify(CARID)});
    document.querySelectorAll('#car-list .car-item')[i].click();
  })()`);
  await sleep(1500);
  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(700);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(6000);

  const st = await ev(`({
    hasTrack: !!window.__race.state.track,
    trackName: window.__race.state.track && window.__race.state.track.name,
    rendererInfo: JSON.parse(JSON.stringify(window.__race.rendererInfo || {})),
    perf: {
      fps: document.getElementById('perf-fps').textContent,
      calls: document.getElementById('perf-calls').textContent,
      tris: document.getElementById('perf-tris').textContent,
      res: document.getElementById('perf-res').textContent,
      ftime: document.getElementById('perf-ftime').textContent,
    },
    canvasSize: (() => { const c = document.querySelector('canvas'); return c ? c.width + 'x' + c.height : 'none'; })(),
  })`);
  console.log('状态:', JSON.stringify(st, null, 2));
  console.log('--- 错误日志 ---');
  if (!logs.length) console.log('(无)');
  else logs.slice(0, 20).forEach((l) => console.log(l));
} catch (e) {
  console.error('探测失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}