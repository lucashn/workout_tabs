interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: string, listener: () => void): void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

export class WakeLockManager {
  private sentinel: WakeLockSentinelLike | null = null;
  private shouldHold = false;
  private requesting = false;
  private readonly handleVisibility = () => {
    if (document.visibilityState === 'visible' && this.shouldHold && !this.sentinel) {
      void this.requestLock();
    }
  };

  constructor() {
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  async acquire(): Promise<void> {
    this.shouldHold = true;
    await this.requestLock();
  }

  async release(): Promise<void> {
    this.shouldHold = false;
    const current = this.sentinel;
    this.sentinel = null;
    if (current && !current.released) {
      try {
        await current.release();
      } catch {
        // ignore release failures
      }
    }
  }

  destroy(): void {
    document.removeEventListener('visibilitychange', this.handleVisibility);
    void this.release();
  }

  private async requestLock(): Promise<void> {
    if (this.requesting || this.sentinel) return;
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock) return;
    this.requesting = true;
    try {
      const sentinel = await nav.wakeLock.request('screen');
      if (!this.shouldHold) {
        await sentinel.release();
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
      });
    } catch {
      // Wake Lock can be denied in background or battery saver mode
    } finally {
      this.requesting = false;
    }
  }
}
