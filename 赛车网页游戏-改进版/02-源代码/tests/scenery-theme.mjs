#!/usr/bin/env node
/**
 * 场景主题化测试
 *
 * 验的是"每张地图两侧真的不一样，且没有为了好看把性能/摆放搞坏"：
 *   T1 内置赛道主题映射正确（已知逐条比对，新增赛道只要求解析成合法主题）
 *   T2 AI 生成赛道按名称归到正确主题
 *   T3 同一赛道重建两次，几何逐位一致（去随机化）
 *   T4 所有道具都在围墙外、不压任何路段、坐标有限
 *   T5 每套主题 draw call ≤ 12、三角面 ≤ 60k
 *   T6 相比旧的"每 46m 两个盒子"确实下降
 *   T7 2D 俯视隐藏跨越赛道的空中结构
 *   T8 天空/雾按主题生效且与调色板一致
 *   T9 反复切主题不泄漏几何
 *   T10 无 NaN 顶点、无静默降级
 *
 * 用法：node tests/scenery-theme.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9400 + Math.floor(Math.random() * 120);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-scen-'));

const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!EDGE) {
  console.error('未找到 Edge');
  process.exit(2);
}

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1024,720', TARGET],
  { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method: m, params: p }));
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};

const SUITE = String.raw`
(async () => {
  const R = window.__race;
  const frame = () => new Promise((r) => {
    let done = false;
    const fin = () => { if (!done) { done = true; r(); } };
    requestAnimationFrame(fin);
    setTimeout(fin, 80);
  });
  const out = { themes: [], builds: [], fps: null };

  // 期望表：9 条内置赛道 → 主题
  const EXPECT = {
    'shanghai-loop': 'shanghai',
    'shanghai-twisty': 'shanghai',
    'indy-inner': 'stadium',
    'alpine-ridge': 'alpine',
    'harbor-dock': 'harbor',
    'desert-oval': 'desert',
    'canyon-s': 'canyon',
    'stadium-inner': 'stadium',
    'ridge-tech': 'ridge',
  };
  out.expect = EXPECT;
  out.resolve = R.TRACK_DEFS.map((d) => [d.id, R.themeOf(d)]);

  // 生成赛道：名称关键词
  const gen = R.generateTracks(12345, 30);
  out.generated = gen.map((d) => [d.name, R.themeOf(d)]);

  const fingerprint = () => {
    const g = R.scenery.group;
    let h = 0;
    let n = 0;
    g.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.getAttribute('position');
      if (!pos) return;
      const step = Math.max(1, Math.floor(pos.count / 900));
      for (let i = 0; i < pos.count; i += step) {
        h = (h + Math.round(pos.getX(i) * 100) * 31 + Math.round(pos.getY(i) * 100) * 17 + Math.round(pos.getZ(i) * 100) * 7) | 0;
        n++;
      }
      if (o.isInstancedMesh) n += o.count * 3;
    });
    let ph = 0;
    for (const p of R.scenery.props) ph = (ph + Math.round(p.x * 10) * 3 + Math.round(p.z * 10) * 5) | 0;
    return [h, n, ph, R.scenery.stats.seed, R.scenery.stats.triangles].join(':');
  };

  for (const def of R.TRACK_DEFS) {
    R.buildTrack(def);
    const t = R.track;
    const s = R.scenery;
    const rec = {
      id: def.id,
      theme: R.theme,
      drawCalls: s.stats.drawCalls,
      drawCalls2D: s.stats.drawCalls2D,
      triangles: s.stats.triangles,
      meshes: s.stats.meshes,
      props: s.props.length,
      buildMs: s.stats.buildMs,
      nan: s.stats.nan,
      errors: s.stats.errors,
      length: Math.round(t.length),
      halfWidth: t.halfWidth,
      fogHex: R.fog && R.fog.color ? R.fog.color.getHexString() : null,
      paletteFog: (s.palette.fog || '').replace('#', ''),
      bgIsTexture: !!(R.scene.background && R.scene.background.isTexture),
      oldMeshes: Math.ceil(t.length / 46) * 2,
    };

    // 净距：每个道具中心到中心线的横向距离必须 > halfWidth + 3
    let minOff = Infinity;
    let bad = 0;
    let nonFinite = 0;
    for (const p of s.props) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) { nonFinite++; continue; }
      const pr = t.project(p.x, p.z);
      const off = Math.abs(pr.offset);
      if (off < minOff) minOff = off;
      if (!(off > t.halfWidth + 3)) bad++;
    }
    rec.minOffset = Number.isFinite(minOff) ? +minOff.toFixed(1) : null;
    rec.badProps = bad;
    rec.nonFinite = nonFinite;

    // 2D 视角
    R.setView('2d');
    const airHidden = !!(s.air && s.air.visible === false);
    R.setView('3d');
    const airShown = !!(s.air && s.air.visible === true);
    rec.airHidden2d = airHidden;
    rec.airShown3d = airShown;

    // 确定性：同一条赛道再建一次
    R.buildTrack(def);
    const fpA = fingerprint();
    R.buildTrack(def);
    const fpB = fingerprint();
    rec.deterministic = fpA === fpB;
    rec.fp = fpA.slice(0, 24);

    out.builds.push(rec);
  }

  // 资源：每建一条都真渲染一帧，让 GPU 资源真的分配出去，
  // 下一次 buildTrack 再释放 —— 这样"没释放"才会体现在计数增长上。
  const seqGeom = [];
  const seqTex = [];
  for (let round = 0; round < 2; round++) {
    for (const def of R.TRACK_DEFS) {
      R.buildTrack(def);
      await frame();
      seqGeom.push(R.rendererMemory ? R.rendererMemory.geometries : -1);
      seqTex.push(R.rendererMemory ? R.rendererMemory.textures : -1);
    }
  }
  out.geomSeq = seqGeom;
  out.texSeq = seqTex;
  out.geomGrowth = seqGeom[seqGeom.length - 1] - seqGeom[0];

  return out;
})()
`;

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
  await sleep(3500);
  if (!(await ev('!!window.__race'))) { console.log('!! 调试接口未挂载'); process.exit(1); }

  const r = await ev(SUITE);
  const rows = [];
  const chk = (id, name, ok, detail) => rows.push({ id, name, ok, detail });

  // T1：已知赛道必须映射到预期主题；后续新增的赛道只要解析成合法主题即可
  // （赛道数量会随版本增加，把 9 写死会让新赛道一上线就红）
  const VALID = ['shanghai', 'alpine', 'desert', 'harbor', 'canyon', 'stadium', 'ridge', 'park'];
  const knownBad = r.resolve.filter(([id, theme]) => Object.prototype.hasOwnProperty.call(r.expect, id) && r.expect[id] !== theme);
  const added = r.resolve.filter(([id]) => !Object.prototype.hasOwnProperty.call(r.expect, id));
  const addedBad = added.filter(([, t]) => VALID.indexOf(t) < 0);
  chk('T1', '内置赛道主题映射正确', knownBad.length === 0 && addedBad.length === 0,
    (knownBad.length
      ? knownBad.map(([id, t]) => id + '→' + t + '(期望 ' + r.expect[id] + ')').join('; ')
      : '已知 ' + Object.keys(r.expect).length + ' 条全部正确') +
    (added.length ? '；新增 ' + added.map(([id, t]) => id + '→' + t).join(', ') : ''));

  // T2
  const want = [
    ['巴林', 'desert'], ['富士', 'alpine'], ['上海', 'shanghai'],
    ['新加坡', 'harbor'], ['赞德沃特', 'desert'], ['印第安纳波利斯', 'stadium'],
  ];
  const bad2 = [];
  for (const [kw, theme] of want) {
    const hit = r.generated.find(([name]) => name.indexOf(kw) >= 0);
    if (!hit) bad2.push(kw + ' 未生成');
    else if (hit[1] !== theme) bad2.push(kw + '→' + hit[1] + '(期望 ' + theme + ')');
  }
  const unknown = r.generated.filter(([, t]) => !t).length;
  chk('T2', '生成赛道按名称归类', bad2.length === 0 && unknown === 0,
    bad2.length ? bad2.join('; ') : r.generated.map(([, t]) => t).join(',').slice(0, 96));

  // T3
  const bad3 = r.builds.filter((b) => !b.deterministic);
  chk('T3', '同赛道重建几何逐位一致', bad3.length === 0,
    bad3.length ? bad3.map((b) => b.id).join('; ') : r.builds.length + ' 条全部一致');

  // T4
  const bad4 = r.builds.filter((b) => b.badProps > 0 || b.nonFinite > 0 || b.minOffset === null);
  chk('T4', '道具全部在围墙外且坐标有限', bad4.length === 0,
    bad4.length
      ? bad4.map((b) => b.id + ' 越界' + b.badProps + ' NaN' + b.nonFinite).join('; ')
      : '最小横向偏移 ' + Math.min(...r.builds.map((b) => b.minOffset)) + 'm（阈值 halfWidth+3）');

  // T5
  const bad5 = r.builds.filter((b) => b.drawCalls > 12 || b.triangles > 60000);
  chk('T5', '每主题 draw call≤12 三角面≤60k', bad5.length === 0,
    bad5.length
      ? bad5.map((b) => b.id + ' DC=' + b.drawCalls + ' tris=' + b.triangles).join('; ')
      : 'DC ' + Math.min(...r.builds.map((b) => b.drawCalls)) + '~' + Math.max(...r.builds.map((b) => b.drawCalls))
        + '，tris ' + Math.round(Math.min(...r.builds.map((b) => b.triangles)) / 100) / 10 + 'k~'
        + Math.round(Math.max(...r.builds.map((b) => b.triangles)) / 100) / 10 + 'k');

  // T6
  const bad6 = r.builds.filter((b) => !(b.meshes < b.oldMeshes));
  chk('T6', '场景 mesh 数低于旧实现', bad6.length === 0,
    bad6.length ? bad6.map((b) => b.id + ' ' + b.meshes + '≥' + b.oldMeshes).join('; ')
      : '最大 ' + Math.max(...r.builds.map((b) => b.meshes)) + ' 个 mesh，旧实现同赛道 ' +
        Math.min(...r.builds.map((b) => b.oldMeshes)) + '~' + Math.max(...r.builds.map((b) => b.oldMeshes)));

  // T7
  const bad7 = r.builds.filter((b) => !b.airHidden2d || !b.airShown3d);
  chk('T7', '2D 俯视隐藏跨越赛道的空中结构', bad7.length === 0,
    bad7.length ? bad7.map((b) => b.id).join('; ') : '上海空中桥在 2D 隐藏、3D 恢复');

  // T8
  const bad8 = r.builds.filter((b) => b.fogHex !== b.paletteFog || !b.bgIsTexture);
  chk('T8', '天空与雾按主题生效', bad8.length === 0,
    bad8.length ? bad8.map((b) => b.id + ' fog=' + b.fogHex + '/' + b.paletteFog).join('; ')
      : r.builds.length + ' 条雾色与调色板一致，背景为渐变贴图');

  // T9
  const texSpread = Math.max(...r.texSeq) - Math.min(...r.texSeq);
  chk('T9', '反复切换主题不泄漏几何/纹理', r.geomGrowth <= 40 && texSpread <= 12,
    'geometries ' + r.geomSeq[0] + ' → ' + r.geomSeq[r.geomSeq.length - 1] +
    '（+' + r.geomGrowth + '），textures ' + Math.min(...r.texSeq) + '~' + Math.max(...r.texSeq));

  // T10
  const bad10 = r.builds.filter((b) => b.errors !== 0 || b.nan !== 0);
  chk('T10', '无 NaN 顶点、无静默降级', bad10.length === 0,
    bad10.length ? bad10.map((b) => b.id + ' err=' + b.errors + ' nan=' + b.nan).join('; ') : '全部 0');

  console.log('=== 场景主题化 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id.padEnd(4)} ${x.name.padEnd(28)} ${x.detail}`);
  }
  if (process.argv.includes('--verbose')) {
    console.log('\n逐条：');
    r.builds.forEach((b) => console.log(
      `  ${b.id.padEnd(14)} ${String(b.theme).padEnd(9)} DC=${String(b.drawCalls).padStart(2)} ` +
      `tris=${String(b.triangles).padStart(6)} props=${String(b.props).padStart(4)} ` +
      `minOff=${String(b.minOffset).padStart(5)} build=${String(b.buildMs).padStart(6)}ms 旧mesh=${b.oldMeshes}`
    ));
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
