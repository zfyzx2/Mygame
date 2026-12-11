#!/usr/bin/env node
/** 驾车截图探针：按指定按键序列驾驶并定时截图，用于与问题视频逐帧比对 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const OUTDIR = process.argv[3] || 'C:/Users/panda/AppData/Local/Temp/vid/shots';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9800 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-shot-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=900,700', TARGET], { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
// 每条 CDP 调用都必须有超时。页面还在加载、或渲染线程被 SwiftShader 拖住时，
// Runtime.evaluate 可能永远不返回；没有超时，整个套件就会静默挂死，
// 外面只能看到"跑了一半没动静"。超时后抛错，由调用方决定重试还是判失败。
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  const timer = setTimeout(() => { pending.delete(id); rej(new Error('CDP 超时 180s: ' + m)); }, 180000);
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
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTDIR, name + '.png'), Buffer.from(r.data, 'base64'));
  const st = await ev(`(() => { const p = window.__race.player, t = window.__race.track;
    return { off: +p.offset.toFixed(1), lim: +(t.halfWidth - 1.5).toFixed(1), half: t.halfWidth,
             sp: Math.round(p.speed*3.6), ground: p.onGrass ? 'grass' : (p.onSand ? 'sand' : 'road') }; })()`);
  console.log(`${name}: offset=${st.off} limit=${st.lim} halfW=${st.half} ${st.sp}km/h 地面=${st.ground}`);
};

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
  await send('Runtime.enable'); await send('Page.enable');
  await sleep(3500);
  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(600);
  // 复现视频设置：圈数 3、3D 跟车视角
  await ev(`(() => { const el = document.getElementById('opt-laps'); if (el) el.value = '3'; })()`);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4300);

  await shot('s0_start');
  await key('keyDown', 'KeyW', 87);
  await key('keyDown', 'KeyA', 65);
  await sleep(1500); await shot('s1_out15');
  await sleep(1500); await shot('s2_out30');
  await sleep(2000); await shot('s3_out50');
  await sleep(2000); await shot('s3b_out70');
  await key('keyUp', 'KeyA', 65);
  await sleep(2500); await shot('s4_straight');
  await key('keyUp', 'KeyW', 87);
  await sleep(600); await shot('s5_stop');
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
