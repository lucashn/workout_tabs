/**
 * Lightweight 1-bar Web Audio count-in used when a backing track drives playback
 * (alphaTab skips its built-in count-in while backing track media is enabled).
 */
export class WebAudioCountInPlayer {
  private ctx: AudioContext | null = null;
  private cancelCurrent: (() => void) | null = null;

  start(bpm: number, beatsPerBar: number, onComplete: () => void): () => void {
    this.cancel();

    const safeBpm = Number.isFinite(bpm) && bpm > 0 ? Math.max(20, Math.min(400, bpm)) : 120;
    const beats = Math.max(1, Math.min(16, Math.round(beatsPerBar) || 4));
    const beatSec = 60 / safeBpm;
    const totalMs = Math.round(beats * beatSec * 1000);

    let cancelled = false;
    let timer: number | null = null;
    const oscillators: OscillatorNode[] = [];
    const ctx = this.ensureContext();

    const scheduleClicksAndTimer = () => {
      if (cancelled) return;
      if (ctx) {
        const startAt = ctx.currentTime + 0.03;
        for (let i = 0; i < beats; i++) {
          const t = startAt + i * beatSec;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(i === 0 ? 1200 : 880, t);
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime(i === 0 ? 0.35 : 0.22, t + 0.005);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.07);
          oscillators.push(osc);
        }
      }

      timer = window.setTimeout(() => {
        timer = null;
        if (cancelled) return;
        this.cancelCurrent = null;
        onComplete();
      }, totalMs + 30);
    };

    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .catch(() => {})
        .finally(scheduleClicksAndTimer);
    } else {
      scheduleClicksAndTimer();
    }

    const cancel = () => {
      if (cancelled) return;
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      for (const osc of oscillators) {
        try {
          osc.stop();
        } catch {
          // already stopped
        }
      }
      if (this.cancelCurrent === cancel) {
        this.cancelCurrent = null;
      }
    };

    this.cancelCurrent = cancel;
    return cancel;
  }

  cancel(): void {
    this.cancelCurrent?.();
    this.cancelCurrent = null;
  }

  destroy(): void {
    this.cancel();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }
}
