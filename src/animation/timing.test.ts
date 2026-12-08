import { describe, expect, it } from 'vitest';
import {
  clampFps,
  estimateBytes,
  fitArtboard,
  formatSize,
  formatTime,
  frameCount,
  frameTime,
  gifDelays,
  outputSize,
  videoBitrate,
} from './timing';

describe('frame timing', () => {
  it('counts frames sampled at i / fps before the end', () => {
    expect(frameCount(3000, 30)).toBe(90);
    expect(frameCount(1000, 24)).toBe(24);
    expect(frameCount(1010, 30)).toBe(31);
    expect(frameCount(0, 30)).toBe(1);
    expect(frameTime(0, 30)).toBe(0);
    expect(frameTime(15, 30)).toBe(500);
    expect(frameTime(frameCount(3000, 30) - 1, 30)).toBeLessThan(3000);
  });

  it('GIF delays are centisecond-exact in total', () => {
    const d = gifDelays(15, 15);
    expect(d.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(d.every((x) => x === 60 || x === 70)).toBe(true);
    expect(gifDelays(10, 10)).toEqual(Array(10).fill(100));
  });

  it('clamps fps per format', () => {
    expect(clampFps(60, 'gif')).toBe(15);
    expect(clampFps(120, 'mp4')).toBe(60);
    expect(clampFps(Number.NaN, 'mp4')).toBe(30);
  });
});

describe('output size and fit', () => {
  it('uses presets, the artboard size, even dimensions and caps', () => {
    expect(outputSize('reels', { width: 1080, height: 1350 }, 'mp4')).toEqual({ width: 1080, height: 1920 });
    expect(outputSize('current', { width: 1081, height: 1351 }, 'mp4')).toEqual({
      width: 1082,
      height: 1352,
    });
    expect(outputSize('current', { width: 8000, height: 4000 }, 'webm')).toEqual({
      width: 3840,
      height: 1920,
    });
    expect(outputSize('reels', { width: 1, height: 1 }, 'gif')).toEqual({ width: 360, height: 640 });
  });

  it('contain letterboxes, cover crops', () => {
    expect(fitArtboard({ width: 1080, height: 1080 }, { width: 1080, height: 1920 }, 'contain')).toEqual({
      scale: 1,
      x: 0,
      y: 420,
    });
    const c = fitArtboard({ width: 1080, height: 1080 }, { width: 1080, height: 1920 }, 'cover');
    expect(c.scale).toBeCloseTo(1920 / 1080);
    expect(c.x).toBeCloseTo((1080 - 1920) / 2);
  });
});

describe('size estimate', () => {
  it('video size follows bitrate * duration', () => {
    const v = videoBitrate(1080, 1920, 30, 'mp4');
    expect(v).toBeGreaterThan(4_000_000);
    expect(v).toBeLessThan(10_000_000);
    const bytes = estimateBytes({
      format: 'mp4',
      width: 1080,
      height: 1920,
      fps: 30,
      durationMs: 10_000,
      audio: false,
    });
    expect(bytes).toBeCloseTo((v * 10 * 1.02) / 8, -3);
    const withAudio = estimateBytes({
      format: 'mp4',
      width: 1080,
      height: 1920,
      fps: 30,
      durationMs: 10_000,
      audio: true,
    });
    expect(withAudio - bytes).toBeCloseTo((128_000 * 10 * 1.02) / 8, -3);
    expect(
      estimateBytes({ format: 'webm', width: 1080, height: 1920, fps: 30, durationMs: 10_000, audio: false }),
    ).toBeLessThan(bytes);
  });

  it('GIF size grows with frames and pixels', () => {
    const a = estimateBytes({
      format: 'gif',
      width: 320,
      height: 320,
      fps: 10,
      durationMs: 2000,
      audio: false,
    });
    const b = estimateBytes({
      format: 'gif',
      width: 640,
      height: 640,
      fps: 10,
      durationMs: 2000,
      audio: false,
    });
    const c = estimateBytes({
      format: 'gif',
      width: 320,
      height: 320,
      fps: 15,
      durationMs: 2000,
      audio: false,
    });
    expect(b).toBeGreaterThan(a * 3.5);
    expect(c).toBeGreaterThan(a);
  });

  it('formats sizes and times', () => {
    expect(formatSize(512 * 1024, { kb: 'KB', mb: 'MB' }, false)).toBe('512 KB');
    expect(formatSize(1.25 * 1024 * 1024, { kb: 'КБ', mb: 'МБ' }, true)).toBe('1,3 МБ');
    expect(formatSize(25 * 1024 * 1024, { kb: 'KB', mb: 'MB' }, false)).toBe('25 MB');
    expect(formatTime(3500)).toBe('0:03.5');
    expect(formatTime(65_000, true)).toBe('1:05,0');
  });
});
