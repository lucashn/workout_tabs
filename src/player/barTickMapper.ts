export interface TickBarEntry {
  /** 0-indexed visual bar index (`masterBar.index`). */
  barIndex: number;
  /** Unrolled playback start tick. */
  start: number;
  /** Unrolled playback end tick. */
  end: number;
}

/**
 * Maps an unrolled playback MIDI tick to its 1-indexed visual bar number,
 * respecting repeats, alternate endings, and jumps (D.C./D.S./Coda).
 */
export function findBarNumberForTick(entries: readonly TickBarEntry[], tick: number): number {
  if (entries.length === 0) return 1;
  if (tick < entries[0].start) return entries[0].barIndex + 1;

  let lo = 0;
  let hi = entries.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (entries[mid].start <= tick) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return entries[ans].barIndex + 1;
}

/**
 * Finds the playback tick range `[startTick, endTick]` corresponding to the visual
 * 1-indexed bar interval `[startBar, endBar]` on the unrolled playback timeline.
 *
 * When repeats or alternate endings cause bars to appear multiple times, picks the
 * shortest contiguous played span from `startBar` to `endBar` (tie-breaking by
 * earliest occurrence) so looping e.g. bar 4→5 across a repeat end plays bar 4→5
 * directly instead of re-entering bars 1–3.
 */
export function findTickRangeForBars(
  entries: readonly TickBarEntry[],
  startBar: number,
  endBar: number
): { startTick: number; endTick: number } | null {
  if (entries.length === 0) return null;

  const startBarIndex = Math.max(0, startBar - 1);
  const endBarIndex = Math.max(startBarIndex, endBar - 1);

  let bestStart: TickBarEntry | null = null;
  let bestEnd: TickBarEntry | null = null;
  let bestSpan = Infinity;

  let latestStart: TickBarEntry | null = null;
  let latestStartPos = -1;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.barIndex === startBarIndex) {
      latestStart = entry;
      latestStartPos = i;
    }
    if (entry.barIndex === endBarIndex && latestStart !== null) {
      const span = i - latestStartPos;
      if (span < bestSpan) {
        bestSpan = span;
        bestStart = latestStart;
        bestEnd = entry;
      }
    }
  }

  if (bestStart && bestEnd && bestEnd.end > bestStart.start) {
    return { startTick: bestStart.start, endTick: bestEnd.end };
  }

  // Fallback: first occurrence of startBar to first occurrence of endBar if ordered
  const firstStart = entries.find((e) => e.barIndex === startBarIndex);
  const firstEnd = entries.find((e) => e.barIndex === endBarIndex);
  if (firstStart && firstEnd && firstEnd.end > firstStart.start) {
    return { startTick: firstStart.start, endTick: firstEnd.end };
  }

  return null;
}

/**
 * Finds the unrolled playback start tick for the first occurrence of a 1-indexed visual bar.
 */
export function findStartTickForBar(
  entries: readonly TickBarEntry[],
  barNumber: number
): number | null {
  const targetIndex = Math.max(0, barNumber - 1);
  const match = entries.find((entry) => entry.barIndex === targetIndex);
  return match ? match.start : null;
}

/**
 * Maps an unrolled playback tick range `[startTick, endTick]` to 1-indexed visual bars.
 */
export function findBarRangeForTicks(
  entries: readonly TickBarEntry[],
  startTick: number,
  endTick: number
): { startBar: number; endBar: number } | null {
  if (entries.length === 0) return null;
  const startBar = findBarNumberForTick(entries, startTick);
  const adjustedEnd = Math.max(startTick, endTick - 1);
  const endBar = Math.max(startBar, findBarNumberForTick(entries, adjustedEnd));
  return { startBar, endBar };
}
