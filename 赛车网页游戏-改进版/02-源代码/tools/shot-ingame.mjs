#!/usr/bin/env node
/** 游戏内截图：指定车跑起来后的 3D 跟车视角 / 车库预览，用于验收车模 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const CARID = process.argv[3] || 'laferrari';
const OUTDIR = process.argv[4] || path.join(os.tmpdir(), 'ingame');
const TARGET = 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9600 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-ing-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1200,760', TARGET], { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
// 每条 CDP 调用都必须有超时。页面还在加载、或渲染线程被 SwiftShader 拖住时，
// Runtime.evaluate 可能永远不返回；没有超时，整个套件就会静默挂死，
// 外面只能看到"跑了一半没动静"。超时后抛错，由调用方决定重试还是判失败。
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); rej(new Error('CDP 超时 300s: ' + m)); }, 300000);
  pending.set(id, {
    res: (v) => { clearTimeout(timer); res(v); },
    rej: (e) => { clearTimeout(timer); rej(e); },
  });
  ws.send(JSON.stringify({ id, method: m, params: p }));
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};
const key = (type, code, vk) => send('Input.dispatchKeyEvent', {
  type, code, key: code.replace('Key', '').toLowerCase(), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
});
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTDIR, name + '.png'), Buffer.from(r.data, 'base64'));
  console.log('写出', path.join(OUTDIR, name + '.png'));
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
    if (m.id && pending.has(m.id)) { const { res: r, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : r(m.result); }
  });
  await send('Runtime.enable'); await send('Page.enable');
  await sleep(3500);

  // SwiftShader 软件渲染下首屏初始化较慢，__race 出口与车库列表挂载时机不固定。
  // 轮询等待就绪（每 300ms 一次，最多约 30s），避免读 CARS 时 undefined。
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    try { ready = await ev(`!!(window.__race && window.__race.CARS && document.querySelector('#car-list .car-item'))`); } catch {}
    if (!ready) await sleep(300);
  }
  if (!ready) throw new Error('等待 window.__race.CARS 与车库列表就绪超时');

  // 选中目标车（车库卡片），并把 3D 预览放大截图
  const idx = await ev(`(() => {
    const i = window.__race.CARS.findIndex((c) => c.id === ${JSON.stringify(CARID)});
    document.querySelectorAll('#car-list .car-item')[i].click();
    return i;
  })()`);
  console.log('选中车序号', idx);
  await sleep(1800);
  await shot(`garage-${CARID}`);

  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(700);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4300);
  await shot(`race-start-${CARID}`);

  await key('keyDown', 'KeyW', 87);
  await sleep(4000);
  await shot(`race-run-${CARID}`);
  await key('keyDown', 'KeyD', 68);
  await sleep(1500);
  await shot(`race-turn-${CARID}`);
  await key('keyUp', 'KeyD', 68);
  await key('keyUp', 'KeyW', 87);
} catch (e) {
  console.error('截图失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
