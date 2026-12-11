#!/usr/bin/env node
/**
 * E3 按需加载与 LRU 体检
 *
 * 这套东西普通功能测试测不出来：模型不加载、淘汰没生效、只释放了一半，
 * 页面照样跑得动、帧率照样正常，只有内存慢慢涨到崩。所以必须直接查证据。
 *
 *   L1 首屏静置 5 秒，页面不插入任何 models/*.js（0 请求）
 *   L2 发生一次真实交互后，当前预览车才开始加载模型
 *   L3 连续切换超过上限台数后，缓存条目数不超过 REAL_MODEL_LIMIT
 *   L4 base64 字符串也跟着被删除（只删 three 对象不删字符串 = 内存照样涨）
 *   L5 被淘汰的车再切回来能重新加载成功（不会拿到已 dispose 的对象变方块车）
 *   L6 全程无未捕获异常
 *
 * 用法：node tools/check-lazy-model.mjs [html 路径]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/赛车-单机版.html';
const IS_URL = /^https?:\/\//i.test(ARG);
const TARGET = (IS_URL ? ARG : 'file:///' + path.resolve(ARG).replace(/\\/g, '/'))
  + (ARG.includes('?') ? '&' : '?') + 'debug=1';
const PORT = 9950 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-lzy-'));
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
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时 300s: ' + method)); }, 300000);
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

// 页面自己插了几个模型脚本：这是"有没有发请求"最直接的证据，
// 比 performance 资源条目可靠（file:// 下缓存命中时资源条目可能不记录）
const SCRIPT_COUNT = `document.querySelectorAll('script[src*="models/"]').length`;
const STATS = `window.__race.modelCacheStats()`;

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
  // 页面还在解析时发 Runtime.evaluate 可能一直不返回（不是报错，是挂着），
  // 先给一点落地时间再开始轮询，否则会一路挂到 CDP 超时。
  await sleep(2000);

  // 等主逻辑就绪
  for (let i = 0; i < 80; i++) {
    const ready = await evalJs('!!(window.__race && window.__race.scene)');
    if (ready) break;
    await sleep(300);
  }

  // ---------- L1 首屏不加载 ----------
  await sleep(5000);
  const bootScripts = await evalJs(SCRIPT_COUNT);
  const bootRes = await evalJs(
    `performance.getEntriesByType('resource').filter((r) => /\\/models\\/[^/]+\\.js/.test(r.name)).length`
  );
  const bootSrc = await evalJs(
    `Array.from(document.querySelectorAll('script[src*="models/"]')).map((s) => s.getAttribute('src')).join(' | ')`
  );
  const bootStats = await evalJs(STATS);
  chk('L1', '首屏静置 5s 不加载任何车模', bootScripts === 0 && bootRes === 0,
    `script=${bootScripts}, 资源条目=${bootRes}${bootSrc ? ', src=' + bootSrc : ''}` +
    `, cache=[${bootStats.ids}], base64=[${bootStats.base64}]`);

  // ---------- L2 交互后才加载 ----------
  await evalJs(`window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); true`);
  let afterScripts = 0;
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    afterScripts = await evalJs(SCRIPT_COUNT);
    if (afterScripts > 0) break;
  }
  chk('L2', '首次交互后当前车才开始加载', afterScripts >= 1, `插入 ${afterScripts} 个 <script>`);

  // ---------- L3/L4 切换超过上限，缓存与字符串都要受控 ----------
  const realIds = await evalJs(
    `window.__race.CARS.filter((c) => ['jesko','laferrari','fxxk','bolide','valkyrie','sf90xx','gt3rs','u9x','huayrarevo','jeskoabsolut','essenza'].includes(c.id)).map((c) => c.id)`
  );
  const order = realIds.slice(0, 11);
  const geoms = [];
  for (const id of order) {
    await evalJs(`(() => { const c = window.__race.CARS.find((x) => x.id === '${id}'); if (c) window.__race.setPreviewCar(c); return true; })()`);
    // 等这台真的进缓存（最多 10s）
    for (let i = 0; i < 34; i++) {
      await sleep(300);
      const st = await evalJs(STATS);
      if (st.ids.includes(id)) break;
    }
    const pm = await evalJs(`window.__race.previewMemory`);
    geoms.push(pm ? pm.geometries : -1);
  }
  const st = await evalJs(STATS);
  chk('L3', `切换 ${order.length} 台后缓存不超上限`, st.ids.length <= st.limit,
    `缓存 ${st.ids.length} 台，上限 ${st.limit}，pins=${st.pinned.join(',')}`);
  chk('L4', 'base64 字符串同步释放', st.base64.length <= st.limit,
    `__RACE_MODELS ${st.base64.length} 条，脚本缓存 ${st.scripts.length} 条`);

  // ---------- L5 淘汰后重新加载仍然成功 ----------
  const first = order[0];
  await evalJs(`(() => { const c = window.__race.CARS.find((x) => x.id === '${first}'); if (c) window.__race.setPreviewCar(c); return true; })()`);
  let reloaded = false;
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    const s2 = await evalJs(STATS);
    if (s2.ids.includes(first)) { reloaded = true; break; }
  }
  // 场景里真的挂上了真实车模，而不是停在程序化车身
  // 注意：车库预览自成一套渲染场景（首屏占位车不挂模型后，比赛场景里本来就没有真模），
  // 所以两个场景都要看，否则这条会永远读到 0。
  const hasReal = await evalJs(
    `(() => {
       const scenes = [window.__race.scene, window.__race.previewScene].filter(Boolean);
       let n = 0;
       for (const s of scenes) s.traverse((o) => { if (o.name === 'real-model' && o.children.length) n++; });
       return n;
     })()`
  );
  chk('L5', '被淘汰的车切回来能重新加载', reloaded && hasReal >= 1,
    `缓存命中=${reloaded}, 场景 real-model=${hasReal}`);

  // 内存序列只打印不断言：SwiftShader 下几何计数抖动大，不做硬阈值
  console.log('=== 切换过程几何数 ===');
  console.log('  ' + geoms.join(' → '));

  // ---------- L6 无未捕获异常 ----------
  const errs = await evalJs(`window.__raceErrors ? window.__raceErrors.length : 0`);
  chk('L6', '全程无未捕获异常', !errs, `${errs || 0} 个`);

  console.log('=== 按需加载与 LRU ===');
  let fails = 0;
  for (const r of rows) {
    if (!r.ok) fails++;
    console.log(`  ${r.ok ? '[OK]' : '[!!]'} ${r.id.padEnd(3)} ${r.name.padEnd(30)} ${r.detail}`);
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
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { /* 句柄未释放 */ }
}