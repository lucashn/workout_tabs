import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbConnection } from './db';
import { sha256Hex } from './hash';
import { getTabById, listRecentTabs, removeFromRecents, saveTab } from './tabRepository';
import { deleteWorkout, listWorkouts, saveWorkout, updateWorkoutProgress } from './workoutRepository';
import { exportBackup, importBackup } from './backup';

function makeBytes(text: string): ArrayBuffer {
  const arr = new TextEncoder().encode(text);
  return arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength);
}

describe('storage layer', () => {
  beforeEach(async () => {
    await resetDbConnection();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('workout-tabs-db');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  });

  it('computes deterministic SHA-256 hex digests', async () => {
    const buf = makeBytes('workout-tabs-test');
    const a = await sha256Hex(buf);
    const b = await sha256Hex(buf);
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('deduplicates tabs by SHA-256 and enforces workout retention policy', async () => {
    const data = makeBytes(':4 0.6 2.6 3.6 5.6 |');
    const tab1 = await saveTab({
      fileName: 'riff.tex',
      format: 'alphatex',
      data,
      title: 'Riff',
      artist: 'Artist',
      album: '',
      tracks: [{ index: 0, name: 'Guitarra', isPercussion: false, stringCount: 6 }],
      barCount: 1,
    });
    const tab2 = await saveTab({
      fileName: 'riff-copy.tex',
      format: 'alphatex',
      data,
      title: 'Riff Updated',
      artist: 'Artist',
      album: '',
      tracks: [{ index: 0, name: 'Guitarra', isPercussion: false, stringCount: 6 }],
      barCount: 1,
    });
    expect(tab1.id).toBe(tab2.id);
    expect(await listRecentTabs()).toHaveLength(1);

    // Link a workout
    await saveWorkout({
      id: 'wk-1',
      tabId: tab1.id,
      name: 'Riff 50-100',
      trackIndex: 0,
      startBar: 1,
      endBar: 1,
      startSpeed: 50,
      targetSpeed: 100,
      stepPercent: 5,
      repeatsPerStep: 3,
      metronomeEnabled: true,
      muteSelectedTrack: false,
      lastPracticedAt: null,
      bestSpeedPercent: null,
      createdAt: 1,
      updatedAt: 1,
    });

    // Removing from Recents keeps binary stored offline because a workout exists
    const removeResult = await removeFromRecents(tab1.id);
    expect(removeResult.deletedBinary).toBe(false);
    expect(await listRecentTabs()).toHaveLength(0);
    expect(await getTabById(tab1.id)).toBeDefined();

    // Update best progress keeps max
    await updateWorkoutProgress('wk-1', 75, 100);
    await updateWorkoutProgress('wk-1', 60, 200);
    const [wk] = await listWorkouts();
    expect(wk.bestSpeedPercent).toBe(75);
    expect(wk.lastPracticedAt).toBe(200);

    // Deleting the last workout cleans up orphan tab not in recents
    const delResult = await deleteWorkout('wk-1');
    expect(delResult.cleanedOrphanTab).toBe(true);
    expect(await getTabById(tab1.id)).toBeUndefined();
  });

  it('exports and imports backups preserving linked tabs and workouts', async () => {
    const data = makeBytes('sample-binary-gp5-content');
    const tab = await saveTab({
      fileName: 'song.gp5',
      format: 'binary',
      data,
      title: 'Song',
      artist: 'Band',
      album: 'LP',
      tracks: [{ index: 0, name: 'Lead', isPercussion: false, stringCount: 6 }],
      barCount: 16,
    });
    await saveWorkout({
      id: 'wk-exp',
      tabId: tab.id,
      name: 'Solo',
      trackIndex: 0,
      startBar: 8,
      endBar: 12,
      startSpeed: 60,
      targetSpeed: 100,
      stepPercent: 5,
      repeatsPerStep: 3,
      metronomeEnabled: true,
      muteSelectedTrack: false,
      lastPracticedAt: 12345,
      bestSpeedPercent: 85,
      createdAt: 1,
      updatedAt: 2,
    });
    // Even if removed from recents, backup still includes the linked tab
    await removeFromRecents(tab.id);

    const payload = await exportBackup();
    const json = JSON.stringify(payload);

    // Wipe DB and restore
    await resetDbConnection();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('workout-tabs-db');
      req.onsuccess = () => resolve();
    });

    const result = await importBackup(json);
    expect(result.importedTabs).toBe(1);
    expect(result.importedWorkouts).toBe(1);

    const restoredTab = await getTabById(tab.id);
    expect(restoredTab?.title).toBe('Song');
    expect(new TextDecoder().decode(new Uint8Array(restoredTab!.data))).toBe(
      'sample-binary-gp5-content'
    );
    const restoredWorkouts = await listWorkouts();
    expect(restoredWorkouts).toHaveLength(1);
    expect(restoredWorkouts[0].bestSpeedPercent).toBe(85);
  });
});
