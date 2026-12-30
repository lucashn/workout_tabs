export const NOTE_NAMES_SHARP = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

export function midiToNoteName(midi: number): string {
  const index = ((Math.round(midi) % 12) + 12) % 12;
  return NOTE_NAMES_SHARP[index];
}

/**
 * Converts alphaTab's note.string (1 = lowest/thickest string, stringCount = highest/thinnest string)
 * to a fretboard visual row (0 = top = highest/thinnest string, stringCount - 1 = bottom = lowest string).
 * We verify this exact convention against AlphaTexImporter in musicTheory.test.ts.
 */
export function mapAlphaTabStringToVisualRow(alphaTabString: number, stringCount: number): number {
  const clamped = Math.min(stringCount, Math.max(1, alphaTabString));
  return stringCount - clamped;
}

export function computeNoteMidi(
  tuning: number[],
  visualRow: number,
  fret: number,
  capo = 0,
  transposeSemitones = 0
): number {
  const openStringMidi = tuning[visualRow] ?? 0;
  return openStringMidi + capo + fret + transposeSemitones;
}
