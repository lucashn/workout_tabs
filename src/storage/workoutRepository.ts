import { idbDelete, idbGet, idbGetAll, idbGetAllByIndex, idbPut } from './db';
import type { TabRecord, WorkoutRecord } from '../types/models';

export async function saveWorkout(workout: WorkoutRecord): Promise<WorkoutRecord> {
  const record: WorkoutRecord = {
    ...workout,
    updatedAt: Date.now(),
  };
  await idbPut('workouts', record);
  return record;
}

export async function getWorkoutById(id: string): Promise<WorkoutRecord | undefined> {
  return idbGet<WorkoutRecord>('workouts', id);
}

export async function listWorkouts(): Promise<WorkoutRecord[]> {
  const all = await idbGetAll<WorkoutRecord>('workouts');
  return all.sort((a, b) => {
    const aTime = a.lastPracticedAt ?? a.updatedAt;
    const bTime = b.lastPracticedAt ?? b.updatedAt;
    return bTime - aTime;
  });
}

export async function listByTabId(tabId: string): Promise<WorkoutRecord[]> {
  const items = await idbGetAllByIndex<WorkoutRecord>('workouts', 'byTabId', tabId);
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function updateWorkoutProgress(
  id: string,
  completedSpeedPercent: number,
  practicedAt: number = Date.now()
): Promise<WorkoutRecord | undefined> {
  const existing = await idbGet<WorkoutRecord>('workouts', id);
  if (!existing) return undefined;

  const updated: WorkoutRecord = {
    ...existing,
    lastPracticedAt: practicedAt,
    bestSpeedPercent: Math.max(existing.bestSpeedPercent ?? 0, completedSpeedPercent),
    updatedAt: practicedAt,
  };
  await idbPut('workouts', updated);
  return updated;
}

export async function deleteWorkout(id: string): Promise<{ cleanedOrphanTab: boolean }> {
  const existing = await idbGet<WorkoutRecord>('workouts', id);
  if (!existing) return { cleanedOrphanTab: false };

  await idbDelete('workouts', id);

  const remaining = await idbGetAllByIndex<WorkoutRecord>('workouts', 'byTabId', existing.tabId);
  if (remaining.length === 0) {
    const tab = await idbGet<TabRecord>('tabs', existing.tabId);
    if (tab && !tab.inRecents) {
      await idbDelete('tabs', existing.tabId);
      return { cleanedOrphanTab: true };
    }
  }
  return { cleanedOrphanTab: false };
}
