

/** 自绘赛道：鼠标拖拽画中心线，松开自动闭合，禁止赛道与自身交叉或贴太近 */

const MIN_POINTS = 4;
const MIN_GAP_PX = 34; // 约 30m
const MIN_SPAN = 170;
const WORLD_PER_PX = 0.9;

function segDist(a, b, c, d) {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = d.x - c.x;
  const vy = d.y - c.y;
  const wx = a.x - c.x;
  const wy = a.y - c.y;
  const a1 = ux * ux + uy * uy;
  const b1 = ux * vx + uy * vy;
  const c1 = vx * vx + vy * vy;
  const d1 = ux * wx + uy * wy;
  const e1 = vx * wx + vy * wy;
  const den = a1 * c1 - b1 * b1;
  let s = 0;
  let t = 0;
  if (den > 1e-9) {
    s = Math.max(0, Math.min(1, (b1 * e1 - c1 * d1) / den));
    t = (b1 * s + e1) / c1;
    if (t < 0) {
      t = 0;
      s = Math.max(0, Math.min(1, -d1 / a1));
    } else if (t > 1) {
      t = 1;
      s = Math.max(0, Math.min(1, (b1 - d1) / a1));
    }
  } else {
    s = 0;
    t = c1 > 1e-9 ? Math.max(0, Math.min(1, e1 / c1)) : 0;
  }
  const px = a.x + ux * s;
  const py = a.y + uy * s;
  const qx = c.x + vx * t;
  const qy = c.y + vy * t;
  return Math.hypot(px - qx, py - qy);
}

/**
 * 自交 / 贴太近检测：任意两条非相邻中心线段间距小于 MIN_GAP_PX 即判为无效。
 *
 * 路面、路肩、围墙、护栏都是「中心线沿法线平移 ±半宽」放样出来的，
 * 一旦两段中心线间距小于路宽（实际渲染 23m）加两侧围墙，条带就会互相插进去：
 * 三角形翻转 + 共面深度相等 + 阴影采样错乱，屏幕上就是一块黑条。
 * 这里在生成赛道前直接拦掉，避免画出这种地图。
 */
function tooClose(points, closed) {
  const loop = closed ? points.concat([points[0]]) : points;
  const segs = loop.length - 1;
  for (let i = 0; i < segs; i++) {
    for (let j = i + 2; j < segs; j++) {
      // 闭环里首段与末段原本就相邻，不算自交
      if (closed && i === 0 && j === segs - 1) continue;
      if (segDist(loop[i], loop[i + 1], loop[j], loop[j + 1]) < MIN_GAP_PX) return true;
    }
  }
  return false;
}

export class TrackEditor {
  constructor({ overlay, canvas, status, onDone, onCancel }) {
    this.overlay = overlay;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.statusEl = status;
    this.onDone = onDone;
    this.onCancel = onCancel;

    this.points = [];
    this.drawing = false;
    this.done = false;
    // 起点选择：闭环 = 沿赛道比例（起终点同一点）；开放 = 起点放在首端还是末端
    this.startFrac = null;
    this.startAtTail = false;
    this.pickStart = false;

    this._bind();
  }

  _bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (this.done) return;
      e.preventDefault();
      // 点选起点模式：这次点击只用来选起点，不重新绘制
      if (this.pickStart && this.points.length >= 2) {
        this._applyStartPick(this._pos(e));
        return;
      }
      c.setPointerCapture(e.pointerId);
      this.drawing = true;
      this.points = [this._pos(e)];
      this.startFrac = null;
      this.startAtTail = false;
      this._draw();
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.drawing) return;
      const p = this._pos(e);
      const last = this.points[this.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 3) {
        this.points.push(p);
        this._draw();
      }
    });
    const end = () => {
      if (!this.drawing) return;
      this.drawing = false;
      this._draw(true);
      if (this.points.length < MIN_POINTS) {
        this._setStatus('轨迹太短了，请重新绘制', true);
      } else if (!this.opts || this.opts.closed !== false) {
        this._setStatus('已闭合，点击「完成并开赛」，或继续重新绘制');
      } else {
        this._setStatus('已绘制完成：起点为第一个点，终点为最后一个点，点击「完成并开赛」');
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * this.canvas.width,
      y: ((e.clientY - r.top) / r.height) * this.canvas.height,
    };
  }

  _isClosed() {
    return !this.opts || this.opts.closed !== false;
  }

  _hint() {
    return this._isClosed()
      ? '按住鼠标左键绘制赛道，松开自动闭合；可点「选择起点」在赛道上指定起终点位置'
      : '按住鼠标左键绘制赛道；可点「选择起点」在首/末端之间切换起点与终点';
  }

  /** 进入"点选起点"模式，下一次点击决定起点位置 */
  requestStartPick() {
    if (this.points.length < 2) {
      this._setStatus('请先绘制赛道，再选择起点', true);
      return;
    }
    this.pickStart = true;
    this.canvas.style.cursor = 'crosshair';
    this._setStatus(this._isClosed()
      ? '在赛道上点击：设为起点（闭环起终点一致）'
      : '点击靠近某一端：把起点放在那一端');
    this._draw(true);
  }

  /** 把点击位置换算成起点：闭环按沿线比例，开放按最近的一端 */
  _applyStartPick(pos) {
    this.pickStart = false;
    this.canvas.style.cursor = '';
    if (this._isClosed()) {
      const hit = this._nearestOnPath(pos.x, pos.y);
      if (hit) {
        this.startFrac = hit.frac;
        this._setStatus(`起点已设在赛道 ${(hit.frac * 100).toFixed(0)}% 处（闭环：起点=终点）`);
      }
    } else {
      const pts = this.points;
      const first = pts[0];
      const last = pts[pts.length - 1];
      const d0 = Math.hypot(pos.x - first.x, pos.y - first.y);
      const d1 = Math.hypot(pos.x - last.x, pos.y - last.y);
      this.startAtTail = d1 < d0;
      this._setStatus(this.startAtTail
        ? '起点设在末端（原终点变起点，行驶方向反转）'
        : '起点设在首端（保持绘制方向）');
    }
    this._draw(true);
  }

  /** 点到折线的最短距离，返回沿线 0~1 的比例 */
  _nearestOnPath(px, py) {
    const pts = this.points;
    if (pts.length < 2) return null;
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      segs.push(d);
      total += d;
    }
    let best = null;
    let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 1e-6 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
      if (!best || d < best.dist) {
        best = { dist: d, frac: total > 0 ? (acc + segs[i] * t) / total : 0 };
      }
      acc += segs[i];
    }
    return best;
  }

  /** 起点在画布上的位置（闭环按比例插值；开放取首/末端） */
  _startPoint() {
    const pts = this.points;
    if (pts.length < 2) return null;
    if (!this._isClosed()) return this.startAtTail ? pts[pts.length - 1] : pts[0];
    if (!Number.isFinite(this.startFrac)) return pts[0];
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      segs.push(d);
      total += d;
    }
    let target = this.startFrac * total;
    for (let i = 0; i < segs.length; i++) {
      if (target <= segs[i] || i === segs.length - 1) {
        const t = segs[i] > 1e-6 ? Math.min(1, target / segs[i]) : 0;
        return {
          x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
          y: pts[i].y + (pts[i + 1].y - pts[i].y) * t,
        };
      }
      target -= segs[i];
    }
    return pts[0];
  }

  open() {
    this.overlay.classList.remove('hidden');
    this.done = false;
    this.points = [];
    this.drawing = false;
    this.startFrac = null;
    this.startAtTail = false;
    this.pickStart = false;
    this.canvas.style.cursor = '';
    this._setStatus(this._hint());
    this._draw();
  }

  close() {
    this.overlay.classList.add('hidden');
    this.drawing = false;
  }

  clear() {
    this.points = [];
    this.done = false;
    this.startFrac = null;
    this.startAtTail = false;
    this.pickStart = false;
    this.canvas.style.cursor = '';
    this._setStatus(this._hint());
    this._draw();
  }

  /** 选项改变后刷新提示与预览 */
  refresh() {
    this._setStatus(this._hint());
    this._draw(true);
  }

  _setStatus(text, warn = false) {
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('warn', warn);
  }

  _draw(closed = false) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0a1512';
    ctx.fillRect(0, 0, W, H);

    // 网格
    ctx.strokeStyle = 'rgba(120,200,220,0.07)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    if (this.points.length < 2) return;

    const path = new Path2D();
    path.moveTo(this.points[0].x, this.points[0].y);
    for (let i = 1; i < this.points.length; i++) path.lineTo(this.points[i].x, this.points[i].y);
    if ((closed || !this.drawing) && (!this.opts || this.opts.closed !== false)) path.closePath();

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(53, 224, 255, 0.18)';
    ctx.lineWidth = 26;
    ctx.stroke(path);
    ctx.strokeStyle = '#35e0ff';
    ctx.lineWidth = 3;
    ctx.stroke(path);

    // 起点（闭环=起终点同一点；开放=所选的那一端）
    const sp = this._startPoint() || this.points[0];
    const picked = Number.isFinite(this.startFrac) || this.startAtTail;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, picked ? 9 : 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    if (picked) {
      ctx.strokeStyle = '#0a1512';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(this._isClosed() ? '起/终' : '起点', sp.x + 13, sp.y - 11);
    }
  }

  setOptions(opts) {
    this.opts = opts || {};
  }

  /** 校验并返回赛道定义，失败返回 null */
  finish() {
    if (this.points.length < 4) {
      this._setStatus('至少需要 4 个节点', true);
      return null;
    }

    const opts = this.opts || {};
    const closed = opts.closed !== false;
    const laps = Math.max(1, Math.min(5, opts.laps || 2));
    const gateCount = Math.max(0, Math.min(5, opts.gates === undefined ? 3 : opts.gates));

    const src = closed ? this.points.concat([this.points[0]]) : this.points;
    const seg = [];
    let total = 0;
    for (let i = 0; i < src.length - 1; i++) {
      const d = Math.hypot(src[i + 1].x - src[i].x, src[i + 1].y - src[i].y);
      seg.push(d);
      total += d;
    }
    if (total < 60) {
      this._setStatus('轨迹太小了，请画大一点', true);
      return null;
    }

    const n = Math.max(closed ? 8 : 6, Math.min(64, Math.round(total / 40)));
    const step = total / n;
    const samples = [];
    let si = 0;
    let acc = 0;
    for (let k = 0; k < n; k++) {
      const target = k * step;
      while (si < seg.length - 1 && acc + seg[si] < target) {
        acc += seg[si];
        si++;
      }
      const t = seg[si] > 1e-6 ? Math.min(1, (target - acc) / seg[si]) : 0;
      const a = src[si];
      const b = src[si + 1];
      samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    if (!closed) {
      const last = this.points[this.points.length - 1];
      samples.push({ x: last.x, y: last.y });
    }

    // 自交 / 贴太近校验：放样后的路面会重叠，渲染出黑条，直接拒绝生成
    if (tooClose(samples, closed)) {
      this._setStatus('赛道有贴太近或自交的路段，请把两段路拉开（约 30m 以上）或把弯画大一点', true);
      return null;
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of samples) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const points = samples.map((p) => [
      Math.round((p.x - cx) * WORLD_PER_PX * 10) / 10,
      Math.round((p.y - cy) * WORLD_PER_PX * 10) / 10,
    ]);
    // 开放赛道：玩家点选末端作为起点 → 反转点序，起点变成原来的终点
    if (!closed && this.startAtTail) points.reverse();

    this.done = true;
    this._setStatus('赛道有效，正在生成…');
    return {
      id: `custom-${Date.now()}`,
      name: closed ? '自定义赛道' : '自定义赛道 · 点对点',
      subtitle: closed ? '玩家绘制 · 闭环' : '玩家绘制 · 非闭环',
      difficulty: 3,
      width: 26,
      laps: closed ? laps : 1,
      closed,
      scale: 1,
      smooth: closed ? 2500 : 0,
      gateFractions: Array.from({ length: gateCount }, (_, i) => (i + 1) / (gateCount + 1)),
      custom: true,
      // 闭环：起终点同一点，可指定沿线比例；开放：起点已通过反转点序确定
      startFrac: closed && Number.isFinite(this.startFrac) ? this.startFrac : null,
      points,
    };
  }
}
