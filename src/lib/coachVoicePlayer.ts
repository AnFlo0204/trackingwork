import type { CoachVoiceGender } from './healthTypes';

interface PlayCoachVoiceOptions {
  text: string;
  audioUrl?: string | null;
  voiceGender: CoachVoiceGender;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

class CoachVoiceEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;
  private abortController: AbortController | null = null;
  private playing = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (!this.analyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.65;
      this.analyser.connect(this.ctx.destination);
      this.timeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    }
    return this.ctx;
  }

  public stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {
        // Ignore already stopped source
      }
      this.source = null;
    }
    this.playing = false;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  /**
   * Zero-allocation real-time RMS volume reader (0..1) safe for use inside R3F useFrame.
   */
  public getLiveRms(): number {
    if (!this.playing || !this.analyser || !this.timeData) return 0;
    this.analyser.getByteTimeDomainData(this.timeData);
    let sumSq = 0;
    const len = this.timeData.length;
    for (let i = 0; i < len; i++) {
      const normalized = (this.timeData[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / len);
    // Boost typical speech RMS (~0.04..0.28) into a lively 0..1 range
    return Math.min(1, Math.max(0, (rms - 0.012) * 4.5));
  }

  public async speak(opts: PlayCoachVoiceOptions): Promise<void> {
    this.stop();

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      let arrayBuffer: ArrayBuffer;
      if (opts.audioUrl) {
        const res = await fetch(opts.audioUrl, { signal: controller.signal });
        if (!res.ok) {
          throw new Error('Không tải được tệp âm thanh tùy chỉnh.');
        }
        arrayBuffer = await res.arrayBuffer();
      } else {
        const res = await fetch('/api/health/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: opts.text,
            voiceGender: opts.voiceGender,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Lỗi giọng nói tiếng Việt (${res.status})`);
        }
        arrayBuffer = await res.arrayBuffer();
      }

      if (controller.signal.aborted) return;

      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      if (controller.signal.aborted) return;

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      if (this.analyser) {
        src.connect(this.analyser);
      } else {
        src.connect(ctx.destination);
      }

      this.source = src;
      this.playing = true;
      opts.onStart?.();

      src.onended = () => {
        if (this.source === src) {
          this.source = null;
          this.playing = false;
          opts.onEnd?.();
        }
      };

      src.start(0);
    } catch (err) {
      if (controller.signal.aborted) return;
      this.playing = false;
      const msg = err instanceof Error ? err.message : 'Không thể phát giọng nói tiếng Việt.';
      opts.onError?.(msg);
      opts.onEnd?.();
    }
  }
}

export const coachVoiceEngine = new CoachVoiceEngine();
