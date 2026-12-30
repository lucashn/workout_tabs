import { idbDelete, idbGet, idbPut } from './db';
import type { CustomSoundFontRecord } from '../types/models';

const SOUNDFONT_KEY = 'customSoundFont';

export async function saveCustomSoundFont(fileName: string, data: ArrayBuffer): Promise<void> {
  const record: CustomSoundFontRecord = {
    key: SOUNDFONT_KEY,
    fileName,
    data: data.slice(0),
    updatedAt: Date.now(),
  };
  await idbPut('assets', record);
}

export async function getCustomSoundFont(): Promise<CustomSoundFontRecord | undefined> {
  return idbGet<CustomSoundFontRecord>('assets', SOUNDFONT_KEY);
}

export async function clearCustomSoundFont(): Promise<void> {
  await idbDelete('assets', SOUNDFONT_KEY);
}
