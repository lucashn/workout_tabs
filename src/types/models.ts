export interface TrackSummary {
  index: number;
  name: string;
  isPercussion: boolean;
  stringCount: number;
}

export type TabFormat = 'binary' | 'alphatex';

export interface TabRecord {
  id: string;
  fileName: string;
  format: TabFormat;
  title: string;
  artist: string;
  album: string;
  tracks: TrackSummary[];
  barCount: number;
  data: ArrayBuffer;
  inRecents: boolean;
  lastOpenedAt: number;
  createdAt: number;
  isBuiltIn?: boolean;
}

export type TabMetadata = Omit<TabRecord, 'data'>;

export interface WorkoutRecord {
  id: string;
  tabId: string;
  name: string;
  trackIndex: number;
  startBar: number;
  endBar: number;
  startSpeed: number;
  targetSpeed: number;
  stepPercent: number;
  repeatsPerStep: number;
  metronomeEnabled: boolean;
  muteSelectedTrack: boolean;
  lastPracticedAt: number | null;
  bestSpeedPercent: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface CustomSoundFontRecord {
  key: 'customSoundFont';
  fileName: string;
  data: ArrayBuffer;
  updatedAt: number;
}

export type ThemeMode = 'dark' | 'light';
export type FretboardLabelMode = 'note' | 'fret';
export type NotationProfile = 'tab' | 'scoretab' | 'score';
export type PlayerLayoutMode = 'horizontal' | 'page';

export interface DevicePreferences {
  theme: ThemeMode;
  zoom: number;
  masterVolume: number;
  fretboardVisible: boolean;
  fretboardLabelMode: FretboardLabelMode;
  fretboardLeftHanded: boolean;
}

export interface BackupTabEntry extends TabMetadata {
  dataBase64: string;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  tabs: BackupTabEntry[];
  workouts: WorkoutRecord[];
}

export interface PlaybackBarRange {
  startBar: number;
  endBar: number;
}

export interface TrackMixerState {
  index: number;
  name: string;
  volume: number;
  mute: boolean;
  solo: boolean;
}
