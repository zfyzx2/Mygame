#!/usr/bin/env node
/**
 * 冒烟测试：用无头 Edge + CDP 真实加载单文件产物，收集未捕获异常与页面状态。
 * 纯 Node 22 实现（内置 WebSocket），不依赖 puppeteer。
 *
 * 用法：node tools/smoke.mjs <html 路径>
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/赛车-单机版.html';
const IS_URL = /^https?:\/\//i.test(ARG);
const TARGET = IS_URL ? ARG : 'file:///' + path.resolve(ARG).replace(/\\/g, '/');
const PORT = 9333 + Math.floor(Math.random() * 200);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-smoke-'));

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

if (!EDGE) {
  console.error('未找到 Edge');
  process.exit(3);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jsonList() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

const args = [
  '--headless=new',
  '--enable-unsafe-swiftshader',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--disable-dev-shm-usage',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${PROFILE}`,
  `--remote-debugging-port=${PORT}`,
  '--window-size=1280,800',
  TARGET,
];

const proc = spawn(EDGE, args, { stdio: 'ignore' });

const errors = [];
const logs = [];
let page = null;

try {
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    try {
      const list = await jsonList();
      page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) break;
    } catch { /* 端口未就绪 */ }
  }
  if (!page) throw new Error('拿不到调试目标');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    // 加超时：页面加载中或渲染线程被拖住时 Runtime.evaluate 可能永不返回，
    // 没有超时整个套件会静默挂死。
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时 300s: ' + method)); }, 300000);
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      const where = `line ${d.lineNumber}:${d.columnNumber}`;
      const snippet = d.scriptId ? '' : '';
      errors.push(`${d.exception?.description || d.text || 'unknown'}  @${where} ${snippet}`);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      logs.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.reload', { ignoreCache: true });

  // 等首屏 + 若干帧
  await sleep(4000);

  const probe = `(() => {
    const cv = document.querySelectorAll('canvas');
    const garage = document.getElementById('garage');
    const sel = document.getElementById('select');
    return JSON.stringify({
      canvases: cv.length,
      garageVisible: !!(garage && !garage.classList.contains('hidden')),
      trackCards: document.querySelectorAll('#track-list > *').length,
      carItems: document.querySelectorAll('#car-list > *').length,
      hasCrash: !!document.querySelector('.crash'),
      bodyLen: document.body.innerHTML.length,
    });
  })()`;

  const r = await send('Runtime.evaluate', { expression: probe, returnByValue: true });
  const state = r.result?.value ? JSON.parse(r.result.value) : null;

  console.log('=== 冒烟结果 ===');
  console.log('页面状态:', JSON.stringify(state));
  console.log('未捕获异常:', errors.length);
  errors.slice(0, 5).forEach((e) => console.log('  !', String(e).split('\n')[0].slice(0, 220)));
  if (logs.length) {
    console.log('console.error:', logs.length);
    logs.slice(0, 5).forEach((e) => console.log('  !', e.slice(0, 220)));
  }

  ws.close();
  const ok = errors.length === 0 && state && state.canvases >= 1;
  console.log(ok ? '结论: PASS' : '结论: FAIL');
  process.exitCode = ok ? 0 : 1;
} catch (e) {
  console.error('冒烟测试自身出错:', e.message);
  process.exitCode = 2;
} finally {
  proc.kill();
  await sleep(300);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { /* ignore */ }
}
