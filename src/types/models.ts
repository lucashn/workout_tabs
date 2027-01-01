export interface TrackSummary {
  index: number;
  name: string;
  isPercussion: boolean;
  stringCount: number;
}

export type TabFormat = 'binary' | 'alphatex';

export interface BackingTrackLinkMeta {
  fileName: string;
  offsetMs: number;
}

export interface TabMixSettings {
  trackVolumes?: Record<number, number>;
  mediaVolume?: number;
  synthesizerVolume?: number;
}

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
  backingTrack?: BackingTrackLinkMeta;
  mix?: TabMixSettings;
}

export interface BackingTrackHandleRecord {
  tabId: string;
  fileName: string;
  handle?: FileSystemFileHandle;
  offsetMs: number;
  updatedAt: number;
}

export interface LibraryFolderRecord {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  addedAt: number;
}

export type BackingTrackUiStatus =
  | 'none'
  | 'loading'
  | 'loaded'
  | 'embedded'
  | 'needs-permission'
  | 'needs-reselect'
  | 'error';

export interface BackingTrackState {
  status: BackingTrackUiStatus;
  fileName: string | null;
  isEmbedded: boolean;
  mediaEnabled: boolean;
  mediaVolume: number;
  synthesizerEnabled: boolean;
  synthesizerVolume: number;
  offsetMs: number;
  hasNativeSyncPoints: boolean;
  errorMessage?: string;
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
