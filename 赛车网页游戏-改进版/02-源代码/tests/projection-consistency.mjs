#!/usr/bin/env node
/**
 * 投影一致性扫描：把车放在赛道边界上的每一个采样点位置，
 * 检验 track.project() 能否正确反解出原始 s 与 offset。
 *
 * 这是"车能开出墙外"的根因探针：如果边界处的投影会跳到赛道另一段，
 * 那么 offset 会被算成一个小值，撞墙判定永远不触发，车就无限往外开。
 *
 * 用法：node tests/projection-consistency.mjs [html] [--verbose]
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
const PORT = 9550 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-proj-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=800,600', TARGET],
  { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};

const SUITE = String.raw`
(() => {
  const R = window.__race;
  const CAR_W = R.carSpec.width;
  function wrapDiff(a, b, P) { let d = a - b; if (d > P / 2) d -= P; if (d < -P / 2) d += P; return d; }

  const tracks = [];
  R.TRACK_DEFS.forEach((d) => { tracks.push({ id: d.name + '·普通', def: d, diff: 2 }); tracks.push({ id: d.name + '·大师', def: d, diff: 4 }); });
  R.generateTracks(20261124, 4).forEach((d, i) => tracks.push({ id: '生成' + (i + 1), def: d, diff: 3 }));

  const out = [];
  for (const tk of tracks) {
    R.buildTrack({ ...tk.def, difficulty: tk.diff, laps: 2, gateFractions: [0.5] });
    const t = R.track;
    const P = t.length, step = t.step, n = t.count;
    const limit = t.halfWidth - CAR_W / 2;

    let worst = { err: 0 }, bad = 0, tested = 0;
    const samples = [];
    // 沿赛道每 4 个采样点取一次，在左右边界各测一次
    for (let i = 0; i < n; i += 4) {
      const s0 = i * step;
      for (const off of [limit, -limit]) {
        const pt = t.pointAt(s0, off);
        const pr = t.project(pt.x, pt.z, s0);
        const errS = Math.abs(wrapDiff(pr.s, s0, P));
        const errO = Math.abs(pr.offset - off);
        tested++;
        // 反解出的 s 偏移超过 3m，或横向偏移误差超过 1m，即视为投影失真
        if (errS > 3 || errO > 1) {
          bad++;
          if (errS > worst.err) worst = { err: errS, off, s: s0, gotS: pr.s, errO, k: t.samples[i].k };
          if (samples.length < 40) samples.push({ s: +s0.toFixed(0), off, errS: +errS.toFixed(1), errO: +errO.toFixed(2) });
        }
      }
    }
    out.push({ id: tk.id, n, P: +P.toFixed(0), limit: +limit.toFixed(1), tested, bad,
               worst: worst.err ? { err: +worst.err.toFixed(1), atS: +worst.s.toFixed(0), off: +worst.off.toFixed(1), gotS: +worst.gotS.toFixed(0) } : null,
               rate: +((bad / tested) * 100).toFixed(1), samples });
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
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  });
  await send('Runtime.enable');
  await sleep(3500);
  if (!(await ev('!!window.__race'))) { console.log('!! 调试接口未挂载'); process.exit(1); }

  const res = await ev(SUITE);
  console.log('赛道                 采样点  周长  边界  测点   失真   失真率  最坏偏差');
  console.log('-'.repeat(82));
  let totalBad = 0, totalAll = 0;
  for (const r of res) {
    totalBad += r.bad; totalAll += r.tested;
    const flag = r.bad > 0 ? '❌' : '✅';
    console.log(`${r.id.padEnd(18)} ${String(r.n).padStart(6)} ${String(r.P).padStart(5)} ${String(r.limit).padStart(5)} ${String(r.tested).padStart(6)} ${String(r.bad).padStart(6)} ${String(r.rate + '%').padStart(7)}  ${r.worst ? `s=${r.worst.atS} 偏 ${r.worst.err}m` : '-'} ${flag}`);
    if (VERBOSE && r.samples.length) {
      r.samples.slice(0, 6).forEach((x) => console.log(`      s=${x.s} off=${x.off} → errS=${x.errS}m errOff=${x.errO}`));
    }
  }
  console.log('-'.repeat(82));
  console.log(`边界测点 ${totalAll} 个，投影失真 ${totalBad} 个（${(totalBad / totalAll * 100).toFixed(1)}%）`);
  process.exitCode = totalBad === 0 ? 0 : 1;
} catch (e) {
  console.error('驱动出错:', e.message);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
