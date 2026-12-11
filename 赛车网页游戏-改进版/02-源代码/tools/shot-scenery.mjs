#!/usr/bin/env node
/**
 * 场景主题截图探针：逐条赛道切到 3D 跟车视角截图，并打印每条的
 * 主题 id / draw call / 三角面 / 构建耗时，用于人工核对"沙漠像沙漠、雪山像雪山"。
 *
 *   node tools/shot-scenery.mjs [html] [outDir]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] || 'dist/race-debug.html';
const OUTDIR = process.argv[3] || 'D:/赛车方案/.workbuddy/tmp/scenery';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9700 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-scen-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUTDIR, { recursive: true });

if (!EDGE) {
  console.error('未找到 Edge');
  process.exit(2);
}

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1280,760', TARGET], { stdio: 'ignore' });

let ws;
let seq = 0;
const pending = new Map();
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  // 加超时：页面加载中或渲染线程被拖住时 Runtime.evaluate 可能永不返回，
  // 没有超时整个套件会静默挂死。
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
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUTDIR, name + '.png'), Buffer.from(r.data, 'base64'));
};

try {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(300);
    try {
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
    } catch {}
  }
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(3600);

  // 离开车库并真的开一局，确保后续 phase 不属于 UI_PHASES（否则不重绘 3D）
  await ev(`document.getElementById('car-confirm').click()`);
  await sleep(600);
  await ev(`document.querySelectorAll('#track-list > *')[0].click()`);
  await sleep(1500);

  const ids = await ev(`window.__race.TRACK_DEFS.map((d) => d.id)`);
  for (let i = 0; i < ids.length; i++) {
    const info = await ev(`(() => {
      const R = window.__race;
      R.buildTrack(R.TRACK_DEFS[${i}]);
      const s = R.scenery;
      return {
        id: R.TRACK_DEFS[${i}].id,
        name: R.TRACK_DEFS[${i}].name,
        theme: R.theme,
        drawCalls: s.stats.drawCalls,
        tris: s.stats.triangles,
        props: s.props.length,
        buildMs: s.stats.buildMs,
        errors: s.stats.errors,
        nan: s.stats.nan,
        fog: R.fog ? '#' + R.fog.color.getHexString() : null,
      };
    })()`);
    console.log(
      `${String(i + 1).padStart(2)} ${info.id.padEnd(14)} ${String(info.theme).padEnd(9)} ` +
      `DC=${String(info.drawCalls).padStart(2)} tris=${String(info.tris).padStart(6)} ` +
      `props=${String(info.props).padStart(4)} build=${String(info.buildMs).padStart(6)}ms ` +
      `fog=${info.fog} err=${info.errors} nan=${info.nan}`
    );
    await sleep(1200);
    await shot(String(i + 1).padStart(2, '0') + '-' + info.theme + '-' + info.id);
  }

  console.log('截图输出目录:', OUTDIR);
} catch (e) {
  console.error('截图失败:', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  proc.kill();
  await sleep(200);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
