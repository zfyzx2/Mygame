#!/usr/bin/env node
/**
 * 红旗 S9 专属车模测试
 *
 * 背景：S9 原先复用「楔形概念」通用剪影（前低后高的几个方块 + 小翼），
 * 与实拍图完全无关。本套件验证"按实拍图重做的专属建模"是否真的落地，
 * 判据全部取自几何事实：部件命名、几何类型、顶点坐标、包围盒与比例。
 *
 * 覆盖：
 *   S1  专属部件齐备(机盖黑面板/红旗中线/肩线/翼柱)，且这些部件不出现在其它车上
 *   S2  红旗中线：居中（|z|<0.05）且纵向跨度 >1.0，压在黑色机盖上
 *   S3  黑机盖明显窄于翼子板（两侧留出车身色），差值 >0.5
 *   S4  立柱式高位尾翼：翼面 top ≥0.98、位于车尾、两只立柱 + 两只端板
 *   S5  实车比例：低矮宽体（高/长 <0.26、宽/长 0.42~0.55）
 *   S6  车身是连续放样曲面（BufferGeometry、≥500 顶点），且有座舱罩与肩线
 *   S7  多辐轮圈：四轮仍为圆柱胎 + 圆柱轮毂，辐条面半径介于轮毂与轮胎之间
 *   S8  车漆为红旗红（R 高、G/B 低）
 *   S9  mesh 数仍在 30~40 预算内
 *   S10 仍在 wedge 类，且保持"前段低于后段"的类别不变量
 *
 * 用法：node tests/s9-model.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9700 + Math.floor(Math.random() * 120);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-s9-'));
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

// 页面内只采集几何事实，断言留在 Node 侧
const SUITE = String.raw`
(() => {
  const R = window.__race;
  const { CARS, buildCarModel } = R;
  const me = CARS.find((c) => c.id === 'hongs9');
  if (!me) return { ready: false, why: 'hongs9 不在车表里' };
  const g = buildCarModel(me.color, me.accent, me.type, me.id, me.variant);
  g.updateMatrixWorld(true);
  const inv = 1 / (g.scale.x || 1);

  // 顶点换算到规格单位（剔除组级 scale=1.2），并乘上网格自身变换
  const V = new (g.position.constructor)();
  const allVerts = (mesh) => {
    const pos = mesh.geometry && mesh.geometry.attributes && mesh.geometry.attributes.position;
    if (!pos) return [];
    const out = [];
    for (let i = 0; i < pos.count; i++) {
      V.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(mesh.matrixWorld).multiplyScalar(inv);
      out.push([+V.x.toFixed(4), +V.y.toFixed(4), +V.z.toFixed(4)]);
    }
    return out;
  };

  const meshes = [];
  const stats = {
    minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, maxAbsZ: 0,
    hullVerts: 0, hullType: '', hullMaxAbsZ: 0, canopyMaxAbsZ: 0, canopyMaxY: 0,
    frontTop: 0, backTop: 0,
  };
  g.traverse((o) => {
    if (!o.isMesh) return;
    const p = (o.geometry && o.geometry.parameters) || {};
    const wp = new (o.position.constructor)();
    o.getWorldPosition(wp);
    wp.multiplyScalar(inv);
    const rec = {
      name: o.name || '(unnamed)',
      geo: o.geometry ? o.geometry.type : '?',
      x: +wp.x.toFixed(3), y: +wp.y.toFixed(3), z: +wp.z.toFixed(3),
      r: p.radiusTop != null ? +p.radiusTop.toFixed(4) : null,
      color: o.material && o.material.color ? o.material.color.getHex() : 0,
      verts: o.geometry && o.geometry.attributes && o.geometry.attributes.position
        ? o.geometry.attributes.position.count : 0,
    };
    meshes.push(rec);
    if (o.geometry && o.geometry.type === 'CircleGeometry') return; // 地面假阴影不算车体

    for (const [X, Y, Z] of allVerts(o)) {
      stats.minX = Math.min(stats.minX, X);
      stats.maxX = Math.max(stats.maxX, X);
      stats.minY = Math.min(stats.minY, Y);
      stats.maxY = Math.max(stats.maxY, Y);
      stats.maxAbsZ = Math.max(stats.maxAbsZ, Math.abs(Z));
      if (o.name === 'hull') stats.hullMaxAbsZ = Math.max(stats.hullMaxAbsZ, Math.abs(Z));
      if (o.name === 'canopy') {
        stats.canopyMaxAbsZ = Math.max(stats.canopyMaxAbsZ, Math.abs(Z));
        stats.canopyMaxY = Math.max(stats.canopyMaxY, Y);
      }
    }
    if (o.name === 'hull') {
      stats.hullVerts = rec.verts;
      stats.hullType = o.geometry.type;
    }
  });

  // 楔形不变量：与 car-variety 同口径（Box 取 y+h/2，其余取 y）
  g.traverse((o) => {
    if (!o.isMesh) return;
    const col = o.material && o.material.color ? o.material.color.getHex() : 0;
    if (col === 0x000000) return;
    const p = (o.geometry && o.geometry.parameters) || {};
    const wp = new (o.position.constructor)();
    o.getWorldPosition(wp);
    wp.multiplyScalar(inv);
    const h = o.geometry.type === 'BoxGeometry' ? p.height : (p.height || 0);
    const top = wp.y + (o.geometry.type === 'BoxGeometry' ? h / 2 : 0);
    if (wp.x > 0.5) stats.frontTop = Math.max(stats.frontTop, top);
    if (wp.x < -0.5) stats.backTop = Math.max(stats.backTop, top);
  });

  // 逐部件取顶点范围
  const meshesByName = (n) => {
    const out = [];
    g.traverse((o) => { if (o.isMesh && o.name === n) out.push(o); });
    return out;
  };
  const range = (n) => meshesByName(n).map((m) => {
    const vs = allVerts(m);
    return {
      maxAbsZ: +Math.max(...vs.map((v) => Math.abs(v[2]))).toFixed(3),
      minX: +Math.min(...vs.map((v) => v[0])).toFixed(3),
      maxX: +Math.max(...vs.map((v) => v[0])).toFixed(3),
      maxY: +Math.max(...vs.map((v) => v[1])).toFixed(3),
    };
  });

  // 辐条面半径（合并几何，取顶点到轮心最大距离）
  // 顶点已换算成车体坐标，必须减去所在 pivot（轮心）的位置才是半径。
  const spokes = meshesByName('spoke').map((m) => {
    const c = new (m.position.constructor)();
    m.parent.getWorldPosition(c);
    c.multiplyScalar(inv);
    const vs = allVerts(m);
    return +Math.max(...vs.map((v) => Math.hypot(v[0] - c.x, v[1] - c.y))).toFixed(3);
  });
  const wheelR = meshes.filter((m) => m.name === 'wheel' && m.r != null).map((m) => m.r);
  const hubR = meshes.filter((m) => m.name === 'hub' && m.r != null).map((m) => m.r);

  // 整车几何签名：与 car-variety V4 同口径（全部 mesh 的宽/高/深 + 位置 + 倾角）。
  // 只用部件名判"专属"是不成立的：hoodPanel / shoulderLine / wingStem 这些形状语言
  // 在本轮三台新车上本来就共用。所以这里改判"整车签名不与其它 37 台重复"。
  const sigOf = (grp) => {
    grp.updateMatrixWorld(true);
    const k = 1 / (grp.scale.x || 1);
    const parts = [];
    grp.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const p = o.geometry.parameters || {};
      const wp = new (o.position.constructor)();
      o.getWorldPosition(wp);
      wp.multiplyScalar(k);
      const isBox = o.geometry.type === 'BoxGeometry';
      const w = isBox ? p.width : (p.radiusTop || 0) * 2;
      const h = isBox ? p.height : (p.height || 0);
      const d = isBox ? p.depth : (p.radiusTop || 0) * 2;
      parts.push([w, h, d, wp.x, wp.y, wp.z, o.rotation.z].map((v) => (+v).toFixed(3)).join(','));
    });
    return parts.sort().join('|');
  };
  const meSig = sigOf(g);
  const dup = [];
  for (const car of CARS) {
    if (car.id === 'hongs9') continue;
    const og = buildCarModel(car.color, car.accent, car.type, car.id, car.variant);
    if (sigOf(og) === meSig) dup.push(car.id);
    const geos = new Set(), mats = new Set();
    og.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
      else if (o.material) mats.add(o.material);
    });
    geos.forEach((x) => x.dispose()); mats.forEach((x) => x.dispose());
  }

  const out = {
    ready: true,
    id: me.id, type: me.type, color: me.color, accent: me.accent,
    meshCount: meshes.length,
    byName: meshes.reduce((acc, m) => { acc[m.name] = (acc[m.name] || 0) + 1; return acc; }, {}),
    wheelR, hubR, spokes,
    hood: range('hoodPanel'), stripe: range('centerStripe'),
    wing: meshes.filter((m) => m.name === 'rearWing'),
    endplates: meshes.filter((m) => m.name === 'wingEndplate'),
    stems: meshes.filter((m) => m.name === 'wingStem'),
    stats, dup,
  };
  const geos = new Set(), mats = new Set();
  g.traverse((o) => {
    if (o.geometry) geos.add(o.geometry);
    if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
    else if (o.material) mats.add(o.material);
  });
  geos.forEach((x) => x.dispose()); mats.forEach((x) => x.dispose());
  return out;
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
    chk('S0', '调试接口可取到红旗 S9', false, r.why || '');
  } else {
    const { byName, stats, meshCount, hood, stripe, wing, endplates, stems } = r;

    // ---------- S1 专属部件 ----------
    const need = {
      hoodPanel: 1, centerStripe: 1, shoulderLine: 2, wingStem: 2, wingEndplate: 2,
      headlight: 2, taillight: 1, diffuser: 1, sideSkirt: 2, sideIntake: 2,
      splitter: 1, spoke: 4,
    };
    const missing = Object.entries(need).filter(([k, v]) => (byName[k] || 0) < v);
    // 前脸大嘴的部件名可能被叫作 frontGrille / s9Grille / frontMouth，按词根认，别写死
    const mouthCount = Object.keys(byName)
      .filter((k) => /grille|mouth/i.test(k))
      .reduce((s, k) => s + byName[k], 0);
    chk('S1', '专属部件齐备且整车几何签名唯一',
      missing.length === 0 && mouthCount >= 1 && r.dup.length === 0,
      (missing.length ? '缺 ' + missing.map(([k, v]) => `${k}×${v}`).join(',') : '部件齐备')
      + ` ｜ 前脸大嘴 ${mouthCount}`
      + (r.dup.length ? ` ｜ 与其它车同模：${r.dup.join(',')}` : ' ｜ 与其它 37 台均不同'));

    // ---------- S2 红旗中线 ----------
    const st = stripe[0];
    const centered = !!st && st.maxAbsZ < 0.05;
    const span = st ? st.maxX - st.minX : 0;
    chk('S2', '红旗中线：居中且贯穿机盖',
      centered && span > 1.0,
      st ? `|z|max ${st.maxAbsZ} x ${st.minX}→${st.maxX}（跨度 ${r3(span)}）` : '未找到 centerStripe');

    // ---------- S3 黑机盖窄于翼子板 ----------
    const hw = hood.length ? Math.max(...hood.map((h) => h.maxAbsZ)) : 0;
    const gap = stats.hullMaxAbsZ - hw;
    chk('S3', '黑机盖明显窄于车肩（两侧留车身色翼子板）', hw > 0.1 && gap > 0.5,
      `机盖 ${r3(hw)} / 车肩 ${r3(stats.hullMaxAbsZ)} 差 ${r3(gap)}（>0.5）`);

    // ---------- S4 立柱式高位尾翼 ----------
    const wingTop = wing.length ? Math.max(...wing.map((m) => m.y)) : 0;
    const tailOk = wing.every((m) => m.x < -1.8);
    const epOk = endplates.length === 2 && endplates.every((m) => Math.abs(m.z) > 0.7)
      && endplates.every((m) => m.y > 0.9);
    const stemOk = stems.length === 2 && stems.every((m) => m.y < wingTop && m.y > 0.7);
    chk('S4', '立柱式高位宽尾翼（翼面+2 立柱+2 端板）',
      wing.length === 1 && wingTop >= 0.98 && tailOk && epOk && stemOk,
      `翼面 y ${r3(wingTop)} x ${wing.map((m) => m.x).join('/')}｜端板 z ${endplates.map((m) => r3(m.z)).join('/')}｜立柱 y ${stems.map((m) => r3(m.y)).join('/')}`);

    // ---------- S5 车身比例 ----------
    const len = stats.maxX - stats.minX;
    const wid = stats.maxAbsZ * 2;
    const hei = stats.maxY - stats.minY;
    chk('S5', '实车比例：低矮且宽体',
      hei / len < 0.26 && wid / len > 0.42 && wid / len < 0.55,
      `长 ${r3(len)} 宽 ${r3(wid)} 高 ${r3(hei)}｜高/长 ${r3(hei / len)}（<0.26）宽/长 ${r3(wid / len)}（0.42~0.55）`);

    // ---------- S6 放样曲面 + 座舱 ----------
    const shoulder = stats.hullMaxAbsZ - stats.canopyMaxAbsZ;
    chk('S6', '车身是连续放样曲面且有独立座舱罩',
      stats.hullType === 'BufferGeometry' && stats.hullVerts >= 500 && shoulder > 0.3,
      `${stats.hullType} / ${stats.hullVerts} 顶点｜车肩−座舱 ${r3(shoulder)}（>0.3）`);

    // ---------- S7 多辐轮圈 ----------
    const wOk = r.wheelR.length === 4 && r.wheelR.every((x) => x > 0.3);
    const hOk = r.hubR.length === 4 && r.hubR.every((x) => x > 0.15);
    const sOk = r.spokes.length === 4
      && r.spokes.every((x, i) => x < r.wheelR[i] * 0.95 && x > r.hubR[i] * 1.1);
    chk('S7', '多辐轮圈（辐条面介于轮毂与轮胎之间）',
      wOk && hOk && sOk,
      `胎 r ${r.wheelR[0]} 毂 r ${r.hubR[0]} 辐条 r ${r.spokes[0]}（需 ${r3(r.hubR[0] * 1.1)}~${r3(r.wheelR[0] * 0.95)}）`);

    // ---------- S8 车漆 ----------
    const c = r.color;
    const cr = ((c >> 16) & 255) / 255;
    const cg = ((c >> 8) & 255) / 255;
    const cb = (c & 255) / 255;
    chk('S8', '车漆为红旗红（R 高、G/B 低）',
      cr > 0.6 && cg < 0.25 && cb < 0.3,
      `#${c.toString(16).padStart(6, '0')} rgb(${r3(cr)},${r3(cg)},${r3(cb)})`);

    // ---------- S9 mesh 预算 ----------
    chk('S9', 'mesh 数仍在 30~40 预算内', meshCount >= 30 && meshCount <= 40, `实测 ${meshCount}`);

    // ---------- S10 类别不变量 ----------
    chk('S10', '仍在 wedge 类且前段低于后段',
      r.type === 'wedge' && stats.frontTop < stats.backTop,
      `type=${r.type} 前段顶 ${r3(stats.frontTop)} < 后段顶 ${r3(stats.backTop)}`);
  }

  console.log('=== 红旗 S9 专属车模 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id.padEnd(4)} ${x.name.padEnd(30)} ${x.detail}`);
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
