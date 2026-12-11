import * as THREE from 'three';
import { resolveTheme, themePalette, themeGroundTexture, sceneExtent, buildScenery, applyThemeEnvironment, setStyleResolver } from './scenery.js?v=49';
import { styleForTrack, styleById, skyParamsFor } from './styles.js?v=49';

// 把风格库接入 resolveTheme：style 存在时优先返回其 biome（stage 8 优先级）
setStyleResolver((id) => {
  const st = styleById(id);
  return st ? st.biome : null;
});

/**
 * 赛道定义：控制点构成闭合样条，运行时生成路面 / 路肩 / 围墙 / 检查点。
 * points 为 [x, z] 世界坐标（米），顺序决定行驶方向。
 */
export const TRACK_DEFS = [
  {
    id: 'shanghai-loop',
    name: '上海国际赛车场 · 环道',
    subtitle: '高速长直道与大半径复合弯',
    difficulty: 2,
    width: 20,
    laps: 2,
    scale: 0.78,
    smooth: 9000,
    gateFractions: [0.25, 0.5, 0.75],
    baseWidth: 26, // 基准宽度：难度以它为基准缩放
        vertical: {
      keys: [[0, 0], [0.08, 0], [0.18, 6], [0.30, 6], [0.38, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.19, to: 0.29 },
        { type: 'tunnel', from: 0.55, to: 0.64 },
      ],
    },
    points: [
      [-300, 150], [-120, 168], [80, 160], [232, 140], [320, 96],
      [356, 22], [332, -62], [266, -108],
      [186, -102], [132, -56], [74, -96], [12, -152],
      [-72, -168], [-152, -150], [-216, -112], [-252, -46],
      [-246, 36], [-272, 106],
    ],
  },
  {
    id: 'shanghai-twisty',
    name: '上海国际赛车场 · 曲径',
    subtitle: '连续 S 弯，节奏与走线考验',
    difficulty: 3,
    width: 20,
    laps: 2,
    scale: 0.8,
    smooth: 8000,
    gateFractions: [0.24, 0.5, 0.76],
    baseWidth: 26, // 基准宽度：难度以它为基准缩放
        vertical: {
      keys: [[0, 0], [0.06, 0], [0.14, 5], [0.24, 5], [0.31, 0], [0.52, 2.5], [0.60, 2.5], [0.66, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.14, to: 0.24 },
        { type: 'tunnel', from: 0.66, to: 0.74 },
      ],
    },
    points: [
      [-200, 118], [-92, 142], [8, 120], [92, 142], [172, 112],
      [216, 50], [192, -10], [132, -22], [96, -72], [136, -126],
      [60, -162], [-22, -150], [-56, -96], [-112, -70], [-162, -106],
      [-218, -76], [-232, -10], [-216, 62],
    ],
  },
  {
    id: 'indy-inner',
    name: '印第安那波利斯 · 新内环道',
    subtitle: '椭圆内场技术路段，刹车点密集',
    difficulty: 3,
    width: 20,
    laps: 2,
    scale: 0.8,
    smooth: 4000,
    gateFractions: [0.26, 0.5, 0.74],
    baseWidth: 26, // 基准宽度：难度以它为基准缩放
        vertical: {
      keys: [[0, 0], [0.10, 0], [0.20, 4], [0.32, 4], [0.42, 0], [1, 0]],
      features: [{ type: 'bridge', from: 0.20, to: 0.32 }],
    },
    points: [
      [-262, 112], [-60, 132], [140, 136], [256, 112], [306, 56],
      [302, -14], [246, -56], [166, -60], [96, -36], [46, -62],
      [10, -112], [-46, -136], [-112, -116], [-156, -72], [-196, -112],
      [-256, -90], [-286, -30], [-282, 42],
    ],
  },
  // ---------- 以下 6 条为手绘新增：弯型配方 → 折线积分 → 等弧长重采样到 18 点 ----------
  {
    id: 'alpine-ridge', name: '阿尔卑斯 · 山脊', subtitle: '长直道接双 90° 弯，山脊段连续起伏',
    difficulty: 1, baseWidth: 24, width: 24, laps: 2, scale: 0.8, smooth: 11000,
    gateFractions: [0.25, 0.52, 0.78],
        vertical: {
      keys: [[0, 0], [0.07, 0], [0.22, 11], [0.40, 11], [0.50, 3], [0.58, 3], [0.64, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.30, to: 0.40 },
        { type: 'tunnel', from: 0.48, to: 0.56 },
        { type: 'tunnel', from: 0.68, to: 0.76 },
      ],
    },
    points: [[653, 0], [619, 176], [469, 275], [290, 313], [107, 324], [-76, 325], [-259, 317],
      [-437, 277], [-576, 162], [-619, -13], [-608, -194], [-467, -301], [-286, -325], [-102, -322],
      [81, -316], [263, -297], [441, -257], [600, -170]],
  },
  {
    id: 'harbor-dock', name: '港湾 · 码头', subtitle: '矩形街段，直角弯连发，容错率低',
    difficulty: 2, baseWidth: 20, width: 20, laps: 2, scale: 0.8, smooth: 7000,
    gateFractions: [0.24, 0.5, 0.76],
        vertical: {
      keys: [[0, 0], [0.09, 0], [0.20, 8], [0.36, 8], [0.46, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.20, to: 0.36 },
        { type: 'tunnel', from: 0.62, to: 0.70 },
      ],
    },
    points: [[438, 0], [438, 144], [378, 269], [242, 309], [98, 314], [-46, 314], [-189, 311],
      [-330, 284], [-417, 178], [-422, 34], [-418, -109], [-358, -235], [-223, -280], [-79, -286],
      [64, -286], [208, -284], [348, -255], [430, -143]],
  },
  {
    id: 'desert-oval', name: '沙漠 · 高速环', subtitle: '两条长直道加大半径回头弯，纯粹拼极速',
    difficulty: 1, baseWidth: 30, width: 30, laps: 2, scale: 0.8, smooth: 12000,
    gateFractions: [0.26, 0.5, 0.74],
        vertical: {
      keys: [[0, 0], [0.12, 0], [0.26, 5], [0.44, 5], [0.54, 0], [1, 0]],
      features: [{ type: 'bridge', from: 0.26, to: 0.40 }],
    },
    points: [[880, 0], [774, 185], [562, 260], [338, 290], [113, 299], [-113, 299], [-338, 290],
      [-562, 260], [-774, 185], [-880, 0], [-774, -185], [-562, -260], [-338, -290], [-113, -299],
      [113, -299], [338, -290], [562, -260], [774, -185]],
  },
  {
    id: 'canyon-s', name: '峡谷 · S 链', subtitle: '五连 S 弯，节奏与方向切换的连续考验',
    difficulty: 3, baseWidth: 18, width: 18, laps: 2, scale: 0.8, smooth: 5000,
    gateFractions: [0.23, 0.5, 0.77],
        vertical: {
      keys: [[0, 0], [0.08, 0], [0.18, 9], [0.30, 9], [0.38, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.19, to: 0.29 },
        { type: 'tunnel', from: 0.60, to: 0.68 },
      ],
    },
    points: [[527, 0], [554, 161], [415, 234], [261, 290], [100, 318], [-65, 318], [-228, 296],
      [-379, 231], [-533, 180], [-530, 22], [-480, -133], [-427, -281], [-265, -291], [-101, -275],
      [64, -273], [229, -283], [393, -283], [465, -150]],
  },
  {
    id: 'stadium-inner', name: '体育场 · 内场', subtitle: '最短赛道，发夹弯与直角弯密集，几乎没有喘息',
    difficulty: 4, baseWidth: 16, width: 16, laps: 3, scale: 0.8, smooth: 3500,
    gateFractions: [0.22, 0.5, 0.78],
        vertical: {
      keys: [[0, 0], [0.10, 0], [0.24, 4], [0.36, 4], [0.46, 0], [1, 0]],
      features: [{ type: 'bridge', from: 0.24, to: 0.36 }],
    },
    points: [[339, 0], [338, 113], [285, 205], [174, 223], [61, 224], [-52, 224], [-165, 221],
      [-276, 202], [-336, 113], [-339, 0], [-338, -113], [-285, -205], [-174, -223], [-61, -224],
      [52, -224], [165, -221], [276, -202], [336, -113]],
  },
  {
    id: 'ridge-tech', name: '山道 · 技术段', subtitle: '连续中速弯接一个发夹，走线比马力更重要',
    difficulty: 3, baseWidth: 20, width: 20, laps: 2, scale: 0.8, smooth: 4000,
    gateFractions: [0.25, 0.51, 0.77],
        vertical: {
      keys: [[0, 0], [0.06, 0], [0.20, 12], [0.36, 12], [0.46, 4], [0.54, 4], [0.60, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.26, to: 0.36 },
        { type: 'tunnel', from: 0.44, to: 0.52 },
        { type: 'tunnel', from: 0.64, to: 0.72 },
      ],
    },
    points: [[584, 0], [568, 171], [438, 279], [271, 321], [98, 331], [-75, 331], [-248, 323],
      [-419, 294], [-561, 203], [-568, 33], [-526, -132], [-420, -269], [-273, -355], [-101, -368],
      [72, -365], [243, -342], [398, -266], [536, -163]],
  },
  // ---------- 第 10 条：立体交叉。8 字布局在中心真实上跨一次，配穿山隧道 ----------
  {
    id: 'interchange-loop', name: '立体交叉 · 高架环', subtitle: '8 字布局自带一次上跨，穿山隧道接长坡',
    difficulty: 3, baseWidth: 24, width: 24, laps: 2, scale: 1, smooth: 2600,
    theme: 'shanghai', noHairpins: true,
    // 起跑线放在两处交叉的中间（绝对比例的 0.5），否则跟车相机（7.6m）会正好卡进桥面板
    startFrac: 0.5,
    gateFractions: [0.25, 0.5, 0.75],
    vertical: {
      // 8 字在绝对里程 0.246 / 0.75 处自交；以起跑线为 0 后变成 0.746 / 0.25。
      // 抬升 0.18~0.32 这一段（覆盖 0.25 处的交叉），0.746 处保持地面，形成真正的上跨。
      keys: [[0, 0], [0.10, 0], [0.18, 11], [0.32, 11], [0.42, 0], [1, 0]],
      features: [
        { type: 'bridge', from: 0.18, to: 0.32 },
        { type: 'tunnel', from: 0.55, to: 0.63 },
      ],
    },
    // 伯努利双纽线等弧长采样 18 点：原点自交，两条腿夹角约 90°
    points: [
      [610, 0], [523, 134], [366, 173], [206, 136], [65, 51],
      [-65, -51], [-206, -136], [-366, -173], [-523, -134], [-610, 0],
      [-523, 134], [-366, 173], [-206, 136], [-65, 51], [65, -51],
      [206, -136], [366, -173], [523, -134],
    ],
  },
];

// ---------- 常驻追加赛道（15 条）----------
// 确定性程序化生成：同一份种子每次得到同样的布局，和手写赛道一样常驻可选。
// 用极坐标谐波生成闭合环线，r 始终为正，天然不会自交。
function permRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM_TRACKS = [
  ['东京湾 · 临海环线', '港口长直道，末段连续发夹', 'harbor', 2, 24, 2, 7200, 0.86],
  ['阿尔卑斯 · 雪脊环道', '高地起伏，快速左右组合弯', 'alpine', 3, 20, 2, 5200, 0.95],
  ['撒哈拉 · 沙海长环', '超长直道与高速弯，尾速决胜', 'desert', 2, 28, 2, 9500, 1.15],
  ['鹿特丹 · 码头回廊', '直角弯密集，刹车点考验', 'harbor', 3, 19, 2, 3800, 0.80],
  ['科罗拉多 · 峡谷回旋', '连续中速弯，节奏感强', 'canyon', 3, 21, 2, 4600, 0.90],
  ['银石 · 体育场外环', '高速流畅，适合抓地跑法', 'stadium', 2, 26, 2, 8000, 1.00],
  ['富士 · 山脊之巅', '起伏落差大，视野受限', 'ridge', 4, 18, 2, 3400, 0.75],
  ['中央公园 · 林荫环线', '平缓弯道，新手友好', 'park', 1, 28, 2, 10000, 1.05],
  ['摩纳哥 · 老城窄巷', '极窄赛道，撞墙即失误', 'harbor', 4, 16, 3, 3000, 0.70],
  ['蒙扎 · 极速圣殿', '三条长直道，尾速决胜', 'stadium', 2, 26, 2, 11000, 1.20],
  ['新加坡 · 夜间街道', '连续 90 度弯，容错极低', 'canyon', 4, 18, 2, 3600, 0.82],
  ['斯帕 · 森林大环', '大起伏与长弯，抓地力关键', 'alpine', 4, 20, 3, 4200, 1.10],
  ['迪拜 · 沙漠新城', '宽直道与快速 S 弯', 'desert', 2, 27, 2, 8800, 1.18],
  ['因特拉肯 · 湖畔环道', '中速流畅，适合漂移', 'park', 3, 22, 2, 6000, 0.92],
  ['富士见 · 高山发夹', '低速发夹连发，油门控制', 'ridge', 4, 18, 2, 3200, 0.86],
];

for (let i = 0; i < PERM_TRACKS.length; i++) {
  const [name, subtitle, theme, difficulty, baseWidth, laps, smooth, aspect] = PERM_TRACKS[i];
  const rand = permRandom(9001 + i * 733);
  const n = 14 + (i % 5) * 2;
  const baseR = 190 + rand() * 100;
  const h3 = 0.10 + rand() * 0.14;
  const h5 = 0.05 + rand() * 0.09;
  const h2 = 0.06 + rand() * 0.10;
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const points = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const r = baseR * (1 + h3 * Math.sin(3 * a + p1) + h5 * Math.sin(5 * a + p2) + h2 * Math.sin(2 * a + p3));
    points.push([Math.round(Math.cos(a) * r * aspect), Math.round(Math.sin(a) * r)]);
  }
  TRACK_DEFS.push({
    id: 'perm-' + (i + 1),
    name,
    subtitle,
    difficulty,
    baseWidth,
    width: baseWidth,
    laps,
    scale: 0.8,
    smooth,
    theme,
    gateFractions: [0.25, 0.5, 0.75],
    points,
  });
}

function makeCurve(points, closed = true) {
  return new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    closed,
    'centripetal',
    0.5
  );
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 最大纵坡：10%（约 5.7°）。任何手写高度关键帧都会被坡度限制器压到这个值以内。 */
const MAX_GRADE = 0.1;

/**
 * 由「圈内比例 → 高度」关键帧生成逐采样点高度。
 *
 * 关键帧之间用 smoothstep 过渡（起终点斜率为 0，不会出现折角）；
 * 之后跑一遍双向坡度限制（把相邻高差夹到 MAX_GRADE*step 以内），
 * 这样写配置时不用手算坡长：超标的坡会被自动拉长/削平。
 *
 * @returns {{ys: Float32Array, slopes: Float32Array, yMax: number}}
 */
function buildElevation(count, step, length, startS, vertical, closed) {
  const ys = new Float32Array(count);
  const slopes = new Float32Array(count);
  const keysIn = vertical && Array.isArray(vertical.keys) ? vertical.keys : null;
  if (!keysIn || keysIn.length < 2) return { ys, slopes, yMax: 0 };

  const keys = keysIn
    .map(([f, y]) => [clamp01(f), Math.max(0, y)])
    .sort((a, b) => a[0] - b[0]);
  if (keys[0][0] > 1e-6) keys.unshift([0, keys[0][1]]);
  if (keys[keys.length - 1][0] < 1 - 1e-6) keys.push([1, keys[keys.length - 1][1]]);

  for (let i = 0; i < count; i++) {
    let u = i * step - startS;
    // 非闭环赛道的起跑线不在 0 处的情况不存在（startS 恒为 0），这里统一夹取即可
    u = closed ? ((u % length) + length) % length : Math.max(0, Math.min(length, u));
    const f = u / length;
    let a = keys[0];
    let b = keys[keys.length - 1];
    for (let k = 0; k < keys.length - 1; k++) {
      if (f >= keys[k][0] && f <= keys[k + 1][0]) { a = keys[k]; b = keys[k + 1]; break; }
    }
    const span = b[0] - a[0] || 1;
    const t = clamp01((f - a[0]) / span);
    ys[i] = a[1] + (b[1] - a[1]) * (t * t * (3 - 2 * t));
  }

  const maxDy = MAX_GRADE * step;
  const lim = closed ? count : count - 1;
  for (let it = 0; it < 200; it++) {
    let changed = 0;
    for (let i = 0; i < lim; i++) {
      const j = (i + 1) % count;
      const d = ys[j] - ys[i];
      if (d > maxDy) {
        const e = (d - maxDy) * 0.5;
        ys[j] -= e; ys[i] += e; changed += e;
      } else if (d < -maxDy) {
        const e = (-d - maxDy) * 0.5;
        ys[j] += e; ys[i] -= e; changed += e;
      }
    }
    if (changed < 1e-4) break;
  }

  let yMax = 0;
  for (let i = 0; i < count; i++) {
    if (ys[i] < 0) ys[i] = 0;
    if (ys[i] > yMax) yMax = ys[i];
  }
  for (let i = 0; i < count; i++) {
    const a = closed ? (i - 1 + count) % count : Math.max(0, i - 1);
    const b = closed ? (i + 1) % count : Math.min(count - 1, i + 1);
    const span = Math.abs(b - a) * step || 2 * step;
    slopes[i] = (ys[b] - ys[a]) / span;
  }
  return { ys, slopes, yMax };
}

/**
 * 由控制点生成等距路径。
 * 平滑迭代次数按采样步长换算，保证不同精度下磨圆效果一致。
 */
// 路径结果缓存：同一条赛道在「重开 / 切难度 / 反复进入选赛道页」时会被重复生成，
// 命中缓存即可跳过整轮平滑。key 覆盖全部影响结果的入参。
const PATH_CACHE = new Map();
const PATH_CACHE_MAX = 48;
function pathCacheKey(points, scale, smooth, step, closed) {
  let k = `${scale}|${smooth}|${step}|${closed ? 1 : 0}|`;
  for (let i = 0; i < points.length; i++) k += points[i][0] + ',' + points[i][1] + ';';
  return k;
}
function pathCacheGet(key) {
  const hit = PATH_CACHE.get(key);
  if (!hit) return null;
  PATH_CACHE.delete(key);
  PATH_CACHE.set(key, hit); // LRU 触碰
  return hit;
}
function pathCacheSet(key, val) {
  PATH_CACHE.set(key, val);
  while (PATH_CACHE.size > PATH_CACHE_MAX) {
    PATH_CACHE.delete(PATH_CACHE.keys().next().value);
  }
}

function generatePath(points, { scale = 1, smooth = 0, step = 0.6, closed = true } = {}) {
  const cacheKey = pathCacheKey(points, scale, smooth, step, closed);
  const cached = pathCacheGet(cacheKey);
  if (cached) {
    // 返回新的点对象，避免调用方修改污染缓存
    const pts = cached.pts.map((p) => ({ x: p.x, z: p.z }));
    return { pts, count: cached.count, length: cached.length, step: cached.step, bounds: { ...cached.bounds } };
  }

  const curve = makeCurve(points.map(([x, z]) => [x * scale, z * scale]), closed);
  const rawLength = curve.getLength();
  const sampleCount = Math.max(48, Math.round(rawLength / step));
  const spaced = curve.getSpacedPoints(sampleCount);
  const n = closed ? sampleCount : sampleCount + 1;
  let pts = spaced.slice(0, n).map((p) => ({ x: p.x, z: p.z }));

  if (smooth > 0) {
    const iters = Math.max(1, Math.round(smooth * Math.pow(0.6 / step, 2)));
    // 原始实现对每条赛道做 iters 次全量拉普拉斯（9000~12000 次），每轮都 `new Array(n)`
    // 并新建 n 个 {x,z} —— 单条赛道即千万级对象分配/属性访问，是首屏与切赛道卡顿的主因。
    // 迭代次数与运算顺序保持不变（赛道形状逐位一致），仅把内层改为
    // 预计算邻接索引 + Float64Array 原地双缓冲，消除全部中间对象。
    const ia = new Int32Array(n);
    const ib = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      ia[i] = closed ? (i - 1 + n) % n : Math.max(0, i - 1);
      ib[i] = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    }
    let xs = new Float64Array(n);
    let zs = new Float64Array(n);
    let xo = new Float64Array(n);
    let zo = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = pts[i].x;
      zs[i] = pts[i].z;
    }
    for (let iter = 0; iter < iters; iter++) {
      for (let i = 0; i < n; i++) {
        const a = ia[i];
        const b = ib[i];
        xo[i] = xs[i] * 0.5 + (xs[a] + xs[b]) * 0.25;
        zo[i] = zs[i] * 0.5 + (zs[a] + zs[b]) * 0.25;
      }
      let t = xs; xs = xo; xo = t;
      t = zs; zs = zo; zo = t;
    }
    for (let i = 0; i < n; i++) {
      pts[i].x = xs[i];
      pts[i].z = zs[i];
    }
  }

  let total = 0;
  const segLen = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const j = closed ? (i + 1) % n : i + 1;
    if (j >= n) continue;
    segLen[i] = Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z);
    total += segLen[i];
  }
  const length = total;

  const resampled = [];
  if (closed) {
    const targetStep = total / n;
    let seg = 0;
    let acc = 0;
    for (let k = 0; k < n; k++) {
      const target = k * targetStep;
      let guard = 0;
      while (acc + segLen[seg] < target && guard++ < n * 2) {
        acc += segLen[seg];
        seg = (seg + 1) % n;
      }
      const t = segLen[seg] > 1e-9 ? (target - acc) / segLen[seg] : 0;
      const a = pts[seg];
      const b = pts[(seg + 1) % n];
      resampled.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  } else {
    const targetStep = total / Math.max(1, n - 1);
    let seg = 0;
    let acc = 0;
    for (let k = 0; k < n; k++) {
      const target = k * targetStep;
      while (seg < n - 2 && acc + segLen[seg] < target) {
        acc += segLen[seg];
        seg++;
      }
      const t = segLen[seg] > 1e-9 ? Math.min(1, (target - acc) / segLen[seg]) : 0;
      const a = pts[seg];
      const b = pts[Math.min(n - 1, seg + 1)];
      resampled.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  pts = resampled;

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }

  const result = {
    pts,
    count: n,
    length,
    step: length / n,
    bounds: { minX, maxX, minZ, maxZ },
  };
  pathCacheSet(cacheKey, { pts, count: n, length, step: result.step, bounds: result.bounds });
  return result;
}

export function measureTrack(def) {
  const path = generatePath(def.points, {
    scale: def.scale || 1,
    smooth: def.smooth || 0,
    step: 1.5,
  });
  return { length: path.length, ...path.bounds };
}

// ---------------- 难度改造 ----------------
// 难度不再用绝对宽度覆盖（那会让 9 条赛道在同一难度下一样宽、失去个性），
// 改为以每条赛道自己的 baseWidth 为基准缩放：宽赛道依然宽，窄赛道依然窄。
// 难度改造：1~4 档沿用原表，5~7 档继续收窄、加发夹、减小平滑
const WIDTH_SCALE = [1.2, 1.0, 0.88, 0.78, 0.7, 0.64, 0.58];
const DIFF_BUMPS = [0, 1, 2, 3, 4, 5, 6];
const DIFF_SMOOTH = [1, 0.55, 0.28, 0.14, 0.1, 0.075, 0.055];

function pointSegDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function clearanceAt(px, pz, pts, skip) {
  let min = Infinity;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    if (skip.has(i)) continue;
    const j = (i + 1) % n;
    min = Math.min(min, pointSegDist(px, pz, pts[i][0], pts[i][1], pts[j][0], pts[j][1]));
  }
  return min;
}

/** 在长直道上插入 U 形发夹弯（凸出赛道外侧，避免与其他路段重叠） */
function addHairpins(points, count, halfWidth) {
  const n = points.length;
  if (count <= 0 || n < 6) return points;

  const segs = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    segs.push({ i, len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
  }
  const cand = segs
    .filter((s) => s.len >= 80 && s.i !== 0 && s.i !== n - 1)
    .sort((a, b) => b.len - a.len);

  const picks = [];
  for (const s of cand) {
    if (picks.length >= count) break;
    const tooClose = picks.some((p) => Math.min(Math.abs(p.i - s.i), n - Math.abs(p.i - s.i)) < 2);
    if (!tooClose) picks.push(s);
  }
  if (!picks.length) return points;

  const bump = new Set(picks.map((p) => p.i));
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(points[i]);
    if (!bump.has(i)) continue;

    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const L = Math.hypot(dx, dz) || 1;
    const tx = dx / L;
    const tz = dz / L;
    const nx = -tz;
    const nz = tx;
    const depth = Math.min(58, L * 0.5);
    const skip = new Set([(i - 1 + n) % n, i, (i + 1) % n]);

    let best = null;
    for (const side of [1, -1]) {
      const p1 = [a[0] + tx * L * 0.4 + nx * side * depth, a[1] + tz * L * 0.4 + nz * side * depth];
      const p2 = [a[0] + tx * L * 0.6 + nx * side * depth, a[1] + tz * L * 0.6 + nz * side * depth];
      const score = Math.min(
        clearanceAt(p1[0], p1[1], points, skip),
        clearanceAt(p2[0], p2[1], points, skip)
      );
      if (!best || score > best.score) best = { score, p1, p2 };
    }
    if (best && best.score > halfWidth + 8) {
      out.push(
        [Math.round(best.p1[0] * 10) / 10, Math.round(best.p1[1] * 10) / 10],
        [Math.round(best.p2[0] * 10) / 10, Math.round(best.p2[1] * 10) / 10]
      );
    }
  }
  return out;
}

/**
 * 按难度改造赛道：越难越窄、弯角更急（更少平滑）、长直道插入发夹弯。
 * 返回新的 def，不修改原对象。
 */
export function hardenDef(def, difficulty) {
  const diff = Math.max(1, Math.min(7, Math.round(Number(difficulty) || def.difficulty || 2)));
  const width = Math.max(14, Math.min(34, Math.round((def.baseWidth || def.width || 20) * WIDTH_SCALE[diff - 1])));
  const closed = def.closed !== false;
  // noHairpins：自身上跨的赛道（8 字）不能被插入发夹，否则交叉拓扑会被打乱
  const bumps = def.noHairpins ? 0 : DIFF_BUMPS[diff - 1];
  const points = closed && bumps > 0 ? addHairpins(def.points, bumps, width / 2) : def.points;
  return {
    ...def,
    difficulty: diff,
    width,
    points,
    smooth: Math.round((def.smooth || 0) * DIFF_SMOOTH[diff - 1]),
  };
}

/** 生成赛道缩略图 SVG */
// 缩略图与量测共用一次路径生成：长度与图形都从同一份 pts 取，
// 避免每张卡片做两次 generatePath（9 条赛道时会明显拖慢选赛道页）。
export function trackSummary(def, w = 150, h = 96) {
  const path = generatePath(def.points, {
    scale: def.scale || 1,
    smooth: def.smooth || 0,
    step: 1.5,
  });
  const { pts, bounds: { minX, maxX, minZ, maxZ } } = path;
  const pad = 9;
  const fit = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
  const ox = (w - (maxX - minX) * fit) / 2;
  const oy = (h - (maxZ - minZ) * fit) / 2;
  // 抽稀到约 220 个点即可保持轮廓，避免 SVG 字符串过长
  const stride = Math.max(1, Math.ceil(pts.length / 220));
  let d = '';
  for (let i = 0; i < pts.length; i += stride) {
    const px = (ox + (pts[i].x - minX) * fit).toFixed(1);
    const py = (oy + (pts[i].z - minZ) * fit).toFixed(1);
    d += (i === 0 ? 'M' : 'L') + px + ',' + py + ' ';
  }
  d += 'Z';
  // 线宽跟着路面宽度走：30m 宽 vs 14m 窄，缩略图上要能一眼看出区别
  // 线宽比例拉开：30m 宽赛道与 14m 窄赛道在缩略图上要能一眼区分，
  // 原来 0.16/0.55 只差 1.9 倍且被 glow 层吃掉，实测几乎看不出区别。
  const width = def.width || 20;
  const inner = Math.max(2.0, width * 0.20);
  const outer = Math.max(7, width * 0.66);
  const svg = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="${d}" fill="none" stroke="rgba(53,224,255,0.18)" stroke-width="${outer.toFixed(1)}" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="#35e0ff" stroke-width="${inner.toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
  return { length: path.length, bounds: path.bounds, svg };
}

export function trackPreview(def, w = 150, h = 96) {
  const path = generatePath(def.points, {
    scale: def.scale || 1,
    smooth: def.smooth || 0,
    step: 2,
  });
  const { pts, bounds: { minX, maxX, minZ, maxZ } } = path;
  const pad = 9;
  const fit = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
  const ox = (w - (maxX - minX) * fit) / 2;
  const oy = (h - (maxZ - minZ) * fit) / 2;
  const d = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(ox + (p.x - minX) * fit).toFixed(1)},${(oy + (p.z - minZ) * fit).toFixed(1)}`)
    .join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="${d}" fill="none" stroke="rgba(53,224,255,0.18)" stroke-width="${Math.max(8, (def.width || 20) * 0.55).toFixed(1)}" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="#35e0ff" stroke-width="${Math.max(2.2, (def.width || 20) * 0.16).toFixed(1)}" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

// 纹理按参数复用：原版每次 new Track 都重新生成 2 张 CanvasTexture 并上传 GPU，
// 反复切赛道等于反复泄漏显存（material.dispose() 不会释放 map）。
const TEX_MEMO = new Map();
function memoTexture(key, make) {
  const hit = TEX_MEMO.get(key);
  if (hit) return hit;
  const tex = make();
  TEX_MEMO.set(key, tex);
  return tex;
}

// 沥青：颗粒 + 车轮磨痕 + 天空反光带。256²，整页一张，随 RepeatWrapping 平铺。
// 所有叠加层都在贴图边缘淡出，避免每 9m 出现一条接缝亮线。
function asphaltTexture(size = 256) {
  return memoTexture(`asphalt|v1|${size}`, () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#414650';
    ctx.fillRect(0, 0, size, size);

    // 颗粒
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * 20;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);

    // 车轮磨痕：u≈0.26 / 0.74 两条竖向暗带，左右淡出
    for (const u of [0.26, 0.74]) {
      const band = ctx.createLinearGradient((u - 0.11) * size, 0, (u + 0.11) * size, 0);
      band.addColorStop(0, 'rgba(0,0,0,0)');
      band.addColorStop(0.5, 'rgba(0,0,0,0.12)');
      band.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = band;
      ctx.fillRect((u - 0.11) * size, 0, 0.22 * size, size);
    }
    // 中央油渍微亮带
    const oil = ctx.createLinearGradient(0.43 * size, 0, 0.57 * size, 0);
    oil.addColorStop(0, 'rgba(150,168,182,0)');
    oil.addColorStop(0.5, 'rgba(150,168,182,0.04)');
    oil.addColorStop(1, 'rgba(150,168,182,0)');
    ctx.fillStyle = oil;
    ctx.fillRect(0.43 * size, 0, 0.14 * size, size);

    // 天空反光带：沿路长方向的两条横向柔光，上下淡出
    for (const [c, a] of [[0.34, 0.06], [0.72, 0.045]]) {
      const g = ctx.createLinearGradient(0, (c - 0.1) * size, 0, (c + 0.1) * size);
      g.addColorStop(0, 'rgba(190,210,225,0)');
      g.addColorStop(0.5, `rgba(190,210,225,${a})`);
      g.addColorStop(1, 'rgba(190,210,225,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, (c - 0.1) * size, size, 0.2 * size);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  });
}

function stripeTexture(a, b, bands = 3, size = 256) {
  return memoTexture(`stripe|${a}|${b}|${bands}|${size}`, () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const h = size / (bands * 2);
  for (let i = 0; i < bands * 2; i++) {
    ctx.fillStyle = i % 2 === 0 ? a : b;
    ctx.fillRect(0, i * h, size, h);
  }
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 9;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
  });
}

export class Track {
  constructor(def) {
    this.def = def;
    this.closed = def.closed !== false;
    this.difficulty = Math.max(1, Math.min(7, Math.round(def.difficulty || 2)));
    this.width = Math.max(14, Math.min(48, def.width || 20));
    this.halfWidth = this.width / 2;
    this.gateFractions = def.gateFractions || [0.25, 0.5, 0.75];

    this._buildPath(def.points);

    // 急弯（单个弯道累计转角 ≥90°，如发夹弯 / 回头弯）→ 赛道整体加宽 40%，增加容错。
    // 必须放在路径生成之后：转角要从真实中心线的曲率积分得到，而不是控制点折角。
    this.wideCorners = this._hasSharpCorner();
    if (this.wideCorners) {
      // 40% 加宽受两道几何约束：
      // 1) 两条腿的间距必须容得下整幅路面（否则边界反解会在两腿间跳变）；
      // 2) 半宽不能超过最小弯道半径（否则边界点越过曲率中心，投影同样会跳）。
      const clear = this._minClearance();
      let maxK = 0;
      for (const p of this.samples) maxK = Math.max(maxK, Math.abs(p.k));
      const maxByRadius = maxK > 1e-6 ? Math.floor(2 * (1 / maxK - 0.5)) : 48;
      const target = Math.min(48, Math.round(this.width * 1.4), Math.floor(clear - 6), maxByRadius);
      if (target > this.width) {
        this.width = target;
        this.halfWidth = target / 2;
      }
    }

    // 难度越高，弯道内侧沙地越宽、覆盖的弯角越多
    this.sandWidth = Math.min(this.halfWidth * 0.62, 3.4 + (this.difficulty - 1) * 1.5);
    this.sandCurv = Math.max(0.0035, 0.011 - (this.difficulty - 1) * 0.0025);
    // 行车线必须落在路面上，不能压进内侧沙带。
    // 原实现为 min(6, halfWidth-4.6)，与 sandWidth 无关：难度 3/4 时沙带从
    // (halfWidth-sandWidth) 一直铺到路缘，整条弯道行车线都埋在沙里，
    // AI 于是"物理上没抓地"，高速弯必然打滑。这里按沙带宽度反推可用内侧空间。
    this._lineInset = Math.max(0.8, Math.min(5.5, this.halfWidth - this.sandWidth - 1.6));

    // AI 计算强度 4 档：难度 1~2 低、3~4 中、5~6 高、7 最高。
    // 只影响最优行车线的迭代次数与采样精度，不改车辆物理，也不新增设置项。
    this.computeTier = Math.min(4, Math.ceil(this.difficulty / 2));

    // 场景主题：必须在 halfWidth 最终确定之后解析——宽弯加宽会改宽度，
    // 场景摆放要按最终路幅留净距。
    // 风格优先：显式 def.style（换风格/编辑器）→ 稳定哈希；自绘且未选风格时回退旧主题解析。
    // 自由搭配（主题/环境/地标）：存在时优先于预设风格
    this.look = def && def.look && def.look.theme ? def.look : null;
    this.style = styleForTrack(def);
    this.styleId = this.style ? this.style.id : '';
    this.theme = this.style ? this.style.biome : resolveTheme(def);
    this.palette = this.style ? this.style.palette : themePalette(this.theme);
    // 天空大气参数：有风格时交给 three Sky（turbidity/rayleigh/mie + 太阳方位），
    // 无风格（老自绘存档）保持 null，由 scenery 走原渐变天穹。
    this.skyParams = this.style ? skyParamsFor(this.style) : null;
    this.scenery = null;    this.env = null;

    // 非闭环终点线提前到距末点 openBuffer 米处，给冲线后留出缓冲路面。
    // 原实现把终点定在末点前 2m，而车辆投影的 s 上限约在末点前一个采样步长，
    // 两者只差约 1m：冲线瞬间姿态还带着速度，冲线后 update 停止、位置定格，
    // 视觉上就是"刚好压在赛道尽头甚至冲出去"。终点线、格纹、判定点必须同源。
    this.finishS = this.closed
      ? this.startS
      : Math.max(this.startS + 1, this.length - Math.min(12, Math.max(2, this.length * 0.03)));
    this.lapDistance = this.closed
      ? this.length
      : Math.max(1, this.finishS - this.startS);
    this.group = new THREE.Group();
    // 跨在路面上方的结构（隧道洞壳 / 山体 / 洞门）：统一挂在 overhead 组里
    this.overhead = new THREE.Group();
    this.overhead.name = 'elevation-overhead';
    this.group.add(this.overhead);
    this.gates = [];
    this._build();
    // 先算行车线，速度曲线改为按行车线真实曲率生成，弯速与走线一致
    this._buildRacingLine();
    this._buildSpeedProfile();
  }

  // ---------- 路径 ----------
  _buildPath(points) {
    const path = generatePath(points, {
      scale: this.def.scale || 1,
      smooth: this.def.smooth || 0,
      step: 0.6,
      closed: this.closed,
    });
    const pts = path.pts;
    const count = path.count;
    const ds = path.step;
    this.length = path.length;
    this.step = ds;
    this.count = count;
    this.bounds = path.bounds;

    const samples = [];
    for (let i = 0; i < count; i++) {
      const p = pts[i];
      const prev = this.closed ? pts[(i - 1 + count) % count] : pts[Math.max(0, i - 1)];
      const next = this.closed ? pts[(i + 1) % count] : pts[Math.min(count - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      samples.push({
        x: p.x,
        z: p.z,
        tx,
        tz,
        heading: Math.atan2(tz, tx),
        s: i * ds,
        k: 0,
        nx: -tz,
        nz: tx,
        y: 0,
        slope: 0,
      });
    }

    // 曲率 k = dθ/ds，再做平滑
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = samples[this.closed ? (i - 1 + count) % count : Math.max(0, i - 1)].heading;
      const b = samples[this.closed ? (i + 1) % count : Math.min(count - 1, i + 1)].heading;
      raw[i] = wrapAngle(b - a) / (2 * ds);
    }
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let j = -3; j <= 3; j++) sum += raw[this.closed ? (i + j + count) % count : Math.max(0, Math.min(count - 1, i + j))];
      samples[i].k = sum / 7;
    }
    this.samples = samples;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of samples) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    this.bounds = { minX, maxX, minZ, maxZ };

    this.startS = this._findStartS();
    this._applyElevation();
  }

  /**
   * 把 def.vertical 的高度关键帧落到采样点上，并整理出高架 / 隧道路段。
   *
   * 必须放在 startS 之后：所有比例都以「起跑线为 0」的圈内里程计，
   * 否则同一份配置在不同赛道上会错位（startS 由最长直道决定，各赛道各不相同）。
   */
  _applyElevation() {
    const vertical = this.def.vertical || null;
    const { ys, slopes, yMax } = buildElevation(
      this.count, this.step, this.length, this.startS, vertical, this.closed
    );
    for (let i = 0; i < this.count; i++) {
      this.samples[i].y = ys[i];
      this.samples[i].slope = slopes[i];
    }
    this.ys = ys;
    this.slopes = slopes;
    this.yMax = yMax;
    this.vertical = vertical;
    this.tunnelFlags = new Uint8Array(this.count);
    this.features = [];
    if (vertical && Array.isArray(vertical.features)) {
      for (const f of vertical.features) {
        const from = clamp01(f.from ?? 0);
        const to = clamp01(f.to ?? 1);
        if (to - from < 0.01) continue;
        this.features.push({ ...f, from, to });
      }
    }
    for (const f of this.features) {
      if (f.type !== 'tunnel') continue;
      const { s0, span } = this.featureRange(f);
      const steps = Math.ceil(span / this.step);
      const i0 = Math.round(s0 / this.step);
      for (let k = 0; k <= steps; k++) {
        this.tunnelFlags[(i0 + k) % this.count] = 1;
      }
    }
  }

  /** 当前里程是否在隧道内（相机要压低、场景道具要让位） */
  inTunnel(s) {
    if (!this.tunnelFlags) return false;
    return this.tunnelFlags[this.indexAt(s)] === 1;
  }

  /** 某段特征在里程上的区间（闭环跨过起点时返回 to < from 的错误区间会被展开） */
  featureRange(f) {
    const s0 = this.wrapS(this.startS + f.from * this.length);
    let s1 = this.wrapS(this.startS + f.to * this.length);
    if (s1 <= s0) s1 += this.length;
    return { s0, s1, span: s1 - s0 };
  }

  yAt(s) {
    s = this.wrapS(s);
    const f = s / this.step;
    const i0 = this.closed ? Math.floor(f) % this.count : Math.max(0, Math.min(this.count - 1, Math.floor(f)));
    const i1 = this.closed ? (i0 + 1) % this.count : Math.min(this.count - 1, i0 + 1);
    const t = f - Math.floor(f);
    return this.ys[i0] + (this.ys[i1] - this.ys[i0]) * t;
  }

  /** 纵坡（dy/ds，无量纲）。上坡为正。 */
  slopeAt(s) {
    s = this.wrapS(s);
    const i = this.indexAt(s);
    return this.slopes[i];
  }

  /**
   * 是否存在"弯道角度 ≥90°"的急弯：
   * 按曲率积分统计每个连续弯段的累计转角（换向的 S 弯重新起算），
   * 只统计半径 < ~67m 的弯，避免把高速大半径环弯误判成急弯。
   */
  _hasSharpCorner() {
    const n = this.count;
    const ds = this.step;
    const K = 0.004; // 半径 < ~250m 的弯才计入，避免把近乎直线的轻微起伏算成弯
    const limit = this.closed ? n : n - 1;
    let sum = 0;
    let sign = 0;
    let inCorner = false;
    for (let i = 0; i <= limit; i++) {
      const k = i === limit ? 0 : this.samples[i % n].k;
      if (Math.abs(k) > K) {
        const d = k * ds;
        if (inCorner && Math.sign(d) !== sign) {
          sum = 0; // 换向：S 弯各段单独计算，不累加
        }
        inCorner = true;
        sign = Math.sign(d);
        sum += d;
        if (Math.abs(sum) >= Math.PI / 2) return true;
      } else if (inCorner) {
        inCorner = false;
        sum = 0;
        sign = 0;
      }
    }
    return false;
  }

  /**
   * 净距报告（供测试与基线使用）。
   *
   * 分成两类：
   * - sameLevel：高差 < 4m 的「同一层」路段之间的平面净距，必须容得下整幅路面；
   * - crossMinDy：平面已经重叠（间距 < 路宽）但高差 ≥ 4m 的「跨层」路段之间的最小垂直净距，
   *   立交桥就是靠这一项合法化的。
   */
  clearanceReport() {
    const CELL = 24;
    const grid = new Map();
    const n = this.count;
    let sameLevel = Infinity;
    let crossMinDy = Infinity;
    let crossPairs = 0;
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      const ci = Math.floor(p.x / CELL);
      const cj = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const arr = grid.get((ci + ox) + ',' + (cj + oz));
          if (!arr) continue;
          for (const j of arr) {
            let ds = Math.abs(this.samples[j].s - p.s);
            if (this.closed) ds = Math.min(ds, this.length - ds);
            if (ds < 60) continue;
            const q = this.samples[j];
            const d = Math.hypot(p.x - q.x, p.z - q.z);
            const dy = Math.abs(p.y - q.y);
            if (dy >= 4) {
              if (d < this.halfWidth * 2) {
                crossPairs++;
                if (dy < crossMinDy) crossMinDy = dy;
              }
            } else if (d < sameLevel) {
              sameLevel = d;
            }
          }
        }
      }
      const key = ci + ',' + cj;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(i);
    }
    return {
      sameLevel: sameLevel === Infinity ? 1e9 : sameLevel,
      crossMinDy: crossMinDy === Infinity ? 0 : crossMinDy,
      crossPairs,
      yMax: this.yMax,
    };
  }

  /** 赛道不同路段之间的最小净距（只看沿赛道相距 >60m 的点对，用网格加速） */
  _minClearance() {
    const CELL = 24;
    const grid = new Map();
    const n = this.count;
    let min = Infinity;
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      const ci = Math.floor(p.x / CELL);
      const cj = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const arr = grid.get((ci + ox) + ',' + (cj + oz));
          if (!arr) continue;
          for (const j of arr) {
            let ds = Math.abs(this.samples[j].s - p.s);
            if (this.closed) ds = Math.min(ds, this.length - ds);
            if (ds < 60) continue;
            const d = Math.hypot(p.x - this.samples[j].x, p.z - this.samples[j].z);
            if (d < min) min = d;
          }
        }
      }
      const key = ci + ',' + cj;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(i);
    }
    return min === Infinity ? 1e9 : min;
  }

  _findStartS() {
    // 非闭环：绘制的第一个点就是起点，最后一个点就是终点
    if (!this.closed) return 0;
    // 玩家在自绘赛道里点选的起点（0~1 沿赛道比例）：闭环时起点与终点同一点
    if (Number.isFinite(this.def.startFrac)) {
      return this.wrapS(this.length * this.def.startFrac);
    }
    const n = this.count;
    const isStraight = (i) => Math.abs(this.samples[i].k) < 0.007;
    let bestLen = 0;
    let bestMid = 0;
    let runStart = -1;
    for (let i = 0; i < n * 2; i++) {
      const idx = i % n;
      if (isStraight(idx)) {
        if (runStart < 0) runStart = i;
      } else if (runStart >= 0) {
        const len = i - runStart;
        if (len > bestLen) {
          bestLen = len;
          bestMid = runStart + Math.floor(len / 2);
        }
        runStart = -1;
      }
    }
    if (bestLen === 0) {
      // 没有明显直道时，退化为曲率最小的位置
      let bestI = 0;
      let minK = Infinity;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = -10; j <= 10; j++) sum += Math.abs(this.samples[(i + j + n) % n].k);
        if (sum < minK) {
          minK = sum;
          bestI = i;
        }
      }
      return bestI * this.step;
    }
    return (bestMid % n) * this.step;
  }

  wrapS(s) {
    if (!this.closed) return Math.max(0, Math.min(this.length - 0.001, s));
    return ((s % this.length) + this.length) % this.length;
  }

  at(s) {
    s = this.wrapS(s);
    const f = s / this.step;
    const i0 = this.closed ? Math.floor(f) % this.count : Math.max(0, Math.min(this.count - 1, Math.floor(f)));
    const i1 = this.closed ? (i0 + 1) % this.count : Math.min(this.count - 1, i0 + 1);
    const t = f - Math.floor(f);
    const a = this.samples[i0];
    const b = this.samples[i1];

    let tx = a.tx + (b.tx - a.tx) * t;
    let tz = a.tz + (b.tz - a.tz) * t;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;

    return {
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t,
      y: a.y + (b.y - a.y) * t,
      slope: a.slope + (b.slope - a.slope) * t,
      tx, tz,
      k: a.k,
      heading: Math.atan2(tz, tx),
    };
  }

  pointAt(s, offset = 0) {
    const p = this.at(s);
    return {
      x: p.x - p.tz * offset,
      z: p.z + p.tx * offset,
      y: p.y,
      slope: p.slope,
      heading: p.heading,
      k: p.k,
    };
  }

  /**
   * 世界坐标反解到赛道坐标。
   *
   * 传入车辆当前高度 y 时，评分改为「平面距离² + 高差²」——立交上下两层在
   * 平面投影上重合，只有算上高差才能锁定正确的层。不传 y 时行为与旧版完全一致
   * （边界反解套件与所有旧调用都走这条路径）。
   */
  project(x, z, hintS = null, y = null) {
    const n = this.count;
    let best = 0;
    let bestD = Infinity;
    const useY = Number.isFinite(y);

    let startIdx = 0;
    let span = n;
    if (hintS !== null && hintS !== undefined) {
      startIdx = Math.round(this.wrapS(hintS) / this.step) - 32;
      span = 65;
    }
    for (let j = 0; j < span; j++) {
      const i = this.closed ? (((startIdx + j) % n) + n) % n : Math.max(0, Math.min(n - 1, startIdx + j));
      const p = this.samples[i];
      const dx = x - p.x;
      const dz = z - p.z;
      let d = dx * dx + dz * dz;
      if (useY) {
        const dy = y - p.y;
        // 高差超过 6m 再加权：桥上/桥下相差 8m 时，平面距离再近也不会被吸过去
        d += dy * dy * (Math.abs(dy) > 6 ? 3 : 1);
      }
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }

    const p0 = this.samples[best];
    const p1 = this.samples[this.closed ? (best + 1) % n : Math.min(n - 1, best + 1)];
    const ex = p1.x - p0.x;
    const ez = p1.z - p0.z;
    const len2 = ex * ex + ez * ez || 1;
    let t = ((x - p0.x) * ex + (z - p0.z) * ez) / len2;
    t = Math.max(0, Math.min(1, t));

    const s = this.wrapS((best + t) * this.step);
    const p = this.at(s);
    const nx = -p.tz;
    const nz = p.tx;
    return {
      s,
      offset: (x - p.x) * nx + (z - p.z) * nz,
      k: p.k,
      nx, nz,
      x: p.x, z: p.z,
      y: p.y,
      slope: p.slope,
      heading: p.heading,
    };
  }

  indexAt(s) {
    if (!this.closed) return Math.max(0, Math.min(this.count - 1, Math.round(this.wrapS(s) / this.step)));
    return Math.round(this.wrapS(s) / this.step) % this.count;
  }

  speedAt(s) {
    return this.speedProfile[this.indexAt(s)];
  }

  racingOffsetAt(s) {
    return this.racingLine[this.indexAt(s)];
  }

  /**
   * 指定里程处允许的横向偏移范围（已避开弯内沙带与外侧路缘）。
   * AI 换线时用它夹取偏移，防止为了「换路线」压进沙地。
   */
  lineRangeAt(s) {
    const i = this.indexAt(s);
    if (!this._lineLo || !this._lineHi) return { lo: -this.halfWidth + 2, hi: this.halfWidth - 2 };
    return { lo: this._lineLo[i], hi: this._lineHi[i] };
  }

  // ---------- AI 数据 ----------
  /**
   * 参考行车线的横向可用范围：
   * - 弯道内侧要避开沙带（沙地会大幅降低抓地），上限为 _lineInset；
   * - 外侧是正常路面，留 2.4m 安全边距，宽赛道再封顶 16m，避免贴墙走线。
   * 沙带只铺在 |k| ≥ sandCurv 的弯内，因此同一段直道两侧都可用。
   */
  _lineLimits() {
    const n = this.count;
    const inside = this._lineInset;
    const outer = Math.max(inside, Math.min(this.halfWidth - 2.4, 16));
    const lo = new Float32Array(n);
    const hi = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = this.samples[i].k;
      lo[i] = -outer;
      hi[i] = outer;
      if (Math.abs(k) >= this.sandCurv) {
        // 右弯（k>0）内侧为 +offset，左弯内侧为 -offset
        if (k > 0) hi[i] = Math.min(hi[i], inside);
        else lo[i] = Math.max(lo[i], -inside);
      }
    }
    return { lo, hi };
  }

  /**
   * 最优行车线：最小曲率松弛。
   * 弯心处贴向内侧可用极限，直道回中，再被相邻点反复拉向弦中点，
   * 把弯道曲率摊到更长的过渡段上，形成比「固定内线 + 大半径模糊」更圆顺的走线。
   * 迭代次数由 computeTier 决定，低难度少算、最高难度收敛更充分。
   */
  _buildRacingLine() {
    const n = this.count;
    const { lo, hi } = this._lineLimits();
    // 缓存一份横向可用范围，供 AI 换线 / 外部自动驾驶查询，避免重复计算
    this._lineLo = lo;
    this._lineHi = hi;
    const idx = (i) => (this.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));

    // 初值：弯道贴内侧极限，直道居中；先大半径模糊一次，
    // 保证最低计算档位也有足够长的平滑过渡，不会在弯口突然折向。
    let off = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = this.samples[i].k;
      const seed = Math.abs(k) >= this.sandCurv ? Math.sign(k) * this._lineInset : 0;
      off[i] = Math.max(lo[i], Math.min(hi[i], seed));
    }
    const blur = (src, radius) => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = -radius; j <= radius; j++) sum += src[idx(i + j)];
        out[i] = sum / (radius * 2 + 1);
      }
      return out;
    };
    off = blur(blur(off, 22), 22);

    const qx = new Float32Array(n);
    const qz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      qx[i] = p.x + p.nx * off[i];
      qz[i] = p.z + p.nz * off[i];
    }
    const iters = [40, 90, 160, 260][this.computeTier - 1];
    const damp = 0.45;
    for (let it = 0; it < iters; it++) {
      // 前后交替扫描，避免单向更新把整条线往一侧推
      const forward = (it & 1) === 0;
      for (let step = 0; step < n; step++) {
        const i = forward ? step : n - 1 - step;
        const p = this.samples[i];
        const a = idx(i - 1);
        const b = idx(i + 1);
        const mx = (qx[a] + qx[b]) * 0.5;
        const mz = (qz[a] + qz[b]) * 0.5;
        const target = (mx - p.x) * p.nx + (mz - p.z) * p.nz;
        let o = off[i] + (target - off[i]) * damp;
        if (o < lo[i]) o = lo[i];
        else if (o > hi[i]) o = hi[i];
        off[i] = o;
        qx[i] = p.x + p.nx * o;
        qz[i] = p.z + p.nz * o;
      }
    }

    // 轻微平滑，抹掉采样级锯齿；平滑后再夹一次边界
    const blurR = this.computeTier >= 3 ? 2 : 3;
    let arr = off;
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = -blurR; j <= blurR; j++) sum += arr[idx(i + j)];
        const o = sum / (blurR * 2 + 1);
        out[i] = Math.max(lo[i], Math.min(hi[i], o));
      }
      arr = out;
    }
    this.racingLine = arr;
  }

  /** 行车线自身的曲率，用于生成与走线匹配的弯速上限 */
  _lineCurvature() {
    const n = this.count;
    const line = this.racingLine;
    const idx = (i) => (this.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
    const px = new Float32Array(n);
    const pz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      px[i] = p.x + p.nx * line[i];
      pz[i] = p.z + p.nz * line[i];
    }
    const head = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = idx(i - 1);
      const b = idx(i + 1);
      head[i] = Math.atan2(pz[b] - pz[a], px[b] - px[a]);
    }
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) raw[i] = wrapAngle(head[idx(i + 1)] - head[idx(i - 1)]) / (2 * this.step);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = -3; j <= 3; j++) sum += raw[idx(i + j)];
      out[i] = sum / 7;
    }
    return out;
  }

  _buildSpeedProfile() {
    const n = this.count;
    const VMAX = 100;      // 参考上限（具体车辆由 AI 按自身极速/抓地修正）
    const GRIP = 18;       // 参考抓地力
    const DECEL = 26;
    const lineK = this._lineCurvature();
    this.lineCurvature = lineK;
    const prof = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = Math.abs(lineK[i]);
      let v = VMAX;
      if (k > 1e-5) {
        // 行车线曲率就是实际过弯半径；下限 10m 过滤采样噪声
        const radius = Math.max(10, 1 / k);
        v = Math.min(VMAX, Math.sqrt(GRIP * radius));
      }
      prof[i] = v;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const next = prof[this.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
        const allowed = Math.sqrt(next * next + 2 * DECEL * this.step);
        if (allowed < prof[i]) prof[i] = allowed;
      }
    }
    this.speedProfile = prof;
  }

  // ---------- 渲染 ----------
  /** 沿中心线放样带状网格。yOffset 是相对路面高度（p.y）的抬升，不再假设地面是 y=0。 */
  _ribbon(offset, width, yOffset, material, uvScale = 8) {
    const n = this.count;
    const pos = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      const o0 = offset - width / 2;
      const o1 = offset + width / 2;
      const y = p.y + yOffset;
      pos.push(p.x + p.nx * o0, y, p.z + p.nz * o0);
      pos.push(p.x + p.nx * o1, y, p.z + p.nz * o1);
      uv.push(0, p.s / uvScale, 1, p.s / uvScale);
    }
    const segs = this.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = ((i + 1) % n) * 2;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    material.side = THREE.DoubleSide;
    return new THREE.Mesh(geo, material);
  }

  _ribbonColored(offset, width, yOffset, colorAt) {
    const n = this.count;
    const pos = [];
    const col = [];
    const c = new THREE.Color();
    const segs = this.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p = this.samples[i];
      const q = this.samples[(i + 1) % n];
      const o0 = offset - width / 2;
      const o1 = offset + width / 2;
      const x0 = p.x + p.nx * o0, z0 = p.z + p.nz * o0;
      const x1 = p.x + p.nx * o1, z1 = p.z + p.nz * o1;
      const x2 = q.x + q.nx * o1, z2 = q.z + q.nz * o1;
      const x3 = q.x + q.nx * o0, z3 = q.z + q.nz * o0;
      const y0 = p.y + yOffset;
      const y1 = q.y + yOffset;
      c.set(colorAt(i));
      pos.push(x0, y0, z0, x1, y0, z1, x2, y1, z2, x0, y0, z0, x2, y1, z2, x3, y1, z3);
      for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
    );
  }

  _quadBuffer() {
    return { pos: [], col: [], color: new THREE.Color() };
  }

  _pushQuad(buf, a, b, c, d, color) {
    buf.color.set(color);
    buf.pos.push(
      a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
      a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z
    );
    for (let i = 0; i < 6; i++) buf.col.push(buf.color.r, buf.color.g, buf.color.b);
  }

  _toMesh(buf) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    return new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
    );
  }

  /** 在指定 s 处绘制起终点格纹带（forward=true 时从 s 向行进方向铺开） */
  _checkered(g, s, forward = false) {
    const buf = this._quadBuffer();
    const cols = 14;
    const rows = 2;
    const cellW = this.width / cols;
    const cellL = 1.6;
    const p = this.at(s);
    const nx = -p.tz;
    const nz = p.tx;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const o0 = -this.halfWidth + c * cellW;
        const o1 = o0 + cellW;
        const t0 = forward ? r * cellL : (r - rows / 2) * cellL;
        const t1 = t0 + cellL;
        const pt = (o, t) => ({
          x: p.x + nx * o + p.tx * t,
          y: p.y + 0.07,
          z: p.z + nz * o + p.tz * t,
        });
        const color = (r + c) % 2 === 0 ? '#f2f5f8' : '#161a20';
        this._pushQuad(buf, pt(o0, t0), pt(o1, t0), pt(o1, t1), pt(o0, t1), color);
      }
    }
    g.add(this._toMesh(buf));
  }

  /** 连续双横杆 + 实例化立柱：只增加两个 draw call，不参与物理碰撞 */
  _buildGuardrails() {
    const g = this.group;
    const railOffset = this.halfWidth + 0.68;
    const buf = this._quadBuffer();
    const segs = this.closed ? this.count : this.count - 1;
    for (const side of [-1, 1]) {
      const offset = side * railOffset;
      for (let i = 0; i < segs; i++) {
        const p = this.samples[i];
        const q = this.samples[(i + 1) % this.count];
        const p0 = { x: p.x + p.nx * offset, z: p.z + p.nz * offset };
        const p1 = { x: q.x + q.nx * offset, z: q.z + q.nz * offset };
        const color = Math.floor(p.s / 12) % 2 === 0 ? '#dce4ea' : '#aebbc6';
        for (const [y, height] of [[0.52, 0.13], [1.04, 0.16]]) {
          const ya = p.y + y;
          const yb = q.y + y;
          this._pushQuad(buf,
            { ...p0, y: ya - height / 2 },
            { ...p1, y: yb - height / 2 },
            { ...p1, y: yb + height / 2 },
            { ...p0, y: ya + height / 2 }, color);
        }
      }
    }
    const rails = this._toMesh(buf);
    rails.name = 'guardrail-rails';
    rails.castShadow = true;
    g.add(rails);

    const spacing = 6;
    const postCount = Math.ceil(this.length / spacing) * 2;
    const posts = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.16, 1.24, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x66727e }),
      postCount
    );
    posts.name = 'guardrail-posts';
    const matrix = new THREE.Matrix4();
    let index = 0;
    for (let s = 0; s < this.length; s += spacing) {
      const p = this.at(s);
      for (const side of [-1, 1]) {
        const offset = side * railOffset;
        matrix.makeTranslation(p.x - p.tz * offset, p.y + 0.62, p.z + p.tx * offset);
        posts.setMatrixAt(index++, matrix);
      }
    }
    posts.instanceMatrix.needsUpdate = true;
    posts.castShadow = true;
    g.add(posts);
  }

  _build() {
    const g = this.group;
    const hw = this.halfWidth;
    const b = this.bounds;

    // 地面：主题纹理，尺寸覆盖到远景山环 / 城市天际线之外，否则道具会悬空。
    // 平铺密度烘焙进 UV（贴图 repeat 恒为 1）：旧实现直接改共享纹理的 repeat，
    // 两条不同大小的赛道先后构建会互相污染平铺密度。
    const ext = sceneExtent(this);
    // 地面要一直铺到雾的尽头之外，否则会看到"草地断掉的边"
    const half = ext.radius + 2000;
    const gw = half * 2;
    const gh = half * 2;
    const cx = ext.cx;
    const cz = ext.cz;
    const TILE = 30;
    const groundGeo = new THREE.PlaneGeometry(gw, gh);
    const uvAttr = groundGeo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, (uvAttr.getX(i) * gw) / TILE, (uvAttr.getY(i) * gh) / TILE);
    }
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshLambertMaterial({ map: themeGroundTexture(this.theme) })
    );
    ground.name = 'ground';
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, 0, cz);
    ground.receiveShadow = true;
    g.add(ground);

    // 沥青改受光材质：真阴影只会落在受光面上。ribbon 原本没有法线，
    // 直接换 Standard 会渲染成全黑，所以补一次顶点法线。
    const asphaltTex = asphaltTexture();
    const road = this._ribbon(0, this.width, 0.03,
      new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.7, metalness: 0 }), 9);
    road.name = 'road-surface';
    road.geometry.computeVertexNormals();
    road.receiveShadow = true;
    g.add(road);

    const lineMat = new THREE.MeshBasicMaterial({ color: 0xe8edf2 });
    g.add(this._ribbon(hw - 1.1, 0.16, 0.06, lineMat, 4));
    g.add(this._ribbon(-(hw - 1.1), 0.16, 0.06, lineMat, 4));

    const pal = this.palette;
    const kerbColor = (i) => (Math.floor((this.samples[i].s / 3) % 2) === 0 ? pal.kerbA : pal.kerbB);
    g.add(this._ribbonColored(hw - 0.55, 1.1, 0.05, kerbColor));
    g.add(this._ribbonColored(-(hw - 0.55), 1.1, 0.05, kerbColor));

    // 中央虚线
    const dashBuf = this._quadBuffer();
    for (let s = 0; s < this.length; s += 9) {
      const p0 = this.at(s);
      const p1 = this.at(s + 4);
      const w = 0.11;
      const a = { x: p0.x + p0.tz * w, y: p0.y + 0.065, z: p0.z - p0.tx * w };
      const b2 = { x: p0.x - p0.tz * w, y: p0.y + 0.065, z: p0.z + p0.tx * w };
      const c = { x: p1.x - p1.tz * w, y: p1.y + 0.065, z: p1.z + p1.tx * w };
      const d = { x: p1.x + p1.tz * w, y: p1.y + 0.065, z: p1.z - p1.tx * w };
      this._pushQuad(dashBuf, a, b2, c, d, '#c9d2dc');
    }
    g.add(this._toMesh(dashBuf));

    // 围墙
    const wallColor = (i) => (Math.floor((this.samples[i].s / 3) % 2) === 0 ? pal.wallA : pal.wallB);
    g.add(this._ribbonColored(hw + 0.75, 1.5, 0.1, wallColor));
    g.add(this._ribbonColored(-(hw + 0.75), 1.5, 0.1, wallColor));
    this._buildGuardrails();

    // 起终点格纹：闭环画在起点；非闭环起点=第一个绘制点，终点=finishS（与冲线判定同源）
    this._checkered(g, this.startS, !this.closed);
    if (!this.closed) this._checkered(g, this.finishS);

    // 检查点
    this.gateFractions.forEach((f, index) => {
      // 非闭环的可行驶里程是起点→finishS，检查点必须按这段长度分布，
      // 否则最靠后的检查点会落在 finishS 之后，永远无法按顺序通过。
      const span = this.closed ? this.length : this.finishS - this.startS;
      const s = this.wrapS(this.startS + span * f);
      const p = this.at(s);
      const group = new THREE.Group();
      group.position.set(p.x, p.y, p.z);
      group.rotation.y = -p.heading;

      const stripMat = new THREE.MeshBasicMaterial({
        color: 0x35e0ff,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.0, this.width), stripMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.y = 0.09;
      group.add(strip);

      const postMat = new THREE.MeshBasicMaterial({ color: 0x35e0ff });
      const postGeo = new THREE.BoxGeometry(1.5, 4.2, 1.5);
      [-hw - 1.85, hw + 1.85].forEach((o) => {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(0, 2.1, o);
        group.add(post);
      });

      g.add(group);
      this.gates.push({ s, group, strip, stripMat, postMat, index });
    });

    this._buildSand();
    this._buildElevationStructures();
    this._buildScenery();

    // 非闭环末端封口：末点之外没有路面。加一道横跨路面的挡墙，
    // 让未冲线/冲线后仍在动的车辆（如双人模式的另一方）在尽头被挡住，
    // 而不是沿末端切线直接开进草地。视觉与物理各有一道，这里只负责视觉。
    if (!this.closed) {
      const e = this.at(this.length - 0.5);
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 1.7, this.width + 1.4),
        new THREE.MeshBasicMaterial({ color: 0xc33a33 })
      );
      wall.position.set(e.x, e.y + 0.85, e.z);
      wall.rotation.y = -e.heading;
      g.add(wall);
    }
  }

  /** 弯道内侧沙地：大幅降低抓地力 */
  _buildSand() {
    const buf = this._quadBuffer();
    const SW = this.sandWidth;
    const last = this.closed ? this.count : this.count - 1;
    for (let i = 0; i < last; i++) {
      const p = this.samples[i];
      if (Math.abs(p.k) < this.sandCurv) continue;
      const q = this.samples[(i + 1) % this.count];
      const sgn = Math.sign(p.k);
      const o0 = sgn * (this.halfWidth - SW);
      const o1 = sgn * this.halfWidth;
      const P = (pt, o) => ({
        x: pt.x + pt.nx * o,
        y: pt.y + 0.045,
        z: pt.z + pt.nz * o,
      });
      this._pushQuad(buf, P(p, o0), P(p, o1), P(q, o1), P(q, o0), this.palette.sand);
    }
    if (buf.pos.length) this.group.add(this._toMesh(buf));
  }

  // ---------- 立体结构（路基 / 高架 / 隧道） ----------

  /**
   * 标记「该采样点正下方压着另一段赛道」。
   * 这些点必须做桥（薄桥面 + 桥墩），不能做实体路基，否则会把下层赛道堵成死路。
   */
  _overRoadFlags() {
    const n = this.count;
    const hw = this.halfWidth;
    const CELL = 24;
    const grid = new Map();
    const key = (ci, cj) => ci + ',' + cj;
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
    const flags = new Uint8Array(n);
    const limit2 = (hw + 3) * (hw + 3);
    for (let i = 0; i < n; i++) {
      const p = this.samples[i];
      const ci = Math.floor(p.x / CELL);
      const cj = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1 && !flags[i]; ox++) {
        for (let oz = -1; oz <= 1 && !flags[i]; oz++) {
          const arr = grid.get(key(ci + ox, cj + oz));
          if (!arr) continue;
          for (const j of arr) {
            if (j === i) continue;
            let ds = Math.abs(this.samples[j].s - p.s);
            if (this.closed) ds = Math.min(ds, this.length - ds);
            if (ds < 45) continue;
            const dx = this.samples[j].x - p.x;
            const dz = this.samples[j].z - p.z;
            if (dx * dx + dz * dz < limit2) { flags[i] = 1; break; }
          }
        }
      }
    }
    return flags;
  }

  /** 该点 limit 半径内是否有别的路段（用于桥墩避让，避免墩子插在下层路上） */
  _nearOtherRoad(x, z, s, limit) {
    const lim2 = limit * limit;
    const n = this.count;
    for (let i = 0; i < n; i += 3) {
      const p = this.samples[i];
      let ds = Math.abs(p.s - s);
      if (this.closed) ds = Math.min(ds, this.length - ds);
      if (ds < 40) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz < lim2) return true;
    }
    return false;
  }

  /**
   * 路基 / 高架 / 桥墩 / 桥下阴影。
   *
   * 规则：普通起伏段做实体路基（两侧挡土墙落回地面），
   * 压在别的路段上方的段落做高架（1.15m 厚桥面 + 桥墩），保证下层能通车。
   */
  _buildElevationStructures() {
    if (this.yMax < 0.3) return;
    const n = this.count;
    const hw = this.halfWidth;
    const pal = this.palette;
    const over = this._overRoadFlags();
    const skirt = this._quadBuffer();
    const soffit = this._quadBuffer();
    const segs = this.closed ? n : n - 1;
    const shaded = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
    const DECK = 1.15;

    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const p = this.samples[i];
      const q = this.samples[j];
      if (Math.max(p.y, q.y) < 0.3) continue;
      const deck = over[i] === 1 || over[j] === 1;

      for (const side of [-1, 1]) {
        const oTop = side * (hw + 0.95);
        const oBot0 = deck ? oTop : side * (hw + 0.95 + Math.min(7, p.y * 0.55));
        const oBot1 = deck ? oTop : side * (hw + 0.95 + Math.min(7, q.y * 0.55));
        const yb0 = deck ? p.y - DECK : 0;
        const yb1 = deck ? q.y - DECK : 0;
        this._pushQuad(skirt,
          { x: p.x + p.nx * oBot0, y: yb0, z: p.z + p.nz * oBot0 },
          { x: q.x + q.nx * oBot1, y: yb1, z: q.z + q.nz * oBot1 },
          { x: q.x + q.nx * oTop, y: q.y, z: q.z + q.nz * oTop },
          { x: p.x + p.nx * oTop, y: p.y, z: p.z + p.nz * oTop },
          shaded(pal.concrete, side < 0 ? 0.78 : 0.94));
      }

      if (deck) {
        const oL = -(hw + 0.95);
        const oR = hw + 0.95;
        this._pushQuad(soffit,
          { x: p.x + p.nx * oL, y: p.y - DECK, z: p.z + p.nz * oL },
          { x: p.x + p.nx * oR, y: p.y - DECK, z: p.z + p.nz * oR },
          { x: q.x + q.nx * oR, y: q.y - DECK, z: q.z + q.nz * oR },
          { x: q.x + q.nx * oL, y: q.y - DECK, z: q.z + q.nz * oL },
          shaded(pal.structureDark, 1.05));
      }
    }

    if (skirt.pos.length) {
      const m = this._toMesh(skirt);
      m.name = 'elevation-deck';
      // 高架桥体参与真阴影：桥面对下层路面的遮挡由 shadowMap 计算，不再手绘黑带
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    }
    if (soffit.pos.length) {
      const m = this._toMesh(soffit);
      m.name = 'elevation-soffit';
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    }

    // 桥墩：只在高架段、且落点不压别的路段时才立
    const piers = [];
    for (const f of this.features) {
      if (f.type !== 'bridge') continue;
      const { s0, span } = this.featureRange(f);
      for (let d = 16; d < span - 10; d += 42) {
        const s = s0 + d;
        const p = this.at(s);
        if (p.y < 3.0) continue;
        if (this._nearOtherRoad(p.x, p.z, s, hw + 5)) continue;
        piers.push(p);
      }
    }
    if (piers.length) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshLambertMaterial({ color: pal.concrete });
      const inst = new THREE.InstancedMesh(geo, mat, piers.length);
      inst.name = 'elevation-pier';
      const m4 = new THREE.Matrix4();
      const qt = new THREE.Quaternion();
      const pos = new THREE.Vector3();
      const scl = new THREE.Vector3();
      piers.forEach((p, k) => {
        const h = Math.max(1.2, p.y - DECK);
        pos.set(p.x, h / 2, p.z);
        qt.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -p.heading);
        scl.set(2.4, h, 1.8);
        m4.compose(pos, qt, scl);
        inst.setMatrixAt(k, m4);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = true;
      this.group.add(inst);
    }

    for (const f of this.features) {
      if (f.type === 'tunnel') this._buildTunnel(f);
    }
  }

  /**
   * 穿山隧道：洞壳（侧墙 + 顶板 + 顶灯）套在路面上，外面盖低模山体，两端做洞门。
   * 全部挂在 overhead 组里。
   */
  _buildTunnel(f) {
    const hw = this.halfWidth;
    const pal = this.palette;
    const { s0, span } = this.featureRange(f);
    const wallH = f.height || 5.6;
    const cover = f.cover || Math.max(9, hw * 0.9 + 6);
    const steps = Math.max(8, Math.round(span / Math.max(1.5, this.step * 2)));
    const pts = [];
    for (let k = 0; k <= steps; k++) pts.push(this.at(s0 + (span * k) / steps));

    const shell = this._quadBuffer();
    const hill = this._quadBuffer();
    const lamps = this._quadBuffer();
    const off = (p, o) => ({ x: p.x - p.tz * o, z: p.z + p.tx * o });
    const shaded = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

    for (let k = 0; k < steps; k++) {
      const p = pts[k];
      const q = pts[k + 1];
      const oW = hw + 0.5;
      // 侧墙（内表面）
      for (const side of [-1, 1]) {
        const o = side * (hw + 0.45);
        const a = off(p, o);
        const b = off(q, o);
        this._pushQuad(shell,
          { x: a.x, y: p.y - 0.1, z: a.z },
          { x: b.x, y: q.y - 0.1, z: b.z },
          { x: b.x, y: q.y + wallH, z: b.z },
          { x: a.x, y: p.y + wallH, z: a.z },
          shaded(pal.concrete, 1.12));
      }
      // 顶板
      const pL = off(p, -oW), pR = off(p, oW), qL = off(q, -oW), qR = off(q, oW);
      this._pushQuad(shell,
        { x: pL.x, y: p.y + wallH, z: pL.z },
        { x: pR.x, y: p.y + wallH, z: pR.z },
        { x: qR.x, y: q.y + wallH, z: qR.z },
        { x: qL.x, y: q.y + wallH, z: qL.z },
        shaded(pal.concrete, 0.8));

      // 山体：从洞墙顶端起坡，保证任何一点都高于洞顶，绝不会穿进隧道内部
      const hh = cover * (0.94 + 0.12 * Math.sin(k * 0.17));
      const yWallTop = (pp) => pp.y + wallH + 0.15;
      const yTop = (pp) => pp.y + hh;
      const yOut = (pp) => pp.y - 0.3;
      const aInL = off(p, -(hw + 0.6)), bInL = off(q, -(hw + 0.6));
      const aTpL = off(p, -hw * 0.5), bTpL = off(q, -hw * 0.5);
      const aInR = off(p, hw + 0.6), bInR = off(q, hw + 0.6);
      const aTpR = off(p, hw * 0.5), bTpR = off(q, hw * 0.5);
      const aOutL = off(p, -hw * 1.95), bOutL = off(q, -hw * 1.95);
      const aOutR = off(p, hw * 1.95), bOutR = off(q, hw * 1.95);
      // 左内坡：洞墙顶 → 山脊
      this._pushQuad(hill,
        { x: aInL.x, y: yWallTop(p), z: aInL.z }, { x: bInL.x, y: yWallTop(q), z: bInL.z },
        { x: bTpL.x, y: yTop(q), z: bTpL.z }, { x: aTpL.x, y: yTop(p), z: aTpL.z },
        shaded(pal.rock, 1.02));
      // 顶脊
      this._pushQuad(hill,
        { x: aTpL.x, y: yTop(p) + 0.5, z: aTpL.z }, { x: bTpL.x, y: yTop(q) + 0.5, z: bTpL.z },
        { x: bTpR.x, y: yTop(q) + 0.5, z: bTpR.z }, { x: aTpR.x, y: yTop(p) + 0.5, z: aTpR.z },
        shaded(pal.rockLight, 1.06));
      // 右内坡
      this._pushQuad(hill,
        { x: aTpR.x, y: yTop(p), z: aTpR.z }, { x: bTpR.x, y: yTop(q), z: bTpR.z },
        { x: bInR.x, y: yWallTop(q), z: bInR.z }, { x: aInR.x, y: yWallTop(p), z: aInR.z },
        shaded(pal.rock, 0.96));
      // 左外坡（落到地面）
      this._pushQuad(hill,
        { x: aOutL.x, y: yOut(p), z: aOutL.z }, { x: bOutL.x, y: yOut(q), z: bOutL.z },
        { x: bInL.x, y: yWallTop(q), z: bInL.z }, { x: aInL.x, y: yWallTop(p), z: aInL.z },
        shaded(pal.rockDark, 0.9));
      // 右外坡
      this._pushQuad(hill,
        { x: aInR.x, y: yWallTop(p), z: aInR.z }, { x: bInR.x, y: yWallTop(q), z: bInR.z },
        { x: bOutR.x, y: yOut(q), z: bOutR.z }, { x: aOutR.x, y: yOut(p), z: aOutR.z },
        shaded(pal.rockDark, 0.84));

      // 顶灯：贴顶板下沿的发光小方块（合并到一张顶点色网格，只占 1 个 draw call）
      if (k % 3 === 1) {
        const lampY = p.y + wallH - 0.12;
        this._pushQuad(lamps,
          { x: p.x - p.tz * 1.6, y: lampY, z: p.z + p.tx * 1.6 },
          { x: p.x - p.tz * -1.6, y: lampY, z: p.z + p.tx * -1.6 },
          { x: q.x - q.tz * -1.6, y: lampY, z: q.z + q.tx * -1.6 },
          { x: q.x - q.tz * 1.6, y: lampY, z: q.z + q.tx * 1.6 },
          '#ffe9b8');
      }
    }

    // 洞门：两端把「洞顶以上、山体以内」的面补上，再压一圈门框
    const portal = (p) => {
      const hh = cover * 0.94;
      const yTop = p.y + hh;
      const yLint = p.y + wallH;
      const yWall = p.y + wallH + 0.15;
      const A = off(p, -(hw + 0.6));
      const B = off(p, -hw * 0.5);
      const C = off(p, hw * 0.5);
      const D = off(p, hw + 0.6);
      const G = off(p, -hw * 1.95);
      const H = off(p, hw * 1.95);
      // 洞口上方：A-B-C-D 构成的拱形补面（把山体端面封住）
      this._pushQuad(hill,
        { x: A.x, y: yWall, z: A.z }, { x: B.x, y: yTop, z: B.z },
        { x: C.x, y: yTop, z: C.z }, { x: D.x, y: yWall, z: D.z },
        shaded(pal.rockDark, 0.72));
      // 两侧外坡的端面
      this._pushQuad(hill,
        { x: G.x, y: p.y - 0.3, z: G.z }, { x: A.x, y: yWall, z: A.z },
        { x: B.x, y: yTop, z: B.z }, { x: A.x, y: yWall, z: A.z },
        shaded(pal.rockDark, 0.66));
      this._pushQuad(hill,
        { x: H.x, y: p.y - 0.3, z: H.z }, { x: D.x, y: yWall, z: D.z },
        { x: C.x, y: yTop, z: C.z }, { x: D.x, y: yWall, z: D.z },
        shaded(pal.rockDark, 0.78));
      // 门框：顶梁 + 两侧立柱
      const oL2 = -(hw + 0.95), oR2 = hw + 0.95;
      const fL0 = off(p, oL2), fL1 = off(p, oL2 + 0.6);
      const fR0 = off(p, oR2 - 0.6), fR1 = off(p, oR2);
      this._pushQuad(shell,
        { x: fL0.x, y: p.y, z: fL0.z }, { x: fL1.x, y: p.y, z: fL1.z },
        { x: fL1.x, y: yLint + 0.7, z: fL1.z }, { x: fL0.x, y: yLint + 0.7, z: fL0.z },
        shaded(pal.structure, 1.1));
      this._pushQuad(shell,
        { x: fR0.x, y: p.y, z: fR0.z }, { x: fR1.x, y: p.y, z: fR1.z },
        { x: fR1.x, y: yLint + 0.7, z: fR1.z }, { x: fR0.x, y: yLint + 0.7, z: fR0.z },
        shaded(pal.structure, 1.1));
      const l0 = off(p, -(hw + 0.95)), r0 = off(p, hw + 0.95);
      this._pushQuad(shell,
        { x: l0.x, y: yLint, z: l0.z }, { x: r0.x, y: yLint, z: r0.z },
        { x: r0.x, y: yLint + 0.7, z: r0.z }, { x: l0.x, y: yLint + 0.7, z: l0.z },
        shaded(pal.structure, 1.15));
    };
    portal(pts[0]);
    portal(pts[steps]);

    if (shell.pos.length) {
      const m = this._toMesh(shell);
      m.name = 'tunnel-shell';
      this.overhead.add(m);
    }
    if (hill.pos.length) {
      const m = this._toMesh(hill);
      m.name = 'tunnel-hill';
      this.overhead.add(m);
    }
    if (lamps.pos.length) {
      const m = this._toMesh(lamps);
      m.name = 'tunnel-lamps';
      this.overhead.add(m);
    }
  }

  /**
   * 场景：按主题生成地貌与地标（沙丘 / 雪山 / 主看台 / 集装箱…），见 scenery.js。
   * 旧实现每 46m 生成两个灰盒子，3km 赛道约 140 个 draw call，且 9 条赛道长得一样。
   */
  _buildScenery() {
    this.scenery = buildScenery(this, this.theme);
    this.group.add(this.scenery.group);
  }

  /** 应用主题天空与雾；需要 scene 引用，所以在 main 里 add 之后调用 */
  applyEnvironment(scene) {
    this.env = applyThemeEnvironment(scene, this, this.theme);
    return this.env;
  }

  /** 天穹跟随相机并推进云/树风摆的时间（每帧渲染前调用） */
  updateSky(cam, time) {
    const sc = this.scenery;
    if (!sc) return;
    if (sc.sky) sc.sky.position.set(cam.position.x, cam.position.y, cam.position.z);
    if (sc.tick) sc.tick(time);
  }

  /** 当前是否处于沙地 */
  isSand(s, offset) {
    const i = this.indexAt(s);
    const k = this.samples[i].k;
    if (Math.abs(k) < this.sandCurv) return false;
    const inside = Math.sign(k) * offset;
    return inside > this.halfWidth - this.sandWidth;
  }

  /** 当前地形：road 正常抓地 / sand 易抱死空转 / grass 极易打滑 */
  terrain(s, offset) {
    if (this.isSand(s, offset)) return 'sand';
    if (Math.abs(offset) > this.halfWidth + 0.2) return 'grass';
    return 'road';
  }

  setGatePassed(index, passed) {
    const gate = this.gates[index];
    if (!gate) return;
    const color = passed ? 0x5df2a6 : 0x35e0ff;
    gate.stripMat.color.setHex(color);
    gate.stripMat.opacity = passed ? 0.16 : 0.32;
    gate.postMat.color.setHex(color);
  }

  resetGates() {
    this.gates.forEach((gate) => this.setGatePassed(gate.index, false));
  }

  dispose() {
    // 同一份几何/材质可能被多个 mesh 共享（看台、检查点柱），必须去重后释放，
    // 否则重复 dispose 会把仍在使用的资源也销毁。
    const geos = new Set();
    const mats = new Set();
    this.group.traverse((obj) => {
      if (obj.geometry) geos.add(obj.geometry);
      if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
      else if (obj.material) mats.add(obj.material);
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    // 纹理由 TEX_MEMO 共享复用，不在此释放
    this.scenery = null;
    this.env = null;
  }
}
