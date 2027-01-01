import { idbDelete, idbGet, idbGetAll, idbPut } from './db';
import { generateId } from './hash';
import type { BackingTrackHandleRecord, LibraryFolderRecord } from '../types/models';

export const TAB_EXTENSIONS = [
  '.gp',
  '.gp3',
  '.gp4',
  '.gp5',
  '.gpx',
  '.gtp',
  '.xml',
  '.musicxml',
  '.mxl',
  '.cap',
  '.tex',
] as const;

export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac'] as const;
export const SOUNDFONT_EXTENSIONS = ['.sf2', '.sf3'] as const;
export const BACKUP_EXTENSIONS = ['.json'] as const;

export interface PickedFileEntry {
  file: File;
  handle?: FileSystemFileHandle;
}

interface FsHandleWithPermissions {
  queryPermission?: (desc: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface WindowWithFsAccess {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsFileSystemAccess(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as WindowWithFsAccess;
  return typeof win.showOpenFilePicker === 'function';
}

export function supportsDirectoryPicker(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as WindowWithFsAccess;
  return typeof win.showDirectoryPicker === 'function';
}

export function getFileBaseName(fileName: string): string {
  const trimmed = fileName.trim();
  const dot = trimmed.lastIndexOf('.');
  return (dot > 0 ? trimmed.slice(0, dot) : trimmed).toLowerCase();
}

function matchesExtension(fileName: string, extensions: readonly string[]): boolean {
  const lower = fileName.trim().toLowerCase();
  return extensions.some((ext) => lower.length > ext.length && lower.endsWith(ext));
}

export function isTabFileName(fileName: string): boolean {
  return matchesExtension(fileName, TAB_EXTENSIONS);
}

export function isAudioFileName(fileName: string): boolean {
  return matchesExtension(fileName, AUDIO_EXTENSIONS);
}

export function isMp3FileName(fileName: string): boolean {
  return matchesExtension(fileName, ['.mp3']);
}

export function isSoundFontFileName(fileName: string): boolean {
  return matchesExtension(fileName, SOUNDFONT_EXTENSIONS);
}

export function isBackupFileName(fileName: string): boolean {
  return matchesExtension(fileName, BACKUP_EXTENSIONS);
}

export function clampBackingTrackOffsetMs(offsetMs: number): number {
  if (!Number.isFinite(offsetMs)) return 0;
  return Math.max(-60_000, Math.min(60_000, Math.round(offsetMs)));
}

/**
 * Pairs tab files with sibling .mp3 files that share the same base name (case-insensitive).
 */
export function pairTabsWithMp3(
  entries: PickedFileEntry[]
): Array<{ tab: PickedFileEntry; audio?: PickedFileEntry }> {
  const tabs: PickedFileEntry[] = [];
  const mp3ByBase = new Map<string, PickedFileEntry>();

  for (const entry of entries) {
    const name = entry.file.name;
    if (isMp3FileName(name)) {
      const base = getFileBaseName(name);
      if (!mp3ByBase.has(base)) {
        mp3ByBase.set(base, entry);
      }
    } else if (isTabFileName(name)) {
      tabs.push(entry);
    }
  }

  return tabs.map((tab) => ({
    tab,
    audio: mp3ByBase.get(getFileBaseName(tab.file.name)),
  }));
}

export async function saveBackingTrackRef(record: BackingTrackHandleRecord): Promise<void> {
  await idbPut('backingTracks', {
    ...record,
    offsetMs: clampBackingTrackOffsetMs(record.offsetMs),
    updatedAt: Date.now(),
  });
}

export async function getBackingTrackRef(
  tabId: string
): Promise<BackingTrackHandleRecord | undefined> {
  return idbGet<BackingTrackHandleRecord>('backingTracks', tabId);
}

export async function updateBackingTrackOffset(tabId: string, offsetMs: number): Promise<void> {
  const existing = await getBackingTrackRef(tabId);
  const clamped = clampBackingTrackOffsetMs(offsetMs);
  if (!existing) return;
  await idbPut('backingTracks', {
    ...existing,
    offsetMs: clamped,
    updatedAt: Date.now(),
  });
}

export async function deleteBackingTrackRef(tabId: string): Promise<void> {
  await idbDelete('backingTracks', tabId);
}

const folderIndexCache = new Map<string, Map<string, FileSystemFileHandle>>();

export function invalidateLibraryFolderCache(): void {
  folderIndexCache.clear();
}

export async function listLibraryFolders(): Promise<LibraryFolderRecord[]> {
  const items = await idbGetAll<LibraryFolderRecord>('libraryFolders');
  return items.sort((a, b) => a.addedAt - b.addedAt);
}

export async function saveLibraryFolder(
  handle: FileSystemDirectoryHandle
): Promise<LibraryFolderRecord> {
  const existing = await listLibraryFolders();
  for (const folder of existing) {
    try {
      if (typeof folder.handle.isSameEntry === 'function' && (await folder.handle.isSameEntry(handle))) {
        return folder;
      }
    } catch {
      // ignore comparison error
    }
  }

  const record: LibraryFolderRecord = {
    id: generateId(),
    name: handle.name || 'Pasta de tablaturas',
    handle,
    addedAt: Date.now(),
  };
  await idbPut('libraryFolders', record);
  invalidateLibraryFolderCache();
  return record;
}

export async function deleteLibraryFolder(id: string): Promise<void> {
  await idbDelete('libraryFolders', id);
  folderIndexCache.delete(id);
}

export async function queryHandlePermission(
  handle: FileSystemHandle
): Promise<PermissionState | 'unsupported'> {
  const h = handle as unknown as FsHandleWithPermissions;
  if (typeof h.queryPermission !== 'function') return 'unsupported';
  try {
    return await h.queryPermission({ mode: 'read' });
  } catch {
    return 'denied';
  }
}

export async function requestHandlePermission(handle: FileSystemHandle): Promise<boolean> {
  const h = handle as unknown as FsHandleWithPermissions;
  if (typeof h.requestPermission !== 'function') return false;
  try {
    return (await h.requestPermission({ mode: 'read' })) === 'granted';
  } catch {
    return false;
  }
}

async function indexAudioFilesInDirectory(
  dir: FileSystemDirectoryHandle,
  index: Map<string, FileSystemFileHandle>,
  maxDepth = 6,
  budget = { remaining: 2500 }
): Promise<void> {
  if (maxDepth < 0 || budget.remaining <= 0) return;
  if (typeof dir.values !== 'function') return;

  const subdirs: FileSystemDirectoryHandle[] = [];
  try {
    for await (const entry of dir.values()) {
      budget.remaining -= 1;
      if (budget.remaining <= 0) break;

      if (entry.kind === 'file') {
        const lower = entry.name.toLowerCase();
        if (isAudioFileName(lower) && !index.has(lower)) {
          index.set(lower, entry as FileSystemFileHandle);
        }
      } else if (entry.kind === 'directory' && maxDepth > 0) {
        subdirs.push(entry as FileSystemDirectoryHandle);
      }
    }
  } catch {
    return;
  }

  for (const sub of subdirs) {
    await indexAudioFilesInDirectory(sub, index, maxDepth - 1, budget);
    if (budget.remaining <= 0) break;
  }
}

/**
 * Searches linked library folders (Desktop Chromium) for `<baseName>.mp3`
 * or an exact target audio file name (case-insensitive, recursive, session-cached).
 */
export async function findAudioInLibraryFolders(
  targetNames: string[],
  allowPermissionPrompt = false
): Promise<{ fileName: string; handle: FileSystemFileHandle } | null> {
  if (targetNames.length === 0) return null;
  const folders = await listLibraryFolders();
  if (folders.length === 0) return null;

  const normalizedTargets = targetNames.map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (normalizedTargets.length === 0) return null;

  for (const folder of folders) {
    const perm = await queryHandlePermission(folder.handle);
    if (perm !== 'granted') {
      if (!allowPermissionPrompt) continue;
      const granted = await requestHandlePermission(folder.handle);
      if (!granted) continue;
    }

    let index = folderIndexCache.get(folder.id);
    if (!index) {
      index = new Map<string, FileSystemFileHandle>();
      await indexAudioFilesInDirectory(folder.handle, index);
      folderIndexCache.set(folder.id, index);
    }

    for (const target of normalizedTargets) {
      const found = index.get(target);
      if (found) {
        return { fileName: found.name, handle: found };
      }
    }
  }
  return null;
}

async function openFsFilePicker(
  multiple: boolean,
  description: string,
  accept: Record<string, string[]>
): Promise<PickedFileEntry[] | 'cancelled' | null> {
  if (!supportsFileSystemAccess()) return null;
  const win = window as unknown as WindowWithFsAccess;
  try {
    const handles = await win.showOpenFilePicker!({
      multiple,
      excludeAcceptAllOption: true,
      types: [{ description, accept }],
    });
    const results: PickedFileEntry[] = [];
    for (const handle of handles) {
      results.push({ file: await handle.getFile(), handle });
    }
    return results;
  } catch (err) {
    return err instanceof DOMException && err.name === 'AbortError' ? 'cancelled' : null;
  }
}

export async function pickTabsWithFsPicker(): Promise<PickedFileEntry[] | null> {
  const picked = await openFsFilePicker(true, 'Tablaturas e Backing Tracks (.mp3)', {
    'application/octet-stream': [...TAB_EXTENSIONS],
    'audio/mpeg': ['.mp3'],
  });
  return picked === 'cancelled' ? [] : picked;
}

export async function pickAudioWithFsPicker(): Promise<PickedFileEntry | 'cancelled' | null> {
  const picked = await openFsFilePicker(false, 'Arquivos de áudio (Backing Track)', {
    'audio/*': [...AUDIO_EXTENSIONS],
  });
  if (picked === null || picked === 'cancelled') return picked;
  return picked[0] ?? 'cancelled';
}

export async function pickLibraryFolderWithPicker(): Promise<LibraryFolderRecord | null> {
  if (!supportsDirectoryPicker()) return null;
  const win = window as unknown as WindowWithFsAccess;
  try {
    const handle = await win.showDirectoryPicker!({ mode: 'read' });
    return await saveLibraryFolder(handle);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    throw err;
  }
}
