import { describe, expect, it } from 'vitest';
import { clampSpeedPercent, stepSpeedPercent } from './speedUtils';

describe('speedUtils', () => {
  it('rounds non-multiples of 5% to the nearest 5% multiple in the requested direction', () => {
    expect(stepSpeedPercent(68, 1)).toBe(70);
    expect(stepSpeedPercent(68, -1)).toBe(65);
    expect(stepSpeedPercent(66, 1)).toBe(70);
    expect(stepSpeedPercent(66, -1)).toBe(65);
    expect(stepSpeedPercent(69, 1)).toBe(70);
    expect(stepSpeedPercent(69, -1)).toBe(65);
  });

  it('steps exact multiples of 5% by 5%', () => {
    expect(stepSpeedPercent(70, 1)).toBe(75);
    expect(stepSpeedPercent(70, -1)).toBe(65);
    expect(stepSpeedPercent(100, 1)).toBe(105);
    expect(stepSpeedPercent(100, -1)).toBe(95);
  });

  it('clamps speed within [10%, 250%]', () => {
    expect(stepSpeedPercent(10, -1)).toBe(10);
    expect(stepSpeedPercent(12, -1)).toBe(10);
    expect(stepSpeedPercent(248, 1)).toBe(250);
    expect(stepSpeedPercent(250, 1)).toBe(250);
    expect(clampSpeedPercent(3)).toBe(10);
    expect(clampSpeedPercent(300)).toBe(250);
    expect(clampSpeedPercent(68.4)).toBe(68);
  });
});
