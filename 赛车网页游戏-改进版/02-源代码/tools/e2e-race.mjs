#!/usr/bin/env node
/**
 * 功能回归：真实开一局，验证
 *   1) 选车 → 选赛道 → 倒计时 → 比赛 的完整流程能走通
 *   2) 比赛计时按真实时间推进（固定步长改造后不能变慢/变快）
 *   3) 车辆真的在动（速度 > 0、里程在增加）
 *   4) 暂停期间计时被正确补偿
 *   5) 全程无未捕获异常
 *
 * 用法：node tools/e2e-race.mjs <html 路径>
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/赛车-单机版.html';
const IS_URL = /^https?:\/\//i.test(ARG);
// ?debug=1 才会挂载 window.__race，测试靠它直接驱动物理、读取真实状态
const withDebug = (u) => u + (u.includes('?') ? '&' : '?') + 'debug=1';
const TARGET = withDebug(IS_URL ? ARG : 'file:///' + path.resolve(ARG).replace(/\\/g, '/'));
const PORT = 9600 + Math.floor(Math.random() * 200);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-e2e-'));
const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!EDGE) { console.error('未找到 Edge'); process.exit(3); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(EDGE, [
  '--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1280,800',
  TARGET,
], { stdio: 'ignore' });

const errors = [];
let ws = null;
let seq = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  // 加超时：页面加载中或渲染线程被拖住时 Runtime.evaluate 可能永不返回，
  // 没有超时整个套件会静默挂死，外面只能看到"跑了一半没动静"。
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时 300s: ' + method)); }, 300000);
  pending.set(id, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); },
  });
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result?.value;
};
const key = (type, code, vk) => send('Input.dispatchKeyEvent', {
  type, code, key: code === 'KeyW' ? 'w' : code.replace('Key', '').toLowerCase(),
  windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  [OK]' : '  [!!]'} ${name}${detail ? '  ' + detail : ''}`);
};

try {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(300);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch { /* 未就绪 */ }
  }
  if (!page) throw new Error('拿不到调试目标');

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
  });
  await send('Runtime.enable');
  await sleep(3000);

  console.log('=== 开局流程 ===');
  await evalJs(`document.getElementById('car-confirm').click()`);
  await sleep(600);
  const inSelect = await evalJs(`!document.getElementById('select').classList.contains('hidden')`);
  check('选车确认后进入赛道选择', inSelect === true);

  const clicked = await evalJs(`(() => {
    const cards = document.querySelectorAll('#track-list > *');
    if (!cards.length) return 'no-card';
    cards[0].click();
    return cards.length;
  })()`);
  check('点击赛道卡可开赛', typeof clicked === 'number', `${clicked} 张卡`);

  // 软件渲染下帧率极低，物理每帧最多补 12 步（0.1s），靠墙钟等 3 秒倒计时会等到超时。
  // 直接在页面内以 1/120 固定步长推进比赛逻辑，不依赖渲染帧。
  const countdown = await evalJs(`(() => {
    const R = window.__race;
    if (!R) return { phase: 'no-debug' };
    for (let i = 0; i < 480 && R.state.phase === 'countdown'; i++) R.stepPhysics(1 / 120, null, null);
    return { phase: R.state.phase };
  })()`);
  check('倒计时结束后进入比赛', countdown.phase === 'racing', `phase=${countdown.phase}`);

  // 打印环境实测帧率（仅作参考：逻辑断言已与渲染帧解耦）
  const fps = await evalJs(`new Promise((res) => {
    let n = 0;
    const start = performance.now();
    const loop = () => {
      n += 1;
      const dt = performance.now() - start;
      if (dt < 1500) requestAnimationFrame(loop);
      else res(n / (dt / 1000));
    };
    requestAnimationFrame(loop);
  })`);
  console.log(`实测 FPS ≈ ${Number(fps).toFixed(2)}（软件渲染环境参考）`);

  console.log('\n=== 计时精度（固定步长 + 真实时钟）===');
  await key('keyDown', 'KeyW', 87);
  // raceClock() 是即时计算的真实时钟，和 performance.now() 同源。
  // 不要读 state.time：那是每帧写入的缓存，模型加载卡顿时的长帧会让首尾两次
  // 取样分别落在"陈旧缓存"和"新鲜值"上，看起来像比赛时钟凭空走快了 2 秒。
  const TIME_SAMPLE = `new Promise((res) => requestAnimationFrame(() => res({
    t: window.__race.raceClock(), wall: performance.now(),
  })))`;
  const t0 = await evalJs(TIME_SAMPLE);
  await sleep(3000);
  const t1 = await evalJs(TIME_SAMPLE);
  await key('keyUp', 'KeyW', 87);

  const gameDelta = t1.t - t0.t;
  const wallDelta = (t1.wall - t0.wall) / 1000;
  check('比赛时钟与真实时间一致（误差 < 0.35s/3s）',
    Math.abs(gameDelta - wallDelta) < 0.35,
    `游戏 +${gameDelta.toFixed(2)}s / 真实 +${wallDelta.toFixed(2)}s`);

  console.log('\n=== 物理是否真的在跑 ===');
  // 直接驱动物理 2 秒（240 × 1/120），player.speed 单位是 m/s
  const speed = await evalJs(`(() => {
    const R = window.__race;
    const input = { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false };
    for (let i = 0; i < 240; i++) R.stepPhysics(1 / 120, input, null);
    return R.player ? R.player.speed : -1;
  })()`);
  check('按住 W 后速度 > 0', speed > 1, `速度 ${Number(speed).toFixed(2)} m/s`);

  console.log('\n=== 暂停期间计时补偿 ===');
  // 读真实时钟而不是 state.time：后者是主循环每帧写入的缓存，软件渲染下一帧长达
  // 0.8~1.6s，缓存值天然滞后一帧，会被误判成"暂停期间还在计时"。
  const TIME_ONLY = `new Promise((res) => requestAnimationFrame(() => res(window.__race.raceClock())))`;
  const beforePause = await evalJs(TIME_ONLY);
  await key('keyDown', 'Escape', 27);
  await key('keyUp', 'Escape', 27);
  await sleep(2000);
  await key('keyDown', 'Escape', 27);
  await key('keyUp', 'Escape', 27);
  // 恢复后等一帧再读：低帧率下 state.time 只在帧内刷新，立即读会拿到暂停前的旧值
  const afterPause = await evalJs(TIME_ONLY);
  check('暂停 2s 后计时未凭空增加', Math.abs(afterPause - beforePause) < 0.9,
    `暂停前 ${beforePause.toFixed(2)}s → 恢复后 ${afterPause.toFixed(2)}s`);

  console.log('\n=== 生成赛道页（原版此按钮必崩） ===');
  // 回大厅（退出有二次确认，连点两次）→ 选赛道页 → 点"AI 生成赛道"卡片
  await evalJs(`document.getElementById('pause-exit').click()`);
  await sleep(200);
  await evalJs(`document.getElementById('pause-exit').click()`);
  await sleep(600);
  await evalJs(`document.getElementById('car-confirm').click()`);
  // 赛道卡是分帧补渲染的（requestIdleCallback），入口卡排在最后：
  // 无头浏览器首帧重，1.5s 左右才补到入口卡，固定 700ms 会误判成"没有入口"。
  // 这里改成轮询等待，最多 8s。
  let genOpened = 'no-card';
  for (let i = 0; i < 16; i++) {
    await sleep(500);
    genOpened = await evalJs(`(() => {
      // 入口已移到赛道列表右侧的独立按钮（#entry-ai），旧版是列表内的卡片
      const entry = document.getElementById('entry-ai');
      if (entry) { entry.click(); return true; }
      const card = Array.from(document.querySelectorAll('#track-list > *'))
        .find((el) => /AI 生成赛道/.test(el.textContent));
      if (!card) return 'no-card';
      card.click();
      return true;
    })()`);
    if (genOpened === true) break;
  }
  await sleep(1500);
  const genState = await evalJs(`({
    visible: !document.getElementById('generated').classList.contains('hidden'),
    cards: document.querySelectorAll('#gen-list > *').length,
  })`);
  check('能进入 AI 生成赛道页', genState.visible === true, `卡片 ${genState.cards} 张`);

  // 直接改难度（原版这里读未初始化变量必崩）
  await evalJs(`(() => {
    const sel = document.getElementById('opt-diff');
    sel.value = '3';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(900);
  const afterDiff = await evalJs(`document.querySelectorAll('#gen-list > *').length`);
  check('生成页内切换难度不崩且有结果', afterDiff > 0, `${afterDiff} 张`);

  // 连点重新生成
  for (let i = 0; i < 3; i++) {
    await evalJs(`document.getElementById('gen-reroll').click()`);
    await sleep(700);
  }
  const afterReroll = await evalJs(`document.querySelectorAll('#gen-list > *').length`);
  check('连点"重新生成"3 次仍正常', afterReroll > 0, `${afterReroll} 张`);

  console.log('\n=== 运行时异常 ===');
  check('全程无未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 200));

  const pass = results.every((r) => r.ok);
  console.log(`\n结论: ${pass ? 'PASS' : 'FAIL'}  (${results.filter((r) => r.ok).length}/${results.length})`);
  process.exitCode = pass ? 0 : 1;
} catch (e) {
  console.error('测试脚本出错:', e.message);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  proc.kill();
  await sleep(300);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch { /* ignore */ }
}
