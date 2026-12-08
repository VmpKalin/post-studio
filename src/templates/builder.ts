/**
 * Small layer-building toolkit shared by the built-in templates: geometry per format, brand-aware text,
 * shapes, photo slots (image or placeholder), logo and handle. Everything it creates is a normal layer.
 */
import type { Draft } from 'immer';
import {
  coverCrop,
  createImageLayer,
  createShapeLayer,
  createStickerLayer,
  createTextLayer,
  fitContain,
  getArtboard,
} from '@/core/doc';
import { FONT_FAMILIES } from '@/core/fonts';
import { addLayer, removeLayers } from '@/core/ops';
import type {
  AssetMeta,
  Artboard,
  Fill,
  Id,
  ImageLayer,
  PostDocument,
  Rect,
  Shadow,
  ShapeLayer,
  Stroke,
  TemplateSlot,
  TextLayer,
  TextSpan,
} from '@/core/types';
import { t } from '@/i18n';
import { mixColors } from './brand';
import type { BuildContext, SlotSpec } from './types';

/** Roles of template layers. "Apply brand" restyles layers by role. */
export const ROLE = {
  title: 'tpl-title',
  body: 'tpl-body',
  muted: 'tpl-muted',
  accentText: 'tpl-accent-text',
  onAccent: 'tpl-on-accent',
  handle: 'tpl-handle',
  logo: 'tpl-logo',
  code: 'tpl-code',
  codeLines: 'tpl-code-lines',
  surface: 'tpl-surface',
  accent: 'tpl-accent',
  accent2: 'tpl-accent2',
  photo: 'tpl-photo',
  placeholder: 'tpl-placeholder',
} as const;

export type Orientation = 'square' | 'portrait' | 'tall' | 'landscape';

export interface Geometry {
  W: number;
  H: number;
  /** Shorter side. */
  unit: number;
  orient: Orientation;
  /** Outer padding. */
  pad: number;
  /** Content box: inside padding and, for 9:16, outside the platform UI zones. */
  safe: Rect;
}

export function geometry(ab: Pick<Artboard, 'width' | 'height'>): Geometry {
  const W = ab.width;
  const H = ab.height;
  const unit = Math.min(W, H);
  const ratio = W / H;
  const orient: Orientation =
    ratio > 1.15 ? 'landscape' : ratio < 0.66 ? 'tall' : ratio < 0.92 ? 'portrait' : 'square';
  const pad = Math.round(unit * 0.075);
  const top = orient === 'tall' ? Math.max(pad, Math.round(H * 0.14)) : pad;
  const bottom = orient === 'tall' ? Math.round(H * 0.21) : pad;
  return { W, H, unit, orient, pad, safe: { x: pad, y: top, width: W - pad * 2, height: H - top - bottom } };
}

/** Nearest available weight of a font family. */
export function fontWeight(fontId: string, wanted: number): number {
  const ws = FONT_FAMILIES.find((f) => f.id === fontId)?.weights ?? [400, 700];
  return ws.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best), ws[0]!);
}

export type FontRole = 'title' | 'body' | 'code';

export interface TextStyle {
  role: string;
  font: FontRole;
  size: number;
  weight?: number;
  color: string;
  align?: TextLayer['align'];
  vAlign?: TextLayer['verticalAlign'];
  lineHeight?: number;
  letterSpacing?: number;
  uppercase?: boolean;
  italic?: boolean;
  autoFit?: boolean;
  outline?: Stroke;
  shadow?: Shadow;
  pill?: TextLayer['pill'];
  spans?: TextSpan[];
  name?: string;
}

export interface ShapeStyle {
  role?: string;
  fill: Fill;
  radius?: number;
  stroke?: Stroke;
  shadow?: Shadow;
  opacity?: number;
  name?: string;
}

const NO_STROKE: Stroke = { enabled: false, color: '#000000', width: 2 };

export function softShadow(unit: number, strength = 0.5): Shadow {
  const k = unit / 1080;
  return {
    enabled: true,
    color: `rgba(0,0,0,${(0.12 + 0.3 * strength).toFixed(2)})`,
    blur: Math.round((20 + 50 * strength) * k),
    offsetX: 0,
    offsetY: Math.round((8 + 20 * strength) * k),
  };
}

/** Builds layers on one artboard of a draft. */
export class Builder {
  readonly d: Draft<PostDocument>;
  readonly ctx: BuildContext;
  readonly g: Geometry;
  artboardId: Id;
  private slotLabels = new Map<string, SlotSpec>();

  constructor(ctx: BuildContext, slots: SlotSpec[] = [], artboardId = ctx.artboardId) {
    this.ctx = ctx;
    this.d = ctx.d;
    this.artboardId = artboardId;
    const ab = getArtboard(this.d as PostDocument, artboardId);
    if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
    this.g = geometry(ab);
    for (const s of slots) this.slotLabels.set(s.key, s);
  }

  get theme() {
    return this.ctx.theme;
  }

  /** Remove every layer of the artboard (templates own the artboard they build on). */
  clear(): this {
    const ab = getArtboard(this.d as PostDocument, this.artboardId)!;
    removeLayers(this.d, [...ab.children]);
    return this;
  }

  background(fill: Fill): this {
    const ab = this.d.artboards.find((a) => a.id === this.artboardId)!;
    ab.background = fill as Draft<Fill>;
    return this;
  }

  private slot(key: string, kind: TemplateSlot['kind']): TemplateSlot {
    const spec = this.slotLabels.get(key);
    const label = spec?.label ?? (spec?.labelKey ? t(spec.labelKey) : undefined);
    return label ? { kind, key, label } : { kind, key };
  }

  /** Value of a text slot: filled text, else the default copy; null when an optional slot was emptied. */
  value(key: string, defaults: Record<string, string>): string | null {
    const given = this.ctx.content.text[key];
    const spec = this.slotLabels.get(key);
    if (given !== undefined && given.trim() === '') return spec?.optional ? null : (defaults[key] ?? '');
    return given ?? defaults[key] ?? '';
  }

  text(rect: Rect, text: string, style: TextStyle, slotKey?: string): Id {
    const th = this.theme;
    const fontFamily = th.fonts[style.font];
    const layer = createTextLayer(this.artboardId, rect, text, {
      fontFamily,
      fontSize: Math.max(8, Math.round(style.size)),
      fontWeight: fontWeight(fontFamily, style.weight ?? (style.font === 'title' ? 800 : 500)),
      italic: style.italic ?? false,
      color: style.color,
      align: style.align ?? 'left',
      verticalAlign: style.vAlign ?? 'top',
      lineHeight: style.lineHeight ?? (style.font === 'title' ? 1.1 : 1.35),
      letterSpacing: style.letterSpacing ?? 0,
      uppercase: style.uppercase ?? false,
      autoFit: style.autoFit ?? true,
      ...(style.outline ? { outline: style.outline } : {}),
      ...(style.shadow ? { shadow: style.shadow } : {}),
      ...(style.pill ? { pill: style.pill } : {}),
      ...(style.spans?.length ? { spans: style.spans } : {}),
    });
    layer.role = style.role;
    if (style.name) layer.name = style.name;
    if (slotKey) {
      layer.slot = this.slot(slotKey, 'text');
      if (layer.slot.label) layer.name = layer.slot.label;
    }
    addLayer(this.d, layer);
    return layer.id;
  }

  /** Text layer for a slot; returns null when the slot is optional and empty. */
  slotText(key: string, defaults: Record<string, string>, rect: Rect, style: TextStyle): Id | null {
    const v = this.value(key, defaults);
    if (v === null) return null;
    return this.text(rect, v, style, key);
  }

  shape(kind: ShapeLayer['kind'], rect: Rect, style: ShapeStyle): Id {
    const layer = createShapeLayer(this.artboardId, kind, rect, {
      fill: style.fill,
      stroke: style.stroke ?? { ...NO_STROKE },
      cornerRadius: style.radius ?? 0,
      ...(style.shadow ? { shadow: style.shadow } : {}),
    });
    if (style.role) layer.role = style.role;
    if (style.name) layer.name = style.name;
    if (style.opacity !== undefined) layer.opacity = style.opacity;
    addLayer(this.d, layer);
    return layer.id;
  }

  rect(rect: Rect, style: ShapeStyle): Id {
    return this.shape('rect', rect, style);
  }

  ellipse(rect: Rect, style: ShapeStyle): Id {
    return this.shape('ellipse', rect, style);
  }

  sticker(iconId: string, rect: Rect, color: string, role?: string, strokeWidth = 2): Id {
    const layer = createStickerLayer(this.artboardId, iconId, rect);
    layer.color = color;
    layer.strokeWidth = strokeWidth;
    if (role) layer.role = role;
    addLayer(this.d, layer);
    return layer.id;
  }

  /** Register an asset in the document (assets must already be in the runtime registry). */
  useAsset(meta: AssetMeta): void {
    if (!this.d.assets[meta.id]) this.d.assets[meta.id] = { ...meta };
  }

  /**
   * Photo slot. With a photo: an image layer, cover-cropped into rect (or contain-fitted, the box then
   * shrinks to the photo). Without: a soft placeholder rectangle that keeps the slot.
   */
  photo(
    key: string,
    rect: Rect,
    opts: {
      fit?: 'cover' | 'contain';
      radius?: number;
      shadow?: Shadow;
      stroke?: Stroke;
      ellipse?: boolean;
    } = {},
  ): { id: Id; rect: Rect; filled: boolean } {
    const meta = this.ctx.content.photos[key];
    const slot = this.slot(key, 'photo');
    const radius = opts.ellipse ? Math.min(rect.width, rect.height) / 2 : (opts.radius ?? 0);
    if (meta) {
      this.useAsset(meta);
      const box = opts.fit === 'contain' ? fitContain(meta.width, meta.height, rect) : rect;
      const layer: ImageLayer = createImageLayer(this.artboardId, meta.id, box, slot.label ?? meta.name);
      if (opts.fit !== 'contain') layer.crop = coverCrop(meta.width, meta.height, box.width, box.height);
      layer.cornerRadius = radius;
      if (opts.shadow) layer.shadow = opts.shadow;
      if (opts.stroke) layer.stroke = opts.stroke;
      layer.role = ROLE.photo;
      layer.slot = slot;
      addLayer(this.d, layer);
      return { id: layer.id, rect: box, filled: true };
    }
    const th = this.theme;
    const id = this.shape('rect', rect, {
      role: ROLE.placeholder,
      fill: {
        type: 'linear',
        angle: 135,
        stops: [
          { offset: 0, color: mixColors(th.bg, th.text, 0.1) },
          { offset: 1, color: mixColors(th.bg, th.accent, 0.22) },
        ],
      },
      radius,
      ...(opts.shadow ? { shadow: opts.shadow } : {}),
      ...(opts.stroke ? { stroke: opts.stroke } : {}),
      name: slot.label ?? t('templates.layers.photo'),
    });
    this.d.layers[id]!.slot = slot;
    return { id, rect, filled: false };
  }

  /** Brand logo, contain-fitted into the box and aligned to a side. Null without a logo. */
  logo(box: Rect, align: 'left' | 'right' | 'center' = 'left'): Id | null {
    const logo = this.theme.logo;
    if (!logo) return null;
    this.useAsset(logo);
    const fit = fitContain(logo.width, logo.height, box);
    const x = align === 'left' ? box.x : align === 'right' ? box.x + box.width - fit.width : fit.x;
    const layer = createImageLayer(this.artboardId, logo.id, { ...fit, x }, t('templates.layers.logo'));
    layer.role = ROLE.logo;
    addLayer(this.d, layer);
    return layer.id;
  }

  /** The author handle; null when there is none. */
  handle(rect: Rect, style: Partial<TextStyle> = {}): Id | null {
    const h = this.theme.handle;
    if (!h) return null;
    return this.text(rect, h, {
      role: ROLE.handle,
      font: 'body',
      size: this.g.unit * 0.03,
      weight: 600,
      color: this.theme.muted,
      autoFit: false,
      name: t('templates.layers.handle'),
      ...style,
    });
  }

  /** Footer row: logo on one side, handle on the other, inside the content box bottom. */
  footer(y: number, height: number, opts: { color?: string; logoSide?: 'left' | 'right' } = {}): void {
    const { safe } = this.g;
    const side = opts.logoSide ?? 'left';
    const logoBox = { x: safe.x, y, width: safe.width * 0.3, height };
    const logoId = this.logo(logoBox, side);
    const fs = Math.round(Math.min(height * 0.62, this.g.unit * 0.032));
    const textAlign = logoId ? (side === 'left' ? 'right' : 'left') : side === 'left' ? 'left' : 'right';
    this.handle(
      { x: safe.x, y: y + (height - fs * 1.3) / 2, width: safe.width, height: Math.round(fs * 1.3) },
      { size: fs, align: textAlign, ...(opts.color ? { color: opts.color } : {}) },
    );
    if (logoId && side === 'right') {
      const l = this.d.layers[logoId]!;
      l.transform.x = safe.x + safe.width - l.transform.width;
    }
  }
}

/** Solid brand background fill. */
export const solid = (color: string): Fill => ({ type: 'solid', color });

export function linear(angle: number, from: string, to: string): Fill {
  return {
    type: 'linear',
    angle,
    stops: [
      { offset: 0, color: from },
      { offset: 1, color: to },
    ],
  };
}

/** Split a rect: top part of `ratio` height and the rest, separated by gap. */
export function splitV(r: Rect, ratio: number, gap: number): [Rect, Rect] {
  const h1 = Math.round((r.height - gap) * ratio);
  return [
    { x: r.x, y: r.y, width: r.width, height: h1 },
    { x: r.x, y: r.y + h1 + gap, width: r.width, height: r.height - h1 - gap },
  ];
}

export function splitH(r: Rect, ratio: number, gap: number): [Rect, Rect] {
  const w1 = Math.round((r.width - gap) * ratio);
  return [
    { x: r.x, y: r.y, width: w1, height: r.height },
    { x: r.x + w1 + gap, y: r.y, width: r.width - w1 - gap, height: r.height },
  ];
}

export const inset = (r: Rect, dx: number, dy = dx): Rect => ({
  x: r.x + dx,
  y: r.y + dy,
  width: Math.max(1, r.width - dx * 2),
  height: Math.max(1, r.height - dy * 2),
});
