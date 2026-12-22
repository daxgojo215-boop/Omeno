/**
 * Gentle procedural Web Audio synthesizer for tractor engine rumble,
 * soil plowing texture, horn honk, and room notifications.
 */
export class FarmAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private plowNoise: AudioBufferSourceNode | null = null;
  private plowGain: GainNode | null = null;
  private started = false;

  public unlock(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      // Subtle low-pass diesel tractor purr
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 140;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 42;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 21;

      this.engineOsc.connect(this.engineFilter);
      this.engineSubOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);

      this.engineOsc.start();
      this.engineSubOsc.start();

      // Filtered noise buffer for earthy soil plowing sound
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this.plowNoise = this.ctx.createBufferSource();
      this.plowNoise.buffer = noiseBuffer;
      this.plowNoise.loop = true;

      const plowFilter = this.ctx.createBiquadFilter();
      plowFilter.type = 'bandpass';
      plowFilter.frequency.value = 340;
      plowFilter.Q.value = 0.8;

      this.plowGain = this.ctx.createGain();
      this.plowGain.gain.value = 0;

      this.plowNoise.connect(plowFilter);
      plowFilter.connect(this.plowGain);
      this.plowGain.connect(this.ctx.destination);
      this.plowNoise.start();

      this.started = true;
    } catch {
      // Ignore audio failures on restricted devices
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.ctx && this.engineGain && this.plowGain) {
      const now = this.ctx.currentTime;
      this.engineGain.gain.setTargetAtTime(0, now, 0.05);
      this.plowGain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateDriving(speedRatio: number, plowing: boolean, boosting: boolean, active: boolean): void {
    if (!this.started || !this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc || !this.engineFilter || !this.plowGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.plowGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const r = Math.min(1.4, Math.max(0, speedRatio));
    const baseFreq = 36 + r * 48 + (boosting ? 18 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(125 + r * 180 + (boosting ? 90 : 0), now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.02 + r * 0.026, now, 0.08);

    const soilVol = plowing && r > 0.08 ? Math.min(0.055, 0.015 + r * 0.04) : 0;
    this.plowGain.gain.setTargetAtTime(soilVol, now, 0.06);
  }

  public playHorn(): void {
    if (this.muted || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    try {
      const now = this.ctx.currentTime;
      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      oscA.type = 'sawtooth';
      oscB.type = 'triangle';
      oscA.frequency.setValueAtTime(248, now);
      oscB.frequency.setValueAtTime(311, now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.085, now + 0.025);
      gain.gain.setValueAtTime(0.075, now + 0.22);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + 0.36);
      oscB.stop(now + 0.36);
    } catch {
      // Ignore
    }
  }

  public playJoinChime(): void {
    if (this.muted || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.12);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    } catch {
      // Ignore
    }
  }

  public dispose(): void {
    try {
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      this.plowNoise?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore
    }
    this.started = false;
    this.ctx = null;
  }
}
