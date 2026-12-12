#!/usr/bin/env node
/**
 * 全车型模型加载验证（开发工具）：把车库 38 台挨个走一遍真实加载链路。
 *
 * 用法：node tools/verify-models.mjs <html> [输出 json 路径]
 *
 * 为什么不能只看构建日志：构建只负责把 glb 生成成脚本，而运行时加载失败会被
 * attachRealModel 静默 catch 掉、回退成程序化盒子车，游戏照常能玩，只有画面变丑。
 * 所以唯一可信的验证是调用 loadModelForTest —— 它走的就是玩家点开这台车时走的那条路。
 *
 * 分批 5 台：38 台并行解析会在软件渲染环境下把内存吃穿，反而制造假失败。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const OUTJSON = process.argv[3] || '';
const TARGET = 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9800 + Math.floor(Math.random() * 90);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-verify-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1200,760', TARGET], { stdio: 'ignore' });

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
    try { ready = await ev(`!!(window.__race && window.__race.CARS)`); } catch {}
    if (!ready) await sleep(300);
  }
  if (!ready) throw new Error('页面未就绪');

  const ids = await ev(`window.__race.CARS.map((c) => c.id)`);
  const BATCH = Number(process.env.VERIFY_BATCH || 1);
  const ok = []; const failed = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const res = await ev(`window.__race.loadModelForTest(${JSON.stringify(part)})`);
    res.ids.forEach((id) => ok.push(id));
    res.failed.forEach((f) => failed.push(f));
    console.log(`批次 ${Math.floor(i / BATCH) + 1}: ${part.join(',')} → ok=${res.loaded} fail=${res.failed.length}`);
  }

  console.log('\n=== 汇总 ===');
  console.log(`车型 ${ids.length} 台，成功加载 ${ok.length} 台，失败 ${failed.length} 台`);
  if (failed.length) failed.forEach((f) => console.log('  失败:', f));
  const noModel = ids.filter((id) => !ok.includes(id));
  console.log('没有真实模型的车型:', noModel.join(' ') || '（无）');
  if (OUTJSON) fs.writeFileSync(OUTJSON, JSON.stringify({ ids, ok, failed, noModel }, null, 2), 'utf8');
  process.exitCode = failed.length ? 1 : 0;
} catch (e) {
  console.error('验证失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch {}
  try { proc.kill(); } catch {}
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}