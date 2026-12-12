#!/usr/bin/env node
/**
 * 单车性能采样（开发工具）：进车库选车 → 开赛 → 跑一段 → 读运行时面板。
 *
 * 用法：node tools/perf-run.mjs <html> <carId> [输出 json 路径]
 * 产物：一行 JSON，含车库预览与比赛中的 drawcall / 三角面 / 帧时间 / 资源数。
 *
 * 注意 FPS 与帧时间在 SwiftShader 软件渲染下没有参考价值，只能看同一环境下
 * 不同车型之间的相对变化；drawcall 与三角面数是与硬件无关的确定性指标。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const CARID = process.argv[3] || 'sf90';
const OUTJSON = process.argv[4] || '';
const TARGET = 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9750 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-perf-'));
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
const key = (type, code, vk) => send('Input.dispatchKeyEvent', {
  type, code, key: code.replace('Key', '').toLowerCase(), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
});

// 面板每 0.25s 刷新一次，单次读会拿到半新半旧的组合，连读三次取最后一次
const READ_PANEL = `new Promise((res) => {
  const g = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : ''; };
  let n = 0;
  const tick = () => {
    n += 1;
    if (n < 3) { requestAnimationFrame(tick); return; }
    res({ fps: g('perf-fps'), ftime: g('perf-ftime'), calls: g('perf-calls'),
          tris: g('perf-tris'), res: g('perf-res'),
          util: g('perf-util'), slip: g('perf-slip'), grip: g('perf-grip'), tire: g('perf-tire') });
  };
  requestAnimationFrame(tick);
})`;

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

  // 选中车，等真实模型挂载（real-model 节点出现）后再采样，否则测的是盒子车
  const idx = await ev(`(() => {
    const i = window.__race.CARS.findIndex((c) => c.id === ${JSON.stringify(CARID)});
    document.querySelectorAll('#car-list .car-item')[i].click();
    return i;
  })()`);
  let mounted = false;
  const tModel = Date.now();
  for (let i = 0; i < 120 && !mounted; i++) {
    await sleep(150);
    try { mounted = await ev(`!!document.querySelector('canvas') && window.__race.previewReal || false`); } catch {}
    if (!mounted) {
      // 预览场景没暴露实例，退化为固定等待
      if (i === 24) break;
    }
  }
  const modelWaitMs = Date.now() - tModel;
  await sleep(1500);
  const garage = await ev(READ_PANEL);

  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(600);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4200);

  await key('keyDown', 'KeyW', 87);
  await sleep(4000);
  const race = await ev(READ_PANEL);
  await key('keyUp', 'KeyW', 87);

  const out = { car: CARID, idx, modelWaitMs, garage, race };
  const line = JSON.stringify(out);
  if (OUTJSON) fs.writeFileSync(OUTJSON, line, 'utf8');
  console.log(line);
} catch (e) {
  console.error('采样失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch {}
  try { proc.kill(); } catch {}
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}