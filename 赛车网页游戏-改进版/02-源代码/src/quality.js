/**
 * 画质分级：按设备实际能力定档，而不是针对某台机器写死参数。
 *
 * 为什么需要：这是要给别人玩的参赛作品，评委的机器可能是独显也可能是核显。
 * 判定依据是 WebGL 报出来的 GPU 名，而非"开发者这台电脑"，所以同一份产物
 * 在独显上是高画质、在老核显上自动降档，谁打开都不会卡成幻灯片。
 *
 * 手动覆盖优先级：URL ?quality= > 存档设置 > 自动探测。
 */

/** 读 GPU 名称：UNMASKED_RENDERER_WEBGL 被隐私策略拦掉时退回 RENDERER */
export function detectGpuName() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext
      ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    // 探测用的上下文用完立刻释放，避免白占一个 WebGL 名额
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return String(name || '');
  } catch (e) {
    return '';
  }
}

/** 把 GPU 名归类成 high / mid / low；认不出的一律 mid（宁可稳一点） */
export function classifyGpu(name) {
  const s = String(name || '').toLowerCase();
  if (!s) return 'mid';

  // 软件渲染（无头浏览器、禁用硬件加速）：只能低档
  if (/swiftshader|llvmpipe|softpipe|basic render|microsoft basic/.test(s)) return 'low';
  // 移动端 GPU
  if (/mali|adreno|powervr|apple a\d/.test(s)) return 'low';
  // Apple 统一内存：带宽足够，按高档
  if (/apple m\d|apple gpu/.test(s)) return 'high';
  // 明确的老核显
  if (/uhd graphics|hd graphics (4|5|6)\d\d|gma |hd 5\d\d/.test(s)) return 'low';
  // 独显关键词
  if (/rtx|gtx|geforce|radeon rx|radeon pro|quadro|arc a\d|iris xe max|rx \d{4}/.test(s)) return 'high';
  // 一般核显
  if (/iris|intel|vega|radeon.*graphics|gfx|mesa|virtualbox|vmware/.test(s)) return 'mid';
  return 'mid';
}

/** 合并手动偏好与自动判定 */
export function resolveTier(pref, autoTier) {
  if (pref === 'high' || pref === 'mid' || pref === 'low') return pref;
  return autoTier || 'mid';
}

const LOST_KEY = 'race:gpu-lost';

/** 上次因为显存不足丢过上下文：这次直接按最低档起步，别再试一次 */
export function markGpuLost() {
  try { localStorage.setItem(LOST_KEY, '1'); } catch (e) { /* 隐私模式写不进去，忽略 */ }
}

export function consumeGpuLost() {
  try { return localStorage.getItem(LOST_KEY) === '1'; } catch (e) { return false; }
}

export function clearGpuLost() {
  try { localStorage.removeItem(LOST_KEY); } catch (e) { /* 忽略 */ }
}

/**
 * 自动定档：GPU 名是主判据，但 GPU 名看不出显存，所以再叠两条硬约束——
 * 设备内存（deviceMemory）和"上次真的丢过上下文"。
 * 这条链路保证：同一份产物在任意机器上双击打开，都会自己落到能跑的那一档。
 */
export function autoTier() {
  let tier = classifyGpu(detectGpuName());
  if (consumeGpuLost()) return 'low';          // 有前科：直接最低，不再冒险
  const mem = typeof navigator !== 'undefined' ? navigator.deviceMemory : 0;
  if (mem) {
    if (mem <= 4) return 'low';                // 4GB 及以下的机器，核显都是共享内存
    if (mem <= 6 && tier === 'high') tier = 'mid';
  }
  return tier;
}

/** 各档位的车模策略：常驻台数 + 贴图上限。显存是这里唯一要守的硬边界 */
export function modelBudget(tier) {
  if (tier === 'low') return { limit: 2, textureCap: 512 };
  if (tier === 'mid') return { limit: 4, textureCap: 1024 };
  return { limit: 8, textureCap: 0 };          // 高画质不动贴图，保留最精细的车模
}

/**
 * 档位参数表。
 * pixelBudget 是"每帧最多画多少像素"——比 DPR 倍数更可靠：
 * 1080p 下 DPR=2 等于 830 万像素，核显必然掉帧；按预算封顶后不同机器落点一致。
 */
export function tierProfile(tier) {
  if (tier === 'high') {
    return {
      tier: 'high', label: '高',
      maxDpr: 2, pixelBudget: 3.6e6, msaa: true,
      shadowMap: 2048, pcfSoft: true, shadowHalf: 45,
      allCarsCastShadow: true, smokePerEmitter: 22, maxSubsteps: 12,
      realGhostModel: true, adaptive: true,
    };
  }
  if (tier === 'low') {
    return {
      tier: 'low', label: '低',
      maxDpr: 1.25, pixelBudget: 1.1e6, msaa: false,
      shadowMap: 1024, pcfSoft: false, shadowHalf: 26,
      allCarsCastShadow: false, smokePerEmitter: 12, maxSubsteps: 6,
      realGhostModel: false, adaptive: true,
    };
  }
  // mid：多数轻薄本核显落在这里
  return {
    tier: 'mid', label: '中',
    maxDpr: 1.5, pixelBudget: 1.9e6, msaa: true,
    shadowMap: 1024, pcfSoft: false, shadowHalf: 32,
    allCarsCastShadow: false, smokePerEmitter: 18, maxSubsteps: 8,
    realGhostModel: false, adaptive: true,
  };
}
