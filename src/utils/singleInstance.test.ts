import { describe, expect, it, vi } from 'vitest';
import {
  SingleInstanceGuard,
  type SingleInstanceChannel,
  type SingleInstanceLockManager,
} from './singleInstance';

function createMockBus() {
  const peers = new Set<(ev: { data: unknown }) => void>();

  const createChannel = (): SingleInstanceChannel => {
    const localListeners = new Set<(ev: { data: unknown }) => void>();
    const dispatch = (ev: { data: unknown }) => {
      for (const fn of localListeners) fn(ev);
    };
    peers.add(dispatch);

    return {
      postMessage(msg: unknown) {
        for (const peer of peers) {
          if (peer !== dispatch) peer({ data: msg });
        }
      },
      addEventListener(_type, listener) {
        localListeners.add(listener);
      },
      removeEventListener(_type, listener) {
        localListeners.delete(listener);
      },
      close() {
        peers.delete(dispatch);
        localListeners.clear();
      },
    };
  };

  return { createChannel };
}

function createMockLocks(): SingleInstanceLockManager {
  let held = false;
  const waiters: Array<() => void> = [];

  const acquireNext = () => {
    const next = waiters.shift();
    if (next) next();
  };

  return {
    async request(_name, options, callback) {
      if (held) {
        if (options.ifAvailable) {
          await callback(null);
          return;
        }
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      held = true;
      try {
        await callback({ name: _name });
      } finally {
        held = false;
        acquireNext();
      }
    },
  };
}

describe('SingleInstanceGuard', () => {
  it('enforces single instance with Web Locks + BroadcastChannel and supports takeover and close recovery', async () => {
    const bus = createMockBus();
    const locks = createMockLocks();

    const aActive = vi.fn();
    const aInactive = vi.fn();
    const bActive = vi.fn();
    const bInactive = vi.fn();

    const guardA = new SingleInstanceGuard(
      { onBecomeActive: aActive, onBecomeInactive: aInactive },
      { locks, createChannel: bus.createChannel }
    );
    const guardB = new SingleInstanceGuard(
      { onBecomeActive: bActive, onBecomeInactive: bInactive },
      { locks, createChannel: bus.createChannel }
    );

    expect(await guardA.start()).toBe(true);
    expect(guardA.isActive()).toBe(true);
    expect(aActive).toHaveBeenCalledTimes(1);

    // Second instance is blocked immediately
    expect(await guardB.start()).toBe(false);
    expect(guardB.isActive()).toBe(false);
    expect(bActive).not.toHaveBeenCalled();
    expect(bInactive).toHaveBeenCalledWith('existing');

    // User clicks "Usar nesta aba" in B -> A deactivates, B becomes active
    expect(await guardB.takeover()).toBe(true);
    expect(guardB.isActive()).toBe(true);
    expect(guardA.isActive()).toBe(false);
    expect(aInactive).toHaveBeenCalledWith('taken-over');
    expect(bActive).toHaveBeenCalledTimes(1);

    // Closing B automatically lets A re-acquire
    guardB.destroy();
    await new Promise((r) => setTimeout(r, 90));
    expect(guardA.isActive()).toBe(true);
    expect(aActive).toHaveBeenCalledTimes(2);

    guardA.destroy();
  });

  it('enforces single instance via BroadcastChannel fallback when Web Locks is unavailable (HTTP LAN)', async () => {
    const bus = createMockBus();

    const aActive = vi.fn();
    const aInactive = vi.fn();
    const bActive = vi.fn();
    const bInactive = vi.fn();

    const guardA = new SingleInstanceGuard(
      { onBecomeActive: aActive, onBecomeInactive: aInactive },
      { locks: null, createChannel: bus.createChannel, probeTimeoutMs: 30 }
    );
    const guardB = new SingleInstanceGuard(
      { onBecomeActive: bActive, onBecomeInactive: bInactive },
      { locks: null, createChannel: bus.createChannel, probeTimeoutMs: 30 }
    );

    expect(await guardA.start()).toBe(true);
    expect(guardA.isActive()).toBe(true);

    expect(await guardB.start()).toBe(false);
    expect(guardB.isActive()).toBe(false);
    expect(bInactive).toHaveBeenCalledWith('existing');

    expect(await guardB.takeover()).toBe(true);
    expect(guardB.isActive()).toBe(true);
    expect(guardA.isActive()).toBe(false);
    expect(aInactive).toHaveBeenCalledWith('taken-over');

    guardB.destroy();
    guardA.destroy();
  });
});
