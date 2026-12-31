import { describe, expect, it } from 'vitest';
import * as alphaTab from '@coderline/alphatab';
import { BUILT_IN_TABS } from './builtInTabs';

function parseAlphaTex(tex: string): alphaTab.model.Score {
  const settings = new alphaTab.Settings();
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.initFromString(tex, settings);
  return importer.readScore();
}

describe('BUILT_IN_TABS', () => {
  it('contains 2 small built-in AlphaTex examples (< 2 KB total)', () => {
    expect(BUILT_IN_TABS).toHaveLength(2);
    const totalBytes = BUILT_IN_TABS.reduce(
      (sum, t) => sum + new TextEncoder().encode(t.alphaTex).byteLength,
      0
    );
    expect(totalBytes).toBeLessThan(2048);
  });

  it('parses the chromatic warmup exercise cleanly with alphaTab', () => {
    const sample = BUILT_IN_TABS[0];
    const score = parseAlphaTex(sample.alphaTex);
    expect(score.title).toBe(sample.title);
    expect(score.tracks).toHaveLength(1);
    expect(score.masterBars).toHaveLength(3);
    expect(score.tracks[0].staves[0].tuning).toHaveLength(6);
  });

  it('parses the pentatonic groove (guitar + bass) cleanly with alphaTab', () => {
    const sample = BUILT_IN_TABS[1];
    const score = parseAlphaTex(sample.alphaTex);
    expect(score.title).toBe(sample.title);
    expect(score.tracks).toHaveLength(2);
    expect(score.masterBars).toHaveLength(4);
    expect(score.tracks[0].staves[0].tuning).toHaveLength(6);
    expect(score.tracks[1].staves[0].tuning).toHaveLength(4);
  });
});
