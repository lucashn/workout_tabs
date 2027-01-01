import { generateId } from '../storage/hash';

export type SingleInstanceInactiveReason = 'existing' | 'taken-over';

export interface SingleInstanceCallbacks {
  onBecomeActive: () => void;
  onBecomeInactive: (reason: SingleInstanceInactiveReason) => void;
}

export interface SingleInstanceChannel {
  postMessage: (msg: unknown) => void;
  addEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
  removeEventListener: (type: 'message', listener: (ev: { data: unknown }) => void) => void;
  close: () => void;
}

export interface SingleInstanceLockManager {
  request: (
    name: string,
    options: { ifAvailable?: boolean },
    callback: (lock: unknown | null) => Promise<void> | void
  ) => Promise<void>;
}

export interface SingleInstanceOptions {
  lockName?: string;
  channelName?: string;
  probeTimeoutMs?: number;
  createChannel?: (name: string) => SingleInstanceChannel | null;
  locks?: SingleInstanceLockManager | null;
}

interface InstanceMessage {
  type: 'probe' | 'alive' | 'takeover' | 'released';
  from: string;
}

const DEFAULT_LOCK_NAME = 'workout-tabs:active-instance';
const DEFAULT_CHANNEL_NAME = 'workout-tabs:single-instance';

function defaultCreateChannel(name: string): SingleInstanceChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

function defaultLockManager(): SingleInstanceLockManager | null {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: SingleInstanceLockManager }).locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

function isInstanceMessage(data: unknown): data is InstanceMessage {
  if (!data || typeof data !== 'object') return false;
  const m = data as Record<string, unknown>;
  return (
    typeof m.from === 'string' &&
    (m.type === 'probe' || m.type === 'alive' || m.type === 'takeover' || m.type === 'released')
  );
}

/**
 * Ensures only one browser tab/window runs the application actively at a time.
 *
 * Uses the Web Locks API (`navigator.locks`) when available (HTTPS / localhost) for
 * instant 0 ms detection and crash-safe lock release, coordinated with `BroadcastChannel`
 * for voluntary handoff ("takeover") and auto-recovery when the active tab closes.
 * Falls back to a `BroadcastChannel` probe handshake on non-secure origins (HTTP LAN).
 */
export class SingleInstanceGuard {
  private readonly instanceId = generateId();
  private readonly lockName: string;
  private readonly probeTimeoutMs: number;
  private readonly callbacks: SingleInstanceCallbacks;
  private readonly locks: SingleInstanceLockManager | null;
  private readonly channel: SingleInstanceChannel | null;

  private active = false;
  private acquiring = false;
  private destroyed = false;
  private releaseLock: (() => void) | null = null;
  private probeResolve: ((foundActive: boolean) => void) | null = null;
  private probeTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(callbacks: SingleInstanceCallbacks, options: SingleInstanceOptions = {}) {
    this.callbacks = callbacks;
    this.lockName = options.lockName ?? DEFAULT_LOCK_NAME;
    this.probeTimeoutMs = options.probeTimeoutMs ?? 120;
    this.locks = options.locks !== undefined ? options.locks : defaultLockManager();
    const createChannel = options.createChannel ?? defaultCreateChannel;
    this.channel = createChannel(options.channelName ?? DEFAULT_CHANNEL_NAME);
  }

  isActive(): boolean {
    return this.active;
  }

  async start(): Promise<boolean> {
    if (this.destroyed) return false;
    this.channel?.addEventListener('message', this.handleMessage);
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageHide);
    }
    return this.tryAcquire(false);
  }

  async takeover(): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.active) return true;
    this.post({ type: 'takeover', from: this.instanceId });
    return this.tryAcquire(true);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearTimers();
    if (this.probeResolve) {
      this.probeResolve(false);
      this.probeResolve = null;
    }
    const wasActive = this.active;
    this.active = false;
    this.releaseCurrentLock();
    if (wasActive) {
      this.post({ type: 'released', from: this.instanceId });
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.handlePageHide);
    }
    this.channel?.removeEventListener('message', this.handleMessage);
    this.channel?.close();
  }

  private readonly handlePageHide = (): void => {
    if (this.active) {
      this.active = false;
      this.releaseCurrentLock();
      this.post({ type: 'released', from: this.instanceId });
    }
  };

  private readonly handleMessage = (ev: { data: unknown }): void => {
    if (this.destroyed || !isInstanceMessage(ev.data)) return;
    const msg = ev.data;
    if (msg.from === this.instanceId) return;

    switch (msg.type) {
      case 'probe':
        if (this.active) {
          this.post({ type: 'alive', from: this.instanceId });
        }
        break;
      case 'alive':
        if (this.probeResolve) {
          this.clearProbeTimer();
          const resolve = this.probeResolve;
          this.probeResolve = null;
          resolve(true);
        }
        break;
      case 'takeover':
        if (this.active) {
          this.active = false;
          this.callbacks.onBecomeInactive('taken-over');
          this.releaseCurrentLock();
        }
        break;
      case 'released':
        if (!this.active && !this.acquiring) {
          if (this.retryTimer !== null) clearTimeout(this.retryTimer);
          const jitter = Math.floor(Math.random() * 35);
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (!this.destroyed && !this.active && !this.acquiring) {
              void this.tryAcquire(false);
            }
          }, 25 + jitter);
        }
        break;
    }
  };

  private post(msg: InstanceMessage): void {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // channel may already be closed
    }
  }

  private releaseCurrentLock(): void {
    const release = this.releaseLock;
    this.releaseLock = null;
    release?.();
  }

  private clearProbeTimer(): void {
    if (this.probeTimer !== null) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearProbeTimer();
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private async tryAcquire(waitForLock: boolean): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.active) return true;
    if (this.acquiring) return false;
    this.acquiring = true;

    try {
      if (this.locks) {
        return await this.acquireWithWebLocks(waitForLock);
      }
      return await this.acquireWithBroadcast(waitForLock);
    } finally {
      this.acquiring = false;
    }
  }

  private acquireWithWebLocks(waitForLock: boolean): Promise<boolean> {
    return new Promise<boolean>((resolveAcquire) => {
      const locks = this.locks!;
      let settled = false;
      const settle = (value: boolean) => {
        if (settled) return;
        settled = true;
        resolveAcquire(value);
      };

      const reqOptions = waitForLock ? {} : { ifAvailable: true };
      void locks
        .request(this.lockName, reqOptions, (lock) => {
          if (this.destroyed) {
            settle(false);
            return;
          }
          if (!lock) {
            this.callbacks.onBecomeInactive('existing');
            settle(false);
            return;
          }

          return new Promise<void>((releaseLock) => {
            this.releaseLock = releaseLock;
            this.active = true;
            this.callbacks.onBecomeActive();
            settle(true);
          });
        })
        .catch(() => {
          // If Web Locks fails unexpectedly, fall back cleanly so app stays usable
          if (!this.destroyed && !this.active) {
            this.active = true;
            this.callbacks.onBecomeActive();
            settle(true);
          } else {
            settle(false);
          }
        });
    });
  }

  private async acquireWithBroadcast(forceTakeover: boolean): Promise<boolean> {
    if (forceTakeover || !this.channel) {
      this.active = true;
      this.callbacks.onBecomeActive();
      return true;
    }

    const foundActive = await new Promise<boolean>((resolve) => {
      this.probeResolve = resolve;
      this.post({ type: 'probe', from: this.instanceId });
      this.probeTimer = setTimeout(() => {
        this.probeTimer = null;
        if (this.probeResolve) {
          this.probeResolve = null;
          resolve(false);
        }
      }, this.probeTimeoutMs);
    });

    if (this.destroyed) return false;
    if (foundActive) {
      this.callbacks.onBecomeInactive('existing');
      return false;
    }

    this.active = true;
    this.callbacks.onBecomeActive();
    return true;
  }
}
