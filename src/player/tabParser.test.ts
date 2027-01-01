import { describe, expect, it } from 'vitest';
import { parseTabScore } from './alphaTabController';
import { BUILT_IN_TABS, encodeAlphaTex } from '../samples/builtInTabs';

describe('parseTabScore', () => {
  it('parses valid AlphaTex content cleanly', () => {
    const sample = BUILT_IN_TABS[0];
    const score = parseTabScore('alphatex', encodeAlphaTex(sample.alphaTex));
    expect(score.title).toBe(sample.title);
    expect(score.tracks.length).toBeGreaterThan(0);
    expect(score.masterBars.length).toBeGreaterThan(0);
  });

  it('rejects empty binary and empty AlphaTex files', () => {
    expect(() => parseTabScore('binary', new ArrayBuffer(0))).toThrow();
    expect(() => parseTabScore('alphatex', new ArrayBuffer(0))).toThrow();
    expect(() => parseTabScore('alphatex', encodeAlphaTex('   \n  '))).toThrow();
  });

  it('rejects corrupted binary files with valid tab extensions (e.g. .gp5 containing text)', () => {
    const fakeGp5 = new TextEncoder().encode('this is definitely not a Guitar Pro file').buffer;
    expect(() => parseTabScore('binary', fakeGp5)).toThrow();
  });

  it('rejects invalid AlphaTex syntax', () => {
    const brokenTex = encodeAlphaTex('\\title "Broken" . :4 99.99 {{{ invalid');
    expect(() => parseTabScore('alphatex', brokenTex)).toThrow();
  });
});
