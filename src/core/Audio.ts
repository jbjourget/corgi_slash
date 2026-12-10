import type { Rarity } from '../types';

export class AudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  public muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.35, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  private ensureReady(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted) return null;
    if (!this.ctx || !this.masterGain) this.unlock();
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return null;
    return { ctx: this.ctx, out: this.masterGain };
  }

  private createNoiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public playSwordSwing(pitchScale = 1): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Whoosh noise filtered downward
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.16);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100 * pitchScale, now);
    filter.frequency.exponentialRampToValueAtTime(240 * pitchScale, now + 0.14);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.45, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    noise.start(now);
    noise.stop(now + 0.16);

    // Metallic blade glint
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(180 * pitchScale, now + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.14, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(og);
    og.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playHit(isCrit: boolean): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Punchy impact thud
    const osc = ctx.createOscillator();
    osc.type = isCrit ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isCrit ? 220 : 150, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (isCrit ? 0.14 : 0.09));

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isCrit ? 0.42 : 0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isCrit ? 0.15 : 0.1));

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.16);

    if (isCrit) {
      // Crisp golden crit chime
      const chime = ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(880, now);
      chime.frequency.exponentialRampToValueAtTime(1320, now + 0.08);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.24, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      chime.connect(cg);
      cg.connect(out);
      chime.start(now);
      chime.stop(now + 0.19);
    }
  }

  public playZoomies(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Fast upward zip + airy whoosh
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.22);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.24);

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.2);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1400;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.2, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(out);
    noise.start(now);
    noise.stop(now + 0.21);
  }

  public playArcaneBark(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Synthesized heroic corgi "WOUF!" formant + arcane boom
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.19);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.05);
    filter.frequency.exponentialRampToValueAtTime(360, now + 0.22);
    filter.Q.value = 2.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.6, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.25);

    // Shockwave sub-bass boom
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.32);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.45, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    sub.connect(sg);
    sg.connect(out);
    sub.start(now);
    sub.stop(now + 0.35);
  }

  public playSpectralBone(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.22);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1020, now);
    osc2.frequency.exponentialRampToValueAtTime(480, now + 0.2);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(g);
    osc2.connect(g);
    g.connect(out);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.25);
    osc2.stop(now + 0.25);
  }

  public playPlayerHurt(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Small yelp + heavy thump
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.14);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playEnemyDeath(isBoss = false): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    if (isBoss) {
      const notes = [220, 277, 330, 440, 659];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.3, now + i * 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.5);
        osc.connect(g);
        g.connect(out);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.52);
      });
      return;
    }

    // Bone rattle crunch
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 2.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(filter);
    filter.connect(g);
    g.connect(out);
    noise.start(now);
    noise.stop(now + 0.13);
  }

  public playXpPickup(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const base = 660 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.35, now + 0.07);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playLootDrop(rarity: Rarity): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const chords: Record<Rarity, number[]> = {
      common: [440],
      magic: [523.25, 659.25],
      rare: [587.33, 739.99, 880],
      unique: [392, 523.25, 659.25, 783.99, 1046.5],
    };

    const notes = chords[rarity];
    const isUnique = rarity === 'unique';

    notes.forEach((freq, idx) => {
      const t = now + idx * (isUnique ? 0.075 : 0.05);
      const osc = ctx.createOscillator();
      osc.type = isUnique ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(isUnique ? 0.34 : 0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (isUnique ? 0.75 : 0.32));

      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + (isUnique ? 0.78 : 0.35));
    });

    if (isUnique) {
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(130.81, now);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.4, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      sub.connect(sg);
      sg.connect(out);
      sub.start(now);
      sub.stop(now + 0.92);
    }
  }

  public playBowShot(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playFlask(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const notes = [420, 560, 740];
    notes.forEach((f, i) => {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.13);
    });
  }

  public playPassiveNode(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playPortal(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  public playEquip(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const notes = [420, 640];
    notes.forEach((f, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playLevelUp(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      const t = now + i * 0.08;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public playSlam(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.28);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.5, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    sub.connect(sg);
    sg.connect(out);
    sub.start(now);
    sub.stop(now + 0.32);

    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.2);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.32, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(out);
    noise.start(now);
    noise.stop(now + 0.21);
  }

  public playLightning(): void {
    const audio = this.ensureReady();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.14);
  }
}
