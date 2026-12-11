#!/usr/bin/env node
/**
 * 车型区分度测试（阶段一）
 *
 * 背景：38 台车曾共用同一个方块车模，只有 color/accent 不同。
 * 本套件验证"按真实车型类别做出肉眼可辨的剪影差异"是否真的落地。
 *
 * 判据全部基于几何事实（BoxGeometry 的 width/height/depth 与 mesh.position），
 * 不依赖任何派生字段，因此不会被"实现自称分了类"骗过。
 *
 * 用法：node tests/car-variety.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9400 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-var-'));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(EDGE, ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle',
  '--use-angle=swiftshader', '--no-first-run', '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${PORT}`, '--window-size=1280,860', TARGET],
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

// 页面内套件：只采集几何事实，不做断言，断言在 Node 侧做
const SUITE = String.raw`
(() => {
  const R = window.__race;
  if (!R || !R.CARS || !R.buildCarModel || !R.CAR_TYPES) {
    return { ready: false, have: R ? Object.keys(R) : [] };
  }
  const { CARS, buildCarModel, CAR_TYPES, silhouetteSvg } = R;

  function analyze(g) {
    const out = [];
    // 轮子等部件包在 pivot Group 内，其 mesh.position 是 (0,0,0)，
    // 必须换算回车组坐标系；同时剔除组级 scale=1.2，使读数与规格参数同单位。
    g.updateMatrixWorld(true);
    const inv = 1 / (g.scale.x || 1);
    g.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const p = o.geometry.parameters || {};
      const wp = new (o.position.constructor)();
      o.getWorldPosition(wp);
      wp.multiplyScalar(inv);
      const isBox = o.geometry.type === 'BoxGeometry';
      const w = isBox ? p.width : (p.radiusTop || 0) * 2;
      const h = isBox ? p.height : (p.height || 0);
      const d = isBox ? p.depth : (p.radiusTop || 0) * 2;
      out.push({
        geo: o.geometry.type,
        x: +wp.x.toFixed(3), y: +wp.y.toFixed(3), z: +wp.z.toFixed(3),
        w: +(w || 0).toFixed(3), h: +(h || 0).toFixed(3), d: +(d || 0).toFixed(3),
        top: +(wp.y + (h || 0) / 2).toFixed(3),
        rz: +(o.rotation.z || 0).toFixed(4),
        color: o.material && o.material.color ? o.material.color.getHex() : 0,
      });
    });
    return out;
  }

  const byType = {};
  for (const car of CARS) {
    const g = buildCarModel(car.color, car.accent, car.type, car.id, car.variant);
    const rec = { id: car.id, type: car.type, meshes: analyze(g) };
    // 释放，避免 38 台车模泄漏
    const geos = new Set(), mats = new Set();
    g.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
      else if (o.material) mats.add(o.material);
    });
    geos.forEach((x) => x.dispose()); mats.forEach((x) => x.dispose());
    (byType[car.type] = byType[car.type] || []).push(rec);
  }

  const dom = {
    items: document.querySelectorAll('#car-list .car-item').length,
    badges: Array.from(document.querySelectorAll('#car-list .car-type-badge')).map((e) => e.textContent.trim()),
    sils: document.querySelectorAll('#car-list .car-sil svg').length,
    subtitle: (document.querySelector('#garage .sub') || {}).textContent || '',
  };
  const silSample = {};
  for (const t of Object.keys(CAR_TYPES)) {
    try { silSample[t] = typeof silhouetteSvg === 'function' ? silhouetteSvg(t, 0x888888) : null; }
    catch (e) { silSample[t] = 'ERR:' + e.message; }
  }

  return { ready: true, byType, typeNames: Object.fromEntries(Object.entries(CAR_TYPES).map(([k, v]) => [k, v.cn])), dom, silSample };
})()
`;

const rows = [];
const chk = (id, name, ok, detail) => rows.push({ id, name, ok, detail: detail || '' });
const r3 = (x) => Math.round(x * 1000) / 1000;

try {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(300);
    try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const { res: r, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : r(m.result); }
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
  if (!r.ready) {
    chk('V1', '调试接口暴露 CARS/buildCarModel/CAR_TYPES', false, '缺失，仅有 ' + JSON.stringify(r.have));
  } else {
    const { byType, typeNames, dom, silSample } = r;
    const types = Object.keys(byType);
    const total = types.reduce((s, t) => s + byType[t].length, 0);

    // ---------- V1 分类完整性 ----------
    const small = types.filter((t) => byType[t].length < 3);
    chk('V1', '38 台车分入 6 类且每类 ≥3 台',
      total === 38 && types.length === 6 && small.length === 0,
      `共 ${total} 台 / ${types.length} 类：` + types.map((t) => `${t}=${byType[t].length}`).join(' '));

    // ---------- 特征量计算 ----------
    const feat = (rec) => {
      const ms = rec.meshes;
      // 翼面：车尾(x<-1.8) 且足够宽(d>1.4) 的薄片，取最高点
      const wings = ms.filter((m) => m.x < -1.8 && m.d > 1.4 && m.h < 0.2);
      const wingY = wings.length ? Math.max(...wings.map((m) => m.top)) : 0;
      // 轮：低位(y<0.5) 且横向偏外(|z|>0.8) 且有厚度(h>0.25，排除 0.2 高的前翼端板)
      const wheels = ms.filter((m) => m.y < 0.5 && Math.abs(m.z) > 0.8 && m.h > 0.25);
      const wheelZ = wheels.length ? Math.max(...wheels.map((m) => Math.abs(m.z))) : 0;
      // 玻璃舱顶
      const glass = ms.filter((m) => m.color === 0x0e2937);
      const roofY = glass.length ? Math.max(...glass.map((m) => m.top)) : 0;
      // 前段/后段最高（楔形判定）
      const front = ms.filter((m) => m.x > 0.5 && m.color !== 0x000000);
      const back = ms.filter((m) => m.x < -0.5 && m.color !== 0x000000);
      const frontTop = front.length ? Math.max(...front.map((m) => m.top)) : 0;
      const backTop = back.length ? Math.max(...back.map((m) => m.top)) : 0;
      // 宽前翼（方程式）
      const frontWing = ms.some((m) => m.x > 2.0 && m.d >= 2.2 && m.h < 0.12);
      // 垂直尾鳍（勒芒）
      const fin = ms.some((m) => m.x < -1.0 && m.d <= 0.1 && m.h >= 0.4);
      // 条纹数（accent 色薄片，用于同类差异）
      const stripes = ms.filter((m) => m.h <= 0.08 && m.y > 0.5 && m.color !== 0x0e2937).length;
      // 车身半宽：取车身主色(color 非玻璃/深灰/纯黑) 且覆盖中段的盒体最大半宽
      const bodyBoxes = ms.filter((m) => Math.abs(m.x) < 1.6 && m.color !== 0x0e2937
        && m.color !== 0x14171d && m.color !== 0x000000 && m.h > 0.2);
      const bodyHalf = bodyBoxes.length ? Math.max(...bodyBoxes.map((m) => m.d / 2)) : 0;
      const exposure = wheelZ - bodyHalf;
      return { id: rec.id, wingY, wheelZ, roofY, frontTop, backTop, frontWing, fin, stripes, n: ms.length, bodyHalf, exposure };
    };
    const F = {};
    for (const t of types) F[t] = byType[t].map(feat);
    const rep = (t) => F[t][0];
    const avg = (t, k) => F[t].reduce((s, x) => s + x[k], 0) / F[t].length;
    const exposure = (t) => avg(t, 'exposure');

    // ---------- V2 每类特征部件 ----------
    chk('V2a', '方程式：宽前翼 + 开轮外露 + 双层翼',
      types.includes('formula') && F.formula.every((f) => f.frontWing && f.wheelZ > 1.06),
      types.includes('formula') ? `前翼=${F.formula.every((f) => f.frontWing)} 轮|z|=${r3(Math.max(...F.formula.map((f) => f.wheelZ)))}（需>1.06）` : '缺 formula');

    chk('V2b', '勒芒：垂直尾鳍',
      types.includes('lmp') && F.lmp.every((f) => f.fin),
      types.includes('lmp') ? `尾鳍命中 ${F.lmp.filter((f) => f.fin).length}/${F.lmp.length}` : '缺 lmp');

    chk('V2c', 'GT：高立柱尾翼（翼面 y≥1.0）',
      types.includes('gt') && F.gt.every((f) => f.wingY >= 1.0),
      types.includes('gt') ? `翼面高 ${F.gt.map((f) => r3(f.wingY)).join('/')}` : '缺 gt');

    chk('V2d', '经典跑车：直立舱(顶≥1.1) 且无高翼',
      types.includes('sport') && F.sport.every((f) => f.roofY >= 1.1 && f.wingY < 0.9),
      types.includes('sport') ? `舱顶 ${F.sport.map((f) => r3(f.roofY)).join('/')} 翼高 ${r3(Math.max(...F.sport.map((f) => f.wingY)))}` : '缺 sport');

    chk('V2e', '楔形概念：前段顶 < 后段顶',
      types.includes('wedge') && F.wedge.every((f) => f.frontTop < f.backTop),
      types.includes('wedge') ? `前顶 ${F.wedge.map((f) => r3(f.frontTop)).join('/')} 后顶 ${F.wedge.map((f) => r3(f.backTop)).join('/')}` : '缺 wedge');

    // Jesko 依据实车照片做了专属模型（双层大尾翼），不再适用"隐藏式矮翼"的通用剪影判据
    const REAL_CAR_TALL_WING = new Set(['jesko']);
    const hyp = F.hypercar.filter((f) => !REAL_CAR_TALL_WING.has(f.id));
    chk('V2f', '超跑：隐藏式矮翼（<0.85，实车大翼车型除外）',
      types.includes('hypercar') && hyp.every((f) => f.wingY > 0 && f.wingY < 0.85),
      types.includes('hypercar') ? `翼高 ${hyp.map((f) => r3(f.wingY)).join('/')}` : '缺 hypercar');

    // ---------- V3 类间差异显著性 ----------
    if (types.includes('formula') && types.includes('hypercar')) {
      // 开轮 = 轮子外露于车身。用"轮中心|z| − 车身半宽"度额外露量，
      // 而不是比较绝对轮距（后者只差 0.03，度量的不是"开轮"这个特征）。
      const d = exposure('formula') - exposure('hypercar');
      chk('V3a', '方程式轮子外露量显著大于超跑(>0.4)', d > 0.4,
        `外露 formula=${r3(exposure('formula'))} hypercar=${r3(exposure('hypercar'))} 差 ${r3(d)}`);
    }
    if (types.includes('gt') && types.includes('sport')) {
      const d = avg('gt', 'wingY') - avg('sport', 'wingY');
      chk('V3b', 'GT 翼面显著高于经典跑车(>0.3)', d > 0.3, `差 ${r3(d)}`);
    }
    if (types.includes('sport') && types.includes('formula')) {
      const d = avg('sport', 'roofY') - avg('formula', 'roofY');
      chk('V3c', '经典跑车座舱显著高于方程式(>0.2)', d > 0.2, `差 ${r3(d)}`);
    }

    // ---------- V4 同类细微差异 ----------
    // 用完整几何签名（全部 mesh 的宽/高/深 + 位置）比对，而不是只看翼高与条纹数：
    // 后者会漏掉"翼宽相同、涂装相同"这种真撞衫（svj 与 u9x 曾因此完全一致）。
    const flat = [];
    for (const t of types) {
      const sigs = byType[t].map((rec) => rec.meshes
        .map((m) => `${m.w},${m.h},${m.d}@${m.x},${m.y},${m.z},r${m.rz}`)
        .sort().join('|'));
      const seen = new Map();
      sigs.forEach((sg, i) => {
        if (seen.has(sg)) flat.push(`${t}:${byType[t][seen.get(sg)].id}=${byType[t][i].id}`);
        else seen.set(sg, i);
      });
    }
    chk('V4', '同类车几何签名两两不同（无完全同模）', flat.length === 0,
      flat.length ? '完全相同：' + flat.join(',') : '38 台车几何签名全部唯一');

    // ---------- V5 选车界面 DOM ----------
    const badgeBad = dom.badges.filter((b) => !Object.values(typeNames).includes(b));
    chk('V5a', '38 张选车卡均带合法车型标签',
      dom.items === 38 && dom.badges.length === 38 && badgeBad.length === 0,
      `卡片 ${dom.items} 徽章 ${dom.badges.length}` + (badgeBad.length ? ' 非法：' + badgeBad.slice(0, 3).join(',') : ''));

    chk('V5b', '每张卡含侧视剪影 SVG', dom.sils === 38, `剪影 ${dom.sils} / 38`);

    chk('V5c', '副标题已修正为 38 台', dom.subtitle.trim() === 'SELECT MACHINE · 38 台超跑',
      `实际 "${dom.subtitle.trim()}"`);

    const silBad = Object.entries(silSample).filter(([, v]) => typeof v !== 'string' || !v.startsWith('<svg'));
    chk('V5d', 'silhouetteSvg 可为全部 6 类生成 SVG', silBad.length === 0,
      silBad.length ? JSON.stringify(silBad) : `${Object.keys(silSample).length} 类均可生成`);
  }

  console.log('=== 车型区分度 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id.padEnd(4)} ${x.name.padEnd(34)} ${x.detail}`);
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
