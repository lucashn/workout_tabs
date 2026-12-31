import { describe, expect, it } from 'vitest';
import { isPhoneDimensions } from '../utils/device';
import { getDefaultPreferences } from './preferences';

describe('phone vs tablet/desktop defaults', () => {
  it('detects phone dimensions in both portrait and landscape while excluding tablets and desktop', () => {
    // Phones (portrait & landscape)
    expect(isPhoneDimensions(390, 844, 390, 844, true)).toBe(true);
    expect(isPhoneDimensions(844, 390, 390, 844, true)).toBe(true);
    expect(isPhoneDimensions(360, 800, 360, 800, false)).toBe(true);

    // Tablets (portrait & landscape)
    expect(isPhoneDimensions(768, 1024, 768, 1024, true)).toBe(false);
    expect(isPhoneDimensions(1024, 768, 768, 1024, true)).toBe(false);
    expect(isPhoneDimensions(600, 960, 600, 960, true)).toBe(false);

    // Desktop
    expect(isPhoneDimensions(1280, 800, 1920, 1080, false)).toBe(false);
  });

  it('returns phone-specific defaults (100% zoom, fretboard hidden) without changing tablet/desktop defaults', () => {
    const phonePrefs = getDefaultPreferences(true);
    expect(phonePrefs.zoom).toBe(1.0);
    expect(phonePrefs.fretboardVisible).toBe(false);
    expect(phonePrefs.masterVolume).toBe(2.0);

    const desktopPrefs = getDefaultPreferences(false);
    expect(desktopPrefs.zoom).toBe(1.5);
    expect(desktopPrefs.fretboardVisible).toBe(true);
    expect(desktopPrefs.masterVolume).toBe(2.0);
  });
});
