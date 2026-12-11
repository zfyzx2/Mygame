#!/usr/bin/env node
/**
 * 双人分屏 HUD 测试（阶段二）
 *
 * 全部判据都是 DOM 事实（getBoundingClientRect / getComputedStyle）或像素事实
 * （getImageData），不读取游戏内部数值。
 *
 * 用法：node tests/split-hud.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9300 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-split-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1280,800', TARGET], { stdio: 'ignore' });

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

const PROBE = `(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right,
             display: cs.display, visible: cs.display !== 'none' && r.width > 0 }; };
  const m1 = document.getElementById('minimap-1');
  const m2 = document.getElementById('minimap-2');
  const d1 = document.getElementById('drift-dial');
  const d2 = document.getElementById('drift-dial2');
  const rw2 = document.getElementById('drift-reward2');
  let pix = null;
  const c1 = document.getElementById('minimap');
  const c2 = document.getElementById('minimap2');
  if (c1 && c2 && c2.width) {
    try {
      const a = c1.getContext('2d').getImageData(0, 0, c1.width, c1.height).data;
      const b = c2.getContext('2d').getImageData(0, 0, c2.width, c2.height).data;
      let nonEmpty = 0, diff = 0;
      for (let i = 3; i < a.length; i += 4) {
        if (b[i] > 8) nonEmpty++;
        if (Math.abs(a[i] - b[i]) > 8) diff++;
      }
      pix = { nonEmpty, diff };
    } catch (e) { pix = { err: String(e) }; }
  }
  return {
    H: innerHeight, W: innerWidth,
    m1: rect(m1), m2: rect(m2), d1: rect(d1), d2: rect(d2), rw2: rect(rw2),
    canvases: document.querySelectorAll('canvas').length,
    pix,
    hasMap2: !!document.getElementById('minimap2'),
  };
})()`;

const res = [];
const chk = (id, name, ok, detail) => { res.push({ id, name, ok, detail }); };
let lastProbe = null;

async function probe() {
  lastProbe = await ev(PROBE);
  return lastProbe;
}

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
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await sleep(3500);

  // ---- S8 进菜单后两张小地图都应隐藏（先进 2P 再退回） ----
  await ev(`document.getElementById('mode-2p').click()`);
  await sleep(200);
  await ev(`document.getElementById('car-confirm-duo').click()`);
  await sleep(600);
  await ev(`document.getElementById('track-back').click()`);
  await sleep(400);
  let p0 = await probe();
  chk('S8', '回车库后小地图不残留',
    (!p0.m1 || !p0.m1.visible) && (!p0.m2 || !p0.m2.visible),
    'P1可见=' + (p0.m1 && p0.m1.visible) + ' P2可见=' + (p0.m2 && p0.m2.visible));

  // ---- 开一局双人 ----
  await ev(`document.getElementById('car-confirm-duo').click()`);
  await sleep(600);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4400);

  const p1 = await probe();
  chk('S1', 'P2 小地图存在且可见', p1.hasMap2 && !!p1.m2 && p1.m2.visible === true,
    'hasMap2=' + p1.hasMap2 + ' display=' + (p1.m2 ? p1.m2.display : 'n/a'));
  chk('S2', '两图各在半屏且不重叠',
    !!p1.m1 && !!p1.m2 && p1.m1.bottom <= p1.H / 2 + 1 && p1.m2.y >= p1.H / 2 - 1 && p1.m1.bottom < p1.m2.y,
    'P1底=' + (p1.m1 && p1.m1.bottom.toFixed(0)) + ' 半屏=' + (p1.H / 2).toFixed(0) + ' P2顶=' + (p1.m2 && p1.m2.y.toFixed(0)));
  chk('S3', '两图都贴各自半屏左上角',
    !!p1.m1 && !!p1.m2 && Math.abs(p1.m1.x - p1.m2.x) <= 1,
    'left P1=' + (p1.m1 && p1.m1.x.toFixed(1)) + ' P2=' + (p1.m2 && p1.m2.x.toFixed(1)));
  chk('S4', 'P2 画布真的画了底图',
    !!p1.pix && !p1.pix.err && p1.pix.nonEmpty > 200,
    '非透明像素=' + (p1.pix && p1.pix.nonEmpty));
  chk('S5', '两图像素不同（各画各的）',
    !!p1.pix && !p1.pix.err && p1.pix.diff >= 50,
    '差异像素=' + (p1.pix && p1.pix.diff));
  chk('S6', 'P2 漂移表在下半屏',
    !!p1.d1 && !!p1.d2 && p1.d2.y >= p1.H / 2 && Math.abs(p1.d2.y - p1.d1.y) > 100,
    'P1顶=' + (p1.d1 && p1.d1.y.toFixed(0)) + ' P2顶=' + (p1.d2 && p1.d2.y.toFixed(0)));
  chk('S7', 'P2 漂移奖励不与 P2 小地图压叠',
    !p1.rw2 || !p1.m2 || p1.rw2.y >= p1.m2.bottom || p1.rw2.right <= p1.m2.x,
    '奖励块顶=' + (p1.rw2 && p1.rw2.y.toFixed(0)) + ' 小地图底=' + (p1.m2 && p1.m2.bottom.toFixed(0)));

  // ---- 三档窗口复测 S2 / S3 / S7 ----
  for (const [w, h] of [[800, 600], [390, 780]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
    await sleep(600);
    const pp = await probe();
    chk('S2@' + w, '半屏分区正确(' + w + 'x' + h + ')',
      !!pp.m1 && !!pp.m2 && pp.m1.bottom <= pp.H / 2 + 1 && pp.m2.y >= pp.H / 2 - 1 && pp.m1.bottom < pp.m2.y,
      'P1底=' + (pp.m1 && pp.m1.bottom.toFixed(0)) + ' 半屏=' + (pp.H / 2).toFixed(0) + ' P2顶=' + (pp.m2 && pp.m2.y.toFixed(0)));
    chk('S3@' + w, '左对齐(' + w + ')',
      !!pp.m1 && !!pp.m2 && Math.abs(pp.m1.x - pp.m2.x) <= 1,
      'P1=' + (pp.m1 && pp.m1.x.toFixed(1)) + ' P2=' + (pp.m2 && pp.m2.x.toFixed(1)));
    chk('S7@' + w, '奖励块不压小地图(' + w + ')',
      !pp.rw2 || !pp.m2 || pp.rw2.y >= pp.m2.bottom || pp.rw2.right <= pp.m2.x,
      '奖励顶=' + (pp.rw2 && pp.rw2.y.toFixed(0)) + ' 小地图底=' + (pp.m2 && pp.m2.bottom.toFixed(0)));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  // ---- S9 单人模式 ----
  await send('Page.reload', { ignoreCache: true });
  await sleep(3500);
  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(600);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4200);
  const solo = await probe();
  chk('S9', '单人模式 P2 小地图隐藏',
    !!solo.m2 && solo.m2.visible === false,
    'P2可见=' + (solo.m2 && solo.m2.visible) + ' 画布数=' + solo.canvases);

  console.log('=== 双人分屏 HUD 用例 ===');
  let bad = 0;
  for (const r of res) {
    if (!r.ok) bad++;
    console.log(`${r.ok ? '  [OK]' : '  [!!]'} ${r.id.padEnd(3)} ${r.name.padEnd(24)} ${r.detail}`);
  }
  console.log('='.repeat(80));
  console.log(`用例 ${res.length}，失败 ${bad} → ${bad === 0 ? 'PASS' : 'FAIL'}`);
  process.exitCode = bad === 0 ? 0 : 1;
} catch (e) {
  console.error('驱动出错:', e.message);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
