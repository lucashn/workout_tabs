import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import {
  computeNoteMidi,
  mapAlphaTabStringToVisualRow,
  midiToNoteName,
} from './musicTheory';
import {
  computeFocusFret,
  extractBarPositions,
  extractBeatKeys,
  getTrackFretboardInfo,
} from './barNoteExtractor';

function parseTex(tex: string): alphaTab.model.Score {
  const settings = new alphaTab.Settings();
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  return importer.readScore();
}

describe('musicTheory', () => {
  it('maps MIDI values to sharp note names correctly', () => {
    expect(midiToNoteName(40)).toBe('E');
    expect(midiToNoteName(45)).toBe('A');
    expect(midiToNoteName(50)).toBe('D');
    expect(midiToNoteName(55)).toBe('G');
    expect(midiToNoteName(59)).toBe('B');
    expect(midiToNoteName(64)).toBe('E');
    expect(midiToNoteName(68)).toBe('G#');
    expect(midiToNoteName(61)).toBe('C#');
  });

  it('maps alphaTab note.string to visual row with highest string on top', () => {
    // 6-string guitar: alphaTab string 6 = high E (visual row 0), string 1 = low E (visual row 5)
    expect(mapAlphaTabStringToVisualRow(6, 6)).toBe(0);
    expect(mapAlphaTabStringToVisualRow(1, 6)).toBe(5);
    // 4-string bass: alphaTab string 4 = G (row 0), string 1 = E (row 3)
    expect(mapAlphaTabStringToVisualRow(4, 4)).toBe(0);
    expect(mapAlphaTabStringToVisualRow(1, 4)).toBe(3);
  });

  it('computes MIDI pitch with capo and transposition', () => {
    const standardTuning = [64, 59, 55, 50, 45, 40]; // high E -> low E
    // Low E open (row 5, fret 0) = 40 (E)
    expect(midiToNoteName(computeNoteMidi(standardTuning, 5, 0, 0, 0))).toBe('E');
    // Low E fret 5 = 45 (A)
    expect(midiToNoteName(computeNoteMidi(standardTuning, 5, 5, 0, 0))).toBe('A');
    // Capo on fret 2, low E fret 0 = F#
    expect(midiToNoteName(computeNoteMidi(standardTuning, 5, 0, 2, 0))).toBe('F#');
    // Transposed +2 semitones, low E fret 5 = B
    expect(midiToNoteName(computeNoteMidi(standardTuning, 5, 5, 0, 2))).toBe('B');
  });
});

describe('barNoteExtractor with real AlphaTex', () => {
  it('aligns standard 6-string guitar notes with visual rows and deduplicates bar positions', () => {
    // In AlphaTex: string 1 = high E (row 0), string 6 = low E (row 5)
    const score = parseTex(`
      \\tuning E4 B3 G3 D3 A2 E2
      :4 5.6 5.6 4.1 7.3 |
    `);
    const track = score.tracks[0];
    const info = getTrackFretboardInfo(track);
    expect(info.hasFrets).toBe(true);
    expect(info.stringCount).toBe(6);

    const positions = extractBarPositions(track, 0);
    // Deduplicated: 5.6 appears twice -> 3 unique positions
    expect(positions).toHaveLength(3);

    // 5.6 = low E string (bottom visual row 5), fret 5 -> A
    const lowA = positions.find((p) => p.visualRow === 5 && p.fret === 5);
    expect(lowA?.noteName).toBe('A');

    // 4.1 = high E string (top visual row 0), fret 4 -> G#
    const highGs = positions.find((p) => p.visualRow === 0 && p.fret === 4);
    expect(highGs?.noteName).toBe('G#');

    // 7.3 = G string (visual row 2), fret 7 -> D
    const gStrD = positions.find((p) => p.visualRow === 2 && p.fret === 7);
    expect(gStrD?.noteName).toBe('D');

    // Active beat keys match extracted position keys
    const firstBeat = track.staves[0].bars[0].voices[0].beats[0];
    const beatKeys = extractBeatKeys(firstBeat, info.stringCount);
    expect(beatKeys.has('5:5')).toBe(true);
    expect(beatKeys.size).toBe(1);
  });

  it('supports Drop D tuning, 4-string bass, and 7-string guitar', () => {
    const dropD = parseTex(`\\tuning E4 B3 G3 D3 A2 D2\n:4 0.6 2.6 |`);
    const dropDPositions = extractBarPositions(dropD.tracks[0], 0);
    expect(dropDPositions.find((p) => p.visualRow === 5 && p.fret === 0)?.noteName).toBe('D');
    expect(dropDPositions.find((p) => p.visualRow === 5 && p.fret === 2)?.noteName).toBe('E');

    const bass = parseTex(`\\tuning G2 D2 A1 E1\n:4 3.4 5.3 |`);
    const bassInfo = getTrackFretboardInfo(bass.tracks[0]);
    expect(bassInfo.stringCount).toBe(4);
    const bassPos = extractBarPositions(bass.tracks[0], 0);
    expect(bassPos.find((p) => p.visualRow === 3 && p.fret === 3)?.noteName).toBe('G');
    expect(bassPos.find((p) => p.visualRow === 2 && p.fret === 5)?.noteName).toBe('D');

    const seven = parseTex(`\\tuning E4 B3 G3 D3 A2 E2 B1\n:4 0.7 1.1 |`);
    const sevenInfo = getTrackFretboardInfo(seven.tracks[0]);
    expect(sevenInfo.stringCount).toBe(7);
    const sevenPos = extractBarPositions(seven.tracks[0], 0);
    expect(sevenPos.find((p) => p.visualRow === 6 && p.fret === 0)?.noteName).toBe('B');
    expect(sevenPos.find((p) => p.visualRow === 0 && p.fret === 1)?.noteName).toBe('F');
  });

  it('computes focus fret for mobile auto-scroll ignoring open strings when fretted notes exist', () => {
    expect(
      computeFocusFret([
        { key: '5:0', visualRow: 5, fret: 0, noteName: 'E', isDead: false },
        { key: '4:7', visualRow: 4, fret: 7, noteName: 'E', isDead: false },
        { key: '3:9', visualRow: 3, fret: 9, noteName: 'B', isDead: false },
      ])
    ).toBe(8);

    expect(
      computeFocusFret([{ key: '5:0', visualRow: 5, fret: 0, noteName: 'E', isDead: false }])
    ).toBe(0);
  });
});
