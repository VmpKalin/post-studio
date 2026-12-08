import { describe, expect, it } from 'vitest';
import {
  countUp,
  findNumber,
  formatLike,
  revealText,
  revealWords,
  typewriter,
  visibleCount,
} from './textReveal';

describe('text reveal', () => {
  it('visibleCount shows the first item right after 0 and all at 1', () => {
    expect(visibleCount(10, 0)).toBe(0);
    expect(visibleCount(10, 0.01)).toBe(1);
    expect(visibleCount(10, 0.5)).toBe(5);
    expect(visibleCount(10, 1)).toBe(10);
    expect(visibleCount(10, 2)).toBe(10);
  });

  it('typewriter slices code points', () => {
    expect(typewriter('Привіт', 0)).toBe('');
    expect(typewriter('Привіт', 0.5)).toBe('При');
    expect(typewriter('Привіт', 1)).toBe('Привіт');
    // Surrogate pairs are never split.
    expect(typewriter('a\u{1F600}b', 0.5)).toBe('a\u{1F600}');
  });

  it('word reveal keeps spacing and line breaks between shown words', () => {
    const s = 'One two\nthree four';
    expect(revealWords(s, 0)).toBe('');
    expect(revealWords(s, 0.25)).toBe('One');
    expect(revealWords(s, 0.5)).toBe('One two');
    expect(revealWords(s, 0.75)).toBe('One two\nthree');
    expect(revealWords(s, 1)).toBe(s);
  });

  it('finds the first number with decimals and thousands separators', () => {
    expect(findNumber('Ріст 98,5%')).toMatchObject({
      value: 98.5,
      decimals: 1,
      groupSep: null,
      decimalSep: ',',
    });
    expect(findNumber('1 250+ users')).toMatchObject({ value: 1250, decimals: 0, groupSep: ' ' });
    expect(findNumber('$1,234.50')).toMatchObject({
      value: 1234.5,
      decimals: 2,
      groupSep: ',',
      decimalSep: '.',
    });
    expect(findNumber('v3.14 and 7')).toMatchObject({ start: 1, value: 3.14 });
    expect(findNumber('no digits')).toBeNull();
  });

  it('formats like the source token', () => {
    const tok = findNumber('1 250,50')!;
    expect(formatLike(625.25, tok)).toBe('625,25');
    expect(formatLike(1000, tok)).toBe('1 000,00');
  });

  it('counter counts the first number up from 0', () => {
    expect(countUp('Ріст 98,5%', 0)).toBe('Ріст 0,0%');
    expect(countUp('Ріст 98,5%', 0.5)).toBe('Ріст 49,3%');
    expect(countUp('Ріст 98,5%', 1)).toBe('Ріст 98,5%');
    expect(countUp('1 250+ users', 0.5)).toBe('625+ users');
    expect(countUp('no number', 0.3)).toBe('no number');
  });

  it('revealText dispatches by mode', () => {
    expect(revealText('ab cd', 0.4, 'chars')).toBe('ab');
    expect(revealText('ab cd', 0.5, 'words')).toBe('ab');
    expect(revealText('100', 0.5, 'counter')).toBe('50');
  });
});
