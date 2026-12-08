/**
 * PostStudio scene graph. This file is the shared contract between all modules.
 * Everything here must stay JSON serializable (no class instances, no Blobs, no bitmaps).
 */

export type Id = string;

/* ---------- Primitives ---------- */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Box in artboard pixels. Rotation (degrees) is about the box center. Flip mirrors content inside the box. */
export interface Transform extends Rect {
  rotation: number;
  flipX: boolean;
  flipY: boolean;
}

/** CSS color string, e.g. "#1d4ed8", "rgba(0,0,0,0.5)". */
export type Color = string;

export interface GradientStop {
  offset: number; // 0..1
  color: Color;
}

export type Fill =
  | { type: 'none' }
  | { type: 'solid'; color: Color }
  | { type: 'linear'; angle: number; stops: GradientStop[] } // angle in degrees, 0 = left to right
  | { type: 'radial'; stops: GradientStop[] }
  | { type: 'image-blur'; assetId: Id; blur: number; dim: number }; // blurred copy of an image, cover-fit, dim 0..1

export interface Shadow {
  enabled: boolean;
  color: Color;
  blur: number;
  offsetX: number;
  offsetY: number;
}

export interface Stroke {
  enabled: boolean;
  color: Color;
  width: number;
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/* ---------- Layers ---------- */

export type LayerType = 'image' | 'shape' | 'text' | 'sticker' | 'group' | 'effect' | 'mask';

export interface LayerBase {
  id: Id;
  type: LayerType;
  name: string;
  artboardId: Id;
  /** Parent group id, or null when the layer is a direct child of the artboard. */
  parentId: Id | null;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  blendMode: BlendMode;
  transform: Transform;
  /** Layers on different artboards that share a linkId share content edits (not transform). */
  linkId?: Id;
  /** Semantic role used by generators (frame, collage, templates) to find and regenerate layers. */
  role?: string;
  /** Template slot: "new from template" asks only for the content of slotted layers (Phase 6). */
  slot?: TemplateSlot;
  /** Keyframe animation (Phase 5). Absent = static. */
  anim?: LayerAnimation;
}

/* ---------- Templates (Phase 6) ---------- */

export interface TemplateSlot {
  kind: 'text' | 'photo';
  /** Stable key inside a template, e.g. "title", "photo1". */
  key: string;
  /** Prompt shown when filling the template; plain text, already localized at save time. */
  label?: string;
}

/* ---------- Animation (Phase 5) ---------- */

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'backOut' | 'bounceOut';

/**
 * Animated values are relative to the static layer: dx / dy offset in artboard px, scale and opacity multiply,
 * rotation adds degrees. reveal (0..1) shows a fraction of text characters / words / counter value,
 * sweep (0..1) grows a highlight or wipe. Missing props hold the previous keyframe value (default: identity).
 */
export interface Keyframe {
  /** Milliseconds from the artboard timeline start. */
  t: number;
  dx?: number;
  dy?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  reveal?: number;
  sweep?: number;
  /** Easing of the segment that ends at this keyframe. */
  easing?: Easing;
}

export interface LayerAnimation {
  keyframes: Keyframe[];
  /** Preset that generated the keyframes, kept so the UI can show and re-tune it. */
  preset?: { id: string; params?: Record<string, number | string | boolean> };
}

export interface AudioTrack {
  /** Asset with an audio/* mime (width = height = 0). */
  assetId: Id;
  volume: number; // 0..1
  fadeIn: number; // ms
  fadeOut: number; // ms
  offset: number; // ms into the audio file where playback starts
}

export interface Timeline {
  /** Total duration in ms. */
  duration: number;
  fps: number;
  loop: boolean;
  audio?: AudioTrack;
}

export interface ImageAdjustments {
  brightness: number; // -1..1, 0 = none
  contrast: number; // -1..1
  saturation: number; // -1..1
  warmth: number; // -1..1 (negative = cooler)
  sharpen: number; // 0..1
}

export const NO_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  sharpen: 0,
};

export interface ImageLayer extends LayerBase {
  type: 'image';
  assetId: Id;
  /** Visible part of the source image, normalized 0..1 in source pixel space. Drawn stretched into transform box. */
  crop: Rect;
  adjustments: ImageAdjustments;
  /** Asset before a destructive-looking but reversible op (background removal, upscale); restore by swapping back. */
  originalAssetId?: Id;
  cornerRadius: number;
  shadow: Shadow;
  stroke: Stroke;
}

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'path' | 'highlighter' | 'badge';

export type ArrowHead = 'none' | 'triangle' | 'open';

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  kind: ShapeKind;
  fill: Fill;
  stroke: Stroke;
  cornerRadius: number;
  /**
   * For line / arrow / path / highlighter: points normalized 0..1 inside the transform box.
   * Empty for rect / ellipse / badge.
   */
  points: Point[];
  arrowStart: ArrowHead;
  arrowEnd: ArrowHead;
  /** Badge number (kind = 'badge'). */
  badgeNumber: number;
  /** Badge text color (kind = 'badge'). */
  badgeTextColor: Color;
  shadow: Shadow;
}

export type TextAlign = 'left' | 'center' | 'right';

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  fontFamily: string; // one of FONT_FAMILIES ids
  fontSize: number; // artboard px
  fontWeight: number; // 100..900
  italic: boolean;
  color: Color;
  align: TextAlign;
  verticalAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number; // multiplier, e.g. 1.2
  letterSpacing: number; // px
  uppercase: boolean;
  outline: Stroke;
  /** Background pill behind the text block. */
  pill: { enabled: boolean; color: Color; paddingX: number; paddingY: number; radius: number };
  shadow: Shadow;
  /** Shrink font size so the text fits the box. */
  autoFit: boolean;
  /** Optional color runs over `text` (code syntax highlighting). Offsets are UTF-16 indices, end exclusive. */
  spans?: TextSpan[];
}

export interface TextSpan {
  start: number;
  end: number;
  color: Color;
  fontWeight?: number;
  italic?: boolean;
}

export interface StickerLayer extends LayerBase {
  type: 'sticker';
  /** Icon id from the sticker set (lucide icon name in kebab-case). */
  iconId: string;
  color: Color;
  strokeWidth: number;
  fill: Fill;
}

export interface GroupLayer extends LayerBase {
  type: 'group';
  /** Bottom -> top. */
  children: Id[];
}

export type EffectKind = 'blur' | 'pixelate' | 'redact';

export interface EffectLayer extends LayerBase {
  type: 'effect';
  kind: EffectKind;
  /** blur: radius px; pixelate: block size px; redact: unused. */
  amount: number;
  /** redact: box color. */
  color: Color;
  shape: 'rect' | 'ellipse';
  cornerRadius: number;
}

export interface MaskLayer extends LayerBase {
  type: 'mask';
  shape: 'rect' | 'ellipse' | 'path';
  cornerRadius: number;
  points: Point[];
  /** Invert: hide inside instead of outside. */
  invert: boolean;
}

export type Layer = ImageLayer | ShapeLayer | TextLayer | StickerLayer | GroupLayer | EffectLayer | MaskLayer;

export type LayerOfType<T extends LayerType> = Extract<Layer, { type: T }>;

/* ---------- Artboards and documents ---------- */

export interface Artboard {
  id: Id;
  name: string;
  formatId: string; // FORMAT_PRESETS id or 'custom'
  width: number;
  height: number;
  background: Fill;
  /** Bottom -> top. */
  children: Id[];
  /** Animation timeline (Phase 5). Absent = still image. */
  timeline?: Timeline;
  /** Accessibility description of the exported image (Phase 4 alt text). */
  altText?: string;
}

export interface AssetMeta {
  id: Id;
  name: string;
  mime: string;
  width: number; // original pixel size (after EXIF orientation)
  height: number;
  bytes: number;
}

export interface DocSettings {
  handle: string;
}

export interface PostDocument {
  id: Id;
  version: 1;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: DocSettings;
  artboards: Artboard[];
  layers: Record<Id, Layer>;
  assets: Record<Id, AssetMeta>;
  /** Post text that goes with the visuals (Phase 4 caption assistant). */
  caption?: PostCaption;
}

export interface PostCaption {
  platform: 'linkedin' | 'telegram' | 'instagram' | 'youtube' | 'threads';
  language: 'uk' | 'en';
  text: string;
  hashtags: string[];
}
