import { describe, expect, it, vi } from 'vitest';
import type { WorkoutRecord } from '../types/models';
import {
  buildSpeedSteps,
  WorkoutEngine,
  type WorkoutPlayerAdapter,
  type WorkoutRuntimeState,
} from './workoutEngine';

function createMockAdapter(): WorkoutPlayerAdapter {
  return {
    setTrack: vi.fn(),
    setBarRange: vi.fn(() => ({ startTick: 1000, endTick: 2000 })),
    setPlaybackSpeed: vi.fn(),
    setLooping: vi.fn(),
    setMetronome: vi.fn(),
    setCountIn: vi.fn(),
    setTrackMute: vi.fn(),
    seekToTick: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
  };
}

function makeWorkout(overrides: Partial<WorkoutRecord> = {}): WorkoutRecord {
  return {
    id: 'w1',
    tabId: 'tab1',
    name: 'Solo Principal',
    trackIndex: 0,
    startBar: 2,
    endBar: 3,
    startSpeed: 80,
    targetSpeed: 100,
    stepPercent: 10,
    repeatsPerStep: 2,
    metronomeEnabled: true,
    muteSelectedTrack: true,
    lastPracticedAt: null,
    bestSpeedPercent: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('buildSpeedSteps', () => {
  it('builds ascending steps inclusive of target speed', () => {
    expect(buildSpeedSteps(50, 100, 5)).toEqual([
      50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100,
    ]);
    expect(buildSpeedSteps(80, 95, 10)).toEqual([80, 90, 95]);
    expect(buildSpeedSteps(100, 100, 5)).toEqual([100]);
  });
});

describe('WorkoutEngine', () => {
  it('runs all steps with mandatory count-in on each speed transition and stops automatically at target', () => {
    const adapter = createMockAdapter();
    const states: WorkoutRuntimeState[] = [];
    const onStepCompleted = vi.fn();
    const onCompleted = vi.fn();

    const engine = new WorkoutEngine(adapter, {
      onStateChange: (s) => states.push(s),
      onStepCompleted,
      onCompleted,
    });

    const workout = makeWorkout();
    engine.start(workout);

    // Step 1: 80%, rep 1/2
    expect(engine.getState().currentSpeed).toBe(80);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(engine.getState().totalSteps).toBe(3);
    expect(adapter.setTrack).toHaveBeenCalledWith(0);
    expect(adapter.setTrackMute).toHaveBeenCalledWith(0, true);
    expect(adapter.setMetronome).toHaveBeenCalledWith(true);
    expect(adapter.setPlaybackSpeed).toHaveBeenCalledWith(0.8);
    expect(adapter.setLooping).toHaveBeenCalledWith(true);
    expect(adapter.setCountIn).toHaveBeenCalledWith(true);

    // Simulate wrap-around for rep 1 -> rep 2 at 80%
    engine.onPositionChanged(1100);
    engine.onPositionChanged(1900);
    engine.onPositionChanged(1050);
    expect(engine.getState().currentRepeat).toBe(2);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);

    // End of rep 2/2 -> transitions to 90% with mandatory count-in
    vi.mocked(adapter.setCountIn).mockClear();
    engine.onPlayerFinished();
    expect(onStepCompleted).toHaveBeenCalledWith('w1', 80);
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(engine.getState().isCountingIn).toBe(true);
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(0.9);
    expect(adapter.setCountIn).toHaveBeenCalledWith(true);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(true);

    // Complete 90%
    engine.onPositionChanged(1850);
    engine.onPositionChanged(1020);
    engine.onPlayerFinished();
    expect(onStepCompleted).toHaveBeenCalledWith('w1', 90);
    expect(engine.getState().currentSpeed).toBe(100);
    expect(engine.getState().nextSpeed).toBeNull();
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(1.0);

    // Complete 100% -> stops automatically and emits completion
    engine.onPositionChanged(1950);
    engine.onPositionChanged(1010);
    engine.onPlayerFinished();
    expect(onStepCompleted).toHaveBeenCalledWith('w1', 100);
    expect(engine.getState().status).toBe('completed');
    expect(engine.getState().completedSteps).toBe(3);
    expect(onCompleted).toHaveBeenCalledWith(workout);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);
    expect(states.length).toBeGreaterThan(5);
  });

  it('supports repeatStep, previousStep, nextStep, restart, and exit controls', () => {
    const adapter = createMockAdapter();
    const engine = new WorkoutEngine(adapter);
    engine.start(makeWorkout());

    engine.nextStep();
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(1);

    engine.nextStep();
    expect(engine.getState().currentSpeed).toBe(100);
    // Cannot exceed target
    engine.nextStep();
    expect(engine.getState().currentSpeed).toBe(100);

    engine.previousStep();
    expect(engine.getState().currentSpeed).toBe(90);

    engine.onPositionChanged(1800);
    engine.onPositionChanged(1100);
    expect(engine.getState().currentRepeat).toBe(2);

    engine.repeatStep();
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(1);

    engine.restart();
    expect(engine.getState().currentSpeed).toBe(80);
    expect(engine.getState().currentRepeat).toBe(1);

    engine.exit();
    expect(engine.getState().status).toBe('idle');
    expect(adapter.setTrackMute).toHaveBeenLastCalledWith(0, false);
  });
});
