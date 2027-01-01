import type { WorkoutRecord } from '../types/models';

export interface WorkoutPlayerAdapter {
  setTrack(trackIndex: number): void;
  setBarRange(startBar: number, endBar: number): { startTick: number; endTick: number };
  clearBarRange(): void;
  setPlaybackSpeed(ratio: number): void;
  getPlaybackSpeed(): number;
  setLooping(enabled: boolean): void;
  setMetronome(enabled: boolean): void;
  getMetronome(): boolean;
  setCountIn(enabled: boolean): void;
  setTrackMute(trackIndex: number, muted: boolean): void;
  seekToTick(tick: number): void;
  play(): void;
  pause(): void;
  stop(): void;
  isBackingTrackActive?: () => boolean;
  startExternalCountIn?: (speedRatio: number, onComplete: () => void) => () => void;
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
  onPracticed?: (workoutId: string) => void;
  onCompleted?: (workout: WorkoutRecord) => void;
}

export interface WorkoutNumericParams {
  startBar: number;
  endBar: number;
  startSpeed: number;
  targetSpeed: number;
  stepPercent: number;
  repeatsPerStep: number;
}

export function clampWorkoutNumbers(
  raw: Partial<WorkoutNumericParams>,
  maxBar?: number
): WorkoutNumericParams {
  const barCap = maxBar !== undefined ? Math.max(1, Math.round(maxBar)) : Number.POSITIVE_INFINITY;
  const validNum = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;

  const startBar = Math.max(1, Math.min(barCap, Math.round(validNum(raw.startBar, 1)) || 1));
  const endBar = Math.max(
    startBar,
    Math.min(barCap, Math.round(validNum(raw.endBar, startBar)) || startBar)
  );
  const startSpeed = Math.max(10, Math.min(200, Math.round(validNum(raw.startSpeed, 50)) || 50));
  const targetSpeed = Math.max(
    startSpeed,
    Math.min(250, Math.round(validNum(raw.targetSpeed, 100)) || 100)
  );
  const stepPercent = Math.max(1, Math.min(50, Math.round(validNum(raw.stepPercent, 5)) || 5));
  const repeatsPerStep = Math.max(
    1,
    Math.min(50, Math.round(validNum(raw.repeatsPerStep, 3)) || 3)
  );

  return { startBar, endBar, startSpeed, targetSpeed, stepPercent, repeatsPerStep };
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
  private handlingFinish = false;
  private stoppedAtStepStart = false;
  private prevMetronomeEnabled = false;
  private prevPlaybackSpeed = 1;
  private cancelPendingCountIn: (() => void) | null = null;

  constructor(adapter: WorkoutPlayerAdapter, callbacks: WorkoutEngineCallbacks = {}) {
    this.adapter = adapter;
    this.callbacks = callbacks;
  }

  getState(): WorkoutRuntimeState {
    return { ...this.state };
  }

  start(workout: WorkoutRecord): void {
    if (this.state.status === 'idle') {
      this.prevMetronomeEnabled = this.adapter.getMetronome();
      this.prevPlaybackSpeed = this.adapter.getPlaybackSpeed();
    }
    this.steps = buildSpeedSteps(workout.startSpeed, workout.targetSpeed, workout.stepPercent);
    this.handlingFinish = false;
    this.stoppedAtStepStart = false;

    this.adapter.setTrack(workout.trackIndex);
    const range = this.adapter.setBarRange(workout.startBar, workout.endBar);
    this.startTick = range.startTick;
    this.endTick = range.endTick;
    this.adapter.setMetronome(workout.metronomeEnabled);
    this.adapter.setTrackMute(workout.trackIndex, workout.muteSelectedTrack);

    this.state = {
      ...IDLE_STATE,
      status: 'playing',
      workout,
      repeatsPerStep: Math.max(1, Math.round(workout.repeatsPerStep)),
      totalSteps: this.steps.length,
    };

    this.enterStep(0);
    this.callbacks.onPracticed?.(workout.id);
  }

  pause(): void {
    if (this.state.status !== 'playing') return;
    const wasExternalCountIn = this.cancelPendingCountIn !== null;
    this.cancelExternalCountIn();
    if (wasExternalCountIn) {
      this.stoppedAtStepStart = true;
    }
    this.adapter.pause();
    this.updateState({ status: 'paused', isCountingIn: false });
  }

  stop(): void {
    if (this.state.status !== 'playing' && this.state.status !== 'paused') return;
    this.cancelExternalCountIn();
    this.adapter.stop();
    this.adapter.seekToTick(this.startTick);
    this.stoppedAtStepStart = true;
    this.updateState({
      status: 'paused',
      currentRepeat: 1,
      isCountingIn: false,
    });
  }

  resume(): void {
    if (this.state.status !== 'paused' || !this.state.workout) return;
    if (this.stoppedAtStepStart) {
      this.stoppedAtStepStart = false;
      this.updateState({ status: 'playing', isCountingIn: true });
      this.beginCurrentStepPlayback(true);
      return;
    }
    this.updateState({ status: 'playing' });
    this.adapter.play();
  }

  onPositionChanged(currentTick: number): void {
    if (this.state.status !== 'playing' || !this.state.workout) return;

    if (this.state.isCountingIn) {
      const rangeLength = Math.max(1, this.endTick - this.startTick);
      const lowThreshold = this.startTick + rangeLength * 0.35;
      if (currentTick >= this.startTick && currentTick <= lowThreshold) {
        this.updateState({ isCountingIn: false });
      }
    }
  }

  onPlayerFinished(): void {
    if (this.state.status !== 'playing' || !this.state.workout) return;
    if (this.handlingFinish) return;
    this.handlingFinish = true;

    try {
      // alphaTab fires playerFinished at the end of every loop pass (even while isLooping is true).
      // Advance the repeat counter until all repeatsPerStep have completed before changing speed.
      if (this.state.currentRepeat < this.state.repeatsPerStep) {
        const nextRepeat = this.state.currentRepeat + 1;
        this.updateState({ currentRepeat: nextRepeat, isCountingIn: false });

        if (nextRepeat >= this.state.repeatsPerStep) {
          // Turn off looping while entering the final repeat so alphaTab stops cleanly at endTick
          this.adapter.setLooping(false);
        }
        return;
      }

      const workout = this.state.workout;
      this.callbacks.onPracticed?.(workout.id);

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
      this.enterStep(this.stepIndex + 1);
    } finally {
      this.handlingFinish = false;
    }
  }

  repeatStep(): void {
    if (!this.state.workout || this.state.status === 'idle') return;
    this.enterStep(this.stepIndex);
  }

  previousStep(): void {
    if (!this.state.workout || this.state.status === 'idle') return;
    this.enterStep(this.stepIndex - 1);
  }

  nextStep(): void {
    if (!this.state.workout || this.state.status === 'idle') return;
    this.enterStep(this.stepIndex + 1);
  }

  restart(): void {
    if (!this.state.workout) return;
    this.start(this.state.workout);
  }

  exit(): void {
    if (this.state.status === 'idle') return;
    this.cancelExternalCountIn();
    const prevWorkout = this.state.workout;
    this.adapter.stop();
    this.adapter.clearBarRange();
    this.adapter.setLooping(false);
    this.adapter.setCountIn(false);
    this.adapter.setPlaybackSpeed(this.prevPlaybackSpeed);
    this.adapter.setMetronome(this.prevMetronomeEnabled);
    if (prevWorkout && prevWorkout.muteSelectedTrack) {
      this.adapter.setTrackMute(prevWorkout.trackIndex, false);
    }
    this.steps = [];
    this.stepIndex = 0;
    this.stoppedAtStepStart = false;
    this.state = { ...IDLE_STATE };
    this.callbacks.onStateChange?.(this.getState());
  }

  private enterStep(index: number): void {
    this.stepIndex = Math.max(0, Math.min(this.steps.length - 1, index));
    this.stoppedAtStepStart = false;
    const speed = this.steps[this.stepIndex];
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

  private cancelExternalCountIn(): void {
    this.cancelPendingCountIn?.();
    this.cancelPendingCountIn = null;
  }

  private beginCurrentStepPlayback(withCountIn: boolean): void {
    this.cancelExternalCountIn();
    const speedRatio = this.state.currentSpeed / 100;
    const shouldLoop = this.state.repeatsPerStep > 1;
    this.adapter.stop();
    this.adapter.setPlaybackSpeed(speedRatio);
    this.adapter.setLooping(shouldLoop);
    this.adapter.seekToTick(this.startTick);

    if (withCountIn && this.adapter.isBackingTrackActive?.() && this.adapter.startExternalCountIn) {
      this.adapter.setCountIn(false);
      this.cancelPendingCountIn = this.adapter.startExternalCountIn(speedRatio, () => {
        this.cancelPendingCountIn = null;
        if (this.state.status !== 'playing') return;
        this.updateState({ isCountingIn: false });
        this.adapter.play();
      });
      return;
    }

    this.adapter.setCountIn(withCountIn);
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
