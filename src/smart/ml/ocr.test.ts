import { describe, expect, it } from 'vitest';
import type { Page } from 'tesseract.js';
import { chooseOcrScale, mapOcrStatus, OCR_MODEL, shouldInvert, wordsFromPage } from './ocr';

const bbox = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe('wordsFromPage', () => {
  it('flattens blocks into words with line indexes and pixel boxes', () => {
    const page = {
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    { text: 'export', confidence: 91, bbox: bbox(10, 10, 70, 30) },
                    { text: ' ', confidence: 10, bbox: bbox(70, 10, 75, 30) },
                    { text: 'KEY=abc', confidence: 88, bbox: bbox(80, 10, 150, 30) },
                  ],
                },
                { words: [{ text: 'next', confidence: 95, bbox: bbox(10, 40, 50, 60) }] },
              ],
            },
          ],
        },
      ],
    } as unknown as Pick<Page, 'blocks'>;
    const words = wordsFromPage(page);
    expect(words.map((w) => [w.text, w.line])).toEqual([
      ['export', 0],
      ['KEY=abc', 0],
      ['next', 1],
    ]);
    expect(words[1]!.box).toEqual({ x: 80, y: 10, width: 70, height: 20 });
    expect(words[0]!.confidence).toBe(91);
  });

  it('handles pages without blocks', () => {
    expect(wordsFromPage({ blocks: null })).toEqual([]);
  });
});

describe('OCR preprocessing decisions', () => {
  it('upscales small screenshots and caps huge images', () => {
    expect(chooseOcrScale(1080, 700)).toBe(2);
    expect(chooseOcrScale(1920, 1080)).toBe(1.5);
    expect(chooseOcrScale(2880, 1800)).toBe(1);
    expect(chooseOcrScale(8000, 6000)).toBeLessThan(0.6);
    const s = chooseOcrScale(1170, 9000);
    expect(9000 * s).toBeLessThanOrEqual(4200);
  });

  it('inverts dark screenshots only', () => {
    expect(shouldInvert(0.12)).toBe(true);
    expect(shouldInvert(0.85)).toBe(false);
  });

  it('maps tesseract statuses to loading and reading', () => {
    expect(mapOcrStatus('loading tesseract core', 1)).toEqual({ phase: 'loading', progress: 0.2 });
    expect(mapOcrStatus('loading language traineddata', 0.5).phase).toBe('loading');
    expect(mapOcrStatus('recognizing text', 0.4)).toEqual({ phase: 'reading', progress: 0.4 });
  });

  it('declares an honest download size for ukr + eng', () => {
    expect(OCR_MODEL.bytes).toBeGreaterThan(5_000_000);
    expect(OCR_MODEL.bytes).toBeLessThan(8_000_000);
  });
});
