import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

// ---------------- 真实车模（内嵌 GLB） ----------------
// 管道：vendor/models/<id>.glb → 构建脚本扫描并内嵌成 base64 → GLTFLoader.parse → 挂到车上。
// REAL_MODEL_IDS 是唯一开关：接新车型 = 把模型放到 vendor/models/<id>.glb，再在这里加 id。
// 模型说明：车头朝 +Z、车轮落在 y=0、单位米、车长 4.60。
const REAL_MODEL_IDS = new Set([
  'jesko', 'laferrari', 'fxxk', 'bolide', 'valkyrie', 'sf90xx',
  'gt3rs', 'u9x', 'huayrarevo', 'jeskoabsolut', 'essenza',
  'sf90', 'sto', 'chiron',
  'artura', 'chironss', 'f296', 'gemera', 'gtblack', 'gtr', 'hongs9',
  'lfa', 'lt765', 'm4csl', 'mc20', 'mclarenp1', 'p918', 'r8',
  'revuelto', 'supra', 'svj', 'turbos', 'vulcan',
  'senna', 'solus',
]);
const realModelPromises = {};  // 按 id 各存一份 Promise，不同车型互不复用
const realModelCache = {};     // 解析成功后的场景缓存

// ---------------- 真实车模缓存的上限（LRU） ----------------
// 一台车模约 3~5MB 原始数据，解析成 three 对象后常驻显存；补到 38 台会把显存吃穿。
// 超出上限就淘汰最久未用的那台，但必须把四样东西一起删，少一样都会出问题：
//   realModelCache    → 否则下次拿到已 dispose 的 scene
//   realModelPromises → 否则复用已完成的 Promise，跳过重新加载
//   modelScripts      → 否则重新加载时拿到"已执行"的旧 Promise，读不到 base64
//   __RACE_MODELS[id] → 否则 base64 字符串一直留在 JS 堆里（最容易被漏掉的一项）
let REAL_MODEL_LIMIT = 8;
const realModelUsed = {};       // id → 最近一次使用时间戳
const realModelPins = new Set(); // 不许淘汰的 id：车库预览中的车、比赛中在场的车

/**
 * 调整车模常驻上限（由 main.js 按画质档位设置）。
 * 低画质机器只驻留 2 台：显存吃紧时，宁可多看两次加载，也不能让上下文丢失。
 */
export function setModelLimit(n) {
  REAL_MODEL_LIMIT = Math.max(1, n | 0);
  evictIfNeeded(null);
}

/**
 * 车模贴图尺寸上限（0 = 不处理）。
 * GLB 只有 3~5MB，解压后常是 4K 贴图，一张就占 64MB 显存；8 台车叠起来直接吃穿核显。
 * 缩到 512 后每张约 1MB，车模在画面里很小，肉眼几乎看不出差别。
 */
let TEXTURE_CAP = 0;
export function setTextureCap(px) {
  TEXTURE_CAP = Math.max(0, px | 0);
}

/** 按上限缩小模型贴图，真正把显存降下来（在贴图首次上传前做） */
function shrinkModelTextures(root) {
  const cap = TEXTURE_CAP;
  if (!cap || !root) return;
  const seen = new Set();
  root.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      if (!m) continue;
      for (const key of Object.keys(m)) {
        const t = m[key];
        if (!t || !t.isTexture || key === 'envMap' || seen.has(t)) continue;
        seen.add(t);
        const img = t.image;
        const w = (img && (img.width || img.videoWidth)) || 0;
        const h = (img && (img.height || img.videoHeight)) || 0;
        if (!w || !h || (w <= cap && h <= cap)) continue;
        const s = cap / Math.max(w, h);
        const cw = Math.max(1, Math.round(w * s));
        const ch = Math.max(1, Math.round(h * s));
        try {
          const cv = document.createElement('canvas');
          cv.width = cw;
          cv.height = ch;
          cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
          t.dispose();          // 丢掉原来那张大纹理的显存占用
          t.image = cv;
          t.needsUpdate = true;
        } catch (e) { /* 个别纹理画不出来就保持原样，不影响加载 */ }
      }
    }
  });
}

/** 设置"不许淘汰"的车模 id（由 main.js 在预览/开赛时维护） */
export function setModelPins(ids) {
  realModelPins.clear();
  (ids || []).forEach((id) => {
    if (id) realModelPins.add(id);
  });
}

/** 调试用：当前车模缓存状态（?debug=1 与测试用它观察淘汰是否生效） */
export function realModelCacheStats() {
  return {
    limit: REAL_MODEL_LIMIT,
    ids: Object.keys(realModelCache),
    pinned: Array.from(realModelPins),
    scripts: Object.keys(modelScripts),
    base64: Object.keys(globalThis.__RACE_MODELS || {}),
  };
}

function touchRealModel(id) {
  realModelUsed[id] = Date.now();
}

/** 释放一份车模场景的几何、材质与贴图（材质自带的贴图不会随 dispose 回收，要显式清） */
function disposeModelScene(scene) {
  if (!scene) return;
  const geos = new Set();
  const mats = new Set();
  scene.traverse((obj) => {
    if (obj.geometry) geos.add(obj.geometry);
    const m = obj.material;
    if (Array.isArray(m)) m.forEach((x) => mats.add(x));
    else if (m) mats.add(m);
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((mat) => {
    for (const key of Object.keys(mat)) {
      const val = mat[key];
      if (val && val.isTexture) val.dispose();
    }
    mat.dispose();
  });
}

function evictRealModel(id) {
  const scene = realModelCache[id];
  // 释放放到下一轮事件循环：一台车的几十张纹理在软件渲染下同步删除会卡住主线程，
  // 淘汰动作又正好发生在加载完成之后，同步做会把本次加载拖成一次明显卡顿。
  if (scene) setTimeout(() => disposeModelScene(scene), 0);
  delete realModelCache[id];
  delete realModelPromises[id];
  delete modelScripts[id];
  delete realModelUsed[id];
  if (globalThis.__RACE_MODELS) delete globalThis.__RACE_MODELS[id];
}

/** 超出上限时按最久未用淘汰；currentId 与 pins 里的车模永远跳过 */
function evictIfNeeded(currentId) {
  const ids = Object.keys(realModelCache);
  let over = ids.length - REAL_MODEL_LIMIT;
  if (over <= 0) return;
  const candidates = ids
    .filter((id) => id !== currentId && !realModelPins.has(id))
    .sort((a, b) => (realModelUsed[a] || 0) - (realModelUsed[b] || 0));
  for (const id of candidates) {
    if (over <= 0) break;
    evictRealModel(id);
    over -= 1;
  }
}

const modelScripts = {};       // 按 id 缓存"插入 <script>"的 Promise，避免重复插同一个文件

/**
 * 按需插入 <script src="./models/<id>.<hash8>.js">，等它把 base64 写进 __RACE_MODELS。
 *
 * 为什么必须用 <script src> 而不是 fetch / import：
 * 离线包是双击打开的 file:// 页面，fetch 和动态 import 都会被 CORS 拦死，
 * 只有普通脚本标签能读本地文件。这是整条加载链路的地基，绕不过去。
 *
 * 文件名带内容 hash（构建脚本生成，记录在 __MODEL_FILES 里），
 * 所以模型一更新文件名就变，浏览器不会拿旧缓存，也不需要用户强制刷新。
 */
function loadModelScript(id) {
  if (modelScripts[id]) return modelScripts[id];
  const files = globalThis.__MODEL_FILES || {};
  const base = globalThis.__MODEL_BASE || './models/';
  const name = files[id];
  if (!name) {
    return Promise.reject(new Error('没有 ' + id + ' 的模型文件记录（该车型未接入，或产物没生成 models/）'));
  }
  modelScripts[id] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = base + name;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('模型脚本加载失败: ' + s.src));
    document.head.appendChild(s);
  });
  return modelScripts[id];
}

/**
 * 取某台车模的 GLB base64。这是"模型从哪来"的唯一出口，
 * 上层（loadRealModel / attachRealModel / Car）不关心来源。
 *
 * 三种来源按优先级：
 *   1) __GLB_MODELS：旧版单文件产物内嵌的 base64（向后兼容，新构建不再产生）
 *   2) __RACE_MODELS：外置模型脚本已经加载过，直接命中
 *   3) 两者都没有 → 插入对应的 <script src> 再取
 * 全部失败时抛错，上层静默回退到程序化车模，不影响玩法。
 */
function modelBase64(id) {
  const inline = globalThis.__GLB_MODELS && globalThis.__GLB_MODELS[id];
  if (inline) return Promise.resolve(inline);
  const loaded = globalThis.__RACE_MODELS && globalThis.__RACE_MODELS[id];
  if (loaded) return Promise.resolve(loaded);
  return loadModelScript(id).then(() => {
    const b64 = globalThis.__RACE_MODELS && globalThis.__RACE_MODELS[id];
    if (!b64) throw new Error('模型脚本执行了但没写入 ' + id + ' 的 base64');
    return b64;
  });
}

function loadRealModel(id) {
  if (realModelCache[id]) {
    touchRealModel(id);
    return Promise.resolve(realModelCache[id]);
  }
  if (!realModelPromises[id]) {
    realModelPromises[id] = modelBase64(id).then((b64) => new Promise((resolve, reject) => {
      // 拿到的是 base64，直接喂给 GLTFLoader.parse，
      // 避开 file:// 下 fetch 被 CORS 拦截的问题（双击打开的离线包走的就是这条路）
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      new GLTFLoader().parse(bytes.buffer, '', (gltf) => {
        // 贴图在这里就降采样：等挂到车上再处理，大纹理已经上传过一次显存了
        shrinkModelTextures(gltf.scene);
        resolve(gltf.scene);
      }, reject);
    })).catch((err) => {
      // 失败的结果不能留在缓存里：否则一次失败会把这台车永久钉死在"没有模型"，
      // 被 LRU 淘汰后重新加载也会直接复用这个失败的 Promise。
      delete realModelPromises[id];
      delete modelScripts[id];
      throw err;
    });
  }
  return realModelPromises[id].then((scene) => {
    realModelCache[id] = scene;
    touchRealModel(id);
    evictIfNeeded(id);
    return scene;
  });
}

/** 把真实车模挂到程序化车组上，成功后隐藏程序化车身（保留玩家脚下光环） */
function attachRealModel(group, id) {
  if (!REAL_MODEL_IDS.has(id)) return;
  // 已经挂过就不再叠加：重试或重复调用时会出现两台车模叠在一起
  if (group.getObjectByName && group.getObjectByName('real-model')) return;
  loadRealModel(id).then((source) => {
    // 车组已被移除（换车/换赛道）时不再挂载
    if (!group.parent) return;
    const model = source.clone(true);
    model.scale.setScalar(1);          // 模型已是米制真实尺寸，无需缩放
    model.rotation.y = Math.PI / 2;    // 模型车头 +Z → 游戏车头 +X
    model.traverse((o) => {
      if (!o.isMesh) return;
      // 是否投影由所在车组决定：中/低画质下 AI 车不投影，省一整台车模的阴影渲染
      o.castShadow = !group.userData.noShadow;
      o.userData.sharedModel = true;   // 几何/材质/贴图由缓存共享，销毁时跳过
    });
    model.name = 'real-model';
    group.add(model);
    // 只保留真实模型、玩家光环与独立驱动的喷焰，其余程序化部件隐藏
    group.children.forEach((c) => {
      if (c !== model && c.name !== 'ground-ring' && c.name !== 'nitro-flames') c.visible = false;
    });
  }).catch(() => {
    // 加载失败（文件缺失、脚本被拦、或被 LRU 淘汰后重新加载失败）：静默回退。
    // 程序化车身只在上面挂载成功后才隐藏，所以此时它仍然完整可见；
    // 万一残留了半截模型节点，这里顺手清掉，避免出现"空车组"。
    if (!group.getObjectByName) return;
    const stale = group.getObjectByName('real-model');
    if (stale) group.remove(stale);
    group.children.forEach((c) => {
      if (c.name === 'nitro-flames') return;
      if (c.name !== 'ground-ring') c.visible = true;
    });
  });
}

/** 所有车共用的底盘参数（极速/加速/转向/漂移/稳定由 cars.js 提供） */
export const CAR_SPEC = {
  length: 5.4,
  width: 3.0,
  brakeAccel: 44,
  reverseAccel: 10,
  reverseMax: 11,
  rolling: 4.2,
  wheelbase: 2.72,
  maxSteer: 0.62,
  steerRate: 5.0,
  steerReturn: 7.0,
  yawBase: 1.75, // 横摆基础速率（低速灵活，高速会被抑制）
  driftGain: 0.1,
  driftDecay: 2.4,
  maxDrift: 9,
  // 氮气
  nitroMax: 100,
  nitroDrain: 20, // 激活时每秒消耗
  nitroDriftGain: 17, // 漂移时每秒积攒
  nitroDuration: 5, // 最长持续秒数
  nitroBurstTime: 0.7, // 点按的保底喷发时长
  nitroAccelMult: 1.6, // 加速 +60%
  nitroSpeedMult: 1.2, // 极速 +20%（基础值；实际按极速属性 20%~35%）
  // 可喷发的最低氮气量。HUD 的"就绪"高亮必须引用同一个常量，
  // 否则会出现「条没亮但按下去能喷」/「条亮了按下去没反应」的错位。
  nitroReadyMin: 25,
  // 抓地跑法的制动能量回收（复用 nitro 字段作为电量）
  batteryBrakeGain: 32,
  batteryHandbrakeGain: 18,
  // 碰撞
  collisionLockTime: 0.45,
  collisionSpeedCap: 0.72, // 锁胎期间限速为极速的比例
  collisionPowerMult: 0.22, // 锁胎期间动力输出比例
  hardHitAngle: 70, // 撞击角度 ≥ 该值 → 保留 10% 速度；否则保留 30%
  // 贴墙接触判定余量：位置回推后仍识别为同一次接触，离开该范围后才允许再次扣速
  wallContactMargin: 0.06,
  // 贴墙时的外推速度（m/s）。原实现每帧固定推 0.12m 且不乘 dt，
  // 60fps 等效 7.2m/s、144fps 等效 17.3m/s，贴墙手感随显示器刷新率变化 4.8 倍。
  wallPushSpeed: 2.4,
  // 漂移角度区间（绿 <30° / 黄 30~60° / 红 60~100° / 超红 >100°）
  driftGreenBoost: 2.2, // 绿区每秒增速
  driftRedDecel: 0.55, // 红区每秒掉速比例
  driftYellowPower: 0.6, // 黄区动力输出比例（原 0.28 过低，发夹弯出弯无力）
  driftOverAngle: 100, // 超出该角度视为超红区
  driftOverDecel: 1.5, // 超红区每秒掉速比例
  driftOverCap: 0.6, // 超红区限速（占极速比例）
  driftOverPower: 0.3, // 超红区动力输出比例
  driftOverTime: 0.6, // 超红区限速/抑制持续时间（秒）
  // 漂移控角：目标角度 + 横摆角伺服
  driftSteerRateMult: 0.45, // 漂移中转向速率倍率（让点按落在中间舵角，而不是一按就满）
  driftReturnMult: 0.5, // 漂移中回正速率倍率（松手后角度缓慢回落）
  driftTargetNeutral: 30, // 松开方向时的稳定目标角（度）
  driftTargetMin: 26, // 刚按住方向时的目标角（度）
  driftTargetMax: 70, // 按住方向到顶时的目标角（度）
  driftTargetHold: 1.8, // 按住方向多久爬到目标上限（秒）
  driftTargetFloor: 18, // 目标角下限（点刹收角）
  driftTargetLimit: 95, // 目标角上限（连续点手刹可叠得更大）
  driftTapAngle: 12, // 点手刹 +12° / 点刹 -12°
  driftTapDecay: 4.5, // 角度偏置每秒衰减（度）
  driftAngleSpan: 35, // 角度误差换算横摆增益的跨度（度）
  driftAngleYawMin: 0.45, // 角度过大时的横摆增益下限
  driftAngleYawMax: 1.4, // 角度不足时的横摆增益上限
  driftImpulseMax: 8, // 起漂侧向冲量上限
  driftImpulseRatio: 0.34, // 起漂侧向冲量占速度比例
  driftEntryForwardCut: 0.97, // 起漂时前向速度保留比例
  driftTapSpeedCut: 0.92, // 漂移中点手刹一次的速度保留比例
  driftInputWindow: 0.7, // 手刹与方向键先后间隔上限（秒）
  driftHoldCutInterval: 0.6, // 长按手刹结算间隔（秒）
  driftHoldCutRatio: 0.82, // 长按手刹每次速度保留比例
  // 自动进入漂移状态的门槛（不是玩家主动起漂，而是"侧滑够大以至于该按漂移算"）
  driftLatEnterKmh: 32, // 横向速度阈值（约 32km/h，真正的大幅侧滑）
  driftSlipEnterDeg: 14, // 侧滑角阈值
  // 半滑打滑：未起漂却横着擦地 → 胎痕 + 大幅掉速 + 短暂锁胎
  slipEnterKmh: 18, // 横向速度阈值（km/h），高速打死方向才会触发
  slipEnterDeg: 9, // 侧滑角阈值（度）
  slipGripMult: 0.72, // 半滑时的侧向抓地倍率
  slipDecel: 18, // 半滑时每秒前向速度损失（m/s²）
  slipLatDrag: 1.6, // 半滑时侧滑被磨掉的速率（1/s）
  slipLockTime: 0.45, // 累计多久后锁胎（会乘稳定性系数与地面系数）
  slipLockDuration: 0.35, // 锁胎基础时长（秒）
  // 轮胎饱和模型（摩擦圆）：占用率 u = √(转弯需求² + 横向擦地² + 纵向需求²)
  // 三个分量都按当前可用侧向抓地归一化，u > 1 表示轮胎已在极限之外。
  // 打滑 / 锁胎只看这个占用率，与"按住方向多久"完全无关。
  tireScrubTime: 0.55, // 横向速度折算成需求的参考时间（越大越宽容）
  tireBrakeCapMult: 1.25, // 刹车纵向能力系数（刹车比侧向更"耐用"）
  tireThrottleCapMult: 1.35, // 加速纵向能力系数
  tireSatEnter: 1.05, // 占用率超过该值开始打滑
  tireSatGripPenalty: 0.94, // 饱和时侧向抓地最低折扣（按超出量渐变，不是一过线就扣）
  // spec.grip 只是"基础向心加速度"，旧模型靠衰减率容错，实际能扛的横向加速度更大。
  // 直接拿它当硬上限会让高速轻打方向就判打滑，这里补一个倍率还原手感。
  tireLatCapMult: 1.95,
  tireUtilSmooth: 12, // 占用率一阶低通（1/s），抑制单帧尖峰造成的"撕裂感"
  // 喷氮气 / 释放电量时的容错：增压把纵向力放大，若照常占满摩擦圆，
  // 在发夹弯、回头弯里一边喷一边打方向就必然打滑。这里单独降纵向占用、加侧向上限。
  tireNitroLongMult: 0.55, // 氮气状态下纵向需求折算比例（越小越宽容）
  tireNitroLatBonus: 0.20, // 氮气状态下侧向抓地上限加成（+20%）
  // 漂移中点手刹：摆角加大 + 半径内缩
  driftTapTuck: 0.9, // 侧滑保留比例（<1 → 车身向弯心收）
  driftTapYaw: 0.03, // 车头额外摆角（弧度，约 1.7°）
  // 按住手刹：按时间（毫秒级）持续收半径 + 加摆角
  driftHoldRamp: 1.2, // 从按下到达最大效果的时长（秒）
  driftHoldShrink: 1.2, // 每秒侧滑收束比例（轨迹半径变小）
  driftHoldYaw: 0.07, // 每秒额外车头摆动（弧度）
  driftHoldBumpRate: 14, // 每秒目标角增加（度）
  // 空气动力学（轻量真实版）：F = 0.5·ρ·ClA·v²
  airDensity: 1.225, // 空气密度 kg/m³
  downforceGripGain: 0.30, // 每 1 倍车重的下压力 → 侧向抓地 +30%
  downforceMaxLoad: 1.25, // 下压力/车重 上限，防止极速下抓地无限增长
  downforceDriftMult: 0.5, // 漂移中只吃一半下压力收益，避免高速漂移被"焊"在地上
  aeroDragScale: 0.18, // 风阻收敛强度（保留原有极速手感，0 = 不生效）
  aeroClA: 2.0, // 未登记车型的默认 Cl·A（m²）
  aeroCdA: 1.0, // 未登记车型的默认 Cd·A（m²）
  aeroMass: 1300, // 默认车重 kg（下压力折算车重倍数用）
  // 摩擦圆：纵向力（油门/刹车）占用轮胎抓地圆，剩下的才留给侧向
  frictionCircle: 0.40, // 满油/满刹时侧向抓地折到 sqrt(1-0.4)≈0.77；0 = 关闭
  // 重心转移：纵向加速度在前后轴间转移载荷
  transferRef: 22, // 归一化参考纵向加速度（m/s²）
  transferYaw: 0.16, // 加速推头 / 刹车甩尾的横摆倍率
  transferYawDrift: 0.08, // 漂移中的横摆影响（减半，避免破坏控角）
  transferGrip: 0.06, // 载荷转移对整体侧向抓地的轻微影响
  transferSmooth: 8, // 纵向加速度平滑速度（1/s）
};

// 撞墙只在刚接触时结算一次：<70° 保留 30%，≥70° 保留 10%。
// 持续贴墙不再逐帧扣速，也不锁胎，玩家可以立刻转向并重新加速。
const WALL_TIER = {
  oblique: { friction: 0.22, bounce: 0.10, cooldown: 0.22, align: 0.45 },
  hard: { friction: 0.22, bounce: 0.02, cooldown: 0.45, align: 0.85 },
};

const clamp = THREE.MathUtils.clamp;

// ---------------- 程序化车材质工厂 ----------------
// 只服务程序化车模：车漆用 Physical 清漆层，配合 scene.environment 产生环境反射。
// 真实 GLB 车模自带 PBR 材质，不经过这里（见 attachRealModel）。
function paintMaterial(color, side) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.6,
    roughness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.0,
    side: side || THREE.FrontSide,
  });
}

function glassMaterial(color, side) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.2,
    roughness: 0.08,
    clearcoat: 0.8,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.0,
    side: side || THREE.FrontSide,
  });
}

function carbonMaterial(color) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.35,
    roughness: 0.5,
    clearcoat: 0.45,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.8,
  });
}

function rimMaterial(color, side) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: 0.85,
    roughness: 0.32,
    envMapIntensity: 1.0,
    side: side || THREE.FrontSide,
  });
}

function tireMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x14171d,   // 与碳纤件同色，保持既有测试的深色识别口径
    metalness: 0.0,
    roughness: 0.92,
    envMapIntensity: 0.3,
  });
}

// ---------------- 标志性细节包 ----------------
// 把多种颜色的盒体合并进 1 个顶点色几何：卡钳/前唇共用 1 个 Mesh，
// 每台车只增加 1 个 Mesh，仍落在 28~40 的测试预算内。
const CALIPER_COLOR = 0xff7a1a;
const DETAIL_CARBON = 0x14171d;

function mergeColorBoxes(parts) {
  const pos = [], nor = [], col = [], idx = [];
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  const c = new THREE.Color();
  let base = 0;
  for (const p of parts) {
    const geo = new THREE.BoxGeometry(p.w, p.h, p.d);
    e.set(p.rx || 0, p.ry || 0, p.rz || 0);
    m.makeRotationFromEuler(e);
    m.setPosition(p.x, p.y, p.z);
    geo.applyMatrix4(m);
    const pa = geo.attributes.position.array;
    const na = geo.attributes.normal.array;
    c.set(p.color);
    for (let i = 0; i < pa.length; i += 3) {
      pos.push(pa[i], pa[i + 1], pa[i + 2]);
      nor.push(na[i], na[i + 1], na[i + 2]);
      col.push(c.r, c.g, c.b);
    }
    const ia = geo.index.array;
    for (let i = 0; i < ia.length; i++) idx.push(ia[i] + base);
    base += pa.length / 3;
    geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

// wheelInfo 由 addWheels / addSpokeWheels 记录，保证卡钳与真实轮位、轮径一致
function buildSignatureDetails(wheelInfo) {
  const parts = [];
  for (const w of wheelInfo || []) {
    const r = w.r;
    const d = w.size.d;
    for (const [x, z] of w.positions) {
      // 卡钳贴外轮面、轮心斜后方，透过辐条可见
      parts.push({
        w: r * 0.34, h: r * 0.46, d: r * 0.16,
        x: x - r * 0.46, y: w.size.y + r * 0.30,
        z: z + Math.sign(z || 1) * (d / 2 + 0.03),
        rz: 0.5, color: CALIPER_COLOR,
      });
    }
  }
  // 碳纤前唇小翼：贴在车头两侧，与已有 splitter 同层次
  for (const s of [-1, 1]) {
    parts.push({
      w: 0.42, h: 0.08, d: 0.34,
      x: 2.06, y: 0.15, z: s * 0.72,
      rz: 0.12, color: DETAIL_CARBON,
    });
  }
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.4, roughness: 0.42, envMapIntensity: 0.9,
  });
  const mesh = new THREE.Mesh(mergeColorBoxes(parts), mat);
  mesh.name = 'signatureDetails';
  return mesh;
}

// ================= 车型类别与程序化剪影 =================
// 38 台车曾经共用同一个方块车模，只有 color/accent 两个颜色不同。
// 这里按真实车型类别定义 6 套剪影，让"方程式 / 勒芒原型 / GT / 超跑 / 经典跑车 / 楔形概念"
// 在侧视轮廓上一眼可辨。全部为 Box/Cylinder 基础几何自研，零外部素材。
//
// 注意：car.js 在 cars.js 之前加载（见 build-single.mjs 的 ORDER），
// 所以类别定义必须放在本文件，id→type 的映射放在 cars.js，避免循环依赖。
export const CAR_TYPES = {
  formula: { cn: '方程式' },
  lmp: { cn: '勒芒原型' },
  gt: { cn: 'GT赛车' },
  hypercar: { cn: '超跑' },
  sport: { cn: '经典跑车' },
  wedge: { cn: '楔形概念' },
};

// 由车辆 id 派生的确定性微调，让同类车也不撞衫（不用随机数，保证可复现、可测试）
function idTweak(id, variant) {
  // 由"同类内序号"派生，而不是 hash：序号在同类内唯一，
  // 翼宽(v%5) 与倾角档(floor(v/5)) 构成进位关系，前 15 个变体两两不同。
  const v = (variant | 0) || 0;
  return {
    wingScale: 1 + ((v % 5) - 2) * 0.04,        // 尾翼宽度 ±8%
    wingTilt: ((Math.floor(v / 5) % 3) - 1) * 0.05, // 每 5 台换一档倾角
    stripes: 1 + (v % 3),                        // 涂装条纹 1~3 条
  };
}

function box(g, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

// 圆柱胎 + 独立轮毂色块。前轮包一层 pivot Group：
// 转向代码(car.js 同步网格段) 对 frontWheels 里的对象赋 rotation.y，
// 包 pivot 后轮胎自身的 rotation.x（把圆柱轴放横）不会与转向角冲突。
function addWheels(ctx, positions, size) {
  const r = size.h / 2;                       // 以原方块厚度为轮径
  if (ctx.wheelInfo) ctx.wheelInfo.push({ positions, size, r });
  const tireGeo = new THREE.CylinderGeometry(r, r, size.d, 14);
  const hubGeo = new THREE.CylinderGeometry(r * 0.55, r * 0.55, size.d + 0.02, 10);
  positions.forEach(([x, z], i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, size.y, z);
    const tire = new THREE.Mesh(tireGeo, ctx.tireMat || ctx.darkMat);
    tire.rotation.x = Math.PI / 2;
    tire.name = 'wheel';
    const hub = new THREE.Mesh(hubGeo, ctx.hubMat || ctx.accentMat);
    hub.rotation.x = Math.PI / 2;
    hub.name = 'hub';
    pivot.add(tire);
    pivot.add(hub);
    ctx.g.add(pivot);
    if (i < 2) ctx.frontWheels.push(pivot);
  });
}

// 空气动力学细节：扩散器 / 侧裙 / 尾翼端板 / 前铲 / 车顶进气口。
// 均为基础几何自研，参考真实赛车的部件布局而非复制素材。
function addAeroDetails(ctx, opts) {
  const { g, darkMat } = ctx;
  const o = opts || {};
  // 尾部扩散器：主体 + 两条竖鳍
  const diff = box(g, 0.42, 0.2, 1.5, -2.08, 0.24, 0, darkMat);
  diff.name = 'diffuser';
  diff.rotation.z = 0.12;
  box(g, 0.3, 0.16, 0.04, -2.05, 0.24, 0.35, darkMat);
  box(g, 0.3, 0.16, 0.04, -2.05, 0.24, -0.35, darkMat);
  if (o.sideSkirt) {
    const z = o.skirtZ || 0.99;
    box(g, 2.4, 0.1, 0.08, 0, 0.16, z, darkMat).name = 'sideSkirt';
    box(g, 2.4, 0.1, 0.08, 0, 0.16, -z, darkMat).name = 'sideSkirt';
  }
  if (o.endplates) {
    const e = o.endplates;
    box(g, 0.4, 0.18, 0.04, e.x, e.y, e.z, darkMat).name = 'wingEndplate';
    box(g, 0.4, 0.18, 0.04, e.x, e.y, -e.z, darkMat).name = 'wingEndplate';
  }
  if (o.splitter) box(g, 0.4, 0.05, o.splitter, 2.15, 0.14, 0, darkMat);
  if (o.roofIntake) box(g, 0.4, 0.1, 0.5, o.roofIntake.x, o.roofIntake.y, 0, darkMat);
}

function addStripes(count, mk) {
  for (let i = 0; i < count; i++) mk(i, (i - (count - 1) / 2));
}

// ---- 方程式：开轮 + 细鼻锥 + 全场最宽前翼 + 双层尾翼 ----
function buildFormula(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;
  box(g, 3.4, 0.34, 0.85, 0, 0.42, 0, bodyMat);
  box(g, 1.5, 0.16, 0.28, 1.55, 0.42, 0, bodyMat);
  box(g, 0.45, 0.05, 2.3, 2.2, 0.16, 0, darkMat);
  box(g, 0.45, 0.2, 0.05, 2.2, 0.22, 1.12, darkMat).name = 'wingEndplate';
  box(g, 0.45, 0.2, 0.05, 2.2, 0.22, -1.12, darkMat).name = 'wingEndplate';
  box(g, 0.5, 0.05, 1.9 * tw.wingScale, -1.95, 1.0, 0, darkMat).rotation.z = tw.wingTilt;
  box(g, 0.35, 0.04, 1.7 * tw.wingScale, -2.0, 1.12, 0, darkMat);
  box(g, 0.55, 0.28, 0.05, -1.95, 1.0, 0.92, darkMat).name = 'wingEndplate';
  box(g, 0.55, 0.28, 0.05, -1.95, 1.0, -0.92, darkMat).name = 'wingEndplate';
  box(g, 0.65, 0.26, 0.55, -0.35, 0.68, 0, glassMat);
  box(g, 0.25, 0.28, 0.3, -0.75, 0.62, 0, darkMat);
  addStripes(tw.stripes, (i, off) => {
    box(g, 2.6, 0.03, 0.1, 0.3, 0.6, off * 0.16, accentMat);
  });
  addWheels(ctx, [[1.35, 1.08], [1.35, -1.08], [-1.35, 1.08], [-1.35, -1.08]],
    { w: 0.85, h: 0.52, d: 0.34, y: 0.32 });
  [[1.35, 0.62], [1.35, -0.62], [-1.35, 0.62], [-1.35, -0.62]].forEach(([x, z]) => {
    box(g, 0.5, 0.04, 0.5, x, 0.45, z, darkMat);
  });
  addAeroDetails(ctx, { sideSkirt: true, skirtZ: 0.46 });
}

// ---- 勒芒原型：垂直尾鳍 + 封闭轮拱 + 长尾 + 水滴舱 ----
function buildLmp(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;
  box(g, 4.3, 0.42, 1.95, 0, 0.4, 0, bodyMat);
  box(g, 1.2, 0.28, 1.55, -1.65, 0.36, 0, bodyMat);
  box(g, 1.1, 0.45, 0.06, -1.3, 0.72, 0, darkMat);
  box(g, 0.35, 0.07, 1.85 * tw.wingScale, -2.05, 0.82, 0, darkMat).rotation.z = tw.wingTilt;
  box(g, 0.08, 0.3, 0.08, -2.05, 0.62, 0.6, darkMat);
  box(g, 0.08, 0.3, 0.08, -2.05, 0.62, -0.6, darkMat);
  box(g, 1.5, 0.38, 1.05, 0.15, 0.72, 0, glassMat);
  [[1.4, 0.98], [1.4, -0.98], [-1.4, 0.98], [-1.4, -0.98]].forEach(([x, z]) => {
    box(g, 1.05, 0.32, 0.42, x, 0.4, z, bodyMat).name = 'fender';
  });
  box(g, 0.25, 0.14, 0.7, 2.28, 0.45, 0, darkMat);
  addStripes(tw.stripes, (i, off) => {
    box(g, 3.6, 0.03, 0.12, 0, 0.62, off * 0.2, accentMat);
  });
  addWheels(ctx, [[1.4, 1.02], [1.4, -1.02], [-1.42, 1.05], [-1.42, -1.05]],
    { w: 1.0, h: 0.46, d: 0.44, y: 0.3 });
  addAeroDetails(ctx, {
    sideSkirt: true, endplates: { x: -2.05, y: 0.82, z: 0.9 * tw.wingScale },
    roofIntake: { x: 0.2, y: 0.95 },
  });
}

// ---- GT 赛车：高立柱尾翼 + 前铲 + 宽体轮眉 + 侧裙 ----
function buildGt(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;
  box(g, 4.2, 0.5, 1.95, 0, 0.46, 0, bodyMat);
  box(g, 0.08, 0.55, 0.1, -1.95, 0.72, 0.55, darkMat);
  box(g, 0.08, 0.55, 0.1, -1.95, 0.72, -0.55, darkMat);
  box(g, 0.45, 0.07, 2.05 * tw.wingScale, -1.95, 1.05, 0, darkMat).rotation.z = tw.wingTilt;
  box(g, 0.5, 0.06, 2.05, 2.15, 0.13, 0, darkMat);
  [[1.4, 1.02], [1.4, -1.02], [-1.4, 1.02], [-1.4, -1.02]].forEach(([x, z]) => {
    box(g, 1.15, 0.18, 0.28, x, 0.52, z, bodyMat).name = 'fender';
  });
  box(g, 1.7, 0.44, 1.35, -0.1, 0.82, 0, glassMat);
  box(g, 2.6, 0.12, 0.08, 0, 0.14, 0.99, darkMat).name = 'sideSkirt';
  box(g, 2.6, 0.12, 0.08, 0, 0.14, -0.99, darkMat).name = 'sideSkirt';
  addStripes(tw.stripes, (i, off) => {
    box(g, 3.7, 0.04, 0.16, 0.1, 0.72, off * 0.28, accentMat);
  });
  addWheels(ctx, [[1.4, 1.02], [1.4, -1.02], [-1.42, 1.05], [-1.42, -1.05]],
    { w: 1.0, h: 0.46, d: 0.44, y: 0.3 });
  addAeroDetails(ctx, {
    endplates: { x: -1.95, y: 1.05, z: 1.0 * tw.wingScale },
    roofIntake: { x: -0.1, y: 1.06 },
  });
}

// ---- 超跑（基准类）：隐藏式矮翼 + 引擎盖散热口 + 侧进气口 ----
function buildHypercar(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;
  box(g, 4.2, 0.5, 1.9, 0, 0.45, 0, bodyMat);
  box(g, 1.2, 0.34, 1.5, 1.7, 0.36, 0, bodyMat);
  box(g, 1.0, 0.34, 1.75, -1.7, 0.36, 0, bodyMat);
  box(g, 1.6, 0.42, 1.3, -0.15, 0.78, 0, glassMat);
  box(g, 0.4, 0.08, 1.55 * tw.wingScale, -2.0, 0.72, 0, darkMat).rotation.z = tw.wingTilt;
  box(g, 0.9, 0.05, 0.9, -1.2, 0.63, 0, darkMat);
  box(g, 0.5, 0.18, 0.06, -0.7, 0.45, 0.96, darkMat);
  box(g, 0.5, 0.18, 0.06, -0.7, 0.45, -0.96, darkMat);
  addStripes(tw.stripes, (i, off) => {
    box(g, 3.9, 0.05, 0.2, 0, 0.72, off * 0.3, accentMat);
  });
  addWheels(ctx, [[1.4, 1.02], [1.4, -1.02], [-1.42, 1.05], [-1.42, -1.05]],
    { w: 1.0, h: 0.46, d: 0.44, y: 0.3 });
  addAeroDetails(ctx, {
    sideSkirt: true, endplates: { x: -2.0, y: 0.72, z: 0.75 * tw.wingScale },
    splitter: 1.9, roofIntake: { x: -0.2, y: 1.02 },
  });
}

// ---- 经典跑车：直立座舱 + 小鸭尾 + 长引擎盖 ----
function buildSport(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;
  box(g, 4.0, 0.55, 1.85, 0, 0.5, 0, bodyMat);
  box(g, 1.4, 0.32, 1.55, 1.6, 0.44, 0, bodyMat);
  box(g, 1.9, 0.5, 1.4, -0.25, 0.88, 0, glassMat);
  box(g, 0.35, 0.07, 1.45 * tw.wingScale, -1.98, 0.68, 0, bodyMat).rotation.z = tw.wingTilt;
  addStripes(tw.stripes, (i, off) => {
    box(g, 3.4, 0.04, 0.12, 0, 0.79, off * 0.24, accentMat);
  });
  // 经典跑车专属补足：保险杠分件、A 柱、后视镜、进气格栅、双排气
  box(g, 0.3, 0.22, 1.8, 2.05, 0.32, 0, bodyMat);            // 前保险杠
  box(g, 0.3, 0.24, 1.85, -2.02, 0.34, 0, bodyMat);         // 后保险杠
  box(g, 0.08, 0.42, 0.06, 0.5, 0.86, 0.62, bodyMat);       // A 柱
  box(g, 0.08, 0.42, 0.06, 0.5, 0.86, -0.62, bodyMat);
  box(g, 0.16, 0.08, 0.12, 0.45, 0.82, 0.78, bodyMat);      // 后视镜
  box(g, 0.16, 0.08, 0.12, 0.45, 0.82, -0.78, bodyMat);
  box(g, 0.1, 0.12, 0.8, 2.3, 0.36, 0, darkMat);            // 进气格栅
  box(g, 0.18, 0.08, 0.08, -2.2, 0.2, 0.5, darkMat);        // 排气管
  box(g, 0.18, 0.08, 0.08, -2.2, 0.2, -0.5, darkMat);
  addWheels(ctx, [[1.4, 1.02], [1.4, -1.02], [-1.42, 1.05], [-1.42, -1.05]],
    { w: 1.0, h: 0.46, d: 0.44, y: 0.3 });
  addAeroDetails(ctx, { sideSkirt: true, splitter: 1.85 });
}

// ---- 楔形概念：前低后高 + 刀锋腰线 + 尾部扩散器槽 ----
function buildWedge(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;
  box(g, 2.2, 0.3, 1.85, 1.05, 0.32, 0, bodyMat);
  box(g, 2.0, 0.6, 1.9, -1.05, 0.5, 0, bodyMat);
  box(g, 1.25, 0.34, 1.1, -0.6, 0.86, 0, glassMat);
  const l = box(g, 3.4, 0.05, 0.05, 0, 0.62, 0.94, accentMat); l.rotation.z = -0.09;
  const r = box(g, 3.4, 0.05, 0.05, 0, 0.62, -0.94, accentMat); r.rotation.z = -0.09;
  box(g, 0.45, 0.22, 1.6, -2.05, 0.28, 0, darkMat);
  box(g, 0.35, 0.06, 1.8 * tw.wingScale, -1.95, 0.82, 0, darkMat).rotation.z = tw.wingTilt;
  // 车顶拉花：数量随 id 变化，避免楔形类内部涂装完全一致
  addStripes(tw.stripes, (i, off) => {
    box(g, 1.6, 0.04, 0.14, -0.9, 0.81, off * 0.26, accentMat);
  });
  addWheels(ctx, [[1.4, 1.02], [1.4, -1.02], [-1.42, 1.05], [-1.42, -1.05]],
    { w: 1.0, h: 0.46, d: 0.44, y: 0.3 });
  addAeroDetails(ctx, {
    sideSkirt: true, skirtZ: 0.95, endplates: { x: -1.95, y: 0.82, z: 0.88 * tw.wingScale },
    splitter: 1.85, roofIntake: { x: -0.6, y: 1.05 },
  });
}

// ---- 截面函数：一个 YZ 平面上的"汽车断面" ----
// 不是简单椭圆，而是带肩线的断面：
//   y / hT / hB  截面中心与上、下半高
//   w            肩线（最宽处）半宽
//   wTop / wBot  车顶、门槛处的半宽（比肩部窄 → 有侧倾、有收腰）
//   p            超椭圆指数，2 = 椭圆，越大越方正（肩平、侧直），实车约 3~3.5
//   q            宽度沿高度的收窄指数
//   z            截面横向偏移（做单侧件，如飞扶壁）
// 传 {x, y, w, h} 而无 wTop/wBot 时退化为原椭圆截面，其余车型逐顶点不变。
function loftPoint(st, a) {
  const e = 2 / (st.p || 2);
  const c = Math.cos(a);
  const si = Math.sin(a);
  const sp = Math.sign(si) * Math.pow(Math.abs(si), e);
  const cp = Math.sign(c) * Math.pow(Math.abs(c), e);
  const hT = st.hT != null ? st.hT : st.h;
  const hB = st.hB != null ? st.hB : st.h;
  const wTop = st.wTop != null ? st.wTop : st.w;
  const wBot = st.wBot != null ? st.wBot : st.w;
  const q = st.q || 1.6;
  const W = st.w - (st.w - wTop) * Math.pow(Math.max(0, sp), q)
    - (st.w - wBot) * Math.pow(Math.max(0, -sp), q);
  return [
    st.y + (si >= 0 ? hT : hB) * sp,
    W * cp + (st.z || 0),
  ];
}

// 平滑车壳放样：stations 从车尾排到车头，站与站之间用四边形连成连续曲面。
// 这样车头收尖、腰线过渡都是连续的，不会出现一段段阶梯盒。
function loftHull(stations, mat, radial) {
  const seg = radial || 16;
  const verts = [];
  const idx = [];
  const n = stations.length;

  for (let s = 0; s < n; s++) {
    const st = stations[s];
    for (let i = 0; i < seg; i++) {
      const [y, z] = loftPoint(st, (i / seg) * Math.PI * 2);
      verts.push(st.x, y, z);
    }
  }
  for (let s = 0; s < n - 1; s++) {
    for (let i = 0; i < seg; i++) {
      const a = s * seg + i;
      const b = s * seg + ((i + 1) % seg);
      const c = (s + 1) * seg + ((i + 1) % seg);
      const d = (s + 1) * seg + i;
      idx.push(a, d, b, b, d, c);
    }
  }
  // 首尾封口
  const frontC = verts.length / 3;
  verts.push(stations[n - 1].x, stations[n - 1].y, stations[n - 1].z || 0);
  const rearC = verts.length / 3;
  verts.push(stations[0].x, stations[0].y, stations[0].z || 0);
  for (let i = 0; i < seg; i++) {
    const a = (n - 1) * seg + i;
    const b = (n - 1) * seg + ((i + 1) % seg);
    idx.push(frontC, b, a);
    idx.push(rearC, i, (i + 1) % seg);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'hull';
  return mesh;
}

// ---- 柯尼赛格 Jesko：白色平滑车身 + 荧光绿点缀 + 双层大尾翼 ----
// 车身与座舱用放样曲面生成，保证车头收尖与腰线过渡连续；
// 尾翼、前铲、侧裙、扩散器仍是独立硬质件，符合实车的分件关系。
function buildJesko(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat, tw } = ctx;

  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：从低矮车尾平滑过渡到尖鼻
  g.add(loftHull([
    { x: -2.28, y: 0.56, w: 0.50, h: 0.09 },
    { x: -2.10, y: 0.56, w: 0.80, h: 0.17 },
    { x: -1.75, y: 0.55, w: 0.95, h: 0.22 },
    { x: -1.20, y: 0.54, w: 0.96, h: 0.24 },
    { x: -0.55, y: 0.53, w: 0.92, h: 0.25 },
    { x: 0.15, y: 0.52, w: 0.90, h: 0.26 },
    { x: 0.75, y: 0.51, w: 0.92, h: 0.25 },
    { x: 1.30, y: 0.49, w: 0.86, h: 0.22 },
    { x: 1.72, y: 0.47, w: 0.72, h: 0.18 },
    { x: 2.02, y: 0.45, w: 0.52, h: 0.13 },
    { x: 2.24, y: 0.435, w: 0.29, h: 0.085 },
    { x: 2.38, y: 0.43, w: 0.09, h: 0.04 },
  ], hullMat, 16));

  // 座舱：水滴形放样，与车壳自然融合
  g.add(loftHull([
    { x: -1.05, y: 0.79, w: 0.40, h: 0.06 },
    { x: -0.72, y: 0.84, w: 0.54, h: 0.14 },
    { x: -0.22, y: 0.86, w: 0.58, h: 0.17 },
    { x: 0.28, y: 0.86, w: 0.56, h: 0.16 },
    { x: 0.70, y: 0.83, w: 0.45, h: 0.11 },
    { x: 1.00, y: 0.79, w: 0.26, h: 0.055 },
  ], canopyMat, 16));

  // 大灯：贴合尖鼻的细长 LED 条
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d0 });
  [-1, 1].forEach((s) => {
    box(g, 0.05, 0.08, 0.20, 2.27, 0.47, s * 0.255, headMat);
  });

  // 引擎盖荧光绿 U 形饰线 + 车顶中央拉花
  box(g, 0.80, 0.03, 0.05, 1.28, 0.725, 0.30, accentMat);
  box(g, 0.80, 0.03, 0.05, 1.28, 0.725, -0.30, accentMat);
  box(g, 0.26, 0.03, 0.60, 1.66, 0.70, 0, accentMat);
  box(g, 1.05, 0.025, 0.055, 0.00, 1.015, 0, accentMat);

  // 前铲：短而宽，只在前缘探出一点，边缘一圈绿唇
  box(g, 0.38, 0.05, 2.08, 2.06, 0.13, 0, darkMat).name = 'splitter';
  box(g, 0.07, 0.045, 1.50, 2.27, 0.125, 0, accentMat);
  box(g, 0.28, 0.05, 0.36, 1.92, 0.30, 0.94, darkMat).rotation.z = 0.18;
  box(g, 0.28, 0.05, 0.36, 1.92, 0.30, -0.94, darkMat).rotation.z = 0.18;

  // 侧进气口：贴着车壳的黑色内凹面
  box(g, 1.40, 0.26, 0.06, -0.42, 0.50, 0.93, darkMat).name = 'sideIntake';
  box(g, 1.40, 0.26, 0.06, -0.42, 0.50, -0.93, darkMat).name = 'sideIntake';
  // 侧裙与绿色腰线
  box(g, 2.30, 0.09, 0.08, -0.05, 0.16, 0.95, darkMat).name = 'sideSkirt';
  box(g, 2.30, 0.09, 0.08, -0.05, 0.16, -0.95, darkMat).name = 'sideSkirt';
  box(g, 2.00, 0.025, 0.045, -0.05, 0.225, 0.965, accentMat);
  box(g, 2.00, 0.025, 0.045, -0.05, 0.225, -0.965, accentMat);
  // 双层大尾翼：主翼 + 上层小翼 + 端板 + 双支柱
  const w1 = box(g, 0.62, 0.06, 2.12 * tw.wingScale, -2.12, 1.24, 0, darkMat);
  w1.rotation.z = 0.12 + tw.wingTilt;
  const w2 = box(g, 0.34, 0.05, 1.88 * tw.wingScale, -2.30, 1.36, 0, darkMat);
  w2.rotation.z = 0.20 + tw.wingTilt;
  [-1, 1].forEach((s) => {
    box(g, 0.78, 0.32, 0.05, -2.18, 1.26, s * 1.02 * tw.wingScale, darkMat).name = 'wingEndplate';
    box(g, 0.09, 0.52, 0.11, -1.98, 1.00, s * 0.48, darkMat);
  });
  // 引擎盖中央稳定鳍
  box(g, 0.68, 0.14, 0.04, -1.62, 0.82, 0, darkMat);

  // 尾部扩散器与四片竖鳍
  box(g, 0.44, 0.22, 1.58, -2.14, 0.25, 0, darkMat).name = 'diffuser';
  [-0.54, -0.18, 0.18, 0.54].forEach((z) => {
    box(g, 0.32, 0.19, 0.04, -2.10, 0.25, z, darkMat);
  });
  // 贯穿式尾灯
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
  box(g, 0.05, 0.09, 1.10, -2.29, 0.62, 0, tailMat);

  // 轮组：大直径宽胎，轮毂沿用 accent（绿）
  addWheels(ctx, [[1.30, 1.06], [1.30, -1.06], [-1.42, 1.10], [-1.42, -1.10]],
    { w: 1.10, h: 0.68, d: 0.54, y: 0.40 });
}

// 贴体采样：给定主壳放样站点，求 (x, y) 处椭圆截面的 |z|。
// 用于把腰线 / 饰条精确铺在放样曲面上，而不是悬空的平板。
function hullSideZ(stations, x, y) {
  let a = stations[0];
  let b = stations[stations.length - 1];
  for (let i = 0; i < stations.length - 1; i++) {
    if (x >= stations[i].x && x <= stations[i + 1].x) {
      a = stations[i]; b = stations[i + 1]; break;
    }
  }
  const span = b.x - a.x || 1;
  const t = clamp((x - a.x) / span, 0, 1);
  const yc = a.y + (b.y - a.y) * t;
  const h = a.h + (b.h - a.h) * t;
  const w = a.w + (b.w - a.w) * t;
  const k = h > 1e-6 ? clamp((y - yc) / h, -1, 1) : 0;
  return w * Math.sqrt(Math.max(0, 1 - k * k));
}

// ---- 布加迪 Chiron：车展棚拍正侧图还原 ----
// 长前悬、低矮水滴座舱、饱满后轮拱；最醒目的银色 C 形腰线贴主壳曲面生成。
// 尾翼按照片的收起状态做低矮鸭尾（不是大尾翼）。
function buildChiron(ctx) {
  const { g, bodyMat, darkMat, glassMat } = ctx;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  const hull = [
    { x: -2.34, y: 0.58, w: 0.34, h: 0.06 },
    { x: -2.16, y: 0.57, w: 0.72, h: 0.15 },
    { x: -1.92, y: 0.56, w: 0.92, h: 0.21 },
    { x: -1.45, y: 0.55, w: 1.00, h: 0.25 },
    { x: -0.85, y: 0.54, w: 0.97, h: 0.25 },
    { x: -0.20, y: 0.53, w: 0.94, h: 0.24 },
    { x: 0.42, y: 0.52, w: 0.92, h: 0.23 },
    { x: 1.02, y: 0.50, w: 0.95, h: 0.23 },
    { x: 1.55, y: 0.48, w: 0.86, h: 0.20 },
    { x: 1.95, y: 0.46, w: 0.66, h: 0.16 },
    { x: 2.22, y: 0.44, w: 0.40, h: 0.10 },
    { x: 2.36, y: 0.43, w: 0.13, h: 0.045 },
  ];
  g.add(loftHull(hull, hullMat, 20));

  // 座舱：低矮水滴，尾部与后舱盖平顺衔接
  g.add(loftHull([
    { x: -1.35, y: 0.79, w: 0.34, h: 0.035 },
    { x: -1.05, y: 0.83, w: 0.54, h: 0.10 },
    { x: -0.62, y: 0.86, w: 0.63, h: 0.13 },
    { x: -0.10, y: 0.87, w: 0.63, h: 0.13 },
    { x: 0.38, y: 0.84, w: 0.56, h: 0.11 },
    { x: 0.78, y: 0.79, w: 0.36, h: 0.06 },
  ], canopyMat, 20));

  // 银色 C 形腰线：沿主壳曲面采样成细管，两侧各一条
  const clineMat = new THREE.MeshBasicMaterial({ color: 0xdde7f5 });
  [-1, 1].forEach((s) => {
    const pts = [
      [1.00, 0.60], [0.80, 0.47], [0.30, 0.40], [-0.30, 0.40],
      [-0.85, 0.47], [-1.25, 0.57], [-1.55, 0.70],
    ].map(([x, y]) => new THREE.Vector3(x, y, s * (hullSideZ(hull, x, y) + 0.022)));
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.034, 5, false),
      clineMat
    );
    tube.name = 'sideCline';
    g.add(tube);
  });

  // 大灯：贴合鼻锥顶面的横向 LED 灯带
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4d6 });
  [-1, 1].forEach((s) => {
    box(g, 0.10, 0.045, 0.34, 2.06, 0.585, s * 0.40, headMat);
  });

  // 中央马蹄形格栅：开口 + 两条竖筋
  box(g, 0.06, 0.12, 0.30, 2.33, 0.385, 0, darkMat);
  [-1, 1].forEach((s) => {
    box(g, 0.07, 0.14, 0.035, 2.31, 0.40, s * 0.16, darkMat);
  });
  // 前保险杠下方横向进气口
  box(g, 0.10, 0.10, 1.32, 2.24, 0.31, 0, darkMat);

  // 尾部：贯穿灯带 + 中置双排气 + 扩散器
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
  box(g, 0.04, 0.055, 1.26, -2.20, 0.655, 0, tailMat);
  const pipeGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.12, 12);
  [-1, 1].forEach((s) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.27, 0.40, s * 0.17);
    g.add(p);
  });
  box(g, 0.34, 0.16, 1.26, -2.18, 0.25, 0, darkMat).name = 'diffuser';
  [-0.36, 0.36].forEach((z) => {
    box(g, 0.30, 0.15, 0.04, -2.14, 0.25, z, darkMat);
  });

  // 收起状态的尾翼：贴合尾箱的鸭尾 + 小端板
  const wing = box(g, 0.34, 0.05, 1.68, -2.14, 0.70, 0, darkMat);
  wing.rotation.z = 0.04;
  [-1, 1].forEach((s) => {
    box(g, 0.26, 0.06, 0.03, -2.14, 0.715, s * 0.82, darkMat).name = 'wingEndplate';
  });

  // 侧裙
  box(g, 2.10, 0.09, 0.07, -0.20, 0.18, 0.94, darkMat).name = 'sideSkirt';
  box(g, 2.10, 0.09, 0.07, -0.20, 0.18, -0.94, darkMat).name = 'sideSkirt';

  // 轮组：少辐银圈，蓝车配银线
  addWheels(ctx, [[1.16, 1.04], [1.16, -1.04], [-1.36, 1.06], [-1.36, -1.06]],
    { w: 1.0, h: 0.66, d: 0.50, y: 0.37 });
}

// ---- 保时捷 911 Turbo S（992）：车尾实拍 + 前 45° 实拍还原 ----
// 圆灯隆起的翼子板、连续下滑的 911 车顶弧线、贯穿式尾灯、纵向散热鳍、
// 双柱升起尾翼，以及前后各一对椭圆排气。
function buildTurbos(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat } = ctx;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  const hull = [
    { x: -2.30, y: 0.52, w: 0.30, h: 0.05 },
    { x: -2.12, y: 0.52, w: 0.68, h: 0.14 },
    { x: -1.88, y: 0.53, w: 0.92, h: 0.22 },
    { x: -1.42, y: 0.54, w: 1.00, h: 0.27 },
    { x: -0.90, y: 0.53, w: 0.98, h: 0.27 },
    { x: -0.30, y: 0.51, w: 0.90, h: 0.24 },
    { x: 0.30, y: 0.49, w: 0.87, h: 0.23 },
    { x: 0.95, y: 0.47, w: 0.93, h: 0.24 },
    { x: 1.55, y: 0.45, w: 0.84, h: 0.20 },
    { x: 1.95, y: 0.43, w: 0.64, h: 0.15 },
    { x: 2.20, y: 0.41, w: 0.38, h: 0.09 },
    { x: 2.34, y: 0.40, w: 0.12, h: 0.04 },
  ];
  g.add(loftHull(hull, hullMat, 20));

  // 座舱：911 的连续弧顶，后窗一路滑到发动机盖
  g.add(loftHull([
    { x: -1.60, y: 0.72, w: 0.34, h: 0.03 },
    { x: -1.30, y: 0.80, w: 0.55, h: 0.09 },
    { x: -0.85, y: 0.88, w: 0.63, h: 0.17 },
    { x: -0.40, y: 0.93, w: 0.64, h: 0.21 },
    { x: 0.10, y: 0.92, w: 0.60, h: 0.20 },
    { x: 0.55, y: 0.86, w: 0.50, h: 0.13 },
    { x: 0.92, y: 0.78, w: 0.26, h: 0.05 },
  ], canopyMat, 20));

  // 车顶玻璃面板：与照片里深色车顶一致，也补齐屋顶高度
  box(g, 0.50, 0.02, 0.58, -0.25, 1.13, 0, glassMat);

  // 圆形大灯：隆起在翼子板顶上（911 的标志）
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
  const lensGeo = new THREE.SphereGeometry(0.135, 14, 10);
  [-1, 1].forEach((s) => {
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(1.70, 0.60, s * 0.63);
    lens.scale.set(1, 0.85, 1.15);
    lens.name = 'headlight';
    g.add(lens);
  });

  // 前保险杠三段进气 + 前唇
  [-1, 1].forEach((s) => box(g, 0.12, 0.16, 0.38, 2.02, 0.30, s * 0.55, darkMat));
  box(g, 0.08, 0.12, 0.50, 2.08, 0.28, 0, darkMat);
  box(g, 0.18, 0.04, 1.58, 2.10, 0.23, 0, darkMat);

  // 发动机舱盖：底板 + 纵向散热鳍
  box(g, 0.46, 0.03, 0.95, -1.72, 0.695, 0, darkMat);
  for (let i = 0; i < 4; i++) {
    box(g, 0.02, 0.025, 0.88, -1.88 + i * 0.10, 0.715, 0, darkMat);
  }

  // 贯穿式尾灯 + 下方黑色字标带
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
  box(g, 0.04, 0.06, 1.20, -2.24, 0.575, 0, tailMat);
  box(g, 0.03, 0.05, 1.02, -2.25, 0.515, 0, darkMat);

  // 双柱升起尾翼
  const wing = box(g, 0.34, 0.05, 1.72, -1.98, 0.84, 0, darkMat);
  wing.rotation.z = 0.07;
  [-1, 1].forEach((s) => box(g, 0.12, 0.24, 0.10, -1.94, 0.75, s * 0.42, darkMat));

  // 四出排气（每侧两个椭圆口）
  const pipeGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.10, 12);
  [-0.56, -0.36, 0.36, 0.56].forEach((z) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.29, 0.29, z);
    g.add(p);
  });
  box(g, 0.28, 0.14, 0.96, -2.20, 0.22, 0, darkMat).name = 'diffuser';

  // 后翼子板进气口（Turbo 的侧进气）
  [-1, 1].forEach((s) => box(g, 0.28, 0.16, 0.05, -1.08, 0.58, s * 0.965, darkMat));
  // 侧裙
  box(g, 1.90, 0.08, 0.06, -0.10, 0.17, 0.93, darkMat).name = 'sideSkirt';
  box(g, 1.90, 0.08, 0.06, -0.10, 0.17, -0.93, darkMat).name = 'sideSkirt';

  addWheels(ctx, [[1.24, 1.02], [1.24, -1.02], [-1.34, 1.05], [-1.34, -1.05]],
    { w: 1.0, h: 0.66, d: 0.48, y: 0.37 });
}

// ---- 法拉利 SF90 XX Stradale：前脸实拍还原（银车身 + 橙色点缀）----
// 双舱盖散热口、横向细长 LED 灯、贯穿式黑色前铲与风幕、橙色拖车钩，
// 尾部固定大翼（橙色端板）配高置排气。
function buildSf90xx(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat } = ctx;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  const hull = [
    { x: -2.28, y: 0.60, w: 0.36, h: 0.07 },
    { x: -2.10, y: 0.58, w: 0.74, h: 0.16 },
    { x: -1.85, y: 0.57, w: 0.94, h: 0.22 },
    { x: -1.40, y: 0.55, w: 1.00, h: 0.25 },
    { x: -0.85, y: 0.53, w: 0.96, h: 0.24 },
    { x: -0.20, y: 0.51, w: 0.92, h: 0.23 },
    { x: 0.40, y: 0.49, w: 0.90, h: 0.22 },
    { x: 0.98, y: 0.46, w: 0.94, h: 0.22 },
    { x: 1.50, y: 0.43, w: 0.85, h: 0.18 },
    { x: 1.92, y: 0.40, w: 0.65, h: 0.13 },
    { x: 2.18, y: 0.37, w: 0.42, h: 0.08 },
    { x: 2.32, y: 0.35, w: 0.16, h: 0.04 },
  ];
  g.add(loftHull(hull, hullMat, 20));

  // 座舱：中置引擎布局的前移驾驶舱
  g.add(loftHull([
    { x: -1.20, y: 0.80, w: 0.38, h: 0.04 },
    { x: -0.85, y: 0.85, w: 0.57, h: 0.10 },
    { x: -0.35, y: 0.88, w: 0.62, h: 0.14 },
    { x: 0.15, y: 0.87, w: 0.59, h: 0.13 },
    { x: 0.60, y: 0.82, w: 0.47, h: 0.09 },
    { x: 0.95, y: 0.76, w: 0.26, h: 0.045 },
  ], canopyMat, 20));

  // 舱盖双散热口（照片里是与车身同色的橙色开口）
  [-1, 1].forEach((s) => {
    const v = box(g, 0.26, 0.025, 0.20, 1.52, 0.615, s * 0.26, accentMat);
    v.rotation.z = -0.06;
  });

  // 横向细长 LED 大灯
  const headMat = new THREE.MeshBasicMaterial({ color: 0xf2f8ff });
  [-1, 1].forEach((s) => {
    box(g, 0.07, 0.035, 0.26, 2.10, 0.455, s * 0.48, headMat);
  });

  // 黑色贯穿前铲 + 两侧风幕 + 橙色拖车钩
  box(g, 0.32, 0.05, 1.95, 2.05, 0.26, 0, darkMat).name = 'splitter';
  [-1, 1].forEach((s) => box(g, 0.18, 0.16, 0.05, 2.12, 0.29, s * 0.72, darkMat));
  box(g, 0.12, 0.07, 0.12, 2.29, 0.31, 0, accentMat);

  // 侧进气 + 侧裙
  [-1, 1].forEach((s) => box(g, 0.55, 0.22, 0.06, -1.00, 0.54, s * 0.95, darkMat));
  box(g, 1.95, 0.09, 0.07, -0.15, 0.17, 0.94, darkMat).name = 'sideSkirt';
  box(g, 1.95, 0.09, 0.07, -0.15, 0.17, -0.94, darkMat).name = 'sideSkirt';

  // 尾部固定大翼：双柱 + 橙色端板
  const wing = box(g, 0.36, 0.05, 1.95, -1.98, 1.02, 0, darkMat);
  wing.rotation.z = 0.06;
  [-1, 1].forEach((s) => {
    box(g, 0.10, 0.30, 0.10, -1.92, 0.88, s * 0.50, darkMat);
    box(g, 0.36, 0.16, 0.04, -1.98, 1.02, s * 0.97, accentMat).name = 'wingEndplate';
  });

  // 尾部：双尾灯 + 高置排气 + 扩散器
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
  [-1, 1].forEach((s) => box(g, 0.04, 0.10, 0.40, -2.285, 0.60, s * 0.42, tailMat));
  const pipeGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.10, 12);
  [-1, 1].forEach((s) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.30, 0.52, s * 0.13);
    g.add(p);
  });
  box(g, 0.32, 0.15, 1.20, -2.18, 0.26, 0, darkMat).name = 'diffuser';
  [-0.34, 0.34].forEach((z) => {
    box(g, 0.28, 0.14, 0.04, -2.14, 0.26, z, darkMat);
  });

  addWheels(ctx, [[1.15, 1.04], [1.15, -1.04], [-1.38, 1.06], [-1.38, -1.06]],
    { w: 1.0, h: 0.64, d: 0.50, y: 0.36 });
}

// ---- 布加迪 Bolide：车展亮蓝实车 + 赛道版巨型尾翼 ----
// 依据棚拍图：亮蓝车漆配黑色碳纤维前铲/侧裙/尾翼，发动机盖双 X 形白色 LED 灯，
// 车顶进气口、低矮座舱、宽厚后轮拱，尾部贯穿式细红灯带与中置双排气。
function buildBolide(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat } = ctx;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：极低楔形，前鼻收尖、后轮拱外扩
  const hull = [
    { x: -2.32, y: 0.50, w: 0.34, h: 0.06 },
    { x: -2.12, y: 0.50, w: 0.80, h: 0.15 },
    { x: -1.86, y: 0.51, w: 1.02, h: 0.22 },
    { x: -1.40, y: 0.50, w: 1.04, h: 0.24 },
    { x: -0.80, y: 0.48, w: 0.96, h: 0.23 },
    { x: -0.15, y: 0.46, w: 0.90, h: 0.21 },
    { x: 0.45, y: 0.44, w: 0.90, h: 0.20 },
    { x: 1.05, y: 0.41, w: 0.92, h: 0.19 },
    { x: 1.55, y: 0.38, w: 0.82, h: 0.16 },
    { x: 1.95, y: 0.35, w: 0.62, h: 0.12 },
    { x: 2.22, y: 0.33, w: 0.38, h: 0.08 },
    { x: 2.36, y: 0.32, w: 0.12, h: 0.04 },
  ];
  g.add(loftHull(hull, hullMat, 20));

  // 座舱：贴地气泡形，前风挡与发动机盖几乎连成一线
  g.add(loftHull([
    { x: -1.18, y: 0.70, w: 0.32, h: 0.03 },
    { x: -0.82, y: 0.76, w: 0.50, h: 0.09 },
    { x: -0.32, y: 0.79, w: 0.57, h: 0.12 },
    { x: 0.18, y: 0.78, w: 0.53, h: 0.11 },
    { x: 0.62, y: 0.73, w: 0.39, h: 0.07 },
    { x: 0.92, y: 0.69, w: 0.22, h: 0.03 },
  ], canopyMat, 20));

  // 车顶进气口：座舱后方的黑色进气驼峰
  const scoop = box(g, 0.52, 0.14, 0.46, -1.10, 0.84, 0, darkMat);
  scoop.rotation.z = 0.08;

  // 发动机盖双 X 形 LED 灯：每组两根交叉细条，白色发光
  const xMat = new THREE.MeshBasicMaterial({ color: 0xf4f9ff });
  [-1, 1].forEach((s) => {
    [0.62, -0.62].forEach((rot) => {
      const bar = box(g, 0.05, 0.022, 0.40, 1.80, 0.505, s * 0.56, xMat);
      bar.rotation.y = rot;
    });
  });

  // 发动机盖散热口
  box(g, 0.30, 0.03, 0.24, 1.24, 0.545, 0.30, darkMat).rotation.z = -0.05;
  box(g, 0.30, 0.03, 0.24, 1.24, 0.545, -0.30, darkMat).rotation.z = -0.05;
  // 前翼子板导流鳍
  [-1, 1].forEach((s) => box(g, 0.26, 0.025, 0.03, 1.46, 0.475, s * 0.80, darkMat));

  // 前脸：黑色碳纤维前铲 + 中央马蹄形开口
  box(g, 0.30, 0.05, 2.26, 2.03, 0.19, 0, darkMat).name = 'splitter';
  box(g, 0.07, 0.03, 1.44, 2.22, 0.172, 0, darkMat);
  box(g, 0.06, 0.10, 0.34, 2.34, 0.30, 0, darkMat);
  [-1, 1].forEach((s) => {
    box(g, 0.14, 0.06, 0.26, 2.06, 0.27, s * 0.48, darkMat).rotation.z = 0.16;
  });

  // 侧面进气通道 + 侧裙（照片中均为黑色碳纤维）
  [-1, 1].forEach((s) => box(g, 0.58, 0.20, 0.06, -0.70, 0.45, s * 0.94, darkMat));
  box(g, 2.05, 0.09, 0.07, -0.20, 0.16, 0.95, darkMat).name = 'sideSkirt';
  box(g, 2.05, 0.09, 0.07, -0.20, 0.16, -0.95, darkMat).name = 'sideSkirt';

  // 尾部固定大翼：鹅颈双柱 + 碳纤端板
  const wing = box(g, 0.42, 0.05, 2.00, -2.06, 1.06, 0, darkMat);
  wing.rotation.z = 0.07;
  [-1, 1].forEach((s) => {
    box(g, 0.10, 0.34, 0.10, -1.98, 0.90, s * 0.52, darkMat);
    box(g, 0.42, 0.18, 0.04, -2.06, 1.06, s * 0.99, darkMat).name = 'wingEndplate';
  });

  // 尾部：贯穿式细红灯带 + 中置双排气 + 扩散器
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
  box(g, 0.04, 0.045, 1.10, -2.30, 0.545, 0, tailMat);
  const pipeGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.12, 12);
  [-1, 1].forEach((s) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.32, 0.44, s * 0.15);
    g.add(p);
  });
  box(g, 0.34, 0.16, 1.24, -2.18, 0.26, 0, darkMat).name = 'diffuser';
  [-0.36, 0.36].forEach((z) => box(g, 0.30, 0.15, 0.04, -2.12, 0.26, z, darkMat));

  addWheels(ctx, [[1.24, 1.04], [1.24, -1.04], [-1.34, 1.07], [-1.34, -1.07]],
    { w: 1.0, h: 0.64, d: 0.50, y: 0.36 });
}

// ---- 阿斯顿·马丁 Vulcan：车展薄荷绿实车 ----
// 依据实拍：浅薄荷绿车漆配黑色碳纤前铲、侧裙、扩散器与巨型尾翼；
// 前脸大嘴格栅、发动机盖双散热口、车顶进气口、竖直 LED 大灯、
// 蜂窝状尾灯面板与高位双出排气。
function buildVulcan(ctx) {
  const { g, bodyMat, darkMat, glassMat, accentMat } = ctx;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：长车头 + 后置座舱 + 平缓长尾（前置引擎 GT 赛车比例）
  const hull = [
    { x: -2.30, y: 0.50, w: 0.36, h: 0.06 },
    { x: -2.10, y: 0.50, w: 0.78, h: 0.14 },
    { x: -1.85, y: 0.51, w: 0.98, h: 0.20 },
    { x: -1.40, y: 0.52, w: 1.04, h: 0.24 },
    { x: -0.80, y: 0.52, w: 1.00, h: 0.25 },
    { x: -0.15, y: 0.52, w: 0.96, h: 0.25 },
    { x: 0.45, y: 0.51, w: 0.94, h: 0.24 },
    { x: 1.05, y: 0.51, w: 0.96, h: 0.24 },
    { x: 1.55, y: 0.50, w: 0.88, h: 0.21 },
    { x: 1.95, y: 0.49, w: 0.68, h: 0.16 },
    { x: 2.20, y: 0.47, w: 0.42, h: 0.10 },
    { x: 2.34, y: 0.46, w: 0.14, h: 0.05 },
  ];
  g.add(loftHull(hull, hullMat, 20));

  // 座舱：靠后的直立风挡 + 平直车顶，后窗直接接到长尾
  g.add(loftHull([
    { x: -1.38, y: 0.76, w: 0.36, h: 0.03 },
    { x: -1.02, y: 0.82, w: 0.55, h: 0.10 },
    { x: -0.52, y: 0.88, w: 0.62, h: 0.16 },
    { x: 0.00, y: 0.89, w: 0.60, h: 0.17 },
    { x: 0.44, y: 0.84, w: 0.50, h: 0.11 },
    { x: 0.80, y: 0.77, w: 0.28, h: 0.05 },
  ], canopyMat, 20));

  // 车顶进气口：座舱上方的黑色进气驼峰
  box(g, 0.46, 0.12, 0.42, -1.02, 0.97, 0, darkMat);

  // 前脸：大嘴格栅 + 上下分层的前铲
  box(g, 0.10, 0.19, 1.06, 2.27, 0.38, 0, darkMat);
  box(g, 0.32, 0.05, 1.96, 2.04, 0.24, 0, darkMat).name = 'splitter';
  box(g, 0.10, 0.04, 1.42, 2.20, 0.225, 0, accentMat);

  // 竖直 LED 大灯（前翼子板外缘）
  const headMat = new THREE.MeshBasicMaterial({ color: 0xf2f8ff });
  [-1, 1].forEach((s) => box(g, 0.05, 0.15, 0.08, 2.02, 0.50, s * 0.50, headMat));

  // 发动机盖双散热口 + 翼子板导流鳍
  box(g, 0.28, 0.03, 0.22, 1.62, 0.625, 0.34, darkMat).rotation.z = -0.05;
  box(g, 0.28, 0.03, 0.22, 1.62, 0.625, -0.34, darkMat).rotation.z = -0.05;
  [-1, 1].forEach((s) => box(g, 0.24, 0.025, 0.03, 1.30, 0.60, s * 0.78, darkMat));

  // 前轮后方侧散热口 + 侧裙
  [-1, 1].forEach((s) => box(g, 0.30, 0.16, 0.05, 0.62, 0.56, s * 0.955, darkMat));
  box(g, 2.00, 0.09, 0.07, -0.18, 0.16, 0.96, darkMat).name = 'sideSkirt';
  box(g, 2.00, 0.09, 0.07, -0.18, 0.16, -0.96, darkMat).name = 'sideSkirt';

  // 巨型双层尾翼：双柱 + 黑色端板
  const wing = box(g, 0.54, 0.05, 2.12, -2.02, 1.10, 0, darkMat);
  wing.rotation.z = 0.05;
  box(g, 0.34, 0.04, 1.96, -2.22, 1.18, 0, darkMat).rotation.z = 0.10;
  [-1, 1].forEach((s) => {
    box(g, 0.10, 0.38, 0.10, -1.96, 0.91, s * 0.54, darkMat);
    box(g, 0.52, 0.24, 0.04, -2.08, 1.12, s * 1.04, darkMat).name = 'wingEndplate';
  });

  // 尾部：蜂窝状尾灯面板 + 高位双出排气 + 扩散器
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff3a2f });
  [-1, 1].forEach((s) => box(g, 0.04, 0.13, 0.40, -2.30, 0.62, s * 0.40, tailMat));
  box(g, 0.04, 0.10, 0.34, -2.30, 0.46, 0, darkMat);
  const pipeGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.10, 12);
  [-1, 1].forEach((s) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.32, 0.50, s * 0.13);
    g.add(p);
  });
  // 尾部两侧竖向排气格栅
  box(g, 0.34, 0.16, 1.26, -2.18, 0.26, 0, darkMat).name = 'diffuser';
  [-0.42, 0, 0.42].forEach((z) => box(g, 0.30, 0.15, 0.04, -2.12, 0.26, z, darkMat));

  addWheels(ctx, [[1.28, 1.03], [1.28, -1.03], [-1.34, 1.06], [-1.34, -1.06]],
    { w: 1.0, h: 0.66, d: 0.50, y: 0.37 });
}

// 放样截面在某处的插值：贴装饰件（大灯 / 进气口 / 引擎盖）时要落在车壳表面上，
// 否则平板会浮在曲面外或埋进车壳里——这是"看起来假"的主要原因之一。
function loftSection(stations, x) {
  const n = stations.length;
  let a = stations[0];
  let b = stations[0];
  if (x >= stations[n - 1].x) { a = b = stations[n - 1]; }
  else if (x > a.x) {
    for (let i = 0; i < n - 1; i++) {
      if (x >= stations[i].x && x <= stations[i + 1].x) { a = stations[i]; b = stations[i + 1]; break; }
    }
  }
  const t = b.x === a.x ? 0 : clamp((x - a.x) / (b.x - a.x), 0, 1);
  const pick = (k, fallback) => {
    const av = a[k] != null ? a[k] : fallback;
    const bv = b[k] != null ? b[k] : fallback;
    return av + (bv - av) * t;
  };
  const h = pick('h', 0);
  return {
    x, y: pick('y', 0), w: pick('w', 0), p: pick('p', 2), q: pick('q', 1.6),
    hT: pick('hT', h), hB: pick('hB', h),
    wTop: pick('wTop', pick('w', 0)), wBot: pick('wBot', pick('w', 0)),
    z: pick('z', 0),
  };
}

// 截面上的单调求解：a 从 0 到 π/2，y 单调升、|z| 单调降。
// 给 y 求 |z|、或给 |z| 求 y，都用二分，保证装饰件精确贴面。
function loftSolve(st, target, byY) {
  let lo = 0;
  let hi = Math.PI / 2;
  for (let i = 0; i < 34; i++) {
    const mid = (lo + hi) / 2;
    const [y, z] = loftPoint(st, mid);
    const v = byY ? y : Math.abs(z);
    if (byY ? v < target : v > target) lo = mid; else hi = mid;
  }
  const [y, z] = loftPoint(st, (lo + hi) / 2);
  return byY ? Math.abs(z) : y;
}

/** 放样上表面高度：给定 x 与 |z| 求车壳顶面 y */
function loftTopY(stations, x, z) {
  return loftSolve(loftSection(stations, x), Math.abs(z), false);
}

/** 放样侧表面横向位置：给定 x 与高度 y 求 |z| */
function loftSideZ(stations, x, y) {
  return loftSolve(loftSection(stations, x), y, true);
}

// ---- 法拉利 LaFerrari：实拍图还原（前 45° / 正前 / 后 45°）----
// 车身与座舱都走超椭圆放样，做出实车的连续肩线：
//   · 前脸：F1 式尖鼻 + 中央下进气 + 两侧大开口 + 黑色贯穿前铲
//   · 座舱：整体式深色座舱罩，风挡下沿一直延伸到前轴上方
//   · 车尾：C 柱两道飞扶壁夹着黑色引擎盖，四个圆形尾灯 + 中置四出排气
//   · 尾翼：贴合尾箱的主动式小翼（静止时收起），不是固定大翼
function buildLaFerrari(ctx) {
  const { g, bodyMat, darkMat, glassMat } = ctx;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：全宽保险杠 + 宽出轮胎的翼子板 + 收腰的车门 + 收窄的鼻梁。
  // w 为肩线半宽（轮拱处 1.05~1.06，比轮胎外沿还宽，正面才像"翼子板包住轮胎"），
  // wTop/wBot 为车顶与门槛半宽；p 取 3.2~4.3 让侧面接近平面。
  const hull = [
    { x: -2.36, y: 0.5000, w: 0.900, wTop: 0.840, wBot: 0.700, h: 0.2000, p: 3.0 },
    { x: -2.20, y: 0.5050, w: 0.970, wTop: 0.900, wBot: 0.760, h: 0.2150, p: 3.1 },
    { x: -1.95, y: 0.5225, w: 1.020, wTop: 0.930, wBot: 0.800, h: 0.2475, p: 3.2 },
    { x: -1.70, y: 0.5275, w: 1.090, wTop: 0.960, wBot: 0.830, h: 0.2625, p: 3.3 },
    { x: -1.38, y: 0.5215, w: 1.100, wTop: 0.940, wBot: 0.830, h: 0.2635, p: 3.3 },
    { x: -1.05, y: 0.4985, w: 1.030, wTop: 0.900, wBot: 0.810, h: 0.2465, p: 3.3 },
    { x: -0.60, y: 0.4765, w: 0.950, wTop: 0.860, wBot: 0.780, h: 0.2285, p: 3.2 },
    { x: -0.10, y: 0.4715, w: 0.930, wTop: 0.840, wBot: 0.780, h: 0.2265, p: 3.2 },
    { x: 0.35, y: 0.4725, w: 0.940, wTop: 0.840, wBot: 0.785, h: 0.2275, p: 3.2 },
    { x: 0.70, y: 0.4800, w: 0.970, wTop: 0.830, wBot: 0.795, h: 0.2320, p: 3.3 },
    { x: 1.05, y: 0.4885, w: 1.050, wTop: 0.820, wBot: 0.815, h: 0.2365, p: 3.4 },
    { x: 1.27, y: 0.4940, w: 1.080, wTop: 0.790, wBot: 0.820, h: 0.2380, p: 3.4 },
    { x: 1.55, y: 0.4885, w: 1.030, wTop: 0.740, wBot: 0.830, h: 0.2265, p: 3.4 },
    { x: 1.80, y: 0.4765, w: 0.975, wTop: 0.670, wBot: 0.840, h: 0.2085, p: 3.3 },
    { x: 2.02, y: 0.4610, w: 0.900, wTop: 0.580, wBot: 0.820, h: 0.1890, p: 3.2 },
    { x: 2.20, y: 0.4375, w: 0.870, wTop: 0.520, wBot: 0.790, h: 0.1625, p: 3.1 },
    { x: 2.33, y: 0.4175, w: 0.830, wTop: 0.440, wBot: 0.750, h: 0.1375, p: 3.0 },
    { x: 2.40, y: 0.4025, w: 0.720, wTop: 0.340, wBot: 0.650, h: 0.1175, p: 2.9 },
    { x: 2.44, y: 0.3900, w: 0.550, wTop: 0.220, wBot: 0.500, h: 0.1000, p: 2.8 },
  ];
  g.add(loftHull(hull, hullMat, 30));

  // 座舱罩：整体式深色玻璃壳，下半埋进车壳（接缝不可见），
  // 上半露出形成风挡 → 车顶 → 后窗的连续曲面；车顶高度 1.10 ≈ 实车 1116mm
  const canopy = loftHull([
    { x: -1.15, y: 0.700, w: 0.300, hT: 0.090, hB: 0.160, p: 2.8 },
    { x: -0.90, y: 0.715, w: 0.470, hT: 0.200, hB: 0.180, p: 3.0 },
    { x: -0.60, y: 0.725, w: 0.590, hT: 0.295, hB: 0.190, p: 3.1 },
    { x: -0.20, y: 0.730, w: 0.645, hT: 0.325, hB: 0.190, p: 3.2 },  // 车顶 1.055
    { x: 0.20, y: 0.730, w: 0.645, hT: 0.310, hB: 0.190, p: 3.2 },
    { x: 0.55, y: 0.720, w: 0.600, hT: 0.245, hB: 0.180, p: 3.1 },
    { x: 0.80, y: 0.700, w: 0.480, hT: 0.160, hB: 0.170, p: 3.0 },
    { x: 1.00, y: 0.680, w: 0.320, hT: 0.090, hB: 0.160, p: 2.8 },
  ], canopyMat, 26);
  canopy.name = 'canopy';
  g.add(canopy);

  // C 柱飞扶壁：从车顶后缘扫到后轮拱的曲面立柱，两端都埋进车壳，中间悬空
  const buttress = [
    { x: -0.45, y: 0.900, z: 0.520, w: 0.130, hT: 0.160, hB: 0.100, p: 3.0 },
    { x: -0.95, y: 0.850, z: 0.585, w: 0.130, hT: 0.145, hB: 0.110, p: 3.0 },
    { x: -1.35, y: 0.790, z: 0.645, w: 0.120, hT: 0.125, hB: 0.120, p: 3.0 },
    { x: -1.72, y: 0.715, z: 0.695, w: 0.115, hT: 0.110, hB: 0.135, p: 3.0 },
  ];
  [-1, 1].forEach((s) => {
    const b = loftHull(buttress.map((st) => ({ ...st, z: st.z * s })), hullMat, 14);
    b.name = 'buttress';
    g.add(b);
  });

  // 引擎盖散热区：飞扶壁之间的黑色面板，贴着后甲板曲面下沉
  box(g, 0.56, 0.03, 0.86, -1.42, loftTopY(hull, -1.42, 0) - 0.006, 0, darkMat)
    .name = 'engineCover';

  // 大灯：翼子板肩线上的细长灯组，向内前、向外后扫（LaFerrari 的"翼形"灯）
  const headMat = new THREE.MeshBasicMaterial({ color: 0xc7d7e6 });
  [-1, 1].forEach((s) => {
    const l = box(g, 0.34, 0.05, 0.15, 1.90,
      loftTopY(hull, 1.90, 0.60) - 0.012, s * 0.60, headMat);
    l.rotation.z = -0.09;      // 顺着翼子板下坡
    l.rotation.y = -s * 0.22;  // 内前外后，沿翼子板斜切
    l.name = 'headlight';
  });

  // 机盖双凹槽：从风挡根部一直延伸到鼻端的两条深凹面（LaFerrari 的标志性特征）
  [-1, 1].forEach((s) => {
    const f = box(g, 0.92, 0.045, 0.13, 1.34,
      loftTopY(hull, 1.34, 0.31) - 0.016, s * 0.31, darkMat);
    f.rotation.z = -0.075;
    f.rotation.y = -s * 0.05;
    f.name = 'hoodScallop';
  });

  // 风挡下沿的黑色雨刮舱盖
  box(g, 0.14, 0.03, 0.80, 0.80, loftTopY(hull, 0.80, 0) - 0.006, 0, darkMat);

  // 前脸：黑色前铲沿鼻梁轮廓收出去（放样，不是一块方板）
  // + 全宽保险杠上的三段开口（中间大嘴、两侧进气）+ 鼻端中央散热口
  const splitter = loftHull([
    { x: 1.84, y: 0.262, w: 0.885, h: 0.033, p: 4 },
    { x: 2.16, y: 0.250, w: 0.845, h: 0.036, p: 4 },
    { x: 2.38, y: 0.242, w: 0.740, h: 0.036, p: 4 },
    { x: 2.50, y: 0.236, w: 0.420, h: 0.033, p: 4 },
  ], darkMat, 20);
  splitter.name = 'splitter';
  g.add(splitter);
  // 前脸黑色下保险杠带：一整条沿鼻梁轮廓包过去的黑色区（大嘴 + 两侧进气合成一体），
  // 上面留一圈红色车身——实车前脸正是"红边包黑口"的关系
  const grille = loftHull([
    { x: 2.20, y: 0.352, w: 0.790, h: 0.105, p: 5 },
    { x: 2.34, y: 0.344, w: 0.700, h: 0.105, p: 5 },
    { x: 2.42, y: 0.338, w: 0.590, h: 0.100, p: 5 },
    { x: 2.47, y: 0.332, w: 0.400, h: 0.090, p: 5 },
  ], darkMat, 22);
  grille.name = 'frontGrille';
  g.add(grille);

  // 侧进气口（车门后方大开口）+ 侧裙
  [-1, 1].forEach((s) => {
    const z = loftSideZ(hull, -0.80, 0.55) - 0.02;
    box(g, 0.60, 0.22, 0.07, -0.80, 0.55, s * z, darkMat);
    box(g, 1.90, 0.09, 0.07, -0.10, 0.20, s * 0.88, darkMat).name = 'sideSkirt';
  });

  // 后视镜：门肩上的小镜体
  [-1, 1].forEach((s) => {
    const m = box(g, 0.10, 0.07, 0.20, 0.50, 0.79, s * 0.68, darkMat);
    m.rotation.y = -s * 0.14;
  });

  // 尾部：四个圆形尾灯（每侧两只，落在平直尾部切面上）+ 扩散器 + 中置四出排气
  box(g, 0.08, 0.20, 1.24, -2.345, 0.580, 0, darkMat).name = 'tailPanel';
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a33 });
  const tailGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.07, 16);
  [-0.50, -0.29, 0.29, 0.50].forEach((z) => {
    const l = new THREE.Mesh(tailGeo, tailMat);
    l.rotation.z = Math.PI / 2;
    l.position.set(-2.392, 0.585, z);
    l.name = 'taillight';
    g.add(l);
  });
  box(g, 0.40, 0.20, 1.34, -2.24, 0.245, 0, darkMat).name = 'diffuser';
  const pipeGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.12, 12);
  [-0.29, -0.11, 0.11, 0.29].forEach((z) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.44, 0.32, z);
    g.add(p);
  });

  // 主动式尾翼：静止时贴合尾箱的低矮小翼（顶面 < 0.85）+ 端板
  const wing = box(g, 0.34, 0.05, 1.52, -2.12, loftTopY(hull, -2.12, 0) + 0.01, 0, darkMat);
  wing.rotation.z = 0.05;
  wing.name = 'rearWing';
  [-1, 1].forEach((s) => {
    box(g, 0.30, 0.075, 0.03, -2.12, wing.position.y + 0.012, s * 0.755, darkMat)
      .name = 'wingEndplate';
  });

  // 轮组：宽胎略探出翼子板（实车轮距小于车宽，不能像开轮赛车那样整只外露）
  addWheels(ctx, [[1.27, 0.91], [1.27, -0.91], [-1.38, 0.93], [-1.38, -0.93]],
    { w: 1.0, h: 0.68, d: 0.46, y: 0.38 });
}

// ---- 专属车模轮组：addWheels 的多辐版本 ----
// 判据来自 tests/car-detail.mjs：轮胎必须叫 wheel 且是 CylinderGeometry，
// 轮毂必须叫 hub 且是 CylinderGeometry。所以辐条面只能是**额外**的一件 mesh，
// 不能把轮毂换成合并几何。4 个轮子共享同一份辐条 geometry，dispose 只释放一次。
function spokeFaceGeometry(radius, count, innerRatio) {
  const ri = radius * (innerRatio != null ? innerRatio : 0.16);
  const ro = radius * 0.88;
  const half = (Math.PI / count) * 0.26;   // 单根辐条的半角宽度
  const verts = [];
  const idx = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const a0 = a - half;
    const a1 = a + half;
    const b = verts.length / 3;
    verts.push(Math.cos(a0) * ri, Math.sin(a0) * ri, 0);
    verts.push(Math.cos(a1) * ri, Math.sin(a1) * ri, 0);
    verts.push(Math.cos(a1) * ro, Math.sin(a1) * ro, 0);
    verts.push(Math.cos(a0) * ro, Math.sin(a0) * ro, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 与 addWheels 完全同构，只多一层辐条面（name='spoke'），朝向轮外侧。
// 默认行为（不传 spokes）与 addWheels 逐件一致，其余 35 台车的几何不受影响。
function addSpokeWheels(ctx, positions, size, opts) {
  const o = opts || {};
  const r = size.h / 2;
  if (ctx.wheelInfo) ctx.wheelInfo.push({ positions, size, r });
  const tireGeo = new THREE.CylinderGeometry(r, r, size.d, 14);
  const hubGeo = new THREE.CylinderGeometry(r * 0.55, r * 0.55, size.d + 0.02, 10);
  const spokeGeo = o.spokes ? spokeFaceGeometry(r, o.spokes, o.inner) : null;
  const spokeMat = o.spokeMat || ctx.accentMat;
  positions.forEach(([x, z], i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, size.y, z);
    const tire = new THREE.Mesh(tireGeo, ctx.tireMat || ctx.darkMat);
    tire.rotation.x = Math.PI / 2;
    tire.name = 'wheel';
    const hub = new THREE.Mesh(hubGeo, ctx.hubMat || ctx.accentMat);
    hub.rotation.x = Math.PI / 2;
    hub.name = 'hub';
    pivot.add(tire, hub);
    if (spokeGeo) {
      // 贴在轮毂外端面之外（hub 端面在 (d+0.02)/2），避免 z-fighting
      const face = new THREE.Mesh(spokeGeo, spokeMat);
      face.position.z = Math.sign(z) * (size.d / 2 + 0.016);
      face.name = 'spoke';
      pivot.add(face);
    }
    ctx.g.add(pivot);
    if (i < 2) ctx.frontWheels.push(pivot);
  });
}

// ---- 红旗 S9：按三张实拍图（前 45° / 正前 / 后 45°）还原 ----
// 造型要点（全部取自实拍图，不复制素材）：
//   · 低矮中置超跑，鼻端极低；机盖中央一整条黑色碳纤面板，正中一道车身色「中线」贯穿到格栅
//   · 全宽矩形大嘴下进气 + 贴翼子板肩线的后掠细长 LED 大灯
//   · 整体式深色玻璃舱，车顶极低；车门后方大面积黑色侧进气
//   · 尾部立柱式宽尾翼 + 黑色网状尾板 + 横贯尾灯条 + 带竖鳍扩散器
//   · 多辐涡轮式轮辐（实车为银色多辐轮圈）
function buildS9(ctx) {
  const { g, bodyMat, darkMat, glassMat } = ctx;
  const tw = ctx.tw;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：尾宽 0.88 → 后轮拱 1.04（最宽）→ 收腰 0.91 → 前轮拱 1.02 → 鼻端 0.46
  const hull = [
    { x: -2.30, y: 0.500, w: 0.880, wTop: 0.800, wBot: 0.700, hT: 0.190, hB: 0.185, p: 3.0 },
    { x: -2.14, y: 0.505, w: 0.960, wTop: 0.880, wBot: 0.755, hT: 0.212, hB: 0.198, p: 3.1 },
    { x: -1.90, y: 0.515, w: 1.012, wTop: 0.930, wBot: 0.800, hT: 0.244, hB: 0.210, p: 3.2 },
    { x: -1.65, y: 0.520, w: 1.040, wTop: 0.950, wBot: 0.820, hT: 0.255, hB: 0.215, p: 3.3 },
    { x: -1.32, y: 0.516, w: 1.020, wTop: 0.920, wBot: 0.822, hT: 0.250, hB: 0.210, p: 3.3 },
    { x: -1.00, y: 0.502, w: 0.962, wTop: 0.880, wBot: 0.802, hT: 0.236, hB: 0.200, p: 3.2 },
    { x: -0.55, y: 0.486, w: 0.918, wTop: 0.852, wBot: 0.790, hT: 0.220, hB: 0.190, p: 3.2 },
    { x: -0.05, y: 0.478, w: 0.910, wTop: 0.840, wBot: 0.782, hT: 0.215, hB: 0.188, p: 3.2 },
    { x: 0.40, y: 0.480, w: 0.930, wTop: 0.840, wBot: 0.790, hT: 0.220, hB: 0.190, p: 3.2 },
    { x: 0.80, y: 0.487, w: 0.970, wTop: 0.830, wBot: 0.800, hT: 0.226, hB: 0.194, p: 3.3 },
    { x: 1.10, y: 0.492, w: 1.008, wTop: 0.810, wBot: 0.810, hT: 0.231, hB: 0.198, p: 3.4 },
    { x: 1.32, y: 0.495, w: 1.020, wTop: 0.780, wBot: 0.812, hT: 0.233, hB: 0.200, p: 3.4 },
    { x: 1.60, y: 0.485, w: 0.988, wTop: 0.720, wBot: 0.808, hT: 0.221, hB: 0.195, p: 3.4 },
    { x: 1.85, y: 0.470, w: 0.930, wTop: 0.620, wBot: 0.798, hT: 0.200, hB: 0.185, p: 3.3 },
    { x: 2.06, y: 0.452, w: 0.860, wTop: 0.520, wBot: 0.780, hT: 0.176, hB: 0.170, p: 3.2 },
    { x: 2.22, y: 0.435, w: 0.780, wTop: 0.420, wBot: 0.740, hT: 0.152, hB: 0.150, p: 3.1 },
    { x: 2.33, y: 0.420, w: 0.640, wTop: 0.320, wBot: 0.620, hT: 0.126, hB: 0.130, p: 3.0 },
    { x: 2.40, y: 0.405, w: 0.460, wTop: 0.200, wBot: 0.460, hT: 0.100, hB: 0.110, p: 2.9 },
  ];
  g.add(loftHull(hull, hullMat, 30));

  // 座舱罩：低矮的整体式玻璃壳，下半埋进车壳；车顶 1.05（实车约 1.10m）
  const canopy = loftHull([
    { x: -1.20, y: 0.685, w: 0.300, hT: 0.075, hB: 0.150, p: 2.8 },
    { x: -0.92, y: 0.700, w: 0.460, hT: 0.170, hB: 0.170, p: 3.0 },
    { x: -0.62, y: 0.712, w: 0.585, hT: 0.275, hB: 0.180, p: 3.1 },
    { x: -0.22, y: 0.718, w: 0.635, hT: 0.330, hB: 0.180, p: 3.2 },
    { x: 0.18, y: 0.716, w: 0.630, hT: 0.315, hB: 0.180, p: 3.2 },
    { x: 0.52, y: 0.705, w: 0.575, hT: 0.245, hB: 0.170, p: 3.1 },
    { x: 0.78, y: 0.690, w: 0.450, hT: 0.155, hB: 0.160, p: 3.0 },
    { x: 0.98, y: 0.672, w: 0.280, hT: 0.080, hB: 0.150, p: 2.8 },
  ], canopyMat, 26);
  canopy.name = 'canopy';
  g.add(canopy);

  // 机盖中央黑色碳纤面板：沿车壳顶面采样的一条薄板（贴合曲面，不是悬空平板）
  // 宽度刻意收在翼子板以内，让大灯与肩线保持车身色——实车前脸正是"红翼子板夹黑机盖"
  const hoodPanel = loftHull([
    { x: 0.86, y: loftTopY(hull, 0.86, 0) - 0.006, w: 0.420, h: 0.015, p: 4 },
    { x: 1.20, y: loftTopY(hull, 1.20, 0) - 0.006, w: 0.396, h: 0.015, p: 4 },
    { x: 1.55, y: loftTopY(hull, 1.55, 0) - 0.006, w: 0.352, h: 0.015, p: 4 },
    { x: 1.88, y: loftTopY(hull, 1.88, 0) - 0.006, w: 0.296, h: 0.014, p: 4 },
    { x: 2.12, y: loftTopY(hull, 2.12, 0) - 0.006, w: 0.222, h: 0.013, p: 4 },
    { x: 2.30, y: loftTopY(hull, 2.30, 0) - 0.006, w: 0.120, h: 0.012, p: 4 },
  ], darkMat, 18);
  hoodPanel.name = 'hoodPanel';
  g.add(hoodPanel);

  // 尾部黑色机舱盖板：座舱罩之后整片下沉的碳纤甲板，飞翼立柱落在它上面
  // 站点按 x 递增排列（与主壳同向），否则放样出来的面朝内、正面材质会被背面剔除掉
  const s9EngineDeck = loftHull([
    { x: -2.22, y: loftTopY(hull, -2.22, 0) - 0.005, w: 0.360, h: 0.012, p: 3.6 },
    { x: -2.05, y: loftTopY(hull, -2.05, 0) - 0.005, w: 0.470, h: 0.014, p: 3.6 },
    { x: -1.78, y: loftTopY(hull, -1.78, 0) - 0.005, w: 0.548, h: 0.016, p: 3.6 },
    { x: -1.40, y: loftTopY(hull, -1.40, 0) - 0.005, w: 0.520, h: 0.016, p: 3.6 },
    { x: -1.00, y: loftTopY(hull, -1.00, 0) - 0.005, w: 0.440, h: 0.016, p: 3.6 },
  ], darkMat, 18);
  s9EngineDeck.name = 's9EngineDeck';
  g.add(s9EngineDeck);

  // 红旗中线：车身色细棱压在黑色机盖正中，从风挡根部一路到鼻端（品牌标志性特征）
  const centerStripe = loftHull([
    { x: 0.90, y: loftTopY(hull, 0.90, 0) + 0.008, w: 0.036, h: 0.011, p: 3 },
    { x: 1.30, y: loftTopY(hull, 1.30, 0) + 0.008, w: 0.034, h: 0.011, p: 3 },
    { x: 1.70, y: loftTopY(hull, 1.70, 0) + 0.008, w: 0.032, h: 0.010, p: 3 },
    { x: 2.05, y: loftTopY(hull, 2.05, 0) + 0.008, w: 0.030, h: 0.010, p: 3 },
    { x: 2.28, y: loftTopY(hull, 2.28, 0) + 0.008, w: 0.026, h: 0.009, p: 3 },
    { x: 2.40, y: loftTopY(hull, 2.40, 0) + 0.006, w: 0.020, h: 0.008, p: 3 },
  ], bodyMat, 12);
  centerStripe.name = 'centerStripe';
  g.add(centerStripe);

  // 前脸：全宽矩形大嘴（沿鼻梁轮廓收出去的黑色带）+ 黑色前铲
  // 大嘴只占鼻端下半，上方留一圈车身色保险杠——与实拍图"红边包黑口"一致
  const grille = loftHull([
    { x: 2.04, y: 0.330, w: 0.742, h: 0.095, p: 5 },
    { x: 2.18, y: 0.326, w: 0.700, h: 0.090, p: 5 },
    { x: 2.28, y: 0.322, w: 0.590, h: 0.084, p: 5 },
    { x: 2.37, y: 0.318, w: 0.420, h: 0.076, p: 5 },
  ], darkMat, 22);
  grille.name = 's9Grille';
  g.add(grille);

  const splitter = loftHull([
    { x: 1.94, y: 0.244, w: 0.842, h: 0.028, p: 4 },
    { x: 2.18, y: 0.238, w: 0.788, h: 0.030, p: 4 },
    { x: 2.34, y: 0.232, w: 0.648, h: 0.030, p: 4 },
    { x: 2.44, y: 0.226, w: 0.380, h: 0.028, p: 4 },
  ], darkMat, 20);
  splitter.name = 'splitter';
  g.add(splitter);

  // 大灯：翼子板肩线上的细长灯组，向内前、向外后扫（后掠式 LED）
  const headMat = new THREE.MeshBasicMaterial({ color: 0xd9e6f2 });
  [-1, 1].forEach((s) => {
    const l = box(g, 0.30, 0.042, 0.115, 1.88,
      loftTopY(hull, 1.88, 0.60) - 0.008, s * 0.60, headMat);
    l.rotation.z = -0.10;
    l.rotation.y = -s * 0.24;
    l.name = 'headlight';
  });

  // 车门后方大面积侧进气 + 刀锋腰线 + 黑色侧裙（实车下缘一带通体碳纤黑）
  [-1, 1].forEach((s) => {
    const z = loftSideZ(hull, -1.02, 0.545) - 0.024;
    const intake = box(g, 0.86, 0.300, 0.06, -1.02, 0.545, s * z, darkMat);
    intake.rotation.y = s * 0.055;
    intake.name = 'sideIntake';
    // 肩线：从侧进气口向前扫到前轮拱的深色刀锋，压住"肥皂块"式的平板侧面
    const crease = box(g, 1.42, 0.055, 0.045, 0.15, 0.615,
      s * (loftSideZ(hull, 0.15, 0.615) - 0.012), darkMat);
    crease.rotation.z = 0.03;
    crease.name = 'shoulderLine';
    box(g, 1.86, 0.150, 0.07, -0.10, 0.215, s * 0.855, darkMat).name = 'sideSkirt';
  });

  // 尾部：立于尾端的立柱式宽尾翼 + 黑色网状尾板 + 横贯尾灯条
  const wing = box(g, 0.50, 0.05, 1.62 * tw.wingScale, -2.050, 1.030, 0, darkMat);
  wing.rotation.z = 0.06 + tw.wingTilt;
  wing.name = 'rearWing';
  [-1, 1].forEach((s) => {
    box(g, 0.12, 0.345, 0.11, -1.990, 0.860, s * 0.470, darkMat).name = 'wingStem';
    box(g, 0.410, 0.205, 0.03, -2.050, 1.045, s * 0.810 * tw.wingScale, darkMat)
      .name = 'wingEndplate';
  });

  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f3a });
  box(g, 0.05, 0.075, 1.280, -2.318, 0.620, 0, tailMat).name = 'taillight';
  box(g, 0.05, 0.190, 1.120, -2.312, 0.455, 0, darkMat).name = 'rearPanel';

  // 扩散器 + 两条竖鳍 + 中段双出排气
  box(g, 0.36, 0.150, 1.340, -2.185, 0.235, 0, darkMat).name = 'diffuser';
  [-1, 1].forEach((s) => box(g, 0.32, 0.145, 0.04, -2.150, 0.235, s * 0.440, darkMat));
  const pipeGeo = new THREE.CylinderGeometry(0.074, 0.074, 0.12, 12);
  [-1, 1].forEach((s) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.345, 0.335, s * 0.170);
    g.add(p);
  });

  // 轮组：大直径薄壁轮胎 + 银色多辐涡轮轮圈（辐条面朝轮外）。
  // 轮距收到翼子板以内，胎壁只比车肩略探出一点，避免"开轮方程式"的观感。
  const spokeMat = rimMaterial(0xc4cad3, THREE.DoubleSide);
  addSpokeWheels(ctx, [[1.28, 0.820], [1.28, -0.820], [-1.36, 0.845], [-1.36, -0.845]],
    { w: 1.02, h: 0.700, d: 0.460, y: 0.390 },
    { spokes: 10, inner: 0.14, spokeMat });
}

// 车头前表面上"给定高度与半宽处"的 x：从鼻端往后步进，找到第一个满足该半宽的站。
// 用于把 C 形日行灯这种必须贴合鼻锥曲面的发光件铺在真实表面上，而不是浮空的平板。
function frontFaceX(stations, y, zAbs) {
  const noseX = stations[stations.length - 1].x;
  const reach = 1.30;
  let last = noseX;
  for (let i = 0; i <= 48; i++) {
    const x = noseX - (i / 48) * reach;
    if (loftSolve(loftSection(stations, x), y, true) >= zAbs) return x;
    last = x;
  }
  return last;
}

// 把若干四边形（每个 4 个点）合并成一件几何：灯带、贴面饰板用
function plateGeometry(quads) {
  const verts = [];
  const idx = [];
  for (const q of quads) {
    const b = verts.length / 3;
    for (const p of q) verts.push(p[0], p[1], p[2]);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---- 仰望 U9X：按实车特征还原（封闭式双门轿跑 / C 形日行灯 / 天鹅颈大尾翼）----
// 造型要点：
//   · 车头两侧 C 形日行灯（每侧一整片合并几何，勾出 U9 的家族灯语）
//   · 机盖双散热口 + 车顶进气驼峰（电驱车的电池/电控散热）
//   · 整体式玻璃舱，车顶比超跑更高更圆；尾部宽厚后轮拱
//   · 天鹅颈式大尾翼（立柱自甲板升起、横臂抱住翼面上表面）+ 大端板
//   · 纯电动力：无排气口，只有夸张的竖向鳍片扩散器与贯穿尾灯条
function buildU9X(ctx) {
  const { g, bodyMat, darkMat, glassMat } = ctx;
  const tw = ctx.tw;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：全宽保险杠 → 后轮拱最宽 1.045 → 收腰 → 前轮拱 1.045 → 鼻端 0.47
  const hull = [
    { x: -2.40, y: 0.520, w: 0.900, wTop: 0.820, wBot: 0.720, hT: 0.200, hB: 0.190, p: 3.0 },
    { x: -2.24, y: 0.525, w: 0.980, wTop: 0.900, wBot: 0.780, hT: 0.225, hB: 0.205, p: 3.1 },
    { x: -2.00, y: 0.535, w: 1.030, wTop: 0.950, wBot: 0.820, hT: 0.255, hB: 0.215, p: 3.2 },
    { x: -1.72, y: 0.540, w: 1.050, wTop: 0.960, wBot: 0.840, hT: 0.268, hB: 0.220, p: 3.3 },
    { x: -1.38, y: 0.535, w: 1.030, wTop: 0.930, wBot: 0.840, hT: 0.262, hB: 0.215, p: 3.3 },
    { x: -1.05, y: 0.520, w: 0.975, wTop: 0.885, wBot: 0.820, hT: 0.248, hB: 0.205, p: 3.2 },
    { x: -0.60, y: 0.505, w: 0.935, wTop: 0.860, wBot: 0.805, hT: 0.232, hB: 0.195, p: 3.2 },
    { x: -0.10, y: 0.498, w: 0.930, wTop: 0.850, wBot: 0.800, hT: 0.228, hB: 0.192, p: 3.2 },
    { x: 0.40, y: 0.500, w: 0.950, wTop: 0.850, wBot: 0.805, hT: 0.232, hB: 0.196, p: 3.2 },
    { x: 0.85, y: 0.505, w: 0.990, wTop: 0.830, wBot: 0.812, hT: 0.238, hB: 0.200, p: 3.3 },
    { x: 1.15, y: 0.510, w: 1.035, wTop: 0.800, wBot: 0.822, hT: 0.245, hB: 0.205, p: 3.4 },
    { x: 1.38, y: 0.512, w: 1.045, wTop: 0.770, wBot: 0.825, hT: 0.246, hB: 0.206, p: 3.4 },
    { x: 1.68, y: 0.502, w: 1.005, wTop: 0.700, wBot: 0.820, hT: 0.232, hB: 0.200, p: 3.4 },
    { x: 1.95, y: 0.487, w: 0.940, wTop: 0.600, wBot: 0.810, hT: 0.208, hB: 0.190, p: 3.3 },
    { x: 2.18, y: 0.468, w: 0.870, wTop: 0.500, wBot: 0.790, hT: 0.180, hB: 0.175, p: 3.2 },
    { x: 2.36, y: 0.450, w: 0.790, wTop: 0.400, wBot: 0.755, hT: 0.155, hB: 0.160, p: 3.1 },
    { x: 2.47, y: 0.435, w: 0.640, wTop: 0.300, wBot: 0.640, hT: 0.128, hB: 0.140, p: 3.0 },
    { x: 2.53, y: 0.420, w: 0.470, wTop: 0.190, wBot: 0.470, hT: 0.100, hB: 0.115, p: 2.9 },
  ];
  g.add(loftHull(hull, hullMat, 30));

  // 座舱罩：更高更圆的头盔式玻璃舱（车顶 1.135，实车约 1.13m）
  const canopy = loftHull([
    { x: -1.30, y: 0.720, w: 0.320, hT: 0.090, hB: 0.160, p: 2.8 },
    { x: -1.00, y: 0.740, w: 0.500, hT: 0.200, hB: 0.180, p: 3.0 },
    { x: -0.68, y: 0.755, w: 0.615, hT: 0.315, hB: 0.190, p: 3.1 },
    { x: -0.25, y: 0.760, w: 0.660, hT: 0.375, hB: 0.190, p: 3.2 },
    { x: 0.20, y: 0.758, w: 0.655, hT: 0.360, hB: 0.190, p: 3.2 },
    { x: 0.58, y: 0.745, w: 0.590, hT: 0.280, hB: 0.180, p: 3.1 },
    { x: 0.88, y: 0.725, w: 0.460, hT: 0.175, hB: 0.170, p: 3.0 },
    { x: 1.10, y: 0.705, w: 0.290, hT: 0.085, hB: 0.160, p: 2.8 },
  ], canopyMat, 26);
  canopy.name = 'canopy';
  g.add(canopy);

  // 车顶进气驼峰：座舱后缘的黑色进气口，实车为电控散热通道
  // 位置压在玻璃舱后段的下坡上，顶面露出玻璃之外才看得见
  box(g, 0.64, 0.100, 0.40, -1.195, 0.818, 0, darkMat).name = 'roofScoop';

  // 机盖双散热口：贴着车壳顶面的两块黑色开口
  [-1, 1].forEach((s) => {
    const v = box(g, 0.34, 0.020, 0.24, 1.56,
      loftTopY(hull, 1.56, 0.28) - 0.004, s * 0.28, darkMat);
    v.rotation.z = -0.06;
    v.name = 'hoodVent';
  });

  // 前脸：低矮的 U 形大嘴 + 前铲
  const mouth = loftHull([
    { x: 2.10, y: 0.328, w: 0.760, h: 0.100, p: 5 },
    { x: 2.28, y: 0.324, w: 0.706, h: 0.096, p: 5 },
    { x: 2.40, y: 0.318, w: 0.596, h: 0.088, p: 5 },
    { x: 2.50, y: 0.312, w: 0.420, h: 0.078, p: 5 },
  ], darkMat, 22);
  mouth.name = 'frontIntake';
  g.add(mouth);

  const splitter = loftHull([
    { x: 1.98, y: 0.240, w: 0.860, h: 0.028, p: 4 },
    { x: 2.22, y: 0.234, w: 0.800, h: 0.030, p: 4 },
    { x: 2.40, y: 0.228, w: 0.660, h: 0.030, p: 4 },
    { x: 2.52, y: 0.222, w: 0.380, h: 0.028, p: 4 },
  ], darkMat, 20);
  splitter.name = 'splitter';
  g.add(splitter);

  // C 形日行灯：每侧一整片合并几何，顶点逐个贴在鼻锥前表面上。
  // 竖条与横臂都切成小格：只取四角会让平面弦切进凸起的车头（中段被车壳挡住），
  // 细分后每一小片都贴着曲面走，灯带才完整可见。
  const drlMat = new THREE.MeshBasicMaterial({ color: 0xdcf3ff, side: THREE.DoubleSide });
  const facePatch = (s, y0, y1, z0, z1, ny, nz) => {
    const at = (y, zAbs) => [frontFaceX(hull, y, zAbs) + 0.026, y, s * zAbs];
    const quads = [];
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nz; j++) {
        const ya = y0 + ((y1 - y0) * i) / ny;
        const yb = y0 + ((y1 - y0) * (i + 1)) / ny;
        const za = z0 + ((z1 - z0) * j) / nz;
        const zb = z0 + ((z1 - z0) * (j + 1)) / nz;
        quads.push([at(ya, za), at(ya, zb), at(yb, zb), at(yb, za)]);
      }
    }
    return quads;
  };
  [-1, 1].forEach((s) => {
    const plate = new THREE.Mesh(plateGeometry([
      ...facePatch(s, 0.335, 0.575, 0.552, 0.622, 4, 1),   // 外竖条
      ...facePatch(s, 0.518, 0.575, 0.452, 0.552, 1, 3),   // 上横臂（向内）
      ...facePatch(s, 0.335, 0.392, 0.452, 0.552, 1, 3),   // 下横臂（向内）
    ]), drlMat);
    plate.name = 'headlight';
    g.add(plate);
  });

  // 车门后方侧进气 + 刀锋肩线 + 侧裙
  [-1, 1].forEach((s) => {
    const z = loftSideZ(hull, -1.06, 0.550) - 0.024;
    const intake = box(g, 0.92, 0.245, 0.06, -1.06, 0.550, s * z, darkMat);
    intake.rotation.y = s * 0.05;
    intake.name = 'sideIntake';
    const crease = box(g, 1.48, 0.055, 0.045, 0.18, 0.632,
      s * (loftSideZ(hull, 0.18, 0.632) - 0.012), darkMat);
    crease.rotation.z = 0.03;
    crease.name = 'shoulderLine';
    box(g, 1.92, 0.130, 0.07, -0.12, 0.205, s * 0.868, darkMat).name = 'sideSkirt';
  });

  // 天鹅颈大尾翼：翼面 + 自甲板升起的立柱 + 抱住翼面上表面的横臂 + 大端板
  const wing = box(g, 0.48, 0.05, 1.70 * tw.wingScale, -2.215, 1.205, 0, darkMat);
  wing.rotation.z = 0.07 + tw.wingTilt;
  wing.name = 'rearWing';
  [-1, 1].forEach((s) => {
    box(g, 0.10, 0.360, 0.11, -2.090, 1.010, s * 0.520, darkMat).name = 'wingStem';
    box(g, 0.32, 0.055, 0.08, -2.235, 1.212, s * 0.520, darkMat).name = 'swanNeckArm';
    box(g, 0.430, 0.250, 0.04, -2.215, 1.218, s * 0.850 * tw.wingScale, darkMat)
      .name = 'wingEndplate';
  });

  // 尾部：贯穿尾灯条 + 黑色尾板 + 竖向鳍片扩散器（无排气：纯电）
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff3346 });
  box(g, 0.05, 0.080, 1.340, -2.418, 0.640, 0, tailMat).name = 'taillight';
  box(g, 0.05, 0.200, 1.180, -2.412, 0.470, 0, darkMat).name = 'rearPanel';
  box(g, 0.40, 0.155, 1.400, -2.300, 0.240, 0, darkMat).name = 'diffuser';
  [-1, 1].forEach((s) => box(g, 0.36, 0.150, 0.045, -2.270, 0.240, s * 0.460, darkMat).name = 'diffuserFin');

  // 轮组：宽胎 + 亮银多辐轮圈（青绿车漆下更显层次）
  const spokeMat = rimMaterial(0xb9c2cc, THREE.DoubleSide);
  addSpokeWheels(ctx, [[1.32, 0.835], [1.32, -0.835], [-1.42, 0.860], [-1.42, -0.860]],
    { w: 1.04, h: 0.700, d: 0.480, y: 0.390 },
    { spokes: 10, inner: 0.14, spokeMat });
}

// ---- 保时捷 911 GT3 RS（992）：按三张实拍图还原 ----
// 造型要点：
//   · 圆灯隆起在翼子板上、机盖低于翼子板（911 的家族比例）
//   · 黑色机盖 + 两片大 NACA 散热口；车顶中央进气口（GT3 RS 特有）
//   · 宽体后轮拱 + 前轮后的导流鳍；直立风挡、连续下滑的 Fastback 车顶
//   · 天鹅颈大尾翼（双立柱 + 大端板），翼面高过车顶；贯穿式尾灯条
//   · 中置双出排气、扩散器、金色中央锁止多辐轮圈
function buildGT3RS(ctx) {
  const { g, bodyMat, darkMat, glassMat } = ctx;
  const tw = ctx.tw;
  const hullMat = paintMaterial(bodyMat.color.getHex(), THREE.DoubleSide);
  const canopyMat = glassMaterial(glassMat.color.getHex(), THREE.DoubleSide);

  // 主车壳：后轮拱最宽 0.985 → 收腰 0.905 → 前轮拱 0.980 → 钝鼻 0.56
  const hull = [
    { x: -2.22, y: 0.500, w: 0.860, wTop: 0.780, wBot: 0.700, hT: 0.190, hB: 0.185, p: 3.0 },
    { x: -2.05, y: 0.505, w: 0.940, wTop: 0.860, wBot: 0.750, hT: 0.215, hB: 0.200, p: 3.1 },
    { x: -1.82, y: 0.515, w: 0.980, wTop: 0.900, wBot: 0.790, hT: 0.290, hB: 0.210, p: 3.2 },
    { x: -1.55, y: 0.518, w: 0.985, wTop: 0.900, wBot: 0.800, hT: 0.300, hB: 0.215, p: 3.2 },
    { x: -1.25, y: 0.512, w: 0.955, wTop: 0.880, wBot: 0.800, hT: 0.285, hB: 0.210, p: 3.2 },
    { x: -0.85, y: 0.500, w: 0.915, wTop: 0.850, wBot: 0.790, hT: 0.235, hB: 0.200, p: 3.2 },
    { x: -0.35, y: 0.492, w: 0.905, wTop: 0.840, wBot: 0.785, hT: 0.230, hB: 0.195, p: 3.2 },
    { x: 0.15, y: 0.492, w: 0.915, wTop: 0.840, wBot: 0.790, hT: 0.232, hB: 0.196, p: 3.2 },
    { x: 0.65, y: 0.498, w: 0.945, wTop: 0.830, wBot: 0.800, hT: 0.238, hB: 0.200, p: 3.3 },
    { x: 1.02, y: 0.505, w: 0.975, wTop: 0.810, wBot: 0.810, hT: 0.245, hB: 0.205, p: 3.4 },
    { x: 1.28, y: 0.508, w: 0.980, wTop: 0.780, wBot: 0.815, hT: 0.248, hB: 0.206, p: 3.4 },
    { x: 1.58, y: 0.497, w: 0.935, wTop: 0.700, wBot: 0.810, hT: 0.232, hB: 0.200, p: 3.3 },
    { x: 1.85, y: 0.482, w: 0.875, wTop: 0.600, wBot: 0.800, hT: 0.208, hB: 0.190, p: 3.2 },
    { x: 2.08, y: 0.465, w: 0.800, wTop: 0.500, wBot: 0.780, hT: 0.182, hB: 0.175, p: 3.1 },
    { x: 2.24, y: 0.450, w: 0.700, wTop: 0.400, wBot: 0.720, hT: 0.158, hB: 0.160, p: 3.0 },
    { x: 2.33, y: 0.438, w: 0.560, wTop: 0.300, wBot: 0.600, hT: 0.135, hB: 0.140, p: 2.9 },
  ];
  g.add(loftHull(hull, hullMat, 34));

  // 座舱罩：直立风挡 + 平顶 + 一路滑到后甲板的 Fastback（车顶 1.21）
  // 911 的车顶是"长平台 + 缓下坡"，不是圆顶：中段刻意压平，后窗拉得更长
  const canopy = loftHull([
    { x: -1.30, y: 0.700, w: 0.300, hT: 0.030, hB: 0.140, p: 2.8 },
    { x: -1.05, y: 0.740, w: 0.460, hT: 0.130, hB: 0.160, p: 3.0 },
    { x: -0.75, y: 0.780, w: 0.560, hT: 0.290, hB: 0.180, p: 3.1 },
    { x: -0.40, y: 0.800, w: 0.615, hT: 0.410, hB: 0.180, p: 3.2 },
    { x: 0.00, y: 0.805, w: 0.625, hT: 0.405, hB: 0.180, p: 3.2 },
    { x: 0.38, y: 0.800, w: 0.600, hT: 0.360, hB: 0.180, p: 3.1 },
    { x: 0.66, y: 0.770, w: 0.500, hT: 0.230, hB: 0.170, p: 3.0 },
    { x: 0.90, y: 0.740, w: 0.320, hT: 0.100, hB: 0.160, p: 2.8 },
  ], canopyMat, 26);
  canopy.name = 'canopy';
  g.add(canopy);

  // 黑色机盖：911 的机盖低于两侧翼子板，黑色碳纤盖板贴在顶面上
  const hoodPanel = loftHull([
    { x: 1.02, y: loftTopY(hull, 1.02, 0) - 0.006, w: 0.440, h: 0.014, p: 4 },
    { x: 1.35, y: loftTopY(hull, 1.35, 0) - 0.006, w: 0.420, h: 0.014, p: 4 },
    { x: 1.68, y: loftTopY(hull, 1.68, 0) - 0.006, w: 0.380, h: 0.014, p: 4 },
    { x: 1.95, y: loftTopY(hull, 1.95, 0) - 0.006, w: 0.320, h: 0.013, p: 4 },
    { x: 2.16, y: loftTopY(hull, 2.16, 0) - 0.006, w: 0.240, h: 0.012, p: 4 },
  ], darkMat, 18);
  hoodPanel.name = 'hoodPanel';
  g.add(hoodPanel);

  // 机盖两片 NACA 散热口（GT3 RS 标志性的黑色开口）
  [-1, 1].forEach((s) => {
    const v = box(g, 0.36, 0.022, 0.20, 1.44,
      loftTopY(hull, 1.44, 0.20) - 0.004, s * 0.20, darkMat);
    v.rotation.z = -0.05;
    v.name = 'nacaDuct';
  });

  // 车顶中央进气口（GT3 RS 特有，给自然吸气水平对置六缸供气）
  box(g, 0.46, 0.085, 0.34, -0.52, 1.238, 0, darkMat).name = 'roofScoop';

  // 圆灯：隆起在翼子板顶上的球面灯组（灯罩要探出车壳，否则只露出一条边）
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
  const lensGeo = new THREE.SphereGeometry(0.140, 14, 10);
  [-1, 1].forEach((s) => {
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(1.70, 0.686, s * 0.590);
    lens.scale.set(1, 0.82, 1.10);
    lens.name = 'headlight';
    g.add(lens);
  });

  // 前保险杠：中央进气 loft + 两侧小进气 + 前铲
  const intake = loftHull([
    { x: 2.02, y: 0.318, w: 0.780, h: 0.092, p: 5 },
    { x: 2.18, y: 0.312, w: 0.700, h: 0.088, p: 5 },
    { x: 2.28, y: 0.306, w: 0.580, h: 0.082, p: 5 },
    { x: 2.36, y: 0.300, w: 0.400, h: 0.074, p: 5 },
  ], darkMat, 22);
  intake.name = 'frontIntake';
  g.add(intake);

  const splitter = loftHull([
    { x: 1.96, y: 0.238, w: 0.845, h: 0.026, p: 4 },
    { x: 2.16, y: 0.232, w: 0.780, h: 0.028, p: 4 },
    { x: 2.30, y: 0.226, w: 0.630, h: 0.028, p: 4 },
    { x: 2.40, y: 0.220, w: 0.360, h: 0.026, p: 4 },
  ], darkMat, 20);
  splitter.name = 'splitter';
  g.add(splitter);

  // 前轮后的导流口 + 侧裙 + 后轮前进气
  [-1, 1].forEach((s) => {
    box(g, 0.30, 0.150, 0.05, 0.78, 0.560, s * 0.965, darkMat).name = 'sideIntake';
    box(g, 1.72, 0.090, 0.06, -0.10, 0.185, s * 0.845, darkMat).name = 'sideSkirt';
  });

  // 天鹅颈大尾翼：双立柱 + 翼面 + 大端板（翼面高过车顶，且整体压在车尾上方）
  const wing = box(g, 0.52, 0.05, 1.74 * tw.wingScale, -2.060, 1.262, 0, darkMat);
  wing.rotation.z = 0.06 + tw.wingTilt;
  wing.name = 'rearWing';
  [-1, 1].forEach((s) => {
    box(g, 0.13, 0.420, 0.10, -1.960, 1.070, s * 0.470, darkMat).name = 'swanPylon';
    box(g, 0.440, 0.265, 0.045, -2.060, 1.272, s * 0.860 * tw.wingScale, darkMat)
      .name = 'wingEndplate';
  });

  // 尾部：贯穿式尾灯条 + 中置双出排气 + 扩散器
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
  box(g, 0.05, 0.070, 1.220, -2.238, 0.618, 0, tailMat).name = 'taillight';
  // 尾灯之下整片黑色后保险杠（实车后半部即碳纤黑），排气与扩散器都嵌在里面
  box(g, 0.04, 0.190, 1.120, -2.244, 0.455, 0, darkMat).name = 'rearBumper';
  const pipeGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.10, 12);
  [-0.09, 0.09].forEach((z) => {
    const p = new THREE.Mesh(pipeGeo, darkMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-2.262, 0.320, z);
    g.add(p);
  });
  box(g, 0.34, 0.150, 1.180, -2.180, 0.232, 0, darkMat).name = 'diffuser';
  [-1, 1].forEach((s) => box(g, 0.30, 0.145, 0.04, -2.140, 0.232, s * 0.400, darkMat).name = 'diffuserFin');

  // 轮组：中央锁止金色多辐轮圈（实车为镁合金中央锁止轮）
  const spokeMat = rimMaterial(0xcf9f4a, THREE.DoubleSide);
  addSpokeWheels(ctx, [[1.22, 0.780], [1.22, -0.780], [-1.30, 0.800], [-1.30, -0.800]],
    { w: 1.00, h: 0.680, d: 0.440, y: 0.380 },
    { spokes: 10, inner: 0.15, spokeMat });
}

const BUILDERS = {
  formula: buildFormula, lmp: buildLmp, gt: buildGt,
  hypercar: buildHypercar, sport: buildSport, wedge: buildWedge,
};

// 个别车型有专属造型，优先按车辆 id 选择，其余回退到类别剪影
const BUILDERS_BY_ID = {
  jesko: buildJesko,
  chiron: buildChiron,
  turbos: buildTurbos,
  sf90xx: buildSf90xx,
  bolide: buildBolide,
  vulcan: buildVulcan,
  laferrari: buildLaFerrari,
  hongs9: buildS9,
  u9x: buildU9X,
  gt3rs: buildGT3RS,
};


// 侧视剪影 SVG：与 3D 参数同源，每类一张，不是 38 张图。
// 坐标：viewBox 120x44，车头朝右。
export function silhouetteSvg(type, color) {
  const c = '#' + (color >>> 0).toString(16).padStart(6, '0');
  const glass = '#0e2937';
  const dark = '#14171d';
  // [车身主path, 座舱path, 尾翼rect, 前轮x, 后轮x, 轮r]
  const S = {
    formula: {
      body: 'M14 30 L40 30 L46 24 L74 24 L82 30 L104 30 L104 34 L14 34 Z',
      cabin: 'M52 24 L58 18 L70 18 L74 24 Z',
      wing: '<rect x="8" y="12" width="4" height="16" fill="' + dark + '"/>'
        + '<rect x="98" y="32" width="18" height="3" fill="' + dark + '"/>',
      wheels: [30, 88], r: 7, open: true,
    },
    lmp: {
      body: 'M10 30 L30 30 L36 24 L76 24 L86 30 L110 30 L110 35 L10 35 Z',
      cabin: 'M50 24 L56 16 L72 16 L78 24 Z',
      wing: '<rect x="16" y="14" width="3" height="14" fill="' + dark + '"/>'
        + '<rect x="8" y="18" width="12" height="3" fill="' + dark + '"/>',
      wheels: [32, 92], r: 6,
    },
    gt: {
      body: 'M12 30 L34 30 L40 23 L78 23 L88 30 L108 30 L108 35 L12 35 Z',
      cabin: 'M48 23 L54 15 L74 15 L80 23 Z',
      wing: '<rect x="10" y="8" width="4" height="20" fill="' + dark + '"/>'
        + '<rect x="6" y="8" width="16" height="3" fill="' + dark + '"/>',
      wheels: [32, 92], r: 6,
    },
    hypercar: {
      body: 'M12 30 L36 30 L42 25 L76 25 L86 30 L108 30 L108 35 L12 35 Z',
      cabin: 'M48 25 L55 18 L72 18 L79 25 Z',
      wing: '<rect x="10" y="22" width="12" height="3" fill="' + dark + '"/>',
      wheels: [32, 92], r: 6,
    },
    sport: {
      body: 'M14 30 L38 30 L42 24 L80 24 L88 30 L106 30 L106 36 L14 36 Z',
      cabin: 'M44 24 L48 12 L76 12 L82 24 Z',
      wing: '<rect x="12" y="24" width="10" height="3" fill="' + dark + '"/>',
      wheels: [32, 90], r: 6,
    },
    wedge: {
      body: 'M12 32 L40 30 L52 20 L82 20 L92 28 L108 28 L108 35 L12 35 Z',
      cabin: 'M58 20 L64 14 L78 14 L84 20 Z',
      wing: '<rect x="10" y="20" width="12" height="3" fill="' + dark + '"/>',
      wheels: [32, 92], r: 6,
    },
  };
  const s = S[type] || S.hypercar;
  const wheels = s.wheels.map((x) =>
    `<circle cx="${x}" cy="36" r="${s.r}" fill="${dark}"/>`
    + `<circle cx="${x}" cy="36" r="${(s.r * 0.45).toFixed(1)}" fill="#3a4250"/>`).join('');
  return `<svg viewBox="0 0 120 44" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
    + `<path d="${s.body}" fill="${c}"/>`
    + `<path d="${s.cabin}" fill="${glass}"/>`
    + s.wing + wheels + `</svg>`;
}

export class Car {
  // realModel=false 用于首屏占位车：只造程序化车身，开局时再按真实开赛重建
  constructor(track, spec, isPlayer = false, driveMode = 'drift', realModel = true) {
    this.track = track;
    this.spec = spec;
    this.isPlayer = isPlayer;
    this.driveMode = driveMode === 'grip' ? 'grip' : 'drift';

    this.x = 0;
    this.z = 0;
    this.y = 0;          // 路面高度（立体赛道）：由 track.yAt / project 给定，物理仍在 XZ 平面
    this.pitch = 0;      // 车身俯仰（弧度），由纵坡平滑得到，只影响外观
    this.heading = 0;
    this.speed = 0;
    this.steer = 0;
    this.drift = 0;
    this.sliding = false;
    this.slipping = false;
    this.slipTimer = 0;
    this.longAccel = 0;
    this.s = 0;
    this.offset = 0;
    this.traveled = 0;
    this.deltaTraveled = 0;
    this.finished = false;
    this.finishTime = 0;
    this.justHitWall = false;
    this.hitCooldown = 0;
    this.wallHits = 0;
    this.wallContact = false;
    this.wallContactSide = 0;

    // 手刹漂移 / 稳定性
    this.prevHandbrake = false;
    this.prevBrake = false;
    this.handbrakeTime = 0;
    this.handbrakeTicks = 0; // 漂移长按手刹已结算的降速次数
    this.handbrakeDriftTime = 0; // 本次按住手刹中处于漂移状态的时长（秒）
    this.driftTimer = 0;
    this.driftArm = 0; // 手刹按下事件的有效窗口
    this.steerArm = 0; // 方向按下事件的有效窗口
    this.steerArmDir = 0;
    this.prevSteerInput = 0;
    this.driftDir = 0; // 起漂方向，用于识别真正的反打
    this.counterSteerTimer = 0;
    this.driftSustain = (spec && spec.driftSustain) || 0.9;
    this.driftHold = Math.min(1, (spec && spec.driftHold) || 0.55); // 反打到退出，最长 1 秒
    this.drifting = false;
    this.slipDeg = 0; // 滑移角（车身侧偏角度，0~180）
    this.driftOverTimer = 0; // 超出红色区间的惩罚计时
    // 漂移控角（目标角 + 横摆伺服）
    this.driftTargetDeg = CAR_SPEC.driftTargetNeutral; // 目标角度（HUD 游标）
    this.driftTargetBump = 0; // 点手刹 + / 点刹 - 的角度偏置
    this.driftSteerHold = 0; // 漂移中方向键连续按住时长
    this.angleYaw = 1; // 角度伺服后的横摆增益倍率
    this.drafting = false; // 是否处于前车尾流中
    this.slipAngle = 0;
    this.driftAngle = 0;
    this.tireUtil = 0; // 轮胎占用率（0~∞，>1 视为打滑）
    this.lockTimer = 0;
    this.lockSpin = 0;
    this.lostControl = false;
    this.justLocked = false;

    // 速度向量模型（世界坐标速度，与车头解耦 → 漂移外抛/内收）
    this.vx = 0;
    this.vz = 0;
    this.terrain = 'road';
    this.tireState = 'grip'; // grip | slip | drift | lock | spin
    this.wasDrifting = false;

    // 漂移积分
    this.driftScore = 0;
    this.rewardPending = null;

    // 纵向加速度（重心转移用）
    this.longAccel = 0;

    // 氮气
    this.nitro = 0;
    this.nitroActive = false;
    this.nitroBoosting = false;
    this.nitroTimer = 0;
    this.nitroBurstTime = 0;

    // 车车碰撞锁胎
    this.collisionLock = 0;

    this.frontWheels = [];
    this._realModel = realModel !== false; // 首屏占位车传 false，开赛时按正常路径重建
    this.mesh = this._build(spec.color, spec.accent, isPlayer, spec.type);
  }

  // 释放本车占用的 GPU 资源。buildCarModel 每辆车都会新建材质与几何，
  // 换赛道/重开时若只 remove 不 dispose，等于每局泄漏一份。
  dispose() {
    const geos = new Set();
    const mats = new Set();
    if (this.mesh) {
      this.mesh.traverse((obj) => {
        // 真实车模的几何/材质/贴图来自全局缓存，多个实例共享，不能在这里释放
        if (obj.userData.sharedModel) return;
        if (obj.geometry) geos.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else if (obj.material) mats.add(obj.material);
      });
      if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
    }
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }

  /**
   * 把车辆硬性约束回赛道内。这是最后一道防线。
   *
   * 任何改动位置的代码路径（撞墙响应、车车碰撞位置修正、回赛道）结束后都应调一次，
   * 保证不变量始终成立：车辆中心到中心线的距离 ≤ 半宽 − 车宽/2。
   * 只做位置回推与消除朝外速度分量，不触发撞墙的附加惩罚（不抢主响应的逻辑）。
   *
   * @returns {boolean} 是否发生了纠正
   */
  enforceTrackBounds() {
    const base = CAR_SPEC;
    const limit = this.track.halfWidth - base.width / 2;
    let proj = this.track.project(this.x, this.z, this.s, this.y);
    let over = Math.abs(proj.offset) - limit;
    if (!(over > 0)) return false;
    // 真要纠正时，用全局最近点复核：提示窗可能把车夹到错误的一侧，
    // 那会把车"推"到更远的地方。全局搜索只在需要纠正的帧发生，代价可忽略。
    // 必须带上高度：立交上下层平面重合，纯 2D 复核会把车吸到另一层。
    const g = this.track.project(this.x, this.z, null, this.y);
    over = Math.abs(g.offset) - limit;
    if (!(over > 0)) {
      this.s = g.s;
      this.offset = g.offset;
      return false;
    }
    proj = g;
    const sgn = Math.sign(proj.offset) || 1;
    const inX = -proj.nx * sgn;
    const inZ = -proj.nz * sgn;
    this.x += inX * over;
    this.z += inZ * over;
    // 消除朝墙外的速度分量：否则下一帧立刻又冲出去，连续碰撞时会越挤越深
    const vn = this.vx * inX + this.vz * inZ;
    if (vn < 0) {
      this.vx -= inX * vn;
      this.vz -= inZ * vn;
      this.speed = this.vx * Math.cos(this.heading) + this.vz * Math.sin(this.heading);
    }
    const re = this.track.project(this.x, this.z, proj.s, this.y);
    this.s = re.s;
    this.offset = re.offset;
    return true;
  }

  reset(s, offset) {
    const p = this.track.pointAt(s, offset);
    this.x = p.x;
    this.z = p.z;
    this.y = p.y || 0;
    this.pitch = Math.atan(p.slope || 0);
    this.heading = p.heading;
    this.speed = 0;
    this.steer = 0;
    this.drift = 0;
    this.sliding = false;
    this.s = this.track.wrapS(s);
    this.offset = offset;

    let d = this.s - this.track.startS;
    // 闭环：里程取模到 [-P/2, P/2)，起点附近重置不会产生错误的长里程；
    // 非闭环：里程就是沿中心线的绝对距离，绝不能取模——否则靠近终点的重置
    // 会被算成几百米的负数，冲线圈数与检查点顺序全部错乱。
    if (this.track.closed) {
      const P = this.track.length;
      d = ((d + P / 2) % P + P) % P - P / 2;
    }
    this.traveled = d;
    this.deltaTraveled = 0;
    this.finished = false;
    this.finishTime = 0;
    this.justHitWall = false;
    this.hitCooldown = 0;
    this.wallHits = 0;

    this._resetDynamic();

    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = -this.heading;
    this.mesh.rotation.z = this.pitch;
  }

  /** K 键：把车放回赛道中心，速度清零，保留比赛进度 */
  resetToTrack() {
    const proj = this.track.project(this.x, this.z, this.s, this.y);
    const p = this.track.pointAt(proj.s, 0);
    this.x = p.x;
    this.z = p.z;
    this.y = p.y || 0;
    this.pitch = Math.atan(p.slope || 0);
    this.heading = p.heading;
    this.speed = 0;
    this.steer = 0;
    this.drift = 0;
    this.s = proj.s;
    this.offset = 0;
    this._resetDynamic();
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = -this.heading;
    this.mesh.rotation.z = this.pitch;
  }

  /** 清零所有动态物理状态（reset / resetToTrack / 冲线后复用） */
  _resetDynamic() {
    this.vx = 0;
    this.vz = 0;
    this.sliding = false;
    this.slipping = false;
    this.slipTimer = 0;
    this.justHitWall = false;
    this.hitCooldown = 0;
    this.wallContact = false;
    this.wallContactSide = 0;
    this.wallHits = 0;
    this.prevHandbrake = false;
    this.prevBrake = false;
    this.handbrakeTime = 0;
    this.handbrakeTicks = 0;
    this.handbrakeDriftTime = 0;
    this.driftTimer = 0;
    this.drifting = false;
    this.wasDrifting = false;
    this.driftDir = 0;
    this.counterSteerTimer = 0;
    this.prevSteerInput = 0;
    this.steerArm = 0;
    this.steerArmDir = 0;
    this.slipAngle = 0;
    this.driftAngle = 0;
    this.driftTargetDeg = CAR_SPEC.driftTargetNeutral;
    this.driftTargetBump = 0;
    this.driftSteerHold = 0;
    this.angleYaw = 1;
    this.tireUtil = 0;
    this.lockTimer = 0;
    this.lockSpin = 0;
    this.lostControl = false;
    this.justLocked = false;
    this.terrain = 'road';
    this.tireState = 'grip';
    this.driftScore = 0;
    this.rewardPending = null;
    this.longAccel = 0;
    this.slipTimer = 0;
    this.slipping = false;
    this.nitro = 0;
    this.nitroActive = false;
    this.nitroBoosting = false;
    this.nitroTimer = 0;
    this.nitroBurstTime = 0;
    this.collisionLock = 0;
    this.driftArm = 0;
    this.slipDeg = 0;
    this.driftOverTimer = 0;
    this.drafting = false;
    this.reverseHold = 0;
  }

  update(dt, input) {
    const base = CAR_SPEC;
    const spec = this.spec;
    this.justHitWall = false;
    this.justLocked = false;
    this.rewardPending = null;
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    this.collisionLock = Math.max(0, this.collisionLock - dt);
    this.wasDrifting = this.drifting;

    const terrain = this.track.terrain(this.s, this.offset);
    this.terrain = terrain;
    this.onSand = terrain === 'sand';
    this.onGrass = terrain === 'grass';
    const onRoad = terrain === 'road';
    const onSand = terrain === 'sand';
    const onGrass = terrain === 'grass';

    const handbrake = !!input.handbrake;
    const throttle = !!input.throttle;
    const brake = !!input.brake;
    const steerInput = clamp(input.steer || 0, -1, 1);
    const handTap = handbrake && !this.prevHandbrake; // 本帧刚按下手刹
    const brakeTap = brake && !this.prevBrake; // 本帧刚按下刹车
    const steerHeld = Math.abs(steerInput) > 0.3;
    const steerTap = steerHeld && (Math.abs(this.prevSteerInput) <= 0.3
      || Math.sign(steerInput) !== Math.sign(this.prevSteerInput));
    const driftAllowed = this.driveMode !== 'grip';
    if (!driftAllowed) {
      this.driftTimer = 0;
      this.drifting = false;
      this.driftArm = 0;
      this.steerArm = 0;
      this.counterSteerTimer = 0;
    } else if (steerTap) {
      // 记录方向“按下事件”，即使点按后已经松开，仍可与 0.7s 内的手刹组合。
      this.steerArm = base.driftInputWindow;
      this.steerArmDir = Math.sign(steerInput);
    }

    // ---- 1. 速度分解到车体坐标系（车头方向 + 侧向） ----
    const h0 = this.heading;
    const fx = Math.cos(h0), fz = Math.sin(h0);
    const rx = -Math.sin(h0), rz = Math.cos(h0);
    let vForward = this.vx * fx + this.vz * fz;
    let vLateral = this.vx * rx + this.vz * rz;
    const speedAbs = Math.hypot(this.vx, this.vz);
    const kmh = speedAbs * 3.6;

    // 滑移角：车头方向与速度方向的夹角（0~180°），用于漂移角度表与分区效果
    const slipDeg = speedAbs > 3 ? Math.abs(Math.atan2(vLateral, vForward)) * 180 / Math.PI : 0;
    this.slipDeg = slipDeg;

    // ---- 2. 氮气：按住持续喷发，点按为短促喷发；漂移中同样可以喷 ----
    const nitroWant = !!input.nitro;
    if (!this.nitroActive && nitroWant && this.nitro >= base.nitroReadyMin && this.lockTimer <= 0) {
      this.nitroActive = true;
      this.nitroBoosting = true;
      this.nitroTimer = Math.min(base.nitroDuration, this.nitro / base.nitroDrain);
      this.nitroBurstTime = base.nitroBurstTime;
    }
    if (this.nitroActive) {
      this.nitroBoosting = true;
      this.nitroTimer -= dt;
      this.nitroBurstTime = Math.max(0, this.nitroBurstTime - dt);
      this.nitro = Math.max(0, this.nitro - base.nitroDrain * dt);
      const keepGoing = nitroWant || this.nitroBurstTime > 0;
      if (this.nitro <= 0 || this.nitroTimer <= 0 || !keepGoing) {
        this.nitroActive = false;
        this.nitroBoosting = false;
        this.nitroTimer = 0;
        this.nitroBurstTime = 0;
      }
    }

    // ---- 3. 手刹 + 方向起漂：两个按下事件的先后间隔不得超过 0.7s ----
    const enterDrift = (dir) => {
      if (!driftAllowed || speedAbs < 5) return;
      this.driftTimer = Math.max(this.driftTimer, this.driftSustain);
      this.driftDir = dir;
      this.counterSteerTimer = 0;
      // 一次组合只能起漂一次；反打超时后也必须重新按手刹，不可只动方向续上。
      this.driftArm = 0;
      this.steerArm = 0;
      // 符号必须是"减"：自然侧滑与横摆角速度反号（车头领先速度方向）。
      vLateral -= dir * Math.min(base.driftImpulseMax, speedAbs * base.driftImpulseRatio);
      vForward *= base.driftEntryForwardCut;
    };
    if (handTap) {
      this.handbrakeTime = 0;
      this.handbrakeTicks = 0;
      this.handbrakeDriftTime = 0;
      if (driftAllowed) this.driftArm = base.driftInputWindow;
      if (this.drifting) {
        // 漂移中点手刹：车头再摆一下（摆角变大），同时把侧滑收回弯心 → 漂移半径向内缩
        const vs = Math.sign(vLateral) || Math.sign(steerInput) || 1;
        vLateral *= base.driftTapTuck;
        this.heading -= vs * base.driftTapYaw;
      }
    }
    // 漂移中手刹控速：点按小幅降速；长按每 0.6s 降 18%，且只在角度超过目标时生效
    const cutSpeed = (k) => { vForward *= k; vLateral *= k; };
    if (handbrake) {
      this.handbrakeTime += dt;
      if (this.drifting) {
        this.handbrakeDriftTime += dt;
        // 按住时长（毫秒累计，dt 来自 rAF 时间戳）：越久 → 轨迹越往弯心收，车头摆角越大。
        const heldMs = this.handbrakeDriftTime * 1000;
        const ramp = Math.min(1, heldMs / (base.driftHoldRamp * 1000));
        const vs = Math.sign(vLateral) || Math.sign(steerInput) || 1;
        vLateral *= Math.max(0, 1 - base.driftHoldShrink * ramp * dt);
        this.heading -= vs * base.driftHoldYaw * ramp * dt;
        while (this.handbrakeDriftTime >= (this.handbrakeTicks + 1) * base.driftHoldCutInterval) {
          this.handbrakeTicks += 1;
          if (this.slipDeg > this.driftTargetDeg + 10) cutSpeed(base.driftHoldCutRatio);
        }
      } else {
        this.handbrakeDriftTime = 0;
        this.handbrakeTicks = 0;
        if (this.handbrakeTime > 0.12) vForward *= Math.max(0, 1 - 0.95 * dt);
      }
    } else if (this.prevHandbrake && this.drifting && this.handbrakeDriftTime < base.driftHoldCutInterval) {
      cutSpeed(base.driftTapSpeedCut);
    }
    if (!this.drifting && driftAllowed) {
      if (handTap && this.steerArm > 0) enterDrift(this.steerArmDir);
      else if (steerTap && this.driftArm > 0) enterDrift(Math.sign(steerInput));
    }
    this.prevHandbrake = handbrake;
    this.prevBrake = brake;
    this.prevSteerInput = steerInput;
    this.driftArm = Math.max(0, this.driftArm - dt);
    this.steerArm = Math.max(0, this.steerArm - dt);
    this.driftTimer = Math.max(0, this.driftTimer - dt);

    // ---- 4. 本帧是否漂移的预估（漂移中氮气同样保持喷发加速） ----
    const latKmhEst = Math.abs(vLateral) * 3.6;
    // 漂移状态只能由手刹开启：driftTimer 只在 enterDrift（点/按住手刹 + 方向）里写入。
    // 不再"侧滑够大就自动算漂移"——那会让纯转向也白嫖漂移的物理参数。
    const driftingEst = driftAllowed && this.driftTimer > 0 && speedAbs > 6 && this.lockTimer <= 0;
    // 半滑打滑（负面状态）：没起漂，却已经横着擦地。胎痕照出，但会大幅掉速并可能锁胎。
    const slippingNow = !driftingEst && this.lockTimer <= 0 && speedAbs > 8
      && latKmhEst > base.slipEnterKmh && slipDeg > base.slipEnterDeg;
    if (this.nitroActive) this.nitroBoosting = true; // 漂移不中断喷发

    // ---- 4.5 漂移角度区间：绿 / 黄 / 红 / 超红 ----
    // 区间决定转向增益、动力输出、掉速与氮气积攒效率
    const driftZone = !driftingEst ? 'none'
      : slipDeg > base.driftOverAngle ? 'over'
      : slipDeg >= 60 ? 'red'
      : slipDeg >= 30 ? 'yellow' : 'green';
    const zoneYaw = driftZone === 'green' ? 1.12 : driftZone === 'red' ? 0.8 : driftZone === 'over' ? 0.55 : 1;
    const zoneNitroGain = driftZone === 'green' ? 0.8
      : driftZone === 'yellow' ? 1.15
      : driftZone === 'red' ? 1.5
      : driftZone === 'over' ? 0.4 : 1;

    // ---- 4.6 漂移目标角：按住方向越久目标角越大，点手刹 + / 点刹 - 微调 ----
    if (driftingEst) {
      const steerHeld = Math.abs(steerInput) > 0.3;
      if (steerHeld) this.driftSteerHold = Math.min(base.driftTargetHold, this.driftSteerHold + dt);
      else this.driftSteerHold = Math.max(0, this.driftSteerHold - dt * 2.6);

      if (handTap) this.driftTargetBump += base.driftTapAngle;
      if (brakeTap) this.driftTargetBump -= base.driftTapAngle;
      // 按住手刹：目标摆角持续变大（按住越久摆角越大），松手后按 driftTapDecay 回落
      if (handbrake) this.driftTargetBump += base.driftHoldBumpRate * dt;
      this.driftTargetBump = clamp(
        this.driftTargetBump - base.driftTapDecay * dt,
        -20,
        34
      );

      const baseTarget = steerHeld
        ? base.driftTargetMin + (base.driftTargetMax - base.driftTargetMin) * (this.driftSteerHold / base.driftTargetHold)
        : base.driftTargetNeutral;
      this.driftTargetDeg = clamp(
        baseTarget + this.driftTargetBump,
        base.driftTargetFloor,
        base.driftTargetLimit
      );

      // 角度超过目标 → 少转（车头不再继续甩）；不足 → 多转
      const angErr = slipDeg - this.driftTargetDeg;
      this.angleYaw = clamp(
        1 - angErr / base.driftAngleSpan,
        base.driftAngleYawMin,
        base.driftAngleYawMax
      );
    } else {
      this.driftSteerHold = 0;
      this.driftTargetBump = 0;
      this.driftTargetDeg = base.driftTargetNeutral;
      this.angleYaw = 1;
    }

    // ---- 5. 转向：低速灵活，高速变慢（避免猛打方向 / 迅速掉头） ----
    const speedT = Math.min(1, kmh / 120);
    const steerScore = spec.score ? spec.score.steer : 6;
    const steerScale = 0.85 + (steerScore - 1) * 0.03;
    const steerReduction = 1 - 0.64 * speedT; // 120km/h 时只剩 36% 转向
    const steerLimit = base.maxSteer * steerScale * steerReduction;
    const locked = this.lockTimer > 0 || this.collisionLock > 0;
    const targetSteer = locked ? 0 : steerInput * steerLimit;
    // 漂移中降低打舵/回正速率，让“点按方向”能落在中间舵角，而不是一按就满舵
    const turnRate = base.steerRate * (0.9 + (steerScore - 1) * 0.02) * (driftingEst ? base.driftSteerRateMult : 1);
    const returnRate = base.steerReturn * (driftingEst ? base.driftReturnMult : 1);
    const rate = Math.abs(targetSteer) > Math.abs(this.steer) ? turnRate : returnRate;
    this.steer += clamp(targetSteer - this.steer, -rate * dt, rate * dt);

    // ---- 6. 横摆（车头旋转）：低速灵活、高速抑制；漂移时甩尾增强 ----
    const yawSpeedFactor = Math.min(1.5, Math.max(0, speedAbs) / 9);
    const yawRate = base.yawBase * (1 - 0.30 * speedT);
    const driftYaw = driftingEst ? spec.driftSteer * zoneYaw * this.angleYaw : 1;
    // 重心转移（上一帧的纵向加速度）：加速 → 载荷后移、前轮抓地降 → 推头；
    // 刹车/收油 → 载荷前移、后轮抓地降 → 车尾更容易转。这是"刹车甩尾"的来源。
    const wt = clamp(this.longAccel / base.transferRef, -1, 1);
    const transferYaw = 1 - wt * (driftingEst ? base.transferYawDrift : base.transferYaw);
    const omega = this.steer * yawRate * yawSpeedFactor * driftYaw * transferYaw;
    this.heading += omega * dt;

    // ---- 7. 失控锁胎（持续打死方向的惩罚） ----
    if (this.lockTimer > 0) {
      this.lockTimer -= dt;
      vForward *= Math.max(0, 1 - 0.12 * dt);
      this.heading += this.lockSpin * dt;
      this.drifting = false;
      this.lostControl = true;
      if (this.lockTimer <= 0) {
        this.lostControl = false;
      }
    } else {
      this.lostControl = false;
    }

    // ---- 8. 油门 / 刹车（氮气增益、地形、碰撞抑制、漂移角度分区） ----
    const boosting = this.nitroActive && this.nitroBoosting;
    const nitroTopMult = spec.nitroTopMult || base.nitroSpeedMult;
    // 尾流：极速 +10%、加速 +12%
    const draftMult = this.drafting ? 1.1 : 1;
    const effMax = spec.maxSpeed * (boosting ? nitroTopMult : 1) * draftMult;
    const terrainAccel = onGrass ? 0.62 : onSand ? 0.76 : 1;
    const lockSuppress = this.collisionLock > 0 ? base.collisionPowerMult : 1;
    // 刹车/手刹优先级高于油门：无论先后或长短按，只要仍按住就完全中断动力。
    // 松开后若油门仍按住，下一物理帧直接恢复；无需重新踩油或等待计时。
    const powerAllowed = !brake && !handbrake;
    // 漂移角度区间：黄区降低动力但不至于断油，超红区进一步压低输出
    const zonePower = driftZone === 'yellow' ? base.driftYellowPower : driftZone === 'over' ? base.driftOverPower : 1;

    let drive = 0;
    if (throttle && powerAllowed && this.lockTimer <= 0) {
      const load = Math.max(0.15, 1 - Math.max(0, vForward) / effMax);
      drive += spec.accel * load * terrainAccel * (boosting ? base.nitroAccelMult : 1) * lockSuppress * zonePower * (this.drafting ? 1.12 : 1);
    }
    if (brake) {
      if (vForward > 0.5) {
        drive -= base.brakeAccel;
        this.reverseHold = 0;
      } else {
        // 停稳后需继续按住 0.25s 才挂倒挡：原版 vForward<0.5 立刻给倒车加速度，
        // 长按 S 会"刹停 → 自动倒退"，进出弯时很容易误触发。
        this.reverseHold += dt;
        if (vForward < -0.2 || this.reverseHold > 0.25) drive -= base.reverseAccel;
        else drive -= vForward * 3.0;
      }
    } else {
      this.reverseHold = 0;
    }
    if (!throttle && !brake && !handbrake) {
      if (Math.abs(vForward) > 0.15) drive -= Math.sign(vForward) * base.rolling;
      else drive -= vForward * 2.5;
    }
    // 坡度重力：上坡掉速、下坡加速。物理仍在 XZ 平面推进，只把「重力沿坡面的分量」
    // 折算成纵向加速度；坡度由赛道中心线给出（dy/ds），10% 的坡约 -0.98 m/s²。
    const grade = -9.81 * clamp(this.track.slopeAt(this.s), -0.25, 0.25);
    const driveTotal = drive + grade;
    vForward += driveTotal * dt;
    // 纵向加速度（平滑）：直接取本帧驱动力指令，供下一帧的重心转移使用。
    // 用 drive 而不是速度差分，避免撞墙/限速钳位造成的尖峰污染载荷转移。
    this.longAccel += (driveTotal - this.longAccel) * Math.min(1, dt * base.transferSmooth);

    // 风阻：F = 0.5·ρ·CdA·v²，折算成速度衰减率作用在整车速度上。
    // aeroDragScale 保留原有极速手感，只让直道尾速"真实地"慢一点。
    const dragK = Math.min(0.6,
      0.5 * base.airDensity * (spec.cdA || base.aeroCdA) * speedAbs / (spec.mass || base.aeroMass) * base.aeroDragScale);
    if (dragK > 0) {
      const dragFade = Math.max(0, 1 - dragK * dt);
      vForward *= dragFade;
      vLateral *= dragFade;
    }

    // 漂移角度区间效果：绿区增速 / 红区掉速 / 超红区快速掉速（手刹甩尾时不额外刹车）
    if (driftZone === 'green') {
      // 原版把这一项放在油门判断之外：松油门维持 20~30° 滑移就能持续加速，
      // 等于"漂移免费加速"。改为必须给油才生效。
      if (throttle && powerAllowed) {
        // 绿区增速同样受刹车/手刹断油约束，不能绕过动力优先级。
        const greenLoad = clamp(1 - vForward / effMax, 0.15, 1);
        vForward += base.driftGreenBoost * dt * greenLoad;
      }
    } else if ((driftZone === 'red' || driftZone === 'over') && !handbrake) {
      const decel = driftZone === 'over' ? base.driftOverDecel : base.driftRedDecel;
      const k = Math.max(0, 1 - decel * dt);
      vForward *= k;
      vLateral *= k;
    }

    // 超出红色区间（>100° 且未拉手刹）：限速 + 动力抑制
    if (driftZone === 'over' && !handbrake) this.driftOverTimer = base.driftOverTime;
    else this.driftOverTimer = Math.max(0, this.driftOverTimer - dt);
    if (this.driftOverTimer > 0) {
      const cap = spec.maxSpeed * base.driftOverCap;
      const sp = Math.hypot(vForward, vLateral);
      if (sp > cap) {
        const k = cap / sp;
        vForward *= k;
        vLateral *= k;
      }
    }

    // 碰撞限速：普通锁胎 / 刚性撞墙限速
    if (this.collisionLock > 0) {
      const cap = spec.maxSpeed * base.collisionSpeedCap;
      if (vForward > cap) vForward = cap;
    }
    // 氮气结束不再把速度一帧钳到常规极速（原版单帧可从 472 掉到 350 km/h）：
    // 超过当前上限的部分按 28 m/s² 收回，约 1 秒回到极速，靠阻力过渡。
    if (vForward > effMax) vForward = Math.max(effMax, vForward - 28 * dt);
    const hardCeiling = effMax + spec.maxSpeed * (nitroTopMult - 1) * draftMult;
    vForward = clamp(vForward, -base.reverseMax, hardCeiling);

    // ---- 9. 抓地力：把侧向速度拉回车头方向（外抛 / 内收的核心） ----
    let grip = spec.grip;
    if (onSand) grip *= 0.52; // 沙地抓地低 → 易空转、易抱死
    else if (onGrass) grip *= 0.3; // 草地抓地极低 → 极易打滑漂移
    if (handbrake) grip *= 0.34; // 手刹大幅丢抓地 → 外抛甩尾
    if (brake && !handbrake) grip *= 1.28; // 刹车增大抓地 → 内收拉回
    if (driftingEst) grip *= spec.driftGrip;
    if (this.lockTimer > 0) grip *= 0.2;
    if (this.collisionLock > 0) grip *= 0.35;

    // 下压力：F = 0.5·ρ·ClA·v²。按车重折算成"几倍车重"，再提升侧向抓地。
    // 低速几乎无增益、高速明显贴地；ClA 大的车（方程/GT）高速弯更稳。
    const dfN = 0.5 * base.airDensity * (spec.clA || base.aeroClA) * speedAbs * speedAbs;
    const dfLoad = Math.min(base.downforceMaxLoad, dfN / ((spec.mass || base.aeroMass) * 9.81));
    let downforce = 1 + dfLoad * base.downforceGripGain;
    if (driftingEst) downforce = 1 + (downforce - 1) * base.downforceDriftMult;
    grip *= downforce;

    // 摩擦圆：轮胎合力有上限，油门/刹车占用的纵向力越多，可用的侧向抓地越少。
    // 于是"一边满油一边满抓地过弯"不再成立：要么收油保线路，要么给油接受外抛。
    const longUseRaw = throttle ? clamp(drive / Math.max(1, spec.accel), 0, 1)
      : brake ? clamp(-drive / base.brakeAccel, 0, 1) : 0;
    // 氮气是强制增压：纵向力被放大，若照常占满摩擦圆，发夹弯一边喷一边打方向必然滑
    const longUse = boosting ? longUseRaw * base.tireNitroLongMult : longUseRaw;
    grip *= Math.sqrt(Math.max(0, 1 - base.frictionCircle * longUse * longUse));

    // 重心转移对整体侧向抓地的轻微影响：加速略增（后轴加载）、刹车略减（后轴卸载）
    grip *= 1 + wt * base.transferGrip;

    // 半滑打滑的抓地惩罚：胎面已经横着擦，能提供的侧向力下降。
    // 按"超出阈值多少"渐变，避免一过线就从满抓地跌到 72% 的硬切换（撕裂感来源）。
    const slipLatKmh = Math.abs(vLateral) * 3.6;
    if (slippingNow) {
      const overT = clamp((slipLatKmh - base.slipEnterKmh) / 20, 0, 1);
      grip *= 1 - (1 - base.slipGripMult) * overT;
    }

    // ---- 9.5 轮胎饱和（摩擦圆）：占用率 u = √(转弯² + 擦地² + 纵向²) ----
    // 三个分量都按"当前可用侧向抓地"归一化，u > 1 表示轮胎已滑出极限。
    // 打滑 / 锁胎只由这个占用率驱动，与"按住方向多久"完全无关。
    // 喷氮气时给侧向一点额外容错，避免"出弯一点火就横着走"
    const latCap = Math.max(4, grip * base.tireLatCapMult * (boosting ? 1 + base.tireNitroLatBonus : 1));
    const cornerUse = (speedAbs * Math.abs(omega)) / latCap;
    const scrubUse = Math.abs(vLateral) / (latCap * base.tireScrubTime);
    const longCap = brake ? base.brakeAccel * base.tireBrakeCapMult
      : throttle ? Math.max(1, spec.accel) * base.tireThrottleCapMult : Infinity;
    const longUseSat = (Math.abs(drive) / longCap) * (boosting ? base.tireNitroLongMult : 1);
    // 漂移是有意为之，不参与饱和判定，避免把正常甩尾当成失控
    const tireUtilRaw = driftingEst ? 0
      : Math.sqrt(cornerUse * cornerUse + scrubUse * scrubUse + longUseSat * longUseSat);
    // 一阶低通：单个物理帧的尖峰不会立刻把车判成打滑
    this.tireUtil += (tireUtilRaw - this.tireUtil) * Math.min(1, dt * base.tireUtilSmooth);
    const tireUtil = this.tireUtil;
    // 超出极限 → 侧向抓地按超出量渐变下滑（最多扣到 tireSatGripPenalty）
    if (tireUtil > base.tireSatEnter) {
      const over = Math.min(1, (tireUtil - base.tireSatEnter) / 0.5);
      grip *= 1 - (1 - base.tireSatGripPenalty) * over;
    }
    const satOver = Math.max(0, tireUtil - base.tireSatEnter);
    this.gripNow = grip; // 供运行时面板显示最终侧向抓地（m/s²）

    const latDecay = Math.exp(-grip * dt / 3.0);
    vLateral *= latDecay;

    // 漂移阻力：侧滑越大掉速越多
    const latKmh = Math.abs(vLateral) * 3.6;
    if (driftingEst) {
      const drag = 0.05 + latKmh * 0.0022;
      vForward *= Math.max(0, 1 - drag * dt);
    }
    // 半滑打滑的负面代价：横向擦地吃前向速度，且把剩余侧滑迅速磨掉。
    // 同样按滑移程度渐变：轻微擦胎只掉一点速，大幅横滑才重罚。
    if (slippingNow) {
      const overT = clamp((slipLatKmh - base.slipEnterKmh) / 20, 0.25, 1);
      vForward -= Math.sign(vForward) * base.slipDecel * overT * dt;
      vLateral *= Math.max(0, 1 - base.slipLatDrag * overT * dt);
    }

    // ---- 10. 漂移 / 半滑 / 锁胎 状态定型 ----
    // 漂移：只有手刹起漂（driftTimer 由 enterDrift 写入）才算，纯转向侧滑不算漂移。
    this.drifting = driftAllowed && this.driftTimer > 0 && speedAbs > 6 && this.lockTimer <= 0;
    this.sliding = latKmh > 8;
    // 打滑：横向速度够大（旧判定）或轮胎占用率超限（新模型）都会亮起。
    const satActive = satOver > 0 && speedAbs > 6;
    this.slipping = (slippingNow || satActive) && !this.drifting && this.lockTimer <= 0;
    if (this.slipping) {
      // 只有真的横着滑、或需求明显超出极限，才会累积到锁胎；
      // 单纯"正好压在极限上扫弯"不会平白锁胎。
      const escalating = slippingNow || latKmh > 6 || satOver > 0.25;
      const sev = escalating ? (slippingNow ? 1 : 0.55) * (1 + satOver * 1.2) : 0;
      this.slipTimer += dt * (spec.stabilityMult || 1) * (onGrass ? 2.2 : onSand ? 1.6 : 1) * sev;
      if (this.slipTimer >= base.slipLockTime) {
        this.slipTimer = 0;
        this.lockTimer = base.slipLockDuration + Math.random() * 0.2;
        this.lockSpin = (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 0.8);
        this.lostControl = true;
        this.justLocked = true;
        this.driftTimer = 0;
        this.drifting = false;
        this.driftSteerHold = 0;
      }
    } else {
      this.slipTimer = Math.max(0, this.slipTimer - dt * 2.5);
    }
    this.drift = clamp(latKmh / 38, 0, 1) * base.maxDrift;
    this.driftAngle = clamp(Math.abs(vLateral) / Math.max(8, speedAbs), 0, 1.2);

    // 轮胎状态（HUD / 特效用）
    if (this.lockTimer > 0) this.tireState = 'lock';
    else if (this.drifting) this.tireState = latKmh > 32 ? 'drift' : 'slip';
    else if (this.slipping) this.tireState = 'slip';
    else if ((onSand || onGrass) && throttle && speedAbs < spec.maxSpeed * 0.55) this.tireState = 'spin';
    else this.tireState = 'grip';

    // ---- 11. 漂移维持与反打退出 ----
    // 同方向且仍有明显侧滑时续漂；不能仅凭转向从非漂移状态进入漂移。
    if (this.drifting && Math.abs(vLateral) > base.driftLatEnterKmh / 3.6
      && steerInput * this.driftDir > 0.3) {
      this.driftTimer = Math.max(this.driftTimer, this.driftSustain);
    }
    if (this.drifting && handbrake && steerHeld) {
      this.driftTimer = Math.max(this.driftTimer, this.driftSustain * 0.7);
    }
    if (this.drifting && latKmh > base.slipEnterKmh * 0.7) {
      this.driftTimer = Math.max(this.driftTimer, 0.22);
    }

    // 反打识别以起漂方向为准，不能用车头旋转后的侧滑符号代替。
    // 窗口内回正或重新顺打会清零计时；持续反打到达属性窗口后强制退出。
    const counterSteering = this.drifting && steerHeld && steerInput * this.driftDir < -0.3;
    if (counterSteering) {
      this.counterSteerTimer += dt;
      if (this.counterSteerTimer + 1e-9 >= this.driftHold) {
        this.driftTimer = 0;
        this.drifting = false;
        this.driftAngle = 0;
        this.drift = 0;
        this.driftSteerHold = 0;
        this.driftArm = 0;
        this.steerArm = 0;
        this.driftDir = 0;
        if (this.tireState === 'drift') this.tireState = 'grip';
      }
    } else {
      this.counterSteerTimer = 0;
    }

    // ---- 12. 能量积攒：漂移补氮；抓地模式仅在行驶中刹车/手刹充电 ----
    if (this.driveMode === 'grip') {
      if (!this.nitroActive && vForward > 8 && (brake || handbrake)) {
        const rate = brake ? base.batteryBrakeGain : base.batteryHandbrakeGain;
        this.nitro = Math.min(base.nitroMax, this.nitro + rate * dt);
      }
    } else if (this.drifting && !this.nitroActive) {
      const gain = base.nitroDriftGain * dt * zoneNitroGain * (onRoad ? 1 : onSand ? 0.6 : 0.45);
      this.nitro = Math.min(base.nitroMax, this.nitro + gain);
    }

    // ---- 13. 漂移积分与奖励（结束时结算） ----
    if (this.drifting) {
      this.driftScore += latKmh * kmh * dt * 0.0022;
    } else if (this.wasDrifting && this.driftScore > 0) {
      this._settleDriftReward();
    }

    // ---- 14. 失控判定 ----
    // 旧版按"按住方向 >4.5s + 每秒随机"触发锁胎，手感玄学且与抓地力无关，已移除。
    // 现在锁胎只由 9.5 节的轮胎占用率驱动。

    // ---- 15. 重建世界速度并积分位置 ----
    const startX = this.x;
    const startZ = this.z;
    this.vx = fx * vForward + rx * vLateral;
    this.vz = fz * vForward + rz * vLateral;
    this.speed = vForward; // 前向速度（有符号），AI 与漂移判定依赖这个语义
    // 合速度：HUD 与音效应该用它。用前向分量会让 49° 漂移时读数只有真实速度的 66%，
    // 主观上"漂移＝减速"，这是漂移正反馈缺失的一大原因。
    this.groundSpeed = Math.hypot(this.vx, this.vz);
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // ---- 16. 赛道投影与进度 ----
    let proj = this.track.project(this.x, this.z, this.s, this.y);
    let ds = proj.s - this.s;
    if (ds > this.track.length / 2) ds -= this.track.length;
    if (ds < -this.track.length / 2) ds += this.track.length;
    // 投影跳腿护栏：project() 的搜索窗是 ±32 采样（约 ±19.2m），而发夹弯两条腿
    // 间距只有 16m 左右，一旦取到对向腿，traveled 会瞬移十几米——表现就是
    // "穿墙抄近道"。单帧位移不可能超过 speed*dt 的数倍，超过即判为跳腿：
    // 丢弃本次投影（保留上一帧的 s），本帧也跳过撞墙处理，下一帧会重新正确投影。
    // 提示点护栏：单帧位移不可能超过 speed*dt 的数倍。超出说明提示点已不可信
    // （发夹弯两条腿相距很近时，投影可能锁到对向腿）。
    // 关键：此时**绝不能跳过边界约束**——那等于在投影最不可靠的时候把墙关掉，
    // 车会一路开出赛道。正确做法是退回"全局最近点"重新投影。
    const maxJump = Math.max(3.0, speedAbs * dt * 2.5);
    if (Math.abs(ds) > maxJump) {
      // 全局搜索必须带上当前高度：立交交叉处上下两层平面重合，只比 (x,z) 会被吸到另一层
      proj = this.track.project(this.x, this.z, null, this.y); // O(n) 全局搜索，只在异常帧发生
      ds = 0; // 跳变不计入里程，避免瞬移刷圈
      this.projReject = (this.projReject || 0) + 1;
    }
    this.s = proj.s;
    this.offset = proj.offset;
    this.y = proj.y !== undefined ? proj.y : this.track.yAt(this.s);
    this.deltaTraveled = ds;
    this._ds = ds;

    // ---- 17. 撞墙：只在新接触时按角度扣速，持续接触不重复结算 ----
    const limit = this.track.halfWidth - base.width / 2;
    const offsetAbs = Math.abs(proj.offset);
    const wallSide = Math.sign(proj.offset) || 0;
    const nearWall = offsetAbs >= limit - base.wallContactMargin;
    const newWallContact = nearWall && (!this.wallContact || this.wallContactSide !== wallSide);

    if (nearWall) {
      const sgn = wallSide || 1;
      const inX = -proj.nx * sgn;
      const inZ = -proj.nz * sgn;
      const over = offsetAbs - limit;

      if (over > 0) {
        this.x -= proj.nx * sgn * over;
        this.z -= proj.nz * sgn * over;
      }

      const impact = Math.hypot(this.vx, this.vz);
      const vn = this.vx * inX + this.vz * inZ;
      // 0° 平行擦墙也结算；只有正在离开墙面（vn>0）时不扣速。
      if (newWallContact && this.hitCooldown <= 0 && impact > 0.05 && vn <= 0.01) {
        // 碰撞角度 = 速度方向与墙面切线夹角：0° 平行，90° 正撞。
        const alongN = Math.abs(vn) / impact;
        const wallAngle = Math.asin(clamp(alongN, 0, 1)) * 180 / Math.PI;
        const hardHit = wallAngle >= base.hardHitAngle;
        const tier = hardHit ? WALL_TIER.hard : WALL_TIER.oblique;

        this.drift = 0; this.sliding = false; this.drifting = false;
        this.driftTimer = 0; this.driftScore = 0;
        this.counterSteerTimer = 0;

        const tvx = this.vx - vn * inX;
        const tvz = this.vz - vn * inZ;
        const mu = spec.shield ? 0 : tier.friction;
        const bounce = spec.shield ? 0 : tier.bounce;
        // vn<0 表示朝墙运动，回弹必须取 -vn 才会指向赛道内。
        const bounceN = vn < 0 ? -vn * bounce : 0;
        let nvx = tvx * (1 - mu) + inX * bounceN;
        let nvz = tvz * (1 - mu) + inZ * bounceN;
        const keep = spec.shield ? 1 : hardHit ? 0.10 : 0.30;
        const target = impact * keep;
        if (hardHit) {
          // 正撞后沿赛道前进方向低速滑出；按车身点积选切线会在 90° 时随机变成逆行。
          nvx = Math.cos(proj.heading) * target;
          nvz = Math.sin(proj.heading) * target;
        } else {
          const k = target / Math.hypot(nvx, nvz);
          nvx *= k; nvz *= k;
        }
        this.vx = nvx; this.vz = nvz;

        // 正撞朝赛道前方，斜撞朝剩余速度方向，均避免车头继续顶墙。
        const targetHeading = hardHit ? proj.heading : Math.atan2(nvz, nvx);
        let dh = targetHeading - this.heading;
        while (dh > Math.PI) dh -= Math.PI * 2;
        while (dh < -Math.PI) dh += Math.PI * 2;
        this.heading += dh * tier.align;

        this.justHitWall = true;
        this.wallHits++;
        this.hitCooldown = tier.cooldown;
      }

      if (over > 0) {
        // 位置回推按 dt 归一，避免不同刷新率下贴墙力度不同。
        const push = Math.min(over + 0.01, base.wallPushSpeed * dt);
        this.x += inX * push;
        this.z += inZ * push;
        const re = this.track.project(this.x, this.z, this.s);
        this.s = re.s;
        this.offset = re.offset;
      }
    }
    this.wallContact = nearWall;
    this.wallContactSide = nearWall ? wallSide : 0;

    // ---- 17.5 非闭环末端封口墙 ----
    // project() 把 s 夹在末采样点附近，但车辆仍可沿末端切线方向继续前进：
    // 横向 offset 不变、撞墙逻辑不触发，结果是径直开出赛道尽头。
    // 这里用末端切平面做硬阻挡：越过即回推，并消掉朝外的速度分量。
    if (!this.track.closed) {
      const endS = this.track.length - 0.01;
      if (this.s >= endS - 0.8) {
        const e = this.track.at(endS);
        const along = (this.x - e.x) * e.tx + (this.z - e.z) * e.tz;
        if (along > 0) {
          this.x -= e.tx * along;
          this.z -= e.tz * along;
          const vAlong = this.vx * e.tx + this.vz * e.tz;
          if (vAlong > 0) {
            this.vx -= e.tx * vAlong;
            this.vz -= e.tz * vAlong;
          }
          this.justHitWall = true;
          this.wallHits++;
        }
      }
    }

    // ---- 18. 漂移视觉：车身偏角由真实侧滑决定 ----
    const targetSlip = this.drifting ? clamp(vLateral / Math.max(9, speedAbs), -0.55, 0.55) : 0;
    this.slipAngle += (targetSlip - this.slipAngle) * Math.min(1, dt * 7);

    // ---- 18.5 边界兜底：任何前面动过位置的路径都在此被强制收口 ----
    this.enforceTrackBounds();

    // ---- 18.6 里程结算（防抖） ----
    // 投影在相邻采样点之间抖动时（典型是顶着墙、位置几乎不动），
    // s 基本不变，但每帧仍会产生一点正 ds；累加后相当于在原地"刷"里程，
    // 严重时直接原地跑完赛程。用本帧净位移校验，明显不符的增量一律丢弃。
    const netMove = Math.hypot(this.x - startX, this.z - startZ);
    let dsFinal = this._ds || 0;
    if (Math.abs(dsFinal) > netMove * 2.5 + 0.2) dsFinal = 0;
    this.deltaTraveled = dsFinal;
    this.traveled += dsFinal;

    // 碰撞/位置约束可能在本帧后段改写速度，最后统一刷新真实速度。
    // HUD 读取 groundSpeed，因此扣速会在同一物理帧立刻反映到速度表。
    this.speed = this.vx * Math.cos(this.heading) + this.vz * Math.sin(this.heading);
    this.groundSpeed = Math.hypot(this.vx, this.vz);

    // ---- 19. 同步网格 ----
    // 俯仰只跟纵坡有关，平滑一下避免采样点噪声让车身抖动。
    // 用 YXZ 顺序：先偏航再俯仰，俯仰才绕车身横轴而不是世界轴。
    const targetPitch = Math.atan(this.track.slopeAt(this.s));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = -(this.heading + this.slipAngle);
    this.mesh.rotation.z = this.pitch;
    const wheelAngle = -this.steer;
    for (const w of this.frontWheels) w.rotation.y = wheelAngle;
  }

  /** 车车碰撞：标准冲量响应（等质量）+ 位置修正，接触才处理，接近才施力 */
  collideWith(other) {
    const base = CAR_SPEC;
    const dx = other.x - this.x;
    const dz = other.z - this.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const contactDist = base.width; // 两车各宽 width，中心距 < width 视为接触
    if (dist >= contactDist) return 0; // 未接触，不处理（避免远距离幽灵力）
    const nx = dx / dist, nz = dz / dist; // 法线：从 this 指向 other
    const rvx = other.vx - this.vx;
    const rvz = other.vz - this.vz;
    const velAlongNormal = rvx * nx + rvz * nz; // >0 表示 other 沿法线远离 this（分离）
    if (velAlongNormal > 0) return 0; // 正在分离，不处理
    const e = 0.18; // 恢复系数
    const j = -(1 + e) * velAlongNormal / 2; // 等质量 m=1：j = -(1+e)·vN / (1/m+1/m)
    const ix = nx * j, iz = nz * j;
    this.vx -= ix; this.vz -= iz;
    other.vx += ix; other.vz += iz;
    // 位置修正：消除重叠，避免互相卡住
    const overlap = contactDist - dist;
    if (overlap > 0) {
      const corr = overlap * 0.5;
      this.x -= nx * corr; this.z -= nz * corr;
      other.x += nx * corr; other.z += nz * corr;
      // 位置修正是直接改坐标，绕过了 update() 里的撞墙夹紧；
      // 贴墙缠斗时会把车一点点挤进墙里，甚至推出赛道。此处必须立刻收口。
      this.enforceTrackBounds();
      other.enforceTrackBounds();
    }
    const impact = Math.abs(velAlongNormal);
    if (impact > 2.5) {
      this.collisionLock = Math.max(this.collisionLock, base.collisionLockTime);
      other.collisionLock = Math.max(other.collisionLock, base.collisionLockTime);
      this.justHitWall = true; // 复用：触发相机震动与音效
      this.wallHits++;
    }
    return impact;
  }

  /** 漂移结束结算：按角度×速度×时长给鼓励字幕 + 氮气/小幅加速奖励 */
  _settleDriftReward() {
    const base = CAR_SPEC;
    const s = this.driftScore;
    if (this.driveMode === 'grip') { this.driftScore = 0; return; }
    if (s < 0.5) { this.driftScore = 0; return; }
    let text = '';
    let nitroAdd = 0;
    let boost = 0;
    if (s > 9) { text = '神级漂移！完美控车'; nitroAdd = 20; boost = 1.16; }
    else if (s > 5.5) { text = '精彩漂移！继续保持'; nitroAdd = 13; boost = 1.1; }
    else if (s > 2.8) { text = '漂亮！氮气+'; nitroAdd = 8; }
    else if (s > 1.3) { text = '不错的漂移！'; nitroAdd = 4; }
    else { text = '漂移'; }
    if (nitroAdd && !this.nitroActive) this.nitro = Math.min(base.nitroMax, this.nitro + nitroAdd);
    if (boost) {
      // 沿车头方向给一个小幅前冲
      const fx = Math.cos(this.heading), fz = Math.sin(this.heading);
      const vf = this.vx * fx + this.vz * fz;
      const add = Math.min(7, Math.max(0, vf * (boost - 1)));
      this.vx += fx * add; this.vz += fz * add;
    }
    this.rewardPending = { text: nitroAdd ? `${text} +${nitroAdd}` : text, kind: 'drift' };
    this.driftScore = 0;
  }

  // ---------- 外观 ----------
  _build(color, accent, isPlayer, type) {
    const g = new THREE.Group();

    const bodyMat = paintMaterial(color);
    const darkMat = carbonMaterial(0x14171d);
    const glassMat = glassMaterial(0x0e2937);
    const accentMat = paintMaterial(accent);
    const tireMat = tireMaterial();
    const hubMat = rimMaterial(accent);

    // 车底假阴影已移除：改由场景实时阴影表现（renderer.shadowMap + sun.castShadow）

    // 未知 type 回退到基准类，避免编辑器/模拟路径因缺字段崩溃
    const kind = BUILDERS[type] ? type : 'hypercar';
    const id = (this.spec && this.spec.id) || '';
    const build = BUILDERS_BY_ID[id] || BUILDERS[kind];
    const custom = !!BUILDERS_BY_ID[id];   // 专属造型自己画灯，避免默认灯组位置穿模
    const wheelInfo = [];
    build({
      g, bodyMat, darkMat, glassMat, accentMat, tireMat, hubMat, wheelInfo,
      frontWheels: this.frontWheels,
      tw: idTweak(id, (this.spec && this.spec.variant) || 0),
    });

    // 头尾灯：方程式无大灯（开轮方程式只有尾灯）；专属造型自带灯组
    if (kind !== 'formula' && !custom) {
      const headMat = new THREE.MeshBasicMaterial({ color: 0xfff3bf });
      [-0.55, 0.55].forEach((z) => {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.42), headMat);
        l.position.set(2.3, 0.46, z);
        g.add(l);
      });
    }
    if (!custom) {
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2f43 });
      [-0.6, 0.6].forEach((z) => {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.4), tailMat);
        l.position.set(-2.2, 0.46, z);
        g.add(l);
      });
    }

    if (isPlayer) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(3.05, 3.28, 48),
        new THREE.MeshBasicMaterial({
          color: 0x35e0ff,
          transparent: true,
          opacity: 0.7,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.055;
      ring.name = 'ground-ring';
      g.add(ring);
    }

    // 标志性细节包：4 只橙色卡钳 + 2 片碳纤前唇，合并成 1 个顶点色 Mesh
    g.add(buildSignatureDetails(wheelInfo));

    g.scale.setScalar(1.2);
    if (this._realModel) attachRealModel(g, id);
    return g;
  }
}

/** 车库 3D 预览专用：仅构建外观模型（复用 Car._build，不含物理状态） */
/**
 * 调试用：把某台车模按真实链路加载一遍，返回加载情况。
 * 为什么不直接让测试插 <script>：那样测的是测试自己的代码，
 * 测不出页面加载器有没有问题。这里走的就是玩家点开这台车时走的那条路。
 */
export function loadModelForTest(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  const before = document.querySelectorAll('script[src*="/models/"]').length;
  return Promise.all(list.map((id) => loadRealModel(id).then(
    () => ({ id, ok: true }),
    (e) => ({ id, ok: false, err: String(e && e.message || e) })
  ))).then((res) => ({
    scripts: document.querySelectorAll('script[src*="/models/"]').length - before,
    loaded: res.filter((r) => r.ok).length,
    ids: res.filter((r) => r.ok).map((r) => r.id),
    failed: res.filter((r) => !r.ok).map((r) => r.id + ': ' + r.err),
  }));
}

export function buildCarModel(color, accent, type, id, variant, realModel = false) {
  const ctx = { frontWheels: [], spec: { id: id || '', variant: variant || 0 }, _realModel: realModel };
  return Car.prototype._build.call(ctx, color, accent, false, type);
}
