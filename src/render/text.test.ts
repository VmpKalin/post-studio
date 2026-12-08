import { describe, expect, it } from 'vitest';
import { createTextLayer } from '@/core/doc';
import type { TextLayer } from '@/core/types';
import { layoutText, lineLeft, textBlockTop, type MeasureFn } from './text';

/** Every character is 0.5 em wide. */
const measure: MeasureFn = (text, font) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  return [...text].length * size * 0.5;
};

function layer(text: string, patch: Partial<TextLayer> = {}, box = { width: 100, height: 100 }): TextLayer {
  return createTextLayer('ab', { x: 0, y: 0, ...box }, text, { fontSize: 10, lineHeight: 1.2, ...patch });
}

describe('layoutText wrapping', () => {
  it('keeps short text on one line', () => {
    const r = layoutText(layer('hello world'), measure);
    expect(r.lines).toEqual(['hello world']);
    expect(r.width).toBe(55);
    expect(r.lineHeightPx).toBeCloseTo(12);
    expect(r.height).toBeCloseTo(12);
    expect(r.fontSize).toBe(10);
  });

  it('wraps on words inside transform.width', () => {
    // 5 px per char, 100 px wide -> 20 chars per line.
    const r = layoutText(layer('aaaa bbbb cccc dddd eeee ffff'), measure);
    expect(r.lines).toEqual(['aaaa bbbb cccc dddd', 'eeee ffff']);
    expect(r.lineWidths).toEqual([95, 45]);
  });

  it('respects explicit newlines and empty lines', () => {
    const r = layoutText(layer('one\n\ntwo'), measure);
    expect(r.lines).toEqual(['one', '', 'two']);
  });

  it('breaks words longer than the box', () => {
    const r = layoutText(layer('x'.repeat(45)), measure);
    expect(r.lines).toEqual(['x'.repeat(20), 'x'.repeat(20), 'x'.repeat(5)]);
  });

  it('applies uppercase', () => {
    const r = layoutText(layer('привіт світ', { uppercase: true }), measure);
    expect(r.lines).toEqual(['ПРИВІТ СВІТ']);
  });

  it('adds letter spacing between characters when wrapping', () => {
    // 'abcd' = 4 * 5 + 3 * 10 = 50
    const r = layoutText(layer('abcd abcd', { letterSpacing: 10 }), measure);
    expect(r.lineWidths[0]).toBe(50);
    expect(r.lines).toEqual(['abcd', 'abcd']);
  });
});

describe('layoutText autoFit', () => {
  it('does nothing when the text already fits', () => {
    const r = layoutText(layer('short', { autoFit: true, fontSize: 10 }), measure);
    expect(r.fontSize).toBe(10);
  });

  it('shrinks until the block fits the box height without breaking words', () => {
    const l = layer(
      'lorem ipsum dolor sit amet consectetur',
      { autoFit: true, fontSize: 40 },
      { width: 200, height: 60 },
    );
    const r = layoutText(l, measure);
    expect(r.fontSize).toBeLessThan(40);
    expect(r.fontSize).toBeGreaterThanOrEqual(8);
    expect(r.height).toBeLessThanOrEqual(60 + 0.01);
    expect(Math.max(...r.lineWidths)).toBeLessThanOrEqual(200 + 0.01);
    // 20 px gives two lines (48 px); anything from ~20.5 px up needs three lines (> 60 px).
    expect(r.fontSize).toBeGreaterThanOrEqual(19.75);
    expect(r.fontSize).toBeLessThanOrEqual(20.01);
    expect(r.lines).toEqual(['lorem ipsum dolor', 'sit amet consectetur']);
  });

  it('never goes below 8 px', () => {
    const r = layoutText(
      layer('word '.repeat(200), { autoFit: true, fontSize: 40 }, { width: 50, height: 10 }),
      measure,
    );
    expect(r.fontSize).toBe(8);
  });

  it('shrinks so the longest word fits the width', () => {
    const r = layoutText(
      layer('supercalifragilistic', { autoFit: true, fontSize: 20 }, { width: 100, height: 200 }),
      measure,
    );
    // 20 chars * 0.5 em <= 100 px -> size <= 10
    expect(r.fontSize).toBeLessThanOrEqual(10);
    expect(r.fontSize).toBeGreaterThan(9.5);
    expect(r.lines).toEqual(['supercalifragilistic']);
  });
});

describe('alignment helpers', () => {
  it('positions lines and the block', () => {
    const l = layer('abc', { align: 'center', verticalAlign: 'middle' });
    const r = layoutText(l, measure);
    expect(lineLeft(l, r.lineWidths[0]!)).toBeCloseTo((100 - 15) / 2);
    expect(textBlockTop(l, r)).toBeCloseTo((100 - 12) / 2);
    const right = { ...l, align: 'right' as const, verticalAlign: 'bottom' as const };
    expect(lineLeft(right, 15)).toBe(85);
    expect(textBlockTop(right, r)).toBeCloseTo(88);
  });
});
