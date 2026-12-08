/** Pure video math: output presets, frame timing, fitting, bitrates and file size estimates. Unit tested. */

export type VideoFormat = 'mp4' | 'webm' | 'gif';

export type SizePresetId = 'reels' | 'linkedinSquare' | 'linkedinWide' | 'current';

export interface SizePreset {
  id: SizePresetId;
  /** i18n key under animation.export.sizes. */
  labelKey: string;
  width: number;
  height: number;
  fps?: number;
}

export const SIZE_PRESETS: SizePreset[] = [
  { id: 'reels', labelKey: 'animation.export.sizes.reels', width: 1080, height: 1920, fps: 30 },
  { id: 'linkedinSquare', labelKey: 'animation.export.sizes.linkedinSquare', width: 1080, height: 1080 },
  { id: 'linkedinWide', labelKey: 'animation.export.sizes.linkedinWide', width: 1920, height: 1080 },
  { id: 'current', labelKey: 'animation.export.sizes.current', width: 0, height: 0 },
];

/** Longest side of a video (H.264 level limits and memory). */
export const MAX_VIDEO_SIDE = 3840;
/** GIF caps: size, frame rate and length grow files very quickly. */
export const GIF_MAX_SIDE = 640;
export const GIF_MAX_FPS = 15;
export const GIF_MAX_MS = 15_000;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Output pixel size for a preset (current = artboard size, clamped, even for H.264). */
export function outputSize(
  preset: SizePresetId,
  artboard: { width: number; height: number },
  format: VideoFormat,
): { width: number; height: number } {
  const p = SIZE_PRESETS.find((s) => s.id === preset);
  let w = p && p.width ? p.width : artboard.width;
  let h = p && p.height ? p.height : artboard.height;
  const max = format === 'gif' ? GIF_MAX_SIDE : MAX_VIDEO_SIDE;
  const k = Math.min(1, max / Math.max(w, h));
  w *= k;
  h *= k;
  return format === 'gif'
    ? { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }
    : { width: even(w), height: even(h) };
}

export function clampFps(fps: number, format: VideoFormat): number {
  const f = Math.round(Number.isFinite(fps) ? fps : 30);
  return Math.max(1, Math.min(format === 'gif' ? GIF_MAX_FPS : 60, f));
}

/** Number of frames for a duration: frames are sampled at i / fps, the last one before the end. */
export function frameCount(durationMs: number, fps: number): number {
  return Math.max(1, Math.ceil((Math.max(0, durationMs) * fps) / 1000 - 1e-9));
}

/** Timeline time (ms) of frame i. */
export function frameTime(i: number, fps: number): number {
  return (i * 1000) / fps;
}

/**
 * GIF frame delays are in 1/100 s. Accumulate rounding so the total length stays exact
 * (e.g. 15 fps -> 70, 60, 70, 70, 60, ... ms).
 */
export function gifDelays(frames: number, fps: number): number[] {
  const out: number[] = [];
  let prevCs = 0;
  for (let i = 1; i <= frames; i++) {
    const cs = Math.round((i * 100) / fps);
    out.push((cs - prevCs) * 10);
    prevCs = cs;
  }
  return out;
}

export interface FitBox {
  x: number;
  y: number;
  /** Uniform scale from artboard px to output px. */
  scale: number;
}

/** Place an artboard into an output frame: contain (letterbox) or cover (crop). */
export function fitArtboard(
  ab: { width: number; height: number },
  out: { width: number; height: number },
  mode: 'contain' | 'cover',
): FitBox {
  const sx = out.width / ab.width;
  const sy = out.height / ab.height;
  const scale = mode === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  return { scale, x: (out.width - ab.width * scale) / 2, y: (out.height - ab.height * scale) / 2 };
}

/** Video bitrate (bits/s) for a frame size: ~0.1 bits per pixel per frame at 30 fps, kept in a sane range. */
export function videoBitrate(
  width: number,
  height: number,
  fps: number,
  format: Exclude<VideoFormat, 'gif'>,
): number {
  const bpp = format === 'webm' ? 0.08 : 0.1;
  const fpsFactor = Math.pow(Math.max(1, fps) / 30, 0.75) * 30;
  const raw = width * height * fpsFactor * bpp;
  return Math.round(Math.max(500_000, Math.min(25_000_000, raw)));
}

export const AUDIO_BITRATE = 128_000;

const GIF_BYTES_PER_PIXEL = 0.12;

/**
 * Estimated output bytes. Video: the target bitrate times the duration, an upper bound (the encoders run in
 * variable bitrate mode and mostly static graphics come out much smaller). GIF: per-frame estimate from
 * pixel count (flat graphics compress well, photos less so).
 */
export function estimateBytes(opts: {
  format: VideoFormat;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  audio: boolean;
}): number {
  const sec = Math.max(0, opts.durationMs) / 1000;
  if (opts.format === 'gif') {
    const frames = frameCount(opts.durationMs, opts.fps);
    // LZW on palettized frames: ~0.12 bytes per pixel for typical social graphics.
    return Math.round(frames * opts.width * opts.height * GIF_BYTES_PER_PIXEL + 800);
  }
  const v = videoBitrate(opts.width, opts.height, opts.fps, opts.format);
  const a = opts.audio ? AUDIO_BITRATE : 0;
  // Container overhead ~2 %.
  return Math.round(((v + a) * sec * 1.02) / 8);
}

/** "12,3 МБ" style size, localized decimal comma for Ukrainian. */
export function formatSize(bytes: number, units: { kb: string; mb: string }, decimalComma: boolean): string {
  const kb = bytes / 1024;
  const fmt = (n: number, d: number) => {
    const s = n.toFixed(d);
    return decimalComma ? s.replace('.', ',') : s;
  };
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} ${units.kb}`;
  const mb = kb / 1024;
  return `${fmt(mb, mb < 10 ? 1 : 0)} ${units.mb}`;
}

/** "0:03.5" style time for the timeline. */
export function formatTime(ms: number, decimalComma = false): string {
  const total = Math.max(0, ms) / 1000;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  const str = s.toFixed(1).padStart(4, '0');
  return `${m}:${decimalComma ? str.replace('.', ',') : str}`;
}
