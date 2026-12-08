import { describe, expect, it } from 'vitest';
import { buildTitleFitRequest } from '@/ai/prompts';
import { contrastRatio, parseColor } from '@/smart/color';
import { parseHashtagInput } from './captionStore';
import { computePostLayout, paletteColors, shiftCandidate } from './makePost';
import { confirmSend, useSendPreview } from './sendPreview';

describe('make a post helpers', () => {
  it('derives a soft background and readable text color from the palette', () => {
    const c = paletteColors([
      { color: '#1d4ed8', share: 0.5 },
      { color: '#f59e0b', share: 0.3 },
      { color: '#0f172a', share: 0.2 },
    ]);
    const bg = parseColor(c.background)!;
    const text = parseColor(c.text)!;
    expect(contrastRatio(bg, text)).toBeGreaterThanOrEqual(4.5);
    // Tinted towards the dominant blue, but light.
    expect(bg[2]).toBeGreaterThan(bg[0]);
    expect(Math.min(...bg)).toBeGreaterThan(200);
  });

  it('falls back to neutral colors without a palette', () => {
    const c = paletteColors([]);
    expect(contrastRatio(parseColor(c.background)!, parseColor(c.text)!)).toBeGreaterThanOrEqual(4.5);
  });

  it('lays out title on top, handle at the bottom and the collage between', () => {
    const l = computePostLayout(1080, 1350, true);
    expect(l.title.y).toBe(l.pad);
    expect(l.handle).not.toBeNull();
    expect(l.handle!.y + l.handle!.height).toBe(1350 - l.pad);
    const collageTop = l.collage.offsetY + l.collage.padding;
    const collageBottom = l.collage.offsetY + l.collage.height - l.collage.padding;
    expect(collageTop).toBeGreaterThan(l.title.y + l.title.height);
    expect(collageBottom).toBeLessThan(l.handle!.y);
    const noHandle = computePostLayout(1080, 1080, false);
    expect(noHandle.handle).toBeNull();
    expect(noHandle.collage.height).toBeGreaterThan(l.collage.height - 300);
  });

  it('shifts collage cells without touching the input', () => {
    const c = { generatorId: 'grid', cells: [{ photo: 0, rect: { x: 1, y: 2, width: 3, height: 4 } }] };
    const s = shiftCandidate(c, 100);
    expect(s.cells[0]!.rect.y).toBe(102);
    expect(c.cells[0]!.rect.y).toBe(2);
  });
});

describe('caption store helpers', () => {
  it('parses hashtag input', () => {
    expect(parseHashtagInput('#a b, ##c  ')).toEqual(['#a', '#b', '#c']);
    expect(parseHashtagInput('')).toEqual([]);
  });
});

describe('send preview gate', () => {
  it('resolves with the user choice and a newer request cancels the older one', async () => {
    const req = buildTitleFitRequest({ title: 'T', maxChars: 5, count: 3 });
    const first = confirmSend(req, 'dest');
    expect(useSendPreview.getState().pending?.request).toBe(req);
    const second = confirmSend(req, 'dest');
    expect(await first).toBe(false);
    useSendPreview.getState().pending!.resolve(true);
    expect(await second).toBe(true);
    expect(useSendPreview.getState().pending).toBeNull();
  });
});
