import * as THREE from 'three';

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** 漂移痕迹（地面胎痕）+ 白烟 */
export class DriftEffects {
  constructor(scene) {
    this.maxSkid = 420;
    this.skidIndex = 0;

    this.skidPos = new Float32Array(this.maxSkid * 4 * 3);
    for (let i = 0; i < this.skidPos.length; i += 3) this.skidPos[i + 1] = -60;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3));
    const idx = [];
    for (let i = 0; i < this.maxSkid; i++) {
      const b = i * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    geo.setIndex(idx);
    this.skidGeo = geo;
    this.skidMesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0x0d1015,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.skidMesh.frustumCulled = false;
    // 顶点自身带世界高度（立体赛道），网格整体不再抬 0.078
    this.skidMesh.position.y = 0;
    this.skidMesh.renderOrder = 3;
    scene.add(this.skidMesh);

    // 白烟
    this.tex = smokeTexture();
    this.pool = [];
    // 每个 Sprite 都是一次独立绘制：高档 22 个，中/低档由画质档位削减
    const smokeCount = (globalThis.__RACE_QUALITY && globalThis.__RACE_QUALITY.smokePerEmitter) || 22;
    for (let i = 0; i < smokeCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.tex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      scene.add(sprite);
      this.pool.push({ sprite, life: 0, max: 1, vx: 0, vz: 0 });
    }
    this.smokeIndex = 0;
    this.smokeTimer = 0;
    this.lastSkid = { x: 1e9, z: 1e9 };
  }

  reset() {
    for (let i = 0; i < this.skidPos.length; i += 3) this.skidPos[i + 1] = -60;
    this.skidGeo.attributes.position.needsUpdate = true;
    this.skidIndex = 0;
    this.lastSkid = { x: 1e9, z: 1e9 };
    this.smokeTimer = 0;
    for (const p of this.pool) {
      p.life = 0;
      p.sprite.visible = false;
      p.sprite.material.opacity = 0;
    }
  }

  update(dt, car) {
    const speed = car ? Math.abs(car.groundSpeed ?? car.speed) : 0;
    // 抓地跑法不会进入 drifting，但手刹造成的横向侧滑同样需要白烟反馈。
    const gripHandbrakeSlide = car && car.driveMode === 'grip'
      && car.prevHandbrake && car.sliding && (car.slipDeg || 0) > 5;
    const active = car && speed > 6
      && (car.drifting || car.slipping || car.lostControl || gripHandbrakeSlide);
    if (active) {
      this._laySkid(car);
      // 车身摆角 8°~50° 映射为 0~1：摆角越大，白烟喷得越密、越浓、越大。
      const swing = Math.max(0, Math.min(1, ((car.slipDeg || 0) - 8) / 42));
      const interval = 0.105 - swing * 0.06;
      this.smokeTimer += dt;
      while (this.smokeTimer >= interval) {
        this.smokeTimer -= interval;
        this._spawnSmoke(car, swing);
      }
    } else {
      this.smokeTimer = 0;
      this.lastSkid = { x: 1e9, z: 1e9 };
    }
    this._updateSmoke(dt);
  }

  _laySkid(car) {
    const dx = car.x - this.lastSkid.x;
    const dz = car.z - this.lastSkid.z;
    if (dx * dx + dz * dz < 0.55) return;
    this.lastSkid = { x: car.x, z: car.z };

    const hx = Math.cos(car.heading);
    const hz = Math.sin(car.heading);
    const nx = -hz;
    const nz = hx;
    const bx = car.x - hx * 1.7;
    const bz = car.z - hz * 1.7;

    for (const side of [-1.15, 1.15]) {
      const cx = bx + nx * side;
      const cz = bz + nz * side;
      const i = this.skidIndex % this.maxSkid;
      const o = i * 12;
      const pts = [
        [cx - hx * 0.5 - nx * 0.24, cz - hz * 0.5 - nz * 0.24],
        [cx - hx * 0.5 + nx * 0.24, cz - hz * 0.5 + nz * 0.24],
        [cx + hx * 0.5 + nx * 0.24, cz + hz * 0.5 + nz * 0.24],
        [cx + hx * 0.5 - nx * 0.24, cz + hz * 0.5 - nz * 0.24],
      ];
      // 胎痕贴着当前路面高度，坡道上不会陷进地里或浮在空中
      const y = (car.y || 0) + 0.078;
      for (let k = 0; k < 4; k++) {
        this.skidPos[o + k * 3] = pts[k][0];
        this.skidPos[o + k * 3 + 1] = y;
        this.skidPos[o + k * 3 + 2] = pts[k][1];
      }
      this.skidIndex++;
    }
    this.skidGeo.attributes.position.needsUpdate = true;
  }

  _spawnSmoke(car, swing) {
    const hx = Math.cos(car.heading);
    const hz = Math.sin(car.heading);
    const nx = -hz;
    const nz = hx;
    const side = Math.random() < 0.5 ? -0.95 : 0.95;
    const bx = car.x - hx * 1.7 + nx * side;
    const bz = car.z - hz * 1.7 + nz * side;

    const p = this.pool[this.smokeIndex % this.pool.length];
    this.smokeIndex++;
    p.max = 0.7 + Math.random() * 0.4;
    p.life = p.max;
    p.vx = (Math.random() - 0.5) * 3;
    p.vz = (Math.random() - 0.5) * 3;
    p.alpha = 0.22 + swing * 0.20;
    p.size = (0.85 + swing * 0.45) * (0.92 + Math.random() * 0.16);
    // 白烟贴着轮胎散开，避免升到车窗高度挡住车头与车身轮廓
    p.sprite.position.set(bx, (car.y || 0) + 0.55, bz);
    p.sprite.scale.setScalar(2.2 * p.size);
    p.sprite.material.opacity = p.alpha;
    p.sprite.visible = true;
  }

  _updateSmoke(dt) {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        p.sprite.material.opacity = 0;
        continue;
      }
      const k = p.life / p.max;
      p.sprite.material.opacity = p.alpha * k;
      const s = (2.2 + (1 - k) * 3.2) * p.size;
      p.sprite.scale.setScalar(s);
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.z += p.vz * dt;
    }
  }
}
