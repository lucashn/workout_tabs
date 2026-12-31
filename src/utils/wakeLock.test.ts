// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WakeLockManager } from './wakeLock';

function makeSentinel() {
  return {
    released: false,
    release: vi.fn(async function (this: { released: boolean }) {
      this.released = true;
    }),
    addEventListener: vi.fn(),
  };
}

describe('WakeLockManager', () => {
  const originalWakeLock = (navigator as unknown as { wakeLock?: unknown }).wakeLock;

  afterEach(() => {
    Object.defineProperty(navigator, 'wakeLock', {
      value: originalWakeLock,
      configurable: true,
      writable: true,
    });
  });

  it('deduplicates concurrent acquire() calls into a single request', async () => {
    let resolveReq!: (s: ReturnType<typeof makeSentinel>) => void;
    const sentinel = makeSentinel();
    const request = vi.fn(
      () =>
        new Promise<ReturnType<typeof makeSentinel>>((resolve) => {
          resolveReq = resolve;
        })
    );

    Object.defineProperty(navigator, 'wakeLock', {
      value: { request },
      configurable: true,
      writable: true,
    });

    const mgr = new WakeLockManager();
    const p1 = mgr.acquire();
    const p2 = mgr.acquire();

    expect(request).toHaveBeenCalledTimes(1);
    resolveReq(sentinel);
    await Promise.all([p1, p2]);

    await mgr.release();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    mgr.destroy();
  });

  it('releases a sentinel immediately if release() was called while requesting', async () => {
    let resolveReq!: (s: ReturnType<typeof makeSentinel>) => void;
    const sentinel = makeSentinel();
    const request = vi.fn(
      () =>
        new Promise<ReturnType<typeof makeSentinel>>((resolve) => {
          resolveReq = resolve;
        })
    );

    Object.defineProperty(navigator, 'wakeLock', {
      value: { request },
      configurable: true,
      writable: true,
    });

    const mgr = new WakeLockManager();
    const acquirePromise = mgr.acquire();
    await mgr.release();
    resolveReq(sentinel);
    await acquirePromise;

    expect(sentinel.release).toHaveBeenCalledTimes(1);
    mgr.destroy();
  });
});
