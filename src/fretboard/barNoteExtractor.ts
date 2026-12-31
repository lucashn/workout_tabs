import type * as alphaTab from '@coderline/alphatab';
import { computeNoteMidi, mapAlphaTabStringToVisualRow, midiToNoteName } from './musicTheory';

export interface FretPosition {
  key: string;
  visualRow: number;
  fret: number;
  noteName: string;
  isDead: boolean;
}

export interface TrackFretboardInfo {
  hasFrets: boolean;
  stringCount: number;
  tuning: number[];
  capo: number;
  maxFret: number;
  tuningName: string;
}

export function getTrackFretboardInfo(track: alphaTab.model.Track | null | undefined): TrackFretboardInfo {
  if (!track || !track.staves || track.staves.length === 0) {
    return { hasFrets: false, stringCount: 0, tuning: [], capo: 0, maxFret: 22, tuningName: '' };
  }

  const stave = track.staves[0];
  const tuning = stave.tuning ?? [];
  const hasFrets = !stave.isPercussion && stave.isStringed && tuning.length > 0;

  if (!hasFrets) {
    return { hasFrets: false, stringCount: 0, tuning: [], capo: 0, maxFret: 22, tuningName: '' };
  }

  let highestFret = 0;
  for (const bar of stave.bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        for (const note of beat.notes) {
          if (note.fret > highestFret) {
            highestFret = note.fret;
          }
        }
      }
    }
  }

  return {
    hasFrets: true,
    stringCount: tuning.length,
    tuning: [...tuning],
    capo: stave.capo ?? 0,
    maxFret: highestFret > 22 ? 24 : 22,
    tuningName: stave.tuningName || '',
  };
}

export function makePositionKey(visualRow: number, fret: number): string {
  return `${visualRow}:${fret}`;
}

export function extractBarPositions(
  track: alphaTab.model.Track | null | undefined,
  barIndex: number,
  transposeSemitones = 0
): FretPosition[] {
  const stave = track?.staves?.[0];
  if (!stave || stave.isPercussion || !stave.isStringed) return [];

  const tuning = stave.tuning ?? [];
  const stringCount = tuning.length;
  if (stringCount === 0) return [];

  const bar = stave.bars[barIndex];
  if (!bar) return [];

  const capo = stave.capo ?? 0;
  const totalTranspose = transposeSemitones + (stave.transpositionPitch ?? 0);
  const byKey = new Map<string, FretPosition>();

  for (const voice of bar.voices) {
    if (voice.isEmpty) continue;
    for (const beat of voice.beats) {
      if (beat.isRest) continue;
      for (const note of beat.notes) {
        if (note.fret < 0 || note.string <= 0 || note.string > stringCount) continue;
        const visualRow = mapAlphaTabStringToVisualRow(note.string, stringCount);
        const key = makePositionKey(visualRow, note.fret);
        if (byKey.has(key)) continue;

        const midi = computeNoteMidi(tuning, visualRow, note.fret, capo, totalTranspose);
        byKey.set(key, {
          key,
          visualRow,
          fret: note.fret,
          noteName: note.isDead ? 'X' : midiToNoteName(midi),
          isDead: note.isDead,
        });
      }
    }
  }

  return Array.from(byKey.values());
}

export function extractBeatKeys(
  beat: alphaTab.model.Beat | null | undefined,
  stringCount: number
): Set<string> {
  const keys = new Set<string>();
  if (!beat || beat.isRest || stringCount <= 0) return keys;

  for (const note of beat.notes) {
    if (note.fret < 0 || note.string <= 0 || note.string > stringCount) continue;
    const visualRow = mapAlphaTabStringToVisualRow(note.string, stringCount);
    keys.add(makePositionKey(visualRow, note.fret));
  }
  return keys;
}

export function computeFocusFret(positions: FretPosition[]): number {
  if (positions.length === 0) return 0;
  const fretted = positions.filter((p) => p.fret > 0);
  const source = fretted.length > 0 ? fretted : positions;
  let min = source[0].fret;
  let max = source[0].fret;
  for (let i = 1; i < source.length; i++) {
    if (source[i].fret < min) min = source[i].fret;
    if (source[i].fret > max) max = source[i].fret;
  }
  return (min + max) / 2;
}
