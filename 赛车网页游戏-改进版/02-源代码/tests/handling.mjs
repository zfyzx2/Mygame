#!/usr/bin/env node
/**
 * 驾驶手感回归测试（阶段一）
 *
 * 覆盖：撞墙分级（擦墙/斜撞/正面/连续贴墙）、入漂冲量符号、转向连续性、
 *      漂移伺服契约、地面状态接线、HUD 速度口径。
 *
 * 判据尽量不依赖被测代码的派生量：
 *   - 位移类用 x/z 差分（世界坐标事实），不读 traveled / offset
 *   - 速度类用 hypot(vx,vz)（速度向量事实），不读 player.speed
 *   - 侧滑角自己用 atan2(vLat, vFwd) 算，不读 slipDeg（G10 除外，它就是要验 slipDeg）
 *
 * 用法：node tests/handling.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9200 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-hnd-'));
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

const SUITE = String.raw`
(() => {
  const R = window.__race;
  const RATE = 1 / 120;
  const KMH = 1 / 3.6;
  const res = [];
  const push = (id, name, ok, detail) => res.push({ id, name, ok, detail });

  // 长直道测试赛道：外圈约 2.6km，两条 1200m 直道
  R.buildTrack({
    name: '测试长直道', subtitle: '', difficulty: 1, baseWidth: 34, width: 34,
    laps: 2, smooth: 1500, scale: 1, gateFractions: [0.5],
    points: [[0, 0], [300, 0], [600, 0], [900, 0], [1200, 0], [1260, 30], [1260, 90],
      [1200, 120], [900, 120], [600, 120], [300, 120], [0, 120], [-60, 90], [-60, 30]],
  });
  const t = R.track;
  const p = R.player;
  const limit = t.halfWidth - R.carSpec.width / 2;

  // 找最长直道的中点 s
  let bestS = 0, bestRun = 0;
  for (let i = 0; i < t.count; i++) {
    if (Math.abs(t.samples[i].k) > 8e-4) continue;
    let run = 0;
    while (run < 200 && Math.abs(t.samples[(i + run) % t.count].k) < 8e-4) run++;
    if (run > bestRun) { bestRun = run; bestS = i + Math.floor(run / 2); }
  }
  const STRAIGHT_S = bestS * t.step;

  const zero = () => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false });
  const speedOf = () => Math.hypot(p.vx, p.vz);
  const mySlipDeg = () => {
    const h = p.heading;
    const vF = p.vx * Math.cos(h) + p.vz * Math.sin(h);
    const vL = p.vx * -Math.sin(h) + p.vz * Math.cos(h);
    if (Math.hypot(p.vx, p.vz) < 3) return 0;
    return Math.abs(Math.atan2(vL, vF)) * 180 / Math.PI;
  };

  /** 把车放到 s 处、offset 处，并给一个与赛道切线成 angDeg 的速度（朝 offset 的相反侧） */
  function place(s, off, speed, angDeg, extra) {
    p.reset(s, off);
    p.driveMode = 'drift'; // 旧用例默认验漂移物理；抓地专项会显式切换
    const pt = t.pointAt(s, 0);
    const h = pt.heading;
    const tx = Math.cos(h), tz = Math.sin(h);
    const nx = -tz, nz = tx;              // 指向 +offset
    const side = off <= 0 ? -1 : 1;        // 朝墙方向（-offset 一侧）
    const a = angDeg * Math.PI / 180;
    p.vx = speed * (Math.cos(a) * tx + Math.sin(a) * side * nx);
    p.vz = speed * (Math.cos(a) * tz + Math.sin(a) * side * nz);
    p.heading = Math.atan2(p.vz, p.vx);
    p.steer = 0;
    p.nitro = 0;
    p.driftTimer = 0; p.drifting = false; p.slipAngle = 0;
    Object.assign(p, extra || {});
  }
  function run(steps, input) {
    for (let i = 0; i < steps; i++) p.update(RATE, { ...zero(), ...input });
  }
  function measure(fn) {
    const x0 = p.x, z0 = p.z;
    let path = 0, px = p.x, pz = p.z;
    fn();
    return { dist: Math.hypot(p.x - x0, p.z - z0), path, x0, z0 };
  }

  // ---------- G1 0° 平行擦墙也必须在首次接触保留 30%，HUD 当帧同步 ----------
  {
    const v0 = 120 * KMH;
    place(STRAIGHT_S - 150, -(limit + 0.02), v0, 0);
    p.update(RATE, zero());
    if (typeof R.updateHUD === 'function') R.updateHUD();
    const truth = speedOf();
    const ratio = truth / v0;
    const shown = Number((document.getElementById('hud-speed') || {}).textContent || 0);
    const hudMatch = shown === Math.round(truth / KMH) && Math.abs((p.groundSpeed || 0) - truth) < 1e-6;
    const ok = Math.abs(ratio - 0.30) < 0.015 && p.wallHits === 1 && hudMatch;
    push('G1', '0° 擦墙保留 30% + HUD 同步', ok,
      '保留 ' + (ratio * 100).toFixed(1) + '%，撞击 ' + p.wallHits + ' 次，HUD ' + shown + ' / 真实 ' + Math.round(truth / KMH) + 'km/h');
  }

  // ---------- G1b 70° 是分界：69° 保留 30%，70° 保留 10% ----------
  {
    const hitAt = (angle) => {
      const v0 = 120 * KMH;
      place(STRAIGHT_S - 150, -(limit + 0.02), v0, angle);
      p.update(RATE, zero());
      return speedOf() / v0;
    };
    const r69 = hitAt(69), r70 = hitAt(70);
    const ok = Math.abs(r69 - 0.30) < 0.015 && Math.abs(r70 - 0.10) < 0.015;
    push('G1b', '69°/70° 角度分界准确', ok,
      '69° 保留 ' + (r69 * 100).toFixed(1) + '%，70° 保留 ' + (r70 * 100).toFixed(1) + '%');
  }

  // ---------- G2 同一次贴墙 3s 只扣一次，且可正常重新加速 ----------
  {
    const v0 = 120 * KMH;
    place(STRAIGHT_S - 200, -(limit + 0.02), v0, 0);
    const x0 = p.x, z0 = p.z;
    p.update(RATE, { ...zero(), throttle: 1 });
    const firstRatio = speedOf() / v0;
    run(360, { throttle: 1, steer: 0 });
    const dist = Math.hypot(p.x - x0, p.z - z0);
    const v1 = speedOf();
    const ok = Math.abs(firstRatio - 0.30) < 0.015 && p.wallHits === 1 && v1 >= 60 * KMH && dist >= 12;
    push('G2', '连续贴墙只扣一次且能加速', ok,
      '首次保留 ' + (firstRatio * 100).toFixed(1) + '%，3s 撞击 ' + p.wallHits + ' 次，末速 ' + (v1 / KMH).toFixed(0) + 'km/h');
  }

  // ---------- G2b 离开墙面后再次接触，才允许第二次扣速 ----------
  {
    // 一旦状态变为离墙就立刻反向，避免持续转向又绕回墙面而漏掉"已离开"瞬间。
    let escaped = false, escapeFrames = 0;
    for (let i = 0; i < 600; i++) {
      p.update(RATE, { ...zero(), throttle: 1, steer: 1 });
      escapeFrames = i + 1;
      if (!p.wallContact) { escaped = true; break; }
    }
    const oldHits = p.wallHits;
    let rehit = false, ratio = 1, frames = 0;
    for (let i = 0; i < 600; i++) {
      const before = speedOf();
      p.update(RATE, { ...zero(), throttle: 1, steer: -1 });
      frames = i + 1;
      if (p.wallHits > oldHits) {
        rehit = true;
        ratio = speedOf() / Math.max(0.01, before);
        break;
      }
    }
    const ok = escaped && oldHits === 1 && rehit && p.wallHits === oldHits + 1 && ratio <= 0.42;
    push('G2b', '离墙后重撞才再次扣速', ok,
      '离开=' + escaped + ' (' + (escapeFrames * RATE).toFixed(2) + 's)，再次撞击=' + rehit
      + '，总次数 ' + p.wallHits + '，当次保留 ' + (ratio * 100).toFixed(1) + '%');
  }

  // ---------- G3 斜撞要有代价（上界防"改到不疼"） ----------
  {
    const v0 = 200 * KMH;
    place(STRAIGHT_S - 150, -(limit - 2.0), v0, 45);
    run(120, { throttle: 1 });
    const v1 = speedOf();
    const ratio = v1 / v0;
    const ok = ratio >= 0.30 && ratio <= 0.62;
    push('G3', '斜撞 45° 代价合理', ok, '保留 ' + (ratio * 100).toFixed(0) + '% (需 30%~62%)');
  }

  // ---------- G4 正撞当帧保留 10%，随后允许立即重新加速 ----------
  {
    const v0 = 150 * KMH;
    place(STRAIGHT_S - 60, -(limit + 0.02), v0, 90);
    p.update(RATE, { ...zero(), throttle: 1 });
    const afterHit = speedOf();
    run(119, { throttle: 1 });
    const v1 = speedOf();
    const ok = Math.abs(afterHit / v0 - 0.10) < 0.015 && v1 > afterHit + 5 * KMH;
    push('G4', '正撞保留 10% 且能加速', ok,
      '当帧 ' + (afterHit / KMH).toFixed(0) + 'km/h，1s ' + (v1 / KMH).toFixed(0) + 'km/h');
  }

  // ---------- G5 撞后能脱困（先倒车再前进，验证转向与加速不被撞墙锁死） ----------
  {
    run(90, { brake: 1 });
    const x0 = p.x, z0 = p.z;
    let pathLen = 0, px = p.x, pz = p.z;
    for (let i = 0; i < 480; i++) {
      p.update(RATE, { ...zero(), throttle: 1, steer: 1 });
      pathLen += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z;
    }
    const d = Math.hypot(p.x - x0, p.z - z0);
    push('G5', '撞后能脱困开走', d > 10,
      '脱困位移 ' + d.toFixed(1) + 'm / 路径 ' + pathLen.toFixed(1) + 'm (需>10)，末速 '
      + (speedOf() / KMH).toFixed(0) + 'km/h，碰撞锁胎=' + p.collisionLock.toFixed(2));
  }

  // ---------- G5b 刹车/手刹优先于油门，松开后当帧恢复动力 ----------
  {
    place(STRAIGHT_S - 300, 0, 80 * KMH, 0);
    const start = speedOf();
    p.update(RATE, { ...zero(), throttle: 1, handbrake: true });
    const shortHold = speedOf();
    run(59, { throttle: 1, handbrake: true });
    const longHold = speedOf();
    const longDrive = p.longAccel;
    p.update(RATE, { ...zero(), throttle: 1 });
    const resumed = speedOf();
    const resumedDrive = p.longAccel;
    p.update(RATE, { ...zero(), throttle: 1, brake: 1 });
    const braked = speedOf();
    p.update(RATE, { ...zero(), throttle: 1 });
    const brakeReleased = speedOf();
    // 长按手刹允许自身拖速，但驱动加速度必须为 0；松开后驱动与速度都要立即回升。
    const ok = Math.abs(shortHold - start) < 0.02 && longHold <= start + 0.02
      && Math.abs(longDrive) < 1e-6 && resumedDrive > 0
      && resumed > longHold + 0.05 && braked < resumed - 0.1 && brakeReleased > braked;
    push('G5b', '手刹/刹车断油且松开恢复', ok,
      '短/长按速度增量=' + ((shortHold - start) * 3.6).toFixed(2) + '/'
      + ((longHold - start) * 3.6).toFixed(2) + 'km/h，松手刹增量='
      + ((resumed - longHold) * 3.6).toFixed(2) + '，刹车增量='
      + ((braked - resumed) * 3.6).toFixed(2) + '，松刹车增量='
      + ((brakeReleased - braked) * 3.6).toFixed(2));
  }

  // ---------- G6 转向无断崖（180 → 200 不得突变） ----------
  {
    const latAt = (kmh) => {
      place(STRAIGHT_S - 100, 0, kmh * KMH, 0);
      const h0 = p.heading;
      run(60, { throttle: 1, steer: 1 });
      const v = speedOf();
      const dpsi = Math.abs(p.heading - h0);
      return v * dpsi / 0.5; // m/s^2
    };
    const a180 = latAt(180), a200 = latAt(200);
    const ratio = a200 / a180;
    const ok = ratio <= 1.15;
    push('G6', '180→200 无抓地断崖', ok,
      'a_lat 180=' + a180.toFixed(1) + ' 200=' + a200.toFixed(1) + ' 比值 ' + ratio.toFixed(2) + ' (需≤1.15)');
  }

  // ---------- G7 横摆速率随速度不得上升（正常过弯不应被误判为漂移而突然变灵） ----------
  {
    const wAt = (kmh) => {
      place(STRAIGHT_S - 300, 0, kmh * KMH, 0);
      const h0 = p.heading;
      run(36, { throttle: 1, steer: 1 });
      let d = p.heading - h0;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return Math.abs(d) / (36 * RATE);
    };
    const speeds = [100, 140, 180, 220, 260, 300];
    const ws = speeds.map(wAt);
    let ok = true, worst = 0, where = '';
    for (let i = 1; i < ws.length; i++) {
      const r = ws[i] / ws[i - 1];
      if (r > 1.08) { ok = false; if (r > worst) { worst = r; where = speeds[i - 1] + '→' + speeds[i]; } }
    }
    push('G7', '横摆速率随速度单调不升', ok,
      'ω=' + ws.map((x) => x.toFixed(3)).join('/') + (ok ? '' : '  反升 ' + where + ' ×' + worst.toFixed(2)));
  }

  // ---------- G8 入漂冲量符号应与横摆相反 ----------
  {
    place(STRAIGHT_S - 120, 0, 108 * KMH, 0);
    const h0 = p.heading;
    const vL0 = p.vx * -Math.sin(p.heading) + p.vz * Math.cos(p.heading);
    // 点手刹起漂 + 打方向
    run(3, { throttle: 1, steer: 1, handbrake: true });
    const dpsi = p.heading - h0;
    const vL1 = p.vx * -Math.sin(h0) + p.vz * Math.cos(h0);
    const dvL = vL1 - vL0;
    const ok = Math.sign(dvL) === -Math.sign(dpsi) && Math.abs(dvL) > 0.05;
    push('G8', '入漂冲量方向正确', ok,
      'ΔvLat=' + dvL.toFixed(2) + ' Δψ=' + dpsi.toFixed(4) + ' (需反号)');
  }

  // ---------- G9 起漂不抖（侧滑角单调爬升） ----------
  {
    place(STRAIGHT_S - 140, 0, 108 * KMH, 0);
    let prev = null, flips = 0, lastSign = 0;
    for (let i = 0; i < 72; i++) {
      p.update(RATE, { ...zero(), throttle: 1, steer: 1, handbrake: i < 6 });
      const s = mySlipDeg();
      if (prev !== null) {
        const d = s - prev;
        if (Math.abs(d) > 0.02) {
          const sg = Math.sign(d);
          if (lastSign !== 0 && sg !== lastSign) flips++;
          lastSign = sg;
        }
      }
      prev = s;
    }
    push('G9', '起漂 0.6s 侧滑不来回抖', flips <= 1, '方向翻转 ' + flips + ' 次 (需≤1)');
  }

  // ---------- G10 漂移角度回归护栏（固定协议：既不能塌成 5°，也不能炸到 120°） ----------
  {
    place(STRAIGHT_S - 160, 0, 54 * KMH, 0);
    run(120, { throttle: 1, steer: 1, handbrake: true });
    const slip1 = mySlipDeg();
    run(60, { throttle: 1, steer: 1 });
    const slip15 = mySlipDeg();
    const ok = slip1 >= 20 && slip1 <= 75 && slip15 >= 12 && slip15 <= 90;
    push('G10', '漂移角度落在可感知区间', ok,
      '1.0s ' + slip1.toFixed(1) + '° (需20~75)，1.5s ' + slip15.toFixed(1) + '° (需12~90)');
  }

  // ---------- G11 地面状态接线 ----------
  {
    place(STRAIGHT_S - 20, 0, 20, 0);
    p.update(RATE, zero());
    const isBool = typeof p.onGrass === 'boolean';
    let hudOk = false;
    if (isBool && typeof R.updateHUD === 'function') {
      p.onGrass = true;
      R.updateHUD();
      const el = document.getElementById('hud-surface');
      hudOk = !!el && el.textContent === '草地';
      p.onGrass = false;
    }
    push('G11', 'onGrass 接线与 HUD 提示', isBool && hudOk,
      'typeof=' + typeof p.onGrass + ' HUD=' + (hudOk ? '草地' : '无'));
  }

  // ---------- G12 HUD 速度用合速度（漂移时读数不应崩塌） ----------
  {
    place(STRAIGHT_S - 40, 0, 60 * KMH, 0);
    // 让速度方向与车头差 50°，模拟大侧滑
    const sp = Math.hypot(p.vx, p.vz);
    p.heading = Math.atan2(p.vz, p.vx) + 50 * Math.PI / 180;
    p.update(RATE, zero());            // 刷新 groundSpeed
    if (typeof R.updateHUD === 'function') R.updateHUD();
    const shown = Number((document.getElementById('hud-speed') || {}).textContent || 0);
    const truth = Math.hypot(p.vx, p.vz) / KMH;
    const ok = truth > 5 && Math.abs(shown - truth) / truth <= 0.06;
    push('G12', 'HUD 速度用合速度', ok, '读数 ' + shown + ' km/h，真实 ' + truth.toFixed(0) + ' km/h');
  }

  // ---------- G13 起漂必须"手刹 + 方向"组合，两种先后均可，间隔上限 0.7s ----------
  {
    const GAP_OK = 82;    // 0.6917s < 0.7s
    const GAP_BAD = 84;   // 0.7083s > 0.7s
    const tryEnter = (first, gapFrames) => {
      place(STRAIGHT_S - 700, 0, 45 * KMH, 0);
      if (first === 'hand') {
        run(1, { throttle: 1, handbrake: true });
        run(gapFrames, { throttle: 1 });
        run(2, { throttle: 1, steer: 1 });
      } else {
        run(1, { throttle: 1, steer: 1 });
        run(gapFrames, { throttle: 1, steer: 1 });
        run(2, { throttle: 1, steer: 1, handbrake: true });
      }
      return p.drifting;
    };
    const handOk = tryEnter('hand', GAP_OK);
    const handBad = tryEnter('hand', GAP_BAD);
    const steerOk = tryEnter('steer', GAP_OK);
    const steerBad = tryEnter('steer', GAP_BAD);
    const ok = handOk && !handBad && steerOk && !steerBad;
    push('G13', '起漂双向 0.7s 窗口', ok,
      '手刹→方向 ' + (handOk ? '0.69s 入漂' : '0.69s 未入漂') + ' / ' + (handBad ? '0.71s 入漂' : '0.71s 未入漂')
      + '；方向→手刹 ' + (steerOk ? '0.69s 入漂' : '0.69s 未入漂') + ' / ' + (steerBad ? '0.71s 入漂' : '0.71s 未入漂'));
  }

  // ---------- G14 不按手刹：任何转向都不能进入漂移 ----------
  {
    place(STRAIGHT_S - 700, 0, 110 * KMH, 0);
    let everDrift = false, maxSlip = 0;
    for (let i = 0; i < 240; i++) {
      p.update(RATE, { ...zero(), throttle: 1, steer: 1 });
      if (p.drifting || p.driftTimer > 0) everDrift = true;
      maxSlip = Math.max(maxSlip, mySlipDeg());
    }
    push('G14', '无手刹无法进入漂移', !everDrift,
      '2s 内漂移=' + everDrift + '，最大侧滑 ' + maxSlip.toFixed(1) + '°（仍可出现打滑）');
  }

  // ---------- G15 抓地跑法禁漂，但打滑等负面状态保留 ----------
  {
    place(STRAIGHT_S - 700, 0, 45 * KMH, 0);
    p.driveMode = 'grip'; // place() 默认恢复漂移跑法，抓地用例必须在它之后设置
    run(1, { throttle: 1, handbrake: true });
    run(4, { throttle: 1, steer: 1, handbrake: true });
    run(30, { throttle: 1, steer: 1 });
    const noDrift = !p.drifting && p.driftTimer === 0;

    // 人为制造 40° 侧滑：抓地模式仍应识别打滑/擦胎，而不是变成"焊在地上"
    place(STRAIGHT_S - 700, 0, 60 * KMH, 0);
    p.driveMode = 'grip';
    p.heading += 40 * Math.PI / 180;
    p.update(RATE, zero());
    const slipKept = p.slipping || p.sliding || p.slipDeg > 9;
    p.driveMode = 'drift';
    push('G15', '抓地禁漂但保留打滑', noDrift && slipKept,
      '抓地起漂=' + !noDrift + '，侧滑 ' + p.slipDeg.toFixed(1) + '°（打滑识别=' + slipKept + '）');
  }

  // ---------- G16 反打退出时间由漂移属性决定，且不超过 1 秒 ----------
  {
    place(STRAIGHT_S - 700, 0, 120 * KMH, 0);
    run(6, { throttle: 1, steer: 1, handbrake: true });
    run(2, { throttle: 1, steer: 1 });
    const entered = p.drifting;
    const win = p.driftHold;
    let frames = 0;
    // 保持手刹让漂移本身不因侧滑耗尽而先结束，只观察反打窗口
    while (p.drifting && frames < 400) {
      p.update(RATE, { throttle: 1, steer: -1, handbrake: true });
      frames++;
    }
    const dur = frames * RATE;
    // 超时后只动方向不得重新入漂
    let resumed = false;
    for (let i = 0; i < 60; i++) {
      p.update(RATE, { ...zero(), throttle: 1, steer: i % 2 ? 1 : -1, handbrake: true });
      if (p.drifting) resumed = true;
    }
    const ok = entered && win <= 1.0001 && Math.abs(dur - win) <= 0.02 && !resumed;
    push('G16', '反打退出窗口 ≤1s', ok,
      '窗口 ' + win.toFixed(2) + 's，实测退出 ' + dur.toFixed(2) + 's，仅方向复漂=' + resumed);
  }

  // ---------- G17 反打窗口内回正可继续漂移 ----------
  {
    place(STRAIGHT_S - 700, 0, 120 * KMH, 0);
    run(6, { throttle: 1, steer: 1, handbrake: true });
    run(2, { throttle: 1, steer: 1 });
    const win = p.driftHold;
    const half = Math.max(2, Math.floor((win * 0.5) / RATE));
    run(half, { throttle: 1, steer: -1, handbrake: true });
    const midway = p.drifting && p.counterSteerTimer > 0;
    run(3, { throttle: 1, steer: 1, handbrake: true });
    const recovered = p.drifting && p.counterSteerTimer === 0;
    push('G17', '回正取消反打计时', midway && recovered,
      '反打中=' + midway + '，回正后仍漂移=' + p.drifting + '，反打计时=' + p.counterSteerTimer.toFixed(2));
  }

  // ---------- G18 漂移属性映射：窗口 0.25~1.0s，属性越高越久 ----------
  {
    const holds = R.CARS.map((c) => c.driftHold);
    const lo = Math.min(...holds), hi = Math.max(...holds);
    const rangeOk = lo >= 0.2499 && hi <= 1.0001 && hi - lo > 0.1;
    const modesOk = R.CARS.every((c) => c.recommendedMode === 'drift' || c.recommendedMode === 'grip')
      && R.CARS.some((c) => c.recommendedMode === 'drift')
      && R.CARS.some((c) => c.recommendedMode === 'grip');

    const measure = (holdValue) => {
      p.driftHold = holdValue;
      place(STRAIGHT_S - 700, 0, 120 * KMH, 0);
      run(6, { throttle: 1, steer: 1, handbrake: true });
      run(2, { throttle: 1, steer: 1 });
      let n = 0;
      while (p.drifting && n < 400) {
        p.update(RATE, { throttle: 1, steer: -1, handbrake: true });
        n++;
      }
      return n * RATE;
    };
    const lowDur = measure(lo), highDur = measure(hi);
    p.driftHold = (p.spec && p.spec.driftHold) || 0.55;
    const ok = rangeOk && modesOk && highDur > lowDur + 0.1;
    push('G18', '漂移属性决定反打窗口', ok,
      '窗口 ' + lo.toFixed(2) + '~' + hi.toFixed(2) + 's，低/高属性实测 ' + lowDur.toFixed(2)
      + '/' + highDur.toFixed(2) + 's，推荐跑法齐全=' + modesOk);
  }

  // ---------- G19 抓地跑法：刹车/手刹充电，原地不充，电量可喷 ----------
  {
    place(STRAIGHT_S - 500, 0, 80 * KMH, 0);
    p.driveMode = 'grip';
    p.nitro = 0;
    run(60, { brake: 1 });
    const brakeCharge = p.nitro;

    place(STRAIGHT_S - 500, 0, 80 * KMH, 0);
    p.driveMode = 'grip';
    p.nitro = 0;
    run(60, { handbrake: true });
    const handCharge = p.nitro;

    place(STRAIGHT_S - 500, 0, 0, 0);
    p.driveMode = 'grip';
    p.nitro = 0;
    run(60, { brake: 1 });
    const idleCharge = p.nitro;

    place(STRAIGHT_S - 500, 0, 80 * KMH, 0);
    p.driveMode = 'drift';
    p.nitro = 0;
    run(60, { brake: 1 });
    const driftModeCharge = p.nitro;

    place(STRAIGHT_S - 500, 0, 60 * KMH, 0);
    p.driveMode = 'grip';
    p.nitro = 60;
    run(36, { throttle: 1, nitro: true });
    const canBoost = p.nitroActive || p.nitroBoosting;
    const ok = brakeCharge > 8 && handCharge > 4 && idleCharge === 0 && driftModeCharge === 0 && canBoost;
    push('G19', '抓地充电与电量喷发', ok,
      '刹车 +' + brakeCharge.toFixed(0) + ' / 手刹 +' + handCharge.toFixed(0)
      + ' / 原地 +' + idleCharge.toFixed(0) + ' / 漂移模式 +' + driftModeCharge.toFixed(0)
      + ' / 可喷=' + canBoost);
    p.driveMode = 'drift';
  }

  // ---------- G20 HUD 电量标签与选车跑法面板 ----------
  {
    p.driveMode = 'grip';
    R.updateHUD();
    const label = document.getElementById('nitro-label');
    const gripLabel = label ? label.textContent.trim() : '';
    p.driveMode = 'drift';
    R.updateHUD();
    const driftLabel = label ? label.textContent.trim() : '';

    const solo = document.getElementById('drive-mode-solo');
    const pickBtns = solo ? solo.querySelectorAll('[data-mode]') : [];
    const hasRecommend = !!(solo && solo.querySelector('.drive-mode-recommend'));
    let persisted = null;
    if (pickBtns.length === 2) {
      const gripBtn = solo.querySelector('[data-mode="grip"]');
      if (gripBtn) gripBtn.click();
      try {
        // 新存档为单档 race_save；保留旧 key 回退，兼容未迁移的环境
        const raw = JSON.parse(localStorage.getItem('race_save') || 'null');
        const legacy = JSON.parse(localStorage.getItem('race_settings') || '{}');
        persisted = (raw && raw.settings && raw.settings.driveModes) || legacy.driveModes || {};
      } catch (err) { persisted = {}; }
      const driftBtn = solo.querySelector('[data-mode="drift"]');
      if (driftBtn) driftBtn.click();
    }
    const carId = R.CARS[R.state.carIndex].id;
    const duoOk = [1, 2].every((n) => {
      const el = document.getElementById('duo-mode-' + n);
      return !!el && el.querySelectorAll('[data-mode]').length === 2;
    });
    const ok = gripLabel === '电量' && driftLabel === 'N2O'
      && pickBtns.length === 2 && hasRecommend && persisted && persisted[carId] === 'grip' && duoOk;
    push('G20', '电量HUD与跑法选择', ok,
      'HUD=' + gripLabel + '/' + driftLabel + '，按钮=' + pickBtns.length
      + '，推荐标记=' + hasRecommend + '，存档=' + (persisted ? persisted[carId] : '无') + '，双人面板=' + duoOk);
  }

  return res;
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

  const rows = await ev(SUITE);
  console.log('=== 驾驶手感用例 ===');
  let bad = 0;
  for (const r of rows) {
    if (!r.ok) bad++;
    console.log(`${r.ok ? '  [OK]' : '  [!!]'} ${r.id.padEnd(4)} ${r.name.padEnd(26)} ${r.detail}`);
  }
  console.log('='.repeat(80));
  console.log(`用例 ${rows.length}，失败 ${bad} → ${bad === 0 ? 'PASS' : 'FAIL'}`);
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
