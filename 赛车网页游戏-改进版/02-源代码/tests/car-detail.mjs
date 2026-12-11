#!/usr/bin/env node
/**
 * 车模精细度测试（阶段二）
 *
 * 阶段一解决了"38 台车剪影可辨"，阶段二解决"建模粗糙"：
 * 圆柱轮+轮毂、分层尾翼、前铲/扩散器/侧裙、车顶进气口、差异化车灯、涂装。
 *
 * 判据基于几何类型与命名部件，而非"看起来更好"这种主观描述。
 *
 * 用法：node tests/car-detail.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9500 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-det-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1280,860', TARGET],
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

const rows = [];
const chk = (id, name, ok, detail) => rows.push({ id, name, ok, detail: detail || '' });

const SUITE = String.raw`
(() => {
  const R = window.__race;
  const { CARS, buildCarModel } = R;
  const out = [];
  for (const car of CARS) {
    const g = buildCarModel(car.color, car.accent, car.type, car.id, car.variant);
    let meshCount = 0;
    const byName = {};
    const geos = {};
    g.traverse((o) => {
      if (!o.isMesh) return;
      meshCount++;
      const key = o.name || '(unnamed)';
      byName[key] = (byName[key] || 0) + 1;
      const gt = o.geometry ? o.geometry.type : '?';
      geos[gt] = (geos[gt] || 0) + 1;
      if (!o._rec) o._rec = true;
    });
    // 轮子与轮毂的几何类型（按 name 精确匹配，不靠位置猜）
    const wheelTypes = [];
    const hubTypes = [];
    g.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name === 'wheel') wheelTypes.push(o.geometry.type);
      if (o.name === 'hub') hubTypes.push(o.geometry.type);
    });
    out.push({ id: car.id, type: car.type, meshCount, byName, geos, wheelTypes, hubTypes });
    const gs = new Set(), ms = new Set();
    g.traverse((o) => {
      if (o.geometry) gs.add(o.geometry);
      if (Array.isArray(o.material)) o.material.forEach((m) => ms.add(m));
      else if (o.material) ms.add(o.material);
    });
    gs.forEach((x) => x.dispose()); ms.forEach((x) => x.dispose());
  }
  return out;
})()
`;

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
  // 等页面把调试接口挂上来。原先固定 sleep 3500ms 只判断一次，
  // 模型改外置后冷启动要拉十几个脚本，容易赶不上；改成轮询，最多等 30s。
  let __ready = false;
  for (let __i = 0; __i < 100 && !__ready; __i++) {
    await sleep(300);
    try { __ready = await ev('!!window.__race'); } catch {}
  }
  if (!__ready) { console.log('!! 调试接口未挂载'); process.exit(1); }

  const cars = await ev(SUITE);

  // ---------- D1 mesh 预算 ----------
  // 车底假阴影已移除（改实时阴影），下限从 30 调到 28
  const badCount = cars.filter((c) => c.meshCount < 28 || c.meshCount > 40);
  chk('D1', '38 台车 mesh 数均在 28–40 之间', badCount.length === 0,
    badCount.length ? badCount.map((c) => `${c.id}=${c.meshCount}`).join(' ')
      : `范围 ${Math.min(...cars.map((c) => c.meshCount))}~${Math.max(...cars.map((c) => c.meshCount))}`);

  // ---------- D2 圆柱轮 + 轮毂 ----------
  const wheelBad = cars.filter((c) => c.wheelTypes.length !== 4 || c.wheelTypes.some((t) => t !== 'CylinderGeometry'));
  chk('D2a', '四轮全部为 CylinderGeometry', wheelBad.length === 0,
    wheelBad.length ? wheelBad.map((c) => `${c.id}:${c.wheelTypes.join(',') || '无'}`).join(' ') : '38 台 × 4 轮全部为圆柱');

  const hubBad = cars.filter((c) => c.hubTypes.length !== 4 || c.hubTypes.some((t) => t !== 'CylinderGeometry'));
  chk('D2b', '每轮带独立轮毂色块（Cylinder）', hubBad.length === 0,
    hubBad.length ? hubBad.map((c) => `${c.id}=${c.hubTypes.length}`).join(' ') : '38 台 × 4 轮毂');

  // ---------- D3 细节部件 ----------
  const diffBad = cars.filter((c) => !(c.byName.diffuser >= 1));
  chk('D3a', '每台车都有尾部扩散器', diffBad.length === 0,
    diffBad.length ? diffBad.map((c) => c.id).join(',') : '38 台齐备');

  const skirtBad = cars.filter((c) => !(c.byName.sideSkirt >= 1 || c.byName.fender >= 1));
  chk('D3b', '每台车都有侧裙或轮眉', skirtBad.length === 0,
    skirtBad.length ? skirtBad.map((c) => c.id).join(',') : '38 台齐备');

  const winged = cars.filter((c) => c.type !== 'sport'); // 经典跑车为鸭尾，无端板
  const plateBad = winged.filter((c) => !(c.byName.wingEndplate >= 1));
  chk('D3c', '带翼车型均有尾翼端板', plateBad.length === 0,
    plateBad.length ? plateBad.map((c) => c.id).join(',') : `${winged.length} 台带翼车齐备`);

  // ---------- D4 前轮 pivot 转向 ----------
  const steer = await ev(`(() => {
    const R = window.__race;
    R.buildTrack({
      name: '测试长直道', subtitle: '', difficulty: 1, baseWidth: 34, width: 34,
      laps: 2, smooth: 1500, scale: 1, gateFractions: [0.5],
      points: [[0,0],[300,0],[600,0],[900,0],[1200,0],[1260,30],[1260,90],
        [1200,120],[900,120],[600,120],[300,120],[0,120],[-60,90],[-60,30]],
    });
    const p = R.player;
    const fw = p.frontWheels || [];
    if (fw.length !== 2) return { ok: false, why: 'frontWheels=' + fw.length };
    const kinds = fw.map((w) => w.type);
    const before = fw.map((w) => w.rotation.y);
    for (let i = 0; i < 40; i++) p.update(1 / 120, { throttle: 0, steer: 1, brake: 0, handbrake: false, nitro: false });
    const after = fw.map((w) => w.rotation.y);
    return { ok: true, kinds, before, after, changed: after.map((a, i) => Math.abs(a - before[i]) > 0.01) };
  })()`);
  chk('D4', '前轮为 pivot Group 且转向时偏转',
    steer.ok && steer.kinds.every((k) => k === 'Group') && steer.changed.every(Boolean),
    steer.ok ? `类型 ${steer.kinds.join(',')} 转角 ${steer.before.map((x) => x.toFixed(3))} → ${steer.after.map((x) => x.toFixed(3))}` : steer.why);

  // ---------- D5 双人 draw call ----------
  await ev(`document.getElementById('mode-2p').click()`);
  await sleep(400);
  await ev(`document.getElementById('car-confirm-duo').click()`);
  await sleep(700);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(4500);
  const dc = await ev('window.__race.rendererInfo ? window.__race.rendererInfo.calls : -1');
  chk('D5', '双人分屏 draw call 低于 400', dc > 0 && dc < 400, `实测 ${dc}`);

  // ---------- D6 预览资源回收 ----------
  const mem = await ev(`(() => {
    const R = window.__race;
    const seq = [];
    for (let i = 0; i < 6; i++) {
      R.setPreviewCar(R.CARS[i * 5]);
      seq.push(R.previewMemory ? R.previewMemory.geometries : -1);
    }
    return seq;
  })()`);
  // 连续切换时几何数应趋于稳定（允许首轮上升，之后不再单调增长）
  const tail = mem.slice(2);
  const growing = tail.every((v, i) => i === 0 || v > tail[i - 1]);
  chk('D6', '连续切换预览车模无几何泄漏', !growing && tail[tail.length - 1] <= tail[0] + 2,
    `geometries 序列 ${mem.join(' → ')}`);

  console.log('=== 车模精细度 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id.padEnd(4)} ${x.name.padEnd(30)} ${x.detail}`);
  }
  console.log('='.repeat(80));
  console.log(`用例 ${rows.length}，失败 ${fails} → ${fails === 0 ? 'PASS' : 'FAIL'}`);
  process.exitCode = fails === 0 ? 0 : 1;
} catch (e) {
  console.error('驱动出错:', e.message);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
