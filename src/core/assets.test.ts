import { describe, expect, it } from 'vitest';
import { extensionForMime, looksLikeImageFile, sniffImageType } from './assets';

const bytes = (...parts: (number[] | string)[]) => {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === 'string') for (const ch of p) out.push(ch.charCodeAt(0));
    else out.push(...p);
  }
  while (out.length < 32) out.push(0);
  return new Uint8Array(out);
};

describe('sniffImageType', () => {
  it('detects common formats', () => {
    expect(sniffImageType(bytes([0xff, 0xd8, 0xff, 0xe1]))).toBe('image/jpeg');
    expect(sniffImageType(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffImageType(bytes('GIF89a'))).toBe('image/gif');
    expect(sniffImageType(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('image/webp');
  });

  it('detects ISO-BMFF images (AVIF, HEIC)', () => {
    expect(sniffImageType(bytes([0, 0, 0, 0x1c], 'ftypavif'))).toBe('image/avif');
    expect(sniffImageType(bytes([0, 0, 0, 0x18], 'ftypheic'))).toBe('image/heic');
    expect(sniffImageType(bytes([0, 0, 0, 0x20], 'ftypmif1', [0, 0, 0, 0], 'mif1avif'))).toBe('image/avif');
    expect(sniffImageType(bytes([0, 0, 0, 0x20], 'ftypmif1', [0, 0, 0, 0], 'mif1heic'))).toBe('image/heif');
  });

  it('returns null for non-images', () => {
    expect(sniffImageType(bytes('%PDF-1.7'))).toBeNull();
    expect(sniffImageType(bytes('<svg xmlns'))).toBeNull();
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe('looksLikeImageFile', () => {
  it('accepts image types and image extensions, rejects SVG and others', () => {
    expect(looksLikeImageFile({ name: 'a.jpg', type: 'image/jpeg' })).toBe(true);
    expect(looksLikeImageFile({ name: 'IMG_0001.HEIC', type: '' })).toBe(true);
    expect(looksLikeImageFile({ name: 'logo.svg', type: 'image/svg+xml' })).toBe(false);
    expect(looksLikeImageFile({ name: 'doc.pdf', type: 'application/pdf' })).toBe(false);
  });
});

describe('extensionForMime', () => {
  it('maps MIME types to extensions', () => {
    expect(extensionForMime('image/jpeg')).toBe('jpg');
    expect(extensionForMime('image/heic')).toBe('heic');
    expect(extensionForMime('application/octet-stream')).toBe('bin');
  });
});
