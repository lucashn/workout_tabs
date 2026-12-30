import { idbGet, idbGetAll, idbPut } from './db';
import type { BackupPayload, BackupTabEntry, TabRecord, WorkoutRecord } from '../types/models';

const CHUNK_SIZE = 0x8000;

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

export async function exportBackup(): Promise<BackupPayload> {
  const workouts = await idbGetAll<WorkoutRecord>('workouts');
  const linkedTabIds = new Set(workouts.map((w) => w.tabId));

  const tabs: BackupTabEntry[] = [];
  for (const tabId of linkedTabIds) {
    const tab = await idbGet<TabRecord>('tabs', tabId);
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

  let importedTabs = 0;
  for (const entry of payload.tabs) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.dataBase64 !== 'string') {
      continue;
    }
    const existing = await idbGet<TabRecord>('tabs', entry.id);
    const { dataBase64, ...meta } = entry;
    const record: TabRecord = {
      ...meta,
      data: base64ToArrayBuffer(dataBase64),
      inRecents: existing ? existing.inRecents : meta.inRecents,
    };
    await idbPut('tabs', record);
    importedTabs++;
  }

  let importedWorkouts = 0;
  for (const workout of payload.workouts) {
    if (!workout || typeof workout.id !== 'string' || typeof workout.tabId !== 'string') {
      continue;
    }
    await idbPut('workouts', workout);
    importedWorkouts++;
  }

  return { importedTabs, importedWorkouts };
}
