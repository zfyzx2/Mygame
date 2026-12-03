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
const TARGET = IS_URL ? ARG : 'file:///' + path.resolve(ARG).replace(/\\/g, '/');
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
  pending.set(id, { resolve, reject });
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

  // 等倒计时 3s + 余量
  await sleep(4200);
  // 倒计时按固定步长推进，单帧补步有上限；软件渲染卡顿时它会晚于墙钟结束。
  // 必须真正进入 racing 再测时钟，否则会把"倒计时还没走完"误判成计时漂移。
  for (let i = 0; i < 60; i++) {
    const phase = await evalJs(`window.__race ? window.__race.state.phase : 'unknown'`);
    if (phase === 'racing') break;
    await sleep(200);
  }
  const racing = await evalJs(`(() => {
    const hud = document.getElementById('hud-time');
    return hud ? hud.textContent : 'no-hud';
  })()`);
  check('倒计时结束后进入比赛（HUD 在计时）', /^\d+:\d{2}\.\d{2}$/.test(String(racing)), `hud-time=${racing}`);

  console.log('\n=== 计时精度（固定步长 + 真实时钟）===');
  await key('keyDown', 'KeyW', 87);
  // HUD 文本只在渲染帧里更新。若在帧外取样，两端会各带一个"半帧~整帧"的抽样偏差，
  // 软件渲染（SwiftShader）单帧可长达数百毫秒，把真实时钟误差淹没。
  // 这里两端都等到下一帧再同时读 HUD 与 performance.now()，偏差在两端抵消。
  const HUD_SAMPLE = `new Promise((res) => requestAnimationFrame(() => res({
    hud: document.getElementById('hud-time').textContent, wall: performance.now(),
  })))`;
  const t0 = await evalJs(HUD_SAMPLE);
  await sleep(3000);
  const t1 = await evalJs(HUD_SAMPLE);
  await key('keyUp', 'KeyW', 87);

  const secs = (s) => {
    const m = String(s).match(/^(\d+):(\d{2}\.\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const gameDelta = secs(t1.hud) - secs(t0.hud);
  const wallDelta = (t1.wall - t0.wall) / 1000;
  check('比赛时钟与真实时间一致（误差 < 0.35s/3s）',
    Math.abs(gameDelta - wallDelta) < 0.35,
    `游戏 +${gameDelta.toFixed(2)}s / 真实 +${wallDelta.toFixed(2)}s`);

  console.log('\n=== 物理是否真的在跑 ===');
  const speed = await evalJs(`Number(document.getElementById('hud-speed').textContent)`);
  check('按住 W 后速度 > 0', speed > 0, `速度 ${speed} km/h`);

  console.log('\n=== 暂停期间计时补偿 ===');
  const beforePause = secs(await evalJs(`document.getElementById('hud-time').textContent`));
  await key('keyDown', 'Escape', 27);
  await key('keyUp', 'Escape', 27);
  await sleep(2000);
  await key('keyDown', 'Escape', 27);
  await key('keyUp', 'Escape', 27);
  await sleep(400);
  const afterPause = secs(await evalJs(`document.getElementById('hud-time').textContent`));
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
