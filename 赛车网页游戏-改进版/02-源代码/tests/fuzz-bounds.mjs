#!/usr/bin/env node
/**
 * 边界模糊测试：随机输入长时间驾驶（含与对手车的碰撞），
 * 逐帧用"到中心线的暴力最近距离"检验车辆是否真的离开了路面。
 *
 * 与 bounds-track.mjs 的区别：那个是定向场景（我能想到的），这个是随机探索，
 * 用来发现"我没想到的"触发路径。
 *
 * 用法：node tests/fuzz-bounds.mjs [html] [--rounds=N]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const ROUNDS = Number((process.argv.find((a) => a.startsWith('--rounds=')) || '--rounds=8').split('=')[1]);
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9450 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-fuzz-'));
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
((ROUNDS) => {
  const R = window.__race;
  const RATE = 1 / 120;
  const CAR_W = R.carSpec.width;

  // 确定性随机，保证失败可复现
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function nearestDist(t, x, z) {
    let best = Infinity; const S = t.samples, n = t.count;
    for (let i = 0; i < n; i++) {
      const dx = x - S[i].x, dz = z - S[i].z, d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  const tracks = [];
  R.TRACK_DEFS.forEach((d) => { tracks.push({ id: d.name + '·普通', def: d, diff: 2 }); tracks.push({ id: d.name + '·大师', def: d, diff: 4 }); });
  R.generateTracks(20261124, 4).forEach((d, i) => tracks.push({ id: '生成' + (i + 1), def: d, diff: 3 }));

  const out = [];
  for (const tk of tracks) {
    R.buildTrack({ ...tk.def, difficulty: tk.diff, laps: 2, gateFractions: [0.5] });
    const t = R.track;
    const road = t.halfWidth, limit = t.halfWidth - CAR_W / 2;
    let worst = 0, worstInfo = null, violations = 0, steps = 0;

    for (let r = 0; r < ROUNDS; r++) {
      const rnd = mulberry32(1000 + r);
      R.resetRace();
      R.player.reset(t.startS - 14, -4.2);
      R.rival.reset(t.startS - 14, 4.2);
      R.state.phase = 'racing';

      // 输入按 0.3s 一段保持，模拟真实按键
      let seg = 0, inp = null, inp2 = null;
      for (let i = 0; i < 2400; i++) {
        if (seg-- <= 0) {
          seg = 18 + Math.floor(rnd() * 42);
          inp = {
            throttle: rnd() < 0.78 ? 1 : 0,
            brake: rnd() < 0.18 ? 1 : 0,
            steer: [-1, -1, 0, 1, 1][Math.floor(rnd() * 5)],
            handbrake: rnd() < 0.22,
            nitro: rnd() < 0.3,
          };
          inp2 = { throttle: rnd() < 0.7 ? 1 : 0, brake: 0, steer: [-1, 0, 1][Math.floor(rnd() * 3)], handbrake: false, nitro: false };
        }
        R.player.update(RATE, inp);
        R.rival.update(RATE, inp2);
        // 复现 stepPhysics 里的碰撞顺序
        R.player.collideWith(R.rival);
        steps++;

        if (i % 4 === 0) {
          const d = nearestDist(t, R.player.x, R.player.z);
          if (d > worst) { worst = d; worstInfo = { round: r, step: i, sp: Math.round(R.player.speed * 3.6), off: +R.player.offset.toFixed(1) }; }
          if (d > road + 0.35) violations++;
        }
        if (!Number.isFinite(R.player.x)) { violations += 999; break; }
      }
    }
    out.push({ id: tk.id, road: +road.toFixed(1), limit: +limit.toFixed(1), steps,
               worst: +worst.toFixed(2), violations, worstInfo,
               rej: R.player.projReject || 0, onSand: R.player.onSand, onGrass: R.player.onGrass });
  }
  return out;
})`;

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

  const res = await ev(`${SUITE}(${ROUNDS})`);
  console.log('赛道                 路面  极限  总步数   最大偏离  超路面帧   投影跳变  判定');
  console.log('-'.repeat(88));
  let bad = 0;
  for (const r of res) {
    const ok = r.violations === 0 && r.worst <= r.road + 0.35;
    if (!ok) bad++;
    console.log(`${r.id.padEnd(18)} ${String(r.road).padStart(5)} ${String(r.limit).padStart(5)} ${String(r.steps).padStart(7)} ${String(r.worst).padStart(9)} ${String(r.violations).padStart(8)} ${String(r.rej).padStart(8)}  ${ok ? '✅' : '❌ 越界'}`
      + (ok || !r.worstInfo ? '' : `  ← 第${r.worstInfo.round}轮@${r.worstInfo.step}步 ${r.worstInfo.sp}km/h off=${r.worstInfo.off}`));
  }
  console.log('-'.repeat(88));
  console.log(`赛道 ${res.length} 条，越界 ${bad} 条 → ${bad === 0 ? 'PASS' : 'FAIL'}`);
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
