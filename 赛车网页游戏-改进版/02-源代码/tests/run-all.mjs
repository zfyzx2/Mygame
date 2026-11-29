#!/usr/bin/env node
/**
 * 统一测试入口：依次运行全部边界/碰撞/流程测试，任一失败即整体失败。
 *
 *   node tests/run-all.mjs [html]
 *
 * 套件：
 *   projection-consistency  边界处投影反解一致性
 *   collision-bounds        斜向/连续碰撞、投影跳变、弯心、倒车、回赛道
 *   bounds-track            定向场景（低速冲出、45°斜向、弯心外推、倒车、连续撞击）
 *   fuzz-bounds             随机输入长跑（含碰撞）
 *   elevation-track         立体赛道：高度剖面 / 高架隧道 / 贴地 / 立交投影
 *   sky-trees               天空与树木：天穹/云层/主题化/树木细化/预算
 *   smoke / e2e-race        真实浏览器加载与整局流程
 *   laferrari-model         法拉利 LaFerrari 专属车模
 *   s9-model / u9x-model / gt3rs-model
 *                           红旗 S9 / 仰望 U9X / 保时捷 911 GT3 RS 专属车模（本轮新增）
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = process.argv[2] || path.join(ROOT, 'dist', 'race-debug.html');

const SUITES = [
  ['驾驶手感', 'tests/handling.mjs', [HTML]],
  ['双人分屏HUD', 'tests/split-hud.mjs', [HTML]],
  ['车型区分度', 'tests/car-variety.mjs', [HTML]],
  ['车模精细度', 'tests/car-detail.mjs', [HTML]],
  ['拉法专属车模', 'tests/laferrari-model.mjs', [HTML]],
  ['红旗S9专属车模', 'tests/s9-model.mjs', [HTML]],
  ['仰望U9X专属车模', 'tests/u9x-model.mjs', [HTML]],
  ['911GT3RS专属车模', 'tests/gt3rs-model.mjs', [HTML]],
  ['赛道与难度', 'tests/track-validity.mjs', [HTML]],
  ['立体赛道', 'tests/elevation-track.mjs', [HTML]],
  ['场景主题化', 'tests/scenery-theme.mjs', [HTML]],
  ['天空与树木', 'tests/sky-trees.mjs', [HTML]],
  ['边界投影一致性', 'tests/projection-consistency.mjs', [HTML]],
  ['碰撞与边界联动', 'tests/collision-bounds.mjs', [HTML]],
  ['定向越界场景', 'tests/bounds-track.mjs', [HTML]],
  ['随机模糊长跑', 'tests/fuzz-bounds.mjs', [HTML, '--rounds=4']],
  ['首屏加载冒烟', 'tools/smoke.mjs', [HTML]],
  ['整局流程回归', 'tools/e2e-race.mjs', [HTML]],
];

let failed = 0;
const rows = [];

for (const [name, file, args] of SUITES) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, file), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0;
  if (!ok) failed++;
  const tail = out.trim().split('\n').filter(Boolean).slice(-2).join(' | ');
  rows.push({ name, ok, secs: ((Date.now() - t0) / 1000).toFixed(1), tail });
  console.log(`${ok ? '✅' : '❌'} ${name.padEnd(16)} ${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${tail.slice(0, 110)}`);
  // 失败时打印完整输出：连续多套件下资源紧张可能让个别断言超时，需要看到具体是哪一条
  if (!ok) console.log(out.split('\n').map((l) => '    | ' + l).join('\n'));
}

console.log('-'.repeat(96));
console.log(`共 ${SUITES.length} 个套件，失败 ${failed} → ${failed === 0 ? 'PASS' : 'FAIL'}`);
process.exitCode = failed === 0 ? 0 : 1;
