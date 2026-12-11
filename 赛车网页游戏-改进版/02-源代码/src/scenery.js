import * as THREE from 'three';
import { Sky } from '../vendor/Sky.js';
import { buildLandmark } from './landmarks.js';

/**
 * 赛道场景主题化
 *
 * 目标：同一条赛道两侧不再是"绿色草皮 + 随机灰盒子"，而是按赛道名称给出自己的
 * 地貌、地标与配色（上海主看台 / 阿尔卑斯雪山 / 沙漠沙丘 / 港湾吊机 …）。
 *
 * 三条硬约束：
 * 1) 性能：静态道具按顶点色合并成 1 个 Mesh，重复件用 InstancedMesh。
 *    每套主题 3~6 个 draw call（旧实现 46m 一个灰盒子，3km 赛道约 140 个）。
 * 2) 确定性：种子取赛道 id 的哈希，同一赛道每次重建逐位一致（旧实现用 Math.random）。
 * 3) 不侵入玩法：所有道具必须在围墙外，且与任意路段保持净距；只读 track 的采样点，
 *    绝不修改 halfWidth / 路径 / 物理参数。
 *
 * 依赖方向只能是 track.js → scenery.js，这里不 import 任何项目内模块
 * （打包器按行序注册模块，反向依赖会拿到 undefined）。
 */

// ---------------- 基础工具 ----------------

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const UP = new THREE.Vector3(0, 1, 0);

/** 颜色查表：同一 hex 只解析一次，避免几万个顶点重复构造 Color */
const COLOR_CACHE = new Map();
function rgb(hex) {
  let c = COLOR_CACHE.get(hex);
  if (c) return c;
  const t = new THREE.Color(hex);
  c = { r: t.r, g: t.g, b: t.b };
  COLOR_CACHE.set(hex, c);
  return c;
}

// '#rrggbb' + alpha → rgba() 字符串（Canvas 纹理叠加用）
function withAlpha(hex, a) {
  return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
}

/** 与 THREE 的 rotation.y 同向：yaw = -heading 时局部 +x 对齐赛道切线 */
function rotXZ(dx, dz, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [dx * c + dz * s, -dx * s + dz * c];
}

// ---------------- 主题表 ----------------

export const THEME_KEYS = ['shanghai', 'alpine', 'desert', 'harbor', 'canyon', 'stadium', 'ridge', 'park'];

export const PALETTES = {
  shanghai: {
    label: '上海国际赛车场',
    skyTop: '#2b6ea8', skyHorizon: '#cfe3ee', skyBottom: '#e6eff3',
    sun: [128, 40], cloud: 0.45, sunColor: '#fff3d6',
    fog: '#cfe3ee',
    ground: '#3c5f3c', groundAlt: '#365736', groundGrain: 12,
    kerbA: '#d8433a', kerbB: '#eef1f4',
    wallA: '#e7ebf0', wallB: '#c33a33',
    sand: '#c9ae78',
    rock: '#9aa0a6', rockDark: '#6f767d', rockLight: '#c3c9cf',
    snow: '#f3f7fa', foliage: '#2f5d3a', foliageDark: '#24492e', trunk: '#5a4632',
    structure: '#d5dade', structureDark: '#8f979e', concrete: '#b9bfc4',
    accent: '#cf4a3b', glass: '#9fc9d8', water: '#3a6f86',
    seatA: '#e9edf0', seatB: '#e3bf4b', seatC: '#c8453a',
    crowd: ['#e9edf0', '#e3bf4b', '#c8453a', '#2f5d8a'],
  },
  alpine: {
    label: '阿尔卑斯山地',
    skyTop: '#1d5b96', skyHorizon: '#dbe9f2', skyBottom: '#eef4f8',
    sun: [118, 52], cloud: 0.5, sunColor: '#fff6e2',
    fog: '#dbe9f2',
    ground: '#7c7a44', groundAlt: '#71713b', groundGrain: 14,
    kerbA: '#2c6ea8', kerbB: '#eef3f6',
    wallA: '#eef3f6', wallB: '#3c7a52',
    sand: '#a89a72',
    rock: '#8b8377', rockDark: '#6b645b', rockLight: '#b3aa9d',
    snow: '#f6fafc', foliage: '#2b4d37', foliageDark: '#1f3b2a', trunk: '#4a3a2a',
    structure: '#d8dcd6', structureDark: '#8f948c', concrete: '#b6b3a9',
    accent: '#b8452f', glass: '#a8c6d6', water: '#33627a',
    seatA: '#e8ecef', seatB: '#c9a13f', seatC: '#a8452f',
    crowd: ['#e8ecef', '#c9a13f', '#a8452f'],
  },
  desert: {
    label: '沙漠戈壁',
    skyTop: '#2f6a9c', skyHorizon: '#f0d9a8', skyBottom: '#f6e7c4',
    sun: [86, 62], cloud: 0.12, sunColor: '#fff0c4',
    fog: '#efdcb4',
    ground: '#cbb083', groundAlt: '#c2a678', groundGrain: 16,
    kerbA: '#f2f5f8', kerbB: '#c9a35a',
    wallA: '#ded4bf', wallB: '#a8802f',
    sand: '#d3b98c',
    rock: '#b08a5c', rockDark: '#8d6b44', rockLight: '#d0ad7c',
    snow: '#f4f1e6', foliage: '#5c6f3a', foliageDark: '#46562c', trunk: '#7a5f3a',
    structure: '#d9cdb4', structureDark: '#a2917a', concrete: '#c3b294',
    accent: '#b8642c', glass: '#9dbcc6', water: '#2f6f7d',
    seatA: '#e8e2d4', seatB: '#c9a35a', seatC: '#a8562a',
    crowd: ['#e8e2d4', '#c9a35a', '#a8562a'],
  },
  harbor: {
    label: '港湾码头',
    skyTop: '#2a6690', skyHorizon: '#cfe0e6', skyBottom: '#e4eef1',
    sun: [150, 30], cloud: 0.55, sunColor: '#fff2dc',
    fog: '#cfe0e6',
    ground: '#8a8f8c', groundAlt: '#828783', groundGrain: 10,
    kerbA: '#2f7fb0', kerbB: '#eef3f6',
    wallA: '#e8edf0', wallB: '#2f6f92',
    sand: '#b9b3a2',
    rock: '#8d9296', rockDark: '#6d7276', rockLight: '#b0b5b8',
    snow: '#f2f6f8', foliage: '#365f42', foliageDark: '#284a33', trunk: '#5a4735',
    structure: '#c8cdd0', structureDark: '#878d91', concrete: '#a9aeb1',
    accent: '#c8452f', glass: '#9dc3d2', water: '#2f6076',
    seatA: '#e8edf0', seatB: '#2f7fb0', seatC: '#c8452f',
    crowd: ['#e8edf0', '#2f7fb0', '#c8452f'],
  },
  canyon: {
    label: '峡谷红岩',
    skyTop: '#35618c', skyHorizon: '#e8c9a8', skyBottom: '#f0dbc0',
    sun: [104, 46], cloud: 0.2, sunColor: '#ffeccb',
    fog: '#e8c9a8',
    ground: '#a9734f', groundAlt: '#9d6847', groundGrain: 16,
    kerbA: '#f2f5f8', kerbB: '#b06a44',
    wallA: '#e2d3c0', wallB: '#a3522f',
    sand: '#c08a5e',
    rock: '#9c6849', rockDark: '#75452f', rockLight: '#c08a60',
    snow: '#efe4d4', foliage: '#5f6b3a', foliageDark: '#4a542c', trunk: '#6b4c34',
    structure: '#d2bda6', structureDark: '#9c8471', concrete: '#bfa88f',
    accent: '#b2522c', glass: '#a9c2cc', water: '#3b6a72',
    seatA: '#e8ddcd', seatB: '#b8794f', seatC: '#a3522f',
    crowd: ['#e8ddcd', '#b8794f', '#a3522f'],
  },
  stadium: {
    label: '体育场内场',
    skyTop: '#2a5f8f', skyHorizon: '#dfe8ee', skyBottom: '#edf2f5',
    sun: [140, 38], cloud: 0.38, sunColor: '#fff4de',
    fog: '#dfe8ee',
    ground: '#3f5c3a', groundAlt: '#395536', groundGrain: 10,
    kerbA: '#d8433a', kerbB: '#eef1f4',
    wallA: '#e9eef2', wallB: '#2f5f8a',
    sand: '#c3ae86',
    rock: '#93999d', rockDark: '#71777b', rockLight: '#b6bcc0',
    snow: '#f2f6f8', foliage: '#335c3c', foliageDark: '#274a30', trunk: '#584535',
    structure: '#d2d8dc', structureDark: '#8b9298', concrete: '#b4babd',
    accent: '#2f5f8a', glass: '#a3c3d2', water: '#376b82',
    seatA: '#e9eef2', seatB: '#2f5f8a', seatC: '#c8453a',
    crowd: ['#e9eef2', '#2f5f8a', '#c8453a', '#e3bf4b'],
  },
  ridge: {
    label: '山道林区',
    skyTop: '#2b628f', skyHorizon: '#d5e4ec', skyBottom: '#e9f1f5',
    sun: [124, 44], cloud: 0.55, sunColor: '#fff3d8',
    fog: '#d5e4ec',
    ground: '#3a563c', groundAlt: '#344e36', groundGrain: 12,
    kerbA: '#c8453a', kerbB: '#eef1f4',
    wallA: '#e9eef2', wallB: '#3c6a4a',
    sand: '#b3a277',
    rock: '#7f7a6d', rockDark: '#615d53', rockLight: '#a29c8c',
    snow: '#eff5f8', foliage: '#2d4d36', foliageDark: '#213a29', trunk: '#4f3d2d',
    structure: '#d8dcd6', structureDark: '#8f948c', concrete: '#b8b5aa',
    accent: '#b8452f', glass: '#a8c6d6', water: '#356a80',
    seatA: '#e8ecef', seatB: '#c9a13f', seatC: '#a8452f',
    crowd: ['#e8ecef', '#c9a13f', '#a8452f'],
  },
  park: {
    label: '城市公园赛道',
    skyTop: '#2f6aa0', skyHorizon: '#d8e7ef', skyBottom: '#eaf2f6',
    sun: [136, 36], cloud: 0.42, sunColor: '#fff4de',
    fog: '#d8e7ef',
    ground: '#35583c', groundAlt: '#2f5036', groundGrain: 12,
    kerbA: '#d8433a', kerbB: '#eef1f4',
    wallA: '#e9eef2', wallB: '#2f5f8a',
    sand: '#c3ae86',
    rock: '#8e938f', rockDark: '#6d726e', rockLight: '#b0b5b1',
    snow: '#f2f6f8', foliage: '#33603b', foliageDark: '#274c2f', trunk: '#5a4735',
    structure: '#d2d8dc', structureDark: '#8b9298', concrete: '#b4babd',
    accent: '#2f5f8a', glass: '#a3c3d2', water: '#3a6f86',
    seatA: '#e9eef2', seatB: '#e3bf4b', seatC: '#c8453a',
    crowd: ['#e9eef2', '#e3bf4b', '#c8453a', '#2f5f8a'],
  },
};

const ID_THEME = {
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

// 名称关键词：AI 生成的 30 条赛道只有名字，靠这里归类
const KEYWORDS = [
  [/上海|上字/, 'shanghai'],
  [/沙漠|沙丘|巴林|拉斯维加斯|卡塔尔|阿布扎比/, 'desert'],
  [/富士|阿尔卑斯|雪山|高原|山麓/, 'alpine'],
  [/海湾|滨海|港湾|码头|海岸|摩纳哥|湖畔/, 'harbor'],
  [/峡谷/, 'canyon'],
  [/体育场|椭圆|内场|印第安|印第/, 'stadium'],
  [/山脊|山道|山地|森林|纽博格林|斯帕|托斯卡纳|过山车/, 'ridge'],
];

// 风格库由 track.js 注册（styles.js 依赖本文件的 PALETTES，不能反向 import）
let styleBiomeResolver = null;
export function setStyleResolver(fn) { styleBiomeResolver = fn; }

export function resolveTheme(def) {
  if (!def) return 'park';
  // 优先级：自由搭配 look > style > theme > ID_THEME > 名称关键词 > park（无 look/style 的老存档行为不变）
  if (def.look && PALETTES[def.look.theme]) return def.look.theme;
  if (def.style && typeof styleBiomeResolver === 'function') {
    const biome = styleBiomeResolver(def.style);
    if (biome && PALETTES[biome]) return biome;
  }
  if (def.theme && PALETTES[def.theme]) return def.theme;
  const id = String(def.id || '');
  if (ID_THEME[id]) return ID_THEME[id];
  const name = String(def.name || '');
  for (let i = 0; i < KEYWORDS.length; i++) {
    if (KEYWORDS[i][0].test(name)) return KEYWORDS[i][1];
  }
  return 'park';
}

export function themePalette(key) {
  return PALETTES[key] || PALETTES.park;
}

// ---------------- 纹理（按主题记忆化，不随赛道释放） ----------------

const TEX = new Map();
function memo(key, make) {
  const hit = TEX.get(key);
  if (hit) return hit;
  const tex = make();
  TEX.set(key, tex);
  return tex;
}

export function themeGroundTexture(key) {
  return memo('ground:' + key, () => {
    const pal = themePalette(key);
    const S = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = pal.ground;
    ctx.fillRect(0, 0, S, S);

    // 草皮修剪条纹 / 沙地风纹 / 混凝土接缝，各自的主题细节
    if (key === 'desert' || key === 'canyon') {
      ctx.strokeStyle = key === 'desert' ? 'rgba(255,255,255,0.07)' : 'rgba(255,235,210,0.07)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const y = (i / 14) * S + (i % 2) * 1.5;
        ctx.beginPath();
        for (let x = 0; x <= S; x += 8) {
          const yy = y + Math.sin((x / S) * Math.PI * 2 + i) * 3;
          if (x === 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
    } else if (key === 'harbor') {
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo((i / 4) * S, 0);
        ctx.lineTo((i / 4) * S, S);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, (i / 4) * S);
        ctx.lineTo(S, (i / 4) * S);
        ctx.stroke();
      }
    } else {
      // 割草条纹：很淡的明暗交替，远看是球场质感，不抢路面
      ctx.fillStyle = 'rgba(0,0,0,0.055)';
      for (let i = 0; i < 8; i += 2) ctx.fillRect(0, i * 32, S, 32);
    }

    // 颗粒
    const img = ctx.getImageData(0, 0, S, S);
    const d = img.data;
    const spread = pal.groundGrain;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * spread;
      d[i] = clamp(d[i] + n, 0, 255);
      d[i + 1] = clamp(d[i + 1] + n, 0, 255);
      d[i + 2] = clamp(d[i + 2] + n, 0, 255);
    }
    ctx.putImageData(img, 0, 0);

    // 天空色对称渐变：两端 alpha 归零，中间最亮，保证 RepeatWrapping 无缝
    const skyGlow = ctx.createLinearGradient(0, 0, 0, S);
    skyGlow.addColorStop(0, withAlpha(pal.skyHorizon, 0));
    skyGlow.addColorStop(0.5, withAlpha(pal.skyHorizon, 0.1));
    skyGlow.addColorStop(1, withAlpha(pal.skyHorizon, 0));
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, S, S);

    // 低对比反射带：一条冷白高光、一条暗湿带，只做明暗层次不抢路面
    const sheen = ctx.createLinearGradient(0, S * 0.28, 0, S * 0.72);
    sheen.addColorStop(0, withAlpha(pal.skyBottom, 0));
    sheen.addColorStop(0.5, withAlpha(pal.skyBottom, 0.06));
    sheen.addColorStop(1, withAlpha(pal.skyBottom, 0));
    ctx.fillStyle = sheen;
    ctx.fillRect(0, S * 0.28, S, S * 0.44);

    const damp = ctx.createLinearGradient(0, S * 0.06, 0, S * 0.34);
    damp.addColorStop(0, 'rgba(0,0,0,0)');
    damp.addColorStop(0.5, 'rgba(0,0,0,0.05)');
    damp.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = damp;
    ctx.fillRect(0, S * 0.06, S, S * 0.28);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  });
}

export function themeSkyTexture(key) {
  return memo('sky:' + key, () => {
    const pal = themePalette(key);
    const W = 32;
    const H = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    // 3D 跟车视角里地平线大约在画面 30% 高度，所以地平线色带必须压到这里，
    // 否则远山上沿会是蓝的、山脚是雾色，出现一条硬边。
    grad.addColorStop(0, pal.skyTop);
    grad.addColorStop(0.3, pal.skyHorizon);
    grad.addColorStop(1, pal.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  });
}

/** 场景外接范围：地平面尺寸与山环半径共用同一份计算，避免道具悬空 */
export function sceneExtent(track) {
  const b = track.bounds;
  const cx = (b.maxX + b.minX) / 2;
  const cz = (b.maxZ + b.minZ) / 2;
  let r = 0;
  for (let i = 0; i < track.count; i += 3) {
    const p = track.samples[i];
    const d = Math.hypot(p.x - cx, p.z - cz);
    if (d > r) r = d;
  }
  r += track.halfWidth;
  return { cx, cz, radius: r };
}

export function applyThemeEnvironment(scene, track, key) {
  // 风格调色板优先：同一 biome 的 54 套风格靠 palette 区分太阳/雾/天穹氛围
  const pal = (track && track.palette) || themePalette(key);
  const b = track.bounds;
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) || 1200;
  scene.background = themeSkyTexture(key);
  // 太阳方位按主题走：同一束平行光，不同主题的入射角与色温不同
  const sunLight = scene.getObjectByName ? scene.getObjectByName('sun') : null;
  if (sunLight) {
    const [azDeg, elDeg] = pal.sun || [130, 38];
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    const R = 160;
    sunLight.position.set(
      Math.cos(el) * Math.cos(az) * R,
      Math.sin(el) * R,
      Math.cos(el) * Math.sin(az) * R
    );
    if (pal.sunColor) sunLight.color.set(pal.sunColor);
  }
  // 雾要"淡"：近处不糊、远山留形，只负责把地平面边缘融进天空。
  // 雾太浓时 600m 外的山环会被完全洗成天空色，等于没做山。
  scene.fog = new THREE.Fog(pal.fog, Math.max(280, span * 0.4), clamp(span * 3.2, 1400, 3200));
  return { key, palette: pal };
}

// ---------------- 天空 ----------------

/**
 * 云层贴图：512 级灰度白噪声（多层值噪声叠加），整页只生成一次。
 *
 * 为什么不把云写进天空球着色器：软件渲染（测试用的 SwiftShader）下，
 * 全屏 4 octave 噪声会让每帧多花几百毫秒。烘成一张共享贴图后，
 * 云层只是"一张贴图 + 一个半球"，代价可以忽略；又因为不按主题生成，
 * 纹理跨度（T9 的 texSpread）不会变。
 */
let CLOUD_TEX = null;
function cloudTexture() {
  if (CLOUD_TEX) return CLOUD_TEX;
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const rand = mulberry32(0x9e3779b9);
  const smooth = (t) => t * t * (3 - 2 * t);
  const grids = [8, 16, 32].map((g) => {
    const a = new Float32Array(g * g);
    for (let i = 0; i < a.length; i++) a[i] = rand();
    return { g, a };
  });
  const sample = (grid, u, v) => {
    const { g, a } = grid;
    const x = u * g;
    const y = v * g;
    const x0 = Math.floor(x) % g;
    const y0 = Math.floor(y) % g;
    const tx = smooth(x - Math.floor(x));
    const ty = smooth(y - Math.floor(y));
    const x1 = (x0 + 1) % g;
    const y1 = (y0 + 1) % g;
    const a00 = a[y0 * g + x0];
    const a10 = a[y0 * g + x1];
    const a01 = a[y1 * g + x0];
    const a11 = a[y1 * g + x1];
    return (a00 * (1 - tx) + a10 * tx) * (1 - ty) + (a01 * (1 - tx) + a11 * tx) * ty;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let f = 0;
      let amp = 0.6;
      for (const g of grids) { f += sample(g, x / N, y / N) * amp; amp *= 0.55; }
      f /= 1.05;
      const alpha = clamp((f - 0.46) * 2.8, 0, 1) * 0.92;
      const i = (y * N + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  CLOUD_TEX = tex;
  return tex;
}

/**
 * 天穹：渐变大气 + 太阳 + 云层。
 *
 * 保留 scene.background（主题渐变贴图）不动，天穹只是叠加在上面的半球；
 * 着色器里没有任何噪声循环，云交给一张共享贴图，低配/软件渲染也扛得住。
 */
function buildSky(pal, skyParams) {
  const group = new THREE.Group();
  group.name = 'sky-dome';

  let sunDir;
  if (skyParams) {
    // 有风格：用 three 官方 Sky（Preetham 大气散射），
    // turbidity/rayleigh/mie 系数与太阳方位由 style.time/weather 推导（见 styles.js）。
    const sky = new Sky();
    sky.name = 'sky-gradient';
    sky.frustumCulled = false;
    sky.renderOrder = -12;
    sky.scale.setScalar(3000);
    const u = sky.material.uniforms;
    u.turbidity.value = skyParams.turbidity;
    u.rayleigh.value = skyParams.rayleigh;
    u.mieCoefficient.value = skyParams.mieCoefficient;
    u.mieDirectionalG.value = skyParams.mieDirectionalG;
    const phi = ((90 - skyParams.elevation) * Math.PI) / 180;
    const theta = (skyParams.azimuth * Math.PI) / 180;
    sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(sunDir);
    group.add(sky);
  } else {
    // 无风格（老自绘赛道存档）：沿用原渐变天穹
    const skyGeo = new THREE.SphereGeometry(820, 28, 16);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(pal.skyTop) },
        uHorizon: { value: new THREE.Color(pal.fog || pal.skyHorizon) },
        uBottom: { value: new THREE.Color(pal.skyBottom) },
        uSunColor: { value: new THREE.Color(pal.sunColor || '#fff4de') },
        uSunDir: { value: new THREE.Vector3(0.3, 0.7, 0.6).normalize() },
      },
      vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'varying vec3 vDir;',
        'uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;',
        'uniform vec3 uSunColor; uniform vec3 uSunDir;',
        'void main(){',
        '  vec3 d = normalize(vDir);',
        '  float h = d.y;',
        '  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.62));',
        '  col = mix(uBottom, col, smoothstep(-0.32, 0.03, h));',
        '  float sd = max(dot(d, normalize(uSunDir)), 0.0);',
        '  col += uSunColor * (pow(sd, 900.0) * 1.6 + pow(sd, 32.0) * 0.14 + pow(sd, 5.0) * 0.045);',
        '  gl_FragColor = vec4(col, 1.0);',
        '}',
      ].join('\n'),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const dome = new THREE.Mesh(skyGeo, skyMat);
    dome.name = 'sky-gradient';
    dome.frustumCulled = false;
    dome.renderOrder = -12;
    group.add(dome);

    const sun = pal.sun || [130, 38];
    const az = (sun[0] * Math.PI) / 180;
    const el = (sun[1] * Math.PI) / 180;
    sunDir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    skyMat.uniforms.uSunDir.value.copy(sunDir);
  }

  // 云层：从天顶一直铺到地平线附近；边缘用着色器按仰角淡出，
  // 否则近地平线会出现一条"白云墙"的硬边。
  const cloudGeo = new THREE.SphereGeometry(760, 40, 14, 0, Math.PI * 2, 0, 1.5);
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: cloudTexture() },
      uColor: { value: new THREE.Color(pal.cloudColor || '#ffffff') },
      uOpacity: { value: 0.35 + (pal.cloud === undefined ? 0.45 : pal.cloud) * 0.7 },
    },
    vertexShader: [
      'varying vec2 vUv; varying vec3 vDir;',
      'void main(){',
      '  vUv = uv;',
      '  vDir = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity;',
      'varying vec2 vUv; varying vec3 vDir;',
      'void main(){',
      '  float texA = texture2D(uMap, vUv * vec2(3.0, 1.0)).a;',
      '  float up = normalize(vDir).y;',
      '  float fade = smoothstep(0.02, 0.22, up);',
      '  float a = texA * uOpacity * fade;',
      '  if (a < 0.008) discard;',
      '  gl_FragColor = vec4(uColor, a);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: false,
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.name = 'sky-clouds';
  clouds.frustumCulled = false;
  clouds.renderOrder = -11;
  group.add(clouds);

  group.userData.sunDir = sunDir;
  group.userData.cloudCover = pal.cloud === undefined ? 0.45 : pal.cloud;
  cloudMat.opacity = 0.35 + group.userData.cloudCover * 0.7;
  return group;
}

// ---------------- 顶点色合并器 ----------------

class Batch {
  constructor() {
    this.pos = [];
    this.col = [];
    this.tris = 0;
    this.nonFinite = 0;
  }

  _v(p, c) {
    // 顶点带 NaN 时三角形会被 GPU 静默丢弃（表现为"整片道具不见"），且包围球变 NaN
    // 后永不被裁剪，极难排查。这里退化为零面积三角形并把计数抛给测试。
    if (!(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))) {
      this.nonFinite++;
      this.pos.push(0, 0, 0);
      this.col.push(0, 0, 0);
      return;
    }
    this.pos.push(p.x, p.y, p.z);
    this.col.push(c.r, c.g, c.b);
  }

  tri(a, b, c, color) {
    const col = rgb(color);
    this._v(a, col);
    this._v(b, col);
    this._v(c, col);
    this.tris++;
  }

  quad(a, b, c, d, color) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** 以 cy 为中心的长方体；yaw = -heading 时 sx 沿赛道切线 */
  box(cx, cy, cz, sx, sy, sz, yaw, color, opt) {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const p = new Array(8);
    for (let i = 0; i < 8; i++) {
      const dx = i & 1 ? hx : -hx;
      const dy = i & 2 ? hy : -hy;
      const dz = i & 4 ? hz : -hz;
      const r = rotXZ(dx, dz, yaw);
      p[i] = { x: cx + r[0], y: cy + dy, z: cz + r[1] };
    }
    const P = (a, b, c) => p[(a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0)];
    this.quad(P(0, 1, 0), P(1, 1, 0), P(1, 1, 1), P(0, 1, 1), color);
    this.quad(P(0, 0, 1), P(0, 1, 1), P(0, 1, 0), P(0, 0, 0), color);
    this.quad(P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1), color);
    this.quad(P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0), color);
    this.quad(P(0, 1, 1), P(1, 1, 1), P(1, 0, 1), P(0, 0, 1), color);
    if (opt && opt.bottom) this.quad(P(0, 0, 0), P(0, 0, 1), P(1, 0, 1), P(1, 0, 0), color);
  }

  /** 人字屋顶：木屋 / 仓库 */
  gable(cx, cy, cz, sx, sy, sz, yaw, color, roofColor) {
    this.box(cx, cy, cz, sx, sy, sz, yaw, color);
    const hx = sx / 2;
    const hz = sz / 2;
    const y0 = cy + sy / 2;
    const y1 = y0 + Math.max(1.2, sz * 0.34);
    const c = (dx, y, dz) => {
      const r = rotXZ(dx, dz, yaw);
      return { x: cx + r[0], y, z: cz + r[1] };
    };
    const a = c(-hx, y0, -hz);
    const b = c(hx, y0, -hz);
    const d = c(hx, y0, hz);
    const e = c(-hx, y0, hz);
    const r0 = c(-hx, y1, 0);
    const r1 = c(hx, y1, 0);
    this.quad(a, b, r1, r0, roofColor || color);
    this.quad(r0, r1, d, e, roofColor || color);
    this.tri(a, r0, e, color);
    this.tri(b, d, r1, color);
  }

  cyl(cx, cy, cz, r, h, seg, color, capColor) {
    const y0 = cy - h / 2;
    const y1 = cy + h / 2;
    const step = (Math.PI * 2) / seg;
    for (let i = 0; i < seg; i++) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const b0 = { x: cx + Math.cos(a0) * r, y: y0, z: cz + Math.sin(a0) * r };
      const b1 = { x: cx + Math.cos(a1) * r, y: y0, z: cz + Math.sin(a1) * r };
      const t0 = { x: b0.x, y: y1, z: b0.z };
      const t1 = { x: b1.x, y: y1, z: b1.z };
      this.quad(b0, b1, t1, t0, color);
      this.tri({ x: cx, y: y1, z: cz }, t0, t1, capColor || color);
    }
  }

  cone(cx, cy, cz, r, h, seg, color) {
    const apex = { x: cx, y: cy + h, z: cz };
    const step = (Math.PI * 2) / seg;
    for (let i = 0; i < seg; i++) {
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const p0 = { x: cx + Math.cos(a0) * r, y: cy, z: cz + Math.sin(a0) * r };
      const p1 = { x: cx + Math.cos(a1) * r, y: cy, z: cz + Math.sin(a1) * r };
      this.tri(p0, p1, apex, color);
    }
  }

  /** 八面体：8 个三角面，比立方体更接近圆，是低模树冠/灌木最省的做法 */
  octa(cx, cy, cz, r, color, sy = 1) {
    const top = { x: cx, y: cy + r * sy, z: cz };
    const bot = { x: cx, y: cy - r * sy, z: cz };
    const ring = [
      { x: cx + r, y: cy, z: cz },
      { x: cx, y: cy, z: cz + r },
      { x: cx - r, y: cy, z: cz },
      { x: cx, y: cy, z: cz - r },
    ];
    for (let i = 0; i < 4; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % 4];
      this.tri(a, b, top, color);
      this.tri(b, a, bot, color);
    }
  }

  /** 沙丘：前后两坡 + 两个端面，6 个三角面就够读出体积 */
  dune(cx, cz, len, wid, hgt, yaw, crestColor, sideColor) {
    const c = (dx, y, dz) => {
      const r = rotXZ(dx, dz, yaw);
      return { x: cx + r[0], y, z: cz + r[1] };
    };
    const a = c(-len / 2, 0, -wid / 2);
    const b = c(len / 2, 0, -wid / 2);
    const d = c(len / 2, 0, wid / 2);
    const e = c(-len / 2, 0, wid / 2);
    const f = c(-len * 0.2, hgt, 0);
    const g = c(len * 0.2, hgt, 0);
    this.quad(a, b, g, f, sideColor);
    this.quad(f, g, d, e, crestColor);
    this.tri(a, f, e, sideColor);
    this.tri(b, d, g, sideColor);
  }

  toGeometry() {
    if (!this.pos.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  toMesh(name, lit) {
    const geo = this.toGeometry();
    if (!geo) return null;
    const mat = lit === false
      ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    return mesh;
  }
}

class InstanceBatch {
  constructor(geometry, material) {
    this.geometry = geometry;
    this.material = material;
    this.items = [];
  }

  add(x, y, z, yaw, sx, sy, sz, tint) {
    this.items.push([x, y, z, yaw, sx, sy, sz, tint || '#ffffff']);
  }

  toMesh(name) {
    const n = this.items.length;
    if (!n) {
      this.geometry.dispose();
      this.material.dispose();
      return null;
    }
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const it = this.items[i];
      q.setFromAxisAngle(UP, it[3]);
      m.compose(p.set(it[0], it[1], it[2]), q, s.set(it[4], it[5], it[6]));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, col.set(it[7]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.name = name;
    return mesh;
  }
}

// 单位立方体：底面在 y=0，便于按高度缩放。
// 不跨赛道缓存 —— InstancedMesh 的几何会随 track.dispose() 一起释放，
// 全局复用会拿到已销毁的 BufferGeometry。
function makeUnitBox() {
  const b = new Batch();
  b.box(0, 0.5, 0, 1, 1, 1, 0, '#ffffff');
  return b.toGeometry();
}

// ---------------- 摆放：净距 / 确定性 ----------------

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** 全场样本网格（CELL=16），不抽稀，弯道两腿之间也能判到 */
function buildRoadIndex(track) {
  const CELL = 16;
  const map = new Map();
  for (let i = 0; i < track.count; i++) {
    const p = track.samples[i];
    const key = Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL);
    let arr = map.get(key);
    if (!arr) map.set(key, (arr = []));
    arr.push(i);
  }
  return { CELL, map, track };
}

function roadDist(index, x, z, limit) {
  const { CELL, map, track } = index;
  const ci = Math.floor(x / CELL);
  const cj = Math.floor(z / CELL);
  const rad = Math.max(1, Math.ceil(limit / CELL));
  let best = Infinity;
  for (let ox = -rad; ox <= rad; ox++) {
    for (let oz = -rad; oz <= rad; oz++) {
      const arr = map.get(ci + ox + ',' + (cj + oz));
      if (!arr) continue;
      for (let k = 0; k < arr.length; k++) {
        const i = arr[k];
        const p = track.samples[i];
        const q = track.samples[(i + 1) % track.count];
        const d = segDist(x, z, p.x, p.z, q.x, q.z);
        if (d < best) best = d;
        if (best < track.halfWidth) return best;
      }
    }
  }
  return best;
}

function makeCtx(track) {
  const theme = resolveTheme(track.def);
  const seed = hash32(String((track.def && track.def.id) || track.def.name || 'track'));
  const ctx = {
    track,
    theme,
    seed,
    rng: mulberry32(seed),
    pal: themePalette(theme),
    ext: sceneExtent(track),
    index: buildRoadIndex(track),
    batch: new Batch(),
    bright: new Batch(),
    airBatch: new Batch(),
    air: new THREE.Group(),
    inst: [],
    props: [],
    nan: 0,
    errors: 0,
    skipped: 0,
    unitBox: makeUnitBox(),
  };
  ctx.air.name = 'scenery-air';
  return ctx;
}

function prop(ctx, x, z, r, type) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    ctx.nan++;
    return false;
  }
  ctx.props.push({ x, z, r, type });
  return true;
}

function instancer(ctx, geometry, material) {
  const ib = new InstanceBatch(geometry, material);
  ctx.inst.push(ib);
  return ib;
}

// 风摆：所有树共用同一个 uTime，由主循环每帧写入；只改顶点着色器，不动几何
const SWAY = { uTime: { value: 0 } };

const LIT_MAT = (opt) => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (opt && opt.sway) {
    m.userData.sway = true;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = SWAY.uTime;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          '#ifdef USE_INSTANCING',
          '  float swayPhase = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.29;',
          '#else',
          '  float swayPhase = 0.0;',
          '#endif',
          '  float swayAmt = max(0.0, position.y - 2.4) * 0.018;',
          '  transformed.x += sin(uTime * 1.5 + swayPhase) * swayAmt + sin(uTime * 2.9 + swayPhase * 1.7) * swayAmt * 0.4;',
          '  transformed.z += cos(uTime * 1.2 + swayPhase * 1.3) * swayAmt * 0.7;',
        ].join('\n')
      );
    };
  }
  return m;
};

/**
 * 沿赛道两侧撒道具。
 * 每个候选点都要过三道闸：坐标有限、与任意路段净距达标、没压到其他道具附近。
 */
function placeAlong(ctx, spec, cb) {
  const { track, rng } = ctx;
  const step = spec.step || 44;
  const sides = spec.sides || [1, -1];
  const radius = spec.radius || 2.5;
  const max = spec.max || 999;
  const offMin = spec.offMin || track.halfWidth + 12;
  const offMax = spec.offMax || offMin + 26;
  let placed = 0;
  const total = Math.max(1, Math.floor(track.length / step));
  for (let i = 0; i < total && placed < max; i++) {
    const s = (i + rng() * 0.86) * step;
    // 隧道区间（洞壳 + 山体是赛道自己盖的）不摆道具，否则树和房子会从山体里长出来
    if (track.inTunnel && track.inTunnel(s)) continue;
    const p = track.at(s);
    const side = sides[i % sides.length];
    // 抬高路段（高架）下沿的道具要往外让：桥墩、桥底与看台/仓库硬碰会穿模
    const extra = (p.y || 0) > 2 ? 16 : 0;
    const off = offMin + extra + rng() * (offMax - offMin);
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      ctx.nan++;
      continue;
    }
    const need = track.halfWidth + 3 + radius;
    // 只需要判断"是否超出 need"，搜索半径给到 need 即可，不必扫到外圈
    const d = roadDist(ctx.index, x, z, need);
    if (!(d >= need)) continue;
    placed++;
    cb(x, z, p.heading, side, s);
  }
  return placed;
}

/** 圆心角采样，用于环状远景 */
function around(ctx, angle, radius) {
  return {
    x: ctx.ext.cx + Math.cos(angle) * radius,
    z: ctx.ext.cz + Math.sin(angle) * radius,
  };
}

/** 最长直道：按曲率找连续 |k| 很小的段（与 Track._findStartS 同判据） */
function longestStraight(track) {
  const n = track.count;
  // 直道还要是「平地」：看台 / 维修区 / 仓库都是几十米高的实体，
  // 摆在抬高的高架旁边会和桥面、桥墩互相穿插，只能挑 y≈0 的直道。
  let best = { start: 0, len: 0 };
  let run = -1;
  for (let i = 0; i < n * 2; i++) {
    const smp = track.samples[i % n];
    const ok = Math.abs(smp.k) < 0.008 && (smp.y || 0) < 1.2;
    if (ok) {
      if (run < 0) run = i;
    } else if (run >= 0) {
      if (i - run > best.len) best = { start: run, len: i - run };
      run = -1;
    }
  }
  if (best.len === 0) best = { start: 0, len: Math.round(n * 0.2) };
  const s0 = track.wrapS(best.start * track.step);
  return { s0, len: best.len * track.step, sMid: track.wrapS((best.start + best.len / 2) * track.step) };
}

/** 判断直道某一侧哪个方向更空（放看台/码头用） */
function openSide(ctx, s, off) {
  const p = ctx.track.at(s);
  const probe = (side) => {
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    return roadDist(ctx.index, x, z, off + 90);
  };
  return probe(1) >= probe(-1) ? 1 : -1;
}

/**
 * 在 [s0, s1] 内找一段"看台走廊完全空"的最长连续区间。
 * 自交 / 8 字赛道（立体交叉 · 高架环）的直道旁可能横着另一段路，
 * 只按 openSide 选边会把看台压到对面路面上。
 */
function longestClearRun(ctx, s0, s1, side, mid, halfDepth) {
  const track = ctx.track;
  const step = 12;
  let best = null;
  let start = null;
  for (let s = s0; s <= s1 + 0.001; s += step) {
    const p = track.at(s);
    let clear = true;
    for (let k = -1; k <= 1 && clear; k++) {
      const o = mid + k * halfDepth;
      const x = p.x - p.tz * side * o;
      const z = p.z + p.tx * side * o;
      if (!Number.isFinite(x) || !Number.isFinite(z)) { clear = false; break; }
      // 最近路段应该就是脚下这段（距离≈o）；明显更近说明走廊被别的路段侵入
      if (roadDist(ctx.index, x, z, Math.abs(o) + 1) < Math.abs(o) - 3) clear = false;
    }
    if (clear) {
      if (start === null) start = s;
      const len = s - start;
      if (!best || len > best.len) best = { start, end: s, len };
    } else {
      start = null;
    }
  }
  return best;
}

// ---------------- 远景 ----------------

function mountainRing(ctx, o) {
  const { pal, rng } = ctx;
  const { cx, cz, radius } = ctx.ext;
  // 山环不能贴着赛道放：半径只有 +60 时，从发车直道看过去就是一面 70m 外的灰墙。
  // 按赛道规模放大到 300~500m 之外，配合雾形成"远山"。
  const R0 = radius + (o.pad || radius * 1.1 + 220);
  const seg = o.segments || 84;
  const hMin = o.hMin || 55;
  const hMax = o.hMax || 200;
  const snowline = o.snowline || 1e9;
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  // 山脊要"陡"：三圈之间的径向距离只有十几个百分点，否则内坡是 12% 的缓坡，
  // 从赛道看过去像一个巨大浅碗，而不是山。
  const R1 = R0 * 0.96;
  const R2 = R0 * 0.9;
  const R3 = R0 * 0.8;
  const ring = (r, hf) => {
    const arr = [];
    for (let i = 0; i <= seg; i++) {
      const a = ((i % seg) / seg) * Math.PI * 2;
      const wave = 0.5 + 0.5 * (
        Math.sin(a * 3 + p1) * 0.5 + Math.sin(a * 7 + p2) * 0.32 + Math.sin(a * 17 + p1 * 0.5) * 0.18
      );
      const h = hMin + (hMax - hMin) * wave;
      // y 必须显式给出：缺 y 会让整环变成 NaN，被 GPU 直接丢弃（且包围球变 NaN 后永不被裁剪）
      arr.push({ x: cx + Math.cos(a) * r, y: h * hf, z: cz + Math.sin(a) * r, h: h * hf });
    }
    return arr;
  };
  const r0 = [];
  const r1 = ring(R1, 0.45);
  const r2 = ring(R2, 0.85);
  const r3 = ring(R3, 1);
  for (let i = 0; i <= seg; i++) {
    const a = ((i % seg) / seg) * Math.PI * 2;
    r0.push({ x: cx + Math.cos(a) * R0, y: 0, z: cz + Math.sin(a) * R0, h: 0 });
  }
  const base = o.baseColor || pal.rockDark;
  const mid = o.midColor || pal.rock;
  // 远山一律走不受光批次：背光面在 Lambert 下会黑成一块墙，
  // 而远景本来就该由雾与色阶决定明暗，不该受太阳方向影响。
  const fb = ctx.bright;
  for (let i = 0; i < seg; i++) {
    const a0 = r0[i];
    const a1 = r0[i + 1];
    const b0 = r1[i];
    const b1 = r1[i + 1];
    const c0 = r2[i];
    const c1 = r2[i + 1];
    const d0 = r3[i];
    const d1 = r3[i + 1];
    fb.quad(a0, a1, b1, b0, base);
    fb.quad(b0, b1, c1, c0, mid);
    const peak = (d0.h + d1.h) / 2;
    fb.quad(c0, c1, d1, d0, peak >= snowline ? pal.snow : (o.topColor || pal.rockLight));
  }
}

function heroPeaks(ctx, count) {
  const { pal, rng } = ctx;
  const { cx, cz, radius } = ctx.ext;
  const b = ctx.bright;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.6;
    const r = radius + 420 + rng() * 120;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const h = 260 + rng() * 100;
    const rad = 110 + rng() * 50;
    b.cone(x, 0, z, rad, h, 8, pal.rockDark);
    b.cone(x, 0, z, rad * 0.72, h * 0.94, 8, pal.rock);
    // 雪帽必须比同高度的岩体略粗，否则整个雪锥埋在岩锥里（之前就是这个 bug）
    const y0 = h * 0.46;
    const snowR = rad * (1 - y0 / h) + 2.5;
    b.cone(x, y0, z, snowR, h - y0 + 3, 8, pal.snow);
    prop(ctx, x, z, rad, 'peak');
  }
}

function citySkyline(ctx, count, bandColor) {
  const { pal, rng, batch } = ctx;
  const { cx, cz, radius } = ctx.ext;
  const R = radius + 260;
  const band = bandColor || pal.glass;
  const tints = [pal.structure, pal.structureDark, pal.concrete, '#c6d0d6', '#b9c3ca'];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng() * 0.1;
    const r = R + rng() * 170;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const w = 18 + rng() * 28;
    const d = 18 + rng() * 28;
    const h = 30 + Math.pow(rng(), 2) * 120;
    const yaw = rng() * Math.PI;
    batch.box(x, h / 2, z, w, h, d, yaw, tints[(rng() * tints.length) | 0]);
    // 玻璃带 + 顶盖：远景楼群不能只是一块灰板，否则看着像浮在空中的方片
    batch.box(x, h * 0.62, z, w * 1.03, h * 0.3, d * 1.03, yaw, band);
    batch.box(x, h + 0.9, z, w * 0.88, 1.8, d * 0.88, yaw, pal.structureDark);
  }
}

// ---------------- 通用小件几何 ----------------

function treeShadow(b, pal, r) {
  // 接地阴影：已停用，改由场景实时阴影承担；保留函数供 ?shadows=0 应急恢复
  const c = new THREE.Color(pal.ground).multiplyScalar(0.55);
  const y = 0.06;
  b.quad({ x: -r, y, z: -r * 0.7 }, { x: r, y, z: -r * 0.7 },
    { x: r, y, z: r * 0.7 }, { x: -r, y, z: r * 0.7 }, c);
}

function coniferGeometry(pal) {
  const b = new Batch();
  b.cyl(0, 1.6, 0, 0.5, 3.2, 6, pal.trunk);
  // 五层锥：越往上越小、越亮，读起来像一株有层次的针叶树
  const layers = 5;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const y = 2.3 + i * 2.5;
    const r = 3.5 - t * 2.5;
    const h = 4.6 - t * 1.6;
    b.cone(0, y, 0, r, h, 7, i < 2 ? pal.foliageDark : pal.foliage);
  }
  return b.toGeometry();
}

function broadleafGeometry(pal) {
  const b = new Batch();
  b.cyl(0, 2.2, 0, 0.55, 4.4, 6, pal.trunk);
  // 两根主枝，把树冠托起来
  b.cyl(0.8, 5.0, 0.4, 0.28, 2.6, 5, pal.trunk);
  b.cyl(-0.7, 5.2, -0.5, 0.26, 2.4, 5, pal.trunk);
  // 五团八面体树冠：错落堆叠，比三个盒子更像树
  b.octa(0, 7.2, 0, 3.1, pal.foliageDark, 0.72);
  b.octa(1.9, 8.1, 0.7, 2.2, pal.foliage, 0.75);
  b.octa(-1.8, 8.3, -0.6, 2.0, pal.foliage, 0.7);
  b.octa(0.4, 9.6, -1.2, 1.7, pal.foliage, 0.72);
  b.octa(-0.6, 10.1, 1.0, 1.4, pal.foliage, 0.7);
  return b.toGeometry();
}

function bushGeometry(pal) {
  const b = new Batch();
  b.box(0, 0.9, 0, 2.6, 1.8, 2.2, 0, pal.foliageDark);
  b.box(0.7, 1.5, 0.4, 1.8, 1.3, 1.6, 0.5, pal.foliage);
  return b.toGeometry();
}

function rockGeometry(pal) {
  const b = new Batch();
  b.box(0, 1.5, 0, 3.6, 3.0, 3.2, 0.3, pal.rockDark);
  b.box(0.9, 3.3, 0.5, 2.3, 2.1, 2.0, 0.9, pal.rock);
  b.box(-1.0, 2.7, -0.5, 1.7, 1.5, 1.7, 1.5, pal.rockLight);
  return b.toGeometry();
}

function cactusGeometry(pal) {
  const b = new Batch();
  b.cyl(0, 3.2, 0, 0.75, 6.4, 6, pal.foliage);
  b.cyl(-1.5, 3.6, 0, 0.45, 3.4, 5, pal.foliage);
  b.box(-0.8, 2.2, 0, 1.6, 0.55, 0.55, 0, pal.foliage);
  b.cyl(1.6, 4.4, 0, 0.42, 3.0, 5, pal.foliage);
  b.box(0.9, 2.9, 0, 1.6, 0.5, 0.5, 0, pal.foliage);
  return b.toGeometry();
}

function palmGeometry(pal) {
  const b = new Batch();
  b.cyl(0, 3.0, 0, 0.42, 6.0, 5, pal.trunk);
  b.cyl(0, 6.2, 0, 0.34, 1.0, 5, pal.trunk);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const tip = { x: c * 4.2, y: 6.4, z: s * 4.2 };
    const droop = { x: c * 6.4, y: 4.6, z: s * 6.4 };
    b.tri({ x: 0, y: 6.8, z: 0 }, tip, droop, i % 2 ? pal.foliage : pal.foliageDark);
    b.tri({ x: 0, y: 6.8, z: 0 }, droop, { x: c * 3.2, y: 6.2, z: s * 3.2 }, i % 2 ? pal.foliageDark : pal.foliage);
  }
  return b.toGeometry();
}

// ---------------- 主题：沙漠 ----------------

function buildDesert(ctx) {
  const { pal, rng, batch, track } = ctx;
  const { cx, cz, radius } = ctx.ext;

  // 沙丘：外圈大盘，逆光面偏暗、迎光面偏亮
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rng() * 0.18;
    const r = radius + 40 + rng() * 210;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const len = 90 + rng() * 160;
    const wid = 40 + rng() * 60;
    const h = 9 + rng() * 22;
    batch.dune(x, z, len, wid, h, rng() * Math.PI, '#e0c79b', '#bb9d6f');
    prop(ctx, x, z, Math.max(len, wid) * 0.5, 'dune');
  }

  // 近处小沙包，让路肩外不是一块平板
  for (let i = 0; i < 40; i++) {
    const a = rng() * Math.PI * 2;
    const r = radius * (0.55 + rng() * 0.4);
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (roadDist(ctx.index, x, z, 120) < track.halfWidth + 12) continue;
    batch.dune(x, z, 24 + rng() * 30, 12 + rng() * 16, 2.5 + rng() * 4, rng() * Math.PI, '#dcc394', '#bd9f72');
    prop(ctx, x, z, 18, 'mound');
  }

  // 仙人掌 / 干灌木 / 岩石
  const cactus = instancer(ctx, cactusGeometry(pal), LIT_MAT());
  placeAlong(ctx, { step: 70, offMin: track.halfWidth + 16, offMax: track.halfWidth + 70, radius: 2, max: 90 }, (x, z) => {
    cactus.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.8 + ctx.rng() * 0.5, 0.8 + ctx.rng() * 0.6, 0.8 + ctx.rng() * 0.5, '#ffffff');
    prop(ctx, x, z, 2, 'cactus');
  });

  const bush = instancer(ctx, bushGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 26, offMin: track.halfWidth + 9, offMax: track.halfWidth + 44, radius: 1.6, max: 260 }, (x, z) => {
    bush.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.5 + ctx.rng() * 0.5, 0.4 + ctx.rng() * 0.4, 0.5 + ctx.rng() * 0.5, '#e8e0c8');
    prop(ctx, x, z, 1.6, 'bush');
  });

  const rock = instancer(ctx, rockGeometry(pal), LIT_MAT());
  placeAlong(ctx, { step: 58, offMin: track.halfWidth + 20, offMax: track.halfWidth + 110, radius: 3, max: 110 }, (x, z) => {
    rock.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.8 + ctx.rng() * 1.4, 0.7 + ctx.rng() * 1.1, 0.8 + ctx.rng() * 1.2, '#ffffff');
    prop(ctx, x, z, 3, 'rock');
  });

  // 绿洲：棕榈围着一小片水面（棕榈只建一套几何，三处绿洲共用一次 draw call）
  const palm = instancer(ctx, palmGeometry(pal), LIT_MAT({ sway: true }));
  for (let o = 0; o < 3; o++) {
    const s = (o + 0.5) / 3 * track.length;
    const p = track.at(s);
    const side = o % 2 ? 1 : -1;
    const off = track.halfWidth + 60 + rng() * 30;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, 160) < track.halfWidth + 30) continue;
    batch.cyl(x, 0.06, z, 14 + rng() * 8, 0.12, 12, pal.water, '#8fc4cf');
    prop(ctx, x, z, 16, 'oasis');
    const n = 6 + ((rng() * 5) | 0);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng() * 0.5;
      const rr = 17 + rng() * 10;
      const px = x + Math.cos(a) * rr;
      const pz = z + Math.sin(a) * rr;
      palm.add(px, 0, pz, rng() * Math.PI * 2, 0.9 + rng() * 0.4, 0.9 + rng() * 0.5, 0.9 + rng() * 0.4, '#ffffff');
      prop(ctx, px, pz, 2.5, 'palm');
    }
  }

  // 沙色低矮建筑群（车队营地 / 维修区）
  for (let i = 0; i < 9; i++) {
    const s = (i + 0.5) / 9 * track.length;
    const p = track.at(s);
    const side = i % 2 ? 1 : -1;
    const off = track.halfWidth + 46 + rng() * 40;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, 150) < track.halfWidth + 26) continue;
    const w = 18 + rng() * 26;
    const d = 12 + rng() * 14;
    const h = 5 + rng() * 5;
    const yaw = -p.heading + (rng() - 0.5) * 0.3;
    batch.box(x, h / 2, z, w, h, d, yaw, pal.structure);
    batch.box(x, h + 0.6, z, w * 0.96, 1.2, d * 0.96, yaw, pal.structureDark);
    prop(ctx, x, z, Math.max(w, d) * 0.6, 'building');
  }

  // 泛光灯：沙色灯杆 + 灯头
  for (let i = 0; i < 6; i++) {
    const s = (i + 0.5) / 6 * track.length;
    const p = track.at(s);
    const side = i % 2 ? -1 : 1;
    const off = track.halfWidth + 30;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, 90) < track.halfWidth + 12) continue;
    batch.box(x, 14, z, 1.1, 28, 1.1, -p.heading, pal.rockDark);
    batch.box(x, 28.4, z, 5.4, 1.4, 1.6, -p.heading, pal.structureDark);
    batch.box(x, 27.6, z, 4.6, 0.5, 1.2, -p.heading, '#fff4cf');
    prop(ctx, x, z, 3, 'floodlight');
  }

  citySkyline(ctx, 34, pal.structureDark);
}

// ---------------- 主题：阿尔卑斯 ----------------

function buildAlpine(ctx) {
  const { pal, rng, batch, track } = ctx;
  // 近处一道森林丘陵 + 远处一道雪线山脊，形成层次；只有一道山环时看着像一条水平色带
  mountainRing(ctx, {
    segments: 88, hMin: 18, hMax: 55, pad: 190,
    baseColor: '#35513a', midColor: '#3d5c40', topColor: '#45664a',
  });
  mountainRing(ctx, { segments: 96, hMin: 90, hMax: 215, snowline: 168, pad: ctx.ext.radius * 0.8 + 300 });
  heroPeaks(ctx, 5);

  // 高山草甸色块：地面上洒几片偏黄的草皮
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const r = ctx.ext.radius * (0.4 + rng() * 0.55);
    const x = ctx.ext.cx + Math.cos(a) * r;
    const z = ctx.ext.cz + Math.sin(a) * r;
    if (roadDist(ctx.index, x, z, 90) < track.halfWidth + 14) continue;
    const w = 40 + rng() * 70;
    batch.quad(
      { x: x - w / 2, y: 0.02, z: z - w / 2 },
      { x: x + w / 2, y: 0.02, z: z - w / 2 },
      { x: x + w / 2, y: 0.02, z: z + w / 2 },
      { x: x - w / 2, y: 0.02, z: z + w / 2 },
      i % 3 ? '#8b8a3f' : '#9a9448'
    );
  }

  const tree = instancer(ctx, coniferGeometry(pal), LIT_MAT({ sway: true }));
  const nTree = placeAlong(ctx, {
    step: 10, offMin: track.halfWidth + 12, offMax: track.halfWidth + 130, radius: 2.4, max: 420,
  }, (x, z) => {
    const s = 0.85 + ctx.rng() * 0.75;
    tree.add(x, 0, z, ctx.rng() * Math.PI * 2, s, s * (0.9 + ctx.rng() * 0.35), s, ctx.rng() < 0.25 ? '#c8d8c8' : '#ffffff');
    prop(ctx, x, z, 2.4, 'conifer');
  });
  ctx.treeCount = nTree;

  const rock = instancer(ctx, rockGeometry(pal), LIT_MAT());
  placeAlong(ctx, { step: 46, offMin: track.halfWidth + 26, offMax: track.halfWidth + 150, radius: 3.5, max: 150 }, (x, z) => {
    rock.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.8 + ctx.rng() * 1.8, 0.7 + ctx.rng() * 1.6, 0.8 + ctx.rng() * 1.5, '#ffffff');
    prop(ctx, x, z, 3.5, 'rock');
  });

  // 岩石尖峰（多洛米蒂那种直立岩塔）
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.4;
    const r = ctx.ext.radius + 130 + rng() * 120;
    const x = ctx.ext.cx + Math.cos(a) * r;
    const z = ctx.ext.cz + Math.sin(a) * r;
    const h = 90 + rng() * 90;
    batch.cone(x, 0, z, 22 + rng() * 14, h, 5, pal.rockDark);
    batch.cone(x, h * 0.72, z, 12 + rng() * 8, h * 0.3, 5, pal.rock);
    prop(ctx, x, z, 26, 'spire');
  }

  // 木屋：坡屋顶 + 木色墙身
  for (let i = 0; i < 6; i++) {
    const s = (i + 0.5) / 6 * track.length;
    const p = track.at(s);
    const side = i % 2 ? 1 : -1;
    const off = track.halfWidth + 40 + rng() * 34;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, 140) < track.halfWidth + 20) continue;
    const yaw = -p.heading + (rng() - 0.5) * 0.5;
    batch.gable(x, 3.2, z, 12, 6.4, 8, yaw, '#8a5f3c', '#6a4429');
    batch.box(x, 6.9, z, 12.4, 0.7, 8.4, yaw, '#5c3d24');
    prop(ctx, x, z, 8, 'hut');
  }

  citySkyline(ctx, 16);
}

// ---------------- 主题：上海 ----------------

function seatColor(pal, tier, seg) {
  const band = Math.floor(seg / 10) % 3;
  if (band === 0) return tier > 8 ? pal.seatC : pal.seatB;
  if (band === 1) return tier > 6 ? pal.seatA : pal.seatC;
  return tier > 7 ? pal.seatB : pal.seatA;
}

function buildShanghai(ctx) {
  const { pal, batch, track, rng } = ctx;
  const st = longestStraight(track);
  const standLen = clamp(st.len * 0.85, 120, 340);
  const tiers = 12;
  const tierDepth = 1.7;
  const standDepth = tiers * tierDepth;
  const baseOff = track.halfWidth + 9;

  // 自交 / 8 字赛道（立体交叉 · 高架环）的直道旁可能横着另一段路：
  // 先在整条直道里找一段"看台走廊完全空"的最长区间，再决定摆哪一边、摆多长。
  const mid = baseOff + standDepth / 2;
  const st0 = st.sMid - standLen / 2;
  const st1 = st.sMid + standLen / 2;
  let side = openSide(ctx, st.sMid, track.halfWidth + 40);
  let run = longestClearRun(ctx, st0, st1, side, mid, standDepth / 2);
  if (!run || run.len < 120) {
    const alt = -side;
    const altRun = longestClearRun(ctx, st0, st1, alt, mid, standDepth / 2);
    if (altRun && (!run || altRun.len > run.len)) { side = alt; run = altRun; }
  }
  const hasStand = !!(run && run.len >= 120);
  const standStart = hasStand ? run.start : st0;
  const standReach = hasStand ? Math.min(standLen, run.len + 8) : 0;
  const segs = hasStand ? Math.max(6, Math.round(standReach / 9)) : 0;
  const segStep = hasStand ? standReach / segs : 9;

  for (let i = 0; i < segs; i++) {
    const s = standStart + (i + 0.5) * segStep;
    const p = track.at(s);
    const yaw = -p.heading;
    const nx = -p.tz * side;
    const nz = p.tx * side;
    const at = (o, y) => ({ x: p.x + nx * o, y, z: p.z + nz * o });

    // 阶梯看台：逐级抬高，正面用座位色块
    for (let t = 0; t < tiers; t++) {
      const o = baseOff + t * tierDepth;
      const h = 2.6 + t * 1.75;
      const c = at(o + tierDepth / 2, h / 2);
      batch.box(c.x, c.y, c.z, segStep * 0.99, h, tierDepth, yaw, seatColor(pal, t, i));
    }

    // 悬挑屋顶：每 4 段一片斜面 + 檐口，外侧立柱支撑
    if (i % 4 === 0) {
      const iEnd = Math.min(segs, i + 4);
      const sA = standStart + i * segStep;
      const sB = standStart + iEnd * segStep;
      const pA = track.at(sA);
      const pB = track.at(sB);
      const nA = { x: -pA.tz * side, z: pA.tx * side };
      const nB = { x: -pB.tz * side, z: pB.tx * side };
      const inOff = baseOff + 2.4;
      const outOff = baseOff + tiers * tierDepth + 3.4;
      const yIn = 26;
      const yOut = 33;
      const P = (p0, n, o, y) => ({ x: p0.x + n.x * o, y, z: p0.z + n.z * o });
      const a = P(pA, nA, inOff, yIn);
      const b = P(pB, nB, inOff, yIn);
      const c = P(pB, nB, outOff, yOut);
      const d = P(pA, nA, outOff, yOut);
      batch.quad(a, b, c, d, pal.structure);
      // 檐口厚度
      batch.quad(a, b, { x: b.x, y: yIn - 1.4, z: b.z }, { x: a.x, y: yIn - 1.4, z: a.z }, pal.structureDark);
      // 立柱
      for (let k = 0; k <= 1; k++) {
        const pp = k ? pB : pA;
        const nn = k ? nB : nA;
        const c2 = P(pp, nn, outOff - 1.2, 0);
        batch.box(c2.x, (yOut - 1) / 2, c2.z, 1.6, yOut - 1, 1.6, -pp.heading, pal.concrete);
      }
    }

    // 看台前沿：座位护栏 + 草皮带
    const lip = at(baseOff - 1.2, 0.6);
    batch.box(lip.x, lip.y, lip.z, segStep * 0.99, 1.2, 0.7, yaw, pal.structureDark);

    // 格栅防护网：立柱 + 三道横杆（几何版，不用透明贴图）
    const fence = at(track.halfWidth + 4.2, 0);
    batch.box(fence.x, 1.9, fence.z, 0.28, 3.8, 0.28, yaw, pal.structureDark);
    for (let r = 0; r < 3; r++) {
      batch.box(fence.x, 1.1 + r * 1.25, fence.z, segStep * 0.99, 0.13, 0.13, yaw, '#b9c0c6');
    }
  }
  // 记录看台实际占位（供净距测试核对，不能用赛道中心点）
  if (hasStand) {
    const pm = track.at(standStart + standReach / 2);
    const ox = pm.x - pm.tz * side * mid;
    const oz = pm.z + pm.tx * side * mid;
    prop(ctx, ox, oz, 12, 'grandstand');
  }

  // 维修区（主看台对侧）：长条建筑 + 玻璃带 + 平屋顶
  const pitSide = -side;
  const pitLen = hasStand ? standReach : Math.min(standLen, 220);
  const pitStart = hasStand ? standStart : st.sMid - pitLen / 2;
  const pitSegs = Math.max(4, Math.round(pitLen / 18));
  const pitSegLen = pitLen / pitSegs;
  for (let i = 0; i < pitSegs; i++) {
    const s = pitStart + (i + 0.5) * pitSegLen;
    const p = track.at(s);
    const yaw = -p.heading;
    const nx = -p.tz * pitSide;
    const nz = p.tx * pitSide;
    const o = track.halfWidth + 44;
    const x = p.x + nx * o;
    const z = p.z + nz * o;
    batch.box(x, 3.4, z, pitSegLen * 0.99, 6.8, 22, yaw, pal.structure);
    batch.box(x, 4.3, z, pitSegLen * 0.94, 2.0, 22.4, yaw, '#8fb0bf');
    batch.box(x, 7.4, z, pitSegLen * 1.04, 0.9, 25, yaw, pal.structureDark);
    batch.box(p.x + nx * (track.halfWidth + 10), 0.5, p.z + nz * (track.halfWidth + 10), pitSegLen * 0.99, 1.0, 3, yaw, pal.concrete);
  }

  // 两座塔楼 + 100m 跨玻璃「桥」建筑（桥放进 air 组，2D 俯视时隐藏）
  const bridgeS = st.sMid;
  const pb = track.at(bridgeS);
  const yawB = -pb.heading;
  const nxB = -pb.tz;
  const nzB = pb.tx;
  const spanHalf = track.halfWidth + 34;
  const deckY = 21;
  const airBatch = ctx.airBatch;
  airBatch.box(pb.x, deckY, pb.z, 11, 2.2, spanHalf * 2, yawB + Math.PI / 2, pal.structure);
  airBatch.box(pb.x, deckY + 3.6, pb.z, 11, 5.0, spanHalf * 2, yawB + Math.PI / 2, pal.glass);
  airBatch.box(pb.x, deckY + 7.0, pb.z, 12, 1.2, spanHalf * 2 + 4, yawB + Math.PI / 2, pal.structure);
  for (let i = -4; i <= 4; i++) {
    const o = (i / 4) * (spanHalf - 6);
    airBatch.box(pb.x + nxB * o, deckY + 8.6, pb.z + nzB * o, 1.0, 2.4, 1.0, yawB, pal.structureDark);
  }
  for (const sgn of [-1, 1]) {
    const o = sgn * spanHalf;
    const x = pb.x + nxB * o;
    const z = pb.z + nzB * o;
    // 8 字赛道在交叉处另一段路可能正好落在塔位，检查后跳过而不是硬塞
    if (roadDist(ctx.index, x, z, spanHalf + 1) < spanHalf - 3) continue;
    airBatch.box(x, deckY + 9, z, 7, 18, 7, yawB, pal.structure);
    airBatch.box(x, deckY + 18.6, z, 8, 1.4, 8, yawB, pal.structureDark);
    prop(ctx, x, z, 8, 'tower');
  }

  // 赞助商横幅：起终点直道两侧的竖向色带
  for (let i = 0; i < 26; i++) {
    const s = st.sMid - standLen / 2 + (i / 25) * standLen;
    const p = track.at(s);
    const yaw = -p.heading;
    for (const sd of [side, -side]) {
      const o = track.halfWidth + 2.1;
      const x = p.x - p.tz * sd * o;
      const z = p.z + p.tx * sd * o;
      // 交叉处另一段路会贴到围墙外，横幅落到别人路面上就别放
      if (roadDist(ctx.index, x, z, o + 1) < o - 2) continue;
      const c = i % 3 === 0 ? pal.accent : i % 3 === 1 ? '#f0f2f4' : '#2f5f8a';
      batch.box(x, 1.0, z, 5.4, 1.9, 0.24, yaw, c);
    }
  }

  // 草皮绿化带（照片里看台与赛道之间那条亮绿）
  for (let i = 0; i < 8; i++) {
    const s = st.sMid - standLen / 2 + (i + 0.5) / 8 * standLen;
    const p = track.at(s);
    const o = track.halfWidth + 6.5;
    const x = p.x - p.tz * side * o;
    const z = p.z + p.tx * side * o;
    if (roadDist(ctx.index, x, z, o + 1) < o - 2) continue;
    batch.box(x, 0.16, z, (standLen / 8) * 0.98, 0.32, 3.4, -p.heading, '#4c7a3f');
  }

  // 外围其它看台（副看台），让整圈不至于空
  for (let i = 0; i < 5; i++) {
    const s = ((i + 0.5) / 5) * track.length;
    const p = track.at(s);
    if (Math.abs(track.wrapS(s - st.sMid)) < standLen) continue;
    const sd = i % 2 ? 1 : -1;
    const off = track.halfWidth + 26;
    const x = p.x - p.tz * sd * off;
    const z = p.z + p.tx * sd * off;
    if (roadDist(ctx.index, x, z, off + 80) < track.halfWidth + 14) continue;
    batch.box(x, 6, z, 46, 12, 14, -p.heading, pal.concrete);
    batch.box(x, 12.6, z, 48, 1.2, 16, -p.heading, pal.structure);
    prop(ctx, x, z, 24, 'stand2');
  }

  citySkyline(ctx, 46);
}

// ---------------- 主题：港湾 ----------------

function buildHarbor(ctx) {
  const { pal, batch, track, rng } = ctx;
  const st = longestStraight(track);
  const side = openSide(ctx, st.sMid, track.halfWidth + 60);
  const len = Math.min(track.length * 0.62, 760);
  const nSeg = Math.max(8, Math.round(len / 24));

  // 岸壁 + 水面：贴着长直道外侧铺开
  for (let i = 0; i < nSeg; i++) {
    const s = st.sMid - len / 2 + (i + 0.5) * (len / nSeg);
    const p = track.at(s);
    const nx = -p.tz * side;
    const nz = p.tx * side;
    const inner = track.halfWidth + 88;
    const x = p.x + nx * inner;
    const z = p.z + nz * inner;
    batch.box(x, 1.1, z, (len / nSeg) * 1.02, 2.2, 3.4, -p.heading, pal.concrete);
  }
  // 水面：在"直道外侧"方向，从整条赛道在该方向上的最远投影之外开始铺。
  // 早期版本用两点拉一个四边形，长直道带弯时四边连线会横穿路面（水面直接盖住赛道）；
  // 按最远投影起铺可以保证水面与任何路段都不相交。
  const sA = st.sMid - len / 2;
  const sB = st.sMid + len / 2;
  const probe = track.at(st.sMid);
  const pnx = -probe.tz * side;
  const pnz = probe.tx * side;
  const ptx = probe.tx;
  const ptz = probe.tz;
  let maxProj = 0;
  for (let i = 0; i < track.count; i++) {
    const q = track.samples[i];
    const d = (q.x - probe.x) * pnx + (q.z - probe.z) * pnz;
    if (d > maxProj) maxProj = d;
  }
  const wIn = maxProj + 70;
  const wOut = wIn + 520;
  const reach = Math.max(track.bounds.maxX - track.bounds.minX, track.bounds.maxZ - track.bounds.minZ) * 0.9;
  const corner = (along, off, y) => ({
    x: probe.x + ptx * along + pnx * off,
    y,
    z: probe.z + ptz * along + pnz * off,
  });
  batch.quad(
    corner(-reach, wIn, 0.02),
    corner(reach, wIn, 0.02),
    corner(reach, wOut, 0.02),
    corner(-reach, wOut, 0.02),
    pal.water
  );

  // 集装箱堆场：贴长直道内侧（水面反侧），5 色实例
  const cont = instancer(ctx, ctx.unitBox, LIT_MAT());
  const tints = ['#c8453a', '#2f6f92', '#c9a13f', '#3f7a4e', '#c2c7cb'];
  const yardSide = -side;
  for (let i = 0; i < 260; i++) {
    const s = st.sMid - len / 2 + rng() * len;
    const p = track.at(s);
    const off = track.halfWidth + 30 + rng() * 46;
    const x = p.x - p.tz * yardSide * off;
    const z = p.z + p.tx * yardSide * off;
    if (roadDist(ctx.index, x, z, off + 70) < track.halfWidth + 12) continue;
    const stack = 1 + ((rng() * 3) | 0);
    for (let k = 0; k < stack; k++) {
      cont.add(x, k * 2.6, z, -p.heading + (rng() - 0.5) * 0.05, 12.2, 2.6, 2.5, tints[(rng() * tints.length) | 0]);
    }
    prop(ctx, x, z, 7, 'container');
  }

  // 龙门吊：四条腿 + 横梁 + 小车
  for (let i = 0; i < 4; i++) {
    const s = st.sMid - len / 2 + ((i + 0.5) / 4) * len;
    const p = track.at(s);
    const off = track.halfWidth + 100;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    const yaw = -p.heading;
    const legH = 26;
    for (const [dx, dz] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) {
      const r = rotXZ(dx, dz, yaw);
      batch.box(x + r[0], legH / 2, z + r[1], 1.8, legH, 1.8, yaw, pal.structureDark);
    }
    batch.box(x, legH, z, 17, 2.4, 17, yaw, pal.accent);
    batch.box(x, legH - 2.4, z, 4, 2.0, 6, yaw, pal.structure);
    prop(ctx, x, z, 12, 'crane');
  }

  // 仓库
  for (let i = 0; i < 6; i++) {
    const s = st.sMid - len / 2 + ((i + 0.5) / 6) * len;
    const p = track.at(s);
    const off = track.halfWidth + 62 + rng() * 24;
    const x = p.x - p.tz * yardSide * off;
    const z = p.z + p.tx * yardSide * off;
    if (roadDist(ctx.index, x, z, off + 80) < track.halfWidth + 14) continue;
    batch.gable(x, 5, z, 26, 10, 16, -p.heading, pal.structure, pal.structureDark);
    prop(ctx, x, z, 16, 'warehouse');
  }

  const tree = instancer(ctx, broadleafGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 34, offMin: track.halfWidth + 12, offMax: track.halfWidth + 60, radius: 2.4, max: 120 }, (x, z) => {
    tree.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.8 + ctx.rng() * 0.5, 0.8 + ctx.rng() * 0.4, 0.8 + ctx.rng() * 0.5, '#ffffff');
    prop(ctx, x, z, 2.4, 'tree');
  });

  citySkyline(ctx, 40);
}

// ---------------- 主题：峡谷 ----------------

function buildCanyon(ctx) {
  const { pal, batch, rng, track } = ctx;
  const strata = [pal.rockDark, pal.rock, pal.rockLight];

  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + rng() * 0.3;
    const r = ctx.ext.radius + 80 + rng() * 160;
    const x = ctx.ext.cx + Math.cos(a) * r;
    const z = ctx.ext.cz + Math.sin(a) * r;
    const rad = 40 + rng() * 55;
    const h = 50 + rng() * 90;
    for (let k = 0; k < 3; k++) {
      const rr = rad * (1 - k * 0.22);
      batch.cyl(x, (h / 3) * (k + 0.5), z, rr, h / 3, 7, strata[k], strata[k]);
    }
    prop(ctx, x, z, rad, 'mesa');
  }

  // 近处矮台地，形成峡谷"两壁"
  for (let i = 0; i < 14; i++) {
    const s = (i + 0.5) / 14 * track.length;
    const p = track.at(s);
    const side = i % 2 ? 1 : -1;
    const off = track.halfWidth + 34 + rng() * 40;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, off + 90) < track.halfWidth + 16) continue;
    const rad = 12 + rng() * 14;
    const h = 14 + rng() * 26;
    for (let k = 0; k < 2; k++) {
      batch.cyl(x, (h / 2) * (k + 0.5), z, rad * (1 - k * 0.18), h / 2, 6, strata[k], strata[k + 1]);
    }
    prop(ctx, x, z, rad, 'butte');
  }

  const rock = instancer(ctx, rockGeometry(pal), LIT_MAT());
  placeAlong(ctx, { step: 30, offMin: track.halfWidth + 12, offMax: track.halfWidth + 70, radius: 2.6, max: 190 }, (x, z) => {
    rock.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.6 + ctx.rng() * 1.5, 0.6 + ctx.rng() * 1.3, 0.6 + ctx.rng() * 1.3, '#ffffff');
    prop(ctx, x, z, 2.6, 'rock');
  });

  const bush = instancer(ctx, bushGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 40, offMin: track.halfWidth + 10, offMax: track.halfWidth + 46, radius: 1.6, max: 140 }, (x, z) => {
    bush.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.5 + ctx.rng() * 0.4, 0.4 + ctx.rng() * 0.3, 0.5 + ctx.rng() * 0.4, '#e0d0b0');
    prop(ctx, x, z, 1.6, 'bush');
  });

  mountainRing(ctx, { segments: 72, hMin: 45, hMax: 130, baseColor: pal.rockDark, midColor: pal.rock, topColor: pal.rockLight });
}

// ---------------- 主题：体育场 ----------------

function buildStadium(ctx) {
  const { pal, batch, rng, track } = ctx;
  const { cx, cz, radius } = ctx.ext;
  const R = radius + 24;
  const seg = 72;
  const tiers = 9;
  const rise = 2.6;
  const depth = 2.2;
  const roofY = 3 + tiers * rise + 3;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const mx = cx + Math.cos(am) * (R + tiers * depth * 0.5);
    const mz = cz + Math.sin(am) * (R + tiers * depth * 0.5);
    const yaw = -am;
    const arc = ((Math.PI * 2) / seg) * R;
    for (let t = 0; t < tiers; t++) {
      const h = 3 + t * rise;
      const off = t * depth;
      batch.box(
        cx + Math.cos(am) * (R + off),
        h / 2,
        cz + Math.sin(am) * (R + off),
        arc * 1.03, h, depth, yaw + Math.PI / 2,
        i % 9 < 3 ? pal.seatB : i % 9 < 6 ? pal.seatC : pal.seatA
      );
    }
    // 雨棚：环向一圈悬挑板，让看台从赛道看过去有"体育场"的轮廓
    const rIn = R - 7;
    const rOut = R + tiers * depth + 3;
    const P = (a, r, y) => ({ x: cx + Math.cos(a) * r, y, z: cz + Math.sin(a) * r });
    batch.quad(P(a0, rIn, roofY), P(a1, rIn, roofY), P(a1, rOut, roofY + 2.6), P(a0, rOut, roofY + 2.6), pal.structureDark);
    batch.quad(P(a0, rIn, roofY), P(a0, rIn, roofY - 1.4), P(a1, rIn, roofY - 1.4), P(a1, rIn, roofY), pal.structure);

    batch.box(mx, 1.2, mz, arc * 1.03, 2.4, 1.4, yaw + Math.PI / 2, pal.concrete);
    prop(ctx, mx, mz, 10, 'tier');
    if (i % 12 === 0) {
      const lx = cx + Math.cos(am) * (R + 44);
      const lz = cz + Math.sin(am) * (R + 44);
      batch.box(lx, 18, lz, 2.4, 36, 2.4, 0, pal.structureDark);
      batch.box(lx, 36.8, lz, 7.5, 1.6, 4, 0, '#fff4cf');
      prop(ctx, lx, lz, 4, 'floodlight');
    }
  }

  // 内场草皮色块（有些赛道内场是水泥，这里给一块草绿）
  const infield = track.halfWidth + 16;
  const b = track.bounds;
  if (b.maxX - b.minX > infield * 4 && b.maxZ - b.minZ > infield * 4) {
    batch.quad(
      { x: cx - 30, y: 0.02, z: cz - 30 },
      { x: cx + 30, y: 0.02, z: cz - 30 },
      { x: cx + 30, y: 0.02, z: cz + 30 },
      { x: cx - 30, y: 0.02, z: cz + 30 },
      '#3f5c3a'
    );
  }

  const tree = instancer(ctx, broadleafGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 40, offMin: track.halfWidth + 20, offMax: track.halfWidth + 48, radius: 2.4, max: 90 }, (x, z) => {
    tree.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.8 + ctx.rng() * 0.4, 0.8 + ctx.rng() * 0.3, 0.8 + ctx.rng() * 0.4, '#ffffff');
    prop(ctx, x, z, 2.4, 'tree');
  });
  void rng;
}

// ---------------- 主题：山道 / 公园 ----------------

function buildRidge(ctx) {
  const { pal, batch, rng } = ctx;
  mountainRing(ctx, { segments: 84, hMin: 45, hMax: 185 });
  const pine = instancer(ctx, coniferGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 12, offMin: ctx.track.halfWidth + 11, offMax: ctx.track.halfWidth + 120, radius: 2.2, max: 420 }, (x, z) => {
    const s = 0.8 + ctx.rng() * 0.7;
    pine.add(x, 0, z, ctx.rng() * Math.PI * 2, s, s, s, '#ffffff');
    prop(ctx, x, z, 2.2, 'pine');
  });

  const rock = instancer(ctx, rockGeometry(pal), LIT_MAT());
  placeAlong(ctx, { step: 46, offMin: ctx.track.halfWidth + 24, offMax: ctx.track.halfWidth + 120, radius: 3, max: 150 }, (x, z) => {
    rock.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.7 + ctx.rng() * 1.5, 0.6 + ctx.rng() * 1.3, 0.7 + ctx.rng() * 1.4, '#ffffff');
    prop(ctx, x, z, 3, 'rock');
  });

  // 山道护栏外的杂草与灌木
  const bush = instancer(ctx, bushGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 22, offMin: ctx.track.halfWidth + 8, offMax: ctx.track.halfWidth + 40, radius: 1.6, max: 220 }, (x, z) => {
    bush.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.5 + ctx.rng() * 0.5, 0.4 + ctx.rng() * 0.4, 0.5 + ctx.rng() * 0.5, '#ffffff');
    prop(ctx, x, z, 1.6, 'bush');
  });

  for (let i = 0; i < 6; i++) {
    const s = (i + 0.5) / 6 * ctx.track.length;
    const p = ctx.track.at(s);
    const side = i % 2 ? 1 : -1;
    const off = ctx.track.halfWidth + 44 + rng() * 30;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, off + 80) < ctx.track.halfWidth + 16) continue;
    batch.gable(x, 3, z, 10, 6, 7, -p.heading + rng(), '#8a6a45', '#5f452c');
    prop(ctx, x, z, 7, 'hut');
  }
}

function buildPark(ctx) {
  const { pal, batch, rng, track } = ctx;
  const tree = instancer(ctx, broadleafGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 20, offMin: track.halfWidth + 11, offMax: track.halfWidth + 110, radius: 2.6, max: 260 }, (x, z) => {
    const s = 0.8 + ctx.rng() * 0.6;
    tree.add(x, 0, z, ctx.rng() * Math.PI * 2, s, s * (0.9 + ctx.rng() * 0.3), s, '#ffffff');
    prop(ctx, x, z, 2.6, 'tree');
  });

  const bush = instancer(ctx, bushGeometry(pal), LIT_MAT({ sway: true }));
  placeAlong(ctx, { step: 16, offMin: track.halfWidth + 7, offMax: track.halfWidth + 34, radius: 1.6, max: 200 }, (x, z) => {
    bush.add(x, 0, z, ctx.rng() * Math.PI * 2, 0.5 + ctx.rng() * 0.5, 0.4 + ctx.rng() * 0.4, 0.5 + ctx.rng() * 0.5, '#ffffff');
    prop(ctx, x, z, 1.6, 'bush');
  });

  // 小卖部 / 凉亭
  for (let i = 0; i < 8; i++) {
    const s = (i + 0.5) / 8 * track.length;
    const p = track.at(s);
    const side = i % 2 ? 1 : -1;
    const off = track.halfWidth + 36 + rng() * 26;
    const x = p.x - p.tz * side * off;
    const z = p.z + p.tx * side * off;
    if (roadDist(ctx.index, x, z, off + 70) < track.halfWidth + 14) continue;
    const yaw = -p.heading + rng() * 0.6;
    batch.box(x, 2.6, z, 9, 5.2, 7, yaw, pal.structure);
    batch.quad(
      { x: x - 5.4, y: 5.6, z: z - 4.2 },
      { x: x + 5.4, y: 5.6, z: z - 4.2 },
      { x: x + 5.4, y: 5.6, z: z + 4.2 },
      { x: x - 5.4, y: 5.6, z: z + 4.2 },
      pal.accent
    );
    prop(ctx, x, z, 6, 'kiosk');
  }

  citySkyline(ctx, 30);
}

// ---------------- 出口 ----------------

const BUILDERS = {
  shanghai: buildShanghai,
  alpine: buildAlpine,
  desert: buildDesert,
  harbor: buildHarbor,
  canyon: buildCanyon,
  stadium: buildStadium,
  ridge: buildRidge,
  park: buildPark,
};

function countDrawCalls(root) {
  let n = 0;
  root.traverse((o) => {
    if (o.isMesh && o.visible) n++;
  });
  return n;
}

export function buildScenery(track, key) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const ctx = makeCtx(track);
  const theme = key && BUILDERS[key] ? key : ctx.theme;
  ctx.theme = theme;
  // 风格调色板优先，保证景物/天穹与赛道路缘、雾色同源
  ctx.pal = (track && track.palette) || themePalette(theme);
  const group = new THREE.Group();
  group.name = 'scenery';

  try {
    BUILDERS[theme](ctx);
  } catch (e) {
    ctx.errors++;
    if (typeof console !== 'undefined') console.warn('[scenery] ' + theme + ' 构建失败', e);
  }

  // 自由搭配的远景地标：独立放在场景外围，不参与净距/道具审计
  const look = track && track.look;
  if (look && look.landmark) {
    const lm = buildLandmark(look.landmark, {
      pal: ctx.pal,
      cx: ctx.ext.cx,
      cz: ctx.ext.cz,
      radius: ctx.ext.radius,
      seed: ctx.seed,
    });
    if (lm) group.add(lm);
  }

  const statics = ctx.batch.toMesh('scen-static');
  if (statics) group.add(statics);
  const bright = ctx.bright.toMesh('scen-bright', false);
  if (bright) group.add(bright);
  for (let i = 0; i < ctx.inst.length; i++) {
    const mesh = ctx.inst[i].toMesh('scen-inst-' + i);
    if (mesh) group.add(mesh);
  }
  const airMesh = ctx.airBatch.toMesh('scen-air');
  if (airMesh) ctx.air.add(airMesh);
  group.add(ctx.air);

  // 天穹放在最后加：它不参与净距/道具审计，只是一个跟随相机的背景层
  const sky = buildSky(ctx.pal, track.skyParams);
  group.add(sky);

  let tris = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const pos = g && g.getAttribute && g.getAttribute('position');
    if (!pos) return;
    const n = g.index ? g.index.count / 3 : pos.count / 3;
    tris += Math.round(n * (o.isInstancedMesh ? o.count : 1));
  });
  const drawCalls = countDrawCalls(group);
  const drawCalls2D = countDrawCalls(group) - countDrawCalls(ctx.air);

  return {
    theme,
    group,
    air: ctx.air,
    sky,
    tick(t) {
      SWAY.uTime.value = t;
      const clouds = sky.getObjectByName('sky-clouds');
      if (clouds) clouds.rotation.y = t * 0.006;
    },
    palette: ctx.pal,
    props: ctx.props,
    stats: {
      theme,
      seed: ctx.seed,
      drawCalls,
      drawCalls2D,
      triangles: tris,
      meshes: drawCalls,
      instanced: ctx.inst.length,
      buildMs: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 100) / 100,
      nan: ctx.nan + ctx.batch.nonFinite + ctx.bright.nonFinite + ctx.airBatch.nonFinite,
      errors: ctx.errors,
    },
  };
}
