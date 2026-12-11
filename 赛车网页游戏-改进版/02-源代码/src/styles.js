import { PALETTES } from './scenery.js';

/**
 * 风格库：54 条预设风格，纯数据，不含任何运行时外部资源。
 *
 * 每条风格：
 *   id      稳定标识（存档/哈希映射用，禁止改名）
 *   name    展示名
 *   series  所属系列（六大系列分组用）
 *   biome   地貌类型，必须是 scenery.js 现有 8 个 BUILDERS 之一
 *   palette 完整调色板 = 该地貌基础调色板 + 本风格色值覆盖
 *   time    时段：dawn | noon | dusk | night
 *   weather 天气：clear | cloudy | rain | snow | fog | sand | storm
 *   decor   装饰标签（仅字符串，供后续按需取用；本层不新增景物 builder）
 *
 * 色值全部写成常量，时间/天气的氛围通过调色板烘焙（夜间压暗、沙尘偏黄等），
 * 不依赖任何联网贴图或照片。
 */

export const STYLE_SERIES = [
  { id: 'nature', name: '自然地貌' },
  { id: 'city', name: '城市街道' },
  { id: 'pro', name: '专业赛道' },
  { id: 'time', name: '时段天气' },
  { id: 'fantasy', name: '主题幻想' },
  { id: 'landmark', name: '地域地标' },
];

function mk(id, name, series, biome, time, weather, decor, overrides) {
  return {
    id,
    name,
    series,
    biome,
    time,
    weather,
    decor,
    palette: Object.assign({}, PALETTES[biome], overrides || {}),
  };
}

export const STYLES = [
  // ---------------- 自然地貌 10 ----------------
  mk('nat-alpine-dawn', '高山晨雾', 'nature', 'alpine', 'dawn', 'fog', ['pines', 'peaks'], {
    skyTop: '#2a4f78', skyHorizon: '#d9e6ee', skyBottom: '#eef4f7', fog: '#d9e6ee',
    ground: '#6f7a48', groundAlt: '#657040', accent: '#8f4a33',
  }),
  mk('nat-desert-noon', '沙海烈日', 'nature', 'desert', 'noon', 'clear', ['dunes', 'cacti'], {
    skyTop: '#3a6f9e', skyHorizon: '#f2dcb0', skyBottom: '#f7e9cc', fog: '#f2dcb0',
    ground: '#a98d5e', groundAlt: '#9c8154', groundGrain: 16, sunColor: '#fff0ce', accent: '#c0563a',
  }),
  mk('nat-canyon-dusk', '峡谷赤岩', 'nature', 'canyon', 'dusk', 'clear', ['mesas', 'cacti'], {
    skyTop: '#5a3f5e', skyHorizon: '#f0b07a', skyBottom: '#f6c9a0', fog: '#e8b088',
    ground: '#8a5c46', groundAlt: '#7a513f', sun: [160, 18], sunColor: '#ffc288', accent: '#d2693f',
  }),
  mk('nat-harbor-dawn', '海岸黎明', 'nature', 'harbor', 'dawn', 'clear', ['cranes', 'water'], {
    skyTop: '#3c5f80', skyHorizon: '#e7d9c8', skyBottom: '#f2e8dc', fog: '#e7d9c8',
    ground: '#6b6f66', groundAlt: '#5f645c', water: '#3d6b80', accent: '#c2683f',
  }),
  mk('nat-ridge-summer', '山脊林道', 'nature', 'ridge', 'noon', 'cloudy', ['pines', 'rock'], {
    skyTop: '#3a6a96', skyHorizon: '#d8e4ea', skyBottom: '#e9f0f4', fog: '#d8e4ea',
    ground: '#4d6b3f', groundAlt: '#446039', foliage: '#2e5435', accent: '#a85a3a',
  }),
  mk('nat-park-spring', '春日草原', 'nature', 'park', 'noon', 'clear', ['trees', 'flowers'], {
    skyTop: '#3d7ab4', skyHorizon: '#dcecf6', skyBottom: '#edf5fa', fog: '#dcecf6',
    ground: '#4f7a3e', groundAlt: '#477039', accent: '#c94f3d',
  }),
  mk('nat-glacier', '冰川雪原', 'nature', 'alpine', 'noon', 'clear', ['snow', 'peaks'], {
    skyTop: '#3f76ad', skyHorizon: '#dcecf7', skyBottom: '#f0f7fc', fog: '#dcecf7',
    ground: '#c9d6de', groundAlt: '#bccad4', groundGrain: 8, snow: '#f5fafd', accent: '#3f7fa8',
  }),
  mk('nat-volcano', '火山荒原', 'nature', 'desert', 'dusk', 'cloudy', ['volcano', 'ash'], {
    skyTop: '#4a3348', skyHorizon: '#c98a6a', skyBottom: '#d9a184', fog: '#b98267',
    ground: '#5a4a44', groundAlt: '#4f4038', sun: [150, 16], sunColor: '#f0a070', accent: '#e05a2a',
  }),
  mk('nat-wetland', '湿地晨雾', 'nature', 'harbor', 'dawn', 'fog', ['reeds', 'water'], {
    skyTop: '#55707c', skyHorizon: '#cfdcdd', skyBottom: '#e2ebeb', fog: '#cfdcdd',
    ground: '#5c6b52', groundAlt: '#535f4a', water: '#4a6f76', accent: '#9a6b46',
  }),
  mk('nat-autumn', '森林秋色', 'nature', 'ridge', 'dusk', 'cloudy', ['maples', 'pines'], {
    skyTop: '#4c5f80', skyHorizon: '#e6c39a', skyBottom: '#f0d7b8', fog: '#e2c3a0',
    ground: '#6b5a38', groundAlt: '#5f5032', foliage: '#8a5a2a', foliageDark: '#6a4420', accent: '#c1652f',
  }),

  // ---------------- 城市街道 10 ----------------
  mk('city-shanghai-night', '上海外滩夜', 'city', 'shanghai', 'night', 'clear', ['towers', 'neon'], {
    skyTop: '#0d1a2e', skyHorizon: '#243a55', skyBottom: '#31485f', fog: '#243a55',
    ground: '#3a3f45', groundAlt: '#343a40', structure: '#8fa1b5', structureDark: '#5d6c7e', accent: '#e04a3a',
  }),
  mk('city-tokyo-neon', '东京霓虹夜', 'city', 'shanghai', 'night', 'rain', ['neon', 'billboards'], {
    skyTop: '#1a1230', skyHorizon: '#3a2a55', skyBottom: '#4a3568', fog: '#33285a',
    ground: '#33303a', groundAlt: '#2d2a34', accent: '#ff4fa0',
  }),
  mk('city-nyc-dusk', '纽约黄昏', 'city', 'shanghai', 'dusk', 'cloudy', ['towers', 'billboards'], {
    skyTop: '#3b4668', skyHorizon: '#e3a878', skyBottom: '#f0c49a', fog: '#d9a884',
    ground: '#42454a', groundAlt: '#3b3e43', accent: '#d8582e',
  }),
  mk('city-hk-harbor', '香港维港夜', 'city', 'harbor', 'night', 'clear', ['skyline', 'water'], {
    skyTop: '#101c30', skyHorizon: '#22384f', skyBottom: '#2f455c', fog: '#22384f',
    ground: '#394049', groundAlt: '#333941', water: '#26506a', accent: '#e0a030',
  }),
  mk('city-dubai-noon', '迪拜都市正午', 'city', 'desert', 'noon', 'clear', ['towers', 'palms'], {
    skyTop: '#3f77ab', skyHorizon: '#f0dfc2', skyBottom: '#f7ecd8', fog: '#eadfc8',
    ground: '#b0a184', groundAlt: '#a4967a', structure: '#dcd8cc', accent: '#c98a3a',
  }),
  mk('city-paris-autumn', '巴黎林荫秋', 'city', 'shanghai', 'noon', 'cloudy', ['trees', 'historic'], {
    skyTop: '#57759a', skyHorizon: '#e2d6c4', skyBottom: '#efe6d8', fog: '#e2d6c4',
    ground: '#6a6348', groundAlt: '#5f5940', foliage: '#8a6a32', accent: '#a85a3a',
  }),
  mk('city-london-fog', '伦敦雾都', 'city', 'shanghai', 'dawn', 'fog', ['historic', 'lamps'], {
    skyTop: '#5f707c', skyHorizon: '#c9d2d5', skyBottom: '#dde4e6', fog: '#c9d2d5',
    ground: '#4c554c', groundAlt: '#454d45', accent: '#8f4436',
  }),
  mk('city-singapore-dusk', '新加坡滨海', 'city', 'harbor', 'dusk', 'rain', ['palms', 'water'], {
    skyTop: '#3d4a6a', skyHorizon: '#d9a98a', skyBottom: '#e8c2a4', fog: '#cfa88c',
    ground: '#42564a', groundAlt: '#3b4d42', water: '#2f5c6e', accent: '#d2682f',
  }),
  mk('city-seoul-night', '首尔江南夜', 'city', 'shanghai', 'night', 'cloudy', ['neon', 'towers'], {
    skyTop: '#141a2c', skyHorizon: '#2c3550', skyBottom: '#39425c', fog: '#2c3550',
    ground: '#3a3d44', groundAlt: '#33363c', accent: '#4f8fd0',
  }),
  mk('city-rio-coast', '里约海岸', 'city', 'harbor', 'dusk', 'clear', ['palms', 'mountains'], {
    skyTop: '#4a4f78', skyHorizon: '#f0a878', skyBottom: '#f7c8a0', fog: '#e8ac84',
    ground: '#5f6a46', groundAlt: '#55603e', water: '#2f6478', accent: '#d85a3a',
  }),

  // ---------------- 专业赛道 8 ----------------
  mk('pro-shanghai-gp', '上海国际赛车场', 'pro', 'shanghai', 'noon', 'clear', ['grandstand', 'kerbs'], {
    accent: '#c94a3a',
  }),
  mk('pro-monaco', '摩纳哥街道', 'pro', 'harbor', 'noon', 'clear', ['barriers', 'yachts'], {
    skyTop: '#3f6fa0', skyHorizon: '#dfe8ee', skyBottom: '#eef3f6', fog: '#dfe8ee',
    ground: '#5a5f63', groundAlt: '#52575b', water: '#2f617a', accent: '#c9463a',
  }),
  mk('pro-silverstone', '银石赛道', 'pro', 'park', 'noon', 'cloudy', ['grandstand', 'trees'], {
    skyTop: '#4a6d92', skyHorizon: '#d6dfe3', skyBottom: '#e6edf0', fog: '#d6dfe3', accent: '#b8452f',
  }),
  mk('pro-monza', '蒙扎赛道', 'pro', 'park', 'noon', 'clear', ['trees', 'grandstand'], {
    skyTop: '#3f78b0', skyHorizon: '#dcebf5', skyBottom: '#edf5fa', fog: '#dcebf5',
    ground: '#4a6b3a', accent: '#c43a30',
  }),
  mk('pro-spa', '斯帕赛道', 'pro', 'ridge', 'dawn', 'fog', ['pines', 'elevation'], {
    skyTop: '#3c5878', skyHorizon: '#cbd8de', skyBottom: '#dde7ec', fog: '#cbd8de',
    ground: '#435f3d', accent: '#a84a34',
  }),
  mk('pro-suzuka', '铃鹿赛道', 'pro', 'ridge', 'dusk', 'cloudy', ['trees', 'ferris'], {
    skyTop: '#4a5a80', skyHorizon: '#e0b48c', skyBottom: '#efd0b0', fog: '#dbb28c',
    ground: '#3f5a3a', accent: '#c9523a',
  }),
  mk('pro-nurburgring', '纽博格林', 'pro', 'ridge', 'dawn', 'rain', ['pines', 'fog'], {
    skyTop: '#44586e', skyHorizon: '#b8c6cd', skyBottom: '#ccd8de', fog: '#b8c6cd',
    ground: '#3c5238', accent: '#a84632',
  }),
  mk('pro-indy', '印第安纳波利斯', 'pro', 'stadium', 'noon', 'clear', ['oval', 'grandstand'], {
    skyTop: '#3f78b0', skyHorizon: '#dceaf4', skyBottom: '#edf5fa', fog: '#dceaf4',
    ground: '#5a5d52', groundAlt: '#52554b', accent: '#c9402f',
  }),

  // ---------------- 时段天气 10 ----------------
  mk('wx-dawn', '黎明', 'time', 'park', 'dawn', 'clear', ['birds'], {
    skyTop: '#3d5f88', skyHorizon: '#e8cdb4', skyBottom: '#f4ddc8', fog: '#e0cdb8',
    sun: [120, 14], sunColor: '#ffd8b0', ground: '#4f6b3f', groundAlt: '#475f39', accent: '#c96a4a',
  }),
  mk('wx-noon', '正午', 'time', 'park', 'noon', 'clear', [], {
    skyTop: '#2f74b0', skyHorizon: '#e2eff7', skyBottom: '#f0f7fb', fog: '#e2eff7',
    sunColor: '#fff8e8', ground: '#4f7a3e', accent: '#c94f3d',
  }),
  mk('wx-dusk', '黄昏', 'time', 'park', 'dusk', 'clear', [], {
    skyTop: '#4a4a78', skyHorizon: '#f0a878', skyBottom: '#f7c8a0', fog: '#e8ac84',
    sun: [150, 12], sunColor: '#ffb878', ground: '#4a5f38', accent: '#d2602e',
  }),
  mk('wx-night', '夜晚', 'time', 'park', 'night', 'clear', ['stars'], {
    skyTop: '#0b1526', skyHorizon: '#1b2a44', skyBottom: '#26364f', fog: '#1b2a44',
    ground: '#27342a', groundAlt: '#222e26', structureDark: '#4a5666', accent: '#c9a03a',
  }),
  mk('wx-rain-night', '雨夜', 'time', 'shanghai', 'night', 'rain', ['wet', 'neon'], {
    skyTop: '#111a2a', skyHorizon: '#243246', skyBottom: '#2f4054', fog: '#243246',
    ground: '#2f3438', groundAlt: '#292e32', water: '#264a5c', accent: '#d04a3a',
  }),
  mk('wx-snow', '雪天', 'time', 'alpine', 'noon', 'snow', ['snowfall'], {
    skyTop: '#7f93a6', skyHorizon: '#d9e2e8', skyBottom: '#e9eff3', fog: '#d9e2e8',
    ground: '#d5e0e6', groundAlt: '#c8d4db', groundGrain: 6, snow: '#f8fbfd', accent: '#a8523a',
  }),
  mk('wx-fog-morning', '雾晨', 'time', 'harbor', 'dawn', 'fog', ['mist'], {
    skyTop: '#6c7d88', skyHorizon: '#d2dcdd', skyBottom: '#e4ebeb', fog: '#d2dcdd',
    ground: '#55604f', groundAlt: '#4d5747', accent: '#9aaaa8',
  }),
  mk('wx-sandstorm', '沙尘', 'time', 'desert', 'noon', 'sand', ['dust'], {
    skyTop: '#9a7a4a', skyHorizon: '#d9b878', skyBottom: '#e8cc94', fog: '#d2ac70',
    ground: '#a8905e', groundAlt: '#9a8354', groundGrain: 18, sunColor: '#ffe0a0', accent: '#b8562e',
  }),
  mk('wx-storm', '雷暴前', 'time', 'stadium', 'dusk', 'storm', ['lightning'], {
    skyTop: '#2f3644', skyHorizon: '#5c6472', skyBottom: '#6f7784', fog: '#4f5764',
    ground: '#42484a', groundAlt: '#3a4042', accent: '#c94a32',
  }),
  mk('wx-moonlight', '月光', 'time', 'ridge', 'night', 'clear', ['moon'], {
    skyTop: '#0c1828', skyHorizon: '#1e3048', skyBottom: '#2a4058', fog: '#1e3048',
    ground: '#26333c', groundAlt: '#202c34', foliageDark: '#1b2b24', accent: '#8fb4d8',
  }),

  // ---------------- 主题幻想 10 ----------------
  mk('fn-cyber-city', '赛博都市', 'fantasy', 'shanghai', 'night', 'rain', ['neon', 'holo'], {
    skyTop: '#150f33', skyHorizon: '#3a2a66', skyBottom: '#4a3980', fog: '#33265e',
    ground: '#2c2a3c', groundAlt: '#262434', structure: '#7f6ad0', structureDark: '#4a3f86', accent: '#22e0d0',
  }),
  mk('fn-lava', '熔岩星球', 'fantasy', 'desert', 'noon', 'clear', ['lava', 'ash'], {
    skyTop: '#3a1a22', skyHorizon: '#a8442a', skyBottom: '#c95a34', fog: '#943c26',
    ground: '#4a2c26', groundAlt: '#40251f', sun: [150, 22], sunColor: '#ff9a60', accent: '#ff6a2a',
  }),
  mk('fn-crystal', '水晶洞窟', 'fantasy', 'alpine', 'dusk', 'clear', ['crystal'], {
    skyTop: '#2a4a66', skyHorizon: '#8fd0dc', skyBottom: '#b6e4ec', fog: '#7cc2d0',
    ground: '#4a6470', groundAlt: '#415a66', snow: '#cfeef4', accent: '#3fd0e0',
  }),
  mk('fn-cloud', '云端天空', 'fantasy', 'park', 'dawn', 'clear', ['clouds'], {
    skyTop: '#7fb4e0', skyHorizon: '#e8f2fa', skyBottom: '#f4f8fc', fog: '#e8f2fa',
    ground: '#c9d8e2', groundAlt: '#bccbd6', structure: '#f0f4f8', accent: '#e08a5a',
  }),
  mk('fn-deepsea', '深海城', 'fantasy', 'harbor', 'night', 'clear', ['bubbles'], {
    skyTop: '#04121f', skyHorizon: '#0c2c3f', skyBottom: '#123a50', fog: '#0c2c3f',
    ground: '#1c3a42', groundAlt: '#173239', water: '#0f4a5e', accent: '#2fd0b0',
  }),
  mk('fn-aurora', '极光冰原', 'fantasy', 'alpine', 'night', 'clear', ['aurora', 'snow'], {
    skyTop: '#071626', skyHorizon: '#173a4a', skyBottom: '#1f4a56', fog: '#143340',
    ground: '#c2d4dc', groundAlt: '#b4c8d2', snow: '#e8f6fa', accent: '#3fe0a0',
  }),
  mk('fn-skyislands', '漂浮群岛', 'fantasy', 'park', 'noon', 'clear', ['islands'], {
    skyTop: '#6a8fd0', skyHorizon: '#e0def2', skyBottom: '#ece8f8', fog: '#d8d4ee',
    ground: '#5f7060', groundAlt: '#556656', accent: '#8f6ad0',
  }),
  mk('fn-wasteland', '机械废土', 'fantasy', 'desert', 'dusk', 'cloudy', ['ruins', 'rust'], {
    skyTop: '#4a3a34', skyHorizon: '#c08a5a', skyBottom: '#d6a274', fog: '#b07f54',
    ground: '#6a5a44', groundAlt: '#5e4f3b', structure: '#8a7a62', structureDark: '#5f5344', accent: '#c96a2a',
  }),
  mk('fn-sakura', '樱花园', 'fantasy', 'park', 'dusk', 'clear', ['sakura'], {
    skyTop: '#6a5a8c', skyHorizon: '#f0c0cc', skyBottom: '#f8dce4', fog: '#eac0cc',
    ground: '#5f7048', groundAlt: '#56663f', foliage: '#d88aa0', foliageDark: '#b06a80', accent: '#e06a8a',
  }),
  mk('fn-orbit', '星环轨道', 'fantasy', 'ridge', 'night', 'clear', ['rings', 'stars'], {
    skyTop: '#060e1e', skyHorizon: '#122440', skyBottom: '#1a3050', fog: '#122440',
    ground: '#2a3040', groundAlt: '#242a38', rock: '#5a6274', rockDark: '#424a5a', accent: '#5fa8e0',
  }),

  // ---------------- 地域地标 6 ----------------
  mk('lm-greatwall', '长城', 'landmark', 'ridge', 'dawn', 'clear', ['wall', 'mountains'], {
    skyTop: '#3d5f80', skyHorizon: '#e0d4be', skyBottom: '#f0e4d0', fog: '#d8ccb8',
    ground: '#5f6a48', groundAlt: '#56613f', structure: '#b0a48c', structureDark: '#7f7462', accent: '#a8523a',
  }),
  mk('lm-pyramid', '金字塔', 'landmark', 'desert', 'dusk', 'clear', ['pyramid', 'dunes'], {
    skyTop: '#4a3f6a', skyHorizon: '#f0b878', skyBottom: '#f8cc98', fog: '#e8ac74',
    sun: [155, 12], sunColor: '#ffc088', ground: '#b09464', groundAlt: '#a2865a', accent: '#b8602e',
  }),
  mk('lm-eiffel', '埃菲尔铁塔', 'landmark', 'shanghai', 'dusk', 'cloudy', ['tower', 'trees'], {
    skyTop: '#4a5478', skyHorizon: '#e0b08c', skyBottom: '#f0c8a8', fog: '#d8b090',
    ground: '#5a6048', groundAlt: '#525840', structure: '#8a7a62', structureDark: '#5f5344', accent: '#a85a3a',
  }),
  mk('lm-liberty', '自由女神', 'landmark', 'harbor', 'dawn', 'clear', ['statue', 'water'], {
    skyTop: '#3f5f84', skyHorizon: '#e0d8c8', skyBottom: '#f0e8dc', fog: '#d8d0c0',
    water: '#2f5c74', ground: '#5f6458', groundAlt: '#565b50', accent: '#3f8a6a',
  }),
  mk('lm-fuji', '富士山', 'landmark', 'alpine', 'dawn', 'clear', ['volcano', 'snow'], {
    skyTop: '#3a5f94', skyHorizon: '#e8d4c8', skyBottom: '#f4e4d8', fog: '#e0ccbe',
    ground: '#5f6a44', groundAlt: '#56603c', snow: '#f2f7fa', accent: '#c95a3a',
  }),
  mk('lm-taj', '泰姬陵', 'landmark', 'park', 'dawn', 'clear', ['dome', 'garden'], {
    skyTop: '#4f6a94', skyHorizon: '#e6dccc', skyBottom: '#f2ebe0', fog: '#e0d6c6',
    ground: '#5f7048', groundAlt: '#56663f', structure: '#e8e2d6', structureDark: '#b0a898', accent: '#a8763a',
  }),
];

export const STYLE_BY_ID = new Map(STYLES.map((s) => [s.id, s]));

export function styleById(id) {
  return STYLE_BY_ID.get(id) || null;
}

// ---------------- 自由搭配：主题 × 环境 × 地标 ----------------
// 主题 = 地貌/城市（对应 scenery.js 的 8 个 builder）
// 环境 = 时段 + 天气（决定天空、雾与整体明暗）
// 地标 = 远景低模地标（landmarks.js 落地）
export const LOOK_THEMES = [
  { id: 'shanghai', name: '城市街道' },
  { id: 'alpine', name: '高山雪岭' },
  { id: 'desert', name: '沙漠戈壁' },
  { id: 'harbor', name: '港湾码头' },
  { id: 'canyon', name: '峡谷红岩' },
  { id: 'stadium', name: '体育场' },
  { id: 'ridge', name: '山脊林道' },
  { id: 'park', name: '草原公园' },
];

export const LOOK_ENVS = [
  { id: 'dawn-clear', name: '晨光', time: 'dawn', weather: 'clear' },
  { id: 'dawn-fog', name: '晨雾', time: 'dawn', weather: 'fog' },
  { id: 'noon-clear', name: '正午', time: 'noon', weather: 'clear' },
  { id: 'noon-cloudy', name: '多云', time: 'noon', weather: 'cloudy' },
  { id: 'noon-rain', name: '雨天', time: 'noon', weather: 'rain' },
  { id: 'noon-snow', name: '雪天', time: 'noon', weather: 'snow' },
  { id: 'noon-sand', name: '沙尘', time: 'noon', weather: 'sand' },
  { id: 'dusk-clear', name: '黄昏', time: 'dusk', weather: 'clear' },
  { id: 'dusk-cloudy', name: '暮云', time: 'dusk', weather: 'cloudy' },
  { id: 'dusk-storm', name: '雷暴', time: 'dusk', weather: 'storm' },
  { id: 'night-clear', name: '夜晚', time: 'night', weather: 'clear' },
  { id: 'night-rain', name: '雨夜', time: 'night', weather: 'rain' },
  { id: 'night-fog', name: '夜雾', time: 'night', weather: 'fog' },
  { id: 'night-snow', name: '雪夜', time: 'night', weather: 'snow' },
];

export const LOOK_LANDMARKS = [
  { id: '', name: '无地标' },
  { id: 'wall', name: '长城' },
  { id: 'pyramid', name: '金字塔' },
  { id: 'tower', name: '铁塔' },
  { id: 'fuji', name: '雪峰' },
  { id: 'statue', name: '自由女神' },
  { id: 'taj', name: '穹顶宫殿' },
];

const LOOK_THEME_BY_ID = new Map(LOOK_THEMES.map((t) => [t.id, t]));
const LOOK_ENV_BY_ID = new Map(LOOK_ENVS.map((e) => [e.id, e]));
const LOOK_LANDMARK_BY_ID = new Map(LOOK_LANDMARKS.map((l) => [l.id, l]));

// 时段基调：只给天空目标色与明暗系数，地貌自身色相保留
const LOOK_TIME = {
  dawn: { skyTop: '#3c5c80', skyHorizon: '#e8d5c4', skyBottom: '#f2e8dc', mix: 0.5, light: 0.86, sun: [95, 8], sunColor: '#ffd6ae' },
  noon: { skyTop: '#2f6ea6', skyHorizon: '#d3e4ee', skyBottom: '#e8f1f5', mix: 0.25, light: 1, sun: [140, 58], sunColor: '#fff6e2' },
  dusk: { skyTop: '#4a3a60', skyHorizon: '#f0a878', skyBottom: '#f6c8a0', mix: 0.6, light: 0.74, sun: [250, 5], sunColor: '#ffb070' },
  night: { skyTop: '#0b1526', skyHorizon: '#1e2d44', skyBottom: '#283850', mix: 0.82, light: 0.36, sun: [210, 18], sunColor: '#93aacb' },
};

// 天气：云量、明暗系数、雾浓度，以及雪/沙的额外着色
const LOOK_WEATHER = {
  clear: { cloud: 0.3, k: 1, fog: 0 },
  cloudy: { cloud: 0.8, k: 0.95, fog: 0.22 },
  rain: { cloud: 0.96, k: 0.82, fog: 0.38 },
  snow: { cloud: 0.9, k: 1.04, fog: 0.4, white: 0.24 },
  fog: { cloud: 0.55, k: 0.93, fog: 0.62 },
  sand: { cloud: 0.62, k: 0.98, fog: 0.5, tint: '#d2ab74', tintT: 0.28 },
  storm: { cloud: 1, k: 0.68, fog: 0.46 },
};

// 按时段/天气统一压暗的调色板键（天空与雾单独处理）
const SHADE_KEYS = [
  'ground', 'groundAlt', 'rock', 'rockDark', 'rockLight', 'foliage', 'foliageDark',
  'structure', 'structureDark', 'concrete', 'water', 'sand', 'accent',
  'kerbA', 'kerbB', 'wallA', 'wallB',
];

function hexRgb(hex) {
  let h = String(hex || '#000000').replace('#', '');
  if (h.length === 3) h = h.replace(/(.)/g, '$1$1');
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbHex(r, g, b) {
  const c = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

function shadeHex(hex, k) {
  const [r, g, b] = hexRgb(hex);
  return rgbHex(r * k, g * k, b * k);
}

function mixHex(a, b, t) {
  const A = hexRgb(a);
  const B = hexRgb(b);
  const w = Math.min(1, Math.max(0, t));
  return rgbHex(A[0] + (B[0] - A[0]) * w, A[1] + (B[1] - A[1]) * w, A[2] + (B[2] - A[2]) * w);
}

function composePalette(biome, time, weather) {
  const base = PALETTES[biome] || PALETTES.park;
  const t = LOOK_TIME[time] || LOOK_TIME.noon;
  const w = LOOK_WEATHER[weather] || LOOK_WEATHER.clear;
  const p = Object.assign({}, base);
  // 天空：地貌原色向时段目标色混合，保留地貌色相
  p.skyTop = mixHex(base.skyTop, t.skyTop, t.mix);
  p.skyHorizon = mixHex(base.skyHorizon, t.skyHorizon, t.mix);
  p.skyBottom = mixHex(base.skyBottom, t.skyBottom, t.mix);
  // 地面与结构：时段明暗 × 天气明暗
  const k = t.light * w.k;
  for (const key of SHADE_KEYS) {
    if (typeof p[key] === 'string') p[key] = shadeHex(p[key], k);
  }
  p.snow = mixHex(base.snow || '#f3f7fa', '#ffffff', 0.3);
  // 雪：地面与岩体提亮；沙尘：整体偏向沙色
  if (w.white) {
    p.ground = mixHex(p.ground, '#f2f7fa', w.white);
    p.groundAlt = mixHex(p.groundAlt, '#e8f0f5', w.white);
    p.rock = mixHex(p.rock, '#f2f7fa', w.white);
    p.rockLight = mixHex(p.rockLight, '#ffffff', w.white);
  }
  if (w.tint) {
    p.ground = mixHex(p.ground, w.tint, w.tintT);
    p.groundAlt = mixHex(p.groundAlt, w.tint, w.tintT);
    p.rock = mixHex(p.rock, w.tint, w.tintT);
  }
  // 雾：先向地平线靠拢，天气越糟越糊
  p.fog = mixHex(base.fog, p.skyHorizon, 0.35);
  p.fog = mixHex(p.fog, p.skyHorizon, w.fog);
  if (w.tint) p.fog = mixHex(p.fog, w.tint, w.tintT * 0.7);
  p.cloud = w.cloud;
  p.sun = t.sun;
  p.sunColor = t.sunColor;
  return p;
}

/**
 * 由 { theme, time, weather, landmark } 组合出一条运行时风格（结构同 STYLES 条目）。
 * 任意字段非法时回退到安全默认值；没有 theme 时返回 null（由调用方走预设/自动风格）。
 */
export function composeLook(look) {
  if (!look || !look.theme) return null;
  const themeInfo = LOOK_THEME_BY_ID.get(look.theme);
  if (!themeInfo) return null;
  const time = LOOK_TIME[look.time] ? look.time : 'noon';
  const weather = LOOK_WEATHER[look.weather] ? look.weather : 'clear';
  const envInfo = LOOK_ENV_BY_ID.get(look.env) || null;
  const envName = envInfo ? envInfo.name : {
    dawn: '黎明', noon: '正午', dusk: '黄昏', night: '夜晚',
  }[time] + ({
    clear: '晴', cloudy: '阴', rain: '雨', snow: '雪', fog: '雾', sand: '沙尘', storm: '雷暴',
  }[weather] || '');
  const lm = LOOK_LANDMARK_BY_ID.has(look.landmark) ? look.landmark : '';
  const lmName = lm ? LOOK_LANDMARK_BY_ID.get(lm).name : '';
  return {
    id: `look|${themeInfo.id}|${time}|${weather}|${lm}`,
    name: `${themeInfo.name} · ${envName}${lmName ? ' · ' + lmName : ''}`,
    biome: themeInfo.id,
    time,
    weather,
    decor: lm ? [lm] : [],
    landmark: lm,
    look: true,
    palette: composePalette(themeInfo.id, time, weather),
  };
}

// ---------------- 赛道 → 风格的确定性映射 ----------------
// 禁止 Math.random：同一赛道每次进入必须拿到同一套风格。
function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * 稳定 key：
 * - 内置 / perm 赛道 id 固定，直接可用；
 * - AI 生成赛道 id 含随机 seed，重新生成会变，改用「名称 + 模板副标题」；
 * - 自绘赛道（custom）不参与风格哈希，保持旧版主题解析（老存档行为不变）。
 */
export function stableTrackKey(def) {
  if (!def) return '';
  const id = String(def.id || '');
  if (/^gen-\d+-\d+$/.test(id)) {
    return 'gen|' + String(def.name || '') + '|' + String(def.subtitle || '');
  }
  if (id) return 'id|' + id;
  return 'name|' + String(def.name || '') + '|' + String(def.subtitle || '');
}

/** 解析赛道风格：自由搭配 look 优先，其次显式 def.style，其余按稳定 key 哈希。 */
export function styleForTrack(def) {
  if (!def) return null;
  if (def.look) {
    const composed = composeLook(def.look);
    if (composed) return composed;
  }
  if (def.style) {
    const hit = STYLE_BY_ID.get(def.style);
    if (hit) return hit;
  }
  if (def.custom) return null;
  return STYLES[hash32(stableTrackKey(def)) % STYLES.length];
}

/** 换一套风格：确定性顺延到下一条，循环且永不与当前重复（除非只有一条）。 */
export function nextStyleAfter(id) {
  const i = STYLES.findIndex((s) => s.id === id);
  return STYLES[(i + 1) % STYLES.length];
}

// ---------------- 天空大气参数（three Sky） ----------------
// 时段决定太阳仰角与基础散射；天气在此基础上叠加浑浊度与米散射。
// 数值按 Preetham 模型的经验区间取值，避免浑浊度过高时整体发灰。
const SKY_TIME_BASE = {
  dawn: { elevation: 6, azimuth: 95, turbidity: 3.6, rayleigh: 1.6, mieCoefficient: 0.005, mieDirectionalG: 0.80 },
  noon: { elevation: 58, azimuth: 140, turbidity: 2.2, rayleigh: 0.7, mieCoefficient: 0.004, mieDirectionalG: 0.85 },
  dusk: { elevation: 4, azimuth: 250, turbidity: 5.2, rayleigh: 2.4, mieCoefficient: 0.006, mieDirectionalG: 0.78 },
  night: { elevation: -8, azimuth: 210, turbidity: 6.5, rayleigh: 0.5, mieCoefficient: 0.003, mieDirectionalG: 0.90 },
};

const SKY_WEATHER_ADD = {
  clear: { turbidity: 0, rayleigh: 0, mieCoefficient: 0 },
  cloudy: { turbidity: 2.5, rayleigh: 0.25, mieCoefficient: 0 },
  rain: { turbidity: 4.5, rayleigh: 0.9, mieCoefficient: 0.002 },
  snow: { turbidity: 3.5, rayleigh: 0.5, mieCoefficient: 0.001 },
  fog: { turbidity: 6.0, rayleigh: 0.8, mieCoefficient: 0.003 },
  sand: { turbidity: 10, rayleigh: 1.2, mieCoefficient: 0.02 },
  storm: { turbidity: 8.0, rayleigh: 1.4, mieCoefficient: 0.006 },
};

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 由风格的 time/weather 推导 three Sky 的五个参数。
 * 方位角优先取 palette.sun[0]（各风格已按日照方向配置），
 * 仰角按时段固定（夜间为负，Sky 自然压暗），不参与物理光照。
 */
export function skyParamsFor(style) {
  const base = SKY_TIME_BASE[(style && style.time) || 'noon'] || SKY_TIME_BASE.noon;
  const add = SKY_WEATHER_ADD[(style && style.weather) || 'clear'] || SKY_WEATHER_ADD.clear;
  const palSun = style && style.palette && style.palette.sun;
  return {
    turbidity: clampNum(base.turbidity + add.turbidity, 1, 20),
    rayleigh: clampNum(base.rayleigh + add.rayleigh, 0.1, 4),
    mieCoefficient: clampNum(base.mieCoefficient + add.mieCoefficient, 0.001, 0.05),
    mieDirectionalG: base.mieDirectionalG,
    elevation: base.elevation,
    azimuth: palSun ? palSun[0] : base.azimuth,
  };
}
