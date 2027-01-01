import { describe, expect, it, vi } from 'vitest';
import type { WorkoutRecord } from '../types/models';
import {
  buildSpeedSteps,
  clampWorkoutNumbers,
  WorkoutEngine,
  type WorkoutPlayerAdapter,
  type WorkoutRuntimeState,
} from './workoutEngine';

function createMockAdapter(
  initial: { speed?: number; metronome?: boolean } = {}
): WorkoutPlayerAdapter {
  let speed = initial.speed ?? 1;
  let metronome = initial.metronome ?? false;
  return {
    setTrack: vi.fn(),
    setBarRange: vi.fn(() => ({ startTick: 1000, endTick: 2000 })),
    clearBarRange: vi.fn(),
    setPlaybackSpeed: vi.fn((r: number) => {
      speed = r;
    }),
    getPlaybackSpeed: vi.fn(() => speed),
    setLooping: vi.fn(),
    setMetronome: vi.fn((e: boolean) => {
      metronome = e;
    }),
    getMetronome: vi.fn(() => metronome),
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

describe('clampWorkoutNumbers', () => {
  it('clamps bounds and enforces endBar >= startBar and targetSpeed >= startSpeed', () => {
    expect(
      clampWorkoutNumbers(
        {
          startBar: 12,
          endBar: 3,
          startSpeed: 120,
          targetSpeed: 80,
          stepPercent: 99,
          repeatsPerStep: 0,
        },
        8
      )
    ).toEqual({
      startBar: 8,
      endBar: 8,
      startSpeed: 120,
      targetSpeed: 120,
      stepPercent: 50,
      repeatsPerStep: 3,
    });

    expect(clampWorkoutNumbers({}, 16)).toEqual({
      startBar: 1,
      endBar: 1,
      startSpeed: 50,
      targetSpeed: 100,
      stepPercent: 5,
      repeatsPerStep: 3,
    });
  });
});

describe('WorkoutEngine', () => {
  it('runs all steps with mandatory count-in on each speed transition and stops automatically at target', () => {
    const adapter = createMockAdapter();
    const states: WorkoutRuntimeState[] = [];
    const onPracticed = vi.fn();
    const onCompleted = vi.fn();

    const engine = new WorkoutEngine(adapter, {
      onStateChange: (s) => states.push(s),
      onPracticed,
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

    // Simulate end of rep 1/2 -> enters rep 2/2 at 80% and turns off looping
    engine.onPositionChanged(1100);
    engine.onPositionChanged(1900);
    engine.onPlayerFinished();
    engine.onPositionChanged(1050);
    expect(engine.getState().currentSpeed).toBe(80);
    expect(engine.getState().currentRepeat).toBe(2);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);

    // End of rep 2/2 -> transitions to 90% with mandatory count-in
    vi.mocked(adapter.setCountIn).mockClear();
    engine.onPlayerFinished();
    expect(onPracticed).toHaveBeenCalledWith('w1');
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(engine.getState().isCountingIn).toBe(true);
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(0.9);
    expect(adapter.setCountIn).toHaveBeenCalledWith(true);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(true);

    // Complete 90% (2 repeats)
    engine.onPositionChanged(1850);
    engine.onPlayerFinished();
    engine.onPositionChanged(1020);
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(2);
    engine.onPlayerFinished();
    expect(engine.getState().currentSpeed).toBe(100);
    expect(engine.getState().nextSpeed).toBeNull();
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(1.0);

    // Complete 100% (2 repeats) -> stops automatically and emits completion
    engine.onPositionChanged(1950);
    engine.onPlayerFinished();
    engine.onPositionChanged(1010);
    expect(engine.getState().status).toBe('playing');
    expect(engine.getState().currentRepeat).toBe(2);
    engine.onPlayerFinished();
    expect(onPracticed).toHaveBeenCalledTimes(4);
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
    engine.onPlayerFinished();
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

  it('keeps the same speed until all repeatsPerStep finish when playerFinished fires on every loop pass', () => {
    const adapter = createMockAdapter();
    const onCompleted = vi.fn();
    const engine = new WorkoutEngine(adapter, { onCompleted });

    engine.start(
      makeWorkout({
        startSpeed: 80,
        targetSpeed: 100,
        stepPercent: 10,
        repeatsPerStep: 3,
      })
    );

    expect(engine.getState().currentSpeed).toBe(80);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(true);

    // End of repeat 1/3 (alphaTab fires playerFinished on every loop wrap)
    engine.onPositionChanged(1050);
    engine.onPositionChanged(1950);
    engine.onPlayerFinished();
    expect(engine.getState().currentSpeed).toBe(80);
    expect(engine.getState().currentRepeat).toBe(2);
    expect(adapter.setPlaybackSpeed).toHaveBeenCalledTimes(1);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(true);

    // End of repeat 2/3 -> enters final repeat and disables looping so repeat 3 ends cleanly
    engine.onPositionChanged(1050);
    engine.onPositionChanged(1950);
    engine.onPlayerFinished();
    expect(engine.getState().currentSpeed).toBe(80);
    expect(engine.getState().currentRepeat).toBe(3);
    expect(adapter.setPlaybackSpeed).toHaveBeenCalledTimes(1);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);

    // End of repeat 3/3 -> now advances to 90% with count-in
    vi.mocked(adapter.setCountIn).mockClear();
    engine.onPositionChanged(1050);
    engine.onPositionChanged(1950);
    engine.onPlayerFinished();
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(engine.getState().isCountingIn).toBe(true);
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(0.9);
    expect(adapter.setCountIn).toHaveBeenCalledWith(true);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(true);

    // Complete 3 repeats at 90% -> advances to 100%
    engine.onPlayerFinished(); // rep 1 -> 2
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(2);
    engine.onPlayerFinished(); // rep 2 -> 3
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(3);
    engine.onPlayerFinished(); // rep 3 done -> 100%
    expect(engine.getState().currentSpeed).toBe(100);
    expect(engine.getState().currentRepeat).toBe(1);

    // Complete 3 repeats at 100% -> workout completed
    engine.onPlayerFinished(); // rep 1 -> 2
    expect(engine.getState().status).toBe('playing');
    engine.onPlayerFinished(); // rep 2 -> 3
    expect(engine.getState().status).toBe('playing');
    engine.onPlayerFinished(); // rep 3 done -> completed
    expect(engine.getState().status).toBe('completed');
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it('advances speed immediately after 1 pass when repeatsPerStep is 1', () => {
    const adapter = createMockAdapter();
    const engine = new WorkoutEngine(adapter);

    engine.start(
      makeWorkout({
        startSpeed: 80,
        targetSpeed: 90,
        stepPercent: 10,
        repeatsPerStep: 1,
      })
    );

    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);
    expect(engine.getState().currentSpeed).toBe(80);

    engine.onPlayerFinished();
    expect(engine.getState().currentSpeed).toBe(90);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);

    engine.onPlayerFinished();
    expect(engine.getState().status).toBe('completed');
  });

  it('resets currentRepeat on stop() and restarts the current step with count-in on resume()', () => {
    const adapter = createMockAdapter();
    const engine = new WorkoutEngine(adapter);

    engine.start(
      makeWorkout({
        startSpeed: 70,
        targetSpeed: 100,
        stepPercent: 10,
        repeatsPerStep: 3,
      })
    );

    // Advance to repeat 2/3
    engine.onPlayerFinished();
    expect(engine.getState().status).toBe('playing');
    expect(engine.getState().currentRepeat).toBe(2);

    // Stop resets to start of step and marks paused
    vi.mocked(adapter.stop).mockClear();
    vi.mocked(adapter.seekToTick).mockClear();
    vi.mocked(adapter.setCountIn).mockClear();
    vi.mocked(adapter.setLooping).mockClear();
    vi.mocked(adapter.play).mockClear();

    engine.stop();
    expect(engine.getState().status).toBe('paused');
    expect(engine.getState().currentSpeed).toBe(70);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(engine.getState().isCountingIn).toBe(false);
    expect(adapter.stop).toHaveBeenCalledTimes(1);
    expect(adapter.seekToTick).toHaveBeenCalledWith(1000);

    // Resume restarts the current step with mandatory count-in and looping re-enabled
    engine.resume();
    expect(engine.getState().status).toBe('playing');
    expect(engine.getState().currentSpeed).toBe(70);
    expect(engine.getState().currentRepeat).toBe(1);
    expect(engine.getState().isCountingIn).toBe(true);
    expect(adapter.setCountIn).toHaveBeenCalledWith(true);
    expect(adapter.setLooping).toHaveBeenCalledWith(true);
    expect(adapter.play).toHaveBeenCalledTimes(1);
  });

  it('restores previous speed, metronome, and clears bar range on exit() even after restart()', () => {
    const adapter = createMockAdapter({ speed: 1.0, metronome: false });
    const engine = new WorkoutEngine(adapter);

    engine.start(
      makeWorkout({
        startSpeed: 60,
        targetSpeed: 100,
        metronomeEnabled: true,
        muteSelectedTrack: true,
      })
    );
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(0.6);
    expect(adapter.setMetronome).toHaveBeenLastCalledWith(true);

    // Restart while active must preserve the pre-workout speed/metronome snapshot
    engine.restart();
    engine.exit();

    expect(adapter.clearBarRange).toHaveBeenCalledTimes(1);
    expect(adapter.setPlaybackSpeed).toHaveBeenLastCalledWith(1.0);
    expect(adapter.setMetronome).toHaveBeenLastCalledWith(false);
    expect(adapter.setTrackMute).toHaveBeenLastCalledWith(0, false);
    expect(adapter.setLooping).toHaveBeenLastCalledWith(false);
  });

  it('uses external count-in before calling play() when backing track is active and cancels on pause()', () => {
    let finishCountIn: (() => void) | null = null;
    const cancelSpy = vi.fn();
    const adapter: WorkoutPlayerAdapter = {
      ...createMockAdapter(),
      isBackingTrackActive: vi.fn(() => true),
      startExternalCountIn: vi.fn((_ratio, onComplete) => {
        finishCountIn = onComplete;
        return cancelSpy;
      }),
    };

    const engine = new WorkoutEngine(adapter);
    engine.start(makeWorkout({ startSpeed: 80, targetSpeed: 90, stepPercent: 10, repeatsPerStep: 1 }));

    // External count-in started; native countIn disabled; play() waits for count-in completion
    expect(adapter.setCountIn).toHaveBeenLastCalledWith(false);
    expect(adapter.startExternalCountIn).toHaveBeenCalledWith(0.8, expect.any(Function));
    expect(adapter.play).not.toHaveBeenCalled();
    expect(engine.getState().isCountingIn).toBe(true);

    // Complete count-in -> now play() is invoked
    finishCountIn!();
    expect(engine.getState().isCountingIn).toBe(false);
    expect(adapter.play).toHaveBeenCalledTimes(1);

    // Transition to 90% triggers another external count-in; pausing mid-count-in cancels it
    vi.mocked(adapter.play).mockClear();
    engine.onPlayerFinished();
    expect(adapter.startExternalCountIn).toHaveBeenLastCalledWith(0.9, expect.any(Function));
    expect(adapter.play).not.toHaveBeenCalled();

    engine.pause();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(engine.getState().status).toBe('paused');
  });
});
