import type { DevicePreferences, FretboardLabelMode, ThemeMode } from '../types/models';
import { isPhoneDevice } from '../utils/device';

const STORAGE_KEY = 'workout-tabs:prefs:v1';

export const DEFAULT_PREFERENCES: DevicePreferences = {
  theme: 'dark',
  zoom: 1.5,
  masterVolume: 2.0,
  fretboardVisible: true,
  fretboardLabelMode: 'note',
  fretboardLeftHanded: false,
};

export function getDefaultPreferences(isPhone: boolean = isPhoneDevice()): DevicePreferences {
  if (isPhone) {
    return {
      ...DEFAULT_PREFERENCES,
      zoom: 1.0,
      fretboardVisible: false,
    };
  }
  return { ...DEFAULT_PREFERENCES };
}

export function clampZoom(zoom: number, fallback: number = DEFAULT_PREFERENCES.zoom): number {
  if (!Number.isFinite(zoom)) return fallback;
  const clamped = Math.min(2.0, Math.max(0.5, zoom));
  return Math.round(clamped * 10) / 10;
}

export function clampMasterVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_PREFERENCES.masterVolume;
  const clamped = Math.min(3.0, Math.max(0, volume));
  return Math.round(clamped * 10) / 10;
}

export function loadPreferences(): DevicePreferences {
  const defaults = getDefaultPreferences();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DevicePreferences>;
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';
    const labelMode: FretboardLabelMode = parsed.fretboardLabelMode === 'fret' ? 'fret' : 'note';
    return {
      theme,
      zoom: clampZoom(parsed.zoom ?? defaults.zoom, defaults.zoom),
      masterVolume: clampMasterVolume(parsed.masterVolume ?? defaults.masterVolume),
      fretboardVisible:
        typeof parsed.fretboardVisible === 'boolean'
          ? parsed.fretboardVisible
          : defaults.fretboardVisible,
      fretboardLabelMode: labelMode,
      fretboardLeftHanded:
        typeof parsed.fretboardLeftHanded === 'boolean'
          ? parsed.fretboardLeftHanded
          : defaults.fretboardLeftHanded,
    };
  } catch {
    return defaults;
  }
}

export function savePreferences(prefs: DevicePreferences): void {
  const defaults = getDefaultPreferences();
  try {
    const normalized: DevicePreferences = {
      ...prefs,
      zoom: clampZoom(prefs.zoom, defaults.zoom),
      masterVolume: clampMasterVolume(prefs.masterVolume),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // localStorage may be unavailable or full
  }
}
