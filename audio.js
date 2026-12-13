'use strict';

class MineAudio {
  context = null;
  master = null;
  muted = false;
  lastClick = -Infinity;
  lastNova = -Infinity;
  lastRicochet = -Infinity;

  unlock() {
    if (this.muted) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!this.context) {
      this.context = new Audio();
      this.master = this.context.createGain();
      this.master.gain.value = .35;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume().catch(() => {});
  }

  toggle() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : .35, this.context.currentTime, .015);
    this.unlock();
    return this.muted;
  }

  tone(start, end, duration, volume, type = 'sine', delay = 0) {
    const now = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
    envelope.gain.setValueAtTime(.0001, now);
    envelope.gain.exponentialRampToValueAtTime(volume, now + .006);
    envelope.gain.exponentialRampToValueAtTime(.0001, now + duration);
    oscillator.connect(envelope).connect(this.master);
    oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
    oscillator.start(now);
    oscillator.stop(now + duration + .01);
  }

  play(event, data, found) {
    if (this.muted || this.context?.state !== 'running') return;
    const now = this.context.currentTime;
    if (event === 'milestone') {
      [392, 494, 587, 784].forEach((pitch, i) => this.tone(pitch, pitch * 1.01, .24, .085, 'sine', i * .075));
    } else if (event === 'mine-blast') {
      const pitch = 108 * 2 ** (Math.min(data.depth, 14) / 12);
      this.tone(pitch, pitch * .37, .23, .20, 'triangle');
    } else if (event === 'capacitor') {
      this.tone(460, 1760, .16, .13, 'triangle');
    } else if (event === 'prism') {
      this.tone(990, 1300, .09, .09);
    } else if (event === 'relic') {
      [440, 660, 880, 1320].forEach((pitch, index) => {
        this.tone(pitch, pitch * 1.04, .29, .13, 'sine', index * .055);
      });
    } else if (event === 'hit' && data.treasure) {
      const root = 523.25 * 2 ** (((found - 1) % 5) / 5);
      [1, 1.25, 1.5, 2].forEach((interval, note) => {
        const hz = root * interval;
        this.tone(hz, hz * 1.003, .24, .095, 'sine', note * .048);
      });
    } else if (event === 'hit' && data.mode !== 1 && now - this.lastClick > .038) {
      this.lastClick = now;
      const pitch = 360 + 200 * (1 - data.health / Math.max(1, data.maxHealth));
      this.tone(pitch, pitch * .69, .045, .065, 'triangle');
    } else if (event === 'nova' && now - this.lastNova > .09) {
      this.lastNova = now;
      this.tone(112 + Math.random() * 18, 43, .18, .18);
    } else if (event === 'shot' && data.mode !== 2) {
      const pitch = [680, 170, 0, 1180, 240][data.mode] || 520;
      this.tone(pitch, pitch * .54, .075, .045, 'triangle');
    } else if (event === 'shot' && data.mode === 2) {
      this.tone(1600, 210, .18, .105, 'triangle');
    } else if (event === 'ricochet' && now - this.lastRicochet > .08) {
      this.lastRicochet = now;
      const pitch = 820 + Math.min(data.streak || 0, 25) * 18;
      this.tone(pitch, pitch * 1450 / 820, .10, .09, 'triangle');
    } else if (event === 'singularity' || event === 'jackpot') {
      this.tone(115, 42, .22, .19);
      this.tone(680, 1040, .16, .095, 'triangle', .04);
    } else if (event === 'respec') {
      this.tone(700, 370, .18, .1);
    } else if (event === 'complete' || event === 'upgrade') {
      this.tone(570, 920, .12, .08);
    }
  }
}
