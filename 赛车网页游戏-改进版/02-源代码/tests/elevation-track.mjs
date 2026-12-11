#!/usr/bin/env node
/**
 * 立体赛道测试：高度剖面 / 几何连续性 / 高架与隧道结构 / 车辆贴地 /
 * 立交交叉处的投影稳定性 / 坡度物理 / 3D 视图联动。
 *
 * 核心不变量：
 *   1) 任何采样点的高度 ≥ 0，纵坡 ≤ 13%（配置器会把超标的坡自动拉长）；
 *   2) 相邻采样点没有断崖（相邻高差 ≤ 0.30m）；
 *   3) 车辆 y 必须始终等于所在里程的路面高度，否则贴地/相机/胎痕全部错位；
 *   4) 立交上下层的平面重叠必须靠"垂直净高"合法化，且车不能被吸到另一层。
 *
 * 用法：node tests/elevation-track.mjs [html] [--verbose]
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
const PORT = 9380 + Math.floor(Math.random() * 140);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-elev-'));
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
  const zero = () => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
  R.state.phase = 'racing';

  function wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  // 简单循迹：瞄向前方 14m 的行车线，等价于 AI 的转向逻辑
  function drive(p, t, steps, throttle = 1) {
    for (let i = 0; i < steps; i++) {
      const aim = t.pointAt(p.s + 14, t.racingOffsetAt(p.s + 14));
      const des = Math.atan2(aim.z - p.z, aim.x - p.x);
      const steer = Math.max(-1, Math.min(1, wrap(des - p.heading) * 2.6));
      p.update(RATE, { ...zero(), throttle, steer });
    }
  }

  const out = { tracks: [], errors: [] };

  for (const def of R.TRACK_DEFS) {
    R.buildTrack({ ...def, difficulty: 2, laps: 2 });
    const t = R.track;
    const n = t.count;
    const rec = { id: def.id, len: Math.round(t.length), width: t.width };

    // ---- 高度剖面 ----
    let maxY = -Infinity, minY = Infinity, maxGrade = 0, maxDy = 0, nanY = 0;
    for (let i = 0; i < n; i++) {
      const a = t.samples[i], b = t.samples[(i + 1) % n];
      if (!Number.isFinite(a.y)) nanY++;
      maxY = Math.max(maxY, a.y); minY = Math.min(minY, a.y);
      maxDy = Math.max(maxDy, Math.abs(b.y - a.y));
      maxGrade = Math.max(maxGrade, Math.abs(b.y - a.y) / t.step);
    }
    rec.maxY = +maxY.toFixed(2); rec.minY = +minY.toFixed(2);
    rec.maxGrade = +maxGrade.toFixed(3); rec.maxDy = +maxDy.toFixed(3); rec.nanY = nanY;

    // ---- 结构网格 ----
    const names = [];
    t.group.traverse((o) => { if (o.name) names.push(o.name); });
    rec.hasDeck = names.includes('elevation-deck');
    rec.hasPier = names.includes('elevation-pier');
    rec.hasShadow = names.includes('elevation-shadow');
    rec.tunnels = names.filter((x) => x === 'tunnel-shell').length;
    rec.hasHill = names.includes('tunnel-hill');

    // ---- 自身上跨：平面重叠但高差足够 ----
    let over = null;
    for (let i = 0; i < n && !over; i++) {
      for (let j = i + 40; j < n; j += 3) {
        let ds = Math.abs(t.samples[j].s - t.samples[i].s);
        if (t.closed) ds = Math.min(ds, t.length - ds);
        if (ds < 200) continue;
        const d = Math.hypot(t.samples[i].x - t.samples[j].x, t.samples[i].z - t.samples[j].z);
        if (d > t.width * 0.75) continue;
        const dy = Math.abs(t.samples[i].y - t.samples[j].y);
        if (dy < 5) continue;
        over = {
          sLow: t.samples[i].y < t.samples[j].y ? t.samples[i].s : t.samples[j].s,
          sHigh: t.samples[i].y < t.samples[j].y ? t.samples[j].s : t.samples[i].s,
          dy: +dy.toFixed(1), d: +d.toFixed(1),
        };
        break;
      }
    }
    rec.overpass = over;

    // ---- 车辆贴地 ----
    let groundErr = 0, meshErr = 0, maxSpeed = 0;
    for (let k = 1; k <= 8; k++) {
      const s = t.startS + t.length * (k / 9);
      R.player.reset(s, 0);
      drive(R.player, t, 90, k % 3 === 0 ? 1 : 0);
      const gy = t.yAt(R.player.s);
      groundErr = Math.max(groundErr, Math.abs(R.player.y - gy));
      meshErr = Math.max(meshErr, Math.abs(R.player.mesh.position.y - R.player.y));
      maxSpeed = Math.max(maxSpeed, Math.abs(R.player.speed));
    }
    rec.groundErr = +groundErr.toFixed(2);
    rec.meshErr = +meshErr.toFixed(3);
    rec.maxSpeed = Math.round(maxSpeed);

    // ---- 坡度物理：同一段直路上，上坡 3s 比平地慢 ----
    const pick = (wantUp) => {
      for (let i = 0; i < n; i += 3) {
        const p = t.samples[i];
        if (Math.abs(p.k) > 0.006) continue;
        if (wantUp === null) { if (Math.abs(p.slope) < 0.008) return p; }
        else if (wantUp ? p.slope > 0.04 : p.slope < -0.04) {
          // 之后 50m 也得是同一坡向，否则测到的是过渡段
          let ok = true;
          for (let d = 5; d < 50; d += 10) {
            const q = t.at(p.s + d);
            if (wantUp ? q.slope < 0.025 : q.slope > -0.025) { ok = false; break; }
          }
          if (ok) return p;
        }
      }
      return null;
    };
    // 从静止给油 1.25s 比末速：此时风阻还没吃掉差异，坡度带来的 g·sinθ 最明显
    const run = (p) => {
      if (!p) return null;
      R.player.reset(p.s, 0);
      drive(R.player, t, 150, 1);
      return +R.player.speed.toFixed(2);
    };
    const flatS = run(pick(null));
    const upS = run(pick(true));
    const downS = run(pick(false));
    rec.flatSpeed = flatS; rec.upSpeed = upS; rec.downSpeed = downS;

    out.tracks.push(rec);
  }

  // ---- 交叉处：全油门冲过，不允许被吸到另一层 ----
  const icDef = R.TRACK_DEFS.find((d) => d.id === 'interchange-loop');
  let cross = null;
  if (icDef) {
    R.buildTrack({ ...icDef, difficulty: 2, laps: 2 });
    const t = R.track;
    const rec = out.tracks.find((x) => x.id === 'interchange-loop');
    const start = rec.overpass ? rec.overpass.sLow - 90 : t.startS;
    R.player.reset(start, 0);
    let maxOff = 0, bad = 0, minS = Infinity, maxS = -Infinity;
    const rej0 = R.player.projReject || 0;
    for (let i = 0; i < 700; i++) {
      const aim = t.pointAt(R.player.s + 14, t.racingOffsetAt(R.player.s + 14));
      const des = Math.atan2(aim.z - R.player.z, aim.x - R.player.x);
      const steer = Math.max(-1, Math.min(1, wrap(des - R.player.heading) * 2.6));
      R.player.update(RATE, { ...zero(), throttle: 1, steer });
      const off = Math.abs(R.player.offset);
      if (off > maxOff) maxOff = off;
      if (off > t.halfWidth) bad++;
      minS = Math.min(minS, R.player.s); maxS = Math.max(maxS, R.player.s);
    }
    cross = {
      maxOff: +maxOff.toFixed(2), limit: +t.halfWidth.toFixed(2), bad,
      covered: +(Math.abs(R.player.traveled)).toFixed(1),
      rejects: (R.player.projReject || 0) - rej0,
      y: +R.player.y.toFixed(2),
    };
    // ---- 洞体在 3D 视角下必须可见（2D 俯视已移除） ----
    const shown3d = t.overhead ? t.overhead.visible === true : null;
    cross.shown3d = shown3d;
  }

  return { tracks: out.tracks, cross };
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

  const r = await ev(SUITE);
  const rows = [];
  const chk = (id, name, ok, detail) => rows.push({ id, name, ok, detail });

  // E1 剖面合法
  const bad1 = r.tracks.filter((t) => !(t.minY >= -0.01) || t.maxGrade > 0.13 || t.nanY > 0);
  const hi = r.tracks.filter((t) => t.maxY >= 4);
  const ic = r.tracks.find((t) => t.id === 'interchange-loop');
  chk('E1', '高度剖面合法（y≥0、坡度≤13%）', bad1.length === 0 && hi.length >= 7 && (!ic || ic.maxY >= 8),
    bad1.length
      ? bad1.map((t) => `${t.id} minY=${t.minY} grade=${(t.maxGrade * 100).toFixed(1)}%`).join('; ')
      : `${hi.length}/10 条赛道最大高度≥4m，最高 ${Math.max(...r.tracks.map((t) => t.maxY)).toFixed(1)}m，` +
        `最大坡 ${(Math.max(...r.tracks.map((t) => t.maxGrade)) * 100).toFixed(1)}%`);

  // E2 无断崖
  const bad2 = r.tracks.filter((t) => t.maxDy > 0.30);
  chk('E2', '相邻采样点无断崖（Δy≤0.30m）', bad2.length === 0,
    bad2.length ? bad2.map((t) => `${t.id} Δy=${t.maxDy}`).join('; ')
      : `最大相邻高差 ${Math.max(...r.tracks.map((t) => t.maxDy))}m`);

  // E3 结构
  const bridges = r.tracks.filter((t) => t.hasDeck);
  const tunnels = r.tracks.filter((t) => t.tunnels > 0);
  const tunnelCount = r.tracks.reduce((a, t) => a + t.tunnels, 0);
  const bad3 = r.tracks.filter((t) => (t.maxY >= 4 && !t.hasDeck) || (t.tunnels > 0 && !t.hasHill));
  chk('E3', '高架/隧道结构齐全', bad3.length === 0 && bridges.length >= 8 && tunnelCount >= 6,
    bad3.length ? bad3.map((t) => t.id).join('; ')
      : `${bridges.length} 条有高架（桥面/桥墩/${r.tracks.filter((t) => t.hasPier).length} 条带桥墩），` +
        `${tunnels.length} 条有隧道（共 ${tunnelCount} 处，含洞壳与山体）`);

  // E4 车辆贴地
  const bad4 = r.tracks.filter((t) => t.groundErr > 0.5 || t.meshErr > 0.01);
  chk('E4', '车辆始终贴合路面高度', bad4.length === 0,
    bad4.length ? bad4.map((t) => `${t.id} 误差${t.groundErr}/${t.meshErr}`).join('; ')
      : `10 条赛道 80 个测点，最大高差误差 ${Math.max(...r.tracks.map((t) => t.groundErr))}m`);

  // E5 立交上跨
  const icTrack = r.tracks.find((t) => t.id === 'interchange-loop');
  const c = r.cross || {};
  chk('E5', '立体交叉为真上跨且车辆不被吸层',
    !!icTrack && !!icTrack.overpass && c.bad === 0 && c.maxOff <= c.limit + 0.01 && c.rejects <= 2,
    icTrack && icTrack.overpass
      ? `交叉处净高 ${icTrack.overpass.dy}m、平面间距 ${icTrack.overpass.d} m；全油门通过最大偏移 ${c.maxOff}/${c.limit}m，` +
        `越界帧 ${c.bad}，投影拒绝 ${c.rejects}`
      : '未找到上跨交叉');

  // E6 坡度物理
  const slopeTracks = r.tracks.filter((t) => t.upSpeed !== null && t.flatSpeed !== null);
  const uphillOk = slopeTracks.filter((t) => t.upSpeed < t.flatSpeed - 0.4);
  const downhillOk = r.tracks.filter((t) => t.downSpeed !== null && t.flatSpeed !== null && t.downSpeed > t.flatSpeed + 0.4);
  chk('E6', '坡度影响纵向加速（上坡慢/下坡快）',
    slopeTracks.length >= 3 && uphillOk.length === slopeTracks.length && downhillOk.length >= 2,
    `可测 ${slopeTracks.length} 条：上坡更慢 ${uphillOk.length} 条，下坡更快 ${downhillOk.length} 条` +
    (uphillOk.length ? `；例 ${uphillOk[0].id} 平 ${uphillOk[0].flatSpeed}/上 ${uphillOk[0].upSpeed} m/s` : ''));

  // E7 3D 视图
  chk('E7', '洞体在 3D 视角下保持可见', c.shown3d === true,
    `3D 显示=${c.shown3d}`);

  console.log('=== 立体赛道 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id} ${x.name.padEnd(26)} ${x.detail}`);
  }
  if (VERBOSE) {
    console.log('\n逐条：');
    r.tracks.forEach((t) => console.log(`  ${t.id.padEnd(16)} len=${t.len} yMax=${t.maxY} grade=${(t.maxGrade * 100).toFixed(1)}% ` +
      `deck=${t.hasDeck} pier=${t.hasPier} tunnel=${t.tunnels} over=${t.overpass ? t.overpass.dy + 'm' : '-'}`));
  }
  console.log('='.repeat(84));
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
