import { describe, expect, it } from 'vitest';
import { formatColor, normalizeHexInput, parseColor, withAlpha } from './color';

describe('color helpers', () => {
  it('parses hex forms', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#1d4ed8')).toEqual({ r: 29, g: 78, b: 216, a: 1 });
    expect(parseColor('#00000080')?.a).toBeCloseTo(0.502, 2);
  });
  it('parses rgb and rgba', () => {
    expect(parseColor('rgba(0,0,0,0.35)')).toEqual({ r: 0, g: 0, b: 0, a: 0.35 });
    expect(parseColor('rgb(10 20 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('nope')).toBeNull();
  });
  it('formats opaque as hex, translucent as rgba', () => {
    expect(formatColor({ r: 255, g: 0, b: 0, a: 1 })).toBe('#ff0000');
    expect(formatColor({ r: 255, g: 0, b: 0, a: 0.5 })).toBe('rgba(255,0,0,0.5)');
    expect(withAlpha('#ff0000', 0.25)).toBe('rgba(255,0,0,0.25)');
  });
  it('normalizes typed hex', () => {
    expect(normalizeHexInput('FFF')).toBe('#ffffff');
    expect(normalizeHexInput('#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)');
    expect(normalizeHexInput('zz')).toBeNull();
  });
});
