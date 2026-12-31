export const MIN_SPEED_PERCENT = 10;
export const MAX_SPEED_PERCENT = 250;
export const SPEED_STEP_PERCENT = 5;

export function clampSpeedPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 100;
  return Math.max(MIN_SPEED_PERCENT, Math.min(MAX_SPEED_PERCENT, Math.round(percent)));
}

/**
 * Steps speed up or down to the nearest multiple of `step` (default 5%).
 * Examples with step=5:
 * - 68% up -> 70%, 68% down -> 65%
 * - 70% up -> 75%, 70% down -> 65%
 */
export function stepSpeedPercent(
  currentPercent: number,
  direction: 1 | -1,
  step = SPEED_STEP_PERCENT
): number {
  const safeStep = Math.max(1, Math.round(step));
  const cur = clampSpeedPercent(currentPercent);
  const next =
    direction > 0
      ? Math.floor(cur / safeStep) * safeStep + safeStep
      : Math.ceil(cur / safeStep) * safeStep - safeStep;
  return clampSpeedPercent(next);
}
