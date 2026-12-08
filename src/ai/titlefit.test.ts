import { describe, expect, it, vi } from 'vitest';
import { createTextLayer } from '@/core/doc';
import type { TextLayer } from '@/core/types';
import type { MeasureFn } from '@/render/text';
import { estimateMaxChars, isOverflowing, selectFitOptions, textFits } from './titlefit';

/** Every character is 0.5 em wide: at 10 px a char is 5 px, so a 100 px box holds 20 chars per line. */
const measure: MeasureFn = vi.fn((text: string, font: string) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  return [...text].length * size * 0.5;
});

/** 100 x 24 box at 10 px / 1.2 line height = 2 lines of 20 chars. */
function layer(text: string, patch: Partial<TextLayer> = {}): TextLayer {
  return createTextLayer('ab', { x: 0, y: 0, width: 100, height: 24 }, text, {
    fontSize: 10,
    lineHeight: 1.2,
    ...patch,
  });
}

describe('textFits', () => {
  it('accepts text that wraps into the available lines', () => {
    expect(textFits(layer(''), 'Short title', measure)).toBe(true);
    expect(textFits(layer(''), 'aaaa bbbb cccc dddd eeee ffff', measure)).toBe(true); // 2 lines
  });

  it('rejects text that needs more lines than the box has', () => {
    expect(textFits(layer(''), 'aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii', measure)).toBe(false);
  });

  it('rejects a word wider than the box (would be broken)', () => {
    expect(
      textFits(layer('', { transform: { ...layer('').transform, height: 200 } }), 'a'.repeat(25), measure),
    ).toBe(false);
  });

  it('checks at the current font size even when autoFit is on', () => {
    const l = layer('aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii', { autoFit: true });
    expect(isOverflowing(l, measure)).toBe(true);
    expect(isOverflowing(layer('Fits fine'), measure)).toBe(false);
  });

  it('respects uppercase and letter spacing', () => {
    // 19 chars + 2 px spacing * 18 gaps = 95 + 36 = 131 px > 100: wraps, still 2 lines.
    expect(textFits(layer('', { letterSpacing: 2 }), 'aaaa bbbb cccc dddd', measure)).toBe(true);
    // A single 19 char word with spacing is wider than the box.
    expect(
      textFits(
        layer('', { letterSpacing: 2, transform: { ...layer('').transform, height: 200 } }),
        'a'.repeat(19),
        measure,
      ),
    ).toBe(false);
  });
});

describe('estimateMaxChars', () => {
  it('estimates from box size, font size and line height', () => {
    // 2 lines x 20 chars x 0.85 = 34.
    expect(estimateMaxChars(layer('Some long title here'), measure)).toBe(34);
    // One line: 20 x 0.95 = 19.
    const one = layer('Title', { transform: { ...layer('').transform, height: 12 } });
    expect(estimateMaxChars(one, measure)).toBe(19);
  });
});

describe('selectFitOptions', () => {
  const fits = (s: string) => s.length <= 12;

  it('puts fitting options first in model order, then the shortest of the rest', () => {
    const out = selectFitOptions(
      ['A longer option text', 'Fits one', 'Way too long option', 'Fits two', 'Fits three ok'],
      fits,
      'Original long title',
    );
    expect(out).toEqual([
      { text: 'Fits one', fits: true },
      { text: 'Fits two', fits: true },
      { text: 'Fits three ok', fits: false },
    ]);
  });

  it('drops duplicates, blanks and the unchanged original', () => {
    const out = selectFitOptions(['Same', 'same', '  ', 'Original', 'Other'], fits, 'original');
    expect(out.map((o) => o.text)).toEqual(['Same', 'Other']);
  });

  it('works with the real layout check', () => {
    const l = layer('aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii');
    const out = selectFitOptions(
      ['aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj', 'aaaa bbbb cccc', 'aaaa bbbb'],
      (s) => textFits(l, s, measure),
      l.text,
    );
    expect(out[0]).toEqual({ text: 'aaaa bbbb cccc', fits: true });
    expect(out[1]).toEqual({ text: 'aaaa bbbb', fits: true });
    expect(out[2]!.fits).toBe(false);
  });
});
