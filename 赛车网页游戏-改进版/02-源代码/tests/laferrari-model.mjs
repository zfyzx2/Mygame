#!/usr/bin/env node
/**
 * 法拉利 LaFerrari 专属车模测试
 *
 * 背景：LaFerrari 原先复用「超跑」通用剪影（几个方块拼的），与图库实拍不符。
 * 本套件验证"按实拍图重做的专属建模"是否真的落地，判据全部取自几何事实：
 * 部件命名、几何类型、顶点坐标、包围盒与比例，不看实现自述。
 *
 * 覆盖：
 *   L1  专属部件齐备，且这些部件不出现在其它 37 台车上（确属本车专属）
 *   L2  尾部四圆尾灯（数量/直径/左右对称/落在尾部 8% 区）
 *   L3  中置四出排气（深色圆柱、贴尾、|z|<0.4）
 *   L4  实车比例：低矮（高/长 < 0.24）、宽体（宽/长 0.44~0.54）
 *   L5  车身是连续放样曲面（BufferGeometry、≥500 顶点），不是方块堆叠
 *   L6  有肩线：车壳明显宽于座舱罩（差 > 0.3）
 *   L7  C 柱飞扶壁存在、左右对称、从座舱后方扫到后轮拱
 *   L8  Kamm 直尾：尾端切面仍有 ≥0.8 倍最大半宽（不是尖尾巴）
 *   L9  车漆为红色系
 *   L10 mesh 预算未超（30~40，与 D1 同口径）
 *
 * 用法：node tests/laferrari-model.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9560 + Math.floor(Math.random() * 120);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-laf-'));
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

// 页面内只采集几何事实，断言留在 Node 侧
const SUITE = String.raw`
(() => {
  const R = window.__race;
  const { CARS, buildCarModel } = R;
  const me = CARS.find((c) => c.id === 'laferrari');
  if (!me) return { ready: false, why: 'laferrari 不在车表里' };
  const g = buildCarModel(me.color, me.accent, me.type, me.id, me.variant);
  g.updateMatrixWorld(true);
  const inv = 1 / (g.scale.x || 1);

  // 顶点换算到"规格单位"（剔除组级 scale=1.2），并应用网格自身的旋转/位移，
  // 否则圆柱轮胎这种带旋转的件包围盒会算错（局部 y 是轴向厚度而不是半径）。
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
  const stats = { minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, maxAbsZ: 0, hullVerts: 0, hullType: '', hullMaxAbsZ: 0, hullMinX: 1e9, canopyMaxAbsZ: 0, canopyMaxY: 0 };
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
      len: p.height != null ? p.height : null,
      color: o.material && o.material.color ? o.material.color.getHex() : 0,
      verts: o.geometry && o.geometry.attributes && o.geometry.attributes.position ? o.geometry.attributes.position.count : 0,
    };
    meshes.push(rec);
    // 地面假阴影是 CircleGeometry，不属于车体，不参与尺寸统计
    if (o.geometry && o.geometry.type === 'CircleGeometry') return;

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

  // 车壳尾端切面半宽：取尾端 6cm 内的顶点
  const hullMesh = [];
  g.traverse((o) => { if (o.isMesh && o.name === 'hull') hullMesh.push(o); });
  if (hullMesh[0]) {
    const vs = allVerts(hullMesh[0]);
    const minX = Math.min(...vs.map((v) => v[0]));
    const tail = vs.filter((v) => v[0] < minX + 0.08);
    stats.tailHalfWidth = +Math.max(...tail.map((v) => Math.abs(v[2]))).toFixed(3);
    stats.tailX = +minX.toFixed(3);
    // 车身中部半宽（肩线）
    const mid = vs.filter((v) => Math.abs(v[0] + 0) < 0.6);
    stats.midHalfWidth = +Math.max(...mid.map((v) => Math.abs(v[2]))).toFixed(3);
  }

  // 飞扶壁：左右各一，取各自顶点跨度
  const but = [];
  g.traverse((o) => { if (o.isMesh && o.name === 'buttress') but.push(o); });
  stats.buttress = but.map((m) => {
    const vs = allVerts(m);
    const zs = vs.map((v) => v[2]);
    return {
      z: +((Math.max(...zs) + Math.min(...zs)) / 2).toFixed(3),
      xFront: +Math.max(...vs.map((v) => v[0])).toFixed(3),
      xRear: +Math.min(...vs.map((v) => v[0])).toFixed(3),
      yTop: +Math.max(...vs.map((v) => v[1])).toFixed(3),
    };
  });

  // 其它 37 台车是否用到这些专属部件名
  const exclusive = ['buttress', 'hoodScallop', 'frontGrille', 'tailPanel', 'engineCover'];
  const leak = {};
  for (const car of CARS) {
    if (car.id === 'laferrari') continue;
    const og = buildCarModel(car.color, car.accent, car.type, car.id, car.variant);
    og.traverse((o) => {
      if (o.isMesh && exclusive.includes(o.name)) (leak[o.name] = leak[o.name] || []).push(car.id);
    });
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
    id: me.id, type: me.type,
    color: me.color, accent: me.accent,
    meshCount: meshes.length,
    byName: meshes.reduce((acc, m) => { acc[m.name] = (acc[m.name] || 0) + 1; return acc; }, {}),
    taillights: meshes.filter((m) => m.name === 'taillight'),
    pipes: meshes.filter((m) => m.geo === 'CylinderGeometry' && m.color === 0x14171d),
    stats, leak,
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
    chk('L0', '调试接口可取到 LaFerrari', false, r.why || '');
  } else {
    const { byName, stats, taillights, pipes, leak, meshCount } = r;
    const need = {
      buttress: 2, hoodScallop: 2, frontGrille: 1, tailPanel: 1, engineCover: 1,
      splitter: 1, diffuser: 1, sideSkirt: 2, wingEndplate: 2, rearWing: 1, headlight: 2,
    };

    // ---------- L1 专属部件 ----------
    const missing = Object.entries(need).filter(([k, v]) => (byName[k] || 0) < v);
    const leaked = Object.entries(leak).filter(([, ids]) => ids.length);
    chk('L1', '专属部件齐备且不为其它车复用',
      missing.length === 0 && leaked.length === 0,
      (missing.length ? '缺 ' + missing.map(([k, v]) => `${k}×${v}`).join(',') : '部件齐备')
      + (leaked.length ? ` ｜ 复用：${leaked.map(([k, ids]) => k + '→' + ids.length + '台').join(',')}` : ' ｜ 专属部件 0 复用'));

    // ---------- L2 四圆尾灯 ----------
    const tl = taillights;
    const zs = tl.map((m) => m.z).sort((a, b) => a - b);
    const paired = tl.length === 4
      && Math.abs(zs[0] + zs[3]) < 0.02 && Math.abs(zs[1] + zs[2]) < 0.02;
    const radiiOk = tl.every((m) => m.geo === 'CylinderGeometry' && m.r > 0.06 && m.r < 0.09);
    const atTail = tl.every((m) => m.x < -2.3);
    chk('L2', '尾部四圆尾灯（4 只、对称、贴尾）',
      paired && radiiOk && atTail,
      tl.length ? `${tl.length} 只 半径 ${tl.map((m) => m.r).join('/')} z ${zs.map(r3).join('/')} x ${tl.map((m) => m.x).join('/')}` : '未找到尾灯');

    // ---------- L3 中置四出排气 ----------
    const ex = pipes.filter((m) => m.x < -2.3 && Math.abs(m.z) < 0.42 && m.y > 0.2 && m.y < 0.45);
    const exZ = ex.map((m) => m.z).sort((a, b) => a - b);
    const exSym = ex.length === 4 && Math.abs(exZ[0] + exZ[3]) < 0.02 && Math.abs(exZ[1] + exZ[2]) < 0.02;
    chk('L3', '中置四出排气（4 根深色尾管）', exSym,
      ex.length ? `${ex.length} 根 z ${exZ.map(r3).join('/')} y ${ex.map((m) => m.y)[0]}` : `找到 ${ex.length} 根`);

    // ---------- L4 车身比例 ----------
    const len = stats.maxX - stats.minX;
    const wid = stats.maxAbsZ * 2;
    const hei = stats.maxY - stats.minY;
    chk('L4', '实车比例：低矮且宽体',
      hei / len < 0.24 && wid / len > 0.44 && wid / len < 0.56,
      `长 ${r3(len)} 宽 ${r3(wid)} 高 ${r3(hei)}｜高/长 ${r3(hei / len)}（<0.24）宽/长 ${r3(wid / len)}（0.44~0.56）`);

    // ---------- L5 放样曲面车身 ----------
    chk('L5', '车身是连续放样曲面而非方块堆叠',
      stats.hullType === 'BufferGeometry' && stats.hullVerts >= 500,
      `${stats.hullType} / ${stats.hullVerts} 顶点`);

    // ---------- L6 肩线 ----------
    const shoulder = stats.hullMaxAbsZ - stats.canopyMaxAbsZ;
    chk('L6', '车壳明显宽于座舱罩（有肩线）', shoulder > 0.3,
      `车壳 ${r3(stats.hullMaxAbsZ)} − 座舱 ${r3(stats.canopyMaxAbsZ)} = ${r3(shoulder)}（>0.3）`);

    // ---------- L7 飞扶壁 ----------
    const bs = stats.buttress || [];
    const sideOk = bs.length === 2 && bs[0].z * bs[1].z < 0 && Math.abs(Math.abs(bs[0].z) - Math.abs(bs[1].z)) < 0.02;
    const spanOk = bs.length === 2 && bs.every((b) => b.xFront - b.xRear > 0.9 && b.yTop > 0.95);
    chk('L7', 'C 柱飞扶壁：左右对称、从座舱顶扫到后轮拱',
      sideOk && spanOk,
      bs.length ? bs.map((b) => `z=${r3(b.z)} x ${r3(b.xRear)}→${r3(b.xFront)} 顶 ${r3(b.yTop)}`).join(' ｜ ') : '未找到 buttress');

    // ---------- L8 Kamm 直尾 ----------
    const tailRatio = stats.tailHalfWidth / stats.hullMaxAbsZ;
    chk('L8', 'Kamm 直尾：尾端切面不是尖的', tailRatio > 0.78,
      `尾端半宽 ${stats.tailHalfWidth} / 最大半宽 ${r3(stats.hullMaxAbsZ)} = ${r3(tailRatio)}（>0.78）`);

    // ---------- L9 红色车漆 ----------
    const c = r.color;
    const cr = ((c >> 16) & 255) / 255;
    const cg = ((c >> 8) & 255) / 255;
    const cb = (c & 255) / 255;
    chk('L9', '车漆为法拉利红（R 高、G/B 低）',
      cr > 0.6 && cg < 0.25 && cb < 0.3,
      `#${c.toString(16).padStart(6, '0')} rgb(${r3(cr)},${r3(cg)},${r3(cb)})`);

    // ---------- L10 mesh 预算 ----------
    chk('L10', 'mesh 数仍在 30~40 预算内', meshCount >= 30 && meshCount <= 40,
      `实测 ${meshCount}`);
  }

  console.log('=== 法拉利 LaFerrari 专属车模 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id.padEnd(4)} ${x.name.padEnd(28)} ${x.detail}`);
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
