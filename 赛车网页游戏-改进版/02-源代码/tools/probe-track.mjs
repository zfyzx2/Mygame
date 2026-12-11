#!/usr/bin/env node
/**
 * 越界探针：驱动车辆冲出赛道，逐帧记录横向偏移与边界状态，用于定位边界失效。
 * 用法：node tools/probe-track.mjs <html> [秒数]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const SECS = Number(process.argv[3] || 5);
const TARGET = /^https?:\/\//i.test(ARG) ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9500 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-probe-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1280,800', TARGET],
  { stdio: 'ignore' });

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
  type, code, key: code === 'KeyW' ? 'w' : code === 'KeyA' ? 'a' : code.replace('Key', '').toLowerCase(),
  windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
});

try {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(300);
    try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  });
  await send('Runtime.enable');
  await sleep(3500);

  const has = await ev('!!window.__race');
  if (!has) { console.log('!! 调试出口未挂载（URL 是否带 debug=1？）'); process.exit(1); }

  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(600);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4000); // 倒计时

  const info = await ev(`(() => {
    const t = window.__race.track, p = window.__race.player;
    return { halfWidth: t.halfWidth, width: t.width, len: t.length, limit: t.halfWidth - p.spec.width / 2, startS: t.startS };
  })()`);
  console.log('赛道参数:', JSON.stringify(info));
  console.log('时间  速度   offset   |offset|  超限?   x/z');
  console.log('----  ----  -------  --------  ------  -----');

  // 全油门 + 持续左打方向，冲着赛道左边开出去
  await key('keyDown', 'KeyW', 87);
  await key('keyDown', 'KeyA', 65);

  const samples = [];
  const t0 = Date.now();
  let released = false;
  while ((Date.now() - t0) / 1000 < SECS) {
    const s = await ev(`(() => {
      const p = window.__race.player, t = window.__race.track;
      return { sp: Math.round(p.speed * 3.6), off: +p.offset.toFixed(2), s: +p.s.toFixed(1),
               x: +p.x.toFixed(1), z: +p.z.toFixed(1), rej: p.projReject || 0,
               half: t.halfWidth, lim: +(t.halfWidth - p.spec.width / 2).toFixed(2) };
    })()`);
    samples.push(s);
    console.log(`${String(((Date.now() - t0) / 1000).toFixed(1)).padStart(4)}  ${String(s.sp).padStart(4)}  ${String(s.off).padStart(7)}  ${String(Math.abs(s.off)).padStart(8)}  ${(Math.abs(s.off) > s.lim + 0.05 ? ' YES ' : '  no ').padStart(6)}  ${s.x}/${s.z}`);
    if (!released && Math.abs(s.off) > s.lim) { released = true; }
    await sleep(300);
  }
  await key('keyUp', 'KeyA', 65);
  await key('keyUp', 'KeyW', 87);

  const maxOff = Math.max(...samples.map((s) => Math.abs(s.off)));
  const lim = samples[0].lim;
  console.log(`\n最大横向偏移 ${maxOff.toFixed(2)} m，物理边界 ${lim.toFixed(2)} m → ${maxOff > lim + 0.5 ? '越界（缺陷存在）' : '未越界'}`);
  console.log('projReject 计数:', samples[samples.length - 1].rej);
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
