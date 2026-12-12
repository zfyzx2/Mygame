﻿import * as THREE from 'three';
import { EffectComposer } from '../vendor/EffectComposer.js';
import { RenderPass } from '../vendor/RenderPass.js';
import { UnrealBloomPass } from '../vendor/UnrealBloomPass.js';
import { OutputPass } from '../vendor/OutputPass.js';
import { Track, TRACK_DEFS, trackPreview, trackSummary, measureTrack, hardenDef } from './track.js?v=53';
import { Car, buildCarModel, CAR_SPEC, CAR_TYPES, silhouetteSvg, loadModelForTest, setModelPins, realModelCacheStats, setModelLimit, setTextureCap } from './car.js?v=53';
import { AIController } from './ai.js?v=53';
import { CARS, radarSvg } from './cars.js?v=53';
import { DriftEffects } from './skid.js?v=53';
import { resolveTheme } from './scenery.js?v=53';
import { styleForTrack, stableTrackKey, nextStyleAfter, STYLES, STYLE_SERIES, styleById, LOOK_THEMES, LOOK_ENVS, LOOK_LANDMARKS, composeLook } from './styles.js?v=53';
import { TrackEditor } from './editor.js?v=53';
import { generateTracks } from './generated.js?v=53';
import { SHOP_ITEMS, aggregateMods } from './shop.js?v=53';
import { AudioEngine } from './audio.js?v=53';
import { GhostRecorder, GhostPlayer, makeGhostMesh, ghostKeyForDef, getGhostRecord, saveGhostRecord, raceKeyForDef, getRaceRecord, saveRaceRecord } from './ghost.js?v=53';
import { detectGpuName, classifyGpu, resolveTier, tierProfile, autoTier, modelBudget, markGpuLost, consumeGpuLost, clearGpuLost } from './quality.js?v=53';

// ---------------- DOM ----------------
const host = document.getElementById('canvas-host');
const uiEl = document.getElementById('ui');
const timeEl = document.getElementById('hud-time');
const rankEl = document.getElementById('hud-rank');
const lapEl = document.getElementById('hud-lap');
const speedEl = document.getElementById('hud-speed');
const surfaceEl = document.getElementById('hud-surface');
const dotsEl = document.getElementById('hud-dots');
const trackNameEl = document.getElementById('hud-track');
const msgEl = document.getElementById('msg');
const toastEl = document.getElementById('toast');
const wrongEl = document.getElementById('wrong');
const lockEl = document.getElementById('lock');
const flashEl = document.getElementById('flash');
const resultEl = document.getElementById('result');
const pauseEl = document.getElementById('pause');
const selectEl = document.getElementById('select');
const garageEl = document.getElementById('garage');
const generatedEl = document.getElementById('generated');
const myMapsEl = document.getElementById('mymaps');
const editorEl = document.getElementById('editor');
const trackListEl = document.getElementById('track-list');
const genListEl = document.getElementById('gen-list');
const myMapListEl = document.getElementById('mymap-list');
const myMapCountEl = document.getElementById('mymap-count');
const carListEl = document.getElementById('car-list');
const carNameEl = document.getElementById('car-name');
const carBrandEl = document.getElementById('car-brand');
const carRadarEl = document.getElementById('car-radar');
const carMetricsEl = document.getElementById('car-metrics');
const driveModeSoloEl = document.getElementById('drive-mode-solo');
const garageSoloEl = document.getElementById('garage-solo');
const garageDuoEl = document.getElementById('garage-duo');
const carListDuoEl = document.getElementById('car-list-duo');
const duoCardEls = [document.getElementById('duo-card-1'), document.getElementById('duo-card-2')];
const duoNameEls = [document.getElementById('duo-name-1'), document.getElementById('duo-name-2')];
const duoRadarEls = [document.getElementById('duo-radar-1'), document.getElementById('duo-radar-2')];
const duoMetricsEls = [document.getElementById('duo-metrics-1'), document.getElementById('duo-metrics-2')];
const duoModeEls = [document.getElementById('duo-mode-1'), document.getElementById('duo-mode-2')];
const editorStatusEl = document.getElementById('editor-status');
const miniCanvas = document.getElementById('minimap');
const miniCanvas2 = document.getElementById('minimap2');
const minimap1El = document.getElementById('minimap-1');
const minimap2El = document.getElementById('minimap-2');
const hintEl = document.getElementById('hint');
const ctrlHint1El = document.getElementById('ctrl-hint1');
const ctrlHint2El = document.getElementById('ctrl-hint2');
const lapSplit1El = document.getElementById('lap-split1');
const lapSplit2El = document.getElementById('lap-split2');
const splitHudEl = document.getElementById('split-hud');
const hud2El = document.getElementById('hud2');
const hud2TimeEl = document.getElementById('hud2-time');
const hud2RankEl = document.getElementById('hud2-rank');
const hud2LapEl = document.getElementById('hud2-lap');
const hud2SpeedEl = document.getElementById('hud2-speed');
const hud2DotsEl = document.getElementById('hud2-dots');
const hud2TrackEl = document.getElementById('hud2-track');
const nitroBarEl = document.getElementById('nitro-bar');
const nitroBar2El = document.getElementById('nitro2-bar');
const nitroLabelEl = document.getElementById('nitro-label');
const nitroLabel2El = document.getElementById('nitro2-label');
const driftRewardEl = document.getElementById('drift-reward');
const driftReward2El = document.getElementById('drift-reward2');
const nitroOverlayEl = document.getElementById('nitro-overlay');
const nitroOverlay2El = document.getElementById('nitro-overlay-p2');
const driftDialEl = document.getElementById('drift-dial');
const driftValEl = document.getElementById('drift-val');
const driftTargetEl = document.getElementById('drift-target');
const driftTgtEl = document.getElementById('drift-tgt');
const driftDial2El = document.getElementById('drift-dial2');
const driftVal2El = document.getElementById('drift-val2');
const driftTarget2El = document.getElementById('drift-target2');
const driftTgt2El = document.getElementById('drift-tgt2');
const mode1p = document.getElementById('mode-1p');
const mode2p = document.getElementById('mode-2p');
const modeNote = document.getElementById('mode-note');
const resRankEl = document.getElementById('res-rank');
const resSubEl = document.getElementById('res-sub');
const resL1 = document.getElementById('res-l1');
const resL2 = document.getElementById('res-l2');
const resTimeEl = document.getElementById('res-time');
const resBestEl = document.getElementById('res-best');
const resBtn = document.getElementById('res-btn');
const resChange = document.getElementById('res-change');

const resStarsEl = document.getElementById('res-stars');
const resNoteEl = document.getElementById('res-note');
const coinsEl = document.getElementById('coins');
const shopCoinsEl = document.getElementById('shop-coins');
const campCoinsEl = document.getElementById('camp-coins');
const settingsEl = document.getElementById('settings');
const shopEl = document.getElementById('shop');
const campaignEl = document.getElementById('campaign');
const keysGridEl = document.getElementById('keys-grid');
const shopGridEl = document.getElementById('shop-grid');
const campGridEl = document.getElementById('camp-grid');
const perfPanelEl = document.getElementById('perf-panel');
const perfRowFpsEl = document.getElementById('perf-row-fps');
const perfFpsEl = document.getElementById('perf-fps');
const perfFtimeEl = document.getElementById('perf-ftime');
const perfCallsEl = document.getElementById('perf-calls');
const perfTrisEl = document.getElementById('perf-tris');
const perfResEl = document.getElementById('perf-res');
const perfRowUtilEl = document.getElementById('perf-row-util');
const perfUtilEl = document.getElementById('perf-util');
const perfSlipEl = document.getElementById('perf-slip');
const perfGripEl = document.getElementById('perf-grip');
const perfTireEl = document.getElementById('perf-tire');

// ---------------- 持久化（单档 + 备份 + 版本号） ----------------
// 主档 race_save 保存整份进度；race_save_backup 保存"上一次落盘"的整份快照（带时间戳）。
// 旧版分 key（race_coins / race_ownedCars / …）只读不删：升级时迁入主档，
// 回滚旧版本时旧 key 仍然可读，不会因为升级丢数据。
// genSeen / hudLayout / touchLayout 属于可重建的界面偏好，继续使用独立 key，不进主档。
const SAVE_VERSION = 1;
const SAVE_MAIN_KEY = 'race_save';
const SAVE_BACKUP_KEY = 'race_save_backup';
const LEGACY_KEYS = ['coins', 'ownedCars', 'ownedItems', 'campaign', 'settings', 'myTracks'];
const DEFAULT_SETTINGS = {
  volume: 0.7, genCount: 30, keybinds: null, difficulty: 2,
  aiLevel: 4, aiBoost: 0, driveModes: {},
  // 画质：auto 时按 GPU 自动定档，high/mid/low 为手动覆盖
  quality: 'auto',
};
const DEFAULT_SAVE = {
  coins: 1000,
  ownedCars: [],
  ownedItems: [],
  campaign: { stars: {}, best: {}, unlocked: 1 },
  settings: { ...DEFAULT_SETTINGS },
  myTracks: [],
  // 赛道风格覆盖：stableTrackKey → styleId，「换一套风格」写入这里
  styleOverrides: {},
};

// localStorage 可用性探测：隐私模式/禁用存储时 setItem 会抛错，游戏仍要能正常玩。
let storageReady = true;
try {
  localStorage.setItem('race__probe', '1');
  localStorage.removeItem('race__probe');
} catch (e) {
  storageReady = false;
}

// 存档写入失败的提示：同一会话最多 3 次，避免配额满时反复刷屏
let saveWarnCount = 0;
function notifySaveProblem(text) {
  if (saveWarnCount >= 3) return;
  saveWarnCount += 1;
  // 模块初始化阶段 toastTimer 尚未初始化，延迟到调用栈结束再弹
  setTimeout(() => toast(text, 4200), 80);
}

function readJsonKey(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/** 主档结构校验：关键字段缺失或类型不对都视为损坏，交给备份/旧 key 兜底 */
function isSaveObject(data) {
  return !!data && typeof data === 'object' && !Array.isArray(data)
    && Number.isFinite(Number(data.version))
    && Number.isFinite(Number(data.coins))
    && Array.isArray(data.ownedCars) && Array.isArray(data.ownedItems)
    && !!data.campaign && typeof data.campaign === 'object' && !Array.isArray(data.campaign)
    && !!data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
    && Array.isArray(data.myTracks);
}

/** 空档判定：金币是默认值且车库/套件都为空。用于启动自检时抢回数据 */
function isEmptyProgress(data) {
  return !!data
    && Number(data.coins) === DEFAULT_SAVE.coins
    && (!data.ownedCars || data.ownedCars.length === 0)
    && (!data.ownedItems || data.ownedItems.length === 0);
}

/** 按 version 逐级迁移：以后任何字段改名/结构调整都必须在这里加分支，禁止直接改字段名 */
function migrateSave(data) {
  let v = Number(data.version) || 1;
  while (v < SAVE_VERSION) {
    switch (v) {
      // 示例：case 1: data.newField = data.oldField; delete data.oldField; v = 2; break;
      default:
        v = SAVE_VERSION;
        break;
    }
  }
  data.version = SAVE_VERSION;
  return data;
}

function withSaveDefaults(data) {
  const out = {
    ...DEFAULT_SAVE,
    ...data,
    campaign: { ...DEFAULT_SAVE.campaign, ...(data && data.campaign) },
    settings: { ...DEFAULT_SETTINGS, ...(data && data.settings) },
  };
  out.ownedCars = Array.isArray(out.ownedCars) ? out.ownedCars : [];
  out.ownedItems = Array.isArray(out.ownedItems) ? out.ownedItems : [];
  out.myTracks = Array.isArray(out.myTracks) ? out.myTracks : [];
  if (!out.styleOverrides || typeof out.styleOverrides !== 'object' || Array.isArray(out.styleOverrides)) {
    out.styleOverrides = {};
  }
  return out;
}

// 独立小 key（genSeen / hudLayout / touchLayout）仍走这里；写入失败要让用户看见
const store = {
  get(key, def) {
    try {
      const raw = localStorage.getItem('race_' + key);
      return raw === null ? def : JSON.parse(raw);
    } catch (e) {
      return def;
    }
  },
  set(key, val) {
    try {
      localStorage.setItem('race_' + key, JSON.stringify(val));
      return true;
    } catch (e) {
      notifySaveProblem('存档写入失败：浏览器可能禁用了本地存储或空间已满，本次进度可能丢失');
      return false;
    }
  },
};

/** 旧版六个分 key 的迁移读取；只在旧 key 有内容时返回 */
function readLegacyProgress() {
  let hasLegacy = false;
  for (const key of LEGACY_KEYS) {
    try {
      if (localStorage.getItem('race_' + key) !== null) { hasLegacy = true; break; }
    } catch (e) { /* 存储不可用 */ }
  }
  if (!hasLegacy) return null;
  const arr = (v) => (Array.isArray(v) ? v : []);
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const coins = Number(store.get('coins', DEFAULT_SAVE.coins));
  return {
    version: SAVE_VERSION,
    coins: Number.isFinite(coins) ? coins : DEFAULT_SAVE.coins,
    ownedCars: arr(store.get('ownedCars', [])),
    ownedItems: arr(store.get('ownedItems', [])),
    campaign: obj(store.get('campaign', DEFAULT_SAVE.campaign)),
    settings: obj(store.get('settings', DEFAULT_SAVE.settings)),
    myTracks: arr(store.get('myTracks', [])),
  };
}

function writeMainSave(data) {
  try {
    localStorage.setItem(SAVE_MAIN_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    if (storageReady) notifySaveProblem('存档写入失败：浏览器可能禁用了本地存储或空间已满，本次进度可能丢失');
    return false;
  }
}

/** 读取主档：损坏→备份；空档而备份有数据→备份；都没有→旧 key 迁移 */
function loadProgress() {
  const main = readJsonKey(SAVE_MAIN_KEY);
  const backupRec = readJsonKey(SAVE_BACKUP_KEY);
  const backup = backupRec && isSaveObject(backupRec.data) ? backupRec.data : null;
  let data = null;
  let notice = '';

  if (isSaveObject(main)) {
    data = migrateSave(main);
    if (isEmptyProgress(data)) {
      if (backup && !isEmptyProgress(backup)) {
        data = migrateSave(backup);
        notice = '检测到存档异常，已从备份恢复';
      } else {
        const legacy = readLegacyProgress();
        if (legacy && !isEmptyProgress(legacy)) {
          data = legacy;
          notice = '检测到存档异常，已从旧版本存档恢复';
        }
      }
    }
  } else if (backup && !isEmptyProgress(backup)) {
    data = migrateSave(backup);
    notice = '检测到存档异常，已从备份恢复';
  } else {
    const legacy = readLegacyProgress();
    if (legacy && !isEmptyProgress(legacy)) {
      data = legacy;
      notice = (!main && !backupRec) ? '已从旧版本存档迁移' : '检测到存档异常，已从旧版本存档恢复';
    } else if (backup) {
      data = migrateSave(backup);
      notice = '检测到存档异常，已从备份恢复';
    }
  }

  let created = false;
  if (!data) {
    data = JSON.parse(JSON.stringify(DEFAULT_SAVE));
    created = true;
  }
  // 迁移/恢复后立即落盘，之后只读写 race_save；旧 key 保留不删
  if (!isSaveObject(main) || created || notice) writeMainSave(data);
  return { data, notice };
}

const loadedSave = loadProgress();

const ACTION_LABELS = [
  ['up', '加速'], ['down', '减速'], ['left', '左转'], ['right', '右转'],
  ['hand', '漂移'], ['brake', '刹车'], ['reset', '回赛道'],
];
const DEFAULT_BINDS = {
  p1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', hand: 'KeyH', brake: 'KeyJ', reset: 'KeyK' },
  p2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', hand: 'Digit1', brake: 'Digit2', reset: 'Digit3' },
};
const save = withSaveDefaults(loadedSave.data);
function normalizeSettings() {
  // 老存档没有 difficulty 字段，补默认值，避免读取出 undefined
  const d = Number(save.settings.difficulty);
  save.settings.difficulty = (Number.isFinite(d) && d >= 1 && d <= 7) ? Math.round(d) : 2;
  // AI 对手实力与赛道难度独立，同样补默认值；8 为「7+ 极限」档
  const ai = Number(save.settings.aiLevel);
  save.settings.aiLevel = (Number.isFinite(ai) && ai >= 1 && ai <= 8) ? Math.round(ai) : 4;
  // 7+ 极限档的玩家自定义额外加成（百分比）
  const boost = Number(save.settings.aiBoost);
  save.settings.aiBoost = (Number.isFinite(boost) && boost >= 0 && boost <= 100) ? Math.round(boost) : 0;
  if (!Array.isArray(save.myTracks)) save.myTracks = [];
  // 风格覆盖表：老存档没有该字段，补空对象即可（旧行为完全不变）
  if (!save.styleOverrides || typeof save.styleOverrides !== 'object' || Array.isArray(save.styleOverrides)) {
    save.styleOverrides = {};
  }
  // 跑法按车辆 id 保存；忽略旧存档中的非法值与已不存在的车辆。
  const storedModes = save.settings.driveModes;
  save.settings.driveModes = {};
  if (storedModes && typeof storedModes === 'object' && !Array.isArray(storedModes)) {
    for (const car of CARS) {
      const mode = storedModes[car.id];
      if (mode === 'drift' || mode === 'grip') save.settings.driveModes[car.id] = mode;
    }
  }
}
normalizeSettings();

function normalizeKeybinds() {
  const stored = save.settings.keybinds;
  const used = new Set();
  const fallbackCodes = [...new Set([
    ...Object.values(DEFAULT_BINDS.p1),
    ...Object.values(DEFAULT_BINDS.p2),
  ])];
  save.settings.keybinds = {};
  for (const player of ['p1', 'p2']) {
    save.settings.keybinds[player] = {};
    for (const [action] of ACTION_LABELS) {
      const savedCode = stored?.[player]?.[action];
      let code = typeof savedCode === 'string' && savedCode ? savedCode : DEFAULT_BINDS[player][action];
      if (used.has(code)) {
        code = [DEFAULT_BINDS[player][action], ...fallbackCodes].find((candidate) => !used.has(candidate));
      }
      save.settings.keybinds[player][action] = code;
      used.add(code);
    }
  }
}
normalizeKeybinds();

function persist() {
  // 先备份当前已落盘的主档，再写新档：新档写坏也能回到上一份
  try {
    const prevRaw = localStorage.getItem(SAVE_MAIN_KEY);
    if (prevRaw) {
      const prev = JSON.parse(prevRaw);
      if (prev && typeof prev === 'object') {
        localStorage.setItem(SAVE_BACKUP_KEY, JSON.stringify({ at: Date.now(), data: prev }));
      }
    }
  } catch (e) { /* 备份失败不阻塞主档写入 */ }
  writeMainSave({
    version: SAVE_VERSION,
    coins: save.coins,
    ownedCars: save.ownedCars,
    ownedItems: save.ownedItems,
    campaign: save.campaign,
    settings: save.settings,
    myTracks: save.myTracks,
    styleOverrides: save.styleOverrides,
  });
}

// 启动提示：迁移/恢复结果，以及"存储完全不可用"的明确告知
if (!storageReady) {
  setTimeout(() => toast('当前无法保存进度：浏览器已禁用本地存储', 5000), 1200);
} else if (loadedSave.notice) {
  setTimeout(() => toast(loadedSave.notice, 4200), 800);
}

// 兜底写入：切后台/关页面前落盘，覆盖"刚结算就刷新"的窗口（不在 beforeunload 做异步）
window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') persist();
});
window.addEventListener('pagehide', () => persist());

// ---------------- 触控判定 ----------------
// 纯触屏设备（手机/平板）显示虚拟按键；桌面可用 ?touch=1 强制预览。
// 判定放在渲染器创建之前，因为移动端要下调 pixelRatio 上限保帧率。
// 触屏识别：?touch=1 强制开启；否则多点触控设备（手机/平板）也算。
// 部分手机浏览器「桌面模式」下 hover/pointer 媒体查询会报成鼠标，所以不能再只看媒体查询。
const TOUCH_UI = typeof location !== 'undefined' && new URLSearchParams(location.search).has('touch')
  || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0
    && (window.innerWidth <= 1180
      || (!!window.matchMedia && window.matchMedia('(pointer: coarse)').matches)));
// 后处理总开关定义在 QTIER 之后（见下），必须跟着实际档位走，
// 否则自动降档时 composer 和 PMREM 还开着，显存照样爆。
// ---------------- 画质分级 ----------------
// 判据是 WebGL 报出来的 GPU 名，不是"开发者这台机器"：独显打开仍是高画质，
// 核显/移动端自动降档。手动优先级：URL ?quality= > 存档设置 > 自动探测。
const QUALITY_GPU = detectGpuName();
// 自动定档：GPU 名 + 设备内存 + 上次是否因显存不足丢过上下文，三条一起判
const QUALITY_AUTO = autoTier();
const QUALITY_PREF = (() => {
  const fromUrl = new URLSearchParams(location.search).get('quality');
  if (fromUrl === 'high' || fromUrl === 'mid' || fromUrl === 'low') return fromUrl;
  // 上次因为显存不足丢过上下文：不管存档里选的是哪档，一律从最低档起步
  if (consumeGpuLost()) return 'low';
  const fromSave = save.settings.quality;
  if (fromSave === 'high' || fromSave === 'mid' || fromSave === 'low') return fromSave;
  return 'auto';
})();
let QTIER = resolveTier(QUALITY_PREF, QUALITY_AUTO);
let QP = tierProfile(QTIER);
// 其他模块（白烟数量等）直接从全局读，避免把档位参数一层层传下去
globalThis.__RACE_QUALITY = QP;
// 车模预算跟着档位走：低画质只驻留 2 台、贴图压到 512，从根上压住显存占用。
// 这一步是"打开就能跑"的关键——渲染参数再省也省不出一张 4K 贴图的量。
const MODEL_BUDGET = modelBudget(QTIER);
setModelLimit(MODEL_BUDGET.limit);
setTextureCap(MODEL_BUDGET.textureCap);
globalThis.__RACE_MODEL_BUDGET = MODEL_BUDGET;
// 后处理总开关：按实际档位判，低档直接走原始渲染路径（不建 composer、不烘焙 PMREM）
const BLOOM_ENABLED = !TOUCH_UI && QTIER !== 'low';
// 低画质与触屏关闭后处理、喷焰和屏幕特效；FOV 冲击与烟雾减量仍然保留。
const POST_FX_ENABLED = BLOOM_ENABLED && QTIER !== 'low';
const MAX_DPR = Math.min(TOUCH_UI ? 1.5 : 2, QP.maxDpr);
if (TOUCH_UI) document.body.classList.add('touch-ui');

const audio = new AudioEngine();
audio.setVolume(save.settings.volume);
window.addEventListener('pointerdown', () => audio.ensure(), { once: true });
window.addEventListener('keydown', () => audio.ensure(), { once: true });

// ---------------- 触控输入 ----------------
// 触控按键写入独立的集合，和键盘集合取并集后交给同一套物理与漂移规则。
// 修复（多指，第二版）：移动端改用 touch events，按 touch.identifier 逐指跟踪。
// 原因：部分移动浏览器（尤其微信 / 安卓 WebView）对 Pointer Events 的
// pointerdown + preventDefault / setPointerCapture 支持有差异，多指时会出现
// “按住氮气时方向键按下没反应”的问题。touchstart/touchend + identifier 是
// 移动端多指最可靠的标准，changedTouches 只包含发生变化的手指，互不干扰。
// 桌面鼠标仍用 pointer events 回退（pointerType==='touch' 直接忽略，避免重复）。
const touchKeys = new Set();
const touchTouchMap = new Map();   // touch.identifier -> action
const touchPointerMap = new Map(); // pointerId -> action（桌面回退）
const touchControlsEl = document.getElementById('touch-controls');
const touchBtns = Array.from(document.querySelectorAll('#touch-controls [data-touch]'));
const touchNitroBtn = document.querySelector('#touch-controls [data-touch="nitro"]');
const TOUCH_TOL = 14; // 命中容差（px）：按到按钮边缘或缝隙里也能吸附到最近的键
let touchEditOn = false; // 按键布局编辑中：屏蔽驾驶输入，避免拖动被当成按住按键

// 由映射重建输入集合与按钮高亮：一指松开只清它自己，绝不误删其它手指
function rebuildTouchState() {
  touchKeys.clear();
  const active = new Set();
  touchTouchMap.forEach((action) => { if (action !== 'reset') touchKeys.add(action); active.add(action); });
  touchPointerMap.forEach((action) => { if (action !== 'reset') touchKeys.add(action); active.add(action); });
  touchBtns.forEach((btn) => btn.classList.toggle('pressed', active.has(btn.dataset.touch)));
}

function clearTouchInput() {
  touchTouchMap.clear();
  touchPointerMap.clear();
  rebuildTouchState();
}

function touchReset() {
  if (state.phase === 'racing' && player) {
    player.resetToTrack();
    toast('已重置到赛道', 1200);
  }
}

// 坐标命中：在容差范围内取"中心最近"的按钮。
// 修两个老问题：① 按在按钮之间的缝隙里完全没反应；② 隐藏中的按钮 rect 是 0×0，
// 不跳过的话 (0,0) 附近会被误吸附。
function nearestTouchBtn(x, y, tol) {
  let best = null;
  let bestD = Infinity;
  for (const btn of touchBtns) {
    const r = btn.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (x < r.left - tol || x > r.right + tol || y < r.top - tol || y > r.bottom + tol) continue;
    const d = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2);
    if (d < bestD) { bestD = d; best = btn; }
  }
  return best;
}

// 登记一根手指：已经登记过的直接跳过。
// 一旦某根手指锁定了某个键，在它抬起之前绝不再改判——手指滑出边界、按钮按下缩放，
// 都不会让「左转」突然变成「右转」。
function trackTouch(t) {
  if (touchEditOn) return false;
  if (touchTouchMap.has(t.identifier)) return false;
  const btn = nearestTouchBtn(t.clientX, t.clientY, TOUCH_TOL);
  if (!btn) return false;
  if (btn.dataset.touch === 'reset') { touchReset(); return true; }
  touchTouchMap.set(t.identifier, btn.dataset.touch);
  return true;
}

// e.touches 只用来「删除已经离开屏幕的手指」，绝不用来重新判定还按着的手指。
// 内核偶尔漏报触点数：若报上来的数量比已知的还少，说明这一帧数据不完整，直接跳过，
// 否则会把还按着的手指当成已抬起删掉——这正是「按着按着突然断一下」的来源。
function pruneTouches(list) {
  if (!list || list.length < touchTouchMap.size) return;
  const alive = new Set();
  for (const t of list) alive.add(t.identifier);
  for (const id of Array.from(touchTouchMap.keys())) if (!alive.has(id)) touchTouchMap.delete(id);
}

// touchstart 挂在 window 的捕获阶段：不看 target、不依赖事件冒泡。
// 安卓 / 微信内核会把多指的 target 错锁到「第一根手指按下的按钮」，甚至漏发后续手指的
// touchstart；捕获阶段 + 坐标命中可以绕开这两个坑。
function onTouchStart(e) {
  // 自愈：内核偶尔漏发 touchend，会让某个键一直「粘住」。
  // 只有在本次触点列表比已知手指更多（说明数据完整）时才清理，避免误删还按着的指。
  if (e.touches && e.touches.length > touchTouchMap.size) {
    const alive = new Set();
    for (const t of e.touches) alive.add(t.identifier);
    for (const id of Array.from(touchTouchMap.keys())) if (!alive.has(id)) touchTouchMap.delete(id);
  }
  let hit = false;
  for (const t of e.changedTouches) if (trackTouch(t)) hit = true;
  if (!hit) return;   // 没碰虚拟按键：完全不拦截，保证页面其它按钮的 click 正常
  e.preventDefault();
  audio.ensure();
  rebuildTouchState();
}

// 只处理"我们登记的虚拟按键手指"：window 上若无条件 preventDefault，
// 会连带取消页面其它按钮的 click，导致车库选车、暂停等所有点击失效。
function touchesRelevant(list) {
  if (!list) return false;
  for (const t of list) if (touchTouchMap.has(t.identifier)) return true;
  return false;
}

function onTouchEnd(e) {
  let had = false;
  for (const t of e.changedTouches) if (touchTouchMap.delete(t.identifier)) had = true;
  pruneTouches(e.touches);
  if (had) e.preventDefault();
  rebuildTouchState();
}

// touchmove 只补登记"从空白处滑进按钮"的手指，对已锁定的手指不做任何改判
function onTouchMove(e) {
  let hit = false;
  for (const t of e.changedTouches) {
    if (!touchTouchMap.has(t.identifier) && trackTouch(t)) hit = true;
  }
  if (hit) rebuildTouchState();
  if (hit || touchesRelevant(e.touches)) e.preventDefault();
}

// touchstart 用捕获阶段挂在 window 上：容器本身 pointer-events:none，
// 多指时事件不一定能冒泡到容器；捕获阶段能拿到全部触点，坐标命中也不依赖 target。
// 抬起 / 取消 / 移动挂冒泡即可，手指滑出按钮范围也能完整跟踪，不会「粘住」。
window.addEventListener('touchstart', onTouchStart, { passive: false, capture: true });
window.addEventListener('touchend', onTouchEnd, { passive: false });
window.addEventListener('touchcancel', onTouchEnd, { passive: false });
window.addEventListener('touchmove', onTouchMove, { passive: false });

// 桌面鼠标 / 非 touch 的 pointer 回退：触屏产生的 pointer 直接忽略，避免与 touch 重复
touchBtns.forEach((btn) => {
  btn.addEventListener('pointerdown', (e) => {
    if (touchEditOn || e.pointerType === 'touch') return;
    e.preventDefault();
    audio.ensure();
    const action = btn.dataset.touch;
    touchPointerMap.set(e.pointerId, action);
    if (action === 'reset') touchReset();
    rebuildTouchState();
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});
['pointerup', 'pointercancel'].forEach((type) => {
  window.addEventListener(type, (e) => {
    if (e.pointerType === 'touch') return;
    if (!touchPointerMap.has(e.pointerId)) return;
    touchPointerMap.delete(e.pointerId);
    rebuildTouchState();
  });
});

// 兜底：触控区内的长按选中/文字识别/拖拽一律阻止（部分安卓浏览器不走 pointerdown）
['contextmenu', 'selectstart', 'dragstart'].forEach((type) => {
  touchControlsEl.addEventListener(type, (e) => e.preventDefault());
});

// 虚拟按键只在比赛进行中显示，菜单里保持隐藏
let touchShown = false;
function syncTouchControls() {
  if (!TOUCH_UI || !touchControlsEl) return;
  const on = !paused && (state.phase === 'countdown' || state.phase === 'racing');
  if (on === touchShown) return;
  touchShown = on;
  touchControlsEl.classList.toggle('show', on);
  const pauseBtn = document.getElementById('touch-pause');
  if (pauseBtn) pauseBtn.classList.toggle('show', on);
  if (!on) clearTouchInput();
}

// ---------------- three.js ----------------
const renderer = new THREE.WebGLRenderer({ antialias: QP.msaa, powerPreference: 'high-performance' });
// composer 一帧包含多个 render pass，关闭自动重置后在 drawFrame 开始时统一统计整帧。
renderer.info.autoReset = false;
// 单人 3D 后处理管线；场景与相机就绪后再创建，applyViewport 初次调用时允许为空。
let composer = null;
let bloomPass = null;
// 动态分辨率倍数：掉帧时自动下调，回稳后回升（只动像素，不影响物理与判定）
let renderScale = 1;
// 按"像素预算"算倍数，而不是按 DPR 倍数：1080p 下 DPR=2 是 830 万像素，核显吃不下
function pixelRatioFor(w, h) {
  const css = Math.max(w * h, 1);
  const budgetRatio = Math.sqrt(QP.pixelBudget / css);
  const native = window.devicePixelRatio || 1;
  return Math.max(0.6, Math.min(native, MAX_DPR, budgetRatio) * renderScale);
}
function applyViewport() {
  renderer.setPixelRatio(pixelRatioFor(window.innerWidth, window.innerHeight));
  renderer.setSize(window.innerWidth, window.innerHeight);
  // 窗口缩放、动态分辨率与切画质都走这里，同步后处理尺寸避免拉伸模糊。
  if (composer) {
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
  }
}
applyViewport();
// ACES 色调映射：统一高光压缩与暗部层次，为后续 PMREM 环境贴图打底
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
// 实时阴影：高档软阴影边缘；中/低档换成更便宜的 PCF
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = QP.pcfSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
// 改由主循环显式调度：分屏第二次 render 直接复用，不重复绘制同一张阴影图。
renderer.shadowMap.autoUpdate = false;
host.appendChild(renderer.domElement);

// ---------------- 显存兜底：上下文丢失自动降档 ----------------
// 弱显卡分配纹理失败时，浏览器会直接丢掉整个 WebGL 上下文，之后所有 program 失效、画面全白。
// 这里接住这次丢失，记下"有前科"，然后用最低档自动重载一次。
// 用户看到的效果是：第一次打开白屏，一秒后自己重开并正常跑起来。
let contextLostHandled = false;
function handleContextLoss() {
  if (contextLostHandled) return;
  contextLostHandled = true;
  markGpuLost();                       // 下次启动强制低档 + 车模贴图降采样
  const url = new URL(location.href);
  if (url.searchParams.get('quality') !== 'low') {
    url.searchParams.set('quality', 'low');
    location.replace(url.toString()); // 直接重载到低档，不需要用户任何操作
    return;
  }
  // 已经是最低档还丢：说明这台机器的显卡支撑不住，给出明确提示，不再反复重载
  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;left:50%;top:24px;transform:translateX(-50%);z-index:99999;'
    + 'padding:10px 18px;border-radius:10px;background:rgba(20,22,28,.94);color:#ffd166;'
    + 'font:14px/1.5 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.45)';
  tip.textContent = '显卡显存不足，已降到最低画质。请按 F5 重新打开。';
  document.body.appendChild(tip);
}
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();                  // 阻止"永久丢失"，留住重载的机会
  handleContextLoss();
});

// ---------------- 程序化环境贴图（PMREM） ----------------
// 影棚天空场景只构建一份；PMREM 纹理绑定在生成它的 WebGL 上下文里，
// 主场景与车库预览是两个独立 renderer，必须各自烘焙一次（WeakMap 记忆化）。
const ENV_ENABLED = QTIER !== 'low'
  && new URLSearchParams(location.search).get('env') !== '0';
let studioSkyScene = null;

function buildStudioSkyScene() {
  if (studioSkyScene) return studioSkyScene;
  const s = new THREE.Scene();
  // 竖向渐变天穹：顶部冷蓝、地平线亮白、底部暗灰，给车漆提供柔和天光
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#8fc6ff');
  grad.addColorStop(0.42, '#e8f2ff');
  grad.addColorStop(0.52, '#ffffff');
  grad.addColorStop(1, '#1a2026');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 256);
  const skyTex = new THREE.CanvasTexture(c);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  s.add(new THREE.Mesh(
    new THREE.SphereGeometry(60, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })
  ));
  // 柔光板：模拟影棚主光与轮廓光，PMREM 模糊后在车漆上形成高光条
  const panels = [
    { color: 0xffffff, w: 26, h: 10, pos: [0, 18, -34], rot: [0, 0, 0] },
    { color: 0xbfe0ff, w: 18, h: 9, pos: [-32, 12, 8], rot: [0, Math.PI / 2, 0] },
    { color: 0xffd9a8, w: 16, h: 8, pos: [30, 9, 12], rot: [0, -Math.PI / 2, 0] },
    { color: 0xeaf4ff, w: 22, h: 6, pos: [0, 6, 34], rot: [Math.PI, 0, 0] },
  ];
  for (const p of panels) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(p.w, p.h),
      new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide })
    );
    m.position.set(p.pos[0], p.pos[1], p.pos[2]);
    m.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
    s.add(m);
  }
  // 深色地面圆盘：只贡献底部反射，避免车漆下半部分发白
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(60, 32),
    new THREE.MeshBasicMaterial({ color: 0x14181c, side: THREE.DoubleSide })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -6;
  s.add(floor);
  studioSkyScene = s;
  return s;
}

const studioEnvCache = new WeakMap();
function studioEnvFor(r) {
  if (!ENV_ENABLED || !r) return null;
  if (studioEnvCache.has(r)) return studioEnvCache.get(r);
  const pmrem = new THREE.PMREMGenerator(r);
  const rt = pmrem.fromScene(buildStudioSkyScene(), 0.04);
  pmrem.dispose();
  studioEnvCache.set(r, rt.texture);
  return rt.texture;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1110);
// 环境反射：只对 Standard/Physical 材质生效，Lambert/Basic 需等材质升级后才可见
scene.environment = studioEnvFor(renderer);

// 3D 跟车相机：唯一视角。P2 分屏用独立的 cam3b，避免两套相机状态互相干扰
const cam3 = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 1800);
const cam3b = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 1800);
if (POST_FX_ENABLED) {
  composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, cam3));
  // 三分之一分辨率 + 高阈值：只让真正的光源溢出，路面和浅色建筑不参与泛光。
  // 强度在原 0.16 基础上提升 30%，半径与阈值保持不变。
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth / 3, window.innerHeight / 3),
    0.208, 0.35, 1.7
  );
  // setSize 内部会再减半，补成 2/3 后，composer 每次 resize 仍保持画布三分之一分辨率。
  const setBloomSize = bloomPass.setSize.bind(bloomPass);
  bloomPass.setSize = (w, h) => setBloomSize(Math.round(w * 2 / 3), Math.round(h * 2 / 3));
  const bloomFactors = bloomPass.compositeMaterial.uniforms.bloomFactors.value;
  for (let i = 2; i < bloomFactors.length; i++) bloomFactors[i] *= 0.7;
  composer.addPass(bloomPass);
  // OutputPass 读取现有 ACES 配置完成输出转换。
  composer.addPass(new OutputPass());
  composer.setSize(window.innerWidth, window.innerHeight);
}
const BLOOM_TINTS = {
  dawn: [0.74, 0.87, 1.00],
  noon: [1.00, 0.98, 0.92],
  dusk: [1.00, 0.72, 0.46],
  night: [0.58, 0.70, 1.00],
};
function applyBloomTint() {
  if (!bloomPass || !track) return;
  const tint = BLOOM_TINTS[track.style && track.style.time || 'noon'] || BLOOM_TINTS.noon;
  // 直接设置 UnrealBloomPass 自带的五级 mip 染色，无需修改或重编译着色器。
  for (const v of bloomPass.bloomTintColors) v.set(tint[0], tint[1], tint[2]);
}

// 车尾蓝白喷焰：外锥蓝色、内锥白色，普通加速只保留一小段弱气流。
function attachNitroFlames(car) {
  if (!POST_FX_ENABLED || !car || car.mesh.getObjectByName('nitro-flames')) return;
  const group = new THREE.Group();
  group.name = 'nitro-flames';
  group.visible = false;
  const geometry = new THREE.ConeGeometry(0.18, 1, 8, 1, true);
  const outerMaterial = new THREE.MeshBasicMaterial({
    color: 0x8fd4ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const innerMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const flames = [];
  for (const side of [-1, 1]) {
    for (const inner of [false, true]) {
      const mesh = new THREE.Mesh(geometry, inner ? innerMaterial : outerMaterial);
      mesh.rotation.z = Math.PI / 2; // 锥尖由 +Y 转向车尾 -X
      mesh.position.set(-2.35, 0.52, side * 0.72);
      mesh.renderOrder = 4;
      group.add(mesh);
      flames.push({ mesh, inner });
    }
  }
  car.mesh.add(group);
  car.mesh.userData.nitroFlames = {
    group, outerMaterial, innerMaterial, flames,
    phase: Math.random() * Math.PI * 2, night: null,
  };
}

function updateNitroFlames(car, dt) {
  if (!car) return;
  const fx = car.mesh.userData.nitroFlames;
  if (!fx) return;
  const racing = state.phase === 'racing' && !car.finished;
  const nitro = !!(racing && car.nitroActive && car.nitroBoosting);
  const normal = !!(racing && !nitro && car.longAccel > 1.2 && Math.abs(car.groundSpeed ?? car.speed) > 3);
  fx.group.visible = nitro || normal;
  if (!fx.group.visible) return;

  fx.phase += dt * 30;
  const night = !!(track && track.style && track.style.time === 'night');
  if (fx.night !== night) {
    fx.night = night;
    fx.outerMaterial.color.set(0x8fd4ff).multiplyScalar(night ? 1.8 : 1.15);
    fx.innerMaterial.color.set(0xffffff).multiplyScalar(night ? 2.0 : 1.3);
  }
  const pulse = nitro ? 0.9 + Math.sin(fx.phase) * 0.1 : 1;
  const length = nitro ? 1.65 * pulse : 0.48;
  fx.outerMaterial.opacity = nitro ? 0.82 : 0.28;
  fx.innerMaterial.opacity = nitro ? 0.90 : 0.32;
  for (const flame of fx.flames) {
    const flameLength = length * (flame.inner ? 0.72 : 1);
    const width = flame.inner ? 0.52 : 1;
    flame.mesh.scale.set(width, flameLength, width);
    flame.mesh.position.x = -2.35 - flameLength / 2;
  }
}

const nitroFovBlend = { p1: 0, p2: 0 };
function updateNitroFov(cam, key, boosting, dt) {
  const blend = THREE.MathUtils.clamp(
    nitroFovBlend[key] + (boosting ? dt / 0.25 : -dt / 0.35), 0, 1
  );
  nitroFovBlend[key] = blend;
  cam.fov = 62 + blend * 5;
}

const cam3State = {
  p1: { x: 0, y: 8, z: -15 },
  p2: { x: 0, y: 8, z: -15 },
};
const cam3Look = new THREE.Vector3();

scene.add(new THREE.HemisphereLight(0xd8ecff, 0x24352a, 1.15));

// 实时阴影：只让车、护栏、高架桥投影，树/楼/山不投影（控制 shadow pass 开销）。
const SUN_OFFSET = new THREE.Vector3(-60, 120, 45); // 太阳相对焦点的固定偏移，方向不变
const SHADOW_MAP_SIZE = QP.shadowMap;
const sun = new THREE.DirectionalLight(0xffffff, 1.25);
sun.name = 'sun';
sun.position.copy(SUN_OFFSET);
sun.castShadow = true;
sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 400;
sun.shadow.camera.left = -QP.shadowHalf;
sun.shadow.camera.right = QP.shadowHalf;
sun.shadow.camera.top = QP.shadowHalf;
sun.shadow.camera.bottom = -QP.shadowHalf;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun);
// 阴影相机目标必须进场景图，位置才能逐帧跟随车辆更新
scene.add(sun.target);

// 阴影相机跟随：单人跟玩家，分屏跟两车中点；范围变化超过 4m 才重算投影矩阵。
// 焦点在光源横/纵平面内按纹素取整，避免 3D 跟车时阴影边缘持续游动。
let shadowHalf = QP.shadowHalf;
const sunDir = SUN_OFFSET.clone().normalize();
const sunRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
const sunUp = new THREE.Vector3().crossVectors(sunDir, sunRight).normalize();
function updateSunShadow() {
  if (!player) return;
  let fx = player.x;
  let fz = player.z;
  let half = QP.shadowHalf;
  if (state.twoPlayer && rival) {
    fx = (player.x + rival.x) / 2;
    fz = (player.z + rival.z) / 2;
    // 分屏要同时罩住两车，但范围上限也跟着档位走，避免阴影贴图被摊薄成马赛克
    half = Math.min(QP.shadowHalf * 1.8, Math.max(QP.shadowHalf, Math.hypot(player.x - rival.x, player.z - rival.z) / 2 + 20));
  }
  if (Math.abs(half - shadowHalf) > 4) {
    shadowHalf = half;
    const c = sun.shadow.camera;
    c.left = -half;
    c.right = half;
    c.top = half;
    c.bottom = -half;
    c.updateProjectionMatrix();
  }
  const texel = (shadowHalf * 2) / SHADOW_MAP_SIZE;
  const pr = fx * sunRight.x + fz * sunRight.z;
  const pu = fx * sunUp.x + fz * sunUp.z;
  const dr = Math.round(pr / texel) * texel - pr;
  const du = Math.round(pu / texel) * texel - pu;
  fx += sunRight.x * dr + sunUp.x * du;
  fz += sunRight.z * dr + sunUp.z * du;
  sun.target.position.set(fx, 0, fz);
  sun.position.set(fx + SUN_OFFSET.x, SUN_OFFSET.y, fz + SUN_OFFSET.z);
}

// 高档每帧更新阴影；中/低档按真实时间限制为 30Hz。
// needsUpdate 会被下一趟场景 render 消费，因此分屏两个视角只生成一次阴影。
const SHADOW_UPDATE_INTERVAL = 1 / 30;
let shadowUpdateTimer = SHADOW_UPDATE_INTERVAL;
function scheduleShadowUpdate(dt) {
  shadowUpdateTimer += dt;
  if (QTIER === 'high' || shadowUpdateTimer >= SHADOW_UPDATE_INTERVAL) {
    renderer.shadowMap.needsUpdate = true;
    shadowUpdateTimer = 0;
  }
}

// 车身投影开关：高档三车都投影，中/低档只留玩家车。
// 真实车模异步挂载，所以同步写入 userData.noShadow，由 car.js 挂模型时读取。
function applyCarShadows() {
  const castFor = (root, on) => {
    if (!root) return;
    root.userData.noShadow = !on;
    root.traverse((obj) => {
      if (obj.isMesh) obj.castShadow = on && !(obj.material && obj.material.transparent);
    });
  };
  castFor(player && player.mesh, true);
  castFor(rival && rival.mesh, !!QP.allCarsCastShadow);
}

// ---------------- 车模缓存（LRU）的在用保护 ----------------
// 正在车库预览的车、比赛中在场的车都不能被淘汰：它们的网格与缓存共享
// 几何/材质，一旦被 dispose，画面上就是一台空车甚至整屏报错。
const raceModelPins = new Set();
function refreshModelPins() {
  const ids = Array.from(raceModelPins);
  if (typeof pvCar !== 'undefined' && pvCar && pvCar.id) ids.push(pvCar.id);
  setModelPins(ids);
}

// ---------------- 动态分辨率 ----------------
// 固定参数治不了不同机器：连续掉帧就下调渲染倍数，回稳后再逐步升回。
// 只改像素数量，不改场景内容，因此物理、判定、AI 全都不受影响。
const RENDER_SCALE_STEPS = [1, 0.9, 0.8, 0.7];
const ADAPT = { slow: 0, fast: 0, cooldown: 0, level: 0 };
function adaptResolution(dt) {
  if (!QP.adaptive || !dt) return;
  // 菜单与暂停没有渲染负载，不参与升降档判断。
  if (paused || UI_PHASES.includes(state.phase)) {
    ADAPT.slow = 0;
    ADAPT.fast = 0;
    return;
  }
  ADAPT.cooldown = Math.max(0, ADAPT.cooldown - dt);
  const fps = 1 / dt;
  // 按真实秒数累计，避免相同阈值在 30/60/120Hz 下触发速度不同。
  if (fps < 55) { ADAPT.fast = 0; ADAPT.slow += dt; }
  else if (fps > 58) { ADAPT.slow = 0; ADAPT.fast += dt; }
  else { ADAPT.slow = 0; ADAPT.fast = 0; }
  if (ADAPT.slow >= 0.7 && ADAPT.level < RENDER_SCALE_STEPS.length - 1) {
    ADAPT.level++;
    renderScale = RENDER_SCALE_STEPS[ADAPT.level];
    ADAPT.slow = 0;
    ADAPT.fast = 0;
    // 降档后先稳住 5 秒，避免分辨率在相邻档位间快速来回跳。
    ADAPT.cooldown = 5;
    applyViewport();
  } else if (ADAPT.fast >= 10 && ADAPT.cooldown <= 0 && ADAPT.level > 0) {
    ADAPT.level--;
    renderScale = RENDER_SCALE_STEPS[ADAPT.level];
    ADAPT.slow = 0;
    ADAPT.fast = 0;
    applyViewport();
  }
}

const effects = new DriftEffects(scene);
const effects2 = new DriftEffects(scene);

// ---------------- 赛道 / 车辆 ----------------
let track = null;
let player = null;
let rival = null;
let ai = null;

// 虚拟车（最佳圈幽灵）：录制当前圈 → 落盘 → 下次同赛道回放
let ghostPlayer = null;
let ghostKey = null;
let ghostRecord = null;
// 整场纪录：从起跑灯到冲线的完整轨迹，按赛道 + 圈数分开存
let raceKey = null;
let raceRecord = null;
// 当前幽灵回放的时间基准：整场纪录用绝对时间，单圈纪录用圈内时间。
// 不能只看 raceRecord 是否存在：中途刷新单圈纪录时幽灵已换成单圈录帧，
// 若仍按绝对时间推进，第二圈起 t 会超出末帧，幽灵会直接消失。
let ghostUseRace = false;
const ghostRecorder = new GhostRecorder();
const raceRecorder = new GhostRecorder();
// 最佳轨迹辅助箭头（只画纪录路线，不画任何 AI/对手路线）
let guideMesh = null;
let guideMarkers = null;
let guideTex = null;
const GUIDE_BLUE = new THREE.Color(0x2f8fff); // 统一蓝色，不做速度变色

function makeChevronTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = '#fff';
  g.lineWidth = 20;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(26, 96);
  g.lineTo(64, 30);
  g.lineTo(102, 96);
  g.stroke();
  return new THREE.CanvasTexture(c);
}

function disposeGuideLine() {
  if (guideMesh) {
    scene.remove(guideMesh);
    guideMesh.geometry.dispose();
    guideMesh.material.dispose();
    guideMesh = null;
  }
  if (guideTex) guideTex.dispose();
  guideTex = null;
  guideMarkers = null;
}

/** 把最佳整场轨迹铺成一串醒目的箭头，并记住每个点的纪录速度 */
function buildGuideLine(rec, mode) {
  disposeGuideLine();
  const frames = rec && rec.frames;
  if (!Array.isArray(frames) || frames.length < 6) return;
  const marks = [];
  let accD = 0;
  let accT = 0;
  let lastX = frames[0][1];
  let lastZ = frames[0][2];
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const dx = f[1] - lastX;
    const dz = f[2] - lastZ;
    const d = Math.hypot(dx, dz);
    accD += d;
    accT += Math.max(0.001, f[0] - frames[i - 1][0]);
    lastX = f[1];
    lastZ = f[2];
    if (accD < 7 && i < frames.length - 1) continue;
    const speed = accT > 0.02 ? accD / accT : 0;
    // 兜底：多圈记录在同一位置会重复落点，靠近已有箭头的位置直接跳过，保证只有一条线
    let dup = false;
    for (let j = marks.length - 1; j >= 0 && j >= marks.length - 80; j--) {
      const q = marks[j];
      if (Math.hypot(q.x - f[1], q.z - f[2]) < 3.5) { dup = true; break; }
    }
    if (!dup) marks.push({ x: f[1], z: f[2], y: (f[3] || 0) + 0.14, h: f[4] || 0, speed });
    accD = 0;
    accT = 0;
  }
  if (marks.length < 2) return;
  guideMarkers = marks;
  guideTex = makeChevronTexture();
  const geo = new THREE.PlaneGeometry(3.4, 2.8);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: guideTex,
    transparent: true,
    alphaTest: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
    color: 0xffffff,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, marks.length);
  const mtx = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < marks.length; i++) {
    const mk = marks[i];
    pos.set(mk.x, mk.y, mk.z);
    euler.set(0, mk.h + Math.PI, 0);
    quat.setFromEuler(euler);
    mtx.compose(pos, quat, one);
    mesh.setMatrixAt(i, mtx);
    mesh.setColorAt(i, GUIDE_BLUE);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  guideMesh = mesh;
}

function ghostEnabled() {
  return save.settings.ghost !== false;
}
function ghostRecordingWanted() {
  return ghostEnabled() && state.mode === 'free' && !state.twoPlayer;
}

/** 3D 跟车视角：相机位于赛车后上方，看向车头前方 */
function followCamera3D(cam, st, car, dt, snap = false) {
  if (!car) return;
  // 隧道内不能再用常规跟车高度：相机在车后上方 7.6m，会直接埋进洞顶山体里。
  // 进洞前把机位压低拉近，出洞后自动恢复；用 0~1 的混合量做平滑，避免洞门处跳变。
  const tun = car.track && car.track.inTunnel;
  let tunTarget = 0;
  if (tun) {
    if (tun.call(car.track, car.s + 26) || tun.call(car.track, car.s) || tun.call(car.track, car.s - 20)) tunTarget = 1;
  }
  if (snap) st.tun = tunTarget;
  else st.tun = (st.tun || 0) + (tunTarget - (st.tun || 0)) * (1 - Math.exp(-dt * 6));
  const t = st.tun || 0;

  const distance = (state.twoPlayer ? 13 : 15.5) * (1 - t) + 10.5 * t;
  const height = (state.twoPlayer ? 6 : 7.6) * (1 - t) + 3.3 * t;
  const ahead = (state.twoPlayer ? 6.5 : 7.5) * (1 - t) + 9 * t;
  const desiredX = car.x - Math.cos(car.heading) * distance;
  const desiredZ = car.z - Math.sin(car.heading) * distance;
  // 立体赛道：相机高度要跟着路面抬升，否则上桥后车会"飞出画面顶部"
  const baseY = car.y || 0;

  if (snap) {
    st.x = desiredX;
    st.y = baseY + height;
    st.z = desiredZ;
  } else {
    const k = 1 - Math.exp(-dt * 5);
    st.x += (desiredX - st.x) * k;
    st.y += (baseY + height - st.y) * k;
    st.z += (desiredZ - st.z) * k;
  }

  cam.position.set(st.x, st.y, st.z);
  cam.up.set(0, 1, 0);
  cam3Look.set(car.x + Math.cos(car.heading) * ahead, baseY + 0.9 + 0.25 * (1 - t), car.z + Math.sin(car.heading) * ahead);
  cam.lookAt(cam3Look);
}

// opts.deferModel：首屏占位用，先不挂真实车模（开赛路径一律不传，保持正常挂载）
function buildTrack(def, opts) {
  const deferModel = !!(opts && opts.deferModel);
  if (track) {
    scene.remove(track.group);
    track.dispose();
  }
  // 原来只把 mesh 从场景摘掉，不释放它自带的 4 个材质 + 10 来个几何，
  // 每换一次赛道/每重开一局都漏一份 GPU 资源。
  if (player) { scene.remove(player.mesh); player.dispose(); }
  if (rival) { scene.remove(rival.mesh); rival.dispose(); }
  // 比赛结束，在场保护解除，让车模缓存重新可淘汰
  raceModelPins.clear();
  refreshModelPins();

  def = hardenDef(def);
  track = new Track(def);
  scene.add(track.group);
  // 主题天空 / 雾；换风格、换赛道与编辑器应用主题都会经过这里
  track.applyEnvironment(scene);
  applyBloomTint();

  const mods = aggregateMods(save.ownedItems);
  const applyMods = (base) => ({
    ...base,
    maxSpeed: base.maxSpeed * (1 + mods.speed),
    accel: base.accel * (1 + mods.accel),
    grip: base.grip * (1 + mods.grip),
    driftGrip: Math.min(0.95, base.driftGrip * (1 + mods.drift)),
    driftSteer: base.driftSteer * (1 + mods.drift),
    stabilityMult: Math.max(0.1, base.stabilityMult * (1 - mods.stability)),
    shield: mods.shield,
  });

  const playerSpec = applyMods(CARS[state.carIndex]);
  let rivalIndex;
  if (state.twoPlayer) {
    rivalIndex = state.carIndex2;
  } else {
    // 对手按"与玩家同档"的性能带挑选。原来是无条件全表随机：38 台车极速
    // 235~420km/h，同一难度下有时遇到慢 150km/h 的车、有时遇到快 150km/h 的车，
    // 比赛强度完全不可控。难度越高，容许的性能差距越窄。
    // 难度越高，容许的性能差距越窄（共 7 档，5~7 档继续收窄）
    const band = [0.16, 0.13, 0.11, 0.09, 0.07, 0.05, 0.04][state.difficulty - 1] ?? 0.1;
    const pTop = playerSpec.topKmh || 300;
    const pool = [];
    CARS.forEach((c, i) => {
      if (i === state.carIndex) return;
      if (Math.abs((c.topKmh || 300) - pTop) <= pTop * band) pool.push(i);
    });
    rivalIndex = pool.length
      ? pool[Math.floor(Math.random() * pool.length)]
      : (state.carIndex + 1) % CARS.length;
  }

  // AI 对手实力：独立于赛道难度，1~7 档配速单调递增；
  // 8 = 「7+ 极限」：把 AI 车辆性能整体拉到接近赛道极限，另加玩家自填的额外加成。
  // 闯关模式配速固定 0.9（三星线由 AI 试跑得出），不受此选项影响。
  const aiLevel = state.mode === 'campaign'
    ? 4
    : Math.max(1, Math.min(8, Math.round(Number(state.aiLevel) || 4)));
  const aiBoost = state.mode === 'campaign'
    ? 0
    : Math.max(0, Math.min(100, Math.round(Number(state.aiBoost) || 0)));
  const boostMul = 1 + aiBoost / 100;
  // 天空（4 档）以上只增强 AI：赛道难度每高一档，对手车辆性能再提一档。
  // 赛道几何保持不变，AI 对手实力下拉仍然独立生效。
  const trackBoost = state.mode === 'campaign'
    ? 0
    : Math.max(0, Math.min(3, Math.round(Number(state.difficulty) || 2) - 4));

  const rivalBase = CARS[rivalIndex];
  player = new Car(track, playerSpec, true, driveModeFor(CARS[state.carIndex]), !deferModel);
  // 7+ 极限只提升 AI 对手车辆，不修改物理常量，也不影响玩家车。
  // 抓地 / 加速各 +50% 是实测甜点：再高会频繁蹭墙，反而更慢。
  let rivalSpec = state.twoPlayer ? applyMods(rivalBase) : rivalBase;
  if (!state.twoPlayer) {
    let gripMul = 1, accelMul = 1, speedMul = 1;
    if (trackBoost > 0) {
      // 恒月/耀阳/星辰：每档 +6% 抓地与加速、+2% 极速
      gripMul *= 1 + 0.06 * trackBoost;
      accelMul *= 1 + 0.06 * trackBoost;
      speedMul *= 1 + 0.02 * trackBoost;
    }
    if (aiLevel >= 8) {
      gripMul *= 1.5 * boostMul;
      accelMul *= 1.5 * boostMul;
      speedMul *= 1.08 * boostMul;
    }
    if (gripMul !== 1 || accelMul !== 1 || speedMul !== 1) {
      rivalSpec = {
        ...rivalSpec,
        grip: rivalSpec.grip * gripMul,
        accel: rivalSpec.accel * accelMul,
        maxSpeed: rivalSpec.maxSpeed * speedMul,
      };
    }
  }
  // AI 统一用抓地跑法：它本来就不会按手刹起漂，切到抓地后还能靠刹车充电、
  // 在直道释放电量，不再让氮气条永远空着。
  rival = new Car(track, rivalSpec, false,
    state.twoPlayer ? driveModeFor(rivalBase) : 'grip', !deferModel);
  attachNitroFlames(player);
  attachNitroFlames(rival);
  scene.add(player.mesh, rival.mesh);
  // 真阴影：高档三车全投影；中/低档只留玩家车，省下整整一两台车模的阴影渲染
  // 真实车模是异步挂上的，所以把意愿记在 userData.noShadow 上，car.js 挂模型时读取
  applyCarShadows();
  // 在场车辆（玩家/AI/分屏 P2）不许被车模缓存淘汰；幽灵车复用玩家车模，同一 id 已覆盖
  raceModelPins.clear();
  raceModelPins.add(CARS[state.carIndex].id);
  raceModelPins.add(rivalBase.id);
  refreshModelPins();
  const aiPace = aiLevel >= 8
    ? 1.0
    : ({ 1: 0.72, 2: 0.80, 3: 0.88, 4: 0.94, 5: 0.97, 6: 0.99, 7: 1.0 }[aiLevel] || 0.94);
  ai = new AIController(track, state.mode === 'campaign' ? 0.9 : aiPace, aiLevel);
  player.reset(track.startS - 14, -4.2);
  rival.reset(track.startS - 14, 4.2);

  // 幽灵车：优先整场纪录（发车到冲线连续回放），没有则退回最佳单圈；漂移/抓地各一套
  const ghostMode = player.driveMode;
  ghostKey = ghostKeyForDef(track.def, ghostMode);
  ghostRecord = getGhostRecord(ghostKey);
  raceKey = raceKeyForDef(track.def, track.def.laps, ghostMode);
  raceRecord = getRaceRecord(raceKey);
  if (!ghostPlayer) {
    ghostPlayer = new GhostPlayer(scene, () => makeGhostMesh(player.spec));
  }
  ghostUseRace = !!raceRecord;
  ghostPlayer.setRecord(raceRecord || ghostRecord);
  ghostPlayer.setEnabled(ghostEnabled());
  // 箭头只用单圈最快轨迹：整场纪录包含多圈，会叠出两条重叠路线
  buildGuideLine(ghostRecord || raceRecord, ghostMode);

  dotsEl.innerHTML = track.gateFractions.map(() => '<i></i>').join('');
  hud2DotsEl.innerHTML = track.gateFractions.map(() => '<i></i>').join('');
  trackNameEl.textContent = def.name;
  hud2TrackEl.textContent = def.name;

  effects.reset();
  effects2.reset();
  buildMinimap();
  resize();
}

window.addEventListener('resize', () => resize());
function resize() {
  // 统一走 applyViewport：像素预算 + 动态倍数都要重新算
  applyViewport();
}

// ---------------- 输入 ----------------
const keys1 = new Set();
const keys2 = new Set();
let P1_KEYS = {};
let P2_KEYS = {};
const P2_NUMPAD_ALIASES = { Digit1: 'Numpad1', Digit2: 'Numpad2', Digit3: 'Numpad3' };
let pressing = null; // 正在录入的键位 { player, action }

function rebuildKeys() {
  P1_KEYS = {};
  P2_KEYS = {};
  for (const [action, code] of Object.entries(save.settings.keybinds.p1)) {
    if (code) P1_KEYS[code] = action;
  }
  for (const [action, code] of Object.entries(save.settings.keybinds.p2)) {
    if (code) P2_KEYS[code] = action;
    const numpadAlias = P2_NUMPAD_ALIASES[code];
    if (numpadAlias && !P1_KEYS[numpadAlias] && !P2_KEYS[numpadAlias]) P2_KEYS[numpadAlias] = action;
  }
}
rebuildKeys();
// 单人模式下方向键也能开车
const SOLO_ARROWS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};

function handleDriveKey(e, set, map, car) {
  const action = map[e.code];
  if (!action) return false;
  e.preventDefault();
  if (action === 'reset') {
    // 长按不重复重置：否则按住 K 会每帧把车拽回起跑线
    if (e.repeat) return true;
    if (state.phase === 'racing' && car) {
      car.resetToTrack();
      toast('已重置到赛道', 1200);
    }
    return true;
  }
  set.add(action);
  return true;
}

// 只应触发一次的按键：长按时 e.repeat 必须忽略（重开/暂停/氮气）
const ONESHOT_CODES = new Set([
  'Enter', 'NumpadEnter', 'Escape', 'KeyP', 'Space', 'KeyK',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8',
]);

window.addEventListener('keydown', (e) => {
  if (pressing) {
    e.preventDefault();
    if (e.code !== 'Escape') {
      const binds = save.settings.keybinds[pressing.player];
      const old = binds[pressing.action];
      for (const player of ['p1', 'p2']) {
        const otherBinds = save.settings.keybinds[player];
        for (const action of Object.keys(otherBinds)) {
          const isCurrent = player === pressing.player && action === pressing.action;
          if (!isCurrent && otherBinds[action] === e.code) otherBinds[action] = old;
        }
      }
      binds[pressing.action] = e.code;
      rebuildKeys();
      persist();
    }
    pressing = null;
    renderKeys();
    return;
  }
  // 长按只响应一次的动作（重开 / 暂停 / 选车 / 氮气）——否则按住 Enter 会反复重开
  if (e.repeat && ONESHOT_CODES.has(e.code)) return;
  if (state.phase === 'settings' || state.phase === 'shop' || state.phase === 'campaign') return;
  // 暂停菜单：W/S（或方向键）移动光标，Enter 确认
  if (paused) {
    if (e.code === 'KeyS' || e.code === 'ArrowDown') {
      movePauseSelection(1);
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      movePauseSelection(-1);
      e.preventDefault();
      return;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      activatePauseSelection();
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Space') {
      togglePause();
      e.preventDefault();
      return;
    }
    return;
  }
  // 比赛按键优先于暂停 / 重开快捷键，确保自定义 Space 等键位可用。
  if (state.phase === 'countdown' || state.phase === 'racing' || state.phase === 'finished') {
    if (handleDriveKey(e, keys1, P1_KEYS, player)) return;
    if (state.twoPlayer) {
      if (handleDriveKey(e, keys2, P2_KEYS, rival)) return;
    } else if (handleDriveKey(e, keys1, SOLO_ARROWS, player)) return;
  }
  // 氮气：P1 = U，P2 = 小键盘 0（双人各自独立；已被自定义占用时不触发）
  if (state.phase === 'countdown' || state.phase === 'racing') {
    if (e.code === 'KeyU' && !P1_KEYS.KeyU) { keys1.add('nitro'); e.preventDefault(); return; }
    if (state.twoPlayer && e.code === 'Numpad0' && !P2_KEYS.Numpad0) { keys2.add('nitro'); e.preventDefault(); return; }
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (state.phase === 'garage') confirmCar();
    else if (state.phase === 'countdown' || state.phase === 'racing' || state.phase === 'finished') restart();
    return;
  }
  if (e.code === 'Space' || e.code === 'KeyP' || e.code === 'Escape') {
    togglePause();
    e.preventDefault();
    return;
  }
  if (state.phase === 'select') {
    // 10 条内置赛道：1–9 对应前 9 条，第 10 条用 0
    const idx = {
      Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4,
      Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8, Digit0: 9,
    }[e.code];
    if (idx !== undefined && TRACK_DEFS[idx]) chooseTrack(TRACK_DEFS[idx]);
    return;
  }
  if (state.phase === 'garage') {
    const idx = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6, Digit8: 7 }[e.code];
    if (idx !== undefined && CARS[idx]) selectCar(idx);
  }
});
window.addEventListener('keyup', (e) => {
  const a = P1_KEYS[e.code] || (!state.twoPlayer && SOLO_ARROWS[e.code]);
  if (a) keys1.delete(a);
  const b = P2_KEYS[e.code];
  if (b) keys2.delete(b);
  if (e.code === 'KeyU') keys1.delete('nitro');
  if (e.code === 'Numpad0') keys2.delete('nitro');
});
window.addEventListener('blur', () => {
  keys1.clear();
  keys2.clear();
  clearTouchInput();
});
renderer.domElement.addEventListener('pointerdown', () => window.focus());

function inputFrom(set, touch, fuel) {
  const has = (action) => set.has(action) || (!!touch && touch.has(action));
  // 触屏上按住氮气 / 电量键，等效于「同时按住油门 + 氮气」：
  // 氮气只是推力加成，单独喷氮而不给油时发动机不输出，净效果反而掉速。
  // 电量见底（fuel <= 0）时不再代偿油门：空电量按着也不该凭空加速。
  const nitroHeld = has('nitro');
  const nitroDrive = !!touch && nitroHeld && fuel > 0;
  return {
    throttle: (has('up') || nitroDrive) ? 1 : 0,
    brake: has('down') || has('brake') ? 1 : 0,
    steer: (has('right') ? 1 : 0) - (has('left') ? 1 : 0),
    handbrake: has('hand'),
    nitro: nitroHeld,
  };
}

// ---------------- 比赛状态 ----------------
const state = {
  phase: 'garage', // garage | select | generated | editor | countdown | racing | finished
  carIndex: 0,
  carIndex2: 1,
  activeSlot: 0,
  twoPlayer: false,
  mode: 'free',
  difficulty: 2, // 1~7 档赛道难度（自由赛选择）
  aiLevel: 4, // 1~7 档 AI 对手实力，独立于赛道难度
  campaignLevel: 0,
  campaignTargets: null,
  campaignStars: 0,
  countdown: 3,
  lastCount: 3,
  time: 0,
  time2: 0, // 双人时 P2 的独立计时，各自冲线即冻结
  raceStartMs: 0, // 真实时钟起点（performance.now），0 表示尚未起跑
  pausedMs: 0, // 累计暂停时长，恢复时补偿给时钟
  pauseAt: 0,
  lapsDone: 0,
  lapsDone2: 0, // 双人时 P2 已完成的圈数（只用于圈速提示）
  gatesPassed: 0,
  lapStartTime: 0,
  lapStartTime2: 0,
  bestLap: null,
  newRecord: false,
  shake: 0,
  wrongWay: 0,
  finalRank: 1,
  playerBehind: false, // 用于近距离超车积攒氮气
};

let msgTimer = null;
let toastTimer = null;
let paused = false;
let camSnap = true;
// 生成赛道列表缓存。原版从未声明此变量，严格模式（ES Module）下赋值会直接抛
// ReferenceError，"重新生成赛道"按钮因此彻底失效。必须在任何读写之前声明。
let genCache = null;

const UI_PHASES = ['garage', 'select', 'generated', 'mymaps', 'editor', 'settings', 'shop', 'campaign'];

function togglePause() {
  if (state.phase === 'finished' || UI_PHASES.includes(state.phase)) return;
  paused = !paused;
  pauseEl.classList.toggle('hidden', !paused);
  if (paused) {
    // 计时用真实时钟，暂停期间必须把这段时间补回去，否则暂停越久圈速越慢
    state.pauseAt = performance.now();
    keys1.clear();
    keys2.clear();
    clearTouchInput();  // 触屏按住时点暂停，避免恢复后按键粘住
    document.getElementById('pause-settings').style.display = state.twoPlayer ? 'none' : '';
    pauseIndex = 0;
    renderPauseSelection();
    if (typeof resetExitButton === 'function') resetExitButton();
    audio.stopAll();
  } else if (state.pauseAt) {
    state.pausedMs += performance.now() - state.pauseAt;
    state.pauseAt = 0;
  }
}

// 比赛真实用时（秒）。与帧率完全解耦：低帧率不再"时钟走得慢"而刷出更快的圈速。
function raceClock() {
  if (!state.raceStartMs) return 0;
  return Math.max(0, (performance.now() - state.raceStartMs - state.pausedMs) / 1000);
}

// ---------------- 暂停菜单光标 ----------------
const PAUSE_BTN_IDS = ['pause-resume', 'pause-restart', 'pause-settings', 'pause-exit'];
let pauseIndex = 0;

function pauseButtons() {
  return PAUSE_BTN_IDS.map((id) => document.getElementById(id)).filter(Boolean);
}

function visiblePauseButtons() {
  const list = pauseButtons();
  return list.filter((b) => b.style.display !== 'none' && !b.classList.contains('hidden'));
}

function renderPauseSelection() {
  const list = visiblePauseButtons();
  if (!list.length) return;
  pauseIndex = ((pauseIndex % list.length) + list.length) % list.length;
  pauseButtons().forEach((b) => b.classList.toggle('sel', list[pauseIndex] === b));
}

function movePauseSelection(delta) {
  const list = visiblePauseButtons();
  if (!list.length) return;
  pauseIndex = (pauseIndex + delta + list.length) % list.length;
  renderPauseSelection();
}

function activatePauseSelection() {
  const btn = visiblePauseButtons()[pauseIndex];
  if (btn) btn.click();
}

function showMsg(text, duration = 900) {
  msgEl.textContent = text;
  msgEl.classList.remove('show');
  void msgEl.offsetWidth;
  msgEl.classList.add('show');
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => msgEl.classList.remove('show'), duration);
}

// 每圈用时：显示在各自 HUD 时间条下方的小提示里（1=P1，2=P2）
const lapSplitTimers = [null, null];
function showLapSplit(slot, lapNo, time) {
  const el = slot === 2 ? lapSplit2El : lapSplit1El;
  if (!el) return;
  el.innerHTML = `第 ${lapNo} 圈<b>${fmt(time)}</b>`;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(lapSplitTimers[slot - 1]);
  lapSplitTimers[slot - 1] = setTimeout(() => el.classList.remove('show'), 2400);
}
function clearLapSplits() {
  [lapSplit1El, lapSplit2El].forEach((el) => { if (el) el.classList.remove('show'); });
  lapSplitTimers.forEach((t) => clearTimeout(t));
}

function toast(text, duration = 1600) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), duration);
}

const driftTimers = new WeakMap();
function showDriftReward(el, text) {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(driftTimers.get(el));
  driftTimers.set(el, setTimeout(() => el.classList.remove('show'), 1500));
}

/** 尾流 / 贴身缠斗：紧跟前车获得推进，并排时轻微吸附 */
function applyDraft(car, other, dt) {
  if (!car) return;
  car.drafting = false;
  if (!other || car.finished || other.finished) return;
  const dx = other.x - car.x;
  const dz = other.z - car.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 4 || dist > 26) return;
  const fx = Math.cos(car.heading), fz = Math.sin(car.heading);
  const rx = -Math.sin(car.heading), rz = Math.cos(car.heading);
  const ahead = (dx * fx + dz * fz) / dist; // 1 = 正前方
  const fwd = car.vx * fx + car.vz * fz;
  // 尾流：车头前方锥形内、方向接近、自身有速度
  if (ahead > 0.7 && Math.cos(other.heading - car.heading) > 0.85 && fwd > 8) {
    const strength = Math.min(1, (1 - (dist - 4) / 22) * ((ahead - 0.7) / 0.3));
    const push = (6 + 4 * strength) * dt;
    car.vx += fx * push;
    car.vz += fz * push;
    car.drafting = true;
  }
  // 并排贴身：向对手所在车道轻微吸附，增加缠斗感
  if (Math.abs(ahead) < 0.4 && dist < 11) {
    const side = dx * rx + dz * rz;
    const pull = Math.sign(side) * 2.0 * (1 - dist / 12) * dt;
    car.vx += rx * pull;
    car.vz += rz * pull;
  }
}

function fmt(t) {
  // 用整数厘秒运算，避免 59.996 → "0:60.00" 这类进位错误
  const cs = Math.max(0, Math.round((+t || 0) * 100));
  const m = Math.floor(cs / 6000);
  const s = (cs % 6000) / 100;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

function triggerFlash() {
  flashEl.classList.remove('hit');
  void flashEl.offsetWidth;
  flashEl.classList.add('hit');
}

// ---------------- HUD ----------------
const hudCache = {};
function setText(el, key, text) {
  if (hudCache[key] === text) return;
  hudCache[key] = text;
  el.textContent = text;
}
function setHTML(el, key, html) {
  if (hudCache[key] === html) return;
  hudCache[key] = html;
  el.innerHTML = html;
}

function currentRank() {
  if (state.phase === 'finished') return state.finalRank;
  if (rival.finished) return 2;
  return rival.traveled > player.traveled + 0.01 ? 2 : 1;
}

function updateHUD() {
  if (!track || !player) return;
  setText(timeEl, 'time', fmt(state.time));
  setHTML(rankEl, 'rank', `${currentRank()}<span>/2</span>`);
  const laps = track.closed ? track.def.laps : 1;
  const lap = Math.min(laps, Math.max(1, state.lapsDone + 1));
  setHTML(lapEl, 'lap', `${lap}<span>/${laps}</span>`);
  setText(speedEl, 'speed', String(Math.round(Math.abs(player.groundSpeed ?? player.speed) * 3.6)));

  if (hudCache.gates !== state.gatesPassed) {
    hudCache.gates = state.gatesPassed;
    Array.from(dotsEl.children).forEach((dot, i) => {
      dot.classList.toggle('on', i < state.gatesPassed);
    });
  }

  // 地面状态：沙地/草地是赛道内的合法区域（沙地在路肩内侧），
  // 但低机位下极易被误看成"已经开出场外"。明确标出来，消除误判。
  if (surfaceEl) {
    const surf = player.onGrass ? 'grass' : player.onSand ? 'sand' : '';
    if (hudCache.surface !== surf) {
      hudCache.surface = surf;
      surfaceEl.textContent = surf === 'grass' ? '草地' : surf === 'sand' ? '沙地' : '';
      surfaceEl.classList.toggle('show', !!surf);
      surfaceEl.classList.toggle('sand', surf === 'sand');
      surfaceEl.classList.toggle('grass', surf === 'grass');
    }
  }

  const showWrong = state.wrongWay > 0.45;
  if (hudCache.wrong !== showWrong) {
    hudCache.wrong = showWrong;
    wrongEl.classList.toggle('show', showWrong);
  }
  const showLock = player.lostControl;
  if (hudCache.lock !== showLock) {
    hudCache.lock = showLock;
    lockEl.classList.toggle('show', showLock);
  }

  if (state.twoPlayer && rival) {
    const laps = track.closed ? track.def.laps : 1;
    const P = track.lapDistance || track.length;
    const t = Math.max(0, rival.traveled);
    const lap = Math.min(laps, Math.floor(t / P) + 1);
    const frac = (t - Math.floor(t / P) * P) / P;
    let cp = 0;
    for (const f of track.gateFractions) if (frac >= f) cp += 1;

    setText(hud2TimeEl, 'h2time', fmt(state.twoPlayer ? state.time2 : state.time));
    setHTML(hud2RankEl, 'h2rank', `${3 - currentRank()}<span>/2</span>`);
    setHTML(hud2LapEl, 'h2lap', `${lap}<span>/${laps}</span>`);
    setText(hud2SpeedEl, 'h2speed', String(Math.round(Math.abs(rival.groundSpeed ?? rival.speed) * 3.6)));

    if (hudCache.h2gates !== cp) {
      hudCache.h2gates = cp;
      Array.from(hud2DotsEl.children).forEach((dot, i) => dot.classList.toggle('on', i < cp));
    }
  }

  // 氮气条：只在数值变化时写 DOM。原版每帧无条件写 style.width 与 classList，
  // 60fps 下持续触发样式重算，是 HUD 里最贵的一处。
  const readyMin = CAR_SPEC.nitroReadyMin;
  const paintNitro = (car, bar, label, key) => {
    if (!car || !bar) return;
    const mode = car.driveMode === 'grip' ? 'grip' : 'drift';
    if (label && hudCache[key + '.m'] !== mode) {
      hudCache[key + '.m'] = mode;
      label.innerHTML = mode === 'grip' ? '电量' : 'N<sub>2</sub>O';
      // 触控按钮跟随跑法换名，保持"氮气/电量"一致
      if (TOUCH_UI && touchNitroBtn && car === player) {
        touchNitroBtn.textContent = mode === 'grip' ? '电量' : '氮气';
      }
    }
    const pct = Math.round(Math.max(0, Math.min(100, car.nitro)));
    if (hudCache[key + '.w'] !== pct) {
      hudCache[key + '.w'] = pct;
      bar.style.width = pct + '%';
    }
    const active = !!(car.nitroActive && car.nitroBoosting);
    if (hudCache[key + '.a'] !== active) {
      hudCache[key + '.a'] = active;
      bar.classList.toggle('active', active);
    }
    // 3% 回差：刚过阈值时不会来回闪
    const lit = hudCache[key + '.r'] ? pct >= readyMin - 3 : pct >= readyMin;
    if (hudCache[key + '.r'] !== lit) {
      hudCache[key + '.r'] = lit;
      bar.classList.toggle('ready', lit);
    }
  };
  paintNitro(player, nitroBarEl, nitroLabelEl, 'nitro1');
  if (state.twoPlayer && rival) paintNitro(rival, nitroBar2El, nitroLabel2El, 'nitro2');

  // 漂移角度表（分区颜色 + 角度数值 + 目标角度游标）
  const updateDial = (car, dial, val, needle, tgt, key) => {
    if (!car || !dial) return;
    const deg = Math.round(Math.max(0, Math.min(180, car.slipDeg || 0)));
    const target = Math.round(Math.max(0, Math.min(180, car.driftTargetDeg ?? 30)));
    const drifting = !!car.drifting;
    const hit = drifting && Math.abs(deg - target) <= 6;
    const zone = !drifting ? 'none'
      : deg < 30 ? 'green'
      : deg < 60 ? 'yellow'
      : deg <= 100 ? 'red' : 'over';
    if (hudCache[key + '.show'] !== drifting) {
      hudCache[key + '.show'] = drifting;
      dial.classList.toggle('show', drifting);
    }
    if (hudCache[key + '.zone'] !== zone) {
      hudCache[key + '.zone'] = zone;
      dial.classList.toggle('zone-green', zone === 'green');
      dial.classList.toggle('zone-yellow', zone === 'yellow');
      dial.classList.toggle('zone-red', zone === 'red');
      dial.classList.toggle('zone-over', zone === 'over');
    }
    if (hudCache[key + '.hit'] !== hit) {
      hudCache[key + '.hit'] = hit;
      dial.classList.toggle('in-target', hit);
    }
    if (needle && hudCache[key + '.needle'] !== target) {
      hudCache[key + '.needle'] = target;
      needle.style.transform = `rotate(${target - 90}deg)`;
    }
    if (val && hudCache[key + '.deg'] !== deg) {
      hudCache[key + '.deg'] = deg;
      val.textContent = deg + '°';
    }
    const label = hit ? `目标 ${target}° ✓` : `目标 ${target}°`;
    if (tgt && hudCache[key + '.tgt'] !== label) {
      hudCache[key + '.tgt'] = label;
      tgt.textContent = label;
    }
  };
  updateDial(player, driftDialEl, driftValEl, driftTargetEl, driftTgtEl, 'dial1');
  if (state.twoPlayer) updateDial(rival, driftDial2El, driftVal2El, driftTarget2El, driftTgt2El, 'dial2');
}

// ---------------- 小地图 ----------------
// 两张图共用同一份底图（miniBase）与同一套坐标变换（miniT），
// 第二张只多做一次 drawImage + 两个圆点，不产生第二份离屏画布。
const miniCtx = miniCanvas.getContext('2d');
const miniCtx2 = miniCanvas2 ? miniCanvas2.getContext('2d') : null;
const MINI_DPR = 2;
const MINI_W = 200;
const MINI_H = 140;
let miniBase = null;
let miniT = null;

function sizeMiniCanvas(canvas) {
  if (!canvas) return;
  canvas.width = MINI_W * MINI_DPR;
  canvas.height = MINI_H * MINI_DPR;
}

function buildMinimap() {
  sizeMiniCanvas(miniCanvas);
  sizeMiniCanvas(miniCanvas2);
  miniBase = document.createElement('canvas');
  miniBase.width = MINI_W * MINI_DPR;
  miniBase.height = MINI_H * MINI_DPR;

  const ctx = miniBase.getContext('2d');
  const b = track.bounds;
  const pad = 12 * MINI_DPR;
  const scale = Math.min(
    (miniBase.width - pad * 2) / (b.maxX - b.minX || 1),
    (miniBase.height - pad * 2) / (b.maxZ - b.minZ || 1)
  );
  const ox = (miniBase.width - (b.maxX - b.minX) * scale) / 2;
  const oy = (miniBase.height - (b.maxZ - b.minZ) * scale) / 2;
  miniT = { scale, ox, oy, minX: b.minX, minZ: b.minZ };

  const path = new Path2D();
  track.samples.forEach((p, i) => {
    const x = ox + (p.x - b.minX) * scale;
    const y = oy + (p.z - b.minZ) * scale;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  if (track.closed) path.closePath();

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(4, 10, 12, 0.9)';
  ctx.lineWidth = 11 * MINI_DPR;
  ctx.stroke(path);
  ctx.strokeStyle = 'rgba(150, 200, 215, 0.4)';
  ctx.lineWidth = 6 * MINI_DPR;
  ctx.stroke(path);

  const sp = track.at(track.startS);
  const sx = ox + (sp.x - b.minX) * scale;
  const sy = oy + (sp.z - b.minZ) * scale;
  ctx.fillStyle = '#f2f5f8';
  ctx.fillRect(sx - 2.5 * MINI_DPR, sy - 2.5 * MINI_DPR, 5 * MINI_DPR, 5 * MINI_DPR);

  track.gates.forEach((g) => {
    const p = track.at(g.s);
    const px = ox + (p.x - b.minX) * scale;
    const py = oy + (p.z - b.minZ) * scale;
    ctx.beginPath();
    ctx.arc(px, py, 2.4 * MINI_DPR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(53, 224, 255, 0.85)';
    ctx.fill();
  });
}

// 显式传入 ctx，不再依赖全局 miniCtx（否则两张图画到同一处）
function miniDot(ctx, x, z, color, r, ring) {
  if (!miniT || !ctx) return;
  const px = miniT.ox + (x - miniT.minX) * miniT.scale;
  const py = miniT.oy + (z - miniT.minZ) * miniT.scale;
  ctx.beginPath();
  ctx.arc(px, py, r * MINI_DPR, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (ring) {
    // 白色细环 = "这是你自己"，灰度或色弱环境下也能区分
    ctx.lineWidth = 1.6 * MINI_DPR;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.stroke();
  }
}

function drawMiniInto(ctx, canvas, self, other, selfColor, otherColor) {
  if (!ctx || !canvas || !miniBase || !miniT) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(miniBase, 0, 0);
  if (other) miniDot(ctx, other.x, other.z, otherColor, 3.4, false);
  if (self) miniDot(ctx, self.x, self.z, selfColor, 4.6, true);
}

function drawMinimap() {
  if (!player || !rival) return;
  // P1 图：自己是红色（与 P1 徽标同色），对手蓝色
  drawMiniInto(miniCtx, miniCanvas, player, rival, '#ff4d5e', '#4dabf7');
  // P2 图：自己是蓝色，对手红色（两张图各画各的，不是互相拷贝）
  if (state.twoPlayer) drawMiniInto(miniCtx2, miniCanvas2, rival, player, '#4dabf7', '#ff4d5e');
}

function setMinimapVisible(on) {
  if (minimap1El) minimap1El.classList.toggle('hidden', !on);
  if (minimap2El) minimap2El.classList.toggle('hidden', !on || !state.twoPlayer);
}

// ---------------- 选车 ----------------
function hexColor(n) {
  return `#${n.toString(16).padStart(6, '0')}`;
}

function driveModeFor(car) {
  const selected = save.settings.driveModes[car.id];
  if (selected === 'drift' || selected === 'grip') return selected;
  return car.recommendedMode === 'grip' ? 'grip' : 'drift';
}

function renderDriveModePicker(el, car, refresh) {
  if (!el) return;
  const mode = driveModeFor(car);
  const recommended = car.recommendedMode === 'grip' ? '抓地' : '漂移';
  const description = mode === 'grip'
    ? '禁漂，行驶中刹车/手刹充电，氮气键释放加速。'
    : `手刹+方向（≤0.7s）起漂，反打 ${car.driftHold.toFixed(2)}s 后退出。`;
  el.innerHTML = `
    <div class="drive-mode-head"><span>跑法选择</span><b class="drive-mode-recommend">推荐${recommended}</b></div>
    <div class="drive-mode-buttons">
      <button type="button" class="drive-mode-btn ${mode === 'drift' ? 'active' : ''}" data-mode="drift" aria-pressed="${mode === 'drift'}">漂移跑法</button>
      <button type="button" class="drive-mode-btn ${mode === 'grip' ? 'active' : ''}" data-mode="grip" aria-pressed="${mode === 'grip'}">抓地跑法</button>
    </div>
    <div class="drive-mode-desc">${description}</div>`;
  el.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      save.settings.driveModes[car.id] = btn.dataset.mode;
      persist();
      refresh();
    });
  });
}

function carMetricsHtml(car) {
  return `
    <div><span>极速（${car.grades.top}）</span><b>${Math.round(car.topKmh)} km/h</b></div>
    <div><span>加速（${car.grades.accel}）</span><b>0-100 ${car.zeroTo100.toFixed(2)} s</b></div>
    <div><span>转向（${car.grades.steer}）</span><b>${car.grip.toFixed(1)} m/s²</b></div>
    <div><span>漂移（${car.grades.drift}）</span><b>抓地保留 ${Math.round(car.driftGrip * 100)}%</b></div>
    <div><span>稳定（${car.grades.stable}）</span><b>打滑率 ×${car.stabilityMult.toFixed(2)}</b></div>
  `;
}

function makeCarItem(car, i, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'car-item';
  btn.dataset.index = String(i);
  const locked = !isCarOwned(car);
  if (locked) btn.classList.add('locked');
  btn.innerHTML = `
    <span class="car-dot" style="background:${hexColor(car.color)};box-shadow:0 0 8px ${hexColor(car.color)}88"></span>
    <span class="car-sil">${silhouetteSvg(car.type, car.color)}</span>
    <span class="meta">
      <b>${car.name}</b>
      <span>极速 ${car.grades.top} · 加速 ${car.grades.accel} · 稳定 ${car.grades.stable} · 推荐${car.recommendedMode === 'grip' ? '抓地' : '漂移'}</span>
    </span>
    <span class="car-type-badge">${(CAR_TYPES[car.type] || CAR_TYPES.hypercar).cn}</span>
    ${locked ? `<span class="lock">${car.price} 金币</span>` : ''}
  `;
  btn.addEventListener('click', () => {
    if (!isCarOwned(car)) {
      toast('请先在商店购买该车', 1500);
      openShop();
      return;
    }
    onClick();
  });
  return btn;
}

// 单人车库：第一次点击选中，点同一台车第二次进入赛道选择。
// 用独立标记而不是 state.carIndex 判断，避免"首次进入车库时默认已选中的那台"
// 被一次点击就直接跳过选车界面。
let soloPickedIndex = -1;

function onSoloCarClick(i) {
  if (soloPickedIndex === i) {
    confirmCar();
    return;
  }
  selectCar(i);
  soloPickedIndex = i;
}

function buildCarList() {
  // 副标题跟随实际车数，避免"8 台超跑"这类过期文案
  const sub = document.querySelector('#garage .select-head .sub');
  if (sub) sub.textContent = `SELECT MACHINE · ${CARS.length} 台超跑`;
  carListEl.innerHTML = '';
  carListDuoEl.innerHTML = '';
  soloPickedIndex = -1;
  CARS.forEach((car, i) => {
    carListEl.appendChild(makeCarItem(car, i, () => onSoloCarClick(i)));
    carListDuoEl.appendChild(makeCarItem(car, i, () => assignCar(i)));
  });
}

// ---------------- 车库 3D 车模预览 ----------------
const previewBox = document.getElementById('car-preview');
let pvRenderer = null, pvScene = null, pvCam = null, pvMesh = null;
// 真实车模延迟升级状态：首屏不加载模型，见 setPreviewCar
let pvCar = null;            // 当前预览车型
let pvRealReady = false;     // 本次会话是否已放开真实模型
let pvUpgradeTimer = 0;      // 300ms 可见性升级计时器
let pvUserInteracted = false; // 用户是否动过车辆列表（点车/分配车）

function ensurePreview() {
  if (!previewBox) return;
  if (!pvRenderer) {
    pvRenderer = new THREE.WebGLRenderer({ antialias: QP.msaa, alpha: true });
    // 车库预览是独立渲染器，色调映射必须单独设置，否则车漆观感与比赛场不一致
    pvRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    pvRenderer.toneMappingExposure = 1.1;
    // 车库预览同样按像素预算缩，否则半屏面板 + 高 DPR 会白烧一遍 GPU
    pvRenderer.setPixelRatio(Math.max(0.75, Math.min(
      window.devicePixelRatio || 1,
      MAX_DPR,
      Math.sqrt(QP.pixelBudget / Math.max((previewBox.clientWidth || 1) * (previewBox.clientHeight || 1), 1))
    )));
    previewBox.appendChild(pvRenderer.domElement);
    // 预览用的是第二个 WebGL 上下文，它丢上下文时主场景照样会白，必须一起接住
    pvRenderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      handleContextLoss();
    });
    pvScene = new THREE.Scene();
    // 车库预览独立上下文，环境贴图必须单独烘焙一份（同 texture 不能跨上下文共享）。
    // 但 PMREM 每份都吃几 MB 显存，低画质干脆不烘：车漆略平，但少一个爆显存的点。
    if (ENV_ENABLED) pvScene.environment = studioEnvFor(pvRenderer);
    pvScene.add(new THREE.HemisphereLight(0xd8ecff, 0x24352a, 1.2));
    const pvSun = new THREE.DirectionalLight(0xffffff, 1.2);
    pvSun.position.set(-40, 80, 30);
    pvScene.add(pvSun);
    pvCam = new THREE.PerspectiveCamera(32, 2, 0.1, 100);
    pvCam.position.set(6.2, 4.2, 6.2);
    pvCam.lookAt(0, 0.3, 0);
  }
  const w = previewBox.clientWidth;
  const h = previewBox.clientHeight;
  if (w > 0 && h > 0) {
    pvRenderer.setSize(w, h);
    pvCam.aspect = w / h;
    pvCam.updateProjectionMatrix();
  }
}

// 预览车模的释放：真实车模资源来自全局缓存、多实例共享，跳过 sharedModel；
// 程序化车身每次新建，必须在这里释放，否则每选一次车漏一整套几何/材质。
function disposePreviewMesh() {
  if (!pvMesh || !pvScene) return;
  const geos = new Set();
  const mats = new Set();
  pvMesh.traverse((obj) => {
    if (obj.userData.sharedModel) return;
    if (obj.geometry) geos.add(obj.geometry);
    if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
    else if (obj.material) mats.add(obj.material);
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  pvScene.remove(pvMesh);
  pvMesh = null;
}

function buildPreviewMesh(car, real) {
  disposePreviewMesh();
  pvMesh = buildCarModel(car.color, car.accent, car.type, car.id, car.variant, real);
  pvScene.add(pvMesh);
  if (real) pvRealReady = true;
}

function setPreviewCar(car) {
  ensurePreview();
  if (!pvScene) return;
  pvCar = car;
  clearTimeout(pvUpgradeTimer);
  // 首页一打开就拉一台 3MB 车模没必要：先用程序化车身，
  // 等预览区真的被看见（300ms）或用户动过车辆列表，再换成真实模型。
  const real = pvRealReady || pvUserInteracted;
  buildPreviewMesh(car, real);
  // 预览中的车模不能进 LRU 淘汰名单
  refreshModelPins();
  if (!real) {
    pvUpgradeTimer = setTimeout(() => {
      if (!pvUserInteracted) return;                        // 首屏还没交互过：保持 0 请求
      if (!previewBox || !previewBox.offsetParent) return; // 预览区还藏着，保持程序化
      if (!pvCar || pvCar.id !== car.id) return;           // 期间又换车了，交给新的那一次
      buildPreviewMesh(car, true);
    }, 300);
  }
}

// 首次真实交互（点击/按键）后才允许拉车模：
// 页面一打开就静置着看首页时不应该产生任何 models/ 请求。
function markUserActed() {
  pvUserInteracted = true;
  if (!pvCar || !pvScene || pvRealReady) return;
  // 预览区没露出来就不发请求：等真正进入车库（setPreviewCar 再次被调用）再说
  if (!previewBox || !previewBox.offsetParent) return;
  clearTimeout(pvUpgradeTimer);
  buildPreviewMesh(pvCar, true);
  refreshModelPins();
}
window.addEventListener('pointerdown', markUserActed, { once: true, passive: true });
window.addEventListener('keydown', markUserActed, { once: true });

(function previewLoop() {
  requestAnimationFrame(previewLoop);
  // offsetParent 为 null 表示预览区处于隐藏状态（双人模式 / 离开车库），跳过渲染
  if (!pvRenderer || !previewBox || !previewBox.offsetParent) return;
  if (pvMesh) pvMesh.rotation.y += 0.012;
  pvRenderer.render(pvScene, pvCam);
})();

function renderSoloDetail() {
  const car = CARS[state.carIndex];
  carNameEl.textContent = car.name;
  carBrandEl.textContent = car.brand;
  carRadarEl.innerHTML = radarSvg(car, 280);
  carMetricsEl.innerHTML = carMetricsHtml(car);
  renderDriveModePicker(driveModeSoloEl, car, renderSoloDetail);
  setPreviewCar(car);
}

/** 双人模式：两套独立五维面板 */
function renderDuo() {
  const idxs = [state.carIndex, state.carIndex2];
  idxs.forEach((idx, slot) => {
    const car = CARS[idx];
    duoNameEls[slot].textContent = car.name;
    duoRadarEls[slot].innerHTML = radarSvg(car, 240);
    duoMetricsEls[slot].innerHTML = carMetricsHtml(car);
    renderDriveModePicker(duoModeEls[slot], car, renderDuo);
    duoCardEls[slot].classList.toggle('active', state.activeSlot === slot);
  });

  const activeIdx = state.activeSlot === 0 ? state.carIndex : state.carIndex2;
  const otherIdx = state.activeSlot === 0 ? state.carIndex2 : state.carIndex;
  Array.from(carListDuoEl.children).forEach((el, idx) => {
    el.classList.toggle('active', idx === activeIdx);
    el.classList.toggle('taken', idx === otherIdx);
  });
}

function selectCar(i, silent) {
  state.carIndex = i;
  // 只有用户主动点车才算交互。初始化时调的是 selectCar(0, true)，
  // 那种静默调用不能放开模型请求，否则首屏一打开就会拉走一台 3MB 车模。
  if (!silent) pvUserInteracted = true;
  Array.from(carListEl.children).forEach((el, idx) => {
    el.classList.toggle('active', idx === i);
  });
  renderSoloDetail();
  renderDuo();
  if (!silent) openCarDetail();
}

/** 窄屏 / 竖屏：选中车辆后展开右侧详情（3D 车模 + 五维图） */
const garagePanelEl = garageEl.querySelector('.garage-panel');
const detailBackEl = document.getElementById('car-detail-back');
function isNarrowGarage() {
  return window.matchMedia('(max-width: 820px)').matches;
}
function openCarDetail() {
  if (!garagePanelEl || !isNarrowGarage()) return;
  garagePanelEl.classList.add('detail-open');
  ensurePreview(); // 详情刚显示，重算 3D 预览画布尺寸
}
function closeCarDetail() {
  if (garagePanelEl) garagePanelEl.classList.remove('detail-open');
}
if (detailBackEl) detailBackEl.addEventListener('click', closeCarDetail);
window.addEventListener('resize', () => {
  if (!isNarrowGarage()) closeCarDetail();
});

/** 双人模式下把车分配给当前选中的玩家槽位 */
function assignCar(i) {
  if (!state.twoPlayer) {
    selectCar(i);
    return;
  }
  pvUserInteracted = true;
  if (state.activeSlot === 0) {
    if (state.carIndex2 === i) state.carIndex2 = state.carIndex;
    state.carIndex = i;
  } else {
    if (state.carIndex === i) state.carIndex = state.carIndex2;
    state.carIndex2 = i;
  }
  renderSoloDetail();
  renderDuo();
  openCarDetail();
}

function confirmCar() {
  garageEl.classList.add('hidden');
  showTrackSelect();
}

function showGarage() {
  state.phase = 'garage';
  state.mode = 'free';
  state.campaignTargets = null;
  soloPickedIndex = -1;
  clearTouchInput();
  syncTouchControls();
  garageEl.classList.remove('hidden');
  selectEl.classList.add('hidden');
  generatedEl.classList.add('hidden');
  settingsEl.classList.add('hidden');
  shopEl.classList.add('hidden');
  campaignEl.classList.add('hidden');
  editorOverlayClose();
  resultEl.classList.add('hidden');
  pauseEl.classList.add('hidden');
  splitHudEl.classList.add('hidden');
  hud2El.classList.add('hidden');
  ctrlHint1El.classList.remove('show');
  ctrlHint2El.classList.remove('show');
  setMinimapVisible(false);
  updateCoins();
  closeCarDetail();
  ensurePreview(); // 车库显示后重算预览画布尺寸
}

// ---------------- 赛道选择 ----------------
// 赛道风格：存档覆盖优先，否则按稳定 key 哈希（见 styles.js）
function styleForDef(def) {
  const ov = save.styleOverrides[stableTrackKey(def)];
  return styleForTrack(ov ? { ...def, style: ov } : def);
}

let trackListToken = 0;
function buildTrackList() {
  // 分帧渲染的令牌：重复调用（切难度）时，上一轮未完成的分帧必须作废，
  // 否则两轮都会往同一个容器追加卡片，赛道卡会翻倍。
  const token = ++trackListToken;
  trackListEl.innerHTML = '';
  const diff = trackOption('opt-diff', 2);
  const laps = trackOption('opt-laps', 2) || 2;

  // 绘画 / AI 生成入口已改为面板上方的两个并排大按钮（#entry-draw / #entry-ai），
  // 不再混进赛道列表。这里只绑定一次，避免 buildTrackList 重复调用时重复绑定。
  if (!trackListEl.dataset.entryBound) {
    trackListEl.dataset.entryBound = '1';
    const drawBtn = document.getElementById('entry-draw');
    const aiBtn = document.getElementById('entry-ai');
    const myMapsBtn = document.getElementById('entry-mymaps');
    if (drawBtn) drawBtn.addEventListener('click', () => openEditor());
    if (aiBtn) aiBtn.addEventListener('click', () => openGenerated());
    if (myMapsBtn) myMapsBtn.addEventListener('click', () => openMyMaps());
  }

  // 赛道卡序列：9 条赛道保持 3×3 网格，入口按钮已独立到列表上方
  const makers = TRACK_DEFS.map((def, i) => () => {
    const hd = hardenDef(def, diff);
    const sum = trackSummary(hd);          // 一次生成同时拿到长度与缩略图
    const style = styleForDef(def);        // 稳定风格：同一赛道每次进入一致
    const bestRec = getGhostRecord(ghostKeyForDef(def, driveModeFor(CARS[state.carIndex])));
    const raceRec = getRaceRecord(raceKeyForDef(def, laps, driveModeFor(CARS[state.carIndex])));
    const card = document.createElement('button');
    card.className = 'track-card';
    card.type = 'button';
    const stars = '★'.repeat(def.difficulty) + '☆'.repeat(4 - def.difficulty);
    const favOn = !!findMyTrack('builtin', def.id);
    card.innerHTML = `
      <div class="thumb">${sum.svg}</div>
      <div class="tinfo">
        <div class="tname">${def.name}</div>
        <div class="tsub">${def.subtitle}</div>
        <div class="tmeta">
          <span>${(sum.length / 1000).toFixed(2)} km</span>
          <span>${laps} 圈</span>
          <span class="t-width">宽 ${hd.width} m</span>
          ${bestRec ? `<span>最佳圈 ${fmt(bestRec.lapTime)}</span>` : ''}
          ${raceRec ? `<span>最佳场 ${fmt(raceRec.raceTime)}</span>` : ''}
        </div>
        <div class="t-diff" data-diff="${def.difficulty}">${stars}</div>
        ${style ? `<div class="t-style"><span class="t-style-name">风格 · ${style.name}</span><span class="skin-btn" title="换一套风格">换风格</span></div>` : ''}
      </div>
      <span class="fav-btn${favOn ? ' on' : ''}" title="${favOn ? '取消收藏' : '收藏到我的地图'}">${favOn ? '★' : '☆'}</span>
      <div class="tkey">${i < 9 ? i + 1 : 0}</div>
    `;
    card.addEventListener('click', () => chooseTrack(def));
    card.querySelector('.fav-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMyTrack(def, 'builtin', e.currentTarget);
    });
    // 换一套风格：确定性顺延，写入存档并只更新本卡文案（避免整列表重排）
    const skinBtn = card.querySelector('.skin-btn');
    if (skinBtn) {
      skinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = stableTrackKey(def);
        const cur = styleForDef(def);
        const next = nextStyleAfter(cur ? cur.id : '');
        save.styleOverrides[key] = next.id;
        persist();
        const label = card.querySelector('.t-style-name');
        if (label) label.textContent = '风格 · ' + next.name;
      });
    }
    return card;
  });

  // 分帧渲染：前 3 张同步以保证首屏不空，其余按空闲时间分批补齐
  const mount = (i) => { if (i < makers.length) trackListEl.appendChild(makers[i]()); };
  const head = Math.min(3, makers.length);
  for (let i = 0; i < head; i++) mount(i);
  if (makers.length > head) {
    let next = head;
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 32));
    const step = () => {
      // 切换难度会重建列表：令牌不匹配说明本轮已作废，直接停止追加
      if (token !== trackListToken || !trackListEl.isConnected) return;
      const batch = Math.min(3, makers.length - next);
      for (let k = 0; k < batch; k++) mount(next++);
      if (next < makers.length) idle(step);
    };
    idle(step);
  }
}

function showTrackSelect() {
  state.phase = 'select';
  selectEl.classList.remove('hidden');
  garageEl.classList.add('hidden');
  generatedEl.classList.add('hidden');
  myMapsEl.classList.add('hidden');
  editorOverlayClose();
  resultEl.classList.add('hidden');
  pauseEl.classList.add('hidden');
  splitHudEl.classList.add('hidden');
  hud2El.classList.add('hidden');
  ctrlHint1El.classList.remove('show');
  ctrlHint2El.classList.remove('show');
  setMinimapVisible(false);
  buildTrackList();
}

// ---------------- AI 生成赛道 ----------------
function renderGenerated(defs) {
  genListEl.innerHTML = '';
  const diff = trackOption('opt-diff', 2);
  defs.forEach((def) => {
    const card = document.createElement('button');
    card.className = 'gen-card';
    card.type = 'button';
    const favOn = !!findMyTrack('generated', def.id);
    card.innerHTML = `
      <div class="thumb">${trackPreview(hardenDef(def, diff), 130, 84)}</div>
      <div class="gname">${def.name}</div>
      <div class="gsub">${def.subtitle}</div>
      <span class="fav-btn${favOn ? ' on' : ''}" title="${favOn ? '取消收藏' : '收藏到我的地图'}">${favOn ? '★' : '☆'}</span>
    `;
    card.addEventListener('click', () => chooseTrack(def));
    card.querySelector('.fav-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMyTrack(def, 'generated', e.currentTarget);
    });
    genListEl.appendChild(card);
  });
}

function genTracksList() {
  if (!Array.isArray(save.genSeen)) save.genSeen = store.get('genSeen', []);
  const seen = save.genSeen;
  // 指纹改用控制点几何（O(点数)），不再逐条调用 measureTrack。
  // 原实现每条赛道都要跑一次完整路径生成，最坏 40 轮 × 30 条 = 1200 次，
  // 点一下"AI 生成赛道"会冻结数秒。
  const fp = (d) => {
    let k = `${d.key || ''}|${d.scale || 1}|`;
    for (const [x, z] of d.points) k += Math.round(x) + ',' + Math.round(z) + ';';
    return k;
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const list = generateTracks(Math.floor(Math.random() * 1e6), save.settings.genCount);
    const keys = list.map(fp);
    if (new Set(keys).size === keys.length && keys.every((k) => !seen.includes(k))) {
      save.genSeen = seen.concat(keys).slice(-800);
      store.set('genSeen', save.genSeen);
      return list;
    }
  }
  const fallback = generateTracks(Math.floor(Math.random() * 1e6), save.settings.genCount);
  save.genSeen = seen.concat(fallback.map(fp)).slice(-800);
  store.set('genSeen', save.genSeen);
  return fallback;
}

function openGenerated() {
  state.phase = 'generated';
  selectEl.classList.add('hidden');
  garageEl.classList.add('hidden');
  generatedEl.classList.remove('hidden');
  renderGenerated(genTracksList());
}

// ---------------- 我的地图（收藏 / 自绘） ----------------
let myMapFilter = 'all';

function myTrackKey(kind, id) { return kind + ':' + id; }

/** 赛道来源：内置 / AI 生成 / 自绘 */
function myTrackKind(def) {
  if (!def || !def.id) return 'builtin';
  if (/^custom-/.test(def.id)) return 'custom';
  if (/^gen-/.test(def.id)) return 'generated';
  return 'builtin';
}

function findMyTrack(kind, id) {
  const key = myTrackKey(kind, id);
  return save.myTracks.find((t) => t.key === key) || null;
}

/** 同名自绘赛道自动编号，避免「我的地图」里出现一排同名卡片 */
function uniqueMyTrackName(base) {
  const name = base || '自定义赛道';
  let out = name;
  let n = 1;
  while (save.myTracks.some((t) => t.name === out)) out = `${name} ${++n}`;
  return out;
}

/** 写入收藏：内置只存 id，自绘 / AI 生成存完整 def，重新生成后也不会丢 */
function collectTrack(def, kind) {
  if (!def || !def.id) return null;
  const k = kind || myTrackKind(def);
  const key = myTrackKey(k, def.id);
  const exist = save.myTracks.find((t) => t.key === key);
  if (exist) return exist;
  if (k === 'custom') def.name = uniqueMyTrackName(def.name);
  const entry = {
    key,
    kind: k,
    id: def.id,
    name: def.name || '未命名赛道',
    def: k === 'builtin' ? null : JSON.parse(JSON.stringify(def)),
    long: !!def.long,
    addedAt: Date.now(),
  };
  save.myTracks.push(entry);
  persist();
  return entry;
}

function removeMyTrack(key) {
  const i = save.myTracks.findIndex((t) => t.key === key);
  if (i < 0) return;
  save.myTracks.splice(i, 1);
  persist();
}

/** 收藏项 → 可开赛的赛道定义；内置赛道按 id 从内置表里找回 */
function resolveMyTrack(entry) {
  if (!entry) return null;
  if (entry.kind === 'builtin') {
    const def = TRACK_DEFS.find((d) => d.id === entry.id);
    return def ? { ...def, long: !!entry.long } : null;
  }
  return entry.def ? { ...entry.def, long: !!entry.long } : null;
}

/** 收藏星标：点击切换收藏状态，并即时更新按钮外观 */
function toggleMyTrack(def, kind, btn) {
  const k = kind || myTrackKind(def);
  const exist = findMyTrack(k, def.id);
  if (exist) removeMyTrack(exist.key);
  else collectTrack(def, k);
  const on = !!findMyTrack(k, def.id);
  if (btn) {
    btn.textContent = on ? '★' : '☆';
    btn.classList.toggle('on', on);
    btn.title = on ? '取消收藏' : '收藏到我的地图';
  }
  return on;
}

function setMyTrackLong(key, long) {
  const t = save.myTracks.find((x) => x.key === key);
  if (!t) return;
  t.long = !!long;
  persist();
  renderMyTracks();
}

function renderMyTracks() {
  if (!myMapListEl) return;
  const diff = trackOption('opt-diff', 2);
  const mode = driveModeFor(CARS[state.carIndex]);
  const rows = save.myTracks
    .map((entry) => ({ entry, def: resolveMyTrack(entry) }))
    .filter((row) => !!row.def)
    .filter(({ entry }) => (myMapFilter === 'all' ? true : myMapFilter === 'long' ? entry.long : !entry.long))
    .sort((a, b) => (Number(b.entry.long) - Number(a.entry.long)) || (b.entry.addedAt - a.entry.addedAt));

  if (myMapCountEl) myMapCountEl.textContent = `共 ${save.myTracks.length} 条`;
  myMapListEl.innerHTML = '';
  if (!rows.length) {
    myMapListEl.innerHTML = '<div class="mymap-empty">还没有收藏的赛道<br>在赛道卡片左上角点 ☆ 收藏，或直接画一条赛道</div>';
    return;
  }

  for (const { entry, def } of rows) {
    const sum = trackSummary(hardenDef(def, diff));
    const bestRec = getGhostRecord(ghostKeyForDef(def, mode));
    const raceRec = getRaceRecord(raceKeyForDef(def, Math.max(1, def.laps || 2), mode));
    const src = entry.kind === 'custom' ? '自绘' : entry.kind === 'generated' ? 'AI 生成' : '内置';
    const meta = [
      `${(sum.length / 1000).toFixed(2)} km`,
      bestRec ? `最佳圈 ${fmt(bestRec.lapTime)}` : '',
      raceRec ? `最佳场 ${fmt(raceRec.raceTime)}` : '',
    ].filter(Boolean).join(' · ');
    const card = document.createElement('div');
    card.className = 'gen-card my-card';
    card.innerHTML = `
      <div class="my-thumb-wrap">
        <div class="thumb">${sum.svg}</div>
        <span class="my-badge${entry.long ? '' : ' short'}">${entry.long ? '长途' : '短途'}</span>
      </div>
      <div class="gname">${def.name}</div>
      <div class="gsub">${src} · ${meta}</div>
      <div class="my-tag-row">
        <button class="my-tag" type="button">${entry.long ? '改为短途' : '设为长途'}</button>
        <button class="my-del" type="button">删除</button>
      </div>
    `;
    card.addEventListener('click', () => chooseTrack(def));
    card.querySelector('.my-tag').addEventListener('click', (e) => {
      e.stopPropagation();
      setMyTrackLong(entry.key, !entry.long);
    });
    card.querySelector('.my-del').addEventListener('click', (e) => {
      e.stopPropagation();
      removeMyTrack(entry.key);
      renderMyTracks();
    });
    myMapListEl.appendChild(card);
  }
}

function openMyMaps() {
  state.phase = 'mymaps';
  selectEl.classList.add('hidden');
  garageEl.classList.add('hidden');
  generatedEl.classList.add('hidden');
  editorOverlayClose();
  resultEl.classList.add('hidden');
  pauseEl.classList.add('hidden');
  myMapsEl.classList.remove('hidden');
  renderMyTracks();
}

// ---------------- 自绘赛道 ----------------
const editor = new TrackEditor({
  overlay: editorEl,
  canvas: document.getElementById('editor-canvas'),
  status: editorStatusEl,
  onDone: () => {},
  onCancel: () => {},
});

function editorOverlayClose() {
  editor.close();
}

/** 把编辑器面板的选项同步到编辑器实例（闭环 / 圈数 / 检查点） */
function syncEditorOpts() {
  const closedEl = document.getElementById('ed-closed');
  const lapsEl = document.getElementById('ed-laps');
  const gatesEl = document.getElementById('ed-gates');
  const closed = closedEl ? closedEl.checked : true;
  if (lapsEl) lapsEl.disabled = !closed;
  editor.opts = {
    closed,
    laps: lapsEl ? Number(lapsEl.value) : 2,
    gates: gatesEl ? Number(gatesEl.value) : 3,
  };
  if (typeof editor.refresh === 'function') editor.refresh();
}

// ---------------- 编辑器风格选择 ----------------
// 6 大系列、54 条风格：色卡用调色板常量生成渐变，纯代码无外部素材。
let editorStyleId = null;
let styleGridBuilt = false;

function buildStyleGrid() {
  if (styleGridBuilt) return;
  const grid = document.getElementById('ed-style-grid');
  if (!grid) return;
  styleGridBuilt = true;
  for (const series of STYLE_SERIES) {
    const head = document.createElement('div');
    head.className = 'es-group';
    head.textContent = series.name;
    grid.appendChild(head);
    const wrap = document.createElement('div');
    wrap.className = 'es-items';
    for (const st of STYLES) {
      if (st.series !== series.id) continue;
      const p = st.palette;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'es-item';
      btn.dataset.style = st.id;
      btn.title = st.name;
      btn.innerHTML = `<span class="es-swatch" style="background: linear-gradient(135deg, ${p.skyTop} 0 34%, ${p.ground} 34% 72%, ${p.accent} 72% 100%)"></span><span>${st.name}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        editorStyleId = st.id;
        clearLookChips();
        grid.querySelectorAll('.es-item.on').forEach((el) => el.classList.remove('on'));
        btn.classList.add('on');
        updateLookLabel();
      });
      wrap.appendChild(btn);
    }
    grid.appendChild(wrap);
  }
}

// ---------------- 编辑器：主题 / 环境 / 地标 自由搭配 ----------------
// 三组各选一个；主题 + 环境必选，地标可空。与 54 条预设风格互斥。
let editorLook = { theme: '', env: '', landmark: '' };
let lookPickersBuilt = false;

function pickedEnv() {
  const hit = LOOK_ENVS.find((e) => e.id === editorLook.env);
  if (hit) return hit;
  // 只选了主题时，环境回退到正午晴，避免整组搭配被静默丢弃
  return editorLook.theme ? LOOK_ENVS.find((e) => e.id === 'noon-clear') : null;
}

function updateLookLabel() {
  const label = document.getElementById('ed-style-name');
  if (!label) return;
  const env = pickedEnv();
  if (editorLook.theme && env) {
    const st = composeLook({
      theme: editorLook.theme, time: env.time, weather: env.weather,
      env: env.id, landmark: editorLook.landmark,
    });
    label.textContent = st ? st.name : '自定义搭配';
    return;
  }
  const preset = editorStyleId ? styleById(editorStyleId) : null;
  label.textContent = preset ? preset.name : '默认';
}

function clearLookChips() {
  editorLook = { theme: '', env: '', landmark: '' };
  document.querySelectorAll('.es-chips .es-chip.on').forEach((el) => el.classList.remove('on'));
}

function buildLookPickers() {
  if (lookPickersBuilt) return;
  lookPickersBuilt = true;
  const rows = [
    ['ed-look-theme', LOOK_THEMES, 'theme'],
    ['ed-look-env', LOOK_ENVS, 'env'],
    ['ed-look-landmark', LOOK_LANDMARKS, 'landmark'],
  ];
  for (const [hostId, items, field] of rows) {
    const host = document.getElementById(hostId);
    if (!host) continue;
    for (const it of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'es-chip';
      btn.dataset.id = it.id;
      btn.textContent = it.name;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const same = editorLook[field] === it.id;
        editorLook[field] = same ? '' : it.id;
        host.querySelectorAll('.es-chip.on').forEach((el) => el.classList.remove('on'));
        if (!same) btn.classList.add('on');
        // 自由搭配与预设风格互斥
        editorStyleId = null;
        document.querySelectorAll('#ed-style-grid .es-item.on').forEach((el) => el.classList.remove('on'));
        updateLookLabel();
      });
      host.appendChild(btn);
    }
  }
}

function openEditor() {
  state.phase = 'editor';
  selectEl.classList.add('hidden');
  garageEl.classList.add('hidden');
  generatedEl.classList.add('hidden');
  // 绘制界面也提供 AI 对手实力：默认沿用选赛道页当前档位
  const edAi = document.getElementById('ed-ai');
  const optAi = document.getElementById('opt-ai');
  if (edAi) edAi.value = String((optAi && optAi.value) || save.settings.aiLevel || 4);
  const edBoost = document.getElementById('ed-ai-boost');
  const optBoost = document.getElementById('opt-ai-boost');
  if (edBoost) edBoost.value = String((optBoost && optBoost.value) || save.settings.aiBoost || 0);
  syncAiBoostRows();
  syncEditorOpts();
  buildStyleGrid();
  buildLookPickers();
  updateLookLabel();
  editor.open();
}

function finishEditor() {
  syncEditorOpts();
  // 编辑器选项同步到赛道系统选项，chooseTrack 统一读取
  const optLaps = document.getElementById('opt-laps');
  const optGates = document.getElementById('opt-gates');
  if (optLaps) optLaps.value = String(editor.opts.laps);
  if (optGates) optGates.value = String(editor.opts.gates);
  const edAi = document.getElementById('ed-ai');
  const optAi = document.getElementById('opt-ai');
  if (edAi && optAi) optAi.value = edAi.value;
  const edBoost = document.getElementById('ed-ai-boost');
  const optBoost = document.getElementById('opt-ai-boost');
  if (edBoost && optBoost) optBoost.value = edBoost.value;
  const def = editor.finish();
  if (!def) return;
  // 自由搭配优先：主题必选，环境未选时回退正午晴；地标可空
  const lookEnv = pickedEnv();
  if (editorLook.theme && lookEnv) {
    def.look = {
      theme: editorLook.theme,
      time: lookEnv.time,
      weather: lookEnv.weather,
      landmark: editorLook.landmark || '',
    };
    delete def.style;
  } else if (editorStyleId) {
    // 选中的风格写入自绘赛道 def，随整份数据存入 save.myTracks
    def.style = editorStyleId;
  }
  editor.close();
  // 自绘赛道完成后自动进入「我的地图」，刷新/换图都不会丢
  collectTrack(def, 'custom');
  chooseTrack(def);
}

// ---------------- 货币 / 设置 / 商店 / 闯关 ----------------
function updateCoins() {
  coinsEl.textContent = save.coins;
  shopCoinsEl.textContent = save.coins;
  campCoinsEl.textContent = save.coins;
}

function isCarOwned(car) {
  return !car.premium || save.ownedCars.includes(car.id);
}

function keyLabel(code) {
  if (!code) return '—';
  const map = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Space: '空格', ShiftLeft: '左Shift', ShiftRight: '右Shift',
    ControlLeft: '左Ctrl', ControlRight: '右Ctrl', Semicolon: ';', Comma: ',', Period: '.',
  };
  if (map[code]) return map[code];
  return code.replace('Key', '').replace('Digit', '').replace('Numpad', '小键盘 ');
}

function renderKeys() {
  keysGridEl.innerHTML = '';
  for (const player of ['p1', 'p2']) {
    const col = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'key-col-title';
    title.textContent = player === 'p1' ? 'P1 键位' : 'P2 键位';
    col.appendChild(title);
    for (const [action, label] of ACTION_LABELS) {
      const row = document.createElement('div');
      row.className = 'key-row';
      const listening = pressing && pressing.player === player && pressing.action === action;
      const span = document.createElement('span');
      span.textContent = label;
      const btn = document.createElement('button');
      btn.className = 'key-btn' + (listening ? ' listening' : '');
      btn.textContent = listening ? '按键…' : keyLabel(save.settings.keybinds[player][action]);
      btn.addEventListener('click', () => {
        pressing = { player, action };
        renderKeys();
      });
      row.appendChild(span);
      row.appendChild(btn);
      col.appendChild(row);
    }
    keysGridEl.appendChild(col);
  }
}

let settingsReturn = { phase: 'garage', paused: false };

function openSettings() {
  settingsReturn = { phase: state.phase, paused };
  state.phase = 'settings';
  pressing = null;
  settingsEl.classList.remove('hidden');
  pauseEl.classList.add('hidden');
  garageEl.classList.add('hidden');
  const vol = Math.round(save.settings.volume * 100);
  document.getElementById('set-volume').value = vol;
  document.getElementById('set-volume-val').textContent = vol + '%';
  document.getElementById('set-gen').value = save.settings.genCount;
  document.getElementById('set-gen-val').textContent = save.settings.genCount;
  const ghostEl = document.getElementById('set-ghost');
  if (ghostEl) ghostEl.checked = ghostEnabled();
  const lineEl = document.getElementById('set-line');
  if (lineEl) lineEl.checked = save.settings.assistLine !== false;
  if (typeof syncQualityUI === 'function') syncQualityUI();
  renderKeys();
}

function closeSettings() {
  settingsEl.classList.add('hidden');
  persist();
  state.phase = settingsReturn.phase;
  paused = settingsReturn.paused;
  if (paused) pauseEl.classList.remove('hidden');
  else if (state.phase === 'garage') garageEl.classList.remove('hidden');
}

let shopTab = 'items';

function openShop() {
  state.phase = 'shop';
  garageEl.classList.add('hidden');
  shopEl.classList.remove('hidden');
  renderShop();
}

function renderShop() {
  updateCoins();
  document.getElementById('shop-tab-items').classList.toggle('active', shopTab === 'items');
  document.getElementById('shop-tab-cars').classList.toggle('active', shopTab === 'cars');
  shopGridEl.innerHTML = '';

  if (shopTab === 'items') {
    for (const item of SHOP_ITEMS) {
      const owned = save.ownedItems.includes(item.id);
      const can = save.coins >= item.price;
      const card = document.createElement('div');
      card.className = 'shop-card';
      card.innerHTML = `
        <div class="shop-icon" style="background:${item.color}22;color:${item.color};border:1px solid ${item.color}55">${item.icon}</div>
        <div class="shop-name">${item.name}</div>
        <div class="shop-desc">${item.desc}</div>
        <button class="shop-action ${owned ? 'owned' : ''}" ${owned || !can ? 'disabled' : ''}>${owned ? '已拥有' : `购买 ${item.price} 金币`}</button>
      `;
      if (!owned && can) {
        card.querySelector('button').addEventListener('click', () => {
          save.coins -= item.price;
          save.ownedItems.push(item.id);
          persist();
          updateCoins();
          renderShop();
          toast(`${item.name} 已装备（-${item.price} 金币）`, 1400);
        });
      }
      shopGridEl.appendChild(card);
    }
    return;
  }

  for (const car of CARS.filter((c) => c.premium)) {
    const owned = save.ownedCars.includes(car.id);
    const can = save.coins >= car.price;
    const card = document.createElement('div');
    card.className = 'shop-card';
    card.innerHTML = `
      <div class="shop-icon" style="background:${hexColor(car.color)}22;color:${hexColor(car.color)};border:1px solid ${hexColor(car.color)}55">${car.short.slice(0, 1)}</div>
      <div class="shop-name">${car.name}</div>
      <div class="shop-desc">极速 ${Math.round(car.topKmh)} km/h · 0-100 ${car.zeroTo100.toFixed(2)}s<br>五维 ${car.grades.top} / ${car.grades.steer} / ${car.grades.drift} / ${car.grades.accel} / ${car.grades.stable}</div>
      <button class="shop-action ${owned ? 'owned' : ''}" ${owned || !can ? 'disabled' : ''}>${owned ? '已拥有' : `购买 ${car.price} 金币`}</button>
    `;
    if (!owned && can) {
      card.querySelector('button').addEventListener('click', () => {
        save.coins -= car.price;
        save.ownedCars.push(car.id);
        persist();
        updateCoins();
        renderShop();
        buildCarList();
        selectCar(state.carIndex);
        toast(`${car.name} 已加入车库`, 1800);
      });
    }
    shopGridEl.appendChild(card);
  }
}

const THEME = {
  monza: '速度圣殿', monaco: '街道迷宫', spa: '红水河', silverstone: '高速风洞', suzuka: '8 字挑战',
  baku: '城堡直道', singapore: '夜战海湾', interlagos: '起伏之歌', zandvoort: '沙丘狂飙', hungaroring: '连续弯',
};
let campaignDefs = null;

function getCampaignDefs() {
  if (!campaignDefs) {
    campaignDefs = generateTracks(20260301).map((d, i) => ({
      ...d,
      name: `第 ${i + 1} 关 · ${d.name}`,
      laps: 2,
    }));
  }
  return campaignDefs;
}

function openCampaign() {
  state.phase = 'campaign';
  garageEl.classList.add('hidden');
  campaignEl.classList.remove('hidden');
  renderCampaign();
}

function renderCampaign() {
  updateCoins();
  const defs = getCampaignDefs();
  campGridEl.innerHTML = '';
  defs.forEach((d, i) => {
    const stars = save.campaign.stars[i] || 0;
    const unlocked = i < save.campaign.unlocked;
    const best = save.campaign.best[i];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'camp-card' + (unlocked ? '' : ' locked');
    card.innerHTML = `
      <div class="cn">第 ${i + 1} 关</div>
      <div class="ct">${d.name.replace(/^第 \d+ 关 · /, '')}</div>
      <div class="cs">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <div class="cb">${unlocked ? (best ? '最佳 ' + fmt(best) : '未通关') : '未解锁'}</div>
    `;
    if (unlocked) card.addEventListener('click', () => startCampaign(i));
    else card.addEventListener('click', () => toast('先通过上一关解锁', 1400));
    campGridEl.appendChild(card);
  });
}

/** 让 AI 先试跑一圈，用它的完赛时间作为三星线，保证 AI 陪跑强度刚好 */
function startCampaign(index) {
  const def = getCampaignDefs()[index];
  state.mode = 'campaign';
  state.campaignLevel = index;
  campaignEl.classList.add('hidden');
  buildTrack(def);

  const simCar = new Car(track, rival.spec, false);
  simCar.reset(track.startS - 14, 4.2);
  const bot = new AIController(track);
  const dt = 1 / 60;
  let t = 0;
  const finishDist = track.def.laps * (track.lapDistance || track.length);
  while (t < 240 && simCar.traveled < finishDist) {
    simCar.update(dt, bot.update(dt, simCar, null, t));
    t += dt;
  }
  const base = Math.max(12, t);
  state.campaignTargets = { three: base * 1.02, two: base * 1.16, one: base * 1.34 };
  resetRace();
  toast(`第 ${index + 1} 关 · 三星 ${fmt(state.campaignTargets.three)}`, 2800);
}

// ---------------- 比赛流程 ----------------
function trackOption(key, fallback) {
  const el = document.getElementById(key);
  if (!el) return fallback;
  return Number(el.value);
}

function chooseTrack(def) {
  garageEl.classList.add('hidden');
  selectEl.classList.add('hidden');
  generatedEl.classList.add('hidden');
  myMapsEl.classList.add('hidden');
  editor.close();

  state.mode = 'free';
  state.campaignTargets = null;
  resChange.textContent = '更换赛道';

  const openTrack = def.closed === false;
  // 非闭环赛道物理上只能跑 1 圈（开到尽头就结束），圈数下拉框要锁死为 1。
  // 否则会出现"下拉框仍显示 2 圈、实际只有一条赛道"，冲线永远判定不了。
  const lapsEl = document.getElementById('opt-laps');
  if (lapsEl) {
    if (openTrack) {
      if (!lapsEl.disabled) lapsEl.dataset.prev = lapsEl.value;
      lapsEl.value = '1';
      lapsEl.disabled = true;
    } else if (lapsEl.disabled) {
      lapsEl.disabled = false;
      if (lapsEl.dataset.prev) lapsEl.value = lapsEl.dataset.prev;
    }
  }
  const laps = openTrack ? 1 : Math.max(1, Math.min(5, trackOption('opt-laps', 2) || 2));
  // 检查点：下拉框选"跟随赛道"时保留赛道自带的 gateFractions。
  // 原实现无条件用下拉框重建（默认 3 个、等距），内置/生成/自绘赛道精心放置的
  // 检查点位置全被覆盖，自绘赛道设 5 个也会被打回 3 个。
  const gateEl = document.getElementById('opt-gates');
  const gateChoice = !gateEl || gateEl.value === 'follow'
    ? null
    : Math.max(0, Math.min(5, Number(gateEl.value) || 0));
  const inheritGates = gateChoice === null && Array.isArray(def.gateFractions) && def.gateFractions.length > 0;
  state.difficulty = Math.max(1, Math.min(7, trackOption('opt-diff', 2) || 2));
  // AI 对手实力与赛道难度相互独立，自绘 / AI 生成 / 内置赛道都读同一档
  state.aiLevel = Math.max(1, Math.min(8, trackOption('opt-ai', save.settings.aiLevel || 4) || 4));
  // 7+ 极限档的额外加成：玩家在输入框里自己填百分比
  const boostEl = document.getElementById('opt-ai-boost');
  state.aiBoost = Math.max(0, Math.min(100,
    Math.round(Number(boostEl ? boostEl.value : save.settings.aiBoost) || 0)));
  if (save.settings.aiLevel !== state.aiLevel || save.settings.aiBoost !== state.aiBoost) {
    save.settings.aiLevel = state.aiLevel;
    save.settings.aiBoost = state.aiBoost;
    persist();
  }
  const styleOv = save.styleOverrides[stableTrackKey(def)];
  def = {
    ...def,
    ...(styleOv ? { style: styleOv } : {}),
    difficulty: state.difficulty,
    laps,
    gateFractions: inheritGates
      ? def.gateFractions.slice()
      : Array.from({ length: gateChoice || 0 }, (_, i) => (i + 1) / ((gateChoice || 0) + 1)),
  };

  buildTrack(def);
  resetRace();
}

function resetRace() {
  player.reset(track.startS - 14, -4.2);
  rival.reset(track.startS - 14, 4.2);
  ai.reset();
  track.resetGates();
  keys1.clear();
  keys2.clear();
  clearTouchInput();
  effects.reset();
  effects2.reset();

  state.phase = 'countdown';
  syncTouchControls(); // 阶段已切到倒计时，虚拟按键要立刻出现
  state.countdown = 3;
  state.lastCount = 3;
  state.time = 0;
  state.time2 = 0;
  state.raceStartMs = 0;
  state.pausedMs = 0;
  state.pauseAt = 0;
  physAcc = 0;
  state.lapsDone = 0;
  state.lapsDone2 = 0;
  state.gatesPassed = 0;
  state.lapStartTime = 0;
  state.lapStartTime2 = 0;
  // 最快圈以该赛道已保存的幽灵纪录为基线；本局刷新时再覆盖
  state.bestLap = ghostRecord ? ghostRecord.lapTime : null;
  state.newRecord = false;
  ghostRecorder.cancel();
  raceRecorder.cancel();
  if (ghostPlayer) ghostPlayer.hide();
  state.shake = 0;
  state.wrongWay = 0;
  state.finalRank = 1;
  state.playerBehind = false;
  if (nitroOverlayEl) nitroOverlayEl.classList.remove('active');
  if (nitroOverlay2El) nitroOverlay2El.classList.remove('active');
  nitroFovBlend.p1 = 0;
  nitroFovBlend.p2 = 0;
  cam3.fov = 62;
  cam3b.fov = 62;
  if (driftRewardEl) driftRewardEl.classList.remove('show');
  if (driftReward2El) driftReward2El.classList.remove('show');

  paused = false;
  camSnap = true;
  audio.startEngine();
  audio.updateNitro(false, 0);
  pauseEl.classList.add('hidden');
  resultEl.classList.add('hidden');
  splitHudEl.classList.toggle('hidden', !state.twoPlayer);
  hud2El.classList.toggle('hidden', !state.twoPlayer);
  setMinimapVisible(true);
  uiEl.classList.toggle('two', state.twoPlayer);
  hintEl.classList.toggle('two', state.twoPlayer);
  // 双人分屏：底部整条说明隐藏，改为 P1 / P2 各自画面右上角的操作面板
  hintEl.classList.toggle('hidden', state.twoPlayer);
  ctrlHint1El.classList.toggle('show', state.twoPlayer);
  ctrlHint2El.classList.toggle('show', state.twoPlayer);
  hintEl.innerHTML = '<kbd>W</kbd>加速 <kbd>S</kbd>刹车 <kbd>A</kbd><kbd>D</kbd>转向 <kbd>H</kbd>漂移 <kbd>J</kbd>刹车 <kbd>K</kbd>回赛道 <kbd>U</kbd>氮气(长按/点按)　·　<kbd>Enter</kbd>重开';
  clearLapSplits();
  Object.keys(hudCache).forEach((k) => delete hudCache[k]);
  updateHUD();
  showMsg('3', 900);
}

function endRace() {
  if (state.phase === 'finished') return;
  state.phase = 'finished';
  // 冲线即整场收尾：物理已停步，氮气标记不会自己复位，
  // 必须手动清掉，否则主循环每帧都会把氮气长音重新拉起来。
  if (player) { player.nitroActive = false; player.nitroBoosting = false; }
  if (rival) { rival.nitroActive = false; rival.nitroBoosting = false; }
  audio.stopAll();
  resStarsEl.textContent = '';
  resNoteEl.textContent = '';
  resChange.textContent = state.mode === 'campaign' ? '返回闯关' : '更换赛道';

  if (state.mode === 'campaign' && state.campaignTargets) {
    const tg = state.campaignTargets;
    const t = player.finishTime;
    const stars = t <= tg.three ? 3 : t <= tg.two ? 2 : t <= tg.one ? 1 : 0;
    const prevStars = save.campaign.stars[state.campaignLevel] || 0;
    const prevBest = save.campaign.best[state.campaignLevel] || 0;
    const firstClear = prevStars === 0 && stars > 0;
    const gained = stars * 150 + (firstClear ? 300 : 0) + Math.max(0, stars - prevStars) * 100;
    save.coins += gained;
    if (stars > prevStars) save.campaign.stars[state.campaignLevel] = stars;
    if (!prevBest || t < prevBest) save.campaign.best[state.campaignLevel] = t;
    if (stars >= 1) {
      save.campaign.unlocked = Math.min(30, Math.max(save.campaign.unlocked, state.campaignLevel + 2));
    }
    persist();
    updateCoins();

    resRankEl.textContent = `第 ${state.campaignLevel + 1} 关`;
    resSubEl.textContent = stars >= 1 ? 'LEVEL CLEAR' : 'LEVEL FAILED';
    resStarsEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    resNoteEl.textContent = `三星 ${fmt(tg.three)} · 二星 ${fmt(tg.two)} · 一星 ${fmt(tg.one)}　金币 +${gained}`;
    resL1.textContent = '完赛时间';
    resL2.textContent = '三星目标';
    resTimeEl.textContent = fmt(t);
    resBestEl.textContent = fmt(tg.three);
    showMsg(stars >= 1 ? `LEVEL ${state.campaignLevel + 1} CLEAR` : 'TRY AGAIN', 1600);
  } else if (state.twoPlayer) {
    const p1win = player.finishTime <= rival.finishTime;
    state.finalRank = p1win ? 1 : 2;
    save.coins = Math.max(0, save.coins + (p1win ? 300 : -150));
    persist();
    updateCoins();

    resRankEl.textContent = p1win ? 'P1 获胜' : 'P2 获胜';
    resSubEl.textContent = 'SPLIT SCREEN DUEL';
    resStarsEl.textContent = '';
    resNoteEl.textContent = p1win ? '胜者 +300 金币，败者 -150 金币' : '败者 -150 金币，胜者 +300 金币';
    resL1.textContent = 'P1 用时';
    resL2.textContent = 'P2 用时';
    resTimeEl.textContent = fmt(player.finishTime);
    resBestEl.textContent = fmt(rival.finishTime);
    showMsg(p1win ? 'P1 WIN' : 'P2 WIN', 1600);
  } else {
    state.finalRank = rival.finished && rival.finishTime <= player.finishTime ? 2 : 1;
    const gained = state.finalRank === 1 ? 80 : 40;
    save.coins += gained;
    persist();
    updateCoins();

    resRankEl.textContent = `第 ${state.finalRank} 名`;
    resSubEl.textContent = state.finalRank === 1 ? '冲线成功 · RACE WINNER' : '冲线成功 · RACE FINISHED';
    resStarsEl.textContent = '';
    resNoteEl.textContent = `金币 +${gained}${state.newRecord ? ' · 新纪录' : ''}`;
    resL1.textContent = '总用时';
    resL2.textContent = '最快圈';
    resTimeEl.textContent = fmt(player.finishTime);
    resBestEl.textContent = state.bestLap === null ? '--' : fmt(state.bestLap);
    showMsg('FINISH', 1400);
  }
  resultEl.classList.remove('hidden');
}

function finishPlayer() {
  const raced = raceRecorder.finish(state.time, player, state.time);
  trySaveRaceGhost(raced);
  player.finished = true;
  player.finishTime = state.time;
  // 该系统已冲线，物理不再推进：氮气标记必须当场清掉，否则会一直拖着长音
  player.nitroActive = false;
  player.nitroBoosting = false;
  if (!state.twoPlayer) endRace();
  else if (rival.finished) endRace();
  else toast('P1 已冲线，等待 P2…', 2400);
}

function checkProgress() {
  const P = track.lapDistance || track.length;
  const gates = track.gateFractions;
  // 非闭环只有 1 圈：即使 def.laps 残留为 2（切换赛道遗留），也按 1 圈判定，
  // 否则终点线在赛道尽头，traveled 永远到不了 2 倍里程，冲线会完全不触发。
  const laps = track.closed ? track.def.laps : 1;
  // 冲线必须在路面内完成：只靠 traveled 判定时，贴着外侧路缘甚至已冲到
  // 路基外的车也会被判为过线（视觉上就是"冲出赛道却完赛"）。
  const inLane = (car) => Math.abs(car.offset) <= track.halfWidth;
  // 非闭环赛道用"沿中心线的绝对里程 s"判定冲线：traveled 是逐帧累加并做防抖丢弃，
  // 撞墙/擦墙会丢掉部分增量，长赛道上累积误差可能吃掉终点前 12m 的缓冲，永远差一点。
  const openTrack = !track.closed;

  if (!player.finished) {
    while (
      state.gatesPassed < gates.length &&
      player.traveled >= state.lapsDone * P + P * gates[state.gatesPassed]
    ) {
      track.setGatePassed(state.gatesPassed, true);
      state.gatesPassed += 1;
      toast(`检查点 ${state.gatesPassed}/${gates.length}`, 1200);
    }

    const lapReached = openTrack
      ? player.s >= track.finishS - 0.5
      : player.traveled >= (state.lapsDone + 1) * P;
    if (lapReached && inLane(player)) {
      const lapTime = state.time - state.lapStartTime;
      const captured = ghostRecorder.finish(lapTime, player, state.time);
      state.lapsDone += 1;
      state.lapStartTime = state.time;
      if (state.bestLap === null || lapTime < state.bestLap) state.bestLap = lapTime;

      // 检查点全部通过的最佳圈才存为幽灵（调用时 gatesPassed 仍是本圈值）
      trySaveGhost(lapTime, captured);

      // 圈速只放在顶部时间条下方，避免大字号提示挡住相机正中心
      showLapSplit(1, state.lapsDone, lapTime);
      // 冲过终点线但还没跑完设定圈数时，明确提示剩余圈数，避免误以为已完赛
      if (state.lapsDone < laps) {
        toast(`第 ${state.lapsDone} 圈完成 · 还剩 ${laps - state.lapsDone} 圈`, 2000);
      }

      if (state.lapsDone >= laps) {
        finishPlayer();
      } else {
        state.gatesPassed = 0;
        track.resetGates();
        if (ghostRecordingWanted()) ghostRecorder.begin(state.time, player);
      }
    }
  }

  if (state.phase === 'racing' && !rival.finished && inLane(rival)) {
    // P2 的圈速提示（双人模式才有意义）
    if (state.twoPlayer) {
      while (rival.traveled >= (state.lapsDone2 + 1) * P) {
        state.lapsDone2 += 1;
        const lapTime2 = state.time2 - state.lapStartTime2;
        state.lapStartTime2 = state.time2;
        showLapSplit(2, state.lapsDone2, lapTime2);
      }
    }
    const rivalReached = openTrack
      ? rival.s >= track.finishS - 0.5
      : rival.traveled >= laps * P;
    if (rivalReached) {
      rival.finished = true;
      rival.finishTime = state.twoPlayer ? state.time2 : state.time;
      if (state.twoPlayer) {
        toast('P2 已冲线', 2000);
        if (player.finished) endRace();
      } else {
        toast('对手已冲线', 2000);
      }
    }
  }
}

/**
 * 保存最佳圈幽灵。仅自由练习、闭环赛道（内置 / AI 生成 / 自绘）、单人、检查点齐全时生效；
 * 多圈赛首圈起步多跑 14m，不作为纪录（1 圈赛除外）。
 */
function trySaveGhost(lapTime, captured) {
  if (!captured || !ghostKey || !track || !track.closed) return;
  if (state.mode !== 'free' || state.twoPlayer) return;
  if (!ghostEnabled()) return;
  const gateCount = track.gateFractions ? track.gateFractions.length : 0;
  if (gateCount > 0 && state.gatesPassed < gateCount) return;
  const firstLap = state.lapsDone === 1;
  if (firstLap && track.def.laps !== 1) return;
  if (ghostRecord && lapTime >= ghostRecord.lapTime) return;

  const rec = {
    lapTime: Math.round(lapTime * 100) / 100,
    createdAt: Date.now(),
    hz: captured.hz,
    carId: (player && player.spec && player.spec.id) || '',
    frames: captured.frames,
  };
  saveGhostRecord(ghostKey, rec);
  ghostRecord = rec;
  state.bestLap = rec.lapTime;
  state.newRecord = true;
  if (ghostPlayer) {
    ghostUseRace = false; // 换成单圈录帧后必须改用圈内时间回放
    ghostPlayer.setRecord(rec);
    ghostPlayer.setEnabled(true);
  }
  buildGuideLine(rec, player.driveMode); // 辅助箭头用单圈最快，避免整场多圈叠出两条线
  toast('新纪录！幽灵车已更新', 1800);
}

/** 保存整场最佳纪录（自由练习、单人、闭环赛道：内置 / AI 生成 / 自绘） */
function trySaveRaceGhost(raced) {
  if (!raced || !raceKey || !track || !track.closed) return;
  if (state.mode !== 'free' || state.twoPlayer) return;
  if (!ghostEnabled()) return;
  // GhostRecorder.finish 返回的用时字段名是 lapTime，这里就是整场用时
  const raceTime = raced.lapTime;
  if (!Number.isFinite(raceTime)) return;
  if (raceRecord && raceTime >= raceRecord.raceTime) return;
  const rec = {
    raceTime: Math.round(raceTime * 100) / 100,
    laps: track.def.laps,
    createdAt: Date.now(),
    hz: raced.hz,
    carId: (player && player.spec && player.spec.id) || '',
    frames: raced.frames,
  };
  saveRaceRecord(raceKey, rec);
  raceRecord = rec;
  buildGuideLine(ghostRecord || rec, player.driveMode);
  toast('新纪录！整场幽灵已更新', 1800);
}


/** 每帧推进幽灵回放：优先整场纪录（t 为起跑后绝对秒数），否则退回单圈纪录 */
function updateGhost() {
  if (!ghostPlayer) return;
  const on = ghostEnabled()
    && state.mode === 'free'
    && !state.twoPlayer
    && state.phase === 'racing'
    && !player.finished;
  const useRace = ghostUseRace && !!raceRecord;
  const t = useRace ? state.time : state.time - state.lapStartTime;
  ghostPlayer.setEnabled(on);
  ghostPlayer.update(t, on && (useRace || !!ghostRecord));
  const showGuide = on && save.settings.assistLine !== false;
  if (guideMesh) guideMesh.visible = showGuide;
}

// ---------------- 主循环 ----------------
const clock = new THREE.Clock();

// 物理固定步长 1/120s。之前是变步长 + 0.05 钳制：帧率一低物理就变慢，
// 同一套操作在 30fps 与 144fps 上手感/成绩都不一致。
const FIXED_DT = 1 / 120;
const MAX_SUBSTEPS = QP.maxSubsteps; // 低档少补几步：只影响追帧尖峰，不影响手感
let physAcc = 0;

function stepPhysics(dt, in1, in2) {
  if (state.phase === 'countdown') {
    state.countdown -= dt;
    const c = Math.ceil(state.countdown);
    if (c > 0 && c !== state.lastCount) {
      state.lastCount = c;
      showMsg(String(c), 900);
      audio.beep(520, 0.1);
    }
    if (state.countdown <= 0) {
      state.phase = 'racing';
      // 起跑瞬间开真实时钟，之后所有计时都基于它
      state.raceStartMs = performance.now();
      state.pausedMs = 0;
      state.pauseAt = 0;
      state.time = 0;
      state.time2 = 0;
      state.lapStartTime = 0;
      state.lapStartTime2 = 0;
      // 起跑即开始录制首圈（多圈赛首圈不作为纪录，但缓冲由本圈开始）
      if (ghostRecordingWanted()) {
        ghostRecorder.begin(state.time, player);
        raceRecorder.begin(0, player); // 整场录制：t 从起跑 0 秒算起
      }
      showMsg('GO!', 900);
      audio.beep(880, 0.25);
      // 完美起步：绿灯时按住油门 → 奖励氮气（键盘与触控同源）
      if (player && player.driveMode !== 'grip' && in1 && in1.throttle) {
        player.nitro = Math.min(100, player.nitro + 30);
        showMsg('完美起步！氮气 +30', 1100);
      }
      if (state.twoPlayer && rival && rival.driveMode !== 'grip' && in2 && in2.throttle) {
        rival.nitro = Math.min(100, rival.nitro + 30);
      }
    }
    return;
  }
  if (state.phase !== 'racing') return;

  if (!player.finished) player.update(dt, in1);
  if (state.twoPlayer) {
    if (!rival.finished) rival.update(dt, in2);
  } else if (!rival.finished) {
    const aiInput = ai.update(dt, rival, player, state.time);
    rival.update(dt, aiInput);
  }

  // 车车碰撞（复用 justHitWall 触发震动 / 音效 / 锁胎）
  if (player && rival && !player.finished && !rival.finished) {
    applyDraft(player, rival, dt);
    applyDraft(rival, player, dt);
    player.collideWith(rival);
  }
  checkProgress();

  if (player.justHitWall) {
    state.shake = 1;
    audio.thud();
  }
  if (state.twoPlayer && rival.justHitWall) {
    state.shake = Math.max(state.shake, 1);
    audio.thud();
  }
  if (player.justLocked) {
    toast('打滑锁胎！', 1400);
  }
  if (player.rewardPending) showDriftReward(driftRewardEl, player.rewardPending.text);
  if (state.twoPlayer && rival.rewardPending) showDriftReward(driftReward2El, rival.rewardPending.text);

  // 近距离超车积攒氮气
  if (rival && !player.finished && !rival.finished) {
    const dx = player.x - rival.x;
    const dz = player.z - rival.z;
    if (Math.hypot(dx, dz) < 9.5) {
      if (player.driveMode !== 'grip' && state.playerBehind && player.traveled > rival.traveled + 0.6) {
        player.nitro = Math.min(100, player.nitro + 15);
        showMsg('近距离超车！氮气 +15', 1100);
        state.playerBehind = false;
      }
    }
    state.playerBehind = rival.traveled > player.traveled + 1;
  }

  // 逆行：改看"里程是否在减少"，倒车逆行同样能识别（原来只看 speed>3，倒车永远不报警）
  if (Math.abs(player.speed) > 1.5 && player.deltaTraveled < -0.005) state.wrongWay += dt;
  else state.wrongWay = Math.max(0, state.wrongWay - dt * 2);
}

function update(realDt) {
  syncTouchControls();
  if (paused || UI_PHASES.includes(state.phase)) return;

  // 比赛时钟每帧按真实时间重算；子步内共用同一个值（同一帧内不会来回跳）
  if (state.phase === 'racing') {
    if (!player.finished) state.time = raceClock();
    if (state.twoPlayer && rival && !rival.finished) state.time2 = raceClock();
  }

  // 输入每帧采样一次，子步内复用
  const in1 = inputFrom(keys1, touchKeys, player ? player.nitro : 0);
  const in2 = state.twoPlayer ? inputFrom(keys2) : null;

  physAcc += realDt;
  let steps = 0;
  while (physAcc >= FIXED_DT && steps < MAX_SUBSTEPS) {
    stepPhysics(FIXED_DT, in1, in2);
    physAcc -= FIXED_DT;
    steps += 1;
    if (state.phase !== 'racing' && state.phase !== 'countdown') break;
  }
  if (steps >= MAX_SUBSTEPS) physAcc = 0;

  // 幽灵：采样本帧位置（20Hz 节流在录制器内部），再按当前圈时间推进回放
  if (state.phase === 'racing' && !player.finished) {
    ghostRecorder.sample(state.time, player);
    raceRecorder.sample(state.time, player);
  }
  updateGhost();

  effects.update(realDt, player);
  if (state.twoPlayer) effects2.update(realDt, rival);

  if (state.phase === 'countdown' || state.phase === 'racing') {
    followCamera3D(cam3, cam3State.p1, player, realDt, camSnap);
    if (state.twoPlayer) followCamera3D(cam3b, cam3State.p2, rival, realDt, camSnap);
    camSnap = false;
  }

  state.shake = Math.max(0, state.shake - realDt * 4.5);
  const shake = state.shake * state.shake;
  // 相机震动（撞墙 / 撞车）
  if (shake > 0.001) {
    const s = shake * 0.9;
    cam3.position.x += (Math.random() - 0.5) * s;
    cam3.position.y += (Math.random() - 0.5) * s;
    cam3.position.z += (Math.random() - 0.5) * s;
    if (state.twoPlayer) {
      cam3b.position.x += (Math.random() - 0.5) * s;
      cam3b.position.y += (Math.random() - 0.5) * s;
      cam3b.position.z += (Math.random() - 0.5) * s;
    }
  }
  // 喷焰、FOV 与屏幕层均只读取现有氮气/加速状态，不参与物理判定。
  // 只有起跑与比赛中才允许发声与亮屏：冲线后物理停步，氮气标记不会再被复位，
  // 不加 phase 判定的话速度线、FOV 与氮气长音会一直留在画面上。
  const liveRace = state.phase === 'racing' || state.phase === 'countdown';
  updateNitroFlames(player, realDt);
  updateNitroFlames(rival, realDt);
  const p1Nitro = liveRace && !!(player && !player.finished && player.nitroActive && player.nitroBoosting);
  const p2Nitro = liveRace && !!(state.twoPlayer && rival && !rival.finished && rival.nitroActive && rival.nitroBoosting);
  updateNitroFov(cam3, 'p1', p1Nitro, realDt);
  updateNitroFov(cam3b, 'p2', p2Nitro, realDt);

  // 双人各自驱动半屏速度线；普通加速不触发屏幕层。
  if (nitroOverlayEl) nitroOverlayEl.classList.toggle('active', POST_FX_ENABLED && p1Nitro);
  if (nitroOverlay2El) nitroOverlay2El.classList.toggle('active', POST_FX_ENABLED && p2Nitro);
  if (player) {
    const ratio = Math.min(1, Math.abs(player.groundSpeed ?? player.speed) / player.spec.maxSpeed);
    audio.updateNitro(p1Nitro, ratio);
    audio.updateEngine(
      player.groundSpeed ?? player.speed,
      player.spec.maxSpeed,
      state.phase === 'racing' && !player.finished
    );
  }
  updateSunShadow();
  drawMinimap();
  updateHUD();
}

// 渲染尺寸 / FOV 追踪：仅在真的变化时重算投影矩阵（原版每帧无条件算）
const renderMemo = { w: 0, h: 0, split: false, fovA: -1, fovB: -1 };
// 缓存完整一帧的场景统计，避免 HUD 读到 composer 最后一个全屏 pass 的数据。
let frameCalls = 0, frameTris = 0;
let rafId = 0;

function drawFrame() {
  renderer.info.reset();
  const w = window.innerWidth;
  const h = window.innerHeight;
  const split = state.twoPlayer && (state.phase === 'countdown' || state.phase === 'racing' || state.phase === 'finished');
  const aspect = split ? w / (h / 2) : w / h;

  if (renderMemo.w !== w || renderMemo.h !== h || renderMemo.split !== split) {
    renderMemo.w = w;
    renderMemo.h = h;
    renderMemo.split = split;
    cam3.aspect = aspect;
    cam3b.aspect = aspect;
    cam3.updateProjectionMatrix();
    cam3b.updateProjectionMatrix();
    renderMemo.fovA = cam3.fov;
    renderMemo.fovB = cam3b.fov;
  } else {
    // 氮气拉伸会改 FOV，只有真变了才重算
    if (Math.abs(cam3.fov - renderMemo.fovA) > 0.02) {
      cam3.updateProjectionMatrix();
      renderMemo.fovA = cam3.fov;
    }
    if (state.twoPlayer && Math.abs(cam3b.fov - renderMemo.fovB) > 0.02) {
      cam3b.updateProjectionMatrix();
      renderMemo.fovB = cam3b.fov;
    }
  }

  const p1Cam = cam3;
  const p2Cam = cam3b;

  // 天穹/云层跟着相机走，并推进风摆时间
  if (track) track.updateSky(p1Cam, clock.elapsedTime);

  if (split) {
    renderer.setScissorTest(true);
    renderer.setViewport(0, h / 2, w, h / 2);
    renderer.setScissor(0, h / 2, w, h / 2);
    renderer.render(scene, p1Cam);
    renderer.setViewport(0, 0, w, h / 2);
    renderer.setScissor(0, 0, w, h / 2);
    renderer.render(scene, p2Cam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    // 直出分屏保留两个视角的累计统计，不做扣减。
    frameCalls = renderer.info.render.calls;
    frameTris = renderer.info.render.triangles;
  } else {
    renderer.setViewport(0, 0, w, h);
    // 只有单人 3D 走 composer；分屏保持原 scissor 路径，避免全屏 pass 覆盖上下画面。
    if (composer) {
      composer.render();
      // 扣除 OutputPass 的一个全屏四边形，保留场景本身的统计。
      frameCalls = renderer.info.render.calls - 1;
      frameTris = renderer.info.render.triangles - 2;
    } else {
      renderer.render(scene, p1Cam);
      frameCalls = renderer.info.render.calls;
      frameTris = renderer.info.render.triangles;
    }
  }
}

// ---------------- 运行时面板（本地统计，0 积分消耗） ----------------
// 每 0.25s 刷新一次，避免每帧写 DOM 引起的样式重算。
const perfStat = { acc: 0, frames: 0 };
function updatePerfPanel(dt) {
  perfStat.acc += dt;
  perfStat.frames += 1;
  if (perfStat.acc < 0.25) return;
  const fps = perfStat.frames / perfStat.acc;
  const ms = (perfStat.acc / perfStat.frames) * 1000;
  perfStat.acc = 0;
  perfStat.frames = 0;
  const info = renderer.info;
  perfFpsEl.textContent = fps.toFixed(0);
  perfRowFpsEl.classList.toggle('warn', fps < 45);
  perfFtimeEl.textContent = ms.toFixed(1) + ' ms';
  perfCallsEl.textContent = String(frameCalls);
  perfTrisEl.textContent = frameTris.toLocaleString();
  perfResEl.textContent = info.memory.geometries + 'G · ' + info.memory.textures + 'T';
  if (player) {
    const util = player.tireUtil || 0;
    perfUtilEl.textContent = util.toFixed(2);
    perfRowUtilEl.classList.toggle('warn', util > 1);
    perfSlipEl.textContent = (player.slipDeg || 0).toFixed(0) + '°';
    perfGripEl.textContent = (player.gripNow || 0).toFixed(1);
    perfTireEl.textContent = player.tireState || '--';
  }
}

function tick() {
  rafId = requestAnimationFrame(tick);
  const realDt = Math.min(clock.getDelta(), 0.25);
  update(realDt);
  updatePerfPanel(realDt);
  adaptResolution(realDt);
  // 车库/商店/暂停等面板已整屏遮住画面，此时不必重绘 3D（省整帧 GPU）
  if (UI_PHASES.includes(state.phase) || paused) return;
  scheduleShadowUpdate(realDt);
  drawFrame();
}

// 切到后台：停掉渲染循环并自动暂停，避免回来时计时凭空多出几十秒
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (state.phase === 'racing' && !paused) togglePause();
    audio.stopAll();
  } else if (!rafId) {
    clock.getDelta();
    tick();
  }
});

function restart() {
  resetRace();
}

// F9 开关运行时面板
window.addEventListener('keydown', (e) => {
  if (e.code !== 'F9') return;
  e.preventDefault();
  perfPanelEl.classList.toggle('hidden');
});

// ---------------- 按钮 ----------------
function setMode(two) {
  // 手机只有一层触控按键，双人分屏没有第二个输入源，强制单人
  if (TOUCH_UI) two = false;
  state.twoPlayer = two;
  mode1p.classList.toggle('active', !two);
  mode2p.classList.toggle('active', two);
  modeNote.innerHTML = TOUCH_UI
    ? '触控：左侧 <b>◀ ▶</b> 转向，右侧 <b>油门 / 刹车 / 手刹 / 氮气</b>，支持多指同时按（手刹与方向间隔 ≤0.7 秒可起漂）'
    : two
      ? 'P1：<b>W/S/A/D</b> + <b>H</b> 漂移 / <b>J</b> 刹车 / <b>K</b> 重置 / <b>U</b> 氮气（长按持续 / 点按短喷）<br>P2：<b>方向键</b> + <b>1 / 小键盘1</b> 漂移 / <b>2 / 小键盘2</b> 刹车 / <b>3 / 小键盘3</b> 重置 / <b>0 / 小键盘0</b> 氮气（长按持续 / 点按短喷）'
      : 'P1：<b>W/S/A/D</b>（方向键也可）+ <b>H</b> 漂移 / <b>J</b> 刹车 / <b>K</b> 重置 / <b>U</b> 氮气（长按持续 / 点按短喷）';
  garageSoloEl.classList.toggle('hidden', two);
  garageDuoEl.classList.toggle('hidden', !two);
  carListEl.classList.toggle('hidden', two);
  carListDuoEl.classList.toggle('hidden', !two);
  renderDuo();
}

mode1p.addEventListener('click', () => setMode(false));
mode2p.addEventListener('click', () => setMode(true));
// 触屏设备上没有第二个输入层，隐藏双人模式入口，避免选了却无法操控
if (TOUCH_UI && mode2p) mode2p.style.display = 'none';
duoCardEls.forEach((el, slot) => {
  el.addEventListener('click', () => {
    state.activeSlot = slot;
    renderDuo();
  });
});
document.getElementById('car-confirm-duo').addEventListener('click', confirmCar);
document.getElementById('car-confirm').addEventListener('click', confirmCar);
document.getElementById('track-back').addEventListener('click', showGarage);
document.getElementById('gen-back').addEventListener('click', showTrackSelect);
document.getElementById('gen-reroll').addEventListener('click', (ev) => {
  const btn = ev.currentTarget;
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    genCache = genTracksList();
    renderGenerated(genCache);
  } finally {
    btn.disabled = false;
  }
});
// 新增控件可能因浏览器缓存旧页面而缺失，统一做存在性保护
function on(id, evt, fn) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(evt, fn);
}

on('opt-diff', 'change', () => {
  // 难度写进存档：否则刷新页面又回到「普通」，玩家会以为选择没生效
  save.settings.difficulty = Math.max(1, Math.min(7, Number(document.getElementById('opt-diff').value) || 2));
  persist();
  if (state.phase === 'select') buildTrackList();
  else if (state.phase === 'generated') {
    // 之前这里有 genCache 未定义/未初始化的分支，改难度会直接崩；统一在此重建
    genCache = genTracksList();
    renderGenerated(genCache);
  } else if (state.phase === 'mymaps') {
    renderMyTracks();
  }
});
/** 只有 7+ 极限档才显示「额外加成」输入框 */
function syncAiBoostRows() {
  const optAi = document.getElementById('opt-ai');
  const row = document.getElementById('opt-ai-boost-row');
  if (optAi && row) row.classList.toggle('hidden', optAi.value !== '8');
  const edAi = document.getElementById('ed-ai');
  const edRow = document.getElementById('ed-ai-boost-row');
  if (edAi && edRow) edRow.classList.toggle('hidden', edAi.value !== '8');
}

on('opt-ai', 'change', () => {
  // AI 对手实力独立存档，自绘 / AI 生成 / 内置赛道通用；8 为 7+ 极限档
  save.settings.aiLevel = Math.max(1, Math.min(8, Number(document.getElementById('opt-ai').value) || 4));
  syncAiBoostRows();
  persist();
});
on('opt-ai-boost', 'change', () => {
  // 玩家自填的额外加成：按百分比提升 AI 车辆性能
  const el = document.getElementById('opt-ai-boost');
  const v = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
  el.value = String(v);
  save.settings.aiBoost = v;
  persist();
});
on('mymap-back', 'click', showTrackSelect);
document.querySelectorAll('.mymap-filter').forEach((btn) => {
  btn.addEventListener('click', () => {
    myMapFilter = btn.dataset.filter || 'all';
    document.querySelectorAll('.mymap-filter').forEach((b) => b.classList.toggle('active', b === btn));
    renderMyTracks();
  });
});
on('opt-laps', 'change', () => {
  if (state.phase === 'select') buildTrackList();
});
document.getElementById('editor-startpick').addEventListener('click', () => editor.requestStartPick());
document.getElementById('editor-clear').addEventListener('click', () => editor.clear());
document.getElementById('editor-cancel').addEventListener('click', showTrackSelect);
document.getElementById('editor-done').addEventListener('click', finishEditor);
['ed-closed', 'ed-laps', 'ed-gates'].forEach((id) => {
  on(id, 'change', syncEditorOpts);
});
on('ed-ai', 'change', () => {
  // 绘制界面选的 AI 实力同步回选赛道页与存档，开赛时 chooseTrack 读同一份
  const v = Math.max(1, Math.min(8, Number(document.getElementById('ed-ai').value) || 4));
  save.settings.aiLevel = v;
  const optAi = document.getElementById('opt-ai');
  if (optAi) optAi.value = String(v);
  syncAiBoostRows();
  persist();
});
on('ed-ai-boost', 'change', () => {
  const ed = document.getElementById('ed-ai-boost');
  const v = Math.max(0, Math.min(100, Math.round(Number(ed.value) || 0)));
  ed.value = String(v);
  save.settings.aiBoost = v;
  const opt = document.getElementById('opt-ai-boost');
  if (opt) opt.value = String(v);
  persist();
});
resBtn.addEventListener('click', restart);
resChange.addEventListener('click', () => {
  if (state.mode === 'campaign') {
    resultEl.classList.add('hidden');
    state.phase = 'campaign';
    campaignEl.classList.remove('hidden');
    renderCampaign();
  } else {
    showTrackSelect();
  }
});

// 大厅入口
document.getElementById('btn-campaign').addEventListener('click', openCampaign);
document.getElementById('btn-shop').addEventListener('click', openShop);
document.getElementById('btn-settings').addEventListener('click', openSettings);

// 设置
document.getElementById('settings-close').addEventListener('click', closeSettings);
document.getElementById('settings-reset').addEventListener('click', () => {
  save.settings.keybinds = JSON.parse(JSON.stringify(DEFAULT_BINDS));
  rebuildKeys();
  persist();
  renderKeys();
});
document.getElementById('set-volume').addEventListener('input', (e) => {
  save.settings.volume = Number(e.target.value) / 100;
  document.getElementById('set-volume-val').textContent = e.target.value + '%';
  audio.setVolume(save.settings.volume);
  persist();
});
document.getElementById('set-gen').addEventListener('input', (e) => {
  save.settings.genCount = Number(e.target.value);
  document.getElementById('set-gen-val').textContent = e.target.value;
  persist();
});
// 画质四档：切档立即生效的部分（像素预算、阴影贴图尺寸、车身投影）当场应用；
// 抗锯齿与阴影滤波方式在创建渲染器时就定了，刷新后才换，避免切档瞬间整屏闪动。
function syncQualityUI() {
  const pref = save.settings.quality || 'auto';
  const box = document.getElementById('set-quality');
  if (!box) return;
  box.querySelectorAll('button[data-quality]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quality === pref);
  });
  const val = document.getElementById('set-quality-val');
  if (val) val.textContent = QP.label + (pref === 'auto' ? '·自动' : '');
}
function setQualityPref(pref) {
  save.settings.quality = pref;
  QTIER = resolveTier(pref, QUALITY_AUTO);
  QP = tierProfile(QTIER);
  globalThis.__RACE_QUALITY = QP;
  // 切档时同步车模预算：显存占用的大头在贴图上，只调渲染参数压不住
  const budget = modelBudget(QTIER);
  setModelLimit(budget.limit);
  setTextureCap(budget.textureCap);
  globalThis.__RACE_MODEL_BUDGET = budget;
  // 用户主动选了非最低档，说明他确认机器扛得住：清掉"上次崩溃"的记录
  if (pref && pref !== 'auto' && pref !== 'low') clearGpuLost();
  sun.shadow.mapSize.set(QP.shadowMap, QP.shadowMap);
  // 贴图尺寸变化后必须释放旧 shadow map，three 才会按新尺寸重建
  if (sun.shadow.map) {
    sun.shadow.map.dispose();
    sun.shadow.map = null;
  }
  shadowHalf = QP.shadowHalf;
  const cam = sun.shadow.camera;
  cam.left = -shadowHalf;
  cam.right = shadowHalf;
  cam.top = shadowHalf;
  cam.bottom = -shadowHalf;
  cam.updateProjectionMatrix();
  renderScale = 1;
  ADAPT.slow = 0;
  ADAPT.fast = 0;
  ADAPT.cooldown = 0;
  ADAPT.level = 0;
  // 切档释放旧贴图后，下一可见帧必须立即重建，不等 30Hz 周期。
  shadowUpdateTimer = SHADOW_UPDATE_INTERVAL;
  renderer.shadowMap.needsUpdate = true;
  applyViewport();
  applyCarShadows();
  persist();
  syncQualityUI();
}
const qualityBox = document.getElementById('set-quality');
if (qualityBox) {
  qualityBox.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-quality]');
    if (!btn) return;
    setQualityPref(btn.dataset.quality);
  });
}
syncQualityUI();
document.getElementById('set-ghost').addEventListener('change', (e) => {
  save.settings.ghost = e.target.checked;
  persist();
  if (ghostPlayer) ghostPlayer.setEnabled(save.settings.ghost);
});
document.getElementById('set-line').addEventListener('change', (e) => {
  save.settings.assistLine = e.target.checked;
  persist();
  if (guideMesh) guideMesh.visible = e.target.checked;
});

// ---------------- 存档导出 / 导入 ----------------
// 导出内容 = 当前主档（与 race_save 同结构）→ JSON → base64；
// 同时复制到剪贴板、填进文本框，并下载一份 .json，三种方式任选。
function savePayload() {
  return {
    version: SAVE_VERSION,
    coins: save.coins,
    ownedCars: save.ownedCars,
    ownedItems: save.ownedItems,
    campaign: save.campaign,
    settings: save.settings,
    myTracks: save.myTracks,
  };
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64Utf8(b64) {
  const bin = atob(String(b64).trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function fallbackCopy(el) {
  try {
    if (!el) return false;
    el.focus();
    el.select();
    return document.execCommand('copy');
  } catch (e) {
    return false;
  }
}

function exportSave() {
  const payload = toBase64Utf8(JSON.stringify(savePayload()));
  const codeEl = document.getElementById('save-code');
  if (codeEl) codeEl.value = payload;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const text = JSON.stringify({ type: 'race-save', version: SAVE_VERSION, exportedAt: Date.now(), payload }, null, 2);
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `race-save-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (e) { /* 下载失败时仍可从文本框复制 */ }
  const done = (ok) => toast(ok
    ? '存档已复制到剪贴板，并已下载 .json'
    : '存档已下载 .json；剪贴板不可用，请从文本框手动复制', 3200);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(payload).then(() => done(true)).catch(() => done(fallbackCopy(codeEl)));
  } else {
    done(fallbackCopy(codeEl));
  }
}

/** 解析文本框内容：支持纯 base64、导出的 .json 包装、或直接粘贴的原始 JSON */
function parseSaveCode(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (t[0] === '{') {
    const obj = JSON.parse(t);
    if (obj && typeof obj.payload === 'string') return JSON.parse(fromBase64Utf8(obj.payload));
    return obj;
  }
  return JSON.parse(fromBase64Utf8(t));
}

/** 导入并校验；只有全部校验通过才覆盖内存与磁盘，失败不破坏现有存档 */
function importSaveFromText(text) {
  let data;
  try {
    data = parseSaveCode(text);
  } catch (e) {
    toast('导入失败：存档字符串无法解析', 2600);
    return false;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    toast('导入失败：存档格式不正确', 2600);
    return false;
  }
  const v = Number(data.version);
  if (!Number.isFinite(v)) {
    toast('导入失败：缺少版本号', 2600);
    return false;
  }
  if (v > SAVE_VERSION) {
    toast('导入失败：存档来自更新版本的游戏', 2600);
    return false;
  }
  const merged = migrateSave({ ...data });
  const coins = Number(merged.coins);
  if (!Number.isFinite(coins) || coins < 0) {
    toast('导入失败：金币字段不正确', 2600);
    return false;
  }
  if (!Array.isArray(merged.ownedCars) || !Array.isArray(merged.ownedItems)) {
    toast('导入失败：车辆/套件字段不是数组', 2600);
    return false;
  }

  // 过滤当前版本已不存在的 id，并告知用户丢了哪些
  const carIds = new Set(CARS.map((c) => c.id));
  const itemIds = new Set(SHOP_ITEMS.map((it) => it.id));
  const dropped = [];
  const cars = merged.ownedCars.filter((id) => {
    if (carIds.has(id)) return true;
    dropped.push(String(id));
    return false;
  });
  const items = merged.ownedItems.filter((id) => {
    if (itemIds.has(id)) return true;
    dropped.push(String(id));
    return false;
  });

  const camp = (merged.campaign && typeof merged.campaign === 'object' && !Array.isArray(merged.campaign))
    ? merged.campaign : {};
  const tracks = Array.isArray(merged.myTracks)
    ? merged.myTracks.filter((t) => t && typeof t === 'object' && typeof t.key === 'string')
    : [];

  save.coins = Math.round(coins);
  save.ownedCars = cars;
  save.ownedItems = items;
  save.campaign = {
    stars: (camp.stars && typeof camp.stars === 'object' && !Array.isArray(camp.stars)) ? camp.stars : {},
    best: (camp.best && typeof camp.best === 'object' && !Array.isArray(camp.best)) ? camp.best : {},
    unlocked: Math.max(1, Math.min(30, Math.round(Number(camp.unlocked) || 1))),
  };
  save.settings = (merged.settings && typeof merged.settings === 'object' && !Array.isArray(merged.settings))
    ? { ...DEFAULT_SETTINGS, ...merged.settings }
    : { ...DEFAULT_SETTINGS };
  save.myTracks = tracks;
  normalizeSettings();
  normalizeKeybinds();
  persist();
  updateCoins();
  if (state.phase === 'shop') renderShop();
  else if (state.phase === 'settings') renderKeys();
  toast(dropped.length
    ? `导入完成；已丢弃 ${dropped.length} 项不存在的数据：${dropped.slice(0, 5).join('、')}${dropped.length > 5 ? '…' : ''}`
    : '存档导入成功', dropped.length ? 4200 : 2400);
  return true;
}

document.getElementById('save-export').addEventListener('click', exportSave);
document.getElementById('save-import').addEventListener('click', () => {
  const codeEl = document.getElementById('save-code');
  const text = codeEl ? codeEl.value.trim() : '';
  if (text) {
    importSaveFromText(text);
    return;
  }
  const fileEl = document.getElementById('save-import-file');
  if (fileEl) fileEl.click();
});
document.getElementById('save-import-file').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = ''; // 允许重复选择同一个文件
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => importSaveFromText(String(reader.result || ''));
  reader.onerror = () => toast('导入失败：无法读取文件', 2600);
  reader.readAsText(file);
});

// ---------------- HUD 布局编辑 ----------------
// 精简版：暂停 → 设置 → HUD 布局编辑，直接拖动组件，位置按视口百分比保存。
const HUD_EDIT_TARGETS = [
  '#hud1 .brand', '#hud1 .stats', '#hud1 .speedo', '#hud1 .nitro', '#hud1 .drift-dial', '#minimap-1',
  '#hud2 .brand', '#hud2 .stats', '#hud2 .speedo', '#hud2 .nitro', '#hud2 .drift-dial', '#minimap-2',
];
let hudEditOn = false;
let hudDrag = null;

function hudLayoutData() {
  const raw = store.get('hudLayout', {}) || {};
  // 新格式以选择器为键：组件顺序调整后布局不会错位。
  // 老格式按数组下标保存，这里读到后顺手迁移一次。
  const out = {};
  let hasLegacy = false;
  HUD_EDIT_TARGETS.forEach((sel, i) => {
    if (Array.isArray(raw[sel])) {
      out[sel] = raw[sel];
    } else if (Array.isArray(raw[i])) {
      out[sel] = raw[i];
      hasLegacy = true;
    }
  });
  if (hasLegacy) store.set('hudLayout', out);
  return out;
}

function applyHudLayout() {
  HUD_EDIT_TARGETS.forEach((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const e = hudEntry(sel);
    el.style.transform = hudTransform(e[0], e[1], e[2]);
  });
}

/** 单条布局：[水平 vw, 垂直 vh, 缩放]；老数据只有前两项时缩放默认 1 */
function hudEntry(sel) {
  const p = hudLayoutData()[sel];
  if (!Array.isArray(p)) return [0, 0, 1];
  return [p[0] || 0, p[1] || 0, Number.isFinite(p[2]) ? p[2] : 1];
}

function hudTransform(x, y, s) {
  return `translate(${x}vw, ${y}vh) scale(${s})`;
}

let hudSelected = -1;
// 进入编辑时的布局快照，供“撤销”恢复到本次编辑前
let hudEditBackup = null;

function hudScaleLabel() {
  const el = document.getElementById('hud-edit-scale');
  if (!el) return;
  el.textContent = hudSelected >= 0
    ? Math.round(hudEntry(HUD_EDIT_TARGETS[hudSelected])[2] * 100) + '%'
    : '—';
}

/** 选中一个 HUD 组件：高亮描边 + 更新缩放读数 */
function selectHudTarget(i) {
  hudSelected = i;
  HUD_EDIT_TARGETS.forEach((sel, idx) => {
    const el = document.querySelector(sel);
    if (el) el.classList.toggle('hud-edit-sel', idx === i);
  });
  hudScaleLabel();
}

function adjustHudScale(delta) {
  if (hudSelected < 0) {
    toast('先点选一个 HUD 组件', 1200);
    return;
  }
  const sel = HUD_EDIT_TARGETS[hudSelected];
  const e = hudEntry(sel);
  const s = Math.max(0.5, Math.min(2, Math.round((e[2] + delta) * 10) / 10));
  const lay = hudLayoutData();
  lay[sel] = [e[0], e[1], s];
  store.set('hudLayout', lay);
  const el = document.querySelector(sel);
  if (el) el.style.transform = hudTransform(e[0], e[1], s);
  hudScaleLabel();
}

function onHudDragStart(e) {
  if (!hudEditOn) return;
  const el = e.currentTarget;
  const i = Number(el.dataset.hudDrag);
  selectHudTarget(i);
  const sel = HUD_EDIT_TARGETS[i];
  // 初始坐标必须取当前存档值：只点击不拖动时，松开会把坐标原样写回
  const base = hudEntry(sel);
  // 记录拖动前的实际矩形，用于边界限制
  const rect = el.getBoundingClientRect();
  hudDrag = { el, sel, base, rect, sx: e.clientX, sy: e.clientY, x: base[0], y: base[1] };
  el.setPointerCapture?.(e.pointerId);
  el.addEventListener('pointermove', onHudDragMove);
  el.addEventListener('pointerup', onHudDragEnd);
  el.addEventListener('pointercancel', onHudDragEnd);
  e.preventDefault();
  e.stopPropagation();
}

function onHudDragMove(e) {
  if (!hudDrag) return;
  // 边界限制：组件整体留在视口内（留 6px 余量），避免拖出屏幕后找不回来
  const margin = 6;
  const r = hudDrag.rect;
  let dx = e.clientX - hudDrag.sx;
  let dy = e.clientY - hudDrag.sy;
  dx = Math.max(Math.min(dx, window.innerWidth - margin - r.right), margin - r.left);
  dy = Math.max(Math.min(dy, window.innerHeight - margin - r.bottom), margin - r.top);
  hudDrag.x = hudDrag.base[0] + dx / window.innerWidth * 100;
  hudDrag.y = hudDrag.base[1] + dy / window.innerHeight * 100;
  hudDrag.el.style.transform = hudTransform(hudDrag.x, hudDrag.y, hudDrag.base[2]);
}

function onHudDragEnd() {
  if (!hudDrag) return;
  const { el, sel, x, y, base } = hudDrag;
  const lay = hudLayoutData();
  lay[sel] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10, base[2]];
  store.set('hudLayout', lay);
  el.removeEventListener('pointermove', onHudDragMove);
  el.removeEventListener('pointerup', onHudDragEnd);
  el.removeEventListener('pointercancel', onHudDragEnd);
  hudDrag = null;
}

function startHudEdit() {
  if (hudEditOn) return;
  hudEditOn = true;
  // 暂停遮罩会挡住 HUD，编辑期间先收起，退出再恢复
  const pauseEl = document.getElementById('pause');
  if (pauseEl && !pauseEl.classList.contains('hidden')) {
    pauseEl.dataset.hudReopen = '1';
    pauseEl.classList.add('hidden');
  }
  document.body.classList.add('hud-editing', 'hud-preview-on');
  document.getElementById('hud-edit-bar').classList.remove('hidden');
  hudEditBackup = JSON.stringify(hudLayoutData());
  selectHudTarget(-1);
  HUD_EDIT_TARGETS.forEach((sel, i) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.dataset.hudDrag = String(i);
    el.addEventListener('pointerdown', onHudDragStart);
  });
}

function stopHudEdit() {
  if (!hudEditOn) return;
  hudEditOn = false;
  hudDrag = null;
  document.body.classList.remove('hud-editing', 'hud-preview-on');
  document.getElementById('hud-edit-bar').classList.add('hidden');
  HUD_EDIT_TARGETS.forEach((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.removeEventListener('pointerdown', onHudDragStart);
    el.classList.remove('hud-edit-sel');
  });
  hudEditBackup = null;
  const pauseEl = document.getElementById('pause');
  if (pauseEl && pauseEl.dataset.hudReopen === '1') {
    delete pauseEl.dataset.hudReopen;
    pauseEl.classList.remove('hidden');
  }
}

document.getElementById('settings-hud').addEventListener('click', () => {
  closeSettings();
  startHudEdit();
});
document.getElementById('hud-edit-cancel').addEventListener('click', () => {
  // 撤销本次编辑期间的所有改动，恢复到进入编辑前的布局
  if (hudEditBackup !== null) {
    store.set('hudLayout', JSON.parse(hudEditBackup));
    applyHudLayout();
  }
  stopHudEdit();
  toast('已撤销本次调整', 1200);
});
document.getElementById('hud-edit-reset').addEventListener('click', () => {
  store.set('hudLayout', {});
  applyHudLayout();
  hudScaleLabel();
  toast('HUD 布局已重置', 1200);
});
document.getElementById('hud-edit-exit').addEventListener('click', stopHudEdit);
document.getElementById('hud-edit-small').addEventListener('click', () => adjustHudScale(-0.1));
document.getElementById('hud-edit-big').addEventListener('click', () => adjustHudScale(0.1));
applyHudLayout();

// ---------------- 触控按键布局编辑 ----------------
// 设置 → 自定义按键布局：进入模拟比赛画面，拖动按键改位置，点选后 ± 改大小。
const TOUCH_EDIT_TARGETS = [
  ['steer', '#touch-controls .touch-steer'],
  ['gas', '#touch-controls .touch-gas'],
  ['brake', '#touch-controls .touch-brake'],
  ['hand', '#touch-controls .touch-hand'],
  ['nitro', '#touch-controls .touch-nitro'],
  ['reset', '#touch-controls .touch-reset'],
];
let touchEditSel = '';
let touchDrag = null;

function touchLayoutData() {
  const lay = store.get('touchLayout', {});
  return lay && typeof lay === 'object' && !Array.isArray(lay) ? lay : {};
}

/** 单条布局：[水平偏移 vw, 垂直偏移 vh, 缩放] */
function touchEntry(key) {
  const p = touchLayoutData()[key];
  if (!Array.isArray(p)) return [0, 0, 1];
  return [Number(p[0]) || 0, Number(p[1]) || 0, Number.isFinite(p[2]) ? p[2] : 1];
}

function touchTransform(key) {
  const e = touchEntry(key);
  return `translate(${e[0]}vw, ${e[1]}vh) scale(${e[2]})`;
}

function applyTouchLayout() {
  TOUCH_EDIT_TARGETS.forEach(([key, sel]) => {
    const el = document.querySelector(sel);
    if (!el) return;
    if (key === 'steer') el.style.transform = touchTransform(key);
    else el.style.setProperty('--btn-tf', touchTransform(key));
  });
}

function touchScaleLabel() {
  const el = document.getElementById('touch-edit-scale');
  if (!el) return;
  el.textContent = touchEditSel ? Math.round(touchEntry(touchEditSel)[2] * 100) + '%' : '—';
}

function selectTouchTarget(key) {
  touchEditSel = key;
  TOUCH_EDIT_TARGETS.forEach(([k, sel]) => {
    const el = document.querySelector(sel);
    if (el) el.classList.toggle('touch-edit-sel', k === key);
  });
  touchScaleLabel();
}

function adjustTouchScale(delta) {
  if (!touchEditSel) {
    toast('先点选一个按键', 1200);
    return;
  }
  const e = touchEntry(touchEditSel);
  const s = Math.max(0.6, Math.min(2, Math.round((e[2] + delta) * 10) / 10));
  const lay = touchLayoutData();
  lay[touchEditSel] = [e[0], e[1], s];
  store.set('touchLayout', lay);
  applyTouchLayout();
  touchScaleLabel();
}

function onTouchEditStart(e) {
  if (!touchEditOn) return;
  const el = e.currentTarget;
  const key = el.dataset.touchEdit;
  selectTouchTarget(key);
  const base = touchEntry(key);
  touchDrag = { el, key, base, sx: e.clientX, sy: e.clientY, x: base[0], y: base[1] };
  el.setPointerCapture?.(e.pointerId);
  el.addEventListener('pointermove', onTouchEditMove);
  el.addEventListener('pointerup', onTouchEditEnd);
  el.addEventListener('pointercancel', onTouchEditEnd);
  e.preventDefault();
  e.stopPropagation();
}

function onTouchEditMove(e) {
  if (!touchDrag) return;
  touchDrag.x = touchDrag.base[0] + (e.clientX - touchDrag.sx) / window.innerWidth * 100;
  touchDrag.y = touchDrag.base[1] + (e.clientY - touchDrag.sy) / window.innerHeight * 100;
  const tf = `translate(${touchDrag.x}vw, ${touchDrag.y}vh) scale(${touchDrag.base[2]})`;
  if (touchDrag.key === 'steer') touchDrag.el.style.transform = tf;
  else touchDrag.el.style.setProperty('--btn-tf', tf);
}

function onTouchEditEnd() {
  if (!touchDrag) return;
  const { el, key, base } = touchDrag;
  const lay = touchLayoutData();
  lay[key] = [Math.round(touchDrag.x * 10) / 10, Math.round(touchDrag.y * 10) / 10, base[2]];
  store.set('touchLayout', lay);
  el.removeEventListener('pointermove', onTouchEditMove);
  el.removeEventListener('pointerup', onTouchEditEnd);
  el.removeEventListener('pointercancel', onTouchEditEnd);
  touchDrag = null;
  applyTouchLayout();
}

function startTouchEdit() {
  if (touchEditOn) return;
  touchEditOn = true;
  clearTouchInput();
  document.body.classList.add('btn-editing', 'hud-preview-on');
  document.getElementById('touch-edit-bar').classList.remove('hidden');
  touchEditSel = '';
  touchScaleLabel();
  TOUCH_EDIT_TARGETS.forEach(([key, sel]) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.dataset.touchEdit = key;
    el.addEventListener('pointerdown', onTouchEditStart);
  });
}

function stopTouchEdit() {
  if (!touchEditOn) return;
  touchEditOn = false;
  touchDrag = null;
  document.body.classList.remove('btn-editing', 'hud-preview-on');
  document.getElementById('touch-edit-bar').classList.add('hidden');
  TOUCH_EDIT_TARGETS.forEach(([, sel]) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.removeEventListener('pointerdown', onTouchEditStart);
    el.classList.remove('touch-edit-sel');
  });
  clearTouchInput();
  applyTouchLayout();
}

document.getElementById('settings-touch').addEventListener('click', () => {
  closeSettings();
  startTouchEdit();
});
document.getElementById('touch-edit-save').addEventListener('click', () => {
  stopTouchEdit();
  toast('按键布局已保存', 1200);
});
document.getElementById('touch-edit-reset').addEventListener('click', () => {
  store.set('touchLayout', {});
  applyTouchLayout();
  toast('按键布局已重置', 1200);
});
document.getElementById('touch-edit-exit').addEventListener('click', stopTouchEdit);
document.getElementById('touch-edit-small').addEventListener('click', () => adjustTouchScale(-0.1));
document.getElementById('touch-edit-big').addEventListener('click', () => adjustTouchScale(0.1));
applyTouchLayout();

// 商店
document.getElementById('shop-tab-items').addEventListener('click', () => { shopTab = 'items'; renderShop(); });
document.getElementById('shop-tab-cars').addEventListener('click', () => { shopTab = 'cars'; renderShop(); });
document.getElementById('shop-back').addEventListener('click', () => {
  shopEl.classList.add('hidden');
  showGarage();
});

// 闯关
document.getElementById('camp-back').addEventListener('click', () => {
  campaignEl.classList.add('hidden');
  showGarage();
});

// 暂停菜单
document.getElementById('pause-resume').addEventListener('click', () => { if (paused) togglePause(); });

// 屏幕暂停键：与键盘空格键等效，走同一个 togglePause。
// 移动端 click 有约 300ms 延迟且可能被 touchstart 的 preventDefault 吞掉，
// 因此同时监听 touchstart（阻止默认后立刻触发）与 click（桌面鼠标）。
(function bindTouchPause() {
  const b = document.getElementById('touch-pause');
  if (!b) return;
  let firedAt = 0;
  const doPause = (e) => {
    if (e && e.cancelable) e.preventDefault();
    const now = performance.now();
    if (now - firedAt < 350) return;  // touchstart 与 click 去重
    firedAt = now;
    audio.ensure();
    togglePause();
  };
  b.addEventListener('touchstart', doPause, { passive: false });
  b.addEventListener('click', doPause);
})();

// 全屏键：请求浏览器全屏，隐藏地址栏让画面占满屏幕。
// 兼容标准 API 与 webkit 前缀（iOS Safari / 部分安卓内核）。
// 只在按钮自身监听 touchstart/click，不碰 window，绝不影响页面其它点击。
(function bindFullscreen() {
  const b = document.getElementById('fullscreen-btn');
  if (!b) return;
  const ENTER = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  const EXIT = '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>';
  const svg = b.querySelector('svg');
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const setIcon = () => {
    if (svg) svg.innerHTML = isFull() ? EXIT : ENTER;
    b.setAttribute('aria-label', isFull() ? '退出全屏' : '全屏');
    b.title = isFull() ? '退出全屏' : '全屏显示';
  };
  document.addEventListener('fullscreenchange', setIcon);
  document.addEventListener('webkitfullscreenchange', setIcon);
  let firedAt = 0;
  const toggle = (e) => {
    if (e && e.cancelable) e.preventDefault();
    const now = performance.now();
    if (now - firedAt < 350) return;  // touchstart 与 click 去重
    firedAt = now;
    audio.ensure();
    try {
      if (isFull()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) exit.call(document);
      } else {
        const el = document.documentElement;
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (req) {
          const p = req.call(el);
          if (p && typeof p.catch === 'function') {
            p.catch(() => toast('浏览器拒绝了全屏，请改用系统浏览器打开', 2400));
          }
        } else {
          toast('当前浏览器不支持全屏，请改用系统浏览器打开', 2400);
        }
      }
    } catch (err) {
      toast('全屏切换失败，请改用系统浏览器打开', 2400);
    }
    setTimeout(setIcon, 120);
  };
  b.addEventListener('touchstart', toggle, { passive: false });
  b.addEventListener('click', toggle);
  setIcon();
})();
document.getElementById('pause-restart').addEventListener('click', () => {
  paused = false;
  pauseEl.classList.add('hidden');
  restart();
});
document.getElementById('pause-settings').addEventListener('click', () => openSettings());
// 退出到大厅：有进度时二次确认。
// 原实现直接 showGarage()，闯关模式下 state.mode 被重置、campaignTargets 被清空，
// 已获得的星星虽在存档里，但当前这局的成绩与进度被无声丢弃。
let exitArmMs = 0;
function resetExitButton() {
  exitArmMs = 0;
  const b = document.getElementById('pause-exit');
  if (b) b.textContent = '退出到大厅';
}
document.getElementById('pause-exit').addEventListener('click', () => {
  const b = document.getElementById('pause-exit');
  const needConfirm = state.mode === 'campaign' || state.lapsDone > 0 || state.twoPlayer;
  if (needConfirm) {
    const now = performance.now();
    if (!exitArmMs || now - exitArmMs > 3000) {
      exitArmMs = now;
      b.textContent = '确认放弃本局？再点一次';
      toast('当前进度不会保留，请在 3 秒内再次点击确认', 2200);
      return;
    }
  }
  resetExitButton();
  paused = false;
  pauseEl.classList.add('hidden');
  audio.updateEngine(0, 100, false);
  showGarage();
});
// 鼠标悬停同步光标，键盘 W/S 与鼠标共用同一选中项
pauseButtons().forEach((btn) => {
  btn.addEventListener('mouseenter', () => {
    const idx = visiblePauseButtons().indexOf(btn);
    if (idx >= 0) {
      pauseIndex = idx;
      renderPauseSelection();
    }
  });
});

// ---------------- 启动 ----------------
buildCarList();
selectCar(0, true);
setMode(false);
buildTrackList();
// 首屏只造程序化占位车，不拉任何车模；真正开赛时 buildTrack 会重建并挂真实模型
buildTrack(TRACK_DEFS[0], { deferModel: true });
showGarage();
updateCoins();

// 启动时恢复上次选择的赛道难度与 AI 对手实力
{
  const sel = document.getElementById('opt-diff');
  if (sel) sel.value = String(save.settings.difficulty);
  const aiSel = document.getElementById('opt-ai');
  if (aiSel) aiSel.value = String(save.settings.aiLevel);
  const boostEl = document.getElementById('opt-ai-boost');
  if (boostEl) boostEl.value = String(save.settings.aiBoost || 0);
  syncAiBoostRows();
}

tick();

// 调试出口（仅 ?debug=1 时挂载）：用于外部自动化驱动游戏并读取真实物理状态。
// 正常情况下不存在这个对象，不影响玩家。
if (new URLSearchParams(location.search).has('debug')) {
  // 未捕获异常收集：E3 验收要求"全程无异常"，只在这个开关下收集
  window.__raceErrors = [];
  window.addEventListener('error', (e) => window.__raceErrors.push(String(e.message || e.error)));
  window.addEventListener('unhandledrejection', (e) => window.__raceErrors.push(String(e.reason)));
  window.__race = {
    get state() { return state; },
    get player() { return player; },
    get rival() { return rival; },
    get ai() { return ai; },
    get track() { return track; },
    get paused() { return paused; },
    // 真实比赛时钟（已扣掉暂停时长）。测试要判断"暂停有没有让计时偷偷前进"，
    // 必须读它；state.time 是每帧写入的缓存，低帧率下会滞后近一整帧，
    // 把这一帧的滞后误判成"暂停期间在计时"。
    raceClock,
    // 供自动化测试在页面内直接驱动物理与切换赛道，不依赖渲染帧
    buildTrack: (def) => { buildTrack(def); resetRace(); },
    resetRace,
    // 以固定步长推进一帧比赛逻辑（含冲线判定），用于整局流程的快速回归
    stepPhysics: (dt, in1, in2) => stepPhysics(dt, in1, in2),
    hardenDef,
    generateTracks,
    TRACK_DEFS,
    carSpec: CAR_SPEC,
    getTrackDef: () => (track ? track.def : null),
    updateHUD: () => updateHUD(),
    CARS,
    buildCarModel,
    CAR_TYPES,
    silhouetteSvg,
    // 车模外置链路的验收钩子：走玩家同一条加载路径，供 tools/check-models.mjs 检查
    loadModelForTest,
    // 阶段二测试用：预览资源回收与真实渲染开销
    setPreviewCar: (car) => setPreviewCar(car),
    get rendererInfo() { return renderer.info.render; },
    get rendererMemory() { return renderer.info.memory; },
    // 车模缓存（LRU）状态：观察淘汰是否生效，以及哪些 id 被在用保护
    modelCacheStats: () => realModelCacheStats(),
    get previewMemory() { return pvRenderer ? pvRenderer.info.memory : null; },
    // 车库预览自成一套渲染场景，验收脚本要在这里看真实车模是否挂上
    get previewScene() { return pvScene; },
    drawMinimap: () => drawMinimap(),
    // ---- 场景主题：测试与截图工具读取 ----
    get scene() { return scene; },
    get fog() { return scene.fog; },
    get theme() { return track ? track.theme : null; },
    get scenery() { return track ? track.scenery : null; },
    themeOf: (def) => resolveTheme(def),
    // ---- 幽灵车：自动化测试读取录制/回放状态 ----
    get ghostRecord() { return ghostRecord; },
    get ghostPlayer() { return ghostPlayer; },
    ghostKey: () => ghostKey,
    updateGhost: () => updateGhost(),
    // ---- 存档：调试摘要（版本、金币、已拥有数量、备份时间戳） ----
    saveSummary: () => {
      const backup = readJsonKey(SAVE_BACKUP_KEY);
      return {
        version: SAVE_VERSION,
        coins: save.coins,
        ownedCars: save.ownedCars.length,
        ownedItems: save.ownedItems.length,
        backupAt: backup && backup.at ? new Date(backup.at).toLocaleString('zh-CN') : null,
        storageReady,
      };
    },
  };
  console.log('[存档摘要]', window.__race.saveSummary());
}
