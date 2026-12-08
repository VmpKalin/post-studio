/**
 * Post frame: settings, presets and pure layout math.
 * The frame puts the main image on a background with padding, a title above, a subtitle below
 * and the author handle in a corner.
 */
import { fitContain } from '@/core/doc';
import type { Fill, Id, ImageLayer, PostDocument, Rect, Shadow } from '@/core/types';

export type HandleCorner = 'tl' | 'tr' | 'bl' | 'br';
export type FrameBackgroundKind = 'solid' | 'gradient' | 'blur';

export interface FrameSettings {
  background: FrameBackgroundKind;
  color: string;
  gradientFrom: string;
  gradientTo: string;
  gradientAngle: number;
  /** Blur radius for the blurred copy background, artboard px at 1080 wide. */
  blur: number;
  /** Darken the blurred copy, 0..1. */
  dim: number;
  /** Padding in percent of the shorter artboard side (0..25). */
  padding: number;
  /** Corner radius in percent of the shorter artboard side (0..10). */
  radius: number;
  shadow: boolean;
  /** 0..1 */
  shadowStrength: number;
  title: string;
  subtitle: string;
  showHandle: boolean;
  handleCorner: HandleCorner;
  fontFamily: string;
  textColor: string;
  align: 'left' | 'center';
}

export const DEFAULT_FRAME: FrameSettings = {
  background: 'solid',
  color: '#f4f5f7',
  gradientFrom: '#1e3a8a',
  gradientTo: '#7c3aed',
  gradientAngle: 135,
  blur: 60,
  dim: 0.2,
  padding: 8,
  radius: 2.5,
  shadow: true,
  shadowStrength: 0.5,
  title: '',
  subtitle: '',
  showHandle: true,
  handleCorner: 'br',
  fontFamily: 'manrope',
  textColor: '#15171c',
  align: 'left',
};

export interface FramePreset {
  id: string;
  labelKey: string;
  patch: Partial<FrameSettings>;
}

export const FRAME_PRESETS: FramePreset[] = [
  {
    id: 'light',
    labelKey: 'frame.presets.light',
    patch: { background: 'solid', color: '#f4f5f7', textColor: '#15171c', shadow: true, shadowStrength: 0.4 },
  },
  {
    id: 'dark',
    labelKey: 'frame.presets.dark',
    patch: { background: 'solid', color: '#14161b', textColor: '#f2f4f8', shadow: true, shadowStrength: 0.7 },
  },
  {
    id: 'gradient',
    labelKey: 'frame.presets.gradient',
    patch: {
      background: 'gradient',
      gradientFrom: '#1e3a8a',
      gradientTo: '#7c3aed',
      gradientAngle: 135,
      textColor: '#ffffff',
      shadow: true,
      shadowStrength: 0.6,
    },
  },
  {
    id: 'blur',
    labelKey: 'frame.presets.blur',
    patch: {
      background: 'blur',
      blur: 60,
      dim: 0.25,
      textColor: '#ffffff',
      shadow: true,
      shadowStrength: 0.6,
    },
  },
];

/* ---------- Text sizing ---------- */

export const TITLE_SCALE = 0.056;
export const SUBTITLE_SCALE = 0.034;
export const HANDLE_SCALE = 0.026;
export const TITLE_LINE_HEIGHT = 1.15;
export const BODY_LINE_HEIGHT = 1.3;

/** Rough line count for wrapped text: average glyph width ~ 0.56 em. Good enough for layout boxes. */
export function estimateLines(text: string, fontSize: number, boxWidth: number, charWidth = 0.56): number {
  if (!text.trim()) return 0;
  const perLine = Math.max(1, Math.floor(boxWidth / (fontSize * charWidth)));
  return text.split('\n').reduce((n, para) => n + Math.max(1, Math.ceil(para.length / perLine)), 0);
}

export interface FrameLayoutInput {
  width: number;
  height: number;
  settings: Pick<FrameSettings, 'padding' | 'title' | 'subtitle' | 'showHandle' | 'handleCorner'>;
  /** Visible source size of the main image (after crop), or null when there is no image. */
  image: { width: number; height: number } | null;
}

export interface FrameLayout {
  /** Padded content area. */
  content: Rect;
  /** Area left for the image after text rows. */
  imageArea: Rect;
  /** Image box (contain fit inside imageArea), or null without image. */
  image: Rect | null;
  title: (Rect & { fontSize: number }) | null;
  subtitle: (Rect & { fontSize: number }) | null;
  handle: (Rect & { fontSize: number; align: 'left' | 'right' }) | null;
  /** Corner radius / shadow scale reference: the shorter side. */
  unit: number;
}

/** Pure layout: where the image and the text blocks go. */
export function computeFrameLayout(input: FrameLayoutInput): FrameLayout {
  const { width: W, height: H, settings: s } = input;
  const unit = Math.min(W, H);
  const pad = Math.round((Math.max(0, Math.min(25, s.padding)) / 100) * unit);
  // Text rows never touch the edge, even with zero padding.
  const textPad = Math.max(pad, Math.round(unit * 0.04));
  const gap = Math.round(unit * 0.03);
  const content: Rect = { x: pad, y: pad, width: W - pad * 2, height: H - pad * 2 };
  const textW = W - textPad * 2;

  let top = pad;
  let bottom = H - pad;

  let handle: FrameLayout['handle'] = null;
  if (s.showHandle) {
    const fs = Math.round(unit * HANDLE_SCALE);
    const h = Math.round(fs * BODY_LINE_HEIGHT);
    const isTop = s.handleCorner === 'tl' || s.handleCorner === 'tr';
    const align = s.handleCorner === 'tl' || s.handleCorner === 'bl' ? 'left' : 'right';
    if (isTop) {
      const y = Math.max(top, textPad * 0.6);
      handle = { x: textPad, y, width: textW, height: h, fontSize: fs, align };
      top = y + h + gap * 0.6;
    } else {
      const y = Math.min(bottom, H - textPad * 0.6) - h;
      handle = { x: textPad, y, width: textW, height: h, fontSize: fs, align };
      bottom = y - gap * 0.6;
    }
  }

  let title: FrameLayout['title'] = null;
  if (s.title.trim()) {
    const fs = Math.round(unit * TITLE_SCALE);
    const lines = estimateLines(s.title, fs, textW);
    const h = Math.round(lines * fs * TITLE_LINE_HEIGHT);
    const y = Math.max(top, textPad);
    title = { x: textPad, y, width: textW, height: h, fontSize: fs };
    top = y + h + gap;
  }

  let subtitle: FrameLayout['subtitle'] = null;
  if (s.subtitle.trim()) {
    const fs = Math.round(unit * SUBTITLE_SCALE);
    const lines = estimateLines(s.subtitle, fs, textW);
    const h = Math.round(lines * fs * BODY_LINE_HEIGHT);
    const y = Math.min(bottom, H - textPad) - h;
    subtitle = { x: textPad, y, width: textW, height: h, fontSize: fs };
    bottom = y - gap;
  }

  // Keep a usable image area even with a lot of text.
  const minH = unit * 0.2;
  if (bottom - top < minH) {
    const mid = (top + bottom) / 2;
    top = mid - minH / 2;
    bottom = mid + minH / 2;
  }
  const imageArea: Rect = { x: pad, y: top, width: W - pad * 2, height: bottom - top };
  const image =
    input.image && input.image.width > 0 && input.image.height > 0
      ? fitContain(input.image.width, input.image.height, imageArea)
      : null;
  return { content, imageArea, image, title, subtitle, handle, unit };
}

/* ---------- Derived values ---------- */

export function frameShadow(strength: number, unit: number, enabled: boolean): Shadow {
  const s = Math.max(0, Math.min(1, strength));
  const k = unit / 1080;
  return {
    enabled,
    color: `rgba(0,0,0,${Math.round((0.12 + 0.38 * s) * 100) / 100})`,
    blur: Math.round((16 + 64 * s) * k),
    offsetX: 0,
    offsetY: Math.round((6 + 26 * s) * k),
  };
}

export function frameBackground(s: FrameSettings, imageAssetId: Id | null, unit: number): Fill {
  if (s.background === 'gradient') {
    return {
      type: 'linear',
      angle: s.gradientAngle,
      stops: [
        { offset: 0, color: s.gradientFrom },
        { offset: 1, color: s.gradientTo },
      ],
    };
  }
  if (s.background === 'blur' && imageAssetId) {
    return {
      type: 'image-blur',
      assetId: imageAssetId,
      blur: Math.round(s.blur * (unit / 1080)),
      dim: s.dim,
    };
  }
  return { type: 'solid', color: s.color };
}

/**
 * The main image of an artboard: a selected image layer on it, else the previous frame image,
 * else the largest visible image layer.
 */
export function findMainImage(doc: PostDocument, artboardId: Id, selection: Id[] = []): ImageLayer | null {
  const images = Object.values(doc.layers).filter(
    (l): l is ImageLayer => l.type === 'image' && l.artboardId === artboardId,
  );
  if (!images.length) return null;
  const selected = images.find((l) => selection.includes(l.id));
  if (selected) return selected;
  const framed = images.find((l) => l.role === FRAME_ROLES.image);
  if (framed) return framed;
  const area = (l: ImageLayer) => l.transform.width * l.transform.height;
  return [...images].sort((a, b) => Number(b.visible) - Number(a.visible) || area(b) - area(a))[0]!;
}

export const FRAME_ROLES = {
  image: 'frame-image',
  title: 'frame-title',
  subtitle: 'frame-subtitle',
  handle: 'frame-handle',
} as const;

/** Visible source size of an image layer (asset size times crop), falling back to its box. */
export function imageSourceSize(doc: PostDocument, l: ImageLayer): { width: number; height: number } {
  const a = doc.assets[l.assetId];
  if (a && a.width > 0 && a.height > 0)
    return { width: a.width * l.crop.width, height: a.height * l.crop.height };
  return { width: l.transform.width, height: l.transform.height };
}
