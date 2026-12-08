import type { Rect } from './types';

export interface SafeZone {
  /** i18n key describing the zone. */
  labelKey: string;
  rect: Rect;
}

export interface FormatPreset {
  id: string;
  /** i18n key under "formats.*". */
  labelKey: string;
  platform: 'instagram' | 'linkedin' | 'youtube' | 'telegram' | 'threads' | 'custom';
  width: number;
  height: number;
  /** Areas covered by platform UI (Stories / Reels). Shown as overlays, not exported. */
  unsafe?: SafeZone[];
}

const storyUnsafe = (w: number, h: number): SafeZone[] => [
  { labelKey: 'safeZones.top', rect: { x: 0, y: 0, width: w, height: Math.round(h * 0.13) } },
  {
    labelKey: 'safeZones.bottom',
    rect: { x: 0, y: Math.round(h * 0.8), width: w, height: Math.round(h * 0.2) },
  },
  {
    labelKey: 'safeZones.side',
    rect: {
      x: Math.round(w * 0.86),
      y: Math.round(h * 0.4),
      width: Math.round(w * 0.14),
      height: Math.round(h * 0.4),
    },
  },
];

export const FORMAT_PRESETS: FormatPreset[] = [
  { id: 'ig-square', labelKey: 'formats.igSquare', platform: 'instagram', width: 1080, height: 1080 },
  { id: 'ig-portrait', labelKey: 'formats.igPortrait', platform: 'instagram', width: 1080, height: 1350 },
  {
    id: 'ig-story',
    labelKey: 'formats.igStory',
    platform: 'instagram',
    width: 1080,
    height: 1920,
    unsafe: storyUnsafe(1080, 1920),
  },
  { id: 'li-landscape', labelKey: 'formats.liLandscape', platform: 'linkedin', width: 1200, height: 627 },
  { id: 'li-portrait', labelKey: 'formats.liPortrait', platform: 'linkedin', width: 1080, height: 1350 },
  { id: 'li-square', labelKey: 'formats.liSquare', platform: 'linkedin', width: 1200, height: 1200 },
  { id: 'yt-thumb', labelKey: 'formats.ytThumb', platform: 'youtube', width: 1280, height: 720 },
  { id: 'tg-post', labelKey: 'formats.tgPost', platform: 'telegram', width: 1280, height: 720 },
  { id: 'tg-square', labelKey: 'formats.tgSquare', platform: 'telegram', width: 1080, height: 1080 },
  {
    id: 'threads-portrait',
    labelKey: 'formats.threadsPortrait',
    platform: 'threads',
    width: 1080,
    height: 1350,
  },
  { id: 'threads-square', labelKey: 'formats.threadsSquare', platform: 'threads', width: 1080, height: 1080 },
];

export const DEFAULT_FORMAT_ID = 'ig-portrait';

export function getFormat(id: string): FormatPreset | undefined {
  return FORMAT_PRESETS.find((f) => f.id === id);
}

export interface AspectPreset {
  id: string;
  labelKey: string;
  /** width / height, or null for free. */
  ratio: number | null;
}

export const CROP_ASPECTS: AspectPreset[] = [
  { id: 'free', labelKey: 'crop.free', ratio: null },
  { id: 'original', labelKey: 'crop.original', ratio: null },
  { id: '1:1', labelKey: 'crop.square', ratio: 1 },
  { id: '4:5', labelKey: 'crop.r4x5', ratio: 4 / 5 },
  { id: '9:16', labelKey: 'crop.r9x16', ratio: 9 / 16 },
  { id: '16:9', labelKey: 'crop.r16x9', ratio: 16 / 9 },
  { id: '1.91:1', labelKey: 'crop.r191x1', ratio: 1.91 },
  { id: '3:2', labelKey: 'crop.r3x2', ratio: 3 / 2 },
];
