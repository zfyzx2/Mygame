/** 商店道具：全部用金币购买，永久生效（可叠加，带总上限） */

export const SHOP_ITEMS = [
  { id: 'spd1', name: '极速推进', icon: '速', color: '#35e0ff', price: 300, desc: '极速 +2%', mods: { speed: 0.02 } },
  { id: 'spd2', name: '极速强化', icon: '速', color: '#35e0ff', price: 450, desc: '极速 +3%', mods: { speed: 0.03 } },
  { id: 'spd3', name: '超压涡轮', icon: '速', color: '#35e0ff', price: 700, desc: '极速 +4%', mods: { speed: 0.04 } },
  { id: 'acc1', name: '涡轮增压', icon: '加', color: '#ffd166', price: 350, desc: '加速 +5%', mods: { accel: 0.05 } },
  { id: 'acc2', name: '起步爆发', icon: '加', color: '#ffd166', price: 600, desc: '加速 +7%', mods: { accel: 0.07 } },
  { id: 'acc3', name: '氮气冷却', icon: '加', color: '#ffd166', price: 500, desc: '加速 +6%', mods: { accel: 0.06 } },
  { id: 'grip1', name: '转向强化', icon: '转', color: '#8fe0ff', price: 350, desc: '转向抓地 +6%', mods: { grip: 0.06 } },
  { id: 'grip2', name: '底盘调校', icon: '转', color: '#8fe0ff', price: 600, desc: '转向抓地 +8%', mods: { grip: 0.08 } },
  { id: 'grip3', name: '转向助力', icon: '转', color: '#8fe0ff', price: 300, desc: '转向抓地 +5%', mods: { grip: 0.05 } },
  { id: 'tire1', name: '抓地轮胎', icon: '胎', color: '#a8ff9e', price: 500, desc: '轮胎抓地 +8%', mods: { grip: 0.08 } },
  { id: 'tire2', name: '赛道级胎', icon: '胎', color: '#a8ff9e', price: 750, desc: '轮胎抓地 +10%', mods: { grip: 0.1 } },
  { id: 'drift1', name: '漂移稳定', icon: '漂', color: '#ff9ecd', price: 500, desc: '漂移抓地 +10%', mods: { drift: 0.1 } },
  { id: 'drift2', name: '漂移精准', icon: '漂', color: '#ff9ecd', price: 700, desc: '漂移转向 +12%', mods: { drift: 0.12 } },
  { id: 'stable1', name: '车身稳定', icon: '稳', color: '#9ccaff', price: 400, desc: '打滑概率 -10%', mods: { stability: 0.1 } },
  { id: 'stable2', name: '防滑胎', icon: '稳', color: '#9ccaff', price: 700, desc: '打滑概率 -15%', mods: { stability: 0.15 } },
  { id: 'stable3', name: '稳定尾翼', icon: '稳', color: '#9ccaff', price: 650, desc: '稳定 +8% / 极速 +3%', mods: { stability: 0.08, speed: 0.03 } },
  { id: 'aero', name: '空气动力学套件', icon: '空', color: '#c0a8ff', price: 800, desc: '极速 +4% / 稳定 +3%', mods: { speed: 0.04, stability: 0.03 } },
  { id: 'light', name: '轻量化套件', icon: '轻', color: '#ffb38a', price: 550, desc: '加速 +4% / 抓地 +3%', mods: { accel: 0.04, grip: 0.03 } },
  { id: 'allround', name: '全属性强化', icon: '全', color: '#6ff0c0', price: 1200, desc: '极速 / 抓地 / 加速各 +3%', mods: { speed: 0.03, grip: 0.03, accel: 0.03 } },
  { id: 'shield', name: '护盾', icon: '盾', color: '#ffe066', price: 1500, desc: '撞墙不掉速（反弹保留速度）', mods: { shield: true } },
];

export function aggregateMods(owned) {
  const total = { speed: 0, accel: 0, grip: 0, drift: 0, stability: 0, shield: false };
  for (const item of SHOP_ITEMS) {
    if (!owned.includes(item.id)) continue;
    const m = item.mods;
    total.speed += m.speed || 0;
    total.accel += m.accel || 0;
    total.grip += m.grip || 0;
    total.drift += m.drift || 0;
    total.stability += m.stability || 0;
    if (m.shield) total.shield = true;
  }
  return {
    speed: Math.min(0.12, total.speed),
    accel: Math.min(0.2, total.accel),
    grip: Math.min(0.2, total.grip),
    drift: Math.min(0.25, total.drift),
    stability: Math.min(0.35, total.stability),
    shield: total.shield,
  };
}
