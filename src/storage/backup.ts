import { idbGetAll, runTx } from './db';
import { getTabById, type TabBlobRecord } from './tabRepository';
import { clampBackingTrackOffsetMs } from './backingTrackStore';
import { clampWorkoutNumbers } from '../workouts/workoutEngine';
import type {
  BackingTrackHandleRecord,
  BackingTrackLinkMeta,
  BackupPayload,
  BackupTabEntry,
  TabMetadata,
  TabMixSettings,
  TrackSummary,
  WorkoutRecord,
} from '../types/models';

const CHUNK_SIZE = 0x2000;

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeTracks(value: unknown): TrackSummary[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t, idx) => ({
      index: asFiniteNumber(t.index, idx),
      name: typeof t.name === 'string' && t.name.trim() ? t.name : `Trilha ${idx + 1}`,
      isPercussion: Boolean(t.isPercussion),
      stringCount: Math.max(0, Math.round(asFiniteNumber(t.stringCount, 0))),
    }));
}

function clampUnitVolume(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}

function normalizeTabMix(value: unknown): TabMixSettings | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const mix: TabMixSettings = {};

  if (typeof raw.mediaVolume === 'number' && Number.isFinite(raw.mediaVolume)) {
    mix.mediaVolume = clampUnitVolume(raw.mediaVolume);
  }
  if (typeof raw.synthesizerVolume === 'number' && Number.isFinite(raw.synthesizerVolume)) {
    mix.synthesizerVolume = clampUnitVolume(raw.synthesizerVolume);
  }
  if (raw.trackVolumes && typeof raw.trackVolumes === 'object') {
    const cleaned: Record<number, number> = {};
    for (const [k, v] of Object.entries(raw.trackVolumes as Record<string, unknown>)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && typeof v === 'number' && Number.isFinite(v)) {
        cleaned[idx] = clampUnitVolume(v);
      }
    }
    if (Object.keys(cleaned).length > 0) {
      mix.trackVolumes = cleaned;
    }
  }

  return Object.keys(mix).length > 0 ? mix : undefined;
}

function normalizeTabEntry(raw: unknown): { meta: TabMetadata; blob: TabBlobRecord } {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Entrada de tablatura inválida no backup.');
  }
  const entry = raw as Partial<BackupTabEntry>;
  if (typeof entry.id !== 'string' || !entry.id || typeof entry.dataBase64 !== 'string') {
    throw new Error('Tablatura no backup está sem id ou conteúdo binário válido.');
  }

  let data: ArrayBuffer;
  try {
    data = base64ToArrayBuffer(entry.dataBase64);
  } catch {
    throw new Error(`Conteúdo Base64 corrompido na tablatura "${entry.title || entry.id}".`);
  }

  const now = Date.now();
  const fileName = typeof entry.fileName === 'string' && entry.fileName ? entry.fileName : `${entry.id}.gp`;
  const rawBt = entry.backingTrack as Partial<BackingTrackLinkMeta> | undefined;
  const backingTrack: BackingTrackLinkMeta | undefined =
    rawBt && typeof rawBt.fileName === 'string' && rawBt.fileName.trim()
      ? {
          fileName: rawBt.fileName.trim(),
          offsetMs: clampBackingTrackOffsetMs(asFiniteNumber(rawBt.offsetMs, 0)),
        }
      : undefined;

  const meta: TabMetadata = {
    id: entry.id,
    fileName,
    format: entry.format === 'alphatex' ? 'alphatex' : 'binary',
    title: typeof entry.title === 'string' && entry.title ? entry.title : fileName.replace(/\.[^.]+$/, ''),
    artist: typeof entry.artist === 'string' ? entry.artist : '',
    album: typeof entry.album === 'string' ? entry.album : '',
    tracks: normalizeTracks(entry.tracks),
    barCount: Math.max(0, Math.round(asFiniteNumber(entry.barCount, 0))),
    inRecents: Boolean(entry.inRecents),
    lastOpenedAt: asFiniteNumber(entry.lastOpenedAt, now),
    createdAt: asFiniteNumber(entry.createdAt, now),
    isBuiltIn: typeof entry.isBuiltIn === 'boolean' ? entry.isBuiltIn : undefined,
    backingTrack,
    mix: normalizeTabMix(entry.mix),
  };

  return { meta, blob: { id: entry.id, data } };
}

function normalizeWorkout(raw: unknown): WorkoutRecord {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Entrada de workout inválida no backup.');
  }
  const w = raw as Partial<WorkoutRecord>;
  if (typeof w.id !== 'string' || !w.id || typeof w.tabId !== 'string' || !w.tabId) {
    throw new Error('Workout no backup está sem id ou referência de tablatura.');
  }

  const now = Date.now();
  const nums = clampWorkoutNumbers(w);

  return {
    id: w.id,
    tabId: w.tabId,
    name: typeof w.name === 'string' && w.name.trim() ? w.name : `Treino ${nums.startBar}–${nums.endBar}`,
    trackIndex: Math.max(0, Math.round(asFiniteNumber(w.trackIndex, 0))),
    ...nums,
    metronomeEnabled: typeof w.metronomeEnabled === 'boolean' ? w.metronomeEnabled : true,
    muteSelectedTrack: Boolean(w.muteSelectedTrack),
    lastPracticedAt: typeof w.lastPracticedAt === 'number' && Number.isFinite(w.lastPracticedAt)
      ? w.lastPracticedAt
      : null,
    createdAt: asFiniteNumber(w.createdAt, now),
    updatedAt: asFiniteNumber(w.updatedAt, now),
  };
}

export async function exportBackup(): Promise<BackupPayload> {
  const workouts = await idbGetAll<WorkoutRecord>('workouts');
  const linkedTabIds = new Set(workouts.map((w) => w.tabId));

  const tabs: BackupTabEntry[] = [];
  for (const tabId of linkedTabIds) {
    const tab = await getTabById(tabId);
    if (!tab) continue;
    const { data, ...meta } = tab;
    tabs.push({
      ...meta,
      dataBase64: arrayBufferToBase64(data),
    });
  }

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    tabs,
    workouts,
  };
}

export async function importBackup(
  jsonText: string
): Promise<{ importedTabs: number; importedWorkouts: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Arquivo de backup inválido (JSON malformado).');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Arquivo de backup inválido.');
  }

  const payload = parsed as Partial<BackupPayload>;
  if (payload.version !== 1 || !Array.isArray(payload.tabs) || !Array.isArray(payload.workouts)) {
    throw new Error('Formato de backup não suportado (esperado version: 1).');
  }

  // Validate and decode everything BEFORE opening a write transaction (atomic import)
  const normalizedTabs = payload.tabs.map(normalizeTabEntry);
  const normalizedWorkouts = payload.workouts.map(normalizeWorkout);

  const [existingMeta, existingBt] = await Promise.all([
    idbGetAll<TabMetadata>('tabs'),
    idbGetAll<BackingTrackHandleRecord>('backingTracks'),
  ]);
  const existingRecentsById = new Map(existingMeta.map((t) => [t.id, t.inRecents]));
  const existingBtById = new Map(existingBt.map((b) => [b.tabId, b]));

  await runTx(['tabs', 'tabBlobs', 'workouts', 'backingTracks'], 'readwrite', (tx) => {
    const tabsStore = tx.objectStore('tabs');
    const blobsStore = tx.objectStore('tabBlobs');
    const workoutsStore = tx.objectStore('workouts');
    const btStore = tx.objectStore('backingTracks');

    for (const { meta, blob } of normalizedTabs) {
      const existingInRecents = existingRecentsById.get(meta.id);
      const merged: TabMetadata = {
        ...meta,
        inRecents: existingInRecents !== undefined ? existingInRecents : meta.inRecents,
      };
      tabsStore.put(merged);
      blobsStore.put(blob);

      if (meta.backingTrack) {
        const prevBt = existingBtById.get(meta.id);
        btStore.put({
          tabId: meta.id,
          fileName: meta.backingTrack.fileName,
          handle: prevBt?.fileName === meta.backingTrack.fileName ? prevBt.handle : undefined,
          offsetMs: meta.backingTrack.offsetMs,
          updatedAt: Date.now(),
        } satisfies BackingTrackHandleRecord);
      }
    }

    for (const workout of normalizedWorkouts) {
      workoutsStore.put(workout);
    }
  });

  return {
    importedTabs: normalizedTabs.length,
    importedWorkouts: normalizedWorkouts.length,
  };
}
