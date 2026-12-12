/** 轻量音效：引擎声 + 氮气呼啸 + 倒计时/碰撞提示，音量可调 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.7;
    this.engineOsc = null;
    this.engineGain = null;
    this.filter = null;
    this.started = false;
    this.nitroOsc = null;
    this.nitroGain = null;
    this.nitroFilter = null;
  }

  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  startEngine() {
    const ctx = this.ensure();
    if (!ctx || this.started) return;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 70;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start();
    this.engineOsc = osc;
    this.filter = filter;
    this.engineGain = gain;
    this.started = true;
  }

  updateEngine(speed, maxSpeed, active) {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const r = Math.min(1, Math.abs(speed) / Math.max(1, maxSpeed));
    this.engineOsc.frequency.setTargetAtTime(55 + r * 260, now, 0.08);
    this.filter.frequency.setTargetAtTime(400 + r * 1600, now, 0.08);
    this.engineGain.gain.setTargetAtTime(active ? 0.03 + r * 0.045 : 0, now, 0.1);
  }

  beep(freq = 660, dur = 0.12, vol = 0.2) {
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  thud() {
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(120, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  }

  /** 启动氮气呼啸（持续音） */
  nitroOn() {
    const ctx = this.ensure();
    if (!ctx || this.nitroOsc) return;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 180;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1000;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start();
    this.nitroOsc = osc;
    this.nitroFilter = filter;
    this.nitroGain = gain;
  }

  nitroOff() {
    if (!this.nitroOsc || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.nitroGain.gain.setTargetAtTime(0, now, 0.12);
    const osc = this.nitroOsc;
    this.nitroOsc = null;
    setTimeout(() => { try { osc.stop(); } catch (e) { /* ignore */ } }, 450);
  }

  /**
   * 立即静音：引擎低音与氮气长音一起收尾。
   * 冲线、暂停、切后台时调用——这些状态下主循环不再更新音量，
   * 只靠 updateEngine 收不住仍在发声的氮气振荡器。
   */
  stopAll() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.06);
    if (this.nitroOsc) {
      this.nitroGain.gain.setTargetAtTime(0, now, 0.04);
      const osc = this.nitroOsc;
      this.nitroOsc = null;
      setTimeout(() => { try { osc.stop(); } catch (e) { /* ignore */ } }, 260);
    }
  }

  /** 每帧更新：active=是否在喷氮，speedRatio=0..1 决定音高 */
  updateNitro(active, speedRatio = 0) {
    if (!this.ctx) return;
    if (active) {
      this.nitroOn();
      if (this.nitroOsc) {
        const now = this.ctx.currentTime;
        this.nitroGain.gain.setTargetAtTime(0.11, now, 0.05);
        this.nitroOsc.frequency.setTargetAtTime(190 + speedRatio * 280, now, 0.08);
        this.nitroFilter.frequency.setTargetAtTime(900 + speedRatio * 2400, now, 0.08);
      }
    } else {
      this.nitroOff();
    }
  }
}
