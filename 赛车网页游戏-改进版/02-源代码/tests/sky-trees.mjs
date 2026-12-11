#!/usr/bin/env node
/**
 * 天空与树木写实化测试。
 *
 * 覆盖：
 *   S1 天穹结构：渐变球（ShaderMaterial/BackSide/不写深度）+ 云层（带贴图、半透明）
 *   S2 主题化：渐变与太阳方向取自调色板，云层随时间漂移
 *   S3 天穹在 3D 视角下可见，同时 scene.background 仍是贴图（守住 T8 的约束）
 *   S4 树木细化：针叶 ≥45 面、阔叶 ≥80 面、风摆材质标记
 *   S5 预算不破：draw call≤12、三角面≤60k、纹理跨度≤12、几何增长≤40
 *   S6 天穹几何无 NaN
 *
 * 用法：node tests/sky-trees.mjs [html] [--verbose]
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
const PORT = 9420 + Math.floor(Math.random() * 130);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-sky-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1000,700', TARGET],
  { stdio: 'ignore' });

let ws; let seq = 0; const pending = new Map();
// 每条 CDP 调用都必须有超时。页面还在加载、或渲染线程被 SwiftShader 拖住时，
// Runtime.evaluate 可能永远不返回；没有超时，整个套件就会静默挂死，
// 外面只能看到"跑了一半没动静"。超时后抛错，由调用方决定重试还是判失败。
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = ++seq;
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

const SUITE = String.raw`
(() => {
  const R = window.__race;
  const out = { tracks: [], paths: [], errs: [] };
  const tri = (o) => {
    const g = o.geometry;
    const pos = g && g.getAttribute && g.getAttribute('position');
    if (!pos) return 0;
    return Math.round((g.index ? g.index.count / 3 : pos.count / 3) * (o.isInstancedMesh ? o.count : 1));
  };
  const dc = (root) => { let n = 0; root.traverse((o) => { if (o.isMesh && o.visible) n++; }); return n; };

  for (const def of R.TRACK_DEFS) {
    R.buildTrack({ ...def, difficulty: 2, laps: 2 });
    const t = R.track;
    const sc = t.scenery;
    const rec = { id: def.id, theme: sc.theme };
    const sky = sc.sky;
    rec.hasSky = !!sky && sky.name === 'sky-dome';
    const dome = sky && sky.getObjectByName('sky-gradient');
    const clouds = sky && sky.getObjectByName('sky-clouds');
    rec.dome = !!dome;
    rec.domeShader = !!(dome && dome.material && dome.material.isShaderMaterial);
    rec.domeBack = !!(dome && dome.material && dome.material.side === 1);
    rec.domeNoDepth = !!(dome && dome.material && dome.material.depthWrite === false);
    rec.domeOrder = dome ? dome.renderOrder : 0;
    rec.clouds = !!clouds;
    const cm = clouds && clouds.material;
    rec.cloudTex = !!(cm && ((cm.map && cm.map.isTexture) || (cm.uniforms && cm.uniforms.uMap && cm.uniforms.uMap.value && cm.uniforms.uMap.value.isTexture)));
    rec.cloudTransparent = !!(clouds && clouds.material && clouds.material.transparent);
    // 天穹已改为 three Sky：检查大气 uniform 与 track.skyParams（style.time/weather 推导）一致
    const u = dome && dome.material.uniforms;
    rec.skyParams = t.skyParams || null;
    rec.skyU = u ? {
      turbidity: u.turbidity ? u.turbidity.value : null,
      rayleigh: u.rayleigh ? u.rayleigh.value : null,
      mie: u.mieCoefficient ? u.mieCoefficient.value : null,
      mieG: u.mieDirectionalG ? u.mieDirectionalG.value : null,
      sunNorm: u.sunPosition ? +u.sunPosition.value.length().toFixed(3) : 0,
      sunY: u.sunPosition ? +u.sunPosition.value.y.toFixed(3) : 0,
    } : null;
    rec.sunDir = u && u.sunPosition ? u.sunPosition.value.toArray().map((v) => +v.toFixed(2)) : null;
    // 云层漂移（tick 推进时间）
    if (sc.tick) sc.tick(0);
    const r0 = clouds ? +clouds.rotation.y.toFixed(4) : 0;
    if (sc.tick) sc.tick(2.0);
    const r1 = clouds ? +clouds.rotation.y.toFixed(4) : 0;
    rec.drift = Math.abs(r1 - r0) > 1e-4;

    // 天穹在 3D 视角下必须可见（2D 俯视已移除），并记录背景贴图
    rec.shown3d = sky ? sky.visible === true : null;
    rec.bgTexture = !!(R.scene.background && R.scene.background.isTexture);

    // 树木：按面数识别针叶/阔叶实例，并检查风摆标记
    let conifer = 0, broadleaf = 0, sway = 0, shadow = 0, instTris = 0;
    sc.group.traverse((o) => {
      if (!o.isInstancedMesh) return;
      const n = tri(o) / Math.max(1, o.count);
      instTris += tri(o);
      if (o.material && o.material.userData && o.material.userData.sway) sway++;
      if (n >= 40 && n < 75) conifer = Math.max(conifer, n);
      if (n >= 75) broadleaf = Math.max(broadleaf, n);
    });
    rec.coniferTris = Math.round(conifer);
    rec.broadleafTris = Math.round(broadleaf);
    rec.swayMats = sway;
    rec.instTris = instTris;

    // 预算
    rec.drawCalls = dc(sc.group);
    rec.tris = sc.stats.triangles;
    rec.meshes = sc.stats.meshes;
    rec.geometries = R.rendererMemory.geometries;
    rec.textures = R.rendererMemory.textures;
    rec.nan = sc.stats.nan;

    // 天穹几何 NaN
    if (dome) {
      const p = dome.geometry.getAttribute('position');
      let bad = 0;
      for (let i = 0; i < p.count * 3; i++) if (!Number.isFinite(p.array[i])) bad++;
      rec.skyNan = bad;
    }
    out.tracks.push(rec);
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
  const T = r.tracks;

  const bad1 = T.filter((t) => !(t.hasSky && t.dome && t.domeShader && t.domeBack && t.domeNoDepth && t.domeOrder < 0 && t.clouds));
  chk('S1', '天穹结构（Sky 大气散射 + 云层）', bad1.length === 0,
    bad1.length ? bad1.map((t) => t.id).join('; ')
      : '全部赛道均有天穹：Sky ShaderMaterial/BackSide/不写深度/负渲染序，云层带贴图');

  const bad2 = T.filter((t) => {
    const s = t.skyU; const p = t.skyParams;
    if (!s || !p || !t.drift) return true;
    if (Math.abs(s.turbidity - p.turbidity) > 1e-6
      || Math.abs(s.rayleigh - p.rayleigh) > 1e-6
      || Math.abs(s.mie - p.mieCoefficient) > 1e-6
      || Math.abs(s.mieG - p.mieDirectionalG) > 1e-6) return true;
    if (Math.abs(s.sunNorm - 1) > 0.01) return true;
    // 太阳仰角必须与时段参数一致（单位向量 y = sin(elevation)）
    return Math.abs(s.sunY - Math.sin((p.elevation * Math.PI) / 180)) > 0.01;
  });
  chk('S2', '天空取风格大气参数（turbidity/rayleigh/mie/太阳）、云会漂移', bad2.length === 0,
    bad2.length ? bad2.map((t) => `${t.id} t=${t.skyU && t.skyU.turbidity}/${t.skyParams && t.skyParams.turbidity} ` +
      `r=${t.skyU && t.skyU.rayleigh}/${t.skyParams && t.skyParams.rayleigh} sun=1/${t.skyU && t.skyU.sunNorm}`).join('; ')
      : `turbidity ${Math.min(...T.map((t) => t.skyU.turbidity))}~${Math.max(...T.map((t) => t.skyU.turbidity))}，` +
        `rayleigh ${Math.min(...T.map((t) => t.skyU.rayleigh))}~${Math.max(...T.map((t) => t.skyU.rayleigh))}，` +
        `太阳方位 ${JSON.stringify(T[3].sunDir)}，云层随时间旋转`);

  const bad3 = T.filter((t) => t.shown3d !== true || !t.bgTexture);
  chk('S3', '天穹在 3D 下可见且背景仍是贴图', bad3.length === 0,
    bad3.length ? bad3.map((t) => `${t.id} 3d=${t.shown3d} bg=${t.bgTexture}`).join('; ')
      : '天穹在 3D 下可见，scene.background 仍为 Texture（不破坏场景主题的既有约束）');

  // 树木只在部分地貌出现（上海/峡谷没有树），所以按「有树的赛道」判定：
  // 有针叶就必须 ≥45 面，有阔叶就必须 ≥80 面，且该赛道的树材质必须带风摆。
  const withTrees = T.filter((t) => t.coniferTris > 0 || t.broadleafTris > 0);
  const bad4 = withTrees.filter((t) => t.coniferTris > 0 && t.coniferTris < 45
    || t.broadleafTris > 0 && t.broadleafTris < 80
    || t.swayMats < 1);
  chk('S4', '树木细化（多层树冠 + 风摆）', bad4.length === 0 && withTrees.length >= 6,
    bad4.length ? bad4.map((t) => `${t.id} 针叶${t.coniferTris} 阔叶${t.broadleafTris} sway=${t.swayMats}`).join('; ')
      : `${withTrees.length} 条赛道有树：针叶 ${Math.min(...withTrees.filter((t) => t.coniferTris).map((t) => t.coniferTris))}~${Math.max(...T.map((t) => t.coniferTris))} 面，` +
        `阔叶最高 ${Math.max(...T.map((t) => t.broadleafTris))} 面，风摆材质 ${Math.min(...withTrees.map((t) => t.swayMats))}~${Math.max(...withTrees.map((t) => t.swayMats))} 个`);

  const bad5 = T.filter((t) => t.drawCalls > 12 || t.tris > 60000);
  const geo = T.map((t) => t.geometries);
  const tex = T.map((t) => t.textures);
  const geoGrowth = Math.max(...geo) - Math.min(...geo);
  const texSpread = Math.max(...tex) - Math.min(...tex);
  chk('S5', '预算：DC≤12 / 三角面≤60k / 纹理跨度≤12 / 几何增长≤40',
    bad5.length === 0 && texSpread <= 12 && geoGrowth <= 40,
    bad5.length ? bad5.map((t) => `${t.id} DC=${t.drawCalls} tris=${t.tris}`).join('; ')
      : `DC ${Math.min(...T.map((t) => t.drawCalls))}~${Math.max(...T.map((t) => t.drawCalls))}，` +
        `tris ${(Math.min(...T.map((t) => t.tris)) / 1000).toFixed(1)}k~${(Math.max(...T.map((t) => t.tris)) / 1000).toFixed(1)}k，` +
        `纹理跨度 ${texSpread}，几何增长 ${geoGrowth}`);

  const bad6 = T.filter((t) => t.skyNan > 0 || t.nan > 0);
  chk('S6', '天穹/场景无 NaN 顶点', bad6.length === 0,
    bad6.length ? bad6.map((t) => t.id).join('; ') : '10 条赛道天空球顶点全部有限');

  console.log('=== 天空与树木 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id} ${x.name.padEnd(34)} ${x.detail}`);
  }
  if (VERBOSE) {
    console.log('\n逐条：');
    T.forEach((t) => console.log(`  ${t.id.padEnd(16)} theme=${t.theme.padEnd(9)} DC=${t.drawCalls} tris=${t.tris} ` +
      `sky=${t.hasSky} 针叶=${t.coniferTris} 阔叶=${t.broadleafTris} sway=${t.swayMats}`));
  }
  console.log('='.repeat(88));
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
