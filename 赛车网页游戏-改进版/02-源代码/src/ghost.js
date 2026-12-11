import * as THREE from 'three';
import { buildCarModel } from './car.js';

// ---------------- 虚拟车（最佳圈幽灵） ----------------
// 只记录"单圈"轨迹：t（圈内秒数）, x, z, y, heading, pitch。
// 存储按赛道 key 分条保存：内置、AI 生成、自绘赛道都用 def.id。
// 自绘赛道在完成后会存入「我的地图」，id 随之固定；生成赛道 id 含随机种子，同样稳定。

const STORE_KEY = 'race_ghostRecords';
const VERSION = 1;
const MAX_RECORDS = 30;
export const GHOST_HZ = 20;
export const GHOST_SAMPLE_INTERVAL = 1 / GHOST_HZ;

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

let cache = null;

function readStore() {
  if (cache) return cache;
  cache = { v: VERSION, records: {} };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return cache;
    const data = JSON.parse(raw);
    if (data && data.v === VERSION && data.records && typeof data.records === 'object') {
      cache = data;
    }
  } catch (e) {
    // 数据损坏或存储不可用：按无纪录处理，不影响比赛
  }
  return cache;
}

function writeStore() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(cache));
  } catch (e) {
    // 配额超限时保持本次会话可用即可，不抛错中断比赛
  }
}

/** 所有赛道都按 def.id 返回稳定 key；漂移/抓地分开存 */
export function ghostKeyForDef(def, mode) {
  if (!def || !def.id) return null;
  return 'builtin:' + def.id + (mode === 'grip' ? '|grip' : '|drift');
}

export function getGhostRecord(key) {
  if (!key) return null;
  const rec = readStore().records[key];
  if (!rec || !Array.isArray(rec.frames) || rec.frames.length < 2) return null;
  if (!Number.isFinite(rec.lapTime)) return null;
  const ok = rec.frames.every((f) => Array.isArray(f) && f.length >= 5 && Number.isFinite(f[0]));
  return ok ? rec : null;
}

export function saveGhostRecord(key, record) {
  if (!key || !record) return;
  const data = readStore();
  data.records[key] = record;
  pruneRecords(data);
  writeStore();
}

/** 整场比赛（多圈连跑）的 key：圈数与玩法都不同则不能互相回放 */
export function raceKeyForDef(def, laps, mode) {
  if (!def || !def.id) return null;
  return 'race:' + def.id + ':laps' + (laps || def.laps || 1) + (mode === 'grip' ? '|grip' : '|drift');
}

/** 读取整场最佳纪录（frames 的 t 为起跑后的绝对秒数） */
export function getRaceRecord(key) {
  if (!key) return null;
  const rec = readStore().records[key];
  if (!rec || !Array.isArray(rec.frames) || rec.frames.length < 2) return null;
  if (!Number.isFinite(rec.raceTime)) return null;
  const ok = rec.frames.every((f) => Array.isArray(f) && f.length >= 5 && Number.isFinite(f[0]));
  return ok ? rec : null;
}

export function saveRaceRecord(key, record) {
  if (!key || !record) return;
  const data = readStore();
  data.records[key] = record;
  pruneRecords(data);
  writeStore();
}

/** 超出上限时按创建时间淘汰最旧的记录 */
function pruneRecords(data) {
  const keys = Object.keys(data.records);
  if (keys.length <= MAX_RECORDS) return;
  keys.sort((a, b) => (data.records[a].createdAt || 0) - (data.records[b].createdAt || 0));
  while (keys.length > MAX_RECORDS) delete data.records[keys.shift()];
}

// ---------------- 录制 ----------------
export class GhostRecorder {
  constructor(hz = GHOST_HZ) {
    this.hz = hz;
    this.interval = 1 / hz;
    this.frames = [];
    this.active = false;
    this.t0 = 0;
    this.lastT = -Infinity;
  }

  /** 从指定比赛时间开始录制新的一圈 */
  begin(t, car) {
    this.frames = [];
    this.active = true;
    this.t0 = t;
    this.lastT = -Infinity;
    this.sample(t, car);
  }

  sample(t, car) {
    if (!this.active || !car) return;
    if (t - this.lastT < this.interval - 1e-4) return;
    this.lastT = t;
    this.frames.push([
      r2(t - this.t0),
      r2(car.x),
      r2(car.z),
      r2(car.y || 0),
      r3(car.heading),
      r3(car.pitch || 0),
    ]);
  }

  /** 结束本圈录制并返回纪录；过线时补一帧终点位置 */
  finish(lapTime, car, t) {
    const wasActive = this.active;
    this.active = false;
    if (!wasActive) {
      this.frames = [];
      return null;
    }
    if (car) {
      const rel = Math.max(0, t - this.t0);
      const last = this.frames[this.frames.length - 1];
      if (!last || rel - last[0] > 0.02) {
        this.frames.push([
          r2(rel),
          r2(car.x),
          r2(car.z),
          r2(car.y || 0),
          r3(car.heading),
          r3(car.pitch || 0),
        ]);
      }
    }
    if (this.frames.length < 2) {
      this.frames = [];
      return null;
    }
    return {
      lapTime: r2(lapTime),
      createdAt: Date.now(),
      hz: this.hz,
      frames: this.frames,
    };
  }

  cancel() {
    this.active = false;
    this.frames = [];
  }
}

// ---------------- 回放 ----------------
/** 把普通车模改成「淡车身 + 同色柔光轮廓」的幽灵外观，并隐藏假阴影 */
function tuneGhostMesh(mesh) {
  mesh.traverse((obj) => {
    if (!obj.isMesh) return;
    // 幽灵只是半透明轮廓：既不需要投影（省一整台车模的阴影渲染），也不接收阴影
    obj.castShadow = false;
    obj.receiveShadow = false;
    const mat = obj.material;
    if (!mat) return;
    // 车模底部的假阴影是黑色半透明圆，幽灵不需要它
    if (mat.isMeshBasicMaterial && mat.color && mat.color.getHex() === 0x000000 && mat.opacity < 0.5) {
      obj.visible = false;
      return;
    }
    const list = Array.isArray(mat) ? mat : [mat];
    const cloned = list.map((m) => {
      const c = m.clone();
      c.transparent = true;
      c.opacity = 0.16;          // 车身只留很淡的一层，主要靠轮廓辨识
      c.depthWrite = false;
      // 保留原车配色：自发光也用车身色，暗环境下轮廓仍然可见
      if (c.emissive && c.color) {
        c.emissive.copy(c.color);
        c.emissiveIntensity = 0.35;
      }
      return c;
    });
    obj.material = Array.isArray(mat) ? cloned : cloned[0];

    // 同色轮廓线 + 加色混合：边缘发亮，远看是一圈柔和的光晕轮廓
    try {
      const edges = new THREE.EdgesGeometry(obj.geometry, 28);
      const base = list[0] && list[0].color ? list[0].color : new THREE.Color(0xffffff);
      const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({
        color: base.clone(),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        // 起步时幽灵与本车完全重叠，关闭深度测试才能看见轮廓
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }));
      line.renderOrder = 3;
      obj.add(line);
    } catch (e) {
      // 个别几何体无法生成边线时跳过，不影响回放
    }
  });
  mesh.renderOrder = 2;
  return mesh;
}

export function makeGhostMesh(spec) {
  // 中/低画质下幽灵车不用真实高模：它只是 16% 透明的轮廓，
  // 用程序化车身照样能看出走线，却能省掉一整台十万面车模的绘制。
  const Q = globalThis.__RACE_QUALITY;
  const useReal = !Q || Q.realGhostModel !== false;
  const mesh = buildCarModel(spec.color, spec.accent, spec.type, useReal ? spec.id : null, spec.variant);
  return tuneGhostMesh(mesh);
}

export class GhostPlayer {
  constructor(scene, makeMesh) {
    this.scene = scene;
    this.makeMesh = makeMesh;
    this.mesh = null;
    this.record = null;
    this.index = 0;
    this.enabled = true;
  }

  setRecord(record) {
    this.record = record;
    this.index = 0;
    this._disposeMesh();
    if (!record || !this.makeMesh) return;
    const mesh = this.makeMesh();
    if (!mesh) return;
    mesh.visible = false;
    this.scene.add(mesh);
    this.mesh = mesh;
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) this.hide();
  }

  hide() {
    if (this.mesh) this.mesh.visible = false;
  }

  /** t：当前圈已跑秒数；show 为 false 时隐藏 */
  update(t, show) {
    if (!this.mesh || !this.record || !this.enabled || !show) {
      this.hide();
      return;
    }
    const frames = this.record.frames;
    const last = frames[frames.length - 1];
    if (t < 0 || t > last[0] + 0.05) {
      this.hide();
      return;
    }

    let i = this.index;
    if (i >= frames.length - 1 || frames[i][0] > t) i = 0;
    while (i < frames.length - 2 && frames[i + 1][0] <= t) i += 1;
    this.index = i;

    const a = frames[i];
    const b = frames[Math.min(i + 1, frames.length - 1)];
    const span = b[0] - a[0];
    const k = span > 1e-6 ? Math.min(1, Math.max(0, (t - a[0]) / span)) : 0;

    let dh = (b[4] || 0) - (a[4] || 0);
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    const heading = (a[4] || 0) + dh * k;
    const pitch = (a[5] || 0) + ((b[5] || 0) - (a[5] || 0)) * k;

    this.mesh.position.set(
      a[1] + (b[1] - a[1]) * k,
      a[3] + (b[3] - a[3]) * k,
      a[2] + (b[2] - a[2]) * k
    );
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = -heading;
    this.mesh.rotation.z = pitch;
    this.mesh.visible = true;
  }

  _disposeMesh() {
    const mesh = this.mesh;
    this.mesh = null;
    if (!mesh) return;
    const geos = new Set();
    const mats = new Set();
    mesh.traverse((obj) => {
      if (obj.geometry) geos.add(obj.geometry);
      if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
      else if (obj.material) mats.add(obj.material);
    });
    if (mesh.parent) mesh.parent.remove(mesh);
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }
}
