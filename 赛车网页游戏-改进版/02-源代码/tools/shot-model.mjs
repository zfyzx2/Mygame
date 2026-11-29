#!/usr/bin/env node
/**
 * 车模多视角截图（开发工具）：用与游戏一致的光照渲染指定车，便于和实拍图逐视角比对。
 *
 * 用法：node tools/shot-model.mjs laferrari C:/tmp/shots
 * 产物：<outdir>/<car>-<view>.png
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAR = process.argv[2] || 'laferrari';
const OUTDIR = process.argv[3] || path.join(os.tmpdir(), 'model-shots');
const VIEWS = (process.argv[4] || 'front34,front,side,rear34,rear').split(',');
const PAGE = 'file:///' + path.join(ROOT, 'tools', 'model-view.html').replace(/\\/g, '/')
  + '?car=' + encodeURIComponent(CAR);
const PORT = 9700 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-mv-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1000,760', PAGE], { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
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
    if (m.id && pending.has(m.id)) { const { res: r, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : r(m.result); }
  });
  await send('Runtime.enable'); await send('Page.enable');
  for (let i = 0; i < 40 && !(await ev('!!window.__mvReady').catch(() => false)); i++) await sleep(300);
  if (!(await ev('!!window.__mvReady'))) throw new Error('检视器未就绪（模块加载失败？）');

  console.log('mesh 数：', await ev('window.__mv.countMeshes()'));
  for (const v of VIEWS) {
    await ev(`window.__mv.setView(${JSON.stringify(v)})`);
    await sleep(120);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUTDIR, `${CAR}-${v}.png`);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log('写出', file);
  }
} catch (e) {
  console.error('截图失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
