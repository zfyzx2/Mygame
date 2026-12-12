// 批量处理车库车模：统一朝向/单位、减面、合并网格、贴图转 WebP、量化
// 用法：node batch.mjs <输出目录>
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, flatten, join, quantize, simplify, textureCompress, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const OUT_DIR = process.argv[2];
const TARGET_TRIS = 80000;
const TARGET_LEN = 4.6;
const JOBS = [
  ['D:/3D/2020_koenigsegg_jesko.glb', 'jesko'],
  ['D:/Mytrae cn project/doubao/models/2013_ferrari_laferrari.glb', 'laferrari'],
  ['D:/Mytrae cn project/doubao/models/2018_ferrari_fxx-k_evo.glb', 'fxxk'],
  ['D:/Mytrae cn project/doubao/models/2020_bugatti_bolide_concept.glb', 'bolide'],
  ['D:/Mytrae cn project/doubao/models/2021__aston_martin_valkyrie.glb', 'valkyrie'],
  ['D:/Mytrae cn project/doubao/models/2023_ferrari_sf90_xx_stradale.glb', 'sf90xx'],
  ['D:/Mytrae cn project/doubao/models/2023_porsche_911_gt3_rs_2.7_carrera_tribute_992.glb', 'gt3rs'],
  ['D:/Mytrae cn project/doubao/models/2024_byd_yangwang_u9.glb', 'u9x'],
  ['D:/Mytrae cn project/doubao/models/2025_pagani_huayra_r_evo_roadster.glb', 'huayrarevo'],
  ['D:/Mytrae cn project/doubao/models/koenigsegg_jesko_absolut_model.glb', 'jeskoabsolut'],
  ['D:/Mytrae cn project/doubao/models/lamborghini_essenza_scv12.glb', 'essenza'],
];

const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const walk = (n, fn) => { fn(n); for (const c of n.listChildren()) walk(c, fn); };
const DIV = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const countTris = (root) => root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const applyLeft = (scene, M) => { for (const n of scene.listChildren()) n.setMatrix(mul(M, n.getWorldMatrix())); };

// 世界空间两端最高点（尾翼通常更高）→ 判断车头方向
function endHeights(scene) {
  let hiPos = -Infinity, hiNeg = -Infinity;
  const b = getBounds(scene);
  const mid = (b.max[2] + b.min[2]) / 2, q = (b.max[2] - b.min[2]) * 0.25;
  walk(scene, (n) => {
    const mesh = typeof n.getMesh === 'function' ? n.getMesh() : null; if (!mesh) return;
    const M = n.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const a = p.getAttribute('POSITION'); if (!a) continue;
      const arr = a.getArray(), d = a.getNormalized() ? DIV[a.getComponentType()] : 1, sz = a.getElementSize();
      for (let i = 0; i < a.getCount(); i += 7) {
        const x = arr[i * sz] / d, y = arr[i * sz + 1] / d, z = arr[i * sz + 2] / d;
        const wz = M[2] * x + M[6] * y + M[10] * z + M[14];
        const wy = M[1] * x + M[5] * y + M[9] * z + M[13];
        if (wz > mid + q) hiPos = Math.max(hiPos, wy);
        if (wz < mid - q) hiNeg = Math.max(hiNeg, wy);
      }
    }
  });
  return { hiPos, hiNeg };
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;
sharp.cache(false);
sharp.concurrency(1);
fs.mkdirSync(OUT_DIR, { recursive: true });

const arg = process.argv[3];
const jobs = arg && arg.includes("=") ? [[arg.split("=")[0], arg.split("=")[1]]] : arg !== undefined ? [JOBS[+arg]] : JOBS;
for (const [inp, id] of jobs) {
  if (!fs.existsSync(inp)) { console.log(`✗ ${id} 缺少输入 ${path.basename(inp)}`); continue; }
  const doc = await io.read(inp);
  const root = doc.getRoot();
  const scene = root.listScenes()[0];
  const tris0 = Math.round(countTris(root));

  // 1) 轴向：最长=车长，最短=车高，剩下=车宽 → 新 X=宽 / Y=高 / Z=长
  let b = getBounds(scene);
  const dims = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
  const lenAxis = dims.indexOf(Math.max(...dims));
  const hgtAxis = dims.indexOf(Math.min(...dims));
  const widAxis = 3 - lenAxis - hgtAxis;
  const map = [widAxis, hgtAxis, lenAxis];
  const P = new Array(16).fill(0);
  for (let r = 0; r < 3; r++) P[map[r] * 4 + r] = 1;
  P[15] = 1;
  // 置换奇偶：奇置换是镜像，把车长轴取反变成纯旋转（车头方向稍后单独判断）
  const perm = [widAxis, hgtAxis, lenAxis];
  let inv = 0;
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (perm[i] > perm[j]) inv++;
  if (inv % 2 === 1) P[map[2] * 4 + 2] = -1;
  applyLeft(scene, P);

  // 2) 车头朝 +Z：尾翼（更高的一端）应在 -Z
  let eh = endHeights(scene);
  let flipped = false;
  if (eh.hiPos > eh.hiNeg) {
    applyLeft(scene, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]);
    flipped = true;
    eh = endHeights(scene);
  }

  // 3) 缩放到车长 4.6 米、居中、车轮落地
  b = getBounds(scene);
  const s = TARGET_LEN / (b.max[2] - b.min[2]);
  const tx = -((b.max[0] + b.min[0]) / 2) * s, ty = -b.min[1] * s, tz = -((b.max[2] + b.min[2]) / 2) * s;
  applyLeft(scene, [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, tx, ty, tz, 1]);

  // 4) 精简：减面最多三轮，逐步放宽误差，直到达标
  // 4a) 先合并再减面：碎片化 primitive 各有最小面数下限，不合并整体降不下来
  await doc.transform(dedup(), prune(), weld());
  for (let pass = 0, err = 0.01; pass < 3; pass++, err *= 3) {
    const cur = Math.round(countTris(root));
    if (cur <= TARGET_TRIS * 1.15) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, TARGET_TRIS / cur), error: err }));
  }
  // 4b) 材质参数修正：源模型多为纯色且 metalness=0、roughness≈0.96，补出车漆与金属反光
  const MAT_RULES = [
    [/body|paint|carrosserie|colour|colored|oem/i, 0.75, 0.25],
    [/chrome|aluminum|aluminium|silver|metal/i, 1.0, 0.12],
    [/carbon|carbone/i, 0.35, 0.45],
    [/glass|window|glazing/i, 0.0, 0.05],
    [/tire|tyre|rubber|plastic|undercarriage|interior|black|matt/i, 0.0, 0.85],
    [/light|lamp|linza|lens|led/i, 0.2, 0.1],
  ];
  for (const mat of root.listMaterials()) {
    const mname = mat.getName() || '';
    for (const [re, mt, rg] of MAT_RULES) {
      if (re.test(mname)) { mat.setMetallicFactor(mt); mat.setRoughnessFactor(rg); break; }
    }
  }
  // rb17 单材质且 metal=1/rough=1 会渲染得发暗，单独校正
  if (id === 'rb17') {
    for (const mat of root.listMaterials()) { mat.setMetallicFactor(0.6); mat.setRoughnessFactor(0.35); }
  }
  // solus 的 body 是纯黑 [0,0,0]，在深色赛道上整台车糊成一团看不出形状。
  // 改成迈凯伦标志性橙色车漆；该材质没有贴图，改 factor 不会与贴图相乘。
  if (id === 'solus') {
    for (const mat of root.listMaterials()) {
      if (/^body$/i.test(mat.getName() || '')) {
        mat.setBaseColorFactor([0.85, 0.22, 0.02, 1]);
        mat.setMetallicFactor(0.7);
        mat.setRoughnessFactor(0.28);
      }
    }
  }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 80 }),
    flatten(),
    join(),
    quantize(),
  );

  const out = path.join(OUT_DIR, `${id}.glb`);
  await io.write(out, doc);
  b = getBounds(root.listScenes()[0]);
  const tris = Math.round(countTris(root));
  const dc = root.listMeshes().reduce((t, m) => t + m.listPrimitives().length, 0);
  const tex = root.listTextures().length;
  console.log(`✓ ${id.padEnd(13)} ${(fs.statSync(inp).size / 1048576).toFixed(1)}→${(fs.statSync(out).size / 1048576).toFixed(2)}MB  面 ${tris0}→${tris}  drawcall ${dc}  贴图 ${tex}${tex ? '' : '（无贴图！）'}  尺寸 ${(b.max[0] - b.min[0]).toFixed(2)}x${(b.max[1] - b.min[1]).toFixed(2)}x${(b.max[2] - b.min[2]).toFixed(2)}  ${flipped ? '已转180°' : '原朝向'}  轴 ${'XYZ'[widAxis]}${'XYZ'[hgtAxis]}${'XYZ'[lenAxis]}`);
}

