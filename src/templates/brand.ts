/**
 * Brand kit model: what the user saves once (handle, logo, fonts, palette, frame style) and the
 * resolved theme every template uses. Pure and light: the brand kit doc initializer imports it at startup.
 */
import { FONT_FAMILIES } from '@/core/fonts';
import type { AssetMeta } from '@/core/types';
import { contrastRatio, parseColor, readableOn, relativeLuminance, rgbToHex, type RGB } from '@/smart/color';

export type FrameStyleId = 'light' | 'dark' | 'gradient' | 'blur';
export const FRAME_STYLE_IDS: FrameStyleId[] = ['light', 'dark', 'gradient', 'blur'];

/** Logo metadata; the image itself is a Blob kept in IndexedDB on this device. */
export interface BrandLogo {
  name: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  /** Changes whenever a new logo is chosen (cache key for the asset in projects). */
  stamp: number;
}

export interface BrandKit {
  version: 1;
  /** True once the user saved a kit: only then new posts get the brand background and handle. */
  enabled: boolean;
  handle: string;
  fonts: { title: string; body: string; code: string };
  /** 3..6 colors: background, text, accent, then optional accent 2, surface, extra. */
  palette: string[];
  frameStyle: FrameStyleId;
  logo: BrandLogo | null;
}

export const PALETTE_MIN = 3;
export const PALETTE_MAX = 6;

export const DEFAULT_BRAND_KIT: BrandKit = {
  version: 1,
  enabled: false,
  handle: '',
  fonts: { title: 'manrope', body: 'inter', code: 'jetbrains-mono' },
  palette: ['#f6f5f1', '#15171c', '#2f6df6', '#f59e0b', '#ffffff'],
  frameStyle: 'light',
  logo: null,
};

const HEX = /^#[0-9a-f]{6}$/i;

function normHex(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  const rgb = parseColor(c);
  return rgb ? rgbToHex(rgb) : null;
}

function fontId(v: unknown, fallback: string): string {
  return typeof v === 'string' && FONT_FAMILIES.some((f) => f.id === v) ? v : fallback;
}

/** Repair anything loaded from storage into a valid kit (unknown fonts, bad colors, wrong lengths). */
export function sanitizeBrandKit(raw: unknown): BrandKit {
  const d = DEFAULT_BRAND_KIT;
  if (!raw || typeof raw !== 'object') return structuredCloneKit(d);
  const r = raw as Partial<BrandKit>;
  const palette = (Array.isArray(r.palette) ? r.palette : [])
    .map(normHex)
    .filter((c): c is string => !!c && HEX.test(c))
    .slice(0, PALETTE_MAX);
  while (palette.length < PALETTE_MIN) palette.push(d.palette[palette.length]!);
  const logo =
    r.logo && typeof r.logo === 'object' && r.logo.width > 0 && r.logo.height > 0
      ? {
          name: String(r.logo.name ?? 'logo'),
          mime: String(r.logo.mime ?? 'image/png'),
          width: Number(r.logo.width),
          height: Number(r.logo.height),
          bytes: Number(r.logo.bytes) || 0,
          stamp: Number(r.logo.stamp) || 0,
        }
      : null;
  return {
    version: 1,
    enabled: r.enabled === true,
    handle: typeof r.handle === 'string' ? r.handle.trim().slice(0, 80) : '',
    fonts: {
      title: fontId(r.fonts?.title, d.fonts.title),
      body: fontId(r.fonts?.body, d.fonts.body),
      code: fontId(r.fonts?.code, d.fonts.code),
    },
    palette,
    frameStyle: FRAME_STYLE_IDS.includes(r.frameStyle as FrameStyleId)
      ? (r.frameStyle as FrameStyleId)
      : 'light',
    logo,
  };
}

function structuredCloneKit(k: BrandKit): BrandKit {
  return { ...k, fonts: { ...k.fonts }, palette: [...k.palette], logo: k.logo ? { ...k.logo } : null };
}

/* ---------- Resolved theme ---------- */

/** Colors and fonts a template draws with. All colors are #rrggbb. */
export interface BrandTheme {
  handle: string;
  fonts: { title: string; body: string; code: string };
  /** Artboard background. */
  bg: string;
  /** Cards and panels on the background. */
  surface: string;
  /** Main text on bg (readable). */
  text: string;
  /** Secondary text on bg. */
  muted: string;
  accent: string;
  accent2: string;
  /** Text drawn on the accent color. */
  onAccent: string;
  /** Text drawn on the surface color. */
  onSurface: string;
  /** Background is dark. */
  dark: boolean;
  frameStyle: FrameStyleId;
  /** Logo asset already registered in the target document's runtime, or null. */
  logo: AssetMeta | null;
}

const rgb = (c: string): RGB => parseColor(c) ?? [0, 0, 0];

export function mixColors(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

export function isDark(c: string): boolean {
  return relativeLuminance(rgb(c)) < 0.2;
}

/** `fg` if it reads on `bg` (contrast >= min), else black or white. */
export function readable(fg: string, bg: string, min = 3): string {
  return contrastRatio(rgb(fg), rgb(bg)) >= min ? fg : readableOn(rgb(bg));
}

export function resolveBrandTheme(
  kit: BrandKit,
  opts: { logo?: AssetMeta | null; handle?: string } = {},
): BrandTheme {
  const p = kit.palette;
  const bg = p[0] ?? '#ffffff';
  const text = readable(p[1] ?? '#111111', bg, 4.5);
  const accent = p[2] ?? '#2f6df6';
  const accent2 = p[3] ?? mixColors(accent, text, 0.35);
  const surface = p[4] ?? (isDark(bg) ? mixColors(bg, '#ffffff', 0.08) : mixColors(bg, '#ffffff', 0.7));
  return {
    handle: (kit.handle || opts.handle || '').trim(),
    fonts: { ...kit.fonts },
    bg,
    surface,
    text,
    muted: mixColors(text, bg, 0.38),
    accent,
    accent2,
    onAccent: readable(text, accent, 4.5) === text ? text : readableOn(rgb(accent)),
    onSurface: readable(text, surface, 4.5),
    dark: isDark(bg),
    frameStyle: kit.frameStyle,
    logo: opts.logo ?? null,
  };
}
