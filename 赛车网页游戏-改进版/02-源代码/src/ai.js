

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * AI 车手：沿预计算速度曲线行驶，瞄准前方行车线，
 * 使用与玩家完全相同的物理，因此同样受抓地力与围墙约束。
 *
 * level 为 1~7 难度档，8 为「7+ 极限」：
 * - 5~7 档给少量抓地优待，进弯更贴速度曲线；
 * - 8 档车辆性能由 main.js 直接拉满，这里只保证不松油、始终用最高计算强度；
 * - 1~3 档带「让棋」——领先玩家太多时偶尔松油门、走线外偏，避免新手被碾压。
 */
export class AIController {
  constructor(track, paceBase = 0.9, level = 4) {
    this.track = track;
    this.paceBase = paceBase;
    this.level = Math.max(1, Math.min(8, Math.round(Number(level) || 4)));
    this.stuck = 0;
    this.reverseTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
    // 目标速度上限：7+ 极限档允许在追击时略微超过参考速度曲线（+6%），
    // 再高会超出轮胎极限、频繁蹭墙，反而更慢。
    this.paceCap = this.level >= 8 ? 1.06 : 1.0;
    // 自适应层：不按「纯净赛道理想状态」死跑，而是把玩家当成变量，
    // 根据相对位置和玩家节奏动态换线、换前瞻与转向方案。
    this.mode = 'cruise';        // cruise | attack | chase | defend
    this.lineBias = 0;           // 当前走线横向偏置（m），叠加在最优行车线上
    this.lineTarget = 0;         // 目标偏置，规划好之后保持一段时间
    this.lineCheck = 0;          // 下一次扫描「未来一段」的倒计时
    this.lineHoldUntil = 0;      // 当前走线至少保持到该时刻
    this.lineKind = 'cruise';    // 当前走线用途：attack | defend | cruise
    this.wasAttacking = false;   // 上一轮是否处于进攻，用于进攻/退出时立即重规划
    this.playerRatio = 1;        // 玩家实际速度 / 该处理想速度，用于识别玩家快慢
    this.lastInput = { throttle: 0, brake: 0, steer: 0 };
    this.resetLetOff();
  }

  reset() {
    this.stuck = 0;
    this.reverseTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.mode = 'cruise';
    this.lineBias = 0;
    this.lineTarget = 0;
    this.lineCheck = 0;
    this.lineHoldUntil = 0;
    this.lineKind = 'cruise';
    this.wasAttacking = false;
    this.playerRatio = 1;
    this.resetLetOff();
  }

  /** 让棋参数：触发概率 / 持续时间 / 走线外偏距离；4 档及以上全部为 0（关闭） */
  resetLetOff() {
    const i = this.level - 1;
    this.letOffProb = [0.35, 0.2, 0.08][i] || 0;
    this.letOffDur = [0.4, 0.3, 0.2][i] || 0;
    this.letOffBias = [0.3, 0.2, 0][i] || 0;
    this.letOff = 0;
    this.letOffCd = 0;
  }

  /**
   * 规划「未来一段」的走线，而不是盯着玩家当前横向位置每帧抖。
   * 扫描前方 20~140m，找曲率最大的弯，把超越/防守提前布置到那个弯上：
   * - 进攻：并到玩家相对的一侧，给下一个弯留出并线空间；
   * - 防守：提前贴弯心；
   * - 巡航：回到最优行车线，不做无意义摆动。
   * 选定后保持一段时间；7 档追击期间玩家不明显换边就不被中途打断。
   */
  _planLine(s, v, player, attacking, defending, elapsed) {
    const t = this.track;
    const maxBias = Math.max(1.5, Math.min(7, (t.halfWidth || 12) - 3.5));

    // 目标弯：前方 20~140m 内曲率最大处；半径大于 90m 视为近似直道
    let corner = null;
    for (let d = s + 20; d <= s + 140; d += 10) {
      const p = t.at(d);
      const k = Math.abs(p.k);
      if (!corner || k > corner.k) corner = { s: d, k, sign: Math.sign(p.k) };
    }
    const hasCorner = !!corner && corner.k > 1 / 90;

    if (attacking && player) {
      const pp = t.at(player.s);
      const pOff = (player.x - pp.x) * pp.nx + (player.z - pp.z) * pp.nz;
      // 玩家没有明显偏向某一侧时，7 档保持当前进攻线，直到完成超越再换
      if (this.level >= 7 && this.lineKind === 'attack' && Math.abs(pOff) <= 1.0) {
        this.lineHoldUntil = elapsed + 5;
        return;
      }
      // 玩家挡住哪边就走另一边；玩家居中时优先占下一个弯的内侧
      const side = Math.abs(pOff) > 1.0
        ? -Math.sign(pOff)
        : (hasCorner ? corner.sign : (Math.random() < 0.5 ? -1 : 1));
      // 7 档满强度，低档递减；这样高难度超车更主动
      const amp = this.level >= 7 ? 1.0 : 0.55 + this.level * 0.06;
      this.lineKind = 'attack';
      this.lineTarget = side * maxBias * amp;
      this.lineHoldUntil = elapsed + (this.level >= 7 ? 6.5 : 4.5);
    } else if (defending) {
      this.lineKind = 'defend';
      this.lineTarget = (hasCorner ? corner.sign : 0) * maxBias * 0.7;
      this.lineHoldUntil = elapsed + 4;
    } else {
      // 巡航不再随机换线：贴着最优线跑，避免反复干扰自己的节奏
      this.lineKind = 'cruise';
      this.lineTarget = 0;
      this.lineHoldUntil = elapsed + 5;
    }
  }

  update(dt, car, player, elapsed) {
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      this.lastInput = { throttle: 0, brake: 1, steer: 0, nitro: false };
      return this.lastInput;
    }

    const s = car.s;
    const v = car.speed;
    const gap = player ? car.traveled - player.traveled : 0;

    // 让棋状态机（仅 1~3 档）：领先超过 12m 后按概率松油一小段时间，
    // 两次触发之间随机隔 2~4s；条件不满足时 0.5s 后重试，避免每帧刷随机数。
    if (this.letOffProb > 0 && player) {
      if (this.letOff > 0) {
        this.letOff -= dt;
      } else {
        this.letOffCd -= dt;
        if (this.letOffCd <= 0) {
          if (gap > 12 && Math.random() < this.letOffProb) {
            this.letOff = this.letOffDur;
            this.letOffCd = 2 + Math.random() * 2;
          } else {
            this.letOffCd = 0.5;
          }
        }
      }
    }

    // ---------- 玩家变量：节奏 + 相对位置 ----------
    // 用玩家在对应路段的实际速度与速度曲线对比，识别玩家是快是慢；
    // 一阶平滑，避免单帧抖动导致 AI 油门抽搐。
    if (player) {
      const pv = player.speed || 0;
      const ideal = Math.max(6, this.track.speedAt(player.s + 2 + pv * 0.12));
      const ratio = Math.max(0.6, Math.min(1.5, pv / ideal));
      this.playerRatio += (ratio - this.playerRatio) * Math.min(1, dt * 0.9);
    }

    // 相对玩家切换行为：追上来了就进攻，落后就追，领先被贴住就防守。
    // 用滞回区间避免在临界距离反复切模式；发车前 3 秒两台车里程相同，不参与判定。
    const racing = elapsed > 3 && !!player;
    const wasAttack = this.mode === 'attack' || this.mode === 'chase';
    const attackMode = racing && (wasAttack ? gap < 3 : gap < -6 && gap > -160);
    const chaseMode = racing && gap <= -160;
    const wasDefend = this.mode === 'defend';
    const defendMode = racing && (wasDefend ? gap > -3 && gap < 34 : gap >= 0 && gap < 26);
    const mode = attackMode ? 'attack' : chaseMode ? 'chase' : defendMode ? 'defend' : 'cruise';
    this.mode = mode;

    // 走线按「未来一段」规划：每 0.8s 扫描一次，规划好就保持，
    // 不在玩家车尾来回摆；进攻转为退出时立即重规划。
    this.lineCheck -= dt;
    if (this.lineCheck <= 0) {
      this.lineCheck = 0.8;
      const major = attackMode !== this.wasAttacking;
      this.wasAttacking = attackMode;
      if (major || elapsed >= this.lineHoldUntil) {
        this._planLine(s, v, player, attackMode || chaseMode, defendMode, elapsed);
      }
    }
    this.lineBias += (this.lineTarget - this.lineBias) * Math.min(1, dt * 1.6);

    // 目标速度：速度曲线 × 车辆抓地系数 × 节奏系数
    // 注意：gripScale 已经代表这辆车自己的物理抓地上限，不能再额外放大，
    // 否则目标速度会超过轮胎极限，AI 进弯必推头、蹭墙、掉到 60km/h。
    let gripScale = Math.sqrt((car.spec.grip || 18) / 18);
    let pace = this.paceBase + Math.sin(this.phase + elapsed * 0.55) * 0.015;
    if (player) {
      const behind = Math.max(0, -gap);
      const ahead = Math.max(0, gap);
      // 落后越多追得越凶；领先过多时低难度明显收油，7+ 极限档完全不松油
      pace += Math.min(0.075, behind / 700);
      if (this.level <= 4) pace -= Math.min(0.045, ahead / 1200);
      else if (this.level <= 7) pace -= Math.min(0.015, ahead / 3000);
      // 玩家明显快于理想速度曲线时，AI 同步加码，避免停在「理想状态」
      if (this.playerRatio > 1.03) pace += Math.min(0.03, (this.playerRatio - 1.03) * 0.5);
      if (mode === 'attack') pace += 0.012;
    }
    // 最高只允许贴近轮胎物理极限，超出去只会打滑而不是更快
    pace = Math.min(this.paceCap, pace);
    const top = car.spec.maxSpeed || 58;
    const targetV = Math.min(top, this.track.speedAt(s + 2 + v * 0.12) * gripScale * pace);

    // 计算方案随行为切换：追击/进攻时用更高一档的前瞻与转向增益，
    // 防守与巡航保持稳定。瞄准点叠加动态走线偏置；弯内偏向沙带时自动收敛，
    // 避免为了「换路线」把车开进沙地。
    const baseTier = this.track.computeTier || 1;
    let tier = Math.min(4, baseTier + (mode === 'attack' || mode === 'chase' ? 1 : 0));
    // 7 档始终按最高计算强度；5~6 档至少 3 档，避免被低难度赛道拖慢判断
    if (this.level >= 7) tier = 4;
    else if (this.level >= 5) tier = Math.max(tier, 3);
    const aimS = s + (6 + v * 0.3) * (0.94 + tier * 0.03) * (mode === 'attack' ? 1.04 : 1);
    // 换线偏移必须落在「避开弯内沙带与外侧路缘」的可用范围内。
    // 否则急弯里往内并线会直接压进沙地，AI 会掉到 60km/h 左右，越换线越慢。
    const range = this.track.lineRangeAt(aimS);
    let aimOffset = this.track.racingOffsetAt(aimS) + this.lineBias;
    aimOffset = Math.max(range.lo, Math.min(range.hi, aimOffset));
    if (this.letOff > 0) {
      aimOffset -= Math.sign(aimOffset) * this.letOffBias;
      aimOffset = Math.max(range.lo, Math.min(range.hi, aimOffset));
    }
    const aim = this.track.pointAt(aimS, aimOffset);
    const desired = Math.atan2(aim.z - car.z, aim.x - car.x);
    const diff = wrapAngle(desired - car.heading);
    const steer = clamp(diff * (2.4 + (tier - 1) * 0.12 + (mode === 'attack' ? 0.12 : 0)), -1, 1);

    let throttle = 0;
    let brake = 0;
    const curvAhead = Math.abs(this.track.at(s + 2 + v * 0.12).k);
    const inCorner = curvAhead > 1 / 80; // 半径小于 80m 视为弯道
    if (v < targetV - 0.5) throttle = 1;
    else if (v > targetV + 1.5) brake = 1;
    // 弯中满油会占满摩擦圆，把侧向抓地打掉 20% 以上，反而更慢；
    // 弯里只在明显低于目标速度时才补油，其余时间松油维持。
    if (inCorner && v > targetV - 3.5) throttle = 0;
    if (Math.abs(diff) > 0.6 && v > 15) {
      throttle = 0;
      brake = 1;
    }
    // 让棋：只松油门，保留必要的刹车，避免在弯里冲出去
    if (this.letOff > 0) throttle = 0;

    // ---- 氮气 / 电量：只在直道、且前方一段无弯时释放 ----
    // 1~2 档不用；3 档攒到 60 以上才用；4 档 30；5 档以上 25。
    // 抓地跑法下氮气字段就是电量，攒到 30 以上再放。
    let nitro = false;
    if (!brake && this.letOff <= 0 && v > 18 && this.level >= 3) {
      const clearLen = 25 + v * 2.2; // 按车速看更远，避免喷进弯里
      let clear = true;
      for (let d = 10; d <= clearLen; d += 15) {
        // 半径大于 85m 的缓弯可以全油门通过，算作可以喷的直道
        if (Math.abs(this.track.at(s + d).k) > 1 / 85) { clear = false; break; }
      }
      const need = this.level >= 5 ? 25 : this.level === 4 ? 30 : 60;
      const ready = car.nitro >= (car.driveMode === 'grip' ? Math.max(need, 30) : need);
      nitro = clear && ready && Math.abs(diff) < 0.22;
    }

    // 卡住自救
    if (v < 1.2) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.5) {
      this.reverseTimer = 0.85;
      this.stuck = 0;
    }

    this.lastInput = { throttle, brake, steer, nitro };
    return this.lastInput;
  }
}
