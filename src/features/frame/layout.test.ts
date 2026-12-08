import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createDocument, createImageLayer } from '@/core/doc';
import { addLayer } from '@/core/ops';
import type { PostDocument, TextLayer } from '@/core/types';
import {
  DEFAULT_FRAME,
  FRAME_ROLES,
  computeFrameLayout,
  estimateLines,
  findMainImage,
  frameBackground,
  frameShadow,
} from './layout';
import { applyFrame, hasFrame, removeFrame } from './apply';

const base = { padding: 10, title: '', subtitle: '', showHandle: false, handleCorner: 'br' as const };

describe('estimateLines', () => {
  it('counts wrapped and explicit lines', () => {
    expect(estimateLines('', 50, 500)).toBe(0);
    expect(estimateLines('short', 50, 1000)).toBe(1);
    // 500 / (50 * 0.56) = 17 chars per line
    expect(estimateLines('a'.repeat(40), 50, 500)).toBe(3);
    expect(estimateLines('a\nb', 50, 500)).toBe(2);
  });
});

describe('computeFrameLayout', () => {
  it('fits the image (contain) inside the padded area without text', () => {
    const l = computeFrameLayout({
      width: 1000,
      height: 1000,
      settings: base,
      image: { width: 2000, height: 1000 },
    });
    expect(l.content).toEqual({ x: 100, y: 100, width: 800, height: 800 });
    expect(l.image).toEqual({ x: 100, y: 300, width: 800, height: 400 });
    expect(l.title).toBeNull();
    expect(l.handle).toBeNull();
  });

  it('puts the title above and the subtitle below the image', () => {
    const l = computeFrameLayout({
      width: 1080,
      height: 1350,
      settings: { ...base, title: 'Hello', subtitle: 'World' },
      image: { width: 1000, height: 1000 },
    });
    expect(l.title).not.toBeNull();
    expect(l.subtitle).not.toBeNull();
    const img = l.image!;
    expect(l.title!.y + l.title!.height).toBeLessThanOrEqual(img.y);
    expect(l.subtitle!.y).toBeGreaterThanOrEqual(img.y + img.height);
    expect(l.subtitle!.y + l.subtitle!.height).toBeLessThanOrEqual(1350);
    expect(img.x).toBeGreaterThanOrEqual(l.imageArea.x);
    expect(img.width).toBeLessThanOrEqual(l.imageArea.width + 1e-6);
  });

  it('reserves a row for the handle in a top or bottom corner', () => {
    const top = computeFrameLayout({
      width: 1080,
      height: 1080,
      settings: { ...base, showHandle: true, handleCorner: 'tl' },
      image: { width: 1, height: 1 },
    });
    expect(top.handle!.align).toBe('left');
    expect(top.handle!.y + top.handle!.height).toBeLessThanOrEqual(top.imageArea.y);
    const bottom = computeFrameLayout({
      width: 1080,
      height: 1080,
      settings: { ...base, showHandle: true, handleCorner: 'br' },
      image: { width: 1, height: 1 },
    });
    expect(bottom.handle!.align).toBe('right');
    expect(bottom.handle!.y).toBeGreaterThanOrEqual(bottom.imageArea.y + bottom.imageArea.height);
  });

  it('keeps a minimum image area with very long text', () => {
    const l = computeFrameLayout({
      width: 1000,
      height: 600,
      settings: { ...base, title: 'x'.repeat(2000) },
      image: { width: 10, height: 10 },
    });
    expect(l.imageArea.height).toBeGreaterThanOrEqual(600 * 0.2 - 1e-6);
  });

  it('clamps padding and handles no image', () => {
    const l = computeFrameLayout({
      width: 1000,
      height: 1000,
      settings: { ...base, padding: 80 },
      image: null,
    });
    expect(l.content.x).toBe(250);
    expect(l.image).toBeNull();
  });
});

describe('frame helpers', () => {
  it('scales the shadow with the artboard', () => {
    expect(frameShadow(1, 1080, true)).toMatchObject({ enabled: true, blur: 80, offsetY: 32 });
    expect(frameShadow(0, 540, false).blur).toBe(8);
  });
  it('builds backgrounds', () => {
    expect(frameBackground({ ...DEFAULT_FRAME, background: 'solid', color: '#000' }, null, 1080)).toEqual({
      type: 'solid',
      color: '#000',
    });
    expect(frameBackground({ ...DEFAULT_FRAME, background: 'gradient' }, null, 1080).type).toBe('linear');
    expect(frameBackground({ ...DEFAULT_FRAME, background: 'blur' }, 'a1', 1080).type).toBe('image-blur');
    // blur without image falls back to solid
    expect(frameBackground({ ...DEFAULT_FRAME, background: 'blur' }, null, 1080).type).toBe('solid');
  });
});

function docWithImages(): { doc: PostDocument; ab: string; small: string; big: string } {
  let doc = createDocument({ formatId: 'ig-square' });
  const ab = doc.artboards[0]!.id;
  const small = createImageLayer(ab, 'a1', { x: 0, y: 0, width: 100, height: 100 });
  const big = createImageLayer(ab, 'a2', { x: 0, y: 0, width: 800, height: 600 });
  doc = produce(doc, (d) => {
    d.assets.a2 = { id: 'a2', name: 'b', mime: 'image/png', width: 1600, height: 900, bytes: 1 };
    addLayer(d, small);
    addLayer(d, big);
  });
  return { doc, ab, small: small.id, big: big.id };
}

describe('findMainImage', () => {
  it('prefers the selection, then the largest image', () => {
    const { doc, ab, small, big } = docWithImages();
    expect(findMainImage(doc, ab)!.id).toBe(big);
    expect(findMainImage(doc, ab, [small])!.id).toBe(small);
  });
});

describe('applyFrame', () => {
  const texts = (doc: PostDocument) =>
    Object.values(doc.layers).filter((l): l is TextLayer => l.type === 'text');

  it('is idempotent: re-applying updates layers by role instead of duplicating', () => {
    const { doc, ab, big } = docWithImages();
    const s = { ...DEFAULT_FRAME, title: 'Title', subtitle: 'Sub', showHandle: true };
    const once = produce(doc, (d) => {
      applyFrame(d, ab, s, { handle: '@adevblogi' });
    });
    expect(
      texts(once)
        .map((t) => t.role)
        .sort(),
    ).toEqual([FRAME_ROLES.handle, FRAME_ROLES.subtitle, FRAME_ROLES.title].sort());
    expect(once.layers[big]!.role).toBe(FRAME_ROLES.image);
    const img = once.layers[big]!;
    // 16:9 asset fitted by contain: aspect kept
    expect(img.transform.width / img.transform.height).toBeCloseTo(16 / 9, 3);
    expect(hasFrame(once, ab)).toBe(true);

    const twice = produce(once, (d) => {
      applyFrame(d, ab, { ...s, title: 'New', subtitle: '' }, { handle: '@adevblogi' });
    });
    const t2 = texts(twice);
    expect(t2).toHaveLength(2);
    expect(t2.find((t) => t.role === FRAME_ROLES.title)!.text).toBe('New');
    expect(twice.artboards[0]!.background).toEqual({ type: 'solid', color: DEFAULT_FRAME.color });
  });

  it('removes frame layers', () => {
    const { doc, ab, big } = docWithImages();
    const framed = produce(doc, (d) => {
      applyFrame(d, ab, { ...DEFAULT_FRAME, title: 'T' }, { handle: '@x' });
    });
    const cleared = produce(framed, (d) => removeFrame(d, ab));
    expect(texts(cleared)).toHaveLength(0);
    expect(cleared.layers[big]!.role).toBeUndefined();
    expect(hasFrame(cleared, ab)).toBe(false);
  });
});
