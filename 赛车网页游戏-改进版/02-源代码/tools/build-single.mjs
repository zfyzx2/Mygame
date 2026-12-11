#!/usr/bin/env node
/**
 * 把 ES Module 开发版打成单文件 HTML（可双击直接玩，无需本地服务器）。
 *
 * 为什么不用 esbuild：本项目刻意保持"零构建工具"，且需要产物可读、类名不被压缩，
 * 便于和 src/ 逐文件比对是否同源（见 verify 逻辑）。
 *
 * 转换策略：每个模块包成一个 IIFE，通过 __mods 注册表互相引用。
 * 这样各模块的同名顶层变量（如 track.js 与 car.js 都有 clamp）不会互相覆盖。
 *
 * 用法：node tools/build-single.mjs [输出路径]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || path.join(ROOT, 'dist', '赛车-单机版.html');

// 依赖拓扑顺序：被依赖者在前
const ORDER = [
  'landmarks.js', 'scenery.js', 'styles.js', 'track.js', 'car.js', 'ai.js', 'cars-extra.js', 'cars.js',
  'skid.js', 'editor.js', 'generated.js', 'shop.js', 'audio.js', 'ghost.js', 'main.js',
];

const read = (p) => fs.readFileSync(p, 'utf8').replace(/^\uFEFF+/, ''); // 源码带多重 BOM，必须先剥
const modId = (spec) => {
  if (spec === 'three') return 'three';
  return spec.replace(/^.*\//, '').replace(/\.js(\?.*)?$/, '');
};

/** 把一个 ESM 模块转成注册表条目 */
function transform(id, code) {
  const prologue = [];
  const exportsList = [];
  const out = [];

  for (const line of code.split('\n')) {
    const t = line.trim();

    // import * as NS from 'x'
    let m = t.match(/^import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?$/);
    if (m) {
      prologue.push(`var ${m[1]} = __req('${modId(m[2])}');`);
      continue;
    }
    // import { A, B } from 'x'
    m = t.match(/^import\s*\{([^}]*)\}\s*from\s+['"]([^'"]+)['"];?$/);
    if (m) {
      const names = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      prologue.push(`var { ${names.join(', ')} } = __req('${modId(m[2])}');`);
      continue;
    }
    // export { A, B }  —— three.module.js 只有这一种
    m = t.match(/^export\s*\{([^}]*)\}\s*;?$/);
    if (m) {
      m[1].split(',').map((s) => s.trim()).filter(Boolean).forEach((s) => {
        const as = s.split(/\s+as\s+/);
        exportsList.push(as.length > 1 ? `${as[1]}: ${as[0]}` : s);
      });
      continue;
    }
    // export class/function/const
    m = t.match(/^export\s+(class|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/);
    if (m) {
      exportsList.push(m[2]);
      out.push(line.replace(/^(\s*)export\s+/, '$1'));
      continue;
    }
    out.push(line);
  }

  return {
    id,
    prologue: prologue.join('\n'),
    body: out.join('\n'),
    exports: exportsList,
  };
}

function build() {
  const parts = [];
  const hashes = [];

  // three.js 作为基础模块
  const threeSrc = read(path.join(ROOT, 'vendor', 'three.module.js'));
  const three = transform('three', threeSrc);
  hashes.push(['vendor/three.module.js', crypto.createHash('md5').update(threeSrc).digest('hex')]);
  parts.push(`__mods['three'] = (function(){\n${three.body}\nreturn { ${three.exports.join(', ')} };\n})();`);

  // three 官方 examples 模块（已折叠成单行 import/export，见 README）
  // 顺序：被依赖者在前
  const VENDOR_MODS = [
    ['BufferGeometryUtils', 'BufferGeometryUtils.js'],
    ['GLTFLoader', 'GLTFLoader.js'],
    // 环境/天空/几何（支线 B 阶段 2、5、6）
    ['RoomEnvironment', 'RoomEnvironment.js'],
    ['Sky', 'Sky.js'],
    ['RoundedBoxGeometry', 'RoundedBoxGeometry.js'],
    // 后处理链（支线 B 阶段 9 辉光）：被依赖者在前，EffectComposer 必须最后
    ['Pass', 'Pass.js'],
    ['CopyShader', 'CopyShader.js'],
    ['LuminosityHighPassShader', 'LuminosityHighPassShader.js'],
    ['OutputShader', 'OutputShader.js'],
    ['ShaderPass', 'ShaderPass.js'],
    ['MaskPass', 'MaskPass.js'],
    ['RenderPass', 'RenderPass.js'],
    ['UnrealBloomPass', 'UnrealBloomPass.js'],
    ['OutputPass', 'OutputPass.js'],
    ['EffectComposer', 'EffectComposer.js'],
  ];
  for (const [id, file] of VENDOR_MODS) {
    const src = read(path.join(ROOT, 'vendor', file));
    const mod = transform(id, src);
    hashes.push(['vendor/' + file, crypto.createHash('md5').update(src).digest('hex')]);
    parts.push(
      `__mods['${id}'] = (function(){\n${mod.prologue}\n${mod.body}\n` +
      `return { ${mod.exports.join(', ')} };\n})();`
    );
  }

  for (const file of ORDER) {
    const src = read(path.join(ROOT, 'src', file));
    const mod = transform(modId(file), src);
    hashes.push(['src/' + file, crypto.createHash('md5').update(src).digest('hex')]);
    parts.push(
      `__mods['${mod.id}'] = (function(){\n${mod.prologue}\n${mod.body}\n` +
      `return { ${mod.exports.join(', ')} };\n})();`
    );
  }

  // 内嵌车模：单文件离线可用的前提是把 GLB 转成 base64 放进产物。
  // 约定：vendor/models/<id>.glb → 产物里的 __GLB_MODELS[<id>]。
  // 接新车型只需放文件 + 在 src/car.js 的 REAL_MODEL_IDS 里加 id，这里自动收录。
  let modelCode = '';
  const modelsDir = path.join(ROOT, 'vendor', 'models');
  const glbFiles = fs.existsSync(modelsDir)
    ? fs.readdirSync(modelsDir)
      .filter((f) => /\.glb$/i.test(f) && fs.statSync(path.join(modelsDir, f)).isFile())
      .sort()
    : [];
  if (!glbFiles.length) {
    console.warn('vendor/models/ 下没有 .glb：单文件产物将只含程序化车模');
  } else {
    const entries = [];
    let totalBytes = 0;
    for (const file of glbFiles) {
      const id = file.replace(/\.glb$/i, '');
      const bin = fs.readFileSync(path.join(modelsDir, file));
      totalBytes += bin.length;
      hashes.push(['vendor/models/' + file, crypto.createHash('md5').update(bin).digest('hex')]);
      entries.push(`  ${JSON.stringify(id)}: '${bin.toString('base64')}',`);
      console.log(`内嵌车模 ${file}  ${(bin.length / 1024 / 1024).toFixed(2)} MB`);
    }
    modelCode = `globalThis.__GLB_MODELS = {\n${entries.join('\n')}\n};\n`;
    const totalMb = totalBytes / 1048576;
    console.log(`车模共 ${glbFiles.length} 台，合计 ${totalMb.toFixed(2)} MB`);
    if (totalMb > 40) {
      console.warn(`车模总体积 ${totalMb.toFixed(1)} MB 已超过 40 MB，单文件产物体积会明显膨胀`);
    }
  }

  const bundle = `(function(){\n'use strict';\nvar __mods = {};\nfunction __req(id){ return __mods[id]; }\n\n`
    + modelCode
    + parts.join('\n\n')
    + `\n})();`;

  // 语法预解析：只解析不执行，避免拼包失误导致整页白屏
  try {
    new Function(bundle);
  } catch (e) {
    console.error('打包产物语法错误:', e.message);
    process.exit(2);
  }

  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/<script\s+type="importmap">[\s\S]*?<\/script>\s*/i, () => '');
  const tagRe = /<script\s+type="module"\s+src="[^"]*main\.js[^"]*"><\/script>/i;
  if (!tagRe.test(html)) {
    console.error('index.html 中找不到入口 <script type="module"> 标签');
    process.exit(2);
  }
  const stamp = new Date().toISOString();
  const payload =
    `<!-- BUILD src-hash=${crypto.createHash('md5').update(hashes.map((h) => h[1]).join('')).digest('hex')} at=${stamp} -->\n`
    + `<script>\n${bundle}\n</script>`;
  // 必须用函数式替换：three.js 源码里存在 `+ '$'` 这样的片段，
  // 作为替换字符串时 `$'` 会被解释成"匹配位置之后的全部内容"，
  // 直接把 </body></html> 注进 JS 中间，产物语法崩溃（踩过一次）。
  html = html.replace(tagRe, () => payload);

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, html, 'utf8');

  // 同时写一份清单，供 verify-bundle 比对
  fs.writeFileSync(OUT + '.manifest.json', JSON.stringify({ at: stamp, files: hashes }, null, 2));

  // 同时输出一份供自动化测试使用的副本（内容相同，测试会自行加 ?debug=1）
  const debugCopy = path.join(path.dirname(OUT), 'race-debug.html');
  if (path.resolve(debugCopy) !== path.resolve(OUT)) fs.copyFileSync(OUT, debugCopy);

  const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
  console.log(`已生成 ${path.relative(ROOT, OUT)}  ${kb} KB（同目录另存 race-debug.html 供测试）`);
  console.log(`模块 ${ORDER.length + 1 + VENDOR_MODS.length} 个，语法预解析通过`);
}

build();
