import { idbGet, idbGetAll, idbGetAllByIndex, idbPut, runTx } from './db';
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

export interface TabBlobRecord {
  id: string;
  data: ArrayBuffer;
}

export async function saveTab(input: SaveTabInput): Promise<TabRecord> {
  const id = await sha256Hex(input.data);
  const now = Date.now();
  const dataCopy = input.data.slice(0);
  const existing = await idbGet<TabMetadata>('tabs', id);

  const meta: TabMetadata = existing
    ? {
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
      }
    : {
        id,
        fileName: input.fileName,
        format: input.format,
        title: input.title || input.fileName.replace(/\.[^.]+$/, ''),
        artist: input.artist || '',
        album: input.album || '',
        tracks: input.tracks,
        barCount: input.barCount,
        inRecents: true,
        lastOpenedAt: now,
        createdAt: now,
        isBuiltIn: input.isBuiltIn,
      };

  await runTx(['tabs', 'tabBlobs'], 'readwrite', (tx) => {
    tx.objectStore('tabs').put(meta);
    tx.objectStore('tabBlobs').put({ id, data: dataCopy } satisfies TabBlobRecord);
  });

  return { ...meta, data: dataCopy };
}

export async function getTabById(id: string): Promise<TabRecord | undefined> {
  let rawMeta: (TabMetadata & { data?: ArrayBuffer }) | undefined;
  let blob: TabBlobRecord | undefined;

  await runTx(['tabs', 'tabBlobs'], 'readonly', (tx) => {
    const metaReq = tx.objectStore('tabs').get(id);
    metaReq.onsuccess = () => {
      rawMeta = metaReq.result as (TabMetadata & { data?: ArrayBuffer }) | undefined;
    };
    const blobReq = tx.objectStore('tabBlobs').get(id);
    blobReq.onsuccess = () => {
      blob = blobReq.result as TabBlobRecord | undefined;
    };
  });

  if (!rawMeta) return undefined;

  const { data: legacyData, ...meta } = rawMeta;
  const data = blob?.data ?? legacyData;
  if (!data) return undefined;

  return { ...meta, data };
}

export async function getTabMetadataById(id: string): Promise<TabMetadata | undefined> {
  return idbGet<TabMetadata>('tabs', id);
}

export async function listAllTabMetadata(): Promise<TabMetadata[]> {
  return idbGetAll<TabMetadata>('tabs');
}

export async function listRecentTabs(): Promise<TabMetadata[]> {
  const all = await listAllTabMetadata();
  return all
    .filter((tab) => tab.inRecents)
    .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

async function patchTabMetadata(id: string, patch: Partial<TabMetadata>): Promise<void> {
  const existing = await idbGet<TabMetadata>('tabs', id);
  if (!existing) return;
  await idbPut('tabs', { ...existing, ...patch });
}

export async function touchTab(id: string): Promise<void> {
  await patchTabMetadata(id, { inRecents: true, lastOpenedAt: Date.now() });
}

export async function updateTabMetadata(
  id: string,
  meta: Partial<
    Pick<TabMetadata, 'title' | 'artist' | 'album' | 'tracks' | 'barCount' | 'backingTrack' | 'mix'>
  >
): Promise<void> {
  await patchTabMetadata(id, meta);
}

export async function removeFromRecents(id: string): Promise<{ deletedBinary: boolean }> {
  const existing = await idbGet<TabMetadata>('tabs', id);
  if (!existing) return { deletedBinary: false };

  const linkedWorkouts = await idbGetAllByIndex<WorkoutRecord>('workouts', 'byTabId', id);
  if (linkedWorkouts.length > 0) {
    await idbPut('tabs', {
      ...existing,
      inRecents: false,
    });
    return { deletedBinary: false };
  }

  await runTx(['tabs', 'tabBlobs', 'backingTracks'], 'readwrite', (tx) => {
    tx.objectStore('tabs').delete(id);
    tx.objectStore('tabBlobs').delete(id);
    tx.objectStore('backingTracks').delete(id);
  });
  return { deletedBinary: true };
}
