#!/usr/bin/env node
/**
 * 保时捷 911 GT3 RS（992）专属车模测试
 *
 * 背景：911 GT3 RS 原先复用「GT 赛车」通用剪影（方盒车身 + 高立柱翼），
 * 与实拍图无关。本套件验证"按实拍图重做的专属建模"是否真的落地，
 * 判据全部取自几何事实：部件命名、几何类型、顶点坐标、包围盒与比例。
 *
 * 覆盖：
 *   G1  专属部件齐备(机盖 NACA 散热口 / 天鹅颈立柱 / 黑色后保险杠)，且不为其它车复用
 *   G2  圆形大灯：两只球面灯组、左右对称、位于翼子板前上方
 *   G3  天鹅颈大尾翼：翼面高过车顶、位于车尾、大端板
 *   G4  机盖两片 NACA 散热口落在机盖表面（左右对称、贴近顶面）
 *   G5  实车比例：车顶高（高/长 0.25~0.32）、宽/长 0.40~0.52
 *   G6  车身是连续放样曲面（BufferGeometry、≥500 顶点），座舱罩明显窄于车肩
 *   G7  车漆为冰灰白（三通道都高、色差小），不是原来的黄色
 *   G8  金色多辐轮圈（辐条面色相偏金）+ 四轮仍为圆柱胎/圆柱毂
 *   G9  mesh 数仍在 30~40 预算内
 *   G10 仍在 gt 类，且保持"GT 翼面 ≥1.0"的类别不变量
 *
 * 用法：node tests/gt3rs-model.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9940 + Math.floor(Math.random() * 110);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-gt3-'));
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

const SUITE = String.raw`
(() => {
  const R = window.__race;
  const { CARS, buildCarModel } = R;
  const me = CARS.find((c) => c.id === 'gt3rs');
  if (!me) return { ready: false, why: 'gt3rs 不在车表里' };
  const g = buildCarModel(me.color, me.accent, me.type, me.id, me.variant);
  g.updateMatrixWorld(true);
  const inv = 1 / (g.scale.x || 1);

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
    hullVerts: 0, hullType: '', hullMaxAbsZ: 0, canopyMaxAbsZ: 0,
    canopyMaxY: 0, wingTop: 0,
  };
  g.traverse((o) => {
    if (!o.isMesh) return;
    const p = (o.geometry && o.geometry.parameters) || {};
    const wp = new (o.position.constructor)();
    o.getWorldPosition(wp);
    wp.multiplyScalar(inv);
    meshes.push({
      name: o.name || '(unnamed)',
      geo: o.geometry ? o.geometry.type : '?',
      x: +wp.x.toFixed(3), y: +wp.y.toFixed(3), z: +wp.z.toFixed(3),
      r: p.radiusTop != null ? +p.radiusTop.toFixed(4) : (p.radius != null ? +p.radius.toFixed(4) : null),
      h: p.height != null ? +p.height.toFixed(3) : null,
      color: o.material && o.material.color ? o.material.color.getHex() : 0,
      verts: o.geometry && o.geometry.attributes && o.geometry.attributes.position
        ? o.geometry.attributes.position.count : 0,
    });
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
      if (o.name === 'rearWing') stats.wingTop = Math.max(stats.wingTop, Y);
    }
    if (o.name === 'hull') {
      stats.hullVerts = meshes[meshes.length - 1].verts;
      stats.hullType = o.geometry.type;
    }
  });

  // 楔形/GT 不变量：与 car-variety 同口径（Box 取顶面）
  let frontTop = 0; let backTop = 0;
  g.traverse((o) => {
    if (!o.isMesh) return;
    const col = o.material && o.material.color ? o.material.color.getHex() : 0;
    if (col === 0x000000) return;
    const p = (o.geometry && o.geometry.parameters) || {};
    const wp = new (o.position.constructor)();
    o.getWorldPosition(wp);
    wp.multiplyScalar(inv);
    const h = o.geometry.type === 'BoxGeometry' ? p.height : 0;
    const top = wp.y + h / 2;
    if (wp.x > 0.5) frontTop = Math.max(frontTop, top);
    if (wp.x < -0.5) backTop = Math.max(backTop, top);
  });
  stats.frontTop = frontTop; stats.backTop = backTop;

  const byName3d = (n) => {
    const out = [];
    g.traverse((o) => { if (o.isMesh && o.name === n) out.push(o); });
    return out;
  };
  const range = (n) => byName3d(n).map((m) => {
    const vs = allVerts(m);
    return {
      minY: +Math.min(...vs.map((v) => v[1])).toFixed(3),
      maxY: +Math.max(...vs.map((v) => v[1])).toFixed(3),
      minZ: +Math.min(...vs.map((v) => v[2])).toFixed(3),
      maxZ: +Math.max(...vs.map((v) => v[2])).toFixed(3),
    };
  });

  const spokes = byName3d('spoke').map((m) => {
    const c = new (m.position.constructor)();
    m.parent.getWorldPosition(c);
    c.multiplyScalar(inv);
    return {
      r: +Math.max(...allVerts(m).map((v) => Math.hypot(v[0] - c.x, v[1] - c.y))).toFixed(3),
      color: m.material && m.material.color ? m.material.color.getHex() : 0,
    };
  });
  const wheelR = meshes.filter((m) => m.name === 'wheel' && m.r != null).map((m) => m.r);
  const hubR = meshes.filter((m) => m.name === 'hub' && m.r != null).map((m) => m.r);

  // 机盖表面高度（z=0 中线）用于判断 NACA 散热口是否贴在盖子上
  const hoodTop = (() => {
    const hv = [];
    g.traverse((o) => { if (o.isMesh && o.name === 'hoodPanel') hv.push(...allVerts(o)); });
    return hv.length ? +Math.max(...hv.filter((v) => Math.abs(v[2]) < 0.05).map((v) => v[1])).toFixed(3) : 0;
  })();

  // 整车几何签名：与 car-variety V4 同口径。只用部件名判"专属"不成立——
  // hoodPanel / roofScoop / diffuserFin 这些形状语言在本轮三台新车上本来就共用。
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
    if (car.id === 'gt3rs') continue;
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
    id: me.id, type: me.type, color: me.color,
    meshCount: meshes.length,
    byName: meshes.reduce((acc, m) => { acc[m.name] = (acc[m.name] || 0) + 1; return acc; }, {}),
    wheelR, hubR, spokes, hoodTop,
    headlights: meshes.filter((m) => m.name === 'headlight'),
    ducts: range('nacaDuct'),
    wing: meshes.filter((m) => m.name === 'rearWing'),
    endplates: meshes.filter((m) => m.name === 'wingEndplate'),
    pylons: meshes.filter((m) => m.name === 'swanPylon'),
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
    chk('G0', '调试接口可取到 911 GT3 RS', false, r.why || '');
  } else {
    const { byName, stats, meshCount, headlights, ducts, wing, endplates, pylons } = r;

    // ---------- G1 专属部件 ----------
    const need = {
      nacaDuct: 2, swanPylon: 2, rearBumper: 1, headlight: 2, rearWing: 1,
      wingEndplate: 2, diffuser: 1, diffuserFin: 2, sideSkirt: 2, sideIntake: 2,
      frontIntake: 1, splitter: 1, taillight: 1, spoke: 4,
    };
    const missing = Object.entries(need).filter(([k, v]) => (byName[k] || 0) < v);
    chk('G1', '专属部件齐备且整车几何签名唯一',
      missing.length === 0 && r.dup.length === 0,
      (missing.length ? '缺 ' + missing.map(([k, v]) => `${k}×${v}`).join(',') : '部件齐备')
      + (r.dup.length ? ` ｜ 与其它车同模：${r.dup.join(',')}` : ' ｜ 与其它 37 台均不同'));

    // ---------- G2 圆形大灯 ----------
    const sphereOk = headlights.length === 2 && headlights.every((m) => m.geo === 'SphereGeometry'
      && m.r > 0.1 && m.r < 0.18);
    const placeOk = headlights.length === 2 && headlights.every((m) => m.x > 1.5 && m.x < 1.9
      && m.y > 0.6 && Math.abs(m.z) > 0.5 && Math.abs(m.z) < 0.7);
    const symOk = headlights.length === 2 && Math.abs(headlights[0].z + headlights[1].z) < 0.01;
    chk('G2', '圆形大灯：两只球面灯组、左右对称、落在翼子板前上方',
      sphereOk && placeOk && symOk,
      headlights.map((m) => `${m.geo} r=${m.r} (${m.x},${m.y},${m.z})`).join(' ｜ '));

    // ---------- G3 天鹅颈大尾翼 ----------
    const wingTop = stats.wingTop;
    const epOk = endplates.length === 2 && endplates.every((m) => Math.abs(m.z) > 0.75)
      && endplates.every((m) => m.y > 1.0);
    const pylonOk = pylons.length === 2 && pylons.every((m) => m.y > 0.9 && m.y < wingTop)
      && pylons[0].z * pylons[1].z < 0;
    chk('G3', '天鹅颈大尾翼：翼面高过车顶、双立柱、大端板',
      wing.length === 1 && wingTop >= 1.25 && wing[0].x < -1.9 && epOk && pylonOk,
      `翼面顶 ${r3(wingTop)} x ${wing.length ? r3(wing[0].x) : '-'}｜立柱 y ${pylons.map((m) => r3(m.y)).join('/')}｜端板 z ${endplates.map((m) => r3(m.z)).join('/')}`);

    // ---------- G4 机盖 NACA 散热口 ----------
    const onHood = (d) => d.minY > 0.5 && d.maxY < 0.80 && Math.abs(d.maxY - r.hoodTop) < 0.06;
    const ductOk = ducts.length === 2
      && ducts.every((d) => onHood(d) && Math.abs(d.maxZ - d.minZ) > 0.1)
      && ducts[0].minZ * ducts[1].maxZ < 0;
    chk('G4', '机盖两片 NACA 散热口（左右对称、贴在盖面上）',
      ductOk, `散热口 y ${ducts.map((d) => `${d.minY}~${d.maxY}`).join('/')} z ${ducts.map((d) => `${d.minZ}~${d.maxZ}`).join('/')}｜盖面 y≈${r3(r.hoodTop)}`);

    // ---------- G5 车身比例 ----------
    const len = stats.maxX - stats.minX;
    const wid = stats.maxAbsZ * 2;
    const hei = stats.maxY - stats.minY;
    chk('G5', '实车比例：车顶高、宽体',
      hei / len > 0.25 && hei / len < 0.32 && wid / len > 0.40 && wid / len < 0.52,
      `长 ${r3(len)} 宽 ${r3(wid)} 高 ${r3(hei)}｜高/长 ${r3(hei / len)}（0.25~0.32）宽/长 ${r3(wid / len)}（0.40~0.52）`);

    // ---------- G6 放样曲面 + 座舱 ----------
    const shoulder = stats.hullMaxAbsZ - stats.canopyMaxAbsZ;
    chk('G6', '车身是连续放样曲面且座舱罩明显窄于车肩',
      stats.hullType === 'BufferGeometry' && stats.hullVerts >= 500 && shoulder > 0.3,
      `${stats.hullType} / ${stats.hullVerts} 顶点｜车肩−座舱 ${r3(shoulder)}（>0.3）`);

    // ---------- G7 车漆 ----------
    const c = r.color;
    const cr = ((c >> 16) & 255) / 255;
    const cg = ((c >> 8) & 255) / 255;
    const cb = (c & 255) / 255;
    const chroma = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
    chk('G7', '车漆为冰灰白（三通道都高且近中性）',
      Math.min(cr, cg, cb) > 0.75 && chroma < 0.08,
      `#${c.toString(16).padStart(6, '0')} rgb(${r3(cr)},${r3(cg)},${r3(cb)}) 色差 ${r3(chroma)}（<0.08）`);

    // ---------- G8 金色多辐轮圈 ----------
    const wOk = r.wheelR.length === 4 && r.wheelR.every((x) => x > 0.3);
    const hOk = r.hubR.length === 4 && r.hubR.every((x) => x > 0.15);
    const sp = r.spokes;
    const goldOk = sp.length === 4 && sp.every((s) => {
      const sr = ((s.color >> 16) & 255) / 255;
      const sg = ((s.color >> 8) & 255) / 255;
      const sb = (s.color & 255) / 255;
      return sr > 0.6 && sg > 0.45 && sb < 0.45 && sr > sb + 0.25;
    });
    const rOk = sp.length === 4 && sp.every((s, i) => s.r < r.wheelR[i] * 0.95 && s.r > r.hubR[i] * 1.1);
    chk('G8', '金色多辐轮圈（辐条面介于轮毂与轮胎之间）', wOk && hOk && goldOk && rOk,
      `胎 r ${r.wheelR[0]} 毂 r ${r.hubR[0]} 辐条 r ${sp[0] ? sp[0].r : '-'} 色 #${(sp[0] ? sp[0].color : 0).toString(16).padStart(6, '0')}`);

    // ---------- G9 mesh 预算 ----------
    chk('G9', 'mesh 数仍在 30~40 预算内', meshCount >= 30 && meshCount <= 40, `实测 ${meshCount}`);

    // ---------- G10 类别不变量 ----------
    chk('G10', '仍在 gt 类且翼面高度 ≥1.0',
      r.type === 'gt' && wingTop >= 1.0,
      `type=${r.type} 翼面顶 ${r3(wingTop)}（≥1.0）｜前段顶 ${r3(stats.frontTop)} 后段顶 ${r3(stats.backTop)}`);
  }

  console.log('=== 保时捷 911 GT3 RS 专属车模 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id.padEnd(4)} ${x.name.padEnd(38)} ${x.detail}`);
  }
  console.log('='.repeat(100));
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
