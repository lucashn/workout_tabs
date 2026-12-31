import type { DevicePreferences, FretboardLabelMode, ThemeMode } from '../types/models';

const STORAGE_KEY = 'workout-tabs:prefs:v1';

export const DEFAULT_PREFERENCES: DevicePreferences = {
  theme: 'dark',
  zoom: 1.5,
  masterVolume: 2.0,
  fretboardVisible: true,
  fretboardLabelMode: 'note',
  fretboardLeftHanded: false,
};

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_PREFERENCES.zoom;
  const clamped = Math.min(2.0, Math.max(0.5, zoom));
  return Math.round(clamped * 10) / 10;
}

export function clampMasterVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_PREFERENCES.masterVolume;
  const clamped = Math.min(3.0, Math.max(0, volume));
  return Math.round(clamped * 10) / 10;
}

export function loadPreferences(): DevicePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<DevicePreferences>;
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';
    const labelMode: FretboardLabelMode = parsed.fretboardLabelMode === 'fret' ? 'fret' : 'note';
    return {
      theme,
      zoom: clampZoom(parsed.zoom ?? DEFAULT_PREFERENCES.zoom),
      masterVolume: clampMasterVolume(parsed.masterVolume ?? DEFAULT_PREFERENCES.masterVolume),
      fretboardVisible:
        typeof parsed.fretboardVisible === 'boolean'
          ? parsed.fretboardVisible
          : DEFAULT_PREFERENCES.fretboardVisible,
      fretboardLabelMode: labelMode,
      fretboardLeftHanded:
        typeof parsed.fretboardLeftHanded === 'boolean'
          ? parsed.fretboardLeftHanded
          : DEFAULT_PREFERENCES.fretboardLeftHanded,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: DevicePreferences): void {
  try {
    const normalized: DevicePreferences = {
      ...prefs,
      zoom: clampZoom(prefs.zoom),
      masterVolume: clampMasterVolume(prefs.masterVolume),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // localStorage may be unavailable or full
  }
}
