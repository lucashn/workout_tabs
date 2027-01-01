import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebAudioCountInPlayer } from './countInPlayer';

describe('WebAudioCountInPlayer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits for suspended AudioContext.resume() before scheduling clicks and completion timer', async () => {
    vi.useFakeTimers();

    let resolveResume!: () => void;
    const resumePromise = new Promise<void>((r) => {
      resolveResume = r;
    });
    const startedOscs: number[] = [];

    class FakeAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 1.0;
      destination = {};
      resume = vi.fn(() => {
        return resumePromise.then(() => {
          this.state = 'running';
        });
      });
      close = vi.fn(() => Promise.resolve());
      createOscillator() {
        return {
          type: 'triangle',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: (t: number) => startedOscs.push(t),
          stop: vi.fn(),
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }

    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });

    const player = new WebAudioCountInPlayer();
    const onComplete = vi.fn();

    player.start(120, 4, onComplete);

    // Not scheduled yet while AudioContext is still resuming
    expect(startedOscs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2500);
    expect(onComplete).not.toHaveBeenCalled();

    // Once resumed, all 4 beats are scheduled and completion fires after 1 bar (2000ms + 30ms)
    resolveResume();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(startedOscs).toHaveLength(4);

    await vi.advanceTimersByTimeAsync(2050);
    expect(onComplete).toHaveBeenCalledTimes(1);

    player.destroy();
  });

  it('does not schedule clicks or fire onComplete if cancelled while AudioContext is resuming', async () => {
    vi.useFakeTimers();

    let resolveResume!: () => void;
    const resumePromise = new Promise<void>((r) => {
      resolveResume = r;
    });
    const startedOscs: number[] = [];

    class FakeAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 0;
      destination = {};
      resume = vi.fn(() => resumePromise);
      close = vi.fn(() => Promise.resolve());
      createOscillator() {
        return {
          type: 'triangle',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: (t: number) => startedOscs.push(t),
          stop: vi.fn(),
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
    }

    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });

    const player = new WebAudioCountInPlayer();
    const onComplete = vi.fn();
    const cancel = player.start(120, 4, onComplete);

    cancel();
    resolveResume();
    await vi.advanceTimersByTimeAsync(3000);

    expect(startedOscs).toHaveLength(0);
    expect(onComplete).not.toHaveBeenCalled();
    player.destroy();
  });
});
