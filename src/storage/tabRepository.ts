import { idbDelete, idbGet, idbGetAll, idbGetAllByIndex, idbPut } from './db';
import { sha256Hex } from './hash';
import type { TabFormat, TabMetadata, TabRecord, TrackSummary, WorkoutRecord } from '../types/models';

export interface SaveTabInput {
  fileName: string;
  format: TabFormat;
  data: ArrayBuffer;
  title: string;
  artist: string;
  album: string;
  tracks: TrackSummary[];
  barCount: number;
  isBuiltIn?: boolean;
}

function toMetadata(tab: TabRecord): TabMetadata {
  const { data: _data, ...meta } = tab;
  return meta;
}

export async function saveTab(input: SaveTabInput): Promise<TabRecord> {
  const id = await sha256Hex(input.data);
  const now = Date.now();
  const existing = await idbGet<TabRecord>('tabs', id);

  if (existing) {
    const updated: TabRecord = {
      ...existing,
      fileName: input.fileName || existing.fileName,
      title: input.title || existing.title,
      artist: input.artist || existing.artist,
      album: input.album || existing.album,
      tracks: input.tracks.length > 0 ? input.tracks : existing.tracks,
      barCount: input.barCount > 0 ? input.barCount : existing.barCount,
      inRecents: true,
      lastOpenedAt: now,
      isBuiltIn: existing.isBuiltIn ?? input.isBuiltIn,
    };
    await idbPut('tabs', updated);
    return updated;
  }

  const record: TabRecord = {
    id,
    fileName: input.fileName,
    format: input.format,
    title: input.title || input.fileName.replace(/\.[^.]+$/, ''),
    artist: input.artist || '',
    album: input.album || '',
    tracks: input.tracks,
    barCount: input.barCount,
    data: input.data.slice(0),
    inRecents: true,
    lastOpenedAt: now,
    createdAt: now,
    isBuiltIn: input.isBuiltIn,
  };
  await idbPut('tabs', record);
  return record;
}

export async function getTabById(id: string): Promise<TabRecord | undefined> {
  return idbGet<TabRecord>('tabs', id);
}

export async function listRecentTabs(): Promise<TabMetadata[]> {
  const all = await idbGetAll<TabRecord>('tabs');
  return all
    .filter((tab) => tab.inRecents)
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
    .map(toMetadata);
}

export async function listAllTabMetadata(): Promise<TabMetadata[]> {
  const all = await idbGetAll<TabRecord>('tabs');
  return all.map(toMetadata);
}

export async function touchTab(id: string): Promise<void> {
  const existing = await idbGet<TabRecord>('tabs', id);
  if (!existing) return;
  await idbPut('tabs', {
    ...existing,
    inRecents: true,
    lastOpenedAt: Date.now(),
  });
}

export async function updateTabMetadata(
  id: string,
  meta: Partial<Pick<TabRecord, 'title' | 'artist' | 'album' | 'tracks' | 'barCount'>>
): Promise<void> {
  const existing = await idbGet<TabRecord>('tabs', id);
  if (!existing) return;
  await idbPut('tabs', {
    ...existing,
    ...meta,
  });
}

export async function removeFromRecents(id: string): Promise<{ deletedBinary: boolean }> {
  const existing = await idbGet<TabRecord>('tabs', id);
  if (!existing) return { deletedBinary: false };

  const linkedWorkouts = await idbGetAllByIndex<WorkoutRecord>('workouts', 'byTabId', id);
  if (linkedWorkouts.length > 0) {
    await idbPut('tabs', {
      ...existing,
      inRecents: false,
    });
    return { deletedBinary: false };
  }

  await idbDelete('tabs', id);
  return { deletedBinary: true };
}
