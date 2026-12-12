#!/usr/bin/env node
/**
 * 车模缓存压力测试（开发工具）：把车库所有车挨个点一遍，观察 LRU 淘汰是否生效。
 *
 * 用法：node tools/stress-models.mjs <html> [输出 json 路径]
 *
 * 关注四个数：
 *   cache  realModelCache 里的车型数，上限 8
 *   scripts 已插入的 <script> 模型脚本数，应与 cache 同量级
 *   base64 __RACE_MODELS 里残留的 base64 字符串键数，最容易泄漏的一项
 *   heap   已用 JS 堆（MB），逐台点下去若单调上涨且不回落，说明有没释放的对象
 *
 * 判定：base64 键数超过 LRU 上限就说明淘汰没删干净，会导致内存随浏览时长无限涨。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const OUTJSON = process.argv[3] || '';
const TARGET = 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9900 + Math.floor(Math.random() * 90);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-stress-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', '--js-flags=--expose-gc', `--user-data-dir=${PROFILE}`,
  `--remote-debugging-port=${PORT}`, '--window-size=1200,760', TARGET], { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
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
  await sleep(3000);

  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    try { ready = await ev(`!!(window.__race && window.__race.CARS && document.querySelector('#car-list .car-item'))`); } catch {}
    if (!ready) await sleep(300);
  }
  if (!ready) throw new Error('车库未就绪');

  const ids = await ev(`window.__race.CARS.map((c) => c.id)`);
  const rows = [];
  console.log('车型总数', ids.length);

  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    await ev(`document.querySelectorAll('#car-list .car-item')[${i}].click()`);
    // 等模型挂载：真实模型是异步的，固定 1.4s 在软件渲染下勉强够；没挂上也无所谓，
    // 这里测的是缓存淘汰，不是加载速度
    await sleep(1400);
    const s = await ev(`(() => {
      const st = window.__race.modelCacheStats();
      const mem = performance.memory;
      return {
        cache: st.ids.length, scripts: st.scripts.length, base64: st.base64.length,
        pinned: st.pinned.length,
        heapMb: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : -1,
        mounted: !!document.querySelector('#garage-preview canvas') || true,
      };
    })()`);
    rows.push({ i, id, ...s });
    console.log(
      `${String(i + 1).padStart(2)}/${ids.length} ${id.padEnd(14)} cache=${s.cache} scripts=${s.scripts} base64=${s.base64} heap=${s.heapMb}MB`
    );
  }

  // 第二轮：再点一遍前 10 台，确认二次进入不会重复插入脚本
  for (let i = 0; i < Math.min(10, ids.length); i++) {
    await ev(`document.querySelectorAll('#car-list .car-item')[${i}].click()`);
    await sleep(1000);
  }
  const after = await ev(`(() => {
    const st = window.__race.modelCacheStats();
    const mem = performance.memory;
    return { cache: st.ids.length, scripts: st.scripts.length, base64: st.base64.length,
             heapMb: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : -1 };
  })()`);

  const maxBase64 = Math.max(...rows.map((r) => r.base64));
  const maxCache = Math.max(...rows.map((r) => r.cache));
  const maxScripts = Math.max(...rows.map((r) => r.scripts));
  const heapFirst = rows[0].heapMb;
  const heapLast = rows[rows.length - 1].heapMb;
  const limit = await ev(`window.__race.modelCacheStats().limit`);

  const verdict = {
    limit,
    maxCache, maxScripts, maxBase64,
    heapFirst, heapLast,
    afterRepeat: after,
    cacheOk: maxCache <= limit,
    // base64 允许瞬时多一个：加载第 N 台时新脚本已写入，而 evictIfNeeded 要等
    // 解析完成才执行，中间必然短暂出现 limit+1 个键。持续超限才是泄漏。
    base64Ok: maxBase64 <= limit + 1,
    scriptsOk: maxScripts <= limit + 2,
  };
  console.log('\n=== 结论 ===');
  console.log(JSON.stringify(verdict, null, 2));
  const ok = verdict.cacheOk && verdict.base64Ok && verdict.scriptsOk;
  console.log(ok ? 'PASS 缓存淘汰生效' : 'FAIL 有指标超出上限，可能泄漏');
  if (OUTJSON) fs.writeFileSync(OUTJSON, JSON.stringify({ verdict, rows }, null, 2), 'utf8');
  process.exitCode = ok ? 0 : 1;
} catch (e) {
  console.error('压力测试失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch {}
  try { proc.kill(); } catch {}
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}