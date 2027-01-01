import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import {
  findBarNumberForTick,
  findBarRangeForTicks,
  findStartTickForBar,
  findTickRangeForBars,
  type TickBarEntry,
} from './barTickMapper';

function buildEntriesFromAlphaTex(tex: string): TickBarEntry[] {
  const settings = new alphaTab.Settings();
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings);
  const midiFile = new alphaTab.midi.MidiFile();
  const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(midiFile);
  const generator = new alphaTab.midi.MidiFileGenerator(score, settings, handler);
  generator.generate();
  return generator.tickLookup.masterBars.map((mb) => ({
    barIndex: mb.masterBar.index,
    start: mb.start,
    end: mb.end,
  }));
}

describe('barTickMapper', () => {
  // Bars 1..4 repeated 2x, followed by bars 5 and 6 (4/4 = 3840 ticks per bar)
  const repeatTex = `
    \\tempo 120
    .
    \\ro :1 0.6 | :1 1.6 | :1 2.6 | \\rc 2 :1 3.6 | :1 4.6 | :1 5.6 |
  `;

  it('maps repeated bars and subsequent bars back to their visual bar numbers', () => {
    const entries = buildEntriesFromAlphaTex(repeatTex);
    // 4 bars * 2 repeats + 2 remaining bars = 10 played bars
    expect(entries).toHaveLength(10);

    const barLen = entries[0].end - entries[0].start;
    expect(barLen).toBeGreaterThan(0);

    // First pass: bars 1..4
    expect(findBarNumberForTick(entries, 0)).toBe(1);
    expect(findBarNumberForTick(entries, barLen * 3 + 10)).toBe(4);

    // Second repeat pass: still visual bars 1..4 (NOT 5..8)
    expect(findBarNumberForTick(entries, barLen * 4)).toBe(1);
    expect(findBarNumberForTick(entries, barLen * 5 + 10)).toBe(2);
    expect(findBarNumberForTick(entries, barLen * 7 + 10)).toBe(4);

    // Bar 5 after the 2x repeat: visual bar 5 (NOT bar 9!)
    expect(findBarNumberForTick(entries, barLen * 8)).toBe(5);
    expect(findBarNumberForTick(entries, barLen * 9 + 10)).toBe(6);
  });

  it('resolves loop/workout tick ranges consistently for bars inside, across, and after repeats', () => {
    const entries = buildEntriesFromAlphaTex(repeatTex);
    const barLen = entries[0].end - entries[0].start;

    // Bars 5..6 (after repeat): must target played bars 9..10 (ticks 8*barLen .. 10*barLen)
    expect(findTickRangeForBars(entries, 5, 6)).toEqual({
      startTick: barLen * 8,
      endTick: barLen * 10,
    });

    // Bars 1..4 (repeat block): targets first pass (1 repetition per loop)
    expect(findTickRangeForBars(entries, 1, 4)).toEqual({
      startTick: 0,
      endTick: barLen * 4,
    });

    // Bars 4..5 (straddling repeat close): picks 2nd pass of bar 4 directly into bar 5
    expect(findTickRangeForBars(entries, 4, 5)).toEqual({
      startTick: barLen * 7,
      endTick: barLen * 9,
    });

    // Round-trip drag selection on bars 5..6
    expect(findBarRangeForTicks(entries, barLen * 8, barLen * 10)).toEqual({
      startBar: 5,
      endBar: 6,
    });

    // Seeking to bar 5 lands at bar 5's unrolled playback tick (not pass 2 bar 1)
    expect(findStartTickForBar(entries, 5)).toBe(barLen * 8);
  });

  it('handles alternate endings cleanly when selecting bar before 2nd ending', () => {
    // Unrolled sequence: bar 1, bar 2 (1st ending), bar 1, bar 3 (2nd ending), bar 4
    const entries: TickBarEntry[] = [
      { barIndex: 0, start: 0, end: 3840 },
      { barIndex: 1, start: 3840, end: 7680 },
      { barIndex: 0, start: 7680, end: 11520 },
      { barIndex: 2, start: 11520, end: 15360 },
      { barIndex: 3, start: 15360, end: 19200 },
    ];

    // Bar 1 -> 2nd ending (bar 3) picks the 2nd pass of bar 1 straight into bar 3
    expect(findTickRangeForBars(entries, 1, 3)).toEqual({
      startTick: 7680,
      endTick: 15360,
    });
    // Bar 4 is visual bar 4 at tick 15360
    expect(findBarNumberForTick(entries, 15360)).toBe(4);
    expect(findStartTickForBar(entries, 4)).toBe(15360);
  });
});
