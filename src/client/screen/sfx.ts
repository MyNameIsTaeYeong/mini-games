// 발표용 화면 효과음. 샘플 파일 없이 Web Audio로 합성합니다(짧고 깔끔한 음색, 배경음악 위에서도 들리게).
// 브라우저 자동재생 제한 때문에 첫 진입 때 사용자가 누른 버튼에서 unlock()을 불러야 소리가 납니다.

export type SfxName =
  | 'tick'
  | 'count'
  | 'countdown'
  | 'go'
  | 'gun'
  | 'whoosh'
  | 'thud'
  | 'boost'
  | 'finish'
  | 'fanfare'
  | 'drumroll'
  | 'reveal'
  | 'shuffle'
  | 'peel'
  | 'result'
  | 'eliminate'
  | 'heartbeat'
  | 'plane'
  | 'chime'
  | 'again'
  | 'sparkle'
  | 'join';

export interface PlayOptions {
  /** drumroll · shuffle 길이(ms) */
  duration?: number;
  /** heartbeat 박동 수 */
  beats?: number;
  /** 0~1, 기본 1 */
  gain?: number;
}

type Wave = OscillatorType;

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private volume = 0.8;
  private muted = false;
  private lastPlayed = new Map<SfxName, number>();

  get unlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  /** 사용자 동작(클릭) 안에서 불러야 합니다 */
  async unlock(): Promise<boolean> {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      // 여러 소리가 한꺼번에 겹쳐 최대 음량을 넘을 때만 눌러 줍니다(리미터). 평소 음색은 거의 그대로입니다.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 2;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      this.master.connect(limiter).connect(this.ctx.destination);
      this.applyVolume();
    }
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => undefined);
    return this.unlocked;
  }

  configure({ volume, muted }: { volume: number; muted: boolean }): void {
    this.volume = volume;
    this.muted = muted;
    this.applyVolume();
  }

  private applyVolume() {
    if (!this.master || !this.ctx) return;
    const target = this.muted ? 0 : Math.max(0, Math.min(1, this.volume)) * 0.9;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
  }

  play(name: SfxName, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    if (ctx.state !== 'running') {
      // 노트북 절전 · 출력 장치 변경 등으로 멈췄으면 다시 깨웁니다(한 번 허락받은 뒤라 클릭 없이도 됩니다).
      ctx.resume().catch(() => undefined);
      return;
    }
    // 같은 소리가 한꺼번에 겹쳐 터지지 않게(마라톤 이벤트 등) 아주 짧은 간격은 건너뜁니다.
    const nowMs = performance.now();
    const minGap = name === 'count' || name === 'tick' ? 35 : 70;
    if (nowMs - (this.lastPlayed.get(name) ?? 0) < minGap) return;
    this.lastPlayed.set(name, nowMs);

    const t = ctx.currentTime + 0.01;
    const g = opts.gain ?? 1;
    switch (name) {
      case 'tick':
        this.tone(1500, t, 0.03, { type: 'sine', gain: 0.18 * g });
        break;
      case 'count':
        this.tone(980, t, 0.05, { type: 'triangle', gain: 0.2 * g });
        break;
      case 'countdown':
        this.tone(660, t, 0.14, { type: 'sine', gain: 0.32 * g });
        this.tone(1320, t, 0.1, { type: 'sine', gain: 0.06 * g });
        break;
      case 'go':
        this.tone(990, t, 0.42, { type: 'sine', gain: 0.34 * g });
        this.tone(1980, t, 0.3, { type: 'sine', gain: 0.08 * g });
        break;
      case 'gun':
        this.noise(t, 0.35, { gain: 0.5 * g, filter: 'bandpass', freq: 1800, q: 0.7, release: 0.3 });
        this.tone(140, t, 0.25, { type: 'sine', gain: 0.5 * g, glideTo: 50 });
        break;
      case 'whoosh':
        this.noise(t, 0.45, { gain: 0.22 * g, filter: 'bandpass', freq: 500, sweepTo: 2600, q: 1.2, attack: 0.15, release: 0.25 });
        break;
      case 'thud':
        this.tone(130, t, 0.2, { type: 'sine', gain: 0.45 * g, glideTo: 55 });
        this.noise(t, 0.12, { gain: 0.16 * g, filter: 'lowpass', freq: 900, release: 0.1 });
        break;
      case 'boost':
        this.tone(320, t, 0.24, { type: 'sawtooth', gain: 0.06 * g, glideTo: 980, filterFreq: 2400 });
        break;
      case 'finish':
        this.bell(1318.5, t, 1.4, 0.22 * g);
        this.bell(1975.5, t + 0.12, 1.2, 0.14 * g);
        break;
      case 'fanfare': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => this.tone(f, t + i * 0.11, i === notes.length - 1 ? 0.75 : 0.16, { type: 'triangle', gain: 0.24 * g, release: i === notes.length - 1 ? 0.6 : 0.08 }));
        notes.forEach((f, i) => this.tone(f * 2, t + i * 0.11, 0.12, { type: 'sine', gain: 0.05 * g }));
        this.bell(2093, t + 0.33, 1.2, 0.08 * g);
        break;
      }
      case 'drumroll': {
        const dur = (opts.duration ?? 2000) / 1000;
        const hits = Math.max(4, Math.floor(dur * 16));
        for (let i = 0; i < hits; i++) {
          const at = t + (i / hits) * dur;
          const level = 0.05 + 0.13 * (i / hits);
          this.noise(at, 0.06, { gain: level * g, filter: 'bandpass', freq: 1400, q: 0.9, release: 0.05 });
        }
        this.tone(110, t + dur, 0.35, { type: 'sine', gain: 0.4 * g, glideTo: 60 });
        this.noise(t + dur, 0.6, { gain: 0.14 * g, filter: 'highpass', freq: 5000, release: 0.55 });
        break;
      }
      case 'reveal':
        this.bell(1318.5, t, 0.9, 0.16 * g);
        this.bell(1975.5, t + 0.09, 0.9, 0.12 * g);
        this.bell(2637, t + 0.18, 0.9, 0.08 * g);
        break;
      case 'shuffle': {
        const dur = (opts.duration ?? 1600) / 1000;
        const flaps = Math.floor(dur * 22);
        for (let i = 0; i < flaps; i++) {
          const at = t + (i / flaps) * dur + Math.random() * 0.02;
          this.noise(at, 0.035, { gain: (0.05 + Math.random() * 0.05) * g, filter: 'highpass', freq: 2500, release: 0.03 });
        }
        break;
      }
      case 'peel':
        this.noise(t, 0.28, { gain: 0.2 * g, filter: 'bandpass', freq: 2200, sweepTo: 5200, q: 1.5, attack: 0.02, release: 0.22 });
        break;
      case 'result':
        this.bell(1046.5, t, 0.8, 0.2 * g);
        break;
      case 'eliminate':
        this.tone(150, t, 0.34, { type: 'square', gain: 0.1 * g, filterFreq: 900 });
        this.tone(158, t, 0.34, { type: 'square', gain: 0.1 * g, filterFreq: 900 });
        break;
      case 'heartbeat': {
        const beats = opts.beats ?? 3;
        for (let i = 0; i < beats; i++) {
          const at = t + i * 0.78;
          this.tone(62, at, 0.12, { type: 'sine', gain: 0.75 * g, glideTo: 45 });
          this.tone(55, at + 0.2, 0.14, { type: 'sine', gain: 0.55 * g, glideTo: 40 });
        }
        break;
      }
      case 'plane':
        this.noise(t, 0.6, { gain: 0.14 * g, filter: 'bandpass', freq: 900, sweepTo: 2200, q: 1.4, attack: 0.25, release: 0.3 });
        this.tone(1568, t + 0.55, 0.08, { type: 'sine', gain: 0.12 * g });
        break;
      case 'chime': {
        const notes = [1046.5, 1318.5, 1568, 2093];
        notes.forEach((f, i) => this.bell(f, t + i * 0.08, 1.1, 0.12 * g));
        break;
      }
      case 'again':
        // 통통 튀는 “또?” 소리
        this.tone(380, t, 0.12, { type: 'sine', gain: 0.32 * g, glideTo: 760 });
        this.tone(760, t + 0.12, 0.22, { type: 'sine', gain: 0.26 * g, glideTo: 520, vibrato: 18 });
        this.tone(1520, t + 0.02, 0.1, { type: 'triangle', gain: 0.06 * g });
        break;
      case 'sparkle':
        for (let i = 0; i < 5; i++) this.bell(1800 + Math.random() * 1600, t + i * 0.05, 0.5, 0.05 * g);
        break;
      case 'join':
        this.tone(880, t, 0.07, { type: 'sine', gain: 0.1 * g });
        this.tone(1320, t + 0.05, 0.09, { type: 'sine', gain: 0.07 * g });
        break;
    }
  }

  private tone(
    freq: number,
    start: number,
    dur: number,
    o: { type?: Wave; gain?: number; attack?: number; release?: number; glideTo?: number; vibrato?: number; filterFreq?: number } = {},
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, start);
    if (o.glideTo) osc.frequency.exponentialRampToValueAtTime(o.glideTo, start + dur);
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 9;
      depth.gain.value = o.vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(start + dur + 0.1);
    }
    const peak = o.gain ?? 0.2;
    const attack = o.attack ?? 0.005;
    const release = o.release ?? Math.min(0.12, dur * 0.6);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(peak, start + attack);
    amp.gain.setValueAtTime(peak, Math.max(start + attack, start + dur - release));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    let node: AudioNode = osc;
    if (o.filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = o.filterFreq;
      node = node.connect(filter);
    }
    node.connect(amp).connect(this.master!);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  private bell(freq: number, start: number, dur: number, gain: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(amp).connect(this.master!);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  private noise(
    start: number,
    dur: number,
    o: { gain?: number; filter?: BiquadFilterType; freq?: number; q?: number; sweepTo?: number; attack?: number; release?: number },
  ) {
    const ctx = this.ctx!;
    if (!this.noiseBuf) {
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter ?? 'lowpass';
    filter.frequency.setValueAtTime(o.freq ?? 1000, start);
    if (o.sweepTo) filter.frequency.exponentialRampToValueAtTime(o.sweepTo, start + dur);
    filter.Q.value = o.q ?? 0.7;
    const amp = ctx.createGain();
    const peak = o.gain ?? 0.2;
    const attack = o.attack ?? 0.004;
    const release = o.release ?? dur * 0.6;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(peak, start + attack);
    amp.gain.setValueAtTime(peak, Math.max(start + attack, start + dur - release));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter).connect(amp).connect(this.master!);
    src.start(start, Math.random() * 0.5);
    src.stop(start + dur + 0.05);
  }
}

export const sfx = new Sfx();
