import type { WorkoutRecord } from '../types/models';

export interface WorkoutPlayerAdapter {
  setTrack(trackIndex: number): void;
  setBarRange(startBar: number, endBar: number): { startTick: number; endTick: number };
  setPlaybackSpeed(ratio: number): void;
  setLooping(enabled: boolean): void;
  setMetronome(enabled: boolean): void;
  setCountIn(enabled: boolean): void;
  setTrackMute(trackIndex: number, muted: boolean): void;
  seekToTick(tick: number): void;
  play(): void;
  pause(): void;
  stop(): void;
}

export type WorkoutStatus = 'idle' | 'playing' | 'paused' | 'completed';

export interface WorkoutRuntimeState {
  status: WorkoutStatus;
  workout: WorkoutRecord | null;
  currentSpeed: number;
  nextSpeed: number | null;
  currentRepeat: number;
  repeatsPerStep: number;
  completedSteps: number;
  totalSteps: number;
  isCountingIn: boolean;
}

export interface WorkoutEngineCallbacks {
  onStateChange?: (state: WorkoutRuntimeState) => void;
  onStepCompleted?: (workoutId: string, completedSpeedPercent: number) => void;
  onCompleted?: (workout: WorkoutRecord) => void;
}

export function buildSpeedSteps(
  startSpeed: number,
  targetSpeed: number,
  stepPercent: number
): number[] {
  const safeStart = Math.max(10, Math.round(startSpeed));
  const safeTarget = Math.max(safeStart, Math.round(targetSpeed));
  const safeStep = Math.max(1, Math.round(stepPercent));

  const steps: number[] = [];
  let current = safeStart;
  while (current < safeTarget) {
    steps.push(current);
    current += safeStep;
  }
  steps.push(safeTarget);
  return steps;
}

const IDLE_STATE: WorkoutRuntimeState = {
  status: 'idle',
  workout: null,
  currentSpeed: 100,
  nextSpeed: null,
  currentRepeat: 0,
  repeatsPerStep: 1,
  completedSteps: 0,
  totalSteps: 0,
  isCountingIn: false,
};

export class WorkoutEngine {
  private readonly adapter: WorkoutPlayerAdapter;
  private readonly callbacks: WorkoutEngineCallbacks;

  private state: WorkoutRuntimeState = { ...IDLE_STATE };
  private steps: number[] = [];
  private stepIndex = 0;
  private startTick = 0;
  private endTick = 0;
  private lastTick: number | null = null;
  private seenHighTickInPass = false;
  private handlingFinish = false;

  constructor(adapter: WorkoutPlayerAdapter, callbacks: WorkoutEngineCallbacks = {}) {
    this.adapter = adapter;
    this.callbacks = callbacks;
  }

  getState(): WorkoutRuntimeState {
    return { ...this.state };
  }

  start(workout: WorkoutRecord): void {
    this.steps = buildSpeedSteps(workout.startSpeed, workout.targetSpeed, workout.stepPercent);
    this.stepIndex = 0;
    this.lastTick = null;
    this.seenHighTickInPass = false;
    this.handlingFinish = false;

    this.adapter.setTrack(workout.trackIndex);
    const range = this.adapter.setBarRange(workout.startBar, workout.endBar);
    this.startTick = range.startTick;
    this.endTick = range.endTick;
    this.adapter.setMetronome(workout.metronomeEnabled);
    this.adapter.setTrackMute(workout.trackIndex, workout.muteSelectedTrack);

    const speed = this.steps[0];
    this.updateState({
      status: 'playing',
      workout,
      currentSpeed: speed,
      nextSpeed: this.steps[1] ?? null,
      currentRepeat: 1,
      repeatsPerStep: Math.max(1, Math.round(workout.repeatsPerStep)),
      completedSteps: 0,
      totalSteps: this.steps.length,
      isCountingIn: true,
    });

    this.beginCurrentStepPlayback(true);
  }

  pause(): void {
    if (this.state.status !== 'playing') return;
    this.adapter.pause();
    this.updateState({ status: 'paused', isCountingIn: false });
  }

  resume(): void {
    if (this.state.status !== 'paused' || !this.state.workout) return;
    this.updateState({ status: 'playing' });
    this.adapter.play();
  }

  onPositionChanged(currentTick: number): void {
    if (this.state.status !== 'playing' || !this.state.workout) return;

    const rangeLength = Math.max(1, this.endTick - this.startTick);
    const highThreshold = this.startTick + rangeLength * 0.65;
    const lowThreshold = this.startTick + rangeLength * 0.35;

    if (this.state.isCountingIn && currentTick >= this.startTick && currentTick <= lowThreshold) {
      this.updateState({ isCountingIn: false });
    }

    if (currentTick >= highThreshold) {
      this.seenHighTickInPass = true;
    }

    const wrappedAround =
      this.lastTick !== null &&
      this.seenHighTickInPass &&
      this.lastTick >= highThreshold &&
      currentTick <= lowThreshold;

    this.lastTick = currentTick;

    if (wrappedAround && this.state.currentRepeat < this.state.repeatsPerStep) {
      this.seenHighTickInPass = false;
      const nextRepeat = this.state.currentRepeat + 1;
      this.updateState({ currentRepeat: nextRepeat, isCountingIn: false });

      if (nextRepeat >= this.state.repeatsPerStep) {
        // Turn off looping so alphaTab stops cleanly at endTick and emits playerFinished
        this.adapter.setLooping(false);
      }
    }
  }

  onPlayerFinished(): void {
    if (this.state.status !== 'playing' || !this.state.workout) return;
    if (this.handlingFinish) return;
    this.handlingFinish = true;

    try {
      const workout = this.state.workout;
      const completedSpeed = this.state.currentSpeed;
      this.callbacks.onStepCompleted?.(workout.id, completedSpeed);

      if (this.stepIndex >= this.steps.length - 1) {
        this.adapter.setLooping(false);
        this.adapter.setCountIn(false);
        this.updateState({
          status: 'completed',
          completedSteps: this.steps.length,
          nextSpeed: null,
          isCountingIn: false,
        });
        this.callbacks.onCompleted?.(workout);
        return;
      }

      // Advance to the next speed step with a mandatory 1-bar count-in at the new BPM
      this.stepIndex += 1;
      const nextSpeed = this.steps[this.stepIndex];
      this.lastTick = null;
      this.seenHighTickInPass = false;

      this.updateState({
        status: 'playing',
        currentSpeed: nextSpeed,
        nextSpeed: this.steps[this.stepIndex + 1] ?? null,
        currentRepeat: 1,
        completedSteps: this.stepIndex,
        isCountingIn: true,
      });

      this.beginCurrentStepPlayback(true);
    } finally {
      this.handlingFinish = false;
    }
  }

  repeatStep(): void {
    if (!this.state.workout || this.state.status === 'idle') return;
    this.lastTick = null;
    this.seenHighTickInPass = false;
    this.updateState({
      status: 'playing',
      currentRepeat: 1,
      isCountingIn: true,
    });
    this.beginCurrentStepPlayback(true);
  }

  previousStep(): void {
    if (!this.state.workout || this.state.status === 'idle') return;
    this.stepIndex = Math.max(0, this.stepIndex - 1);
    const speed = this.steps[this.stepIndex];
    this.lastTick = null;
    this.seenHighTickInPass = false;
    this.updateState({
      status: 'playing',
      currentSpeed: speed,
      nextSpeed: this.steps[this.stepIndex + 1] ?? null,
      currentRepeat: 1,
      completedSteps: this.stepIndex,
      isCountingIn: true,
    });
    this.beginCurrentStepPlayback(true);
  }

  nextStep(): void {
    if (!this.state.workout || this.state.status === 'idle') return;
    this.stepIndex = Math.min(this.steps.length - 1, this.stepIndex + 1);
    const speed = this.steps[this.stepIndex];
    this.lastTick = null;
    this.seenHighTickInPass = false;
    this.updateState({
      status: 'playing',
      currentSpeed: speed,
      nextSpeed: this.steps[this.stepIndex + 1] ?? null,
      currentRepeat: 1,
      completedSteps: this.stepIndex,
      isCountingIn: true,
    });
    this.beginCurrentStepPlayback(true);
  }

  restart(): void {
    if (!this.state.workout) return;
    this.start(this.state.workout);
  }

  exit(): void {
    if (this.state.status === 'idle') return;
    const prevWorkout = this.state.workout;
    this.adapter.stop();
    this.adapter.setLooping(false);
    this.adapter.setCountIn(false);
    if (prevWorkout && prevWorkout.muteSelectedTrack) {
      this.adapter.setTrackMute(prevWorkout.trackIndex, false);
    }
    this.steps = [];
    this.stepIndex = 0;
    this.lastTick = null;
    this.seenHighTickInPass = false;
    this.state = { ...IDLE_STATE };
    this.callbacks.onStateChange?.(this.getState());
  }

  private beginCurrentStepPlayback(withCountIn: boolean): void {
    const speedRatio = this.state.currentSpeed / 100;
    const shouldLoop = this.state.repeatsPerStep > 1;
    this.adapter.stop();
    this.adapter.setPlaybackSpeed(speedRatio);
    this.adapter.setCountIn(withCountIn);
    this.adapter.setLooping(shouldLoop);
    this.adapter.seekToTick(this.startTick);
    this.adapter.play();
  }

  private updateState(partial: Partial<WorkoutRuntimeState>): void {
    this.state = {
      ...this.state,
      ...partial,
    };
    this.callbacks.onStateChange?.(this.getState());
  }
}
