/**
 * 麦克风实时音高检测（与 Python pitch.py 同思路的轻量自相关 f0 估计）。
 *
 * 浏览器 AudioContext + AnalyserNode 取时域帧，归一化自相关求基频，
 * 折算为 midi 值回调给调用方（用于 KTV 实时音准比对）。全程在渲染进程，
 * 不依赖任何第三方库；任何失败（无权限/无设备/被拒绝）通过 onState 回报。
 */

export type MicPitchState = 'idle' | 'starting' | 'active' | 'denied' | 'error' | 'stopped';

interface IMicPitchOptions {
  /** 每次检测到有效音高时回调（midi 小数，如 69.4） */
  onPitch: (midi: number, hz: number) => void;
  /** 状态变化回调（权限拒绝/设备错误等） */
  onState?: (state: MicPitchState) => void;
  /** 无有效音高（静音）时回调 */
  onSilence?: () => void;
}

const SAMPLE_RATE_HZ = 48000;

export class MicPitch {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private rafId = 0;
  private data: Float32Array = new Float32Array(0);
  private running = false;
  private state: MicPitchState = 'idle';
  private readonly opts: IMicPitchOptions;

  constructor(opts: IMicPitchOptions) {
    this.opts = opts;
  }

  get currentState(): MicPitchState {
    return this.state;
  }

  private setState(state: MicPitchState): void {
    this.state = state;
    this.opts.onState?.(state);
  }

  async start(): Promise<void> {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.setState('denied');
      return;
    }

    this.setState('starting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.analyser.smoothingTimeConstant = 0.3;
      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.source.connect(this.analyser);
      this.data = new Float32Array(this.analyser.fftSize);
      this.running = true;
      this.setState('active');
      this.loop();
    } catch {
      // 权限拒绝 / 无麦克风 / 启动失败统一按 denied 处理
      this.setState('denied');
      this.stop();
    }
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    try {
      this.source?.disconnect();
    } catch {
      /* noop */
    }
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      /* noop */
    }
    try {
      void this.ctx?.close();
    } catch {
      /* noop */
    }
    this.source = null;
    this.stream = null;
    this.analyser = null;
    this.ctx = null;
    if (this.state === 'active' || this.state === 'starting') this.setState('stopped');
  }

  private loop(): void {
    if (!this.running || !this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.data);
    const { midi, hz, voiced } = this.estimate(this.data);
    if (voiced && midi > 0) {
      this.opts.onPitch(midi, hz);
    } else {
      this.opts.onSilence?.();
    }
    this.rafId = requestAnimationFrame(() => this.loop());
  }

  /** 归一化自相关基频估计 → {midi, hz, voiced}（与 Python pitch.py 一致） */
  private estimate(data: Float32Array): { midi: number; hz: number; voiced: boolean } {
    const n = data.length;
    const minLag = Math.max(2, Math.floor(SAMPLE_RATE_HZ / 1000));
    const maxLag = Math.min(n - 1, Math.floor(SAMPLE_RATE_HZ / 40));
    if (maxLag <= minLag) return { midi: 0, hz: 0, voiced: false };

    let sumSq = 0;
    for (let i = 0; i < n; i++) sumSq += data[i] * data[i];
    const rms = Math.sqrt(sumSq / n);
    if (rms < 1e-4) return { midi: 0, hz: 0, voiced: false };

    // 自相关（只算前 maxLag 个 lag 的分子）
    const corr = new Float32Array(maxLag + 1);
    for (let lag = 0; lag <= maxLag; lag++) {
      let sum = 0;
      const m = n - lag;
      for (let i = 0; i < m; i++) sum += data[i] * data[i + lag];
      corr[lag] = sum / m;
    }
    const r0 = corr[0];
    if (r0 <= 0) return { midi: 0, hz: 0, voiced: false };

    let bestLag = minLag;
    let bestVal = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const v = corr[lag] / r0;
      if (v > bestVal) {
        bestVal = v;
        bestLag = lag;
      }
    }
    if (bestVal < 0.35) return { midi: 0, hz: 0, voiced: false };

    // 抛物线插值提升精度
    let lag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const a = corr[bestLag - 1] / r0;
      const b = corr[bestLag] / r0;
      const c = corr[bestLag + 1] / r0;
      const denom = a - 2 * b + c;
      if (Math.abs(denom) > 1e-9) lag += 0.5 * ((a - c) / denom);
    }

    const hz = SAMPLE_RATE_HZ / lag;
    if (hz < 40 || hz > 1000) return { midi: 0, hz: 0, voiced: false };
    const midi = 69 + 12 * Math.log2(hz / 440);
    return { midi, hz, voiced: true };
  }
}
