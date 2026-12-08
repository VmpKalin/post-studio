import { describe, expect, it } from 'vitest';
import { base64Bytes, downscaleSize, MAX_SEND_EDGE, renderScaleFor } from './image';

describe('downscaleSize', () => {
  it('limits the long edge to 1568 px and keeps the aspect ratio', () => {
    expect(MAX_SEND_EDGE).toBe(1568);
    expect(downscaleSize(4000, 3000)).toEqual({ width: 1568, height: 1176 });
    expect(downscaleSize(3000, 4000)).toEqual({ width: 1176, height: 1568 });
    expect(downscaleSize(6000, 1000)).toEqual({ width: 1568, height: 261 });
  });

  it('never upscales small images', () => {
    expect(downscaleSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(downscaleSize(1568, 1568)).toEqual({ width: 1568, height: 1568 });
  });

  it('handles odd sizes and custom limits', () => {
    expect(downscaleSize(0, 0)).toEqual({ width: 1, height: 1 });
    expect(downscaleSize(2048, 1, 1024)).toEqual({ width: 1024, height: 1 });
    expect(downscaleSize(1080.6, 1350.2, 1000)).toEqual({ width: 801, height: 1000 });
  });
});

describe('renderScaleFor', () => {
  it('scales artboards down to the send limit, never up', () => {
    expect(renderScaleFor(1080, 1350)).toBe(1);
    expect(renderScaleFor(3136, 1000)).toBe(0.5);
  });
});

describe('base64Bytes', () => {
  it('computes decoded size', () => {
    expect(base64Bytes(btoa('abc'))).toBe(3);
    expect(base64Bytes(btoa('abcd'))).toBe(4);
    expect(base64Bytes(btoa('abcde'))).toBe(5);
  });
});
