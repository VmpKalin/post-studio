import { describe, expect, it } from 'vitest';
import type { SlotSpec } from '../types';
import { defaultPhotoSlot, defaultTitleSlot, parseCsv, parseTitles, planBatch } from './plan';

const slots: SlotSpec[] = [
  { key: 'photo', kind: 'photo' },
  { key: 'title', kind: 'text', label: 'Заголовок' },
  { key: 'subtitle', kind: 'text', label: 'Subtitle', optional: true },
  { key: 'code', kind: 'text', code: true },
];
const textSlots = slots.filter((s) => s.kind === 'text');

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, separators and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\n1,2')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['1', '2'],
    ]);
    expect(parseCsv('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a\tb\n1\t2')[1]).toEqual(['1', '2']);
  });
});

describe('parseTitles', () => {
  it('one title per non-empty line for the title slot', () => {
    expect(parseTitles('First\n\n  Second  \n', textSlots, 'title')).toEqual([
      { title: 'First' },
      { title: 'Second' },
    ]);
  });
  it('CSV header maps columns by slot key or label', () => {
    const csv = 'заголовок,subtitle,unknown\nA,a,x\n"B, b",,y';
    expect(parseTitles(csv, textSlots, 'title')).toEqual([
      { title: 'A', subtitle: 'a' },
      { title: 'B, b', subtitle: '' },
    ]);
  });
  it('commas in plain lines are titles, not CSV, when the header names no slot', () => {
    expect(parseTitles('Hello, world\nBye, now', textSlots, 'title')).toEqual([
      { title: 'Hello, world' },
      { title: 'Bye, now' },
    ]);
  });
  it('empty input gives no rows', () => {
    expect(parseTitles('  ', textSlots, 'title')).toEqual([]);
  });
});

describe('planBatch', () => {
  it('makes one job per photo with rows, shared text and unique file names', () => {
    const jobs = planBatch({
      photoNames: ['IMG_1.jpg', 'IMG_2.jpg', 'IMG_3.jpg'],
      rows: [{ title: 'Привіт світ' }, { title: '' }],
      common: { title: 'Shared', subtitle: 'Sub' },
      ext: 'png',
    });
    expect(jobs).toHaveLength(3);
    expect(jobs.map((j) => j.photo)).toEqual([0, 1, 2]);
    expect(jobs[0]!.text).toEqual({ title: 'Привіт світ', subtitle: 'Sub' });
    expect(jobs[1]!.text).toEqual({ title: 'Shared', subtitle: 'Sub' });
    expect(jobs[2]!.text).toEqual({ title: 'Shared', subtitle: 'Sub' });
    expect(jobs.map((j) => j.fileName)).toEqual(['1-pryvit-svit.png', '2-img-2.png', '3-img-3.png']);
  });

  it('ignores extra rows, pads indexes and caps the number of designs', () => {
    const names = Array.from({ length: 12 }, () => 'same.jpg');
    const jobs = planBatch({ photoNames: names, rows: [], common: {}, ext: 'jpg', max: 10 });
    expect(jobs).toHaveLength(10);
    expect(jobs[0]!.fileName).toBe('01-same.jpg');
    expect(new Set(jobs.map((j) => j.fileName)).size).toBe(10);
    expect(
      planBatch({ photoNames: ['a.png'], rows: [{ title: 'x' }, { title: 'y' }], common: {}, ext: 'png' }),
    ).toHaveLength(1);
  });
});

describe('default slots', () => {
  it('picks a required photo slot and the title slot', () => {
    expect(defaultPhotoSlot(slots)).toBe('photo');
    expect(defaultTitleSlot(slots)).toBe('title');
    expect(defaultTitleSlot([{ key: 'code', kind: 'text', code: true }])).toBeNull();
    expect(defaultPhotoSlot([{ key: 't', kind: 'text' }])).toBeNull();
  });
});
