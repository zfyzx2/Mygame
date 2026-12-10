import { EXTRA_CARS, PREMIUM_CARS } from './cars-extra.js?v=35';

/**
 * 车辆数据：五维（极速 / 转向 / 漂移 / 加速 / 稳定）等级统一为
 * S, S-, A+, A, A-, B+, B, B-, C+, C, C-
 * 总强度控制在 ±10% 内，且每辆车有 1~2 项突出。
 */


export const GRADE_ORDER = ['C-', 'C', 'C+', 'B-', 'B', 'B+', 'A-', 'A', 'A+', 'S-', 'S'];

const SCORE = {
  'C-': 1, C: 2, 'C+': 3, 'B-': 4, B: 5, 'B+': 6,
  'A-': 7, A: 8, 'A+': 9, 'S-': 10, S: 11,
};

// 车型类别映射：决定 buildCarModel 使用哪一套程序化剪影。
// 按真实车型类别划分，同类车有共同的外形特征（开轮方程式 / 长尾勒芒 / 大翼 GT 等）。
// 类别元数据 CAR_TYPES 定义在 car.js（它在 cars.js 之前加载，不能反向 import）。
const TYPE_MAP = {
  // 方程式：赛道专属、无量产约束
  rb17: 'formula', solus: 'formula', bolide: 'formula',
  // 勒芒原型：长尾 + 垂直尾鳍 + 封闭轮拱
  valkyrie: 'lmp', valkyrieamr: 'lmp', essenza: 'lmp',
  huayrar: 'lmp', huayrarevo: 'lmp', fxxk: 'lmp',
  // GT 赛车：量产跑车基础上的大尾翼赛道化
  gt3rs: 'gt', gtblack: 'gt', vulcan: 'gt', sto: 'gt', senna: 'gt', sf90xx: 'gt',
  // 经典跑车：直立座舱、无夸张空力
  turbos: 'sport', gtr: 'sport', supra: 'sport', m4csl: 'sport', r8: 'sport', lfa: 'sport',
  // 楔形概念：前低后高中置布局
  revuelto: 'wedge', svj: 'wedge', u9x: 'wedge', hongs9: 'wedge',
  // 超跑：公路超跑（基准类）
  jesko: 'hypercar', jeskoabsolut: 'hypercar', chiron: 'hypercar', chironss: 'hypercar',
  laferrari: 'hypercar', sf90: 'hypercar', f296: 'hypercar', mclarenp1: 'hypercar',
  lt765: 'hypercar', artura: 'hypercar', p918: 'hypercar', gemera: 'hypercar', mc20: 'hypercar',
};

// 各车型类别的气动基准：Cl·A（下压力系数×迎风面积）与 Cd·A（风阻），单位 m²；mass 为车重 kg。
// 方程式/GT 下压力大但风阻高；公路跑车下压力小、风阻低。
const TYPE_AERO = {
  formula: { cl: 2.4, cd: 1.25, mass: 800 },
  lmp: { cl: 2.3, cd: 1.08, mass: 950 },
  gt: { cl: 2.2, cd: 1.15, mass: 1250 },
  hypercar: { cl: 1.9, cd: 1.0, mass: 1400 },
  sport: { cl: 1.7, cd: 0.95, mass: 1350 },
  wedge: { cl: 1.6, cd: 0.92, mass: 1200 },
};

const BASE_DEFS = [
  {
    id: 'jesko', brand: 'Koenigsegg', name: '科尼赛克 Jesko', short: 'Jesko',
    color: 0xe9eef7, accent: 0xb6f04a,
    grades: { top: 'S', accel: 'S-', steer: 'A', drift: 'B', stable: 'B+' },
  },
  {
    id: 'chiron', brand: 'Bugatti', name: '布加迪 Chiron', short: 'Chiron',
    // 按车展棚拍实车：车身深蓝、C 形腰线为银色
    color: 0x2f5bb8, accent: 0xdfe8ff,
    grades: { top: 'S-', accel: 'A-', steer: 'B+', drift: 'B', stable: 'A+' },
  },
  {
    id: 'laferrari', brand: 'Ferrari', name: '法拉利 拉法', short: 'LaFerrari',
    color: 0xe0242b, accent: 0xffe066,
    grades: { top: 'A', accel: 'S', steer: 'A+', drift: 'B+', stable: 'B' },
  },
  {
    id: 'hongs9', brand: 'Hongqi', name: '红旗 S9', short: 'S9',
    // 按实拍图：红旗红车漆 + 黑色碳纤件
    color: 0xd81f2a, accent: 0x1b1e26,
    grades: { top: 'A+', accel: 'S-', steer: 'B+', drift: 'A', stable: 'B-' },
  },
  {
    id: 'u9x', brand: 'Yangwang', name: '仰望 U9X', short: 'U9X',
    color: 0x22d3a7, accent: 0x08221c,
    grades: { top: 'B+', accel: 'A', steer: 'B', drift: 'S', stable: 'A+' },
  },
  {
    id: 'gt3rs', brand: 'Porsche', name: '保时捷 911 GT3 RS', short: '911 GT3 RS',
    // 按实拍图：冰灰白车漆 + 黑色碳纤件（机盖/尾翼/侧裙）
    color: 0xdfe3e8, accent: 0x1b1e26,
    grades: { top: 'B-', accel: 'B-', steer: 'S', drift: 'A', stable: 'S-' },
  },
  {
    id: 'fxxk', brand: 'Ferrari', name: '法拉利 拉法 FXX-K Evo', short: 'FXX-K Evo',
    color: 0x2b2f38, accent: 0xf5b301,
    grades: { top: 'A', accel: 'A+', steer: 'A-', drift: 'S-', stable: 'B' },
  },
  {
    id: 'senna', brand: 'McLaren', name: '迈凯伦 塞纳', short: 'Senna',
    color: 0xff8a00, accent: 0x1b1e26,
    grades: { top: 'B', accel: 'B', steer: 'A-', drift: 'A+', stable: 'S' },
  },
];

const DEFS = [...BASE_DEFS, ...EXTRA_CARS, ...PREMIUM_CARS];

// 全车榜单的属性极值（用于把氮气 / 漂移增益归一化到指定区间）
const TOP_SCORES = DEFS.map((d) => SCORE[d.grades.top]);
const DRIFT_SCORES = DEFS.map((d) => SCORE[d.grades.drift]);
const STABLE_SCORES = DEFS.map((d) => SCORE[d.grades.stable]);
const TOP_MIN = Math.min(...TOP_SCORES), TOP_MAX = Math.max(...TOP_SCORES);
const DRIFT_MIN = Math.min(...DRIFT_SCORES), DRIFT_MAX = Math.max(...DRIFT_SCORES);
const STABLE_MIN = Math.min(...STABLE_SCORES), STABLE_MAX = Math.max(...STABLE_SCORES);
const norm = (v, lo, hi) => (hi > lo ? clamp((v - lo) / (hi - lo), 0, 1) : 0.5);

// 0-100 km/h 参考秒数（按等级，结合这些车的公开数据）
const ACCEL_SECONDS = {
  1: 3.25, 2: 3.1, 3: 2.95, 4: 2.8, 5: 2.65, 6: 2.5,
  7: 2.35, 8: 2.2, 9: 2.1, 10: 2.0, 11: 1.9,
};

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function makeCarSpec(def) {
  const score = {
    top: SCORE[def.grades.top],
    accel: SCORE[def.grades.accel],
    steer: SCORE[def.grades.steer],
    drift: SCORE[def.grades.drift],
    stable: SCORE[def.grades.stable],
  };

  // 极速：每级相差 6%，上限 420 km/h（S 级满配）
  const topKmh = Math.min(420, 420 / Math.pow(1.06, 11 - score.top));
  const maxSpeed = topKmh / 3.6;

  // 加速：反推加速度，使 0-100 时间符合等级
  const zero = ACCEL_SECONDS[score.accel];
  const k = -Math.log(1 - 27.78 / maxSpeed) / zero;
  const accel = clamp(k * maxSpeed, 9, 22);

  // 转向：可提供的最大向心加速度
  const grip = 10.5 + (score.steer - 1) * 1.35;

  // 漂移：漂移中保留的抓地力与转向增益
  // 漂移等级越高，漂移中保留的抓地越低（越容易维持滑移）。
  // 原式 0.58 + (drift-1)*0.03 是反的：S 级车漂移中抓地 0.88，反而比 C- 级更难甩。
  // 以 911 GT3 RS（drift A=8）为锚点，锚点值 0.79 与旧式逐位相同，基线车数值不变。
  const driftGrip = Math.max(0.62, Math.min(0.95, 0.79 - (score.drift - 8) * 0.025));
  const driftSteer = 1.15 + (score.drift - 1) * 0.015;

  // 稳定：打滑 / 锁胎概率倍率（0.35 ~ 1.35）
  const stabilityMult = 1.35 - (score.stable - 1) * 0.1;

  // 氮气极速增益：按极速属性在 +20% ~ +35% 之间
  const nitroTopMult = 1.2 + 0.15 * norm(score.top, TOP_MIN, TOP_MAX);

  const driftLevel = norm(score.drift, DRIFT_MIN, DRIFT_MAX);
  // 普通漂移维持沿用原有手感；反打退出窗口单独限制在 0.25s ~ 1.0s。
  const driftSustain = 0.55 + 1.1 * driftLevel;
  const driftHold = 0.25 + 0.75 * driftLevel;

  // 漂移看漂移等级，抓地看转向为主、稳定为辅；
  // 稳定性只做轻量加权，否则 Senna 这类"高稳定 + 高漂移"的车会被误判成抓地。
  const driftFit = score.drift;
  const gripFit = score.steer * 0.75 + score.stable * 0.25;
  const recommendedMode = driftFit >= gripFit ? 'drift' : 'grip';

  // 气动参数：按车型类别取基准，再按"稳定/极速"属性做小幅派生。
  const type = TYPE_MAP[def.id] || 'hypercar';
  const aero = TYPE_AERO[type] || TYPE_AERO.hypercar;
  const clA = aero.cl * (0.88 + 0.24 * norm(score.stable, STABLE_MIN, STABLE_MAX)); // 下压力
  const cdA = aero.cd * (0.96 - 0.08 * norm(score.top, TOP_MIN, TOP_MAX)); // 风阻
  const mass = aero.mass;

  return {
    ...def,
    // 未登记的 id 回退到基准类，保证任何来源（编辑器/自定义）都有可用外观
    type,
    clA,
    cdA,
    mass,
    score,
    topKmh,
    maxSpeed,
    zeroTo100: zero,
    accel,
    grip,
    driftGrip,
    driftSteer,
    driftSustain,
    driftHold,
    recommendedMode,
    nitroTopMult,
    stabilityMult,
    total: score.top + score.accel + score.steer + score.drift + score.stable,
  };
}

export const CARS = DEFS.map(makeCarSpec);

// 同类内变体序号：外观微调由它派生。
// 不能用 hash——可用组合只有十几种，38 台车必然撞衫（实测 svj/u9x 等 8 组完全相同）。
// 序号在同类内递增且唯一，配合倾角档位可保证同类车两两几何不同。
{
  const counters = Object.create(null);
  for (const car of CARS) {
    const t = car.type || 'hypercar';
    counters[t] = (counters[t] || 0) + 1;
    car.variant = counters[t] - 1;
  }
}

export function carById(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}

const AXES = [
  { key: 'top', label: '极速', angle: -90 },
  { key: 'steer', label: '转向', angle: -18 },
  { key: 'drift', label: '漂移', angle: 54 },
  { key: 'stable', label: '稳定', angle: 126 },
  { key: 'accel', label: '加速', angle: 198 },
];

/** 五维雷达图（SVG 字符串） */
export function radarSvg(car, size = 260) {
  const cx = size / 2;
  const cy = size / 2 - 4;
  const R = size * 0.31;
  const pt = (angle, r) => {
    const a = (angle * Math.PI) / 180;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  const ring = (ratio) => {
    const ps = AXES.map((ax) => pt(ax.angle, R * ratio));
    return `<polygon points="${ps.map((p) => p.join(',')).join(' ')}" fill="none" stroke="rgba(120,190,235,.18)" stroke-width="1"/>`;
  };
  const spokes = AXES.map((ax) => {
    const [x, y] = pt(ax.angle, R);
    return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="rgba(120,190,235,.16)" stroke-width="1"/>`;
  }).join('');

  const vals = AXES.map((ax) => {
    const s = car.score[ax.key];
    // 1..11 -> 0.32..1，避免多边形塌陷
    return 0.32 + (s - 1) * 0.068;
  });
  const poly = AXES.map((ax, i) => pt(ax.angle, R * vals[i])).map((p) => p.join(',')).join(' ');

  const labels = AXES.map((ax, i) => {
    const [lx, ly] = pt(ax.angle, R + 26);
    const grade = car.grades[ax.key];
    return `<text x="${lx}" y="${ly - 4}" text-anchor="middle" font-size="13" font-weight="700" fill="#9fd8ff" font-family="Bahnschrift,Segoe UI,sans-serif">${grade}</text>
      <text x="${lx}" y="${ly + 12}" text-anchor="middle" font-size="11" fill="#8fb3c0" font-family="Segoe UI,sans-serif">${ax.label}</text>`;
  }).join('');

  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    ${[0.25, 0.5, 0.75, 1].map(ring).join('')}
    ${spokes}
    <polygon points="${poly}" fill="rgba(53,150,255,.32)" stroke="#6fb4ff" stroke-width="2"/>
    ${AXES.map((ax, i) => {
      const [x, y] = pt(ax.angle, R * vals[i]);
      return `<circle cx="${x}" cy="${y}" r="3" fill="#8fe0ff"/>`;
    }).join('')}
    ${labels}
  </svg>`;
}
