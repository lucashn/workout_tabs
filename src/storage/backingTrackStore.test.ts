import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbConnection } from './db';
import {
  clampBackingTrackOffsetMs,
  getBackingTrackRef,
  getFileBaseName,
  isAudioFileName,
  isBackupFileName,
  isMp3FileName,
  isSoundFontFileName,
  isTabFileName,
  pairTabsWithMp3,
  saveBackingTrackRef,
  updateBackingTrackOffset,
} from './backingTrackStore';
import { removeFromRecents, saveTab, updateTabMetadata } from './tabRepository';
import { saveWorkout } from './workoutRepository';
import { exportBackup, importBackup } from './backup';

function makeFile(name: string, content = 'x'): File {
  return new File([content], name);
}

describe('backingTrackStore', () => {
  beforeEach(async () => {
    await resetDbConnection();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('workout-tabs-db');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  });

  it('pairs tab files with matching .mp3 files case-insensitively by base name', () => {
    const gp = makeFile('Master Of Puppets.gp5');
    const mp3 = makeFile('master of puppets.MP3');
    const otherTab = makeFile('solo.gpx');
    const unrelatedMp3 = makeFile('other.mp3');

    const paired = pairTabsWithMp3([
      { file: gp },
      { file: mp3 },
      { file: otherTab },
      { file: unrelatedMp3 },
    ]);

    expect(paired).toHaveLength(2);
    expect(paired[0].tab.file.name).toBe('Master Of Puppets.gp5');
    expect(paired[0].audio?.file.name).toBe('master of puppets.MP3');
    expect(paired[1].tab.file.name).toBe('solo.gpx');
    expect(paired[1].audio).toBeUndefined();
  });

  it('validates tab, audio, soundfont, backup extensions and rejects unknown extensions or dotfiles', () => {
    expect(getFileBaseName('My.Song.Name.gp5')).toBe('my.song.name');
    expect(isTabFileName('riff.gp5')).toBe(true);
    expect(isTabFileName('riff.GPX')).toBe(true);
    expect(isTabFileName('riff.tex')).toBe(true);
    expect(isTabFileName('document.pdf')).toBe(false);
    expect(isTabFileName('notes.txt')).toBe(false);
    expect(isTabFileName('noextension')).toBe(false);
    expect(isTabFileName('.gp5')).toBe(false);

    expect(isMp3FileName('track.MP3')).toBe(true);
    expect(isMp3FileName('track.wav')).toBe(false);
    expect(isMp3FileName('.mp3')).toBe(false);
    expect(isAudioFileName('track.flac')).toBe(true);
    expect(isAudioFileName('track.gp5')).toBe(false);
    expect(isAudioFileName('image.png')).toBe(false);

    expect(isSoundFontFileName('piano.sf2')).toBe(true);
    expect(isSoundFontFileName('piano.SF3')).toBe(true);
    expect(isSoundFontFileName('piano.mp3')).toBe(false);
    expect(isBackupFileName('backup.json')).toBe(true);
    expect(isBackupFileName('backup.txt')).toBe(false);

    expect(
      pairTabsWithMp3([{ file: makeFile('notes.txt') }, { file: makeFile('photo.png') }])
    ).toEqual([]);

    expect(clampBackingTrackOffsetMs(150.4)).toBe(150);
    expect(clampBackingTrackOffsetMs(-90000)).toBe(-60000);
    expect(clampBackingTrackOffsetMs(90000)).toBe(60000);
    expect(clampBackingTrackOffsetMs(Number.NaN)).toBe(0);
  });

  it('persists only lightweight backing track reference (no audio bytes), cleans up on delete, and preserves metadata in backup', async () => {
    const bytes = new TextEncoder().encode(':4 0.6 2.6 |').buffer;
    const saved = await saveTab({
      fileName: 'riff.tex',
      format: 'alphatex',
      data: bytes,
      title: 'Riff',
      artist: 'Band',
      album: '',
      tracks: [{ index: 0, name: 'Guitarra', isPercussion: false, stringCount: 6 }],
      barCount: 1,
    });

    await saveBackingTrackRef({
      tabId: saved.id,
      fileName: 'riff.mp3',
      offsetMs: 450,
      updatedAt: Date.now(),
    });
    await updateTabMetadata(saved.id, {
      backingTrack: { fileName: 'riff.mp3', offsetMs: 450 },
    });

    await updateBackingTrackOffset(saved.id, 600);
    await updateTabMetadata(saved.id, {
      backingTrack: { fileName: 'riff.mp3', offsetMs: 600 },
    });

    const ref = await getBackingTrackRef(saved.id);
    expect(ref?.fileName).toBe('riff.mp3');
    expect(ref?.offsetMs).toBe(600);
    expect((ref as unknown as { data?: unknown }).data).toBeUndefined();

    // Backup includes lightweight backingTrack metadata without audio bytes
    await saveWorkout({
      id: 'wk-bt',
      tabId: saved.id,
      name: 'Treino BT',
      trackIndex: 0,
      startBar: 1,
      endBar: 1,
      startSpeed: 70,
      targetSpeed: 100,
      stepPercent: 10,
      repeatsPerStep: 2,
      metronomeEnabled: true,
      muteSelectedTrack: false,
      lastPracticedAt: null,
      createdAt: 1,
      updatedAt: 1,
    });

    const payload = await exportBackup();
    expect(payload.tabs[0].backingTrack).toEqual({ fileName: 'riff.mp3', offsetMs: 600 });

    // Restore into clean DB and verify backingTracks ref is recreated without bytes
    await resetDbConnection();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('workout-tabs-db');
      req.onsuccess = () => resolve();
    });

    await importBackup(JSON.stringify(payload));
    const restoredRef = await getBackingTrackRef(saved.id);
    expect(restoredRef?.fileName).toBe('riff.mp3');
    expect(restoredRef?.offsetMs).toBe(600);

    // Removing an unlinked tab also deletes its backing track reference
    const tab2 = await saveTab({
      fileName: 'solo2.tex',
      format: 'alphatex',
      data: new TextEncoder().encode(':4 3.6 5.6 |').buffer,
      title: 'Solo 2',
      artist: '',
      album: '',
      tracks: [],
      barCount: 1,
    });
    await saveBackingTrackRef({
      tabId: tab2.id,
      fileName: 'solo2.mp3',
      offsetMs: 0,
      updatedAt: Date.now(),
    });
    await removeFromRecents(tab2.id);
    expect(await getBackingTrackRef(tab2.id)).toBeUndefined();
  });
});
