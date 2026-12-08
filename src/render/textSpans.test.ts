import { describe, expect, it } from 'vitest';
import { createTextLayer } from '@/core/doc';
import type { TextLayer, TextSpan } from '@/core/types';
import { layoutText, type MeasureFn } from './text';
import { normalizeSpans, offsetMap, resolveSpans, shiftSpans, splitLinesIntoRuns } from './textSpans';

/** Every character is 0.5 em wide; weight 800 makes characters 0.6 em wide. */
const measure: MeasureFn = (text, font) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  const bold = /^(?:italic )?800 /.test(font);
  return [...text].length * size * (bold ? 0.6 : 0.5);
};

function layer(text: string, patch: Partial<TextLayer> = {}, width = 100): TextLayer {
  return createTextLayer('ab', { x: 0, y: 0, width, height: 100 }, text, {
    fontSize: 10,
    fontWeight: 400,
    lineHeight: 1.2,
    ...patch,
  });
}

const RED = '#f00';
const BLUE = '#00f';

function runsOf(l: TextLayer) {
  const lay = layoutText(l, measure);
  return {
    lay,
    runs: splitLinesIntoRuns(lay.text!, lay.lines, lay.lineStarts!, lay.spans ?? [], {
      fontWeight: l.fontWeight,
      italic: l.italic,
    }),
  };
}

describe('layout line offsets', () => {
  it('every line is the slice of the normalized text at its start offset', () => {
    const texts = [
      'aaaa bbbb cccc dddd eeee ffff',
      'one\n\ntwo',
      'x'.repeat(45),
      '    indented  code\n\tx = 1',
    ];
    for (const text of texts) {
      const lay = layoutText(layer(text), measure);
      lay.lines.forEach((line, i) => {
        expect(lay.text!.slice(lay.lineStarts![i], lay.lineStarts![i]! + line.length)).toBe(line);
      });
    }
  });

  it('layout without spans is unchanged by the span support', () => {
    const lay = layoutText(layer('aaaa bbbb cccc dddd eeee ffff'), measure);
    expect(lay.lines).toEqual(['aaaa bbbb cccc dddd', 'eeee ffff']);
    expect(lay.lineWidths).toEqual([95, 45]);
    expect(lay.spans).toBeUndefined();
  });
});

describe('spans per wrapped line', () => {
  it('splits a span that crosses a soft line break', () => {
    // Lines: 'aaaa bbbb cccc dddd' (0..19) and 'eeee ffff' (20..29). Span covers 'dddd eeee'.
    const spans: TextSpan[] = [{ start: 15, end: 24, color: RED }];
    const { runs } = runsOf(layer('aaaa bbbb cccc dddd eeee ffff', { spans }));
    expect(runs[0]!.map((r) => [r.text, r.color])).toEqual([
      ['aaaa bbbb cccc ', null],
      ['dddd', RED],
    ]);
    expect(runs[1]!.map((r) => [r.text, r.color])).toEqual([
      ['eeee', RED],
      [' ffff', null],
    ]);
  });

  it('keeps offsets correct across explicit newlines and empty lines', () => {
    const spans: TextSpan[] = [
      { start: 0, end: 3, color: RED },
      { start: 5, end: 8, color: BLUE },
    ];
    const { runs } = runsOf(layer('one\n\ntwo', { spans }));
    expect(runs.map((line) => line.map((r) => [r.text, r.color]))).toEqual([
      [['one', RED]],
      [],
      [['two', BLUE]],
    ]);
  });

  it('splits spans inside a broken long word', () => {
    const spans: TextSpan[] = [{ start: 18, end: 22, color: RED }];
    const { runs } = runsOf(layer('x'.repeat(45), { spans }));
    expect(runs[0]!.map((r) => [r.start, r.end, r.color])).toEqual([
      [0, 18, null],
      [18, 20, RED],
    ]);
    expect(runs[1]!.map((r) => [r.start, r.end, r.color])).toEqual([
      [0, 2, RED],
      [2, 20, null],
    ]);
  });

  it('color-only spans do not change wrapping or widths', () => {
    const text = 'const value = compute(a, b) + other';
    const plain = layoutText(layer(text), measure);
    const colored = layoutText(layer(text, { spans: [{ start: 0, end: 5, color: RED }] }), measure);
    expect(colored.lines).toEqual(plain.lines);
    expect(colored.lineWidths).toEqual(plain.lineWidths);
  });

  it('bold spans are measured with their own font, so wrapping follows', () => {
    // 'aaaa bbbb' = 9 chars * 5 = 45 px plain. With 'aaaa' at weight 800: 4 * 6 + 5 * 5 = 49 px.
    const l = layer('aaaa bbbb', { spans: [{ start: 0, end: 4, color: RED, fontWeight: 800 }] });
    const lay = layoutText(l, measure);
    expect(lay.lineWidths[0]).toBe(49);
    const narrow = layoutText({ ...l, transform: { ...l.transform, width: 46 } }, measure);
    expect(narrow.lines).toEqual(['aaaa', 'bbbb']);
  });

  it('includes letter spacing in bold run widths', () => {
    const l = layer('ab cd', {
      letterSpacing: 2,
      spans: [{ start: 0, end: 2, color: RED, fontWeight: 800 }],
    });
    // 2 * 6 + 3 * 5 = 27, plus 4 gaps * 2 = 35.
    expect(layoutText(l, measure).lineWidths[0]).toBe(35);
  });

  it('maps spans through CRLF normalization', () => {
    const spans: TextSpan[] = [{ start: 5, end: 8, color: RED }];
    const { lay, runs } = runsOf(layer('one\r\ntwo', { spans }));
    expect(lay.lines).toEqual(['one', 'two']);
    expect(runs[1]).toEqual([{ start: 0, end: 3, text: 'two', color: RED, fontWeight: 400, italic: false }]);
  });

  it('maps spans through uppercase', () => {
    const { lay, runs } = runsOf(
      layer('ab cd', { uppercase: true, spans: [{ start: 3, end: 5, color: RED }] }),
    );
    expect(lay.lines).toEqual(['AB CD']);
    expect(runs[0]!.map((r) => [r.text, r.color])).toEqual([
      ['AB ', null],
      ['CD', RED],
    ]);
  });

  it('handles uppercase that changes length (sharp s)', () => {
    const { lay, runs } = runsOf(
      layer('straße x', { uppercase: true, spans: [{ start: 7, end: 8, color: RED }] }, 200),
    );
    expect(lay.lines).toEqual(['STRASSE X']);
    expect(runs[0]!.at(-1)).toMatchObject({ text: 'X', color: RED });
  });
});

describe('span helpers', () => {
  it('normalizes unsorted, overlapping and out of range spans', () => {
    expect(
      normalizeSpans(
        [
          { start: 4, end: 20, color: BLUE },
          { start: 0, end: 6, color: RED },
          { start: 3, end: 3, color: RED },
          { start: -2, end: 1, color: BLUE },
        ],
        10,
      ),
    ).toEqual([
      { start: 0, end: 6, color: RED },
      { start: 6, end: 10, color: BLUE },
    ]);
  });

  it('offsetMap handles surrogate pairs', () => {
    expect(offsetMap('a😀b', false, 'a😀b')).toEqual([0, 1, 1, 3, 4]);
  });

  it('resolveSpans returns null without spans', () => {
    expect(resolveSpans('abc', [], 'abc', { uppercase: false, fontWeight: 400, italic: false })).toBeNull();
  });
});

describe('shiftSpans (text edits)', () => {
  const spans: TextSpan[] = [
    { start: 0, end: 5, color: RED }, // const
    { start: 6, end: 7, color: BLUE }, // x
  ];

  it('shifts spans after an insertion', () => {
    expect(shiftSpans(spans, 'const x = 1', '// a\nconst x = 1')).toEqual([
      { start: 5, end: 10, color: RED },
      { start: 11, end: 12, color: BLUE },
    ]);
  });

  it('grows a span when typing at its end', () => {
    expect(shiftSpans(spans, 'const x = 1', 'constant x = 1')[0]).toEqual({ start: 0, end: 8, color: RED });
  });

  it('shrinks a span when deleting inside it and drops spans in deleted text', () => {
    expect(shiftSpans(spans, 'const x = 1', 'cot = 1')).toEqual([{ start: 0, end: 2, color: RED }]);
  });

  it('keeps a span when its whole token is replaced', () => {
    expect(shiftSpans(spans, 'const x = 1', 'const yy = 1')[1]).toEqual({ start: 6, end: 8, color: BLUE });
  });

  it('returns copies when text did not change', () => {
    const out = shiftSpans(spans, 'abc', 'abc');
    expect(out).toEqual(spans);
    expect(out[0]).not.toBe(spans[0]);
  });
});
