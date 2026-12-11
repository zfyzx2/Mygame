#!/usr/bin/env node
/**
 * 赛道边界回归测试（阶段一：用于复现"开出墙外/跑出跑道"）
 *
 * 做法：在页面内直接调用 player.update(1/120, input) 驱动物理，不依赖渲染帧，
 * 因此可以在几秒内跑完数百个场景。判据用"到中心线的暴力最近距离"，
 * 不信任被测代码自己算的 offset —— 避免边界的 bug 同时污染判据。
 *
 * 用法：node tests/bounds-track.mjs [html] [--verbose]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const VERBOSE = process.argv.includes('--verbose');
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9700 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-bnd-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1024,720', TARGET],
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

// ---- 注入页面内的测试套件 ----
const SUITE = String.raw`
(() => {
  const R = window.__race;
  const RATE = 1 / 120;
  const CAR_W = R.carSpec.width;

  // 到中心线的暴力最近距离（独立判据，不复用 track.project）
  function nearestDist(t, x, z) {
    let best = Infinity;
    const n = t.count, S = t.samples;
    for (let i = 0; i < n; i++) {
      const dx = x - S[i].x, dz = z - S[i].z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  function makeTracks() {
    const out = [];
    R.TRACK_DEFS.forEach((d, i) => {
      out.push({ id: d.name + '·普通', def: d, diff: 2 });
      out.push({ id: d.name + '·大师', def: d, diff: 4 });
    });
    // 程序化生成赛道（固定种子，保证可复现）
    const gens = R.generateTracks(20261124, 4);
    gens.forEach((d, i) => out.push({ id: '生成' + (i + 1) + '·困难', def: d, diff: 3 }));
    return out;
  }

  // 场景：每个场景给出"预备动作"和"主输入"
  const SCEN = [
    { key: '低速左冲',    prep: 'stand',  keys: { throttle: 1, steer: -1 }, steps: 420 },
    { key: '45°斜向冲出', prep: 'fast',   keys: { throttle: 1, steer: -0.65 }, steps: 420 },
    { key: '弯心外推',    prep: 'fast',   keys: { throttle: 1, steer: 1 }, steps: 420 },
    { key: '倒车出界',    prep: 'stand',  keys: { brake: 1, steer: 0 }, steps: 300 },
    { key: '连续撞击',    prep: 'fast',   keys: { throttle: 1, steer: -1 }, steps: 900 },
  ];

  const rows = [];
  let fails = 0;

  for (const tk of makeTracks()) {
    let def;
    try {
      // buildTrack 内部会调用 hardenDef，这里只给原始 def，避免重复改造
      R.buildTrack({ ...tk.def, difficulty: tk.diff, laps: 2, gateFractions: [0.3, 0.6, 0.9] });
    } catch (e) { rows.push({ track: tk.id, scen: '-', err: String(e).slice(0, 80) }); fails++; continue; }

    const t = R.track, p = R.player;
    const limit = t.halfWidth - CAR_W / 2;     // 允许车辆中心到达的位置
    const road = t.halfWidth;                   // 沥青边缘

    for (const sc of SCEN) {
      // 每个场景从同一起点重置
      R.resetRace();
      p.reset(t.startS - 14, -4.2);
      R.state.phase = 'racing';

      let maxOff = 0, maxTrue = 0, maxSpd = 0, sawBeyondRoad = 0, nan = 0, maxStepJump = 0;
      let prevX = p.x, prevZ = p.z;

      // 预备：把车速加起来
      if (sc.prep === 'fast') {
        for (let i = 0; i < 900; i++) {
          p.update(RATE, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: true });
          if (p.speed > 38) break;
        }
        prevX = p.x; prevZ = p.z;
      }

      for (let i = 0; i < sc.steps; i++) {
        p.update(RATE, { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, ...sc.keys });
        if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.offset)) { nan++; break; }
        maxOff = Math.max(maxOff, Math.abs(p.offset));
        maxSpd = Math.max(maxSpd, Math.abs(p.speed));
        const step = Math.hypot(p.x - prevX, p.z - prevZ);
        if (step > maxStepJump) maxStepJump = step;
        prevX = p.x; prevZ = p.z;
        if (i % 6 === 0) {
          const d = nearestDist(t, p.x, p.z);
          if (d > maxTrue) maxTrue = d;
          if (d > road) sawBeyondRoad++;
        }
      }

      // 收尾再量一次，确保不是采样漏掉
      const finalDist = nearestDist(t, p.x, p.z);
      maxTrue = Math.max(maxTrue, finalDist);

      const offBad = maxOff > limit + 0.35;
      const roadBad = maxTrue > road + 0.35;
      if (offBad || roadBad || nan) fails++;
      rows.push({
        track: tk.id, scen: sc.key,
        limit: +limit.toFixed(2), road: +road.toFixed(2),
        maxOff: +maxOff.toFixed(2), maxTrue: +maxTrue.toFixed(2),
        spd: Math.round(maxSpd * 3.6), nan,
        offBad, roadBad, beyond: sawBeyondRoad, jump: +maxStepJump.toFixed(2),
      });
    }
  }
  return { rows, fails, total: rows.length };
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

  const res = await ev(SUITE);
  if (!res) { console.log('!! 套件无返回'); process.exit(1); }

  console.log('赛道 / 场景                 边界  路面 | 实际最大偏移 | 最大车速 | 超出路面采样 | 判定');
  console.log('-'.repeat(96));
  for (const r of res.rows) {
    if (r.err) { console.log(`${r.track}  构建失败: ${r.err}`); continue; }
    const bad = r.offBad || r.roadBad || r.nan;
    const line = `${r.track.padEnd(20)} ${r.scen.padEnd(12)} ${String(r.limit).padStart(5)} ${String(r.road).padStart(5)} | `
      + `${String(r.maxOff).padStart(7)} /${String(r.maxTrue).padStart(7)} | ${String(r.spd).padStart(4)}km/h | `
      + `${String(r.beyond).padStart(6)} | ${bad ? '❌ 越界' : '✅'}`;
    if (bad || VERBOSE) console.log(line);
  }
  console.log('-'.repeat(96));
  console.log(`用例 ${res.total}，失败 ${res.fails} → ${res.fails === 0 ? 'PASS' : 'FAIL'}`);
  process.exitCode = res.fails === 0 ? 0 : 1;
} catch (e) {
  console.error('测试驱动出错:', e.message);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
