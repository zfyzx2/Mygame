

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * AI 车手：沿预计算速度曲线行驶，瞄准前方行车线，
 * 使用与玩家完全相同的物理，因此同样受抓地力与围墙约束。
 */
export class AIController {
  constructor(track, paceBase = 0.9) {
    this.track = track;
    this.paceBase = paceBase;
    this.stuck = 0;
    this.reverseTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.lastInput = { throttle: 0, brake: 0, steer: 0 };
  }

  reset() {
    this.stuck = 0;
    this.reverseTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
  }

  update(dt, car, player, elapsed) {
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      this.lastInput = { throttle: 0, brake: 1, steer: 0 };
      return this.lastInput;
    }

    const s = car.s;
    const v = car.speed;

    // 目标速度：速度曲线 × 车辆抓地系数 × 节奏系数
    const gripScale = Math.sqrt((car.spec.grip || 18) / 18);
    let pace = this.paceBase + Math.sin(this.phase + elapsed * 0.55) * 0.015;
    if (player) {
      const gap = car.traveled - player.traveled;
      if (gap < -70) pace += 0.04;
      else if (gap > 70) pace -= 0.035;
    }
    const top = car.spec.maxSpeed || 58;
    const targetV = Math.min(top, this.track.speedAt(s + 2 + v * 0.12) * gripScale * pace);

    // 瞄准前方行车线
    const look = 6 + v * 0.3;
    const aim = this.track.pointAt(s + look, this.track.racingOffsetAt(s + look));
    const desired = Math.atan2(aim.z - car.z, aim.x - car.x);
    const diff = wrapAngle(desired - car.heading);
    const steer = clamp(diff * 2.4, -1, 1);

    let throttle = 0;
    let brake = 0;
    if (v < targetV - 0.5) throttle = 1;
    else if (v > targetV + 1.5) brake = 1;
    if (Math.abs(diff) > 0.6 && v > 15) {
      throttle = 0;
      brake = 1;
    }

    // 卡住自救
    if (v < 1.2) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.5) {
      this.reverseTimer = 0.85;
      this.stuck = 0;
    }

    this.lastInput = { throttle, brake, steer };
    return this.lastInput;
  }
}
