import * as THREE from 'three';

/**
 * 远景地标：低模、少量 draw call，只放在赛道场景外围（不参与净距审计）。
 * 由「场景搭配」的地标维度选择，配色取自当前赛道调色板，避免和地貌打架。
 */

// 地标只建一次、随赛道一起释放：材质不复用，避免被 Track.dispose 释放后又被下一个场景引用
function mat(color) {
  return new THREE.MeshLambertMaterial({ color });
}

function put(g, geo, color, x, y, z, ry = 0, rx = 0) {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, 0);
  g.add(m);
  return m;
}

const box = (g, w, h, d, x, y, z, color, ry) =>
  put(g, new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, ry);

/** 长城：一段带垛口的城墙，沿缓弧展开 */
function buildWall(pal) {
  const g = new THREE.Group();
  const body = pal.structureDark || '#8f979e';
  const top = pal.structure || '#d5dade';
  for (let i = 0; i < 6; i++) {
    const t = (i - 2.5) * 0.34;
    const x = Math.sin(t) * 90;
    const z = Math.cos(t) * 34 - 34;
    box(g, 40, 12, 7, x, 0, z, body, -t);
    box(g, 6, 3.5, 8, x - 14, 12, z, top, -t);
    box(g, 6, 3.5, 8, x + 14, 12, z, top, -t);
    if (i % 2 === 0) box(g, 15, 20, 15, x, 0, z + (i < 3 ? 6 : -6), top, -t);
  }
  return g;
}

/** 金字塔：一大两小，四棱锥 */
function buildPyramid(pal) {
  const g = new THREE.Group();
  const stone = pal.sand || pal.rock || '#c9ae78';
  const dark = pal.rockDark || '#8d6b44';
  const cone = (r, h, x, z, color) =>
    put(g, new THREE.ConeGeometry(r, h, 4), color, x, h / 2, z, Math.PI / 4);
  cone(78, 96, 0, 0, stone);
  cone(42, 54, 104, 46, dark);
  cone(30, 40, -96, -58, dark);
  return g;
}

/** 铁塔：四段收分塔身 + 塔尖 */
function buildTower(pal) {
  const g = new THREE.Group();
  const c = pal.structureDark || '#8f979e';
  const c2 = pal.structure || '#d5dade';
  let y = 0;
  const seg = [[30, 46], [21, 38], [13, 32], [6, 24]];
  for (let i = 0; i < seg.length; i++) {
    const [r, h] = seg[i];
    put(g, new THREE.CylinderGeometry(r * 0.62, r, h, 4), i % 2 ? c2 : c, 0, y + h / 2, 0, Math.PI / 4);
    y += h;
  }
  box(g, 22, 5, 22, 0, 62, 0, c2);
  put(g, new THREE.ConeGeometry(3.4, 26, 4), c, 0, y + 13, 0, Math.PI / 4);
  return g;
}

/** 雪峰：锥形山体 + 雪帽 */
function buildFuji(pal) {
  const g = new THREE.Group();
  const rock = pal.rock || '#8b8377';
  const snow = pal.snow || '#f5fafd';
  put(g, new THREE.ConeGeometry(140, 178, 20), rock, 0, 89, 0);
  put(g, new THREE.ConeGeometry(62, 58, 20), snow, 0, 149, 0);
  put(g, new THREE.ConeGeometry(120, 30, 20), pal.rockDark || '#6b645b', 0, 15, 0);
  return g;
}

/** 自由女神：台座 + 身躯 + 举臂火炬 */
function buildStatue(pal) {
  const g = new THREE.Group();
  const copper = '#6f9184';
  const stone = pal.structure || '#d5dade';
  box(g, 34, 24, 34, 0, 0, 0, stone);
  box(g, 24, 10, 24, 0, 24, 0, pal.structureDark || '#8f979e');
  put(g, new THREE.CylinderGeometry(7, 12, 46, 10), copper, 0, 34 + 23, 0);
  put(g, new THREE.SphereGeometry(7, 12, 10), copper, 0, 34 + 46 + 7, 0);
  box(g, 5, 30, 5, -9, 34 + 40, 0, copper, 0);
  put(g, new THREE.ConeGeometry(4.2, 9, 8), '#ffcf6a', -9, 34 + 70 + 4.5, 0);
  return g;
}

/** 穹顶宫殿：主体 + 洋葱顶 + 四角宣礼塔 */
function buildTaj(pal) {
  const g = new THREE.Group();
  const stone = pal.structure || '#e8e2d6';
  const dark = pal.structureDark || '#b0a898';
  box(g, 70, 26, 70, 0, 0, 0, stone);
  box(g, 44, 30, 44, 0, 26, 0, stone);
  put(g, new THREE.SphereGeometry(23, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, 56, 0);
  put(g, new THREE.ConeGeometry(4, 12, 10), dark, 0, 56 + 23, 0);
  for (const sx of [-40, 40]) {
    for (const sz of [-40, 40]) {
      put(g, new THREE.CylinderGeometry(3.6, 4.2, 56, 8), stone, sx, 28, sz);
      put(g, new THREE.ConeGeometry(4.6, 9, 8), dark, sx, 60, sz);
    }
  }
  return g;
}

const BUILDERS = {
  wall: buildWall,
  pyramid: buildPyramid,
  tower: buildTower,
  fuji: buildFuji,
  statue: buildStatue,
  taj: buildTaj,
};

/**
 * @param {string} id 地标 id（'' / 未知 id 返回 null）
 * @param {{pal:Object, cx:number, cz:number, radius:number, seed:number}} opts
 */
export function buildLandmark(id, opts) {
  const fn = BUILDERS[id];
  if (!fn) return null;
  const o = opts || {};
  const g = fn(o.pal || {});
  const seed = o.seed || 1;
  const az = ((seed % 360) / 180) * Math.PI;
  // 放在场景外围：比赛道包围半径再远一截，同时保证在相机远裁剪面内
  const d = Math.min(1200, Math.max(280, (o.radius || 200) * 1.35 + 190));
  const k = Math.min(1.8, Math.max(0.7, d / 650));
  g.scale.setScalar(k);
  g.position.set((o.cx || 0) + Math.cos(az) * d, 0, (o.cz || 0) + Math.sin(az) * d);
  g.rotation.y = -az + Math.PI / 2;
  g.name = 'landmark-' + id;
  return g;
}
