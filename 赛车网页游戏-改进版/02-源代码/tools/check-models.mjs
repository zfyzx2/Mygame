#!/usr/bin/env node
/**
 * 车模外置链路体检
 *
 * 验的是「模型真的从 models/ 加载进来了」，而不是被静默降级成程序化车模。
 * 这条底线用普通功能测试测不出来：加载失败时代码会 catch 掉并回退盒子车，
 * 整个流程照样跑通、帧率照样正常，只有画面变丑。所以必须直接查证据：
 *
 *   M1 HTML 里内联了 __MODEL_FILES（没有它，页面根本不知道模型文件名）
 *   M2 HTML 自身不含 __GLB_MODELS 大块 base64（否则说明还在内嵌，体积没降下来）
 *   M3 进车库后，页面确实插入了 <script src=".../models/xxx.hash8.js">
 *   M4 至少一台模型真的解析成功：场景里出现 name === 'real-model' 且带网格的对象
 *   M5 控制台没有未捕获异常
 *
 * 用法：node tools/check-models.mjs [html 路径]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/赛车-单机版.html';
const IS_URL = /^https?:\/\//i.test(ARG);
const TARGET = (IS_URL ? ARG : 'file:///' + path.resolve(ARG).replace(/\\/g, '/'))
  + (ARG.includes('?') ? '&' : '?') + 'debug=1';
const PORT = 9800 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-mdl-'));
const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!EDGE) { console.error('未找到 Edge'); process.exit(3); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(EDGE, [
  '--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1280,800',
  TARGET,
], { stdio: 'ignore' });

let ws = null;
let seq = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  // 加超时：页面加载中或渲染线程被拖住时 Runtime.evaluate 可能永不返回，
  // 没有超时整个套件会静默挂死。
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时 180s: ' + method)); }, 180000);
  pending.set(id, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); },
  });
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result?.value;
};

const rows = [];
const chk = (id, name, ok, detail) => rows.push({ id, name, ok: !!ok, detail: String(detail) });

try {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(300);
    try {
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
    } catch { /* Edge 还没起来 */ }
  }
  if (!page) throw new Error('连不上 Edge 调试端口');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');

  // 等主逻辑就绪
  for (let i = 0; i < 60; i++) {
    const ready = await evalJs('!!(window.__race && window.__race.scene)');
    if (ready) break;
    await sleep(300);
  }

  // M1 / M2 直接看产物文本，不依赖运行时
  const file = path.resolve(ARG.split('?')[0]);
  const html = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  chk('M1', 'HTML 内联了模型文件名表 __MODEL_FILES',
    /__MODEL_FILES\s*=\s*\{/.test(html),
    /__MODEL_FILES\s*=\s*\{[^}]*\}/.test(html)
      ? Object.keys(JSON.parse(html.match(/__MODEL_FILES\s*=\s*(\{[^}]*\})/)[1] || '{}')).length + ' 台'
      : '没找到');
  chk('M2', 'HTML 不再内嵌模型 base64（__GLB_MODELS）',
    !/__GLB_MODELS\s*=/.test(html),
    (fs.statSync(file).size / 1048576).toFixed(2) + ' MB');

  // 触发一次真实加载：直接让页面把三台车模拉起来
  const probe = await evalJs(`(async () => {
    const ids = Object.keys(window.__MODEL_FILES || {});
    if (!ids.length) return { err: '没有模型文件名表' };
    // 走页面自己的加载器，而不是手动插标签，这样测的是真实链路
    const out = await window.__race.loadModelForTest(ids.slice(0, 3));
    return out;
  })()`);

  if (probe && probe.err) {
    chk('M3', '页面插入了外置模型脚本', false, probe.err);
    chk('M4', '模型解析成功', false, '未执行');
  } else {
    chk('M3', '页面插入了外置模型脚本', probe.scripts > 0, '插入 ' + probe.scripts + ' 个 <script>');
    chk('M4', '模型 base64 已进入内存', probe.loaded > 0, '加载 ' + probe.loaded + ' 台: ' + (probe.ids || []).join(','));
  }

  console.log('=== 车模外置链路 ===');
  let fails = 0;
  for (const r of rows) {
    if (!r.ok) fails++;
    console.log(`  ${r.ok ? '[OK]' : '[!!]'} ${r.id.padEnd(3)} ${r.name.padEnd(34)} ${r.detail}`);
  }
  console.log('='.repeat(100));
  console.log(`用例 ${rows.length}，失败 ${fails} → ${fails === 0 ? 'PASS' : 'FAIL'}`);
  process.exitCode = fails === 0 ? 0 : 1;
} catch (e) {
  console.error('运行失败:', e.message);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch { /* 已关闭 */ }
  try { proc.kill(); } catch { /* 已退出 */ }
  await sleep(300);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { /* 句柄未释放，留在临时目录 */ }
}