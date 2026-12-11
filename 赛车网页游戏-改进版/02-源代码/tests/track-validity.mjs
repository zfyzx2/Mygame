#!/usr/bin/env node
/**
 * 赛道合法性测试（阶段三）
 *
 * 现有 4 个边界套件只验"车不会出界"，不验赛道本身是否合法。
 * 这里补上：数量、自交/最小间距、四档难度可构建、尺寸与检查点合理性。
 *
 * 用法：node tests/track-validity.mjs [html]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const BASE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'track-baseline.json');

const ARG = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'dist/race-debug.html';
const TARGET = /^https?:\/\//i.test(ARG)
  ? ARG + (ARG.includes('?') ? '&' : '?') + 'debug=1'
  : 'file:///' + path.resolve(ARG).replace(/\\/g, '/').replace(/ /g, '%20') + '?debug=1';
const PORT = 9250 + Math.floor(Math.random() * 150);
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-tv-'));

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

// 轮询等待条件成立：避免固定 sleep 在高负载下偶发超时（不改变任何验收阈值）
async function waitFor(expr, timeoutMs = 20000, stepMs = 400) {
  const t0 = Date.now();
  for (;;) {
    const v = await ev(expr);
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) return null;
    await sleep(stepMs);
  }
}

const SUITE = String.raw`
(() => {
  const R = window.__race;
  const NEW_IDS = ['alpine-ridge', 'harbor-dock', 'desert-oval', 'canyon-s', 'stadium-inner', 'ridge-tech'];
  const out = { count: 0, tracks: [], builds: [], errors: [] };

  out.count = R.TRACK_DEFS.length;

  for (const def of R.TRACK_DEFS) {
    const rec = { id: def.id, name: def.name, difficulty: def.difficulty,
                  baseWidth: def.baseWidth, points: def.points.length, isNew: NEW_IDS.includes(def.id) };

    // 控制点间距与检查点单调性
    let minGap = Infinity;
    for (let i = 0; i < def.points.length; i++) {
      const a = def.points[i], b = def.points[(i + 1) % def.points.length];
      minGap = Math.min(minGap, Math.hypot(a[0] - b[0], a[1] - b[1]));
    }
    rec.minGap = +minGap.toFixed(1);
    const g = def.gateFractions || [];
    rec.gatesOk = g.every((v, i) => v > 0 && v < 1 && (i === 0 || v > g[i - 1]));

    // 用 difficulty 2 建一次，量长度与最小间距
    R.buildTrack({ ...def, difficulty: 2, laps: 2 });
    const t = R.track;
    rec.length = +t.length.toFixed(0);
    rec.width = t.width;
    rec.halfWidth = t.halfWidth;

    // 抽稀后做最小间距：只比较沿赛道相距 > 200m 的点对（同一条腿上的近点不算冲突）
    const stride = Math.max(1, Math.floor(t.count / 420));
    const pts = [];
    for (let i = 0; i < t.count; i += stride) {
      pts.push({ x: t.samples[i].x, z: t.samples[i].z, y: t.samples[i].y, s: i * t.step, k: t.samples[i].k });
    }
    // 净距分两层判定：
    //  同一层（高差 < 4m）必须容得下整幅路面；
    //  平面重叠但高差 ≥ 4m 属于立交上跨/下穿，用垂直净距把关（跟车相机 7.6m，要留够）。
    let minClear = Infinity, where = null, crossMinDy = Infinity, crossPairs = 0;
    const P = t.length;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        let ds = Math.abs(pts[i].s - pts[j].s);
        ds = Math.min(ds, P - ds);
        if (ds < Math.max(200, t.width * 5)) continue;
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
        const dy = Math.abs(pts[i].y - pts[j].y);
        if (dy >= 4) {
          if (d < t.width) { crossPairs++; if (dy < crossMinDy) crossMinDy = dy; }
        } else if (d < minClear) {
          minClear = d; where = Math.round(pts[i].s);
        }
      }
    }
    rec.minClear = +minClear.toFixed(1);
    rec.crossMinDy = crossPairs ? +crossMinDy.toFixed(1) : null;
    rec.crossPairs = crossPairs;
    rec.clearOk = minClear >= t.width * 1.05 && (crossPairs === 0 || crossMinDy >= 8);
    rec.clearWhere = where;
    rec.hasNaN = t.samples.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z));
    let rails = null, posts = null;
    t.group.traverse((obj) => {
      if (obj.name === 'guardrail-rails') rails = obj;
      if (obj.name === 'guardrail-posts') posts = obj;
    });
    rec.guardrailsOk = !!rails && rails.geometry.attributes.position.count > 0
      && !!posts && posts.isInstancedMesh && posts.count >= Math.ceil(t.length / 6) * 2;
    out.tracks.push(rec);
  }

  // 四档难度全部可构建
  for (const def of R.TRACK_DEFS) {
    for (let d = 1; d <= 4; d++) {
      try {
        R.buildTrack({ ...def, difficulty: d, laps: 2 });
        const t = R.track;
        const ok = t.length > 0 && t.samples.length > 100 && t.samples.every((p) => Number.isFinite(p.x));
        out.builds.push({ id: def.id, d, ok, len: +t.length.toFixed(0), w: t.width });
      } catch (e) {
        out.builds.push({ id: def.id, d, ok: false, err: String(e).slice(0, 80) });
      }
    }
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
  const rows = [];
  const chk = (id, name, ok, detail) => rows.push({ id, name, ok, detail });

  chk('V1', '赛道数量为 25（10 条基线 + 15 条常驻）', r.count === 25, '实际 ' + r.count);

  const bad = r.tracks.filter((t) => !t.clearOk || t.hasNaN || !t.gatesOk || t.minGap < 12);
  const crossNote = r.tracks.filter((t) => t.crossPairs > 0)
    .map((t) => `${t.id} 上跨净高${t.crossMinDy}m`).join('，');
  chk('V2', '赛道无非法自交/过近/控制点过密',
    bad.length === 0,
    bad.length
      ? bad.map((t) => `${t.id} 同层间距${t.minClear}m(宽${t.width}) 跨层净高${t.crossMinDy}`).join('; ')
      : '同层全部 ≥ 路宽，' + (crossNote || '无跨层'));

  // 常驻赛道里有几条短环道约 1.0km，下限放宽到 0.9km
  const lenBad = r.tracks.filter((t) => t.length < 900 || t.length > 4000);
  chk('V3', '赛道长度在 0.9–4.0 km', lenBad.length === 0,
    lenBad.length ? lenBad.map((t) => t.id + '=' + t.length + 'm').join('; ') : r.tracks.map((t) => t.id.slice(0, 6) + ':' + t.length).join(' '));

  const buildBad = r.builds.filter((b) => !b.ok);
  chk('V4', '25 条 × 4 档难度全部可构建', buildBad.length === 0,
    buildBad.length ? buildBad.slice(0, 3).map((b) => `${b.id}@${b.d}`).join('; ') : `${r.builds.length} 组全部成功`);

  const fenceBad = r.tracks.filter((t) => !t.guardrailsOk);
  chk('V4b', '25 条赛道均生成立体围栏', fenceBad.length === 0,
    fenceBad.length ? fenceBad.map((t) => t.id).join('; ') : '双横杆与实例化立柱均存在');

  // 宽度个性：同一难度下 9 条赛道不应全部等宽
  const atNormal = r.builds.filter((b) => b.d === 2).map((b) => b.w);
  const distinct = new Set(atNormal).size;
  chk('V5', '同一难度下赛道宽度有区分度', distinct >= 4, `普通难度出现 ${distinct} 种宽度：${[...new Set(atNormal)].sort((a, b) => a - b).join('/')}`);


  // ---- V6 基线快照（Node 侧读写） ----
  let snapshot = null;
  try { snapshot = JSON.parse(fs.readFileSync(BASE_FILE, 'utf8')); } catch { snapshot = null; }
  const now = {};
  r.tracks.forEach((t) => { now[t.id] = { length: t.length, minClear: t.minClear, width: t.width }; });
  if (!snapshot) {
    fs.writeFileSync(BASE_FILE, JSON.stringify({ at: new Date().toISOString(), tracks: now }, null, 2));
    chk('V6', '赛道基线快照已建立', true, '写入 ' + Object.keys(now).length + ' 条');
  } else {
    const drift = [];
    for (const id of Object.keys(snapshot.tracks)) {
      const a = snapshot.tracks[id], b = now[id];
      if (!b) { drift.push(id + ' 缺失'); continue; }
      if (Math.abs(a.length - b.length) / a.length > 0.02) drift.push(id + ' 长度差 ' + (100 * (b.length - a.length) / a.length).toFixed(1) + '%');
      if (Math.abs(a.minClear - b.minClear) / a.minClear > 0.02) drift.push(id + ' 间距差 ' + (100 * (b.minClear - a.minClear) / a.minClear).toFixed(1) + '%');
    }
    chk('V6', '赛道几何相对基线未漂移(±2%)', drift.length === 0, drift.join('; ') || '一致');
  }

  // ---- V7~V9 UI 层：选赛道页要真的把 9 条赛道与难度呈现出来 ----
  // 数据层合法不代表玩家看得见；这三条专门验"能看见、能分辨、能记住"。
  await ev(`document.getElementById('car-confirm').click()`);
  // 等待分帧渲染全部完成（25 条赛道卡），而不是固定等 3 秒：
  // 卡片由 requestIdleCallback 每批 3 张挂载，软件渲染下空闲回调很慢，
  // 只等到 12 张就取数会读到未挂完的半成品列表。
  await waitFor(`(() => {
    const el = document.getElementById('track-list');
    return el && el.querySelectorAll('.track-card').length >= ${r.count};
  })()`, 45000);
  await sleep(200);
  const ui1 = await ev(`(() => {
    const all = Array.from(document.getElementById('track-list').children)
      .filter((el) => el.classList && el.classList.contains('track-card'));
    // 真实赛道卡带难度徽章；"自定义/一AI 生成"两个入口卡是 special 缩略图，需与赛道卡区分开
    const race = all.filter((c) => c.querySelector('.t-diff'));
    const entry = all.filter((c) => c.querySelector('.thumb.special'));
    const order = all.map((c) => (c.querySelector('.t-diff') ? 'R' : c.querySelector('.thumb.special') ? 'E' : '?'));
    return {
      visible: !document.getElementById('select').classList.contains('hidden'),
      count: race.length,
      entryCount: entry.length,
      order: order.join(''),
      badges: race.map((c) => {
        const b = c.querySelector('.t-diff');
        return { stars: (b.textContent.match(/\u2605/g) || []).length, d: Number(b.dataset.diff) };
      }),
      widths: race.map((c) => ((c.querySelector('.t-width') || {}).textContent || '').trim()),
    };
  })()`);
  // 入口卡（我的地图 / 编辑器）已迁出赛道列表，这里只校验赛道卡本身
  chk('V7', '选赛道页渲染出 25 张赛道卡', ui1.visible && ui1.count === r.count,
    '可见=' + (ui1.visible ? 1 : 0) + ' 赛道卡=' + ui1.count);

  // 顺序：赛道必须连续排列，不能被分帧渲染截断
  const expectedOrder = 'R'.repeat(ui1.count);
  chk('V7b', '赛道卡连续排列', ui1.order === expectedOrder,
    '实际 ' + ui1.order + '，期望 ' + expectedOrder);

  const badgeBad = ui1.badges.map((b, i) => (b && b.stars === b.d && b.d >= 1 && b.d <= 4 ? null : 'card' + i + '=' + JSON.stringify(b))).filter(Boolean);
  chk('V8', '每张卡显示难度星级且与定义一致', badgeBad.length === 0,
    badgeBad.length ? badgeBad.slice(0, 3).join('; ') : ui1.badges.map((b) => b.stars).join(''));

  // 切到"大师"，宽度文本必须整体变小，且选择写进存档
  const widthNums = (arr) => arr.map((t) => Number((t.match(/\d+/) || [0])[0]) || 0);
  const wBefore = widthNums(ui1.widths);
  await ev(`(() => { const s = document.getElementById('opt-diff'); s.value = '4'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`(() => {
    const el = document.getElementById('track-list');
    // 同样要等 25 张卡全部重建完成，否则前后两次宽度数组长度不一致
    if (!el || el.querySelectorAll('.track-card').length < ${r.count}) return false;
    // 等重建后的卡片确实换成了"大师"宽度，而非还是上一轮的 DOM
    const w = el.querySelector('.track-card .t-width');
    return w && /宽 (20|19|16|23|14) m/.test(w.textContent);
  })()`, 45000);
  await sleep(200);
  const ui2 = await ev(`(() => {
    const cards = Array.from(document.getElementById('track-list').children)
      .filter((el) => el.classList && el.classList.contains('track-card') && el.querySelector('.t-diff'));
    let stored = null;
    try {
      // 新存档为单档 race_save；保留旧 key 回退，兼容未迁移的环境
      const raw = JSON.parse(localStorage.getItem('race_save') || 'null');
      stored = raw && raw.settings ? raw.settings : JSON.parse(localStorage.getItem('race_settings') || 'null');
    } catch {}
    return {
      widths: cards.map((c) => ((c.querySelector('.t-width') || {}).textContent || '').trim()),
      storedDiff: stored ? stored.difficulty : null,
      selValue: document.getElementById('opt-diff').value,
    };
  })()`);
  const wAfter = widthNums(ui2.widths);
  const strictlyNarrower = wBefore.length === r.count && wAfter.length === r.count
    && wAfter.every((w, i) => w > 0 && w < wBefore[i]);
  chk('V9', '切到大师：赛道变窄且选择已持久化',
    strictlyNarrower && ui2.storedDiff === 4 && ui2.selValue === '4',
    '宽度 ' + wBefore.join('/') + ' → ' + wAfter.join('/') + '，存档 difficulty=' + ui2.storedDiff);

  // ---- V10 真刷新：难度选择必须跨会话保留，否则等于"每次都回到普通" ----
  await send('Page.enable');
  await send('Page.reload', { ignoreCache: false });
  await sleep(4200);
  let restored = null;
  for (let i = 0; i < 12 && !restored; i++) {
    restored = await ev(`(() => {
      const sel = document.getElementById('opt-diff');
      return sel && sel.value ? { value: sel.value } : null;
    })()`);
    if (!restored) await sleep(400);
  }
  chk('V10', '刷新后难度选择仍为上次的大师', !!restored && restored.value === '4',
    '刷新后 opt-diff=' + (restored && restored.value));

  console.log('=== 赛道合法性 ===');
  let fails = 0;
  for (const x of rows) {
    if (!x.ok) fails++;
    console.log(`${x.ok ? '  [OK]' : '  [!!]'} ${x.id} ${x.name.padEnd(28)} ${x.detail}`);
  }
  if (process.argv.includes('--verbose')) {
    console.log('\n逐条：');
    r.tracks.forEach((t) => console.log(`  ${t.id.padEnd(15)} 长度 ${t.length}m 宽 ${t.width}m 最小间距 ${t.minClear}m 控制点间距 ${t.minGap}m ${t.isNew ? '(新)' : ''}`));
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
