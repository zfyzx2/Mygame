#!/usr/bin/env node
/**
 * 碰撞与边界联动测试（阶段二）：覆盖"斜向碰撞 / 连续碰撞 / 边界夹角"三类场景。
 *
 * 核心不变量：**任何一帧结束后，车辆到中心线的距离都不得超过物理边界**。
 * 这个不变量与"撞墙响应是否好看"无关，是硬约束。
 *
 * 用法：node tests/collision-bounds.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9350 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-col-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=800,600', TARGET],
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

const SUITE = String.raw`
(() => {
  const R = window.__race, RATE = 1 / 120;
  const CAR_W = R.carSpec.width;
  function nearestDist(t, x, z) {
    let best = Infinity; const S = t.samples, n = t.count;
    for (let i = 0; i < n; i++) { const dx = x - S[i].x, dz = z - S[i].z, d = dx * dx + dz * dz; if (d < best) best = d; }
    return Math.sqrt(best);
  }
  const cases = [];

  // 每条内置赛道 × 普通/大师
  const defs = [];
  R.TRACK_DEFS.forEach((d) => { defs.push({ id: d.name + '·普通', def: d, diff: 2 }); defs.push({ id: d.name + '·大师', def: d, diff: 4 }); });
  R.generateTracks(20261124, 2).forEach((d, i) => defs.push({ id: '生成' + (i + 1), def: d, diff: 3 }));

  for (const tk of defs) {
    R.buildTrack({ ...tk.def, difficulty: tk.diff, laps: 2, gateFractions: [0.5] });
    const t = R.track, p = R.player, o = R.rival;
    const limit = t.halfWidth - CAR_W / 2, road = t.halfWidth;

    const fresh = (offP, offO) => {
      R.resetRace(); R.state.phase = 'racing';
      p.reset(t.startS - 14, offP);
      o.reset(t.startS - 14, offO);
      p.vx = p.vz = o.vx = o.vz = 0; p.speed = o.speed = 0;
    };

    // C1 斜向碰撞把玩家挤向墙：对手从内侧贴上来并向外推
    fresh(-(limit - 0.05), -(limit - 1.2));
    // 给对手一个朝外的速度，让 collideWith 把玩家往墙里推
    const pt = t.pointAt(p.s, 0);
    o.vx = -pt.tz * -30 * 0 + p.x; o.vx = 0; o.vz = 0;
    // 直接构造重叠 + 相对速度：对手在玩家内侧 1.2m，朝外 25m/s
    const nx = Math.cos(p.heading + Math.PI / 2), nz = Math.sin(p.heading + Math.PI / 2);
    o.x = p.x + nx * 1.1; o.z = p.z + nz * 1.1;
    o.vx = -nx * 25; o.vz = -nz * 25;
    p.collideWith(o);
    const d1 = nearestDist(t, p.x, p.z);
    cases.push({ id: tk.id, name: 'C1 斜向碰撞挤出', got: d1, limit, road, bad: d1 > road + 0.35 });

    // C2 连续碰撞 40 帧（每帧都重叠、都朝外推）
    fresh(-(limit - 0.05), -(limit - 1.2));
    let worst2 = 0, worst2o = 0;
    for (let k = 0; k < 600; k++) {
      o.x = p.x + nx * 1.1; o.z = p.z + nz * 1.1;
      o.vx = -nx * 25; o.vz = -nz * 25;
      p.collideWith(o);
      p.update(RATE, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
      worst2 = Math.max(worst2, nearestDist(t, p.x, p.z));
      worst2o = Math.max(worst2o, nearestDist(t, o.x, o.z));
    }
    cases.push({ id: tk.id, name: 'C2 连续碰撞 600 帧', got: worst2, limit, road, bad: worst2 > road + 0.35 });
    cases.push({ id: tk.id, name: 'C2b 对手车不出界', got: worst2o, limit, road, bad: worst2o > road + 0.35 });

    // C3 投影跳变时的边界兜底：把 s 指到轨道另一段，模拟投影错锁
    fresh(0, 0);
    p.s = (p.s + t.length * 0.5) % t.length;   // 人为让提示点失效
    p.offset = -(limit + 3);                    // 并且已经在墙外
    const out = t.pointAt((p.s + t.length * 0.5) % t.length, -(limit + 3));
    p.x = out.x; p.z = out.z;
    p.vx = -30 * Math.cos(p.heading + Math.PI / 2);
    p.vz = -30 * Math.sin(p.heading + Math.PI / 2);
    p.update(RATE, { throttle: 1, brake: 0, steer: -1, handbrake: false, nitro: false });
    const d3 = nearestDist(t, p.x, p.z);
    cases.push({ id: tk.id, name: 'C3 投影跳变兜底', got: d3, limit, road, bad: d3 > road + 0.35 });

    // C4 高速斜向撞墙（带氮气）
    fresh(-(limit - 3), (limit - 3));
    p.vx = 0; p.vz = 0;
    for (let k = 0; k < 240; k++) p.update(RATE, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: true });
    let worst4 = 0;
    for (let k = 0; k < 480; k++) {
      p.update(RATE, { throttle: 1, brake: 0, steer: -1, handbrake: false, nitro: true });
      worst4 = Math.max(worst4, nearestDist(t, p.x, p.z));
    }
    cases.push({ id: tk.id, name: 'C4 高速斜向撞墙', got: worst4, limit, road, bad: worst4 > road + 0.35 });

    // C5 边界夹角：在最大曲率处向外猛打
    let apex = 0, bestK = 0;
    for (let i = 0; i < t.count; i++) { if (Math.abs(t.samples[i].k) > bestK) { bestK = Math.abs(t.samples[i].k); apex = i; } }
    fresh(0, 0);
    p.reset(apex * t.step - 30, 0); R.state.phase = 'racing';
    for (let k = 0; k < 200; k++) p.update(RATE, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: true });
    let worst5 = 0;
    for (let k = 0; k < 360; k++) {
      p.update(RATE, { throttle: 1, brake: 0, steer: 1, handbrake: false, nitro: false });
      worst5 = Math.max(worst5, nearestDist(t, p.x, p.z));
    }
    cases.push({ id: tk.id, name: 'C5 弯心外推', got: worst5, limit, road, bad: worst5 > road + 0.35 });

    // C6 倒车撞墙
    fresh(-(limit - 0.05), 0);
    let worst6 = 0;
    for (let k = 0; k < 360; k++) {
      p.update(RATE, { throttle: 0, brake: 1, steer: 0, handbrake: false, nitro: false });
      worst6 = Math.max(worst6, nearestDist(t, p.x, p.z));
    }
    cases.push({ id: tk.id, name: 'C6 倒车撞墙', got: worst6, limit, road, bad: worst6 > road + 0.35 });

    // C7 回赛道键（K）后仍在路面内
    fresh(0, 0);
    p.reset(t.startS - 14, -(limit + 2));  // 先放到墙外（非法状态）
    p.resetToTrack();
    const d7 = nearestDist(t, p.x, p.z);
    cases.push({ id: tk.id, name: 'C7 回赛道归位', got: d7, limit, road, bad: d7 > road + 0.35 });
  }
  return cases;
})()
`;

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
  // 等页面把调试接口挂上来。原先固定 sleep 3500ms 只判断一次，
  // 模型改外置后冷启动要拉十几个脚本，容易赶不上；改成轮询，最多等 30s。
  let __ready = false;
  for (let __i = 0; __i < 100 && !__ready; __i++) {
    await sleep(300);
    try { __ready = await ev('!!window.__race'); } catch {}
  }
  if (!__ready) { console.log('!! 调试接口未挂载'); process.exit(1); }

  const cases = await ev(SUITE);
  const byName = {};
  for (const c of cases) { (byName[c.name] ||= []).push(c); }

  console.log('用例                        通过/总数   最大偏离  路面   结论');
  console.log('-'.repeat(74));
  let bad = 0;
  for (const [name, list] of Object.entries(byName)) {
    const failed = list.filter((c) => c.bad);
    const worst = Math.max(...list.map((c) => c.got));
    const road = list[0].road;
    if (failed.length) bad++;
    console.log(`${name.padEnd(24)} ${String(list.length - failed.length).padStart(4)}/${String(list.length).padEnd(6)} ${worst.toFixed(2).padStart(9)} ${String(road).padStart(5)}   ${failed.length ? '❌ ' + failed.map((c) => c.id).slice(0, 2).join(', ') : '✅'}`);
  }
  console.log('-'.repeat(74));
  console.log(`用例组 ${Object.keys(byName).length}，失败 ${bad} → ${bad === 0 ? 'PASS' : 'FAIL'}`);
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
